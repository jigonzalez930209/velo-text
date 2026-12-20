import { latexToHtml } from "../../core/equation/index.js";
import type { BlockNode } from "../../core/model/types.js";
import { createText, createImageBlock, createTable, createParagraph, createHeading, createColumns } from "../../core/model/factories.js";
import type { EditorState, InsertBlockType } from "./types.js";
import { BLOCK_SEL } from "./types.js";
import { commitInsert, commitInsertMany, deleteCurrent, insertAfterId } from "./nesting.js";
import type { SavedTextSelection } from "./format-commands.js";
import { captureTextOffsets, captureTextSelection, indent, insertLink, restoreTextOffsets, setColor, setFontFamily, setFontSizePt, setHighlight } from "./format-commands.js";
import { syncImageResizeOverlay } from "./image-resize.js";

export function makeBlock(s: EditorState, type: InsertBlockType): BlockNode {
  const { idGen } = s;
  switch (type) {
    case "heading1": return createHeading(idGen, 1, [createText(idGen, "")]);
    case "heading2": return createHeading(idGen, 2, [createText(idGen, "")]);
    case "heading3": return createHeading(idGen, 3, [createText(idGen, "")]);
    case "heading4": return createHeading(idGen, 4, [createText(idGen, "")]);
    case "heading5": return createHeading(idGen, 5, [createText(idGen, "")]);
    case "heading6": return createHeading(idGen, 6, [createText(idGen, "")]);
    case "quote": return { type: "quote", id: idGen.next(), children: [createText(idGen, "")] };
    case "listUnordered": return { type: "list", id: idGen.next(), kind: "unordered", items: [{ id: idGen.next(), content: [createText(idGen, "")] }] };
    case "listOrdered": return { type: "list", id: idGen.next(), kind: "ordered", items: [{ id: idGen.next(), content: [createText(idGen, "")] }] };
    case "taskList": return { type: "list", id: idGen.next(), kind: "unordered", items: [{ id: idGen.next(), checked: false, content: [createText(idGen, "")] }] };
    case "table": return createTable(idGen, 2, 2);
    case "equationBlock": return { type: "equation-block", id: idGen.next(), latex: "E = mc^2" };
    case "codeBlock": return { type: "code-block", id: idGen.next(), code: "// code\n", language: "typescript", showLineNumbers: true, lineStart: 1 };
    case "callout": return { type: "callout", id: idGen.next(), variant: "info", title: "Note", children: [createParagraph(idGen, [createText(idGen, "")])] };
    case "tableOfContents": return { type: "table-of-contents", id: idGen.next(), maxDepth: 3, leaderStyle: "dots" };
    case "sectionBreak": return { type: "section-break", id: idGen.next(), settings: { orientation: "landscape" } };
    case "conditional": return { type: "conditional", id: idGen.next(), expression: "show", children: [createParagraph(idGen, [createText(idGen, "")])] };
    case "loop": return { type: "loop", id: idGen.next(), path: "items", alias: "item", children: [createParagraph(idGen, [createText(idGen, "")])] };
    case "pageBreak": return { type: "page-break", id: idGen.next() };
    case "horizontalRule": return { type: "horizontal-rule", id: idGen.next() };
    case "columns": return createColumns(idGen, 2);
    default: return createParagraph(idGen, [createText(idGen, "")]);
  }
}

function exec(s: EditorState, cmd: string, value?: string): void {
  try { s.ownerDoc.execCommand(cmd, false, value as never); } catch { /* ignore */ }
}

const MARK_CMDS: Record<string, string> = { bold: "bold", italic: "italic", underline: "underline", strike: "strikeThrough", code: "" };

export function bindCommands(s: EditorState) {
  function toggleTagWrap(tag: string): void {
    const sel = s.selection();
    if (!sel || sel.isCollapsed || sel.rangeCount === 0) return;
    const range = sel.getRangeAt(0);
    const startEl = range.startContainer.nodeType === Node.TEXT_NODE
      ? range.startContainer.parentElement
      : (range.startContainer as HTMLElement | null);
    const existing = startEl?.closest?.(tag) as HTMLElement | null;
    if (existing && s.container.contains(existing) && existing.contains(range.endContainer)) {
      const parent = existing.parentNode;
      if (!parent) return;
      const first = existing.firstChild;
      const last = existing.lastChild;
      while (existing.firstChild) parent.insertBefore(existing.firstChild, existing);
      parent.removeChild(existing);
      if (first && last) {
        const r = s.ownerDoc.createRange();
        r.setStartBefore(first);
        r.setEndAfter(last);
        sel.removeAllRanges();
        sel.addRange(r);
      }
      return;
    }
    const el = s.ownerDoc.createElement(tag);
    try { range.surroundContents(el); } catch {
      const frag = range.extractContents();
      el.appendChild(frag);
      range.insertNode(el);
    }
    sel.removeAllRanges();
    const r = s.ownerDoc.createRange();
    r.selectNodeContents(el);
    sel.addRange(r);
  }

  function insertInlineAtCaret(el: HTMLElement): void {
    s.container.focus();
    const sel = s.selection();
    let range: Range;
    const current = sel && sel.rangeCount ? sel.getRangeAt(0) : null;
    // Only a caret inside the editor counts (a dialog's textarea may hold the selection).
    if (current && s.container.contains(current.startContainer)) { range = current; range.collapse(false); }
    else { range = s.ownerDoc.createRange(); range.selectNodeContents(s.container); range.collapse(false); }
    range.insertNode(el);
    range.setStartAfter(el);
    range.collapse(true);
    sel?.removeAllRanges();
    sel?.addRange(range);
    s.lastChangeTime = 0;
    s.syncFromDom(false);
  }

  return {
    insertBlockAfter(blockEl: HTMLElement, type: InsertBlockType): void {
      insertAfterId(s, s.blockIdOf(blockEl), makeBlock(s, type));
    },
    toggleMark(mark: string): void {
      const saved = captureTextOffsets(s);
      s.container.focus();
      if (saved) restoreTextOffsets(s, saved);
      const cmd = MARK_CMDS[mark];
      if (cmd) exec(s, cmd);
      else if (mark === "code") toggleTagWrap("code");
      s.syncFromDom();
    },
    setHeading(level: number | null): void {
      s.container.focus();
      exec(s, "formatBlock", level ? `H${level}` : "P");
      s.syncFromDom();
    },
    toggleList(kind: "ordered" | "unordered"): void {
      s.container.focus();
      exec(s, kind === "ordered" ? "insertOrderedList" : "insertUnorderedList");
      s.syncFromDom();
    },
    toggleQuote(): void {
      s.container.focus();
      exec(s, "formatBlock", "blockquote");
      s.syncFromDom();
    },
    setAlign(align: string): void {
      const target = alignTarget(s) ?? s.blockElements()[0] ?? null;
      if (!target) return;
      target.style.textAlign = align;
      const cellEl = target.matches("td, th") ? target : null;
      if (cellEl) {
        for (const inner of Array.from(cellEl.querySelectorAll(":scope > p, :scope > h1, :scope > h2, :scope > h3, :scope > blockquote"))) {
          (inner as HTMLElement).style.textAlign = align;
        }
      }
      // Images inside a cell are model blocks of their own (`align` on the image):
      // without this the cell-level text-align never reached the document model.
      const hostCell = cellEl ?? (target.closest("td, th") as HTMLElement | null);
      if (hostCell && !target.matches("figure") && (cellEl || !(target.textContent ?? "").trim())) {
        for (const fig of Array.from(hostCell.querySelectorAll(":scope > figure"))) {
          (fig as HTMLElement).style.textAlign = align === "left" || align === "justify" ? "" : align;
        }
      }
      s.syncFromDom();
      syncImageResizeOverlay(s);
    },
    clearFormat(): void {
      const saved = captureTextOffsets(s);
      s.container.focus();
      if (saved) restoreTextOffsets(s, saved);
      exec(s, "removeFormat");
      s.syncFromDom();
    },
    insertVariable(path: string, format?: string, fallback?: string): void {
      const source = `{{${path}${format ? ` | ${format}` : ""}${fallback ? ` ?? "${fallback}"` : ""}}}`;
      const span = s.ownerDoc.createElement("span");
      span.setAttribute("data-node-type", "variable");
      span.setAttribute("data-node-id", s.idGen.next());
      span.setAttribute("data-path", path);
      span.setAttribute("data-source", source);
      if (format) span.setAttribute("data-format", format);
      if (fallback) span.setAttribute("data-fallback", fallback);
      span.setAttribute("contenteditable", "false");
      span.className = "pde-variable";
      span.textContent = source;
      insertInlineAtCaret(span);
    },
    insertEquation(latex: string, display?: boolean): void {
      if (display) {
        commitInsert(s, { type: "equation-block", id: s.idGen.next(), latex });
        return;
      }
      const span = s.ownerDoc.createElement("span");
      span.setAttribute("data-node-type", "equation");
      span.setAttribute("data-node-id", s.idGen.next());
      span.setAttribute("data-latex", latex);
      span.setAttribute("contenteditable", "false");
      span.className = "pde-equation";
      span.innerHTML = latexToHtml(latex);
      insertInlineAtCaret(span);
    },
    insertFootnote(text = "Footnote"): void {
      const fnId = s.idGen.next();
      const doc = s.getDoc();
      if (!doc.footnotes) doc.footnotes = {};
      doc.footnotes[fnId] = {
        id: fnId,
        blocks: [createParagraph(s.idGen, [createText(s.idGen, text)])],
      };
      const sel = s.selection();
      const r = sel && sel.rangeCount ? sel.getRangeAt(0) : null;
      const startEl = r?.startContainer.nodeType === Node.TEXT_NODE
        ? r.startContainer.parentElement
        : (r?.startContainer as HTMLElement | null);
      const inlineHost = startEl && s.container.contains(startEl)
        ? startEl.closest("p, h1, h2, h3, h4, h5, h6, blockquote, li")
        : null;
      if (!inlineHost) {
        commitInsert(s, createParagraph(s.idGen, [
          { type: "footnote-ref", id: s.idGen.next(), footnoteId: fnId },
        ]));
        return;
      }
      const sup = s.ownerDoc.createElement("sup");
      sup.setAttribute("data-node-type", "footnote-ref");
      sup.setAttribute("data-node-id", s.idGen.next());
      sup.setAttribute("data-footnote-id", fnId);
      sup.setAttribute("contenteditable", "false");
      sup.className = "pde-footnote-ref";
      sup.textContent = String(Object.keys(doc.footnotes).length);
      insertInlineAtCaret(sup);
      s.render();
    },
    insertImage(assetId: string, widthUm = 150000, heightUm = 90000): void {
      commitInsert(s, createImageBlock(s.idGen, assetId, { alt: "image", widthUm, heightUm }));
    },
    insertTable(rows = 2, cols = 2): void {
      commitInsert(s, createTable(s.idGen, cols, rows));
    },
    insertColumns(countOrPcts: number | number[] = 2): void {
      commitInsert(s, createColumns(s.idGen, countOrPcts));
    },
    insertColumnMosaic(counts: number[]): void {
      const rows = counts.filter((n) => n >= 2 && n <= 4).slice(0, 3);
      if (!rows.length) return;
      commitInsertMany(s, rows.map((n) => createColumns(s.idGen, n)));
    },
    insertBlock(type: InsertBlockType): void {
      commitInsert(s, makeBlock(s, type));
    },
    deleteCurrentBlock(): void {
      deleteCurrent(s);
    },
    setColor(color: string, saved?: SavedTextSelection | null): void { setColor(s, color, saved); },
    setHighlight(color: string, saved?: SavedTextSelection | null): void { setHighlight(s, color, saved); },
    setFontFamily(family: string, saved?: SavedTextSelection | null): void { setFontFamily(s, family, saved); },
    setFontSizePt(pt: number, saved?: SavedTextSelection | null): void { setFontSizePt(s, pt, saved); },
    indent(delta = 1): void { indent(s, delta); },
    insertLink(href: string): void { insertLink(s, href); },
  };
}

function alignTarget(s: EditorState): HTMLElement | null {
  const overlay = s.ui.querySelector(".pde-image-resize") as HTMLElement | null;
  const ownerId = overlay?.dataset.imgOwner;
  if (ownerId) {
    const fig = s.container.querySelector(`figure[data-node-id="${ownerId}"]`) as HTMLElement | null;
    if (fig && s.container.contains(fig)) return fig;
  }
  const sel = s.selection();
  const node = sel?.anchorNode as Node | null;
  const el = node?.nodeType === Node.TEXT_NODE ? node.parentElement : (node as HTMLElement | null);
  if (!el || !s.container.contains(el)) return s.currentBlockEl();
  const cell = el.closest("td, th") as HTMLElement | null;
  if (cell && s.container.contains(cell)) {
    const inner = cell.querySelector(":scope > p, :scope > h1, :scope > h2, :scope > h3, :scope > blockquote") as HTMLElement | null;
    return inner ?? cell;
  }
  const block = el.closest(BLOCK_SEL) as HTMLElement | null;
  return block && s.container.contains(block) ? block : s.currentBlockEl();
}
