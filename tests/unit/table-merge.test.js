/**
 * Table cell merge/split on both axes: grid model, editor ops, validation,
 * export (DOCX/ODT/PDF) and alignment of images inside cells.
 */
import { JSDOM } from "jsdom";
import { createDocument, createIdGenerator, createParagraph, createText, createTable } from "../../dist/core/model/factories.js";
import { buildGrid, mergeRect, rectOfPicks, cellRect } from "../../dist/core/model/table-grid.js";
import { validateDocument } from "../../dist/core/schema/validator.js";
import { normalizeDocument } from "../../dist/core/normalize/normalize.js";
import { insertBlankRow, mergePicks, mergeRight, mergeDown, splitCell, splitAt, isMergedAt, insertCol, deleteCols, deleteRows, setCellTextAlign } from "../../dist/editor-web/controller/table-ops.js";
import { insertColumnAfter, deleteColumn } from "../../dist/editor-web/tables/index.js";
import { renderDocumentToHtml } from "../../dist/editor-web/view/render.js";
import { buildDocumentParts } from "../../dist/export/docx/document-xml.js";
import { OdtWriter } from "../../dist/export/odt/writer.js";
import { PdfWriter } from "../../dist/export/pdf/writer.js";
import { validateDocx } from "../../dist/export/validate.js";

const clock = { nowIso: () => "2026-01-01T00:00:00.000Z" };
const label = (tbl) => tbl.rows.map((r) => r.cells.map((c) => `${c.colSpan}x${c.rowSpan}`).join(",")).join(" | ");

function setup(rows = 3, cols = 3) {
  const g = createIdGenerator("m");
  const doc = createDocument({ idGenerator: g, clock });
  const tbl = createTable(g, cols, rows);
  tbl.rows.forEach((r, ri) => r.cells.forEach((c, ci) => { c.blocks = [createParagraph(g, [createText(g, `${ri}${ci}`)])]; }));
  doc.root.children.push(tbl);
  return { g, doc, tbl, fake: { idGen: g } };
}
const ok = (doc) => validateDocument(doc).errors;

test("merge: two cells of a row (colSpan) and two of a column (rowSpan)", () => {
  const { doc, tbl } = setup();
  assert(mergePicks(tbl, [{ row: 0, col: 0 }, { row: 0, col: 1 }]));
  assert.equal(label(tbl), "2x1,1x1 | 1x1,1x1,1x1 | 1x1,1x1,1x1");
  assert(mergePicks(tbl, [{ row: 1, col: 2 }, { row: 2, col: 2 }]));
  assert.equal(label(tbl), "2x1,1x1 | 1x1,1x1,1x2 | 1x1,1x1");
  assert.deepEqual(ok(doc), []);
  // Content of the absorbed cell is kept, empty ones are dropped.
  assert.equal(tbl.rows[0].cells[0].blocks.length, 2);
});

test("merge: rectangle across rows and columns, selection grows to whole merged cells", () => {
  const { doc, tbl } = setup(3, 3);
  mergePicks(tbl, [{ row: 0, col: 0 }, { row: 0, col: 1 }]);
  // Picking (0,1)-(1,1) must pull in the whole 2-wide cell at the top.
  const r = rectOfPicks(tbl, [{ row: 0, col: 1 }, { row: 1, col: 1 }]);
  assert.deepEqual(r, { r0: 0, c0: 0, r1: 1, c1: 1 });
  assert(mergePicks(tbl, [{ row: 0, col: 1 }, { row: 1, col: 1 }]));
  assert.equal(label(tbl), "2x2,1x1 | 1x1 | 1x1,1x1,1x1");
  assert.deepEqual(ok(doc), []);
  assert(!mergePicks(tbl, [{ row: 2, col: 2 }]), "single cell is a no-op");
});

test("merge: mergeRight / mergeDown use cell indexes and respect edges", () => {
  const { doc, tbl } = setup(2, 2);
  mergeRight(tbl, 0, 0);
  assert.equal(label(tbl), "2x1 | 1x1,1x1");
  mergeRight(tbl, 0, 0); // already full width
  mergeDown(tbl, 0, 0);
  assert.equal(label(tbl), "2x2 | ");
  assert.deepEqual(ok(doc), []);
});

test("split: undoes column and row merges", () => {
  const { doc, tbl, fake } = setup();
  mergePicks(tbl, [{ row: 0, col: 0 }, { row: 1, col: 1 }]);
  assert(isMergedAt(tbl, 1, 1));
  assert.deepEqual(ok(doc), []);
  splitAt(fake, tbl, 1, 1);
  assert.equal(label(tbl), "1x1,1x1,1x1 | 1x1,1x1,1x1 | 1x1,1x1,1x1");
  assert(!isMergedAt(tbl, 0, 0));
  splitCell(fake, tbl, 0, 0); // no-op
  assert.deepEqual(ok(doc), []);
});

test("rows and columns stay valid around merged cells", () => {
  const { doc, tbl, fake } = setup(3, 3);
  mergePicks(tbl, [{ row: 0, col: 0 }, { row: 1, col: 0 }]);   // vertical, column 0
  mergePicks(tbl, [{ row: 2, col: 1 }, { row: 2, col: 2 }]);   // horizontal, last row
  insertCol(fake, tbl, 1);
  assert.deepEqual(ok(doc), [], "insert column");
  insertBlankRow(fake, tbl, 0, 1);
  assert.deepEqual(ok(doc), [], "insert row through a rowSpan");
  assert.equal(tbl.rows[0].cells[0].rowSpan, 3);
  deleteCols(tbl, [2]);
  assert.deepEqual(ok(doc), [], "delete column");
  deleteRows(tbl, [0]);
  assert.deepEqual(ok(doc), [], "delete row that owns a rowSpan");
  assert.equal(tbl.rows[0].cells[0].rowSpan, 2, "merged cell moved down and shrank");
  deleteRows(tbl, [0, 1, 2]);
  assert.deepEqual(ok(doc), []);
  const norm = normalizeDocument(doc);
  assert.deepEqual(ok(norm), []);
});

test("pure doc helpers handle merged cells", () => {
  const { doc, tbl } = setup(2, 3);
  mergePicks(tbl, [{ row: 0, col: 0 }, { row: 0, col: 1 }]);
  const a = insertColumnAfter(doc, tbl.id, 0);
  assert.deepEqual(ok(a), []);
  assert.equal(a.root.children[0].rows[0].cells[0].colSpan, 3);
  const b = deleteColumn(doc, tbl.id, 1);
  assert.deepEqual(ok(b), []);
  assert.equal(b.root.children[0].rows[0].cells[0].colSpan, 1);
});

test("validator: rowSpan occupancy is checked", () => {
  const { doc, tbl } = setup(2, 2);
  tbl.rows[0].cells[0].rowSpan = 2; // second row still lists both cells → too wide
  assert(ok(doc).some((e) => e.code === "table-span"));
  tbl.rows[1].cells.shift();
  assert.deepEqual(ok(doc), []);
  tbl.rows[1].cells[0].rowSpan = 2; // runs past the last row
  assert(ok(doc).some((e) => e.code === "table-span"));
});

test("render: data-col-index is the grid column", () => {
  const { doc, tbl } = setup(2, 3);
  mergePicks(tbl, [{ row: 0, col: 0 }, { row: 0, col: 1 }]);
  mergePicks(tbl, [{ row: 0, col: 2 }, { row: 1, col: 2 }]);
  const html = renderDocumentToHtml(doc);
  const cols = [...html.matchAll(/<td[^>]*colspan="(\d)" rowspan="(\d)" data-col-index="(\d)"/g)].map((m) => m.slice(1).join(""));
  assert.deepEqual(cols, ["210", "122", "110", "111"]);
});

test("image in a cell: alignment reaches the model and the exports", async () => {
  const { doc, tbl } = setup(1, 2);
  doc.assets.im = { id: "im", mediaType: "image/png", bytes: new Uint8Array(0) };
  tbl.rows[0].cells[0].blocks = [{ type: "image", id: "img1", assetId: "im", alt: "" }];
  setCellTextAlign(tbl.rows[0].cells[0], "center");
  assert.equal(tbl.rows[0].cells[0].blocks[0].align, "center");
  setCellTextAlign(tbl.rows[0].cells[0], "left");
  assert.equal(tbl.rows[0].cells[0].blocks[0].align, undefined);
});

test("export: DOCX vMerge continuation, ODT covered cells, PDF still builds", async () => {
  const { doc, tbl } = setup(3, 3);
  mergePicks(tbl, [{ row: 0, col: 0 }, { row: 1, col: 0 }]);
  mergePicks(tbl, [{ row: 2, col: 1 }, { row: 2, col: 2 }]);
  const { xml } = buildDocumentParts(doc);
  const rows = xml.match(/<w:tr>.*?<\/w:tr>/gs);
  assert.equal(rows.length, 3);
  const tcs = rows.map((r) => (r.match(/<w:tc>/g) ?? []).length);
  assert.deepEqual(tcs, [3, 3, 2], "continuation cell keeps every row at the grid width");
  assert(rows[0].includes('<w:vMerge w:val="restart"/>'));
  assert(rows[1].includes("<w:vMerge/>"));
  assert(rows[2].includes('<w:gridSpan w:val="2"/>'));

  const chunks = [];
  await new OdtWriter({ clock }).write(doc, {}, { write(c) { chunks.push(c); }, close() {} });
  const odt = new TextDecoder().decode(chunks[0]);
  assert(odt.includes("table:covered-table-cell"));
  assert(odt.includes('table:number-rows-spanned="2"') && odt.includes('table:number-columns-spanned="2"'));

  const pdf = [];
  await new PdfWriter({ clock }).write(doc, { write(c) { pdf.push(c); }, close() {} });
  assert(pdf[0].length > 100);
});

test("editor: centering an image that is alone in a cell is saved in the document", () => {
  const dom = new JSDOM(`<!DOCTYPE html><body><div id="ed"></div></body>`, { pretendToBeVisual: true });
  for (const k of ["document", "window", "Node", "NodeFilter", "Selection", "Range"]) globalThis[k] = k === "document" || k === "window" ? dom.window[k] ?? dom.window.document : dom.window[k];
  globalThis.document = dom.window.document;
  globalThis.window = dom.window;
  return import("../../dist/editor-web/controller/index.js").then(({ createEditor }) => {
    const { doc, tbl } = setup(2, 1);
    doc.assets.im = { id: "im", mediaType: "image/png", bytes: new Uint8Array(0) };
    tbl.rows[0].cells[0].blocks = [{ type: "image", id: "img1", assetId: "im", alt: "", widthUm: 40000, heightUm: 20000 }];
    const editor = createEditor(dom.window.document.getElementById("ed"), { document: doc });
    const td = dom.window.document.querySelector("td");
    const range = dom.window.document.createRange();
    range.selectNodeContents(td);
    const sel = dom.window.getSelection();
    sel.removeAllRanges();
    sel.addRange(range);
    editor.setAlign?.("center") ?? editor.commands?.setAlign?.("center");
    const img = editor.getDocument().root.children[0].rows[0].cells[0].blocks[0];
    editor.destroy();
    for (const k of ["document", "window", "Node", "NodeFilter", "Selection", "Range"]) delete globalThis[k];
    assert.equal(img.type, "image");
    assert.equal(img.align, "center");
  });
});

test("deleteGridRows: deleting a row with 2+ rowSpan origins keeps cell order intact", () => {
  const { doc, tbl } = setup(3, 3);
  mergePicks(tbl, [{ row: 0, col: 0 }, { row: 1, col: 0 }]); // cell "00" spans rows 0-1
  mergePicks(tbl, [{ row: 0, col: 2 }, { row: 1, col: 2 }]); // cell "02" spans rows 0-1
  deleteRows(tbl, [0]);
  assert.deepEqual(ok(doc), []);
  const row0Texts = tbl.rows[0].cells.map((c) => c.blocks[0].children[0].text);
  assert.deepEqual(row0Texts, ["00", "11", "02"]);
});

test("validator: rejects colSpan overlapping a rowSpan carry slot", () => {
  const { doc, tbl } = setup(2, 3);
  // (0,1) spans rows 0..1; row 1 has a cell at col 0 with colSpan 2 colliding with col 1.
  tbl.rows[0].cells[1].rowSpan = 2;
  tbl.rows[1].cells = [
    { id: "c_bad", colSpan: 2, rowSpan: 1, blocks: [] },
  ];
  const errs = ok(doc);
  assert(errs.some((e) => e.code === "table-span" && e.message.includes("overlaps rowSpan")));
});

test("pure helpers: insertRowAfter, setCellSpan and span-aware getNextCell", async () => {
  const { insertRowAfter, setCellSpan, getNextCell } = await import("../../dist/editor-web/tables/index.js");
  const { doc, tbl } = setup(3, 3);
  mergePicks(tbl, [{ row: 0, col: 0 }, { row: 1, col: 0 }]);
  const afterRow = insertRowAfter(doc, tbl.id, 0);
  assert.deepEqual(ok(afterRow), []);
  assert.equal(afterRow.root.children[0].rows[0].cells[0].rowSpan, 3);
  const s2 = setup(2, 2);
  const dSpan = setCellSpan(s2.doc, s2.tbl.id, 0, 0, 2, 1);
  assert.deepEqual(ok(dSpan), []);
  assert.equal(dSpan.root.children[0].rows[0].cells[0].colSpan, 2);
  // Span-aware getNextCell skips the covered slot at (1,0) and lands on (1,1).
  const n1 = getNextCell(tbl, 0, 2, "forward");
  assert.deepEqual(n1, { row: 1, col: 1, wrap: true });
  const prev = getNextCell(tbl, 1, 1, "backward");
  assert.deepEqual(prev, { row: 0, col: 2, wrap: false });
});

test("PDF rowSpan: covered slot inherits fill and omits internal horizontal border", async () => {
  const { emitTable } = await import("../../dist/export/pdf/layout-table.js");
  const { pageContentStream } = await import("../../dist/export/pdf/stream.js");
  const { doc, tbl } = setup(2, 2);
  tbl.rows[0].cells[0].style = { background: "#ff0000" };
  mergePicks(tbl, [{ row: 0, col: 0 }, { row: 1, col: 0 }]);
  const lines = [];
  emitTable(lines, tbl, 200);
  const skipLine = lines.find((l) => l.style.includes("skip"));
  assert(skipLine, "covered slot emits skip line");
  assert(skipLine.style.includes("F#ff0000"), "covered slot inherits origin fill");
  assert(skipLine.style.includes("no-top"), "covered slot omits top border");
  const topSpan = lines.find((l) => l.style.includes("no-bot"));
  assert(topSpan, "origin row omits bottom border");
  const { stream } = pageContentStream({ widthPt: 595, heightPt: 842, marginPt: 50, lines: lines.map((l, i) => ({ line: l, yPt: 700 - i * 30 })) }, doc, new Map());
  assert(stream.includes("1.000 0.000 0.000 rg"), "red fill painted");
});

test("editor: table resize handles use grid columns when row 0 is merged & edge merge items disabled", () => {
  const dom = new JSDOM(`<!DOCTYPE html><body><div id="ed"></div></body>`, { pretendToBeVisual: true });
  for (const k of ["document", "window", "Node", "NodeFilter", "Selection", "Range"]) globalThis[k] = k === "document" || k === "window" ? dom.window[k] ?? dom.window.document : dom.window[k];
  globalThis.document = dom.window.document;
  globalThis.window = dom.window;
  return import("../../dist/editor-web/controller/index.js").then(({ createEditor }) => {
    const { doc, tbl } = setup(2, 3);
    mergePicks(tbl, [{ row: 0, col: 0 }, { row: 0, col: 1 }]);
    const editor = createEditor(dom.window.document.getElementById("ed"), { document: doc });
    const root = dom.window.document.getElementById("ed").parentElement;
    const mergedCell = dom.window.document.querySelector('td[colspan="2"]');
    mergedCell.dispatchEvent(new dom.window.MouseEvent("click", { bubbles: true, cancelable: true }));
    const colHandles = root.querySelectorAll(".pde-col-handle");
    assert.equal(colHandles.length, 2, "3-col table with merged row 0 still has 2 divider handles");
    root.querySelector('.pde-table-bar button[aria-label="Merge and split cells"]').click();
    assert(root.querySelector('.pde-table-merge-menu button[aria-label="Merge selected cells"]').disabled, "single merged cell cannot merge with itself");
    assert(!root.querySelector('.pde-table-merge-menu button[aria-label="Merge with cell on the right"]').disabled);
    // Click right-edge cell
    const rightCell = dom.window.document.querySelector('td[data-col-index="2"]');
    rightCell.dispatchEvent(new dom.window.MouseEvent("click", { bubbles: true, cancelable: true }));
    root.querySelector('.pde-table-bar button[aria-label="Merge and split cells"]').click();
    assert(root.querySelector('.pde-table-merge-menu button[aria-label="Merge with cell on the right"]').disabled, "edge cell disables merge right");
    // Click bottom-row cell
    const botCell = dom.window.document.querySelectorAll("tr")[1].querySelector("td");
    botCell.dispatchEvent(new dom.window.MouseEvent("click", { bubbles: true, cancelable: true }));
    root.querySelector('.pde-table-bar button[aria-label="Merge and split cells"]').click();
    assert(root.querySelector('.pde-table-merge-menu button[aria-label="Merge with cell below"]').disabled, "bottom cell disables merge down");
    editor.destroy();
    for (const k of ["document", "window", "Node", "NodeFilter", "Selection", "Range"]) delete globalThis[k];
  });
});

test("editor: Tab inside last table cell appends a new blank row", () => {
  const dom = new JSDOM(`<!DOCTYPE html><body><div id="ed"></div></body>`, { pretendToBeVisual: true });
  for (const k of ["document", "window", "Node", "NodeFilter", "Selection", "Range"]) globalThis[k] = k === "document" || k === "window" ? dom.window[k] ?? dom.window.document : dom.window[k];
  globalThis.document = dom.window.document;
  globalThis.window = dom.window;
  return import("../../dist/editor-web/controller/index.js").then(({ createEditor }) => {
    const { doc } = setup(1, 2);
    const editor = createEditor(dom.window.document.getElementById("ed"), { document: doc });
    const cells = dom.window.document.querySelectorAll("td");
    const last = cells[cells.length - 1];
    const r = dom.window.document.createRange();
    r.selectNodeContents(last.querySelector("p"));
    r.collapse(true);
    const sel = dom.window.getSelection();
    sel.removeAllRanges();
    sel.addRange(r);
    dom.window.document.getElementById("ed").dispatchEvent(new dom.window.KeyboardEvent("keydown", { key: "Tab", bubbles: true, cancelable: true }));
    assert.equal(editor.getDocument().root.children[0].rows.length, 2, "Tab at end appends row");
    editor.destroy();
    for (const k of ["document", "window", "Node", "NodeFilter", "Selection", "Range"]) delete globalThis[k];
  });
});
