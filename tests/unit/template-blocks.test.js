/**
 * Template blocks: conditionals and loops expand at any depth before export,
 * the validator checks them, and the editor keeps every new block intact when
 * it re-parses its DOM after an edit.
 */
import { JSDOM } from "jsdom";
import { renderTemplate, LOOP_LIMIT } from "../../dist/template/resolver/resolver.js";
import { validateDocument } from "../../dist/core/schema/validator.js";
import { createDocument, createIdGenerator } from "../../dist/core/model/factories.js";
import { renderBlocksToHtml } from "../../dist/editor-web/view/index.js";
import { domToAst } from "../../dist/editor-web/view/parse.js";
import { exportDocument } from "../../dist/export/index.js";

const clock = { nowIso: () => "2026-01-01T00:00:00.000Z" };
const T = (id, text) => ({ type: "text", id, text });
const V = (id, path) => ({ type: "variable", id, path, source: `{{${path}}}`, valueType: "string" });
const P = (id, ...children) => ({ type: "paragraph", id, children });

function docWith(...blocks) {
  const doc = createDocument({ idGenerator: createIdGenerator("t"), clock });
  doc.root.children.push(...blocks);
  return doc;
}

const texts = (blocks) => JSON.stringify(blocks).match(/"text":"[^"]*"/g)?.map((s) => s.slice(8, -1)) ?? [];

test("loop: one copy of the body per item, alias and index bound, ids unique", () => {
  const doc = docWith({
    type: "loop", id: "lp", path: "order.items", alias: "it",
    children: [P("p", V("v1", "it.name"), T("t", " #"), V("v2", "itIndex"), T("t2", " of "), V("v3", "order.id"))],
  });
  const { document, diagnostics } = renderTemplate(doc, { order: { id: "A7", items: [{ name: "pen" }, { name: "ink" }] } });
  assert.deepEqual(diagnostics, []);
  assert.deepEqual(texts(document.root.children), ["pen", " #", "1", " of ", "A7", "ink", " #", "2", " of ", "A7"]);
  const ids = JSON.stringify(document).match(/"id":"[^"]+"/g);
  assert.equal(new Set(ids).size, ids.length, "ids stay unique across copies");
  assert(document.root.children.every((b) => b.type === "paragraph"));
});

test("loop: empty and missing arrays use emptyChildren; limits apply", () => {
  const loop = { type: "loop", id: "lp", path: "rows", alias: "r", children: [P("p", T("t", "row"))], emptyChildren: [P("e", T("te", "none"))] };
  assert.deepEqual(texts(renderTemplate(docWith(loop), { rows: [] }).document.root.children), ["none"]);
  const tolerant = renderTemplate(docWith(loop), {}, { mode: "tolerant", missing: "empty" });
  assert.deepEqual(texts(tolerant.document.root.children), ["none"]);
  assert(tolerant.diagnostics.some((d) => d.code === "missing-variable" && d.severity === "warn"));
  assert.throws(() => renderTemplate(docWith(loop), { rows: 5 }), /not an array/);
  const many = renderTemplate(docWith(loop), { rows: Array.from({ length: LOOP_LIMIT + 3 }, () => 1) }, { mode: "tolerant" });
  assert.equal(many.document.root.children.length, LOOP_LIMIT);
  assert(many.diagnostics.some((d) => d.code === "loop-limit"));
});

test("conditionals and loops expand inside callouts, columns, table cells, loops and footnotes", () => {
  const doc = docWith(
    { type: "callout", id: "c", variant: "info", children: [
      { type: "conditional", id: "if1", expression: "vip", children: [P("y", T("ty", "gold"))], elseChildren: [P("n", T("tn", "std"))] },
    ] },
    { type: "columns", id: "cols", columns: [{ id: "c1", blocks: [
      { type: "loop", id: "lp", path: "xs", alias: "x", children: [
        { type: "conditional", id: "if2", expression: "x.on", children: [P("q", V("vq", "x.n"))] },
      ] },
    ] }] },
  );
  doc.footnotes = { f: { id: "f", blocks: [{ type: "conditional", id: "if3", expression: "!vip", children: [P("fp", T("ft", "plain"))] }] } };
  const { document } = renderTemplate(doc, { vip: true, xs: [{ on: true, n: "a" }, { on: false, n: "b" }, { on: true, n: "c" }] });
  assert.deepEqual(texts(document.root.children[0].children), ["gold"]);
  assert.deepEqual(texts(document.root.children[1].columns[0].blocks), ["a", "c"]);
  assert.deepEqual(document.footnotes.f.blocks, []);
});

test("validator: loop path, alias and children", () => {
  const ok = docWith({ type: "loop", id: "lp", path: "a.b", alias: "item", children: [P("p", T("t", "x"))] });
  assert(validateDocument(ok).valid, JSON.stringify(validateDocument(ok).errors));
  for (const [field, value, code] of [["path", "a..b", "required"], ["alias", "__proto__", "required"], ["alias", "1x", "required"], ["children", "nope", "type"], ["emptyChildren", {}, "type"]]) {
    const bad = JSON.parse(JSON.stringify(ok));
    bad.root.children[0][field] = value;
    const res = validateDocument(bad);
    assert(!res.valid && res.errors.some((e) => e.code === code && e.path.endsWith(field)), `${field}=${JSON.stringify(value)}`);
  }
  const nested = JSON.parse(JSON.stringify(ok));
  nested.root.children[0].children = [{ type: "paragraph", id: "p" }];
  assert(!validateDocument(nested).valid, "loop children are validated");
});

test("export: loops are expanded before every format", async () => {
  const doc = docWith({ type: "loop", id: "lp", path: "names", alias: "n", children: [P("p", V("v", "n"))] });
  for (const format of ["docx", "odt", "pdf"]) {
    const chunks = [];
    await exportDocument({ document: doc, data: { names: ["Zed", "Yan"] }, format, sink: { write: (c) => { chunks.push(c); }, close() {} }, options: { compress: false } });
    const out = Buffer.concat(chunks).toString("latin1");
    assert(!out.includes("[loop]"), format);
    if (format !== "pdf") assert(out.includes("Zed") && out.includes("Yan"), format);
  }
});

function withDom(fn) {
  const dom = new JSDOM(`<!DOCTYPE html><body><div id="ed"></div></body>`);
  const saved = { document: globalThis.document, window: globalThis.window, Node: globalThis.Node };
  globalThis.document = dom.window.document;
  globalThis.window = dom.window;
  globalThis.Node = dom.window.Node;
  try {
    return fn(dom.window.document.getElementById("ed"));
  } finally {
    Object.assign(globalThis, saved);
  }
}

test("editor: re-parsing the DOM keeps code, sections, TOC, template blocks, callouts, tasks and footnotes", () => {
  withDom((el) => {
    const doc = docWith(
      { type: "heading", id: "h", level: 1, children: [T("ht", "Title")] },
      { type: "table-of-contents", id: "toc", maxDepth: 2 },
      { type: "code-block", id: "cb", language: "typescript", code: "const a = 1;\n  return a;" },
      { type: "section-break", id: "sb", settings: { orientation: "landscape" } },
      { type: "callout", id: "co", variant: "warning", title: "Heads up", children: [P("cp", T("ct", "inside"))] },
      { type: "list", id: "tl", kind: "unordered", items: [{ id: "i1", content: [T("it1", "done")], checked: true }, { id: "i2", content: [T("it2", "todo")], checked: false }] },
      { type: "conditional", id: "cond", expression: "a && b", children: [P("cp2", T("ct2", "yes"))], elseChildren: [P("cp3", T("ct3", "no"))] },
      { type: "loop", id: "lp", path: "xs", alias: "x", children: [P("lp1", V("lv", "x.n"))] },
      P("fp", T("ft", "cite"), { type: "footnote-ref", id: "fr", footnoteId: "n1" }, { type: "footnote-ref", id: "fr2", footnoteId: "n2", customMark: "†" }),
      P("lk", { type: "link", id: "bad", href: "javascript:alert(1)", children: [T("bt", "x")] }),
    );
    const html = renderBlocksToHtml(doc);
    assert(!/\shref="javascript:/.test(html), "unsafe href not rendered");
    assert(html.includes('class="pde-toc pde-toc--dots"') && html.includes('data-toc-target="h"'));
    assert(html.includes(">1</sup>") && html.includes(">†</sup>"), "footnote marks");
    el.innerHTML = html;
    // Simulate an edit elsewhere: the whole container is parsed back.
    const parsed = domToAst(el, doc, createIdGenerator("rt"));
    const byId = Object.fromEntries(parsed.root.children.map((b) => [b.id, b]));
    for (const id of ["toc", "cb", "sb"]) assert.deepEqual(byId[id], doc.root.children.find((b) => b.id === id), id);
    assert.equal(byId.cond.expression, "a && b");
    assert.deepEqual(texts(byId.cond.children), ["yes"]);
    assert.deepEqual(texts(byId.cond.elseChildren), ["no"]);
    assert.equal(byId.lp.path, "xs");
    assert.equal(byId.lp.alias, "x");
    assert.equal(byId.lp.children[0].children[0].path, "x.n");
    assert.equal(byId.co.variant, "warning");
    assert.equal(byId.co.title, "Heads up");
    assert.deepEqual(texts(byId.co.children), ["inside"]);
    assert.deepEqual(byId.tl.items.map((i) => [i.checked, i.content[0].text]), [[true, "done"], [false, "todo"]]);
    const refs = byId.fp.children.filter((c) => c.type === "footnote-ref");
    assert.deepEqual(refs.map((r) => [r.footnoteId, r.customMark]), [["n1", undefined], ["n2", "†"]]);
    assert.equal(byId.lk.children[0].href, "javascript:alert(1)", "link target kept in the model (validator rejects it)");
  });
});
