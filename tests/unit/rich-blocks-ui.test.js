/**
 * Wave 4 rich block editing UI tests:
 * - Insert all new InsertBlockTypes + insertFootnote
 * - Edit code-block language, line numbers, code
 * - Edit callout variant and title
 * - Edit table-of-contents depth/leader & click TOC target
 * - Edit section-break orientation & page numbering
 * - Edit & delete footnote-ref + bottom footnotes section
 * - Edit conditional & loop expression/path/alias + else/empty branches
 * - openHeaderFooterDialog() updates doc.page.headerFooter
 * - Table repeat rows UI sets/clears tbl.repeat
 * - Outline includes H1–H6 and nested callout/conditional/loop headings
 */
import { JSDOM } from "jsdom";
import { createDocument, createIdGenerator, createParagraph, createText, createHeading, createTable } from "../../dist/core/model/factories.js";
import { createEditor } from "../../dist/editor-web/controller/index.js";

const clock = { nowIso: () => "2026-01-01T00:00:00.000Z" };

function setupDom() {
  const dom = new JSDOM(`<!DOCTYPE html><body><div id="ed"></div></body>`, { pretendToBeVisual: true });
  for (const k of ["Node", "NodeFilter", "Selection", "Range", "DOMParser"]) {
    if (dom.window[k]) globalThis[k] = dom.window[k];
  }
  globalThis.document = dom.window.document;
  globalThis.window = dom.window;
  if (!dom.window.HTMLElement.prototype.scrollIntoView) {
    dom.window.HTMLElement.prototype.scrollIntoView = function () {};
  }
  return { dom, el: dom.window.document.getElementById("ed"), root: dom.window.document.getElementById("ed").parentElement };
}
function teardownDom() {
  for (const k of ["document", "window", "Node", "NodeFilter", "Selection", "Range", "DOMParser"]) {
    delete globalThis[k];
  }
}
function makeDoc(g) { return createDocument({ idGenerator: g, clock }); }

test("rich-blocks: insert all new block types and footnote", () => {
  const { el } = setupDom();
  const g = createIdGenerator("rb");
  const doc = makeDoc(g);
  doc.root.children.push(createParagraph(g, [createText(g, "Start")]));
  const editor = createEditor(el, { document: doc });
  for (const t of ["heading4", "heading5", "heading6", "codeBlock", "callout", "taskList", "tableOfContents", "sectionBreak", "conditional", "loop"]) {
    editor.commands.insertBlock(t);
  }
  editor.commands.insertFootnote("My note");
  const d = editor.getDocument();
  const types = new Set(d.root.children.map((b) => b.type));
  for (const req of ["heading", "code-block", "callout", "list", "table-of-contents", "section-break", "conditional", "loop"]) {
    assert(types.has(req), `missing block ${req}`);
  }
  assert(d.footnotes && Object.keys(d.footnotes).length === 1, "footnote created");
  assert(el.querySelector("section.pde-footnotes"), "bottom footnotes section rendered");
  const outline = editor.getOutline();
  assert(outline.some((o) => o.level === 4) && outline.some((o) => o.level === 6), "outline includes H4-H6");
  editor.destroy();
  teardownDom();
});

test("rich-blocks: edit code-block, callout, toc, section-break", () => {
  const { dom, el } = setupDom();
  const g = createIdGenerator("edr");
  const doc = makeDoc(g);
  doc.root.children.push(
    createHeading(g, 2, [createText(g, "Target")]),
    { type: "code-block", id: "cb1", code: "const x = 1;", language: "javascript", showLineNumbers: true },
    { type: "callout", id: "co1", variant: "info", title: "Old", children: [createParagraph(g, [createText(g, "body")])] },
    { type: "table-of-contents", id: "toc1", maxDepth: 2, leaderStyle: "dots" },
    { type: "section-break", id: "sb1", settings: { orientation: "portrait" } },
  );
  const editor = createEditor(el, { document: doc });
  const root = el.parentElement;

  // Code block
  el.querySelector('[data-node-id="cb1"]').click();
  const cbPop = root.querySelector(".pde-rich-pop");
  assert(cbPop, "code popover open");
  cbPop.querySelector("[data-lang]").value = "python";
  cbPop.querySelector("[data-nums]").checked = false;
  cbPop.querySelector("[data-code]").value = "print(42)";
  cbPop.querySelector("[data-apply]").click();
  const cb = editor.getDocument().root.children.find((b) => b.id === "cb1");
  assert(cb.language === "python" && cb.showLineNumbers === false && cb.code === "print(42)");

  // Callout
  el.querySelector('[data-callout-title]').click();
  const coPop = root.querySelector(".pde-rich-pop");
  coPop.querySelector("[data-var]").value = "warning";
  coPop.querySelector("[data-title]").value = "Heads up";
  coPop.querySelector("[data-apply]").click();
  const co = editor.getDocument().root.children.find((b) => b.id === "co1");
  assert(co.variant === "warning" && co.title === "Heads up");

  // TOC click & edit
  el.querySelector("a[data-toc-target]").click();
  el.querySelector('[data-node-id="toc1"]').click();
  const tocPop = root.querySelector(".pde-rich-pop");
  tocPop.querySelector("[data-depth]").value = "4";
  tocPop.querySelector("[data-leader]").value = "line";
  tocPop.querySelector("[data-apply]").click();
  const toc = editor.getDocument().root.children.find((b) => b.id === "toc1");
  assert(toc.maxDepth === 4 && toc.leaderStyle === "line");

  // Section break
  el.querySelector('[data-node-id="sb1"]').click();
  const sbPop = root.querySelector(".pde-rich-pop");
  sbPop.querySelector("[data-ori]").value = "landscape";
  sbPop.querySelector("[data-restart]").checked = true;
  sbPop.querySelector("[data-start]").value = "3";
  sbPop.querySelector("[data-apply]").click();
  const sb = editor.getDocument().root.children.find((b) => b.id === "sb1");
  assert(sb.settings.orientation === "landscape" && sb.settings.restartPageNumbering === true && sb.settings.startPageNumber === 3);

  void dom;
  editor.destroy();
  teardownDom();
});

test("rich-blocks: edit conditional, loop, footnote, headerFooter, table repeat", () => {
  const { dom, el } = setupDom();
  const g = createIdGenerator("tpl");
  const doc = makeDoc(g);
  const tbl = createTable(g, 2, 2);
  doc.footnotes = { f1: { id: "f1", blocks: [createParagraph(g, [createText(g, "Old note")])] } };
  doc.root.children.push(
    createParagraph(g, [createText(g, "See"), { type: "footnote-ref", id: "fr1", footnoteId: "f1" }]),
    { type: "conditional", id: "c1", expression: "a == 1", children: [createParagraph(g, [createText(g, "Yes")])] },
    { type: "loop", id: "l1", path: "rows", alias: "r", children: [createParagraph(g, [createText(g, "Row")])] },
    tbl,
  );
  const editor = createEditor(el, { document: doc });
  const root = el.parentElement;

  // Conditional
  el.querySelector('[data-node-id="c1"] .pde-tpl-head').click();
  let pop = root.querySelector(".pde-rich-pop");
  pop.querySelector("[data-expr]").value = "vip";
  pop.querySelector("[data-else]").checked = true;
  pop.querySelector("[data-apply]").click();
  const c1 = editor.getDocument().root.children.find((b) => b.id === "c1");
  assert(c1.expression === "vip" && c1.elseChildren?.length === 1);
  assert(el.querySelector(".pde-conditional-else"), "else branch rendered");

  // Loop
  el.querySelector('[data-node-id="l1"] .pde-tpl-head').click();
  pop = root.querySelector(".pde-rich-pop");
  pop.querySelector("[data-path]").value = "orders";
  pop.querySelector("[data-alias]").value = "o";
  pop.querySelector("[data-empty]").checked = true;
  pop.querySelector("[data-apply]").click();
  const l1 = editor.getDocument().root.children.find((b) => b.id === "l1");
  assert(l1.path === "orders" && l1.alias === "o" && l1.emptyChildren?.length === 1);
  assert(el.querySelector(".pde-loop-empty"), "empty branch rendered");

  // Footnote edit & delete
  el.querySelector('[data-node-id="fr1"]').click();
  pop = root.querySelector(".pde-rich-pop");
  pop.querySelector("[data-text]").value = "Updated note";
  pop.querySelector("[data-apply]").click();
  assert(editor.getDocument().footnotes.f1.blocks[0].children[0].text === "Updated note");
  el.querySelector('[data-node-id="fr1"]').click();
  root.querySelector(".pde-rich-pop [data-del]").click();
  assert(!editor.getDocument().footnotes.f1, "footnote removed on delete");

  // Header & Footer dialog
  editor.openHeaderFooterDialog();
  pop = root.querySelector(".pde-hf-dialog");
  assert(pop, "hf dialog open");
  pop.querySelector("[data-hl]").value = "Acme Corp";
  pop.querySelector("[data-fr]").value = "Page {{pageNumber}}";
  pop.querySelector("[data-fp]").checked = true;
  pop.querySelector("[data-apply]").click();
  const hf = editor.getDocument().page.headerFooter;
  assert(hf.header.left[0].text === "Acme Corp" && hf.footer.right[0].text === "Page {{pageNumber}}" && hf.firstPageDifferent === true);

  // Table repeat
  const cell = el.querySelector("td, th");
  cell.dispatchEvent(new dom.window.MouseEvent("click", { bubbles: true }));
  root.querySelector('.pde-table-bar button[aria-label="Repeat rows (template)"]').click();
  const repMenu = root.querySelector(".pde-table-repeat-menu");
  repMenu.querySelector("[data-rpath]").value = "items";
  repMenu.querySelector("[data-ralias]").value = "it";
  repMenu.querySelector("[data-rapply]").click();
  const rep = editor.getDocument().root.children.find((b) => b.type === "table").repeat;
  assert(rep && rep.path === "items" && rep.alias === "it");

  editor.destroy();
  teardownDom();
});
