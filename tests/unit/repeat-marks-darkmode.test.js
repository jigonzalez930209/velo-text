/**
 * Regression tests for the 3 bugs reported on v1.3.0:
 * 1. normalizeDocument remaps/self-heals TableNode.repeat.templateRowId; renderTemplate self-heals stale IDs.
 * 2. Variables inside repeated table rows & editor round-trip keep marks (fontSizePt, bold, color).
 * 3. placeOverlay propagates data-pde-theme to body-portaled floating menus (dark mode readability).
 */
import { JSDOM } from "jsdom";
import { createDocument, createIdGenerator, createParagraph, createTable, createText, createVariable } from "../../dist/core/model/factories.js";
import { normalizeDocument } from "../../dist/core/normalize/normalize.js";
import { renderTemplate } from "../../dist/template/resolver/resolver.js";
import { renderBlocksToHtml } from "../../dist/editor-web/view/render.js";
import { domToAst } from "../../dist/editor-web/view/parse.js";
import { placeOverlay } from "../../dist/editor-web/controller/place-overlay.js";

const clock = { nowIso: () => "2026-01-01T00:00:00.000Z" };

test("repeat: normalizeDocument remaps templateRowId when canonicalizing row IDs", () => {
  const g = createIdGenerator("rp");
  const doc = createDocument({ idGenerator: g, clock });
  const tbl = createTable(g, 2, 2);
  tbl.id = "tbl_results";
  tbl.rows[0].header = true;
  tbl.rows[0].id = "custom_hdr";
  tbl.rows[1].id = "custom_tpl";
  tbl.rows[1].cells[0].blocks = [createParagraph(g, [createVariable(g, "r.name", "{{r.name}}")])];
  tbl.repeat = { path: "results", alias: "r", templateRowId: "custom_tpl" };
  doc.root.children.push(tbl);

  const norm = normalizeDocument(doc);
  const t = norm.root.children[0];
  assert.equal(t.rows[1].id, "tbl_results_r1");
  assert.equal(t.repeat.templateRowId, "tbl_results_r1");
});

test("repeat: normalizeDocument & renderTemplate self-heal a stale templateRowId", () => {
  const g = createIdGenerator("sh");
  const doc = createDocument({ idGenerator: g, clock });
  const tbl = createTable(g, 2, 2);
  tbl.rows[0].header = true;
  tbl.rows[0].cells[0].blocks = [createParagraph(g, [createText(g, "Name")])];
  tbl.rows[1].cells[0].blocks = [
    createParagraph(g, [{ ...createVariable(g, "r.name", "{{r.name}}"), marks: { fontSizePt: 9, bold: true, color: "#123456" } }]),
  ];
  tbl.repeat = { path: "results", alias: "r", templateRowId: "deleted_row_id" };
  doc.root.children.push(tbl);

  // renderTemplate self-heals directly without needing normalize first AND preserves variable marks!
  const rendered = renderTemplate(doc, { results: [{ name: "Alpha" }, { name: "Beta" }] });
  const rt = rendered.document.root.children[0];
  assert.equal(rt.rows.length, 3, "header + 2 repeated rows");
  const alpha = rt.rows[1].cells[0].blocks[0].children[0];
  assert.equal(alpha.text, "Alpha");
  assert.deepEqual(alpha.marks, { fontSizePt: 9, bold: true, color: "#123456" });
  const beta = rt.rows[2].cells[0].blocks[0].children[0];
  assert.equal(beta.text, "Beta");
  assert.deepEqual(beta.marks, { fontSizePt: 9, bold: true, color: "#123456" });

  // normalizeDocument also repairs the stale templateRowId permanently.
  const norm = normalizeDocument(doc);
  assert.equal(norm.root.children[0].repeat.templateRowId, norm.root.children[0].rows[1].id);
});

test("editor round-trip: variable marks (fontSizePt, bold) survive renderBlocksToHtml -> domToAst", () => {
  const dom = new JSDOM(`<!DOCTYPE html><body><div id="ed"></div></body>`, { pretendToBeVisual: true });
  for (const k of ["Node", "NodeFilter"]) globalThis[k] = dom.window[k];
  globalThis.document = dom.window.document;
  globalThis.window = dom.window;
  try {
    const g = createIdGenerator("vm");
    const doc = createDocument({ idGenerator: g, clock });
    const tbl = createTable(g, 1, 2);
    tbl.rows[0].header = true;
    tbl.rows[1].cells[0].blocks = [
      createParagraph(g, [{ ...createVariable(g, "r.val", "{{r.val}}"), marks: { fontSizePt: 9, bold: true } }]),
    ];
    tbl.repeat = { path: "results", alias: "r", templateRowId: tbl.rows[1].id };
    doc.root.children.push(tbl);

    const el = dom.window.document.getElementById("ed");
    el.innerHTML = renderBlocksToHtml(doc);
    const parsed = normalizeDocument(domToAst(el, doc, g));
    const v = parsed.root.children[0].rows[1].cells[0].blocks[0].children[0];
    assert.equal(v.type, "variable");
    assert.equal(v.marks?.fontSizePt, 9);
    assert.equal(v.marks?.bold, true);
    assert.equal(parsed.root.children[0].repeat.templateRowId, parsed.root.children[0].rows[1].id);
  } finally {
    for (const k of ["document", "window", "Node", "NodeFilter"]) delete globalThis[k];
  }
});

test("placeOverlay propagates data-pde-theme to body-portaled menus", () => {
  const dom = new JSDOM(`<!DOCTYPE html><body><div data-pde-theme="dark-slate"><button id="b"></button></div></body>`);
  const anchor = dom.window.document.getElementById("b");
  const pop = dom.window.document.createElement("div");
  placeOverlay(anchor, pop);
  assert.equal(pop.parentElement, dom.window.document.body);
  assert.equal(pop.getAttribute("data-pde-theme"), "dark-slate");
});
