/**
 * Wave 2 editing core regression tests:
 * - undo coalescing preserves pre-burst document
 * - nested list DOM round-trip does not mutate live DOM
 * - table cell inline elements do not duplicate text
 * - duplicate data-node-id deduplicated on domToAst (Enter split)
 * - round-trip preserves repeat, gapUm, label, title, valueType, heading/quote align
 * - '?' shortcut does not block typing in editor
 * - task-list checkbox change syncs to AST
 * - toggleMark("code") unwraps existing <code>
 * - clipboard internal fragment & image tags
 */
import { JSDOM } from "jsdom";
import { createDocument, createIdGenerator, createParagraph, createText, createTable, createColumns, createHeading } from "../../dist/core/model/factories.js";
import { History } from "../../dist/core/history/history.js";
import { normalizeDocument } from "../../dist/core/normalize/normalize.js";
import { renderBlocksToHtml } from "../../dist/editor-web/view/render.js";
import { domToAst } from "../../dist/editor-web/view/parse.js";
import { handlePaste, sanitizePastedHtml } from "../../dist/editor-web/clipboard/index.js";
import { createEditor } from "../../dist/editor-web/controller/index.js";

const clock = { nowIso: () => "2026-01-01T00:00:00.000Z" };

function setupDom() {
  const dom = new JSDOM(`<!DOCTYPE html><body><div id="ed"></div></body>`, { pretendToBeVisual: true });
  for (const k of ["Node", "NodeFilter", "Selection", "Range", "DOMParser", "ClipboardEvent"]) {
    if (dom.window[k]) globalThis[k] = dom.window[k];
  }
  globalThis.document = dom.window.document;
  globalThis.window = dom.window;
  return { dom, el: dom.window.document.getElementById("ed") };
}
function teardownDom() {
  for (const k of ["document", "window", "Node", "NodeFilter", "Selection", "Range", "DOMParser", "ClipboardEvent"]) {
    delete globalThis[k];
  }
}

function makeDoc(g) {
  return createDocument({ idGenerator: g, clock });
}

test("history: typing coalescing keeps pre-burst snapshot", () => {
  const g = createIdGenerator("h");
  const d0 = makeDoc(g); d0.root.children.push(createParagraph(g, [createText(g, "")]));
  const d1 = makeDoc(g); d1.root.children.push(createParagraph(g, [createText(g, "a")]));
  const d2 = makeDoc(g); d2.root.children.push(createParagraph(g, [createText(g, "ab")]));
  const d3 = makeDoc(g); d3.root.children.push(createParagraph(g, [createText(g, "abc")]));
  const h = new History(50);
  h.push({ document: d0, inverses: [], ops: [], intent: "typing", time: 100 });
  h.push({ document: d1, inverses: [], ops: [], intent: "typing", time: 200 });
  h.push({ document: d2, inverses: [], ops: [], intent: "typing", time: 300 });
  const undone = h.undo(d3);
  assert.equal(undone.root.children[0].children[0].text, "");
});

test("parse: nested list does not mutate live DOM or fold child text", () => {
  const { el } = setupDom();
  const g = createIdGenerator("nl");
  const doc = makeDoc(g);
  doc.root.children.push({
    type: "list", id: "l1", kind: "unordered",
    items: [{
      id: "i1",
      content: [createText(g, "Parent")],
      nested: { type: "list", id: "l2", kind: "ordered", items: [{ id: "i2", content: [createText(g, "Child")] }] },
    }],
  });
  el.innerHTML = renderBlocksToHtml(doc);
  const parsed = domToAst(el, doc, g);
  // Live DOM still has nested <ol>.
  assert(el.querySelector("ol"), "live DOM keeps nested list");
  assert.equal(parsed.root.children[0].items[0].content[0].text, "Parent");
  assert.equal(parsed.root.children[0].items[0].nested.items[0].content[0].text, "Child");
  teardownDom();
});

test("parse: table cell with direct inline element does not duplicate text", () => {
  const { el } = setupDom();
  const g = createIdGenerator("tc");
  const doc = makeDoc(g);
  el.innerHTML = `<table data-node-id="t1" data-node-type="table"><tbody><tr data-node-id="r1"><td data-node-id="c1"><strong>Hello</strong></td></tr></tbody></table>`;
  const parsed = domToAst(el, doc, g);
  const p = parsed.root.children[0].rows[0].cells[0].blocks[0];
  assert.equal(p.children.map((c) => c.text).join(""), "Hello");
  teardownDom();
});

test("parse: deduplicates repeated data-node-id from Enter split", () => {
  const { el } = setupDom();
  const g = createIdGenerator("dd");
  const doc = makeDoc(g);
  el.innerHTML = `<p data-node-id="p1">One</p><p data-node-id="p1">Two</p>`;
  const parsed = domToAst(el, doc, g);
  assert.equal(parsed.root.children.length, 2);
  assert(parsed.root.children[0].id !== parsed.root.children[1].id, "duplicate id renamed");
  teardownDom();
});

test("round-trip: preserves repeat, gapUm, label, title, valueType, heading/quote align, paragraph style", () => {
  const { el } = setupDom();
  const g = createIdGenerator("rt");
  const doc = makeDoc(g);
  const tbl = createTable(g, 1, 1);
  tbl.repeat = { path: "items", alias: "it", templateRowId: tbl.rows[0].id };
  const cols = createColumns(g, 2);
  cols.gapUm = 8000;
  const h = createHeading(g, 2, [createText(g, "Aligned")]);
  h.align = "center";
  const p = createParagraph(g, [
    { type: "variable", id: "v1", path: "total", source: "{{total}}", valueType: "number" },
    { type: "link", id: "lk1", href: "https://example.com", title: "Example", children: [createText(g, "site")] },
  ]);
  p.style = { keepWithNext: true };
  doc.root.children.push(tbl, cols, h, { type: "quote", id: "q1", align: "right", children: [createText(g, "Q")] }, { type: "equation-block", id: "e1", latex: "x^2", label: "Eq 1" }, p);
  el.innerHTML = renderBlocksToHtml(doc);
  const parsed = domToAst(el, doc, g);
  assert.deepEqual(parsed.root.children[0].repeat, tbl.repeat);
  assert.equal(parsed.root.children[1].gapUm, 8000);
  assert.equal(parsed.root.children[2].align, "center");
  assert.equal(parsed.root.children[3].align, "right");
  assert.equal(parsed.root.children[4].label, "Eq 1");
  assert.equal(parsed.root.children[5].children[0].valueType, "number");
  assert.equal(parsed.root.children[5].children[1].title, "Example");
  assert.deepEqual(parsed.root.children[5].style, { keepWithNext: true });
  teardownDom();
});

test("editor: typing '?' inside contenteditable does not open shortcuts sheet", () => {
  const { dom, el } = setupDom();
  const g = createIdGenerator("q");
  const doc = makeDoc(g);
  doc.root.children.push(createParagraph(g, [createText(g, "Why")]));
  const editor = createEditor(el, { document: doc });
  const ev = new dom.window.KeyboardEvent("keydown", { key: "?", bubbles: true, cancelable: true });
  el.dispatchEvent(ev);
  assert(!ev.defaultPrevented, "'?' must not be prevented inside editor");
  assert(!el.parentElement.querySelector(".pde-keys"), "shortcuts dialog must not open while typing");
  editor.destroy();
  teardownDom();
});

test("editor: task-list checkbox change syncs checked state to AST", () => {
  const { dom, el } = setupDom();
  const g = createIdGenerator("tk");
  const doc = makeDoc(g);
  doc.root.children.push({ type: "list", id: "tl", kind: "unordered", items: [{ id: "ti", checked: false, content: [createText(g, "Todo")] }] });
  const editor = createEditor(el, { document: doc });
  const box = el.querySelector("input.pde-task-checkbox");
  assert(box, "checkbox rendered");
  box.checked = true;
  box.dispatchEvent(new dom.window.Event("change", { bubbles: true }));
  assert.equal(editor.getDocument().root.children[0].items[0].checked, true);
  editor.destroy();
  teardownDom();
});

test("editor: toggleMark('code') toggles off an existing <code> wrapper", () => {
  const { dom, el } = setupDom();
  const g = createIdGenerator("cd");
  const doc = makeDoc(g);
  doc.root.children.push(createParagraph(g, [createText(g, "abc", { code: true })]));
  const editor = createEditor(el, { document: doc });
  const code = el.querySelector("code");
  assert(code, "code rendered");
  const r = dom.window.document.createRange();
  r.selectNodeContents(code);
  const sel = dom.window.getSelection();
  sel.removeAllRanges();
  sel.addRange(r);
  editor.commands.toggleMark("code");
  assert(!el.querySelector("code"), "code wrapper removed");
  editor.destroy();
  teardownDom();
});

test("normalize: recurses into callout, conditional, and loop", () => {
  const g = createIdGenerator("nr");
  const doc = makeDoc(g);
  doc.root.children.push({
    type: "callout", id: "co", variant: "info",
    children: [createParagraph(g, [createText(g, "a"), createText(g, "b")])],
  }, {
    type: "conditional", id: "cn", expression: "x",
    children: [createParagraph(g, [createText(g, "1"), createText(g, "2")])],
    elseChildren: [createParagraph(g, [createText(g, "3"), createText(g, "4")])],
  }, {
    type: "loop", id: "lp", path: "xs", alias: "x",
    children: [createParagraph(g, [createText(g, "5"), createText(g, "6")])],
    emptyChildren: [createParagraph(g, [createText(g, "7"), createText(g, "8")])],
  });
  const norm = normalizeDocument(doc);
  assert.equal(norm.root.children[0].children[0].children.length, 1);
  assert.equal(norm.root.children[1].children[0].children.length, 1);
  assert.equal(norm.root.children[1].elseChildren[0].children.length, 1);
  assert.equal(norm.root.children[2].children[0].children.length, 1);
  assert.equal(norm.root.children[2].emptyChildren[0].children.length, 1);
});

test("clipboard: internal fragment returns html and sanitizer keeps rich tags/styles", () => {
  const res = handlePaste({ internalFragment: JSON.stringify({ html: `<p style="color:#ff0000">hi</p>`, text: "hi" }) });
  assert(res.isInternal && res.sanitizedHtml.includes("color:#ff0000"));
  setupDom();
  const clean = sanitizePastedHtml(`<h4 style="color:#333;background:url(x)">Sub</h4><pre><code>x</code></pre><img src="https://example.com/a.png" onerror="alert(1)">`);
  assert(clean.includes("<h4") && clean.includes("color:#333") && !clean.includes("url(") && clean.includes("<pre>") && !clean.includes("onerror"));
  teardownDom();
});
