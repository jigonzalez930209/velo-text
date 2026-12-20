import type { TextMarks } from "../../core/model/types.js";
import { snapOfficeHex } from "../../core/model/office-colors.js";
import type { EditorState } from "./types.js";
import { BLOCK_SEL } from "./types.js";
import { resolveDocumentFont } from "../../fonts/catalog.js";

function exec(s: EditorState, cmd: string, value?: string): void {
  try { s.ownerDoc.execCommand(cmd, false, value as never); } catch { /* ignore */ }
}

export interface SavedTextSelection {
  blockId: string;
  start: number;
  end: number;
}

function blockForSelection(s: EditorState, blockId?: string): HTMLElement {
  if (blockId) {
    const el = s.container.querySelector(`[data-node-id="${blockId}"]`) as HTMLElement | null;
    if (el && s.container.contains(el)) return el;
  }
  return s.currentBlockEl() ?? s.container;
}

export function captureTextSelection(s: EditorState): SavedTextSelection | null {
  const sel = s.selection();
  if (!sel?.rangeCount || sel.isCollapsed) return null;
  const block = s.currentBlockEl() ?? s.container;
  const offsets = rangeTextOffsets(block, sel.getRangeAt(0));
  if (!offsets) return null;
  const blockId = block.getAttribute("data-node-id") ?? "";
  if (!blockId) return null;
  return { blockId, ...offsets };
}

export function restoreTextSelection(s: EditorState, saved: SavedTextSelection): Range {
  const block = blockForSelection(s, saved.blockId);
  const range = rangeFromTextOffsets(block, saved.start, saved.end);
  const sel = s.selection();
  sel?.removeAllRanges();
  sel?.addRange(range);
  return range;
}

export function captureTextOffsets(s: EditorState): { start: number; end: number } | null {
  const saved = captureTextSelection(s);
  return saved ? { start: saved.start, end: saved.end } : null;
}

export function restoreTextOffsets(s: EditorState, saved: { start: number; end: number }): Range {
  const blockId = s.currentBlockEl()?.getAttribute("data-node-id") ?? "";
  return restoreTextSelection(s, { blockId, ...saved });
}

function rangeTextOffsets(root: Node, range: Range): { start: number; end: number } | null {
  const doc = root.ownerDocument;
  if (!doc) return null;
  const probe = doc.createRange();
  probe.selectNodeContents(root);
  probe.setEnd(range.startContainer, range.startOffset);
  const start = probe.toString().length;
  probe.setEnd(range.endContainer, range.endOffset);
  const end = probe.toString().length;
  return start === end ? null : { start, end };
}

function rangeFromTextOffsets(root: Node, start: number, end: number): Range {
  const doc = root.ownerDocument;
  if (!doc) throw new Error("missing document");
  const range = doc.createRange();
  let count = 0;
  let haveStart = false;
  const visit = (node: Node): boolean => {
    if (node.nodeType === Node.TEXT_NODE) {
      const text = node.textContent ?? "";
      const next = count + text.length;
      if (!haveStart && next > start) {
        range.setStart(node, Math.max(0, start - count));
        haveStart = true;
      }
      if (haveStart && next >= end) {
        range.setEnd(node, Math.max(0, end - count));
        return true;
      }
      count = next;
      return false;
    }
    for (const child of node.childNodes) {
      if (visit(child)) return true;
    }
    return false;
  };
  visit(root);
  if (!haveStart) range.selectNodeContents(root);
  return range;
}

function fontFamilyElementsInRange(range: Range): HTMLElement[] {
  const root = range.commonAncestorContainer;
  const elements: HTMLElement[] = [];
  const visit = (node: Node) => {
    if (node.nodeType !== Node.ELEMENT_NODE) return;
    const el = node as HTMLElement;
    const tag = el.tagName;
    if ((tag === "FONT" || tag === "SPAN") && range.intersectsNode(el)) {
      if (tag === "FONT" || el.style.fontFamily) elements.push(el);
    }
    for (const child of el.childNodes) visit(child);
  };
  if (root.nodeType === Node.ELEMENT_NODE) visit(root);
  else if (root.parentElement) visit(root.parentElement);
  return elements.sort((a, b) => {
    if (a.contains(b)) return 1;
    if (b.contains(a)) return -1;
    return 0;
  });
}

function unwrapFontFamilyInRange(range: Range): void {
  for (const el of fontFamilyElementsInRange(range)) {
    const parent = el.parentNode;
    if (!parent) continue;
    while (el.firstChild) parent.insertBefore(el.firstChild, el);
    parent.removeChild(el);
  }
}

export function setColor(s: EditorState, color: string, savedSel?: SavedTextSelection | null): void {
  wrapTextMark(s, (el) => { el.style.color = color ? snapOfficeHex(color) : ""; }, savedSel);
}

export function setHighlight(s: EditorState, color: string, savedSel?: SavedTextSelection | null): void {
  wrapTextMark(s, (el) => { el.style.backgroundColor = color ? snapOfficeHex(color) : ""; }, savedSel);
}

function wrapTextMark(s: EditorState, apply: (el: HTMLElement) => void, savedSel?: SavedTextSelection | null): void {
  const saved = savedSel ?? captureTextSelection(s) ?? captureCollapsedBlockText(s, s.currentBlockEl());
  if (!saved) return;
  s.container.focus();
  const range = restoreTextSelection(s, saved);
  const span = s.ownerDoc.createElement("span");
  apply(span);
  try {
    range.surroundContents(span);
  } catch {
    const frag = range.extractContents();
    span.appendChild(frag);
    range.insertNode(span);
  }
  s.syncFromDom();
}

function captureCollapsedBlockText(s: EditorState, block: HTMLElement | null): SavedTextSelection | null {
  const blockId = block?.getAttribute("data-node-id");
  if (!block || !blockId) return null;
  if (!/^(P|H[1-6]|BLOCKQUOTE)$/.test(block.tagName)) return null;
  const len = (block.textContent ?? "").length;
  if (!len) return null;
  return { blockId, start: 0, end: len };
}

export function setFontFamily(s: EditorState, family: string, savedSel?: SavedTextSelection | null): void {
  const saved = savedSel ?? captureTextSelection(s);
  if (!saved) return;
  const canon = resolveDocumentFont(family)?.cssName ?? family;
  const block = blockForSelection(s, saved.blockId);
  s.container.focus();
  const working = restoreTextSelection(s, saved);
  unwrapFontFamilyInRange(working);
  const range = rangeFromTextOffsets(block, saved.start, saved.end);
  const span = s.ownerDoc.createElement("span");
  span.style.fontFamily = `"${canon}"`;
  try {
    range.surroundContents(span);
  } catch {
    const frag = range.extractContents();
    span.appendChild(frag);
    range.insertNode(span);
  }
  const sel = s.selection();
  sel?.removeAllRanges();
  const next = s.ownerDoc.createRange();
  next.selectNodeContents(span);
  sel?.addRange(next);
  s.syncFromDom();
}

export function setFontSizePt(s: EditorState, pt: number, savedSel?: SavedTextSelection | null): void {
  const saved = savedSel ?? captureTextSelection(s);
  if (!saved) return;
  s.container.focus();
  const range = restoreTextSelection(s, saved);
  const span = s.ownerDoc.createElement("span");
  span.style.fontSize = `${Math.max(8, Math.min(72, pt))}pt`;
  try {
    range.surroundContents(span);
  } catch {
    const frag = range.extractContents();
    span.appendChild(frag);
    range.insertNode(span);
  }
  s.syncFromDom();
}

export function indent(s: EditorState, delta: number): void {
  const sel = s.selection();
  const anchor = sel?.anchorNode as Node | null;
  const anchorEl = anchor?.nodeType === Node.TEXT_NODE ? anchor.parentElement : (anchor as HTMLElement | null);
  const li = anchorEl?.closest?.("li") as HTMLElement | null;
  if (li && s.container.contains(li)) {
    if (delta > 0) {
      const prev = li.previousElementSibling as HTMLElement | null;
      if (prev && prev.tagName === "LI") {
        const parentList = li.parentElement;
        const listTag = parentList?.tagName === "OL" ? "ol" : "ul";
        let sub = Array.from(prev.children).find((c) => c.tagName === "UL" || c.tagName === "OL") as HTMLElement | undefined;
        if (!sub) {
          sub = s.ownerDoc.createElement(listTag);
          sub.setAttribute("data-node-id", s.idGen.next());
          sub.setAttribute("data-node-type", "list");
          prev.appendChild(sub);
        }
        sub.appendChild(li);
        s.syncFromDom(false);
      }
    } else if (delta < 0) {
      const subList = li.parentElement;
      const parentLi = subList?.parentElement;
      const grandList = parentLi?.parentElement;
      if (subList && parentLi && parentLi.tagName === "LI" && grandList && (grandList.tagName === "UL" || grandList.tagName === "OL")) {
        grandList.insertBefore(li, parentLi.nextSibling);
        if (!subList.querySelector("li")) subList.remove();
        s.syncFromDom(false);
      }
    }
    return;
  }
  const el = s.currentBlockEl();
  if (!el || el.tagName !== "P") return;
  const cur = Number(el.getAttribute("data-indent-level") || "0");
  const next = Math.max(0, Math.min(6, cur + delta));
  el.setAttribute("data-indent-level", String(next));
  el.style.paddingLeft = next ? `${next * 1.5}em` : "";
  s.syncFromDom();
}

export function insertLink(s: EditorState, href: string): void {
  const url = href.trim();
  if (!/^https?:|^mailto:|^#/i.test(url)) return;
  s.container.focus();
  exec(s, "createLink", url);
  s.syncFromDom();
}

export function marksFromElement(el: HTMLElement): TextMarks {
  const m: TextMarks = {};
  const color = el.style.color;
  const bg = el.style.backgroundColor;
  const fs = el.style.fontSize;
  const ff = el.style.fontFamily;
  if (color) m.color = color;
  if (bg) m.background = bg;
  if (fs) {
    const n = parseFloat(fs);
    if (fs.endsWith("px")) m.fontSizePt = Math.round(n * 72 / 96);
    else if (Number.isFinite(n)) m.fontSizePt = n;
  }
  if (ff) {
    const raw = ff.replace(/['"]/g, "").split(",")[0]?.trim();
    m.fontFamily = resolveDocumentFont(raw)?.cssName ?? raw;
  }
  return m;
}

export { BLOCK_SEL };
