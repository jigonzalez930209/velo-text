import { createParagraph, createText } from "../../core/model/factories.js";
import { normalizeDocument } from "../../core/normalize/normalize.js";
import { handlePaste, sanitizePastedHtml } from "../clipboard/index.js";
import { attachInputPipeline } from "../input/index.js";
import { getNextCell } from "../tables/index.js";
import type { bindCommands } from "./commands.js";
import { insertBlankRow } from "./table-ops.js";
import { findTableNode } from "./table-resize.js";
import { cellPick } from "./table-select.js";
import type { EditorState } from "./types.js";

const ATOMIC_BLOCK_SEL =
  '[data-node-type="code-block"], [data-node-type="image"], [data-node-type="equation-block"], [data-node-type="page-break"], [data-node-type="section-break"], [data-node-type="table-of-contents"], [data-node-type="conditional"], [data-node-type="loop"]';

export function composingOf(el: HTMLElement): boolean {
  return !!(el as unknown as { _pdeComposing?: boolean })._pdeComposing;
}

function focusTableCell(s: EditorState, table: HTMLTableElement, row: number, col: number): void {
  for (const el of Array.from(table.querySelectorAll("td, th")) as HTMLElement[]) {
    const p = cellPick(el);
    if (!p || p.row !== row || p.col !== col) continue;
    const target = el.querySelector("p, h1, h2, h3, h4, h5, h6, blockquote, li") ?? el;
    const range = s.ownerDoc.createRange();
    range.selectNodeContents(target);
    range.collapse(true);
    const sel = s.selection();
    sel?.removeAllRanges();
    sel?.addRange(range);
    el.focus?.();
    return;
  }
}

function insertHtmlOrText(s: EditorState, html: string, plain: string): void {
  const payload = html || plain;
  if (!payload) return;
  try {
    if (html) s.ownerDoc.execCommand("insertHTML", false, html);
    else s.ownerDoc.execCommand("insertText", false, plain);
  } catch {
    const sel = s.selection();
    if (sel && sel.rangeCount) {
      const range = sel.getRangeAt(0);
      range.deleteContents();
      const node = s.ownerDoc.createTextNode(plain || payload.replace(/<[^>]+>/g, ""));
      range.insertNode(node);
      range.setStartAfter(node);
      range.collapse(true);
      sel.removeAllRanges();
      sel.addRange(range);
    }
  }
}

export function attachEditing(
  s: EditorState,
  cmds: ReturnType<typeof bindCommands>,
  historyApi: { undo: () => void; redo: () => void },
): () => void {
  const offPipe = attachInputPipeline(s.container, {
    nativeTyping: true,
    isComposing: () => composingOf(s.container),
    onIntent: (intent) => {
      if (intent.type === "toggleMark") cmds.toggleMark(intent.mark);
      else if (intent.type === "undo") historyApi.undo();
      else if (intent.type === "redo") historyApi.redo();
    },
  });

  const onKeyDown = (e: KeyboardEvent): void => {
    if (composingOf(s.container)) return;
    const t = e.target as HTMLElement | null;
    if (t?.matches?.("input, textarea, select")) return;
    const sel = s.selection();
    const anchor = sel?.anchorNode as Node | null;
    const el = anchor?.nodeType === Node.TEXT_NODE ? anchor.parentElement : (anchor as HTMLElement | null);

    // Tab / Shift+Tab inside tables and lists
    if (e.key === "Tab") {
      const cell = el?.closest?.("td, th") as HTMLElement | null;
      const table = cell?.closest?.("table.pde-table") as HTMLTableElement | null;
      if (cell && table && s.container.contains(table)) {
        const tbl = findTableNode(s, table);
        const pick = cellPick(cell);
        if (!tbl || !pick) return;
        e.preventDefault();
        const next = getNextCell(tbl, pick.row, pick.col, e.shiftKey ? "backward" : "forward");
        if (next) {
          focusTableCell(s, table, next.row, next.col);
          return;
        }
        if (!e.shiftKey) {
          const tableId = tbl.id;
          const newRowIdx = tbl.rows.length;
          s.pushSnapshot();
          insertBlankRow(s, tbl, Math.max(0, tbl.rows.length - 1), newRowIdx);
          s.setDoc(normalizeDocument(s.getDoc()));
          s.render();
          s.opts.onChange?.(s.getDoc());
          const nextTable = s.container.querySelector(`table[data-node-id="${tableId}"]`) as HTMLTableElement | null;
          if (nextTable) focusTableCell(s, nextTable, newRowIdx, 0);
        }
        return;
      }
      const li = el?.closest?.("li") as HTMLElement | null;
      if (li && s.container.contains(li)) {
        e.preventDefault();
        cmds.indent(e.shiftKey ? -1 : 1);
        return;
      }
    }

    // Escape hatch around contenteditable="false" atomic blocks at document edges
    if (e.key === "ArrowDown" || e.key === "ArrowUp" || e.key === "Enter") {
      const atomic = el?.closest?.(ATOMIC_BLOCK_SEL) as HTMLElement | null;
      if (atomic && s.container.contains(atomic) && atomic.parentElement === s.container) {
        const children = Array.from(s.container.children);
        const idx = children.indexOf(atomic);
        const doc = s.getDoc();
        if (e.key === "ArrowUp" && idx === 0) {
          e.preventDefault();
          const p = createParagraph(s.idGen, [createText(s.idGen, "")]);
          s.pushSnapshot();
          doc.root.children.unshift(p);
          s.setDoc(normalizeDocument(doc));
          s.render();
          s.opts.onChange?.(s.getDoc());
        } else if ((e.key === "ArrowDown" || e.key === "Enter") && idx === children.length - 1) {
          e.preventDefault();
          const p = createParagraph(s.idGen, [createText(s.idGen, "")]);
          s.pushSnapshot();
          doc.root.children.push(p);
          s.setDoc(normalizeDocument(doc));
          s.render();
          s.opts.onChange?.(s.getDoc());
        }
      }
    }

    // Backspace / Delete directly on a focused atomic block
    if (e.key === "Backspace" || e.key === "Delete") {
      const atomic = el?.closest?.(ATOMIC_BLOCK_SEL) as HTMLElement | null;
      if (atomic && s.container.contains(atomic) && atomic.getAttribute("contenteditable") === "false") {
        e.preventDefault();
        cmds.deleteCurrentBlock();
      }
    }
  };
  s.container.addEventListener("keydown", onKeyDown);

  const writeInternalFragment = (e: ClipboardEvent): void => {
    const sel = s.selection();
    if (!sel || sel.isCollapsed || !sel.rangeCount) return;
    const range = sel.getRangeAt(0);
    if (!s.container.contains(range.commonAncestorContainer)) return;
    const holder = s.ownerDoc.createElement("div");
    holder.appendChild(range.cloneContents());
    const html = holder.innerHTML;
    const text = sel.toString();
    try {
      e.clipboardData?.setData("application/x-pde-fragment", JSON.stringify({ html, text }));
      e.clipboardData?.setData("text/html", html);
      e.clipboardData?.setData("text/plain", text);
    } catch { /* ignore */ }
  };
  const onCopy = (e: ClipboardEvent): void => writeInternalFragment(e);
  const onCut = (e: ClipboardEvent): void => {
    writeInternalFragment(e);
  };
  s.container.addEventListener("copy", onCopy);
  s.container.addEventListener("cut", onCut);

  const onPaste = (e: ClipboardEvent): void => {
    const t = e.target as HTMLElement | null;
    if (t?.matches?.("input, textarea")) return;
    e.preventDefault();
    const files = Array.from(e.clipboardData?.files ?? []).filter((f) => f.type.startsWith("image/"));
    if (files.length && s.opts.onImageFile) {
      void (async () => {
        for (const file of files) {
          const res = await s.opts.onImageFile!(file);
          if (!res.error && res.assetId) cmds.insertImage(res.assetId, res.widthUm, res.heightUm);
        }
      })();
      return;
    }
    const html = e.clipboardData?.getData("text/html") || undefined;
    const text = e.clipboardData?.getData("text/plain") || undefined;
    const internal = e.clipboardData?.getData("application/x-pde-fragment") || undefined;
    const result = handlePaste({ html, text, internalFragment: internal });
    const safeHtml = result.isInternal ? sanitizePastedHtml(result.sanitizedHtml) : result.sanitizedHtml;
    insertHtmlOrText(s, safeHtml, result.plainText);
    s.lastChangeTime = 0;
    s.syncFromDom(false);
  };
  s.container.addEventListener("paste", onPaste);

  return () => {
    offPipe();
    s.container.removeEventListener("keydown", onKeyDown);
    s.container.removeEventListener("copy", onCopy);
    s.container.removeEventListener("cut", onCut);
    s.container.removeEventListener("paste", onPaste);
  };
}
