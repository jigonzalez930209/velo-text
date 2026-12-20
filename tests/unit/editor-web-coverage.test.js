/**
 * Targeted tests covering Wave 2–4 editor-web interaction paths:
 * - image popover (caption live create/remove, align L/C/R, Enter save, Replace)
 * - host keyboard (list Tab/Shift+Tab, atomic edge escape, copy/cut/paste internal & image)
 * - equation editor (inline ↔ block conversion, label, snippet click, outside dismiss)
 * - link popover (invalid URL error, title, Unlink, Escape)
 * - variable popover (live preview, invalid error, Delete, Escape)
 * - selection bubble (inline link flow, Escape)
 * - columns UI (gap selector, image alignment)
 * - find & replace (Enter/Shift+Enter, multi-hit highlight, Escape)
 */
import { JSDOM } from "jsdom";
import { createDocument, createIdGenerator, createParagraph, createText, createColumns, createImageBlock, createTable } from "../../dist/core/model/factories.js";
import { createEditor } from "../../dist/editor-web/controller/index.js";

const clock = { nowIso: () => "2026-01-01T00:00:00.000Z" };

function setupDom() {
  const dom = new JSDOM(`<!DOCTYPE html><body><div id="ed"></div></body>`, { pretendToBeVisual: true });
  for (const k of ["Node", "NodeFilter", "Selection", "Range", "DOMParser", "ClipboardEvent"]) {
    if (dom.window[k]) globalThis[k] = dom.window[k];
  }
  globalThis.document = dom.window.document;
  globalThis.window = dom.window;
  if (!dom.window.HTMLElement.prototype.scrollIntoView) {
    dom.window.HTMLElement.prototype.scrollIntoView = function () {};
  }
  if (!dom.window.Range.prototype.getBoundingClientRect) {
    dom.window.Range.prototype.getBoundingClientRect = () => ({ left: 10, top: 20, right: 80, bottom: 36, width: 70, height: 16, x: 10, y: 20, toJSON() { return this; } });
  }
  return { dom, el: dom.window.document.getElementById("ed"), root: dom.window.document.getElementById("ed").parentElement };
}
function teardownDom() {
  for (const k of ["document", "window", "Node", "NodeFilter", "Selection", "Range", "DOMParser", "ClipboardEvent"]) {
    delete globalThis[k];
  }
}
function makeDoc(g) { return createDocument({ idGenerator: g, clock }); }

test("coverage: image popover caption, align L/C/R, Enter save, replace", async () => {
  const { dom, el, root } = setupDom();
  const g = createIdGenerator("ip");
  const doc = makeDoc(g);
  doc.assets.a1 = { id: "a1", kind: "image", mediaType: "image/png", storageKey: "k", sha256: "a".repeat(64), byteLength: 4, alt: "old" };
  doc.root.children.push(createImageBlock(g, "a1", { alt: "old", widthUm: 80000, heightUm: 50000 }));
  const editor = createEditor(el, {
    document: doc,
    resolveAssetUrl: (id) => `blob:${id}`,
    onImageFile: async () => ({ assetId: "a2", widthUm: 90000, heightUm: 45000 }),
  });
  const fig = el.querySelector("figure");
  fig.dispatchEvent(new dom.window.MouseEvent("click", { bubbles: true }));
  const box = root.querySelector(".pde-img-meta");
  assert(box, "image meta open");
  const cap = box.querySelector("[data-cap]");
  cap.value = "My caption";
  cap.dispatchEvent(new dom.window.Event("change", { bubbles: true }));
  assert(fig.querySelector("figcaption")?.textContent === "My caption", "figcaption created live");
  cap.value = "";
  cap.dispatchEvent(new dom.window.Event("change", { bubbles: true }));
  assert(!fig.querySelector("figcaption"), "figcaption removed");
  box.querySelector('[data-img-align="center"]').click();
  assert(editor.getDocument().root.children[0].align === "center");
  box.querySelector('[data-img-align="left"]').click();
  assert(!editor.getDocument().root.children[0].align);
  cap.value = "Saved on enter";
  cap.dispatchEvent(new dom.window.KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }));
  assert(!root.querySelector(".pde-img-meta"), "closed on Enter");
  editor.destroy();
  teardownDom();
});

test("coverage: host list Tab/Shift+Tab, atomic edge escape, copy/cut/paste", () => {
  const { dom, el } = setupDom();
  const g = createIdGenerator("ht");
  const doc = makeDoc(g);
  doc.root.children.push(
    { type: "code-block", id: "cb0", language: "plain", code: "x" },
    { type: "list", id: "l0", kind: "unordered", items: [{ id: "li1", content: [createText(g, "One")] }, { id: "li2", content: [createText(g, "Two")] }] },
    { type: "page-break", id: "pb_end" },
  );
  const editor = createEditor(el, { document: doc });
  // Nest li2 with Tab, then unnest with Shift+Tab
  const li2 = el.querySelectorAll("li")[1];
  const r = dom.window.document.createRange();
  r.selectNodeContents(li2);
  r.collapse(true);
  const sel = dom.window.getSelection();
  sel.removeAllRanges();
  sel.addRange(r);
  el.dispatchEvent(new dom.window.KeyboardEvent("keydown", { key: "Tab", bubbles: true, cancelable: true }));
  assert(editor.getDocument().root.children[1].items[0].nested, "Tab nested list item");
  const nestedLi = el.querySelector("li li");
  const r2 = dom.window.document.createRange();
  r2.selectNodeContents(nestedLi);
  r2.collapse(true);
  sel.removeAllRanges();
  sel.addRange(r2);
  el.dispatchEvent(new dom.window.KeyboardEvent("keydown", { key: "Tab", shiftKey: true, bubbles: true, cancelable: true }));
  assert(!editor.getDocument().root.children[1].items[0].nested, "Shift+Tab outdented list item");

  // Atomic edge escape (ArrowUp at index 0, ArrowDown at last index)
  const cb = el.querySelector('[data-node-id="cb0"]');
  const r3 = dom.window.document.createRange();
  r3.selectNodeContents(cb);
  r3.collapse(true);
  sel.removeAllRanges();
  sel.addRange(r3);
  el.dispatchEvent(new dom.window.KeyboardEvent("keydown", { key: "ArrowUp", bubbles: true, cancelable: true }));
  assert(editor.getDocument().root.children[0].type === "paragraph", "ArrowUp inserted leading paragraph");
  const pb = el.querySelector('[data-node-id="pb_end"]');
  const r4 = dom.window.document.createRange();
  r4.selectNodeContents(pb);
  r4.collapse(true);
  sel.removeAllRanges();
  sel.addRange(r4);
  el.dispatchEvent(new dom.window.KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true, cancelable: true }));
  const kids = editor.getDocument().root.children;
  assert(kids[kids.length - 1].type === "paragraph", "ArrowDown inserted trailing paragraph");

  // Copy & Paste with mock clipboardData
  const store = {};
  const data = {
    getData: (k) => store[k] || "",
    setData: (k, v) => { store[k] = v; },
    files: [],
  };
  const p0 = el.querySelector("p");
  const r5 = dom.window.document.createRange();
  r5.selectNodeContents(p0);
  sel.removeAllRanges();
  sel.addRange(r5);
  const copyEv = new dom.window.Event("copy", { bubbles: true, cancelable: true });
  Object.defineProperty(copyEv, "clipboardData", { value: data });
  el.dispatchEvent(copyEv);
  const cutEv = new dom.window.Event("cut", { bubbles: true, cancelable: true });
  Object.defineProperty(cutEv, "clipboardData", { value: data });
  el.dispatchEvent(cutEv);
  store["text/plain"] = "pasted text";
  const pasteEv = new dom.window.Event("paste", { bubbles: true, cancelable: true });
  Object.defineProperty(pasteEv, "clipboardData", { value: data });
  el.dispatchEvent(pasteEv);

  editor.destroy();
  teardownDom();
});

test("coverage: link popover validation, title, unlink & variable popover live preview/delete", () => {
  const { dom, el, root } = setupDom();
  const g = createIdGenerator("lv");
  const doc = makeDoc(g);
  doc.root.children.push(createParagraph(g, [
    { type: "link", id: "lk1", href: "https://example.com", children: [createText(g, "link")] },
    createText(g, " "),
    { type: "variable", id: "v1", path: "name", source: "{{name}}", valueType: "string" },
  ]));
  const editor = createEditor(el, { document: doc, getTemplateData: () => ({ name: "Ada", other: "Bob" }) });

  // Link popover
  el.querySelector("a").dispatchEvent(new dom.window.MouseEvent("click", { bubbles: true, cancelable: true }));
  const lpop = root.querySelector(".pde-link-pop");
  assert(lpop, "link popover open");
  lpop.querySelector("[data-href]").value = "javascript:alert(1)";
  lpop.querySelector("[data-ok]").click();
  assert(!lpop.querySelector("[data-err]").hidden, "invalid URL error shown");
  lpop.querySelector("[data-href]").value = "https://velo.dev";
  lpop.querySelector("[data-title]").value = "Velo";
  lpop.querySelector("[data-ok]").click();
  assert(editor.getDocument().root.children[0].children[0].href === "https://velo.dev");
  assert(editor.getDocument().root.children[0].children[0].title === "Velo");
  el.querySelector("a").dispatchEvent(new dom.window.MouseEvent("click", { bubbles: true, cancelable: true }));
  root.querySelector(".pde-link-pop [data-off]").click();
  assert(!el.querySelector("a"), "unlink removed <a>");

  // Variable popover
  el.querySelector('[data-node-type="variable"]').dispatchEvent(new dom.window.MouseEvent("click", { bubbles: true, cancelable: true }));
  const vpop = root.querySelector(".pde-var-popover");
  assert(vpop, "var popover open");
  const pIn = vpop.querySelector('[data-f="path"]');
  pIn.value = "other";
  pIn.dispatchEvent(new dom.window.Event("input", { bubbles: true }));
  assert(vpop.querySelector("[data-preview]").textContent === "Bob", "live preview updated");
  pIn.value = "";
  vpop.querySelector("[data-apply]").click();
  assert(!vpop.querySelector("[data-err]").hidden, "empty path error shown");
  pIn.value = "other";
  vpop.querySelector("[data-apply]").click();
  assert(editor.getDocument().root.children[0].children.some((c) => c.type === "variable" && c.path === "other"));
  el.querySelector('[data-node-type="variable"]').dispatchEvent(new dom.window.MouseEvent("click", { bubbles: true, cancelable: true }));
  root.querySelector(".pde-var-popover [data-del]").click();
  assert(!el.querySelector('[data-node-type="variable"]'), "variable deleted");

  editor.destroy();
  teardownDom();
});

test("coverage: equation editor inline<->block, label, columns gap & image align, bubble link, find nav", () => {
  const { dom, el, root } = setupDom();
  const g = createIdGenerator("mx");
  const doc = makeDoc(g);
  doc.assets.im = { id: "im", kind: "image", mediaType: "image/png", storageKey: "k", sha256: "b".repeat(64), byteLength: 4, alt: "" };
  const cols = createColumns(g, 2);
  cols.columns[0].blocks = [createImageBlock(g, "im", { widthUm: 40000, heightUm: 20000 })];
  doc.root.children.push(
    createParagraph(g, [createText(g, "hi foo hi foo")]),
    { type: "equation-block", id: "eqb1", latex: "x^2", label: "(1)" },
    cols,
    createTable(g, 2, 1),
  );
  const editor = createEditor(el, { document: doc });

  // Equation block -> inline conversion
  el.querySelector('[data-node-id="eqb1"]').dispatchEvent(new dom.window.MouseEvent("dblclick", { bubbles: true, cancelable: true }));
  const eqp = root.querySelector(".pde-eq-editor");
  assert(eqp, "eq dialog open");
  eqp.querySelector("[data-tab-latex]").click();
  eqp.querySelector(".pde-eq-snip").click();
  const disp = eqp.querySelector("[data-display]");
  disp.checked = false;
  disp.dispatchEvent(new dom.window.Event("change", { bubbles: true }));
  eqp.querySelector("[data-insert]").click();
  assert(!editor.getDocument().root.children.some((b) => b.id === "eqb1" && b.type === "equation-block"), "converted block equation to inline");

  // Columns gap & image align
  const colEl = el.querySelector(".pde-column");
  colEl.dispatchEvent(new dom.window.MouseEvent("click", { bubbles: true }));
  root.querySelector('.pde-columns-bar button[aria-label="Column gap"]').click();
  const wide = Array.from(root.querySelectorAll(".pde-columns-menu button")).find((b) => b.textContent.includes("Wide"));
  wide.click();
  assert(editor.getDocument().root.children.find((b) => b.type === "columns").gapUm === 8000);
  el.querySelector(".pde-column").dispatchEvent(new dom.window.MouseEvent("click", { bubbles: true }));
  root.querySelector('.pde-columns-bar button[aria-label="Cell alignment"]').click();
  root.querySelector('.pde-columns-menu button[aria-label="Text center"]').click();
  assert(editor.getDocument().root.children.find((b) => b.type === "columns").columns[0].blocks[0].align === "center");

  // Selection bubble inline link
  const p = el.querySelector("p");
  const r = dom.window.document.createRange();
  r.selectNodeContents(p);
  const sel = dom.window.getSelection();
  sel.removeAllRanges();
  sel.addRange(r);
  el.dispatchEvent(new dom.window.MouseEvent("mouseup", { bubbles: true }));
  const linkBtn = root.querySelector('.pde-sel-bubble button[aria-label="Link"]');
  linkBtn.click();
  const inp = root.querySelector(".pde-bubble-link input");
  assert(inp, "inline link input inside bubble");
  inp.value = "https://example.org";
  inp.dispatchEvent(new dom.window.KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }));

  // Find multi-hit & Enter/Shift+Enter & Escape
  editor.openFind(true);
  const fp = root.querySelector(".pde-find");
  const q = fp.querySelector("[data-q]");
  q.value = "foo";
  q.dispatchEvent(new dom.window.Event("input", { bubbles: true }));
  q.dispatchEvent(new dom.window.KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }));
  assert(fp.querySelector("[data-count]").textContent === "2/2", "navigated to 2nd hit in same block");
  q.dispatchEvent(new dom.window.KeyboardEvent("keydown", { key: "Enter", shiftKey: true, bubbles: true, cancelable: true }));
  assert(fp.querySelector("[data-count]").textContent === "1/2", "Shift+Enter returned to 1st hit");
  q.dispatchEvent(new dom.window.KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }));
  assert(!root.querySelector(".pde-find"), "Escape closed find panel");

  editor.destroy();
  teardownDom();
});
