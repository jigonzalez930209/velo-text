import type { BlockNode, InlineNode, ParagraphNode, PortableDocument, TableCell, TableNode, TableRow } from "../core/model/types.js";
import type { Line, ParseContext } from "./context.js";
import { MarkdownError } from "./error.js";
import { checkInlineConditions, parseInline, resolveThis, splitOutsideTags } from "./inline.js";
import { promoteImages } from "./images.js";

type Align = "left" | "center" | "right" | undefined;

const EACH = /\{\{#each\s+([^{}]*?)\s*\}\}/;
const END_EACH = /\{\{\/each\}\}/;

export function cellsOf(text: string): string[] {
  const cells = splitOutsideTags(text.trim().replace(/^\|/, ""), "|").map((c) => c.trim());
  if (cells.length > 1 && cells[cells.length - 1] === "") cells.pop();
  return cells;
}

export function isDelimiterRow(text: string | undefined): boolean {
  return !!text && text.includes("-") && /^\s*\|?\s*:?-+:?\s*(\|\s*:?-+:?\s*)*\|?\s*$/.test(text);
}

/** `items`, `items as item` or `items as |item|`. */
export function parseEach(spec: string, ctx: ParseContext, line: number): { path: string; alias: string } {
  const m = spec.trim().match(/^([\w.]+)(?:\s+as\s+\|?\s*([A-Za-z_]\w*)\s*\|?)?$/);
  const path = m ? resolveThis(m[1]!, ctx) : "";
  if (!m || !/^[A-Za-z_]\w*(\.[A-Za-z_]\w*)*$/.test(path)) {
    throw new MarkdownError(line, `{{#each ${spec}}} is not valid; expected {{#each items as item}}`);
  }
  return { path, alias: m[2] ?? "item" };
}

/**
 * GFM table. Rows wrapped in `{{#each items as item}}` … `{{/each}}` (on their
 * own lines, or in the first and last cell of the row) repeat once per item.
 */
export function parseTable(lines: Line[], start: number, ctx: ParseContext): { node: TableNode; next: number } {
  const header = lines[start]!;
  const names = cellsOf(header.text);
  const aligns = cellsOf(lines[start + 1]!.text).map((c): Align => (/^:-+:$/.test(c) ? "center" : /-:$/.test(c) ? "right" : /^:-/.test(c) ? "left" : undefined));
  const weights = names.map(cellWeight);
  const outer = ctx.alias;

  const makeRow = (cells: string[], line: number, isHeader: boolean): TableRow => {
    if (cells.length > names.length) {
      throw new MarkdownError(line, `this row has ${cells.length} cells but the table has ${names.length} columns; write \\| for a literal |`);
    }
    return {
      id: ctx.ids.next(),
      cells: names.map((_, c) => {
        const text = cells[c] ?? "";
        weights[c] = Math.max(weights[c]!, cellWeight(text));
        return makeCell(text, line, aligns[c], isHeader);
      }),
      ...(isHeader ? { header: true } : {}),
    };
  };
  const makeCell = (text: string, line: number, align: Align, bold: boolean): TableCell => {
    const inlines = parseInline(text, ctx, line, bold ? { bold: true } : {});
    checkInlineConditions(inlines, line);
    const make = (children: InlineNode[]): ParagraphNode => ({ type: "paragraph", id: ctx.ids.next(), children, ...(align ? { align } : {}) });
    const blocks = promoteImages(inlines, ctx, make);
    return { id: ctx.ids.next(), colSpan: 1, rowSpan: 1, blocks: blocks.length ? blocks : [make([])] };
  };

  const rows = [makeRow(names, header.n, true)];
  let repeat: TableNode["repeat"];
  let i = start + 2;
  let open: { line: number; rows: number } | null = null;
  const begin = (spec: string, line: number): void => {
    if (repeat) throw new MarkdownError(line, "a table can only have one {{#each}}; use a second table for the other list");
    const each = parseEach(spec, ctx, line);
    repeat = { ...each, templateRowId: "" };
    ctx.alias = each.alias;
    open = { line, rows: rows.length };
  };
  const end = (line: number): void => {
    if (!open || rows.length !== open.rows + 1) throw new MarkdownError(open?.line ?? line, "{{#each}} inside a table must wrap exactly one row");
    repeat!.templateRowId = rows[open.rows]!.id;
    ctx.alias = outer;
    open = null;
  };

  for (; i < lines.length; i++) {
    const { text, n } = lines[i]!;
    const trimmed = text.trim();
    const tagOnly = trimmed.replace(EACH, "").replace(END_EACH, "").trim() === "" && trimmed !== "";
    if (tagOnly) {
      const each = trimmed.match(EACH);
      if (each && !open && !lines[i + 1]?.text.trim().startsWith("|")) break;
      if (!each && !open) break;
      if (each) begin(each[1]!, n);
      if (END_EACH.test(trimmed)) end(n);
      continue;
    }
    if (!trimmed || (!trimmed.startsWith("|") && splitOutsideTags(trimmed, "|").length < 2)) {
      if (open && /^\{\{/.test(trimmed)) throw new MarkdownError(n, `${trimmed} cannot be used between table rows; put the condition inside a cell`);
      break;
    }
    const each = trimmed.match(EACH);
    if (each) begin(each[1]!, n);
    rows.push(makeRow(cellsOf(trimmed.replace(EACH, "").replace(END_EACH, "")), n, false));
    if (END_EACH.test(trimmed)) end(n);
  }
  const unclosed = open as { line: number } | null;
  if (unclosed) throw new MarkdownError(unclosed.line, "{{#each}} is not closed; add {{/each}} after the row");

  const total = weights.reduce((a, b) => a + b, 0);
  return {
    node: {
      type: "table", id: ctx.ids.next(),
      columns: weights.map((w) => ({ id: ctx.ids.next(), widthUm: Math.round((w / total) * ctx.contentWidthUm) })),
      rows,
      style: { preset: "grid", width: "auto" },
      ...(repeat ? { repeat } : {}),
    },
    next: i,
  };
}

/**
 * Column widths from the final text, once the data is in: tables written in
 * Markdown (`style.width: "auto"`) carry no widths of their own.
 */
export function fitAutoTables(doc: PortableDocument): void {
  const pageWidth = doc.page.widthUm - doc.page.marginUm.left - doc.page.marginUm.right;
  const walk = (node: unknown, width: number): void => {
    if (Array.isArray(node)) {
      for (const n of node) walk(n, width);
      return;
    }
    if (!node || typeof node !== "object") return;
    const block = node as BlockNode;
    if (block.type === "columns") {
      for (const c of block.columns) walk(c.blocks, (width * (c.widthPct ?? 100 / block.columns.length)) / 100);
      return;
    }
    if (block.type === "table" && block.style?.width === "auto") {
      const weights = block.columns.map((_, c) => Math.max(5, ...block.rows.map((r) => plainLength(r.cells[c]?.blocks))));
      const total = weights.reduce((a, b) => a + b, 0);
      block.columns.forEach((col, c) => { col.widthUm = Math.round((weights[c]! / total) * width); });
    }
    for (const v of Object.values(node)) if (v && typeof v === "object") walk(v, width);
  };
  walk(doc.root.children, pageWidth);
}

function plainLength(blocks: BlockNode[] | undefined): number {
  let n = 0;
  const walk = (node: unknown): void => {
    if (Array.isArray(node)) node.forEach(walk);
    else if (node && typeof node === "object") {
      const { type, text, latex } = node as { type?: string; text?: string; latex?: string };
      if (type === "image") n += 12;
      n += (text ?? latex ?? "").length;
      Object.values(node).forEach(walk);
    }
  };
  walk(blocks);
  return Math.min(48, n + 3);
}

/** Rough width of a cell, so columns get space in proportion to what they hold. */
function cellWeight(text: string): number {
  const visible = text.replace(/\{\{[#/][^}]*\}\}|\{\{else\}\}/g, "").replace(/\{\{[^}]*\}\}/g, "x".repeat(12)).replace(/\]\([^)]*\)|[*_`~[\]!]/g, "");
  return Math.min(48, Math.max(7, visible.length + 2));
}
