import type { TableCell, TableNode } from "../../core/model/types.js";
import { buildGrid, cellRect, deleteGridColumns, deleteGridRows, insertGridColumn, insertGridRow, mergeRect, rectOfPicks, splitSpan } from "../../core/model/table-grid.js";
import type { EditorState } from "./types.js";

const blankCell = (s: EditorState): TableCell => ({
  id: s.idGen.next(),
  colSpan: 1,
  rowSpan: 1,
  blocks: [{ type: "paragraph", id: s.idGen.next(), children: [{ type: "text", id: s.idGen.next(), text: "" }] }],
});

/** Insert an empty row at grid row `atIdx` (`srcIdx` is kept for the row height/header). */
export function insertBlankRow(s: EditorState, tbl: TableNode, srcIdx: number, atIdx: number): void {
  const src = tbl.rows[srcIdx];
  if (!src) return;
  insertGridRow(tbl, atIdx, () => ({ id: s.idGen.next(), ...(src.heightUm ? { heightUm: src.heightUm } : {}), cells: [] }), () => blankCell(s));
}

/** Merge the picked grid rectangle into one cell. Returns false when nothing was merged. */
export function mergePicks(tbl: TableNode, picks: Array<{ row: number; col: number }>): boolean {
  const rect = rectOfPicks(tbl, picks);
  return rect ? mergeRect(tbl, rect) : false;
}

/** Merge a cell with its right neighbour (`cellIndex` indexes `rows[rowIndex].cells`). */
export function mergeRight(tbl: TableNode, rowIndex: number, cellIndex: number): void {
  const r = cellRect(tbl, rowIndex, cellIndex);
  if (!r || r.c1 + 1 >= tbl.columns.length) return;
  mergeRect(tbl, { ...r, c1: r.c1 + 1 });
}

/** Merge a cell with the one below it. */
export function mergeDown(tbl: TableNode, rowIndex: number, cellIndex: number): void {
  const r = cellRect(tbl, rowIndex, cellIndex);
  if (!r || r.r1 + 1 >= tbl.rows.length) return;
  mergeRect(tbl, { ...r, r1: r.r1 + 1 });
}

/** Undo a merge (columns and rows) of the cell at `rows[rowIndex].cells[cellIndex]`. */
export function splitCell(s: EditorState, tbl: TableNode, rowIndex: number, cellIndex: number): void {
  splitSpan(tbl, rowIndex, cellIndex, () => blankCell(s));
}

/** Whether the cell under grid position (row, col) is merged. */
export function isMergedAt(tbl: TableNode, row: number, col: number): boolean {
  const c = buildGrid(tbl)[row]?.[col]?.cell;
  return !!c && ((c.colSpan || 1) > 1 || (c.rowSpan || 1) > 1);
}

/** Split the merged cell covering grid position (row, col). */
export function splitAt(s: EditorState, tbl: TableNode, row: number, col: number): void {
  const slot = buildGrid(tbl)[row]?.[col];
  if (slot) splitCell(s, tbl, slot.originRow, slot.cellIndex);
}

export function insertCol(s: EditorState, tbl: TableNode, atIdx: number): void {
  insertGridColumn(tbl, atIdx, () => blankCell(s), () => ({ id: s.idGen.next(), widthUm: 40000 }));
}

export function deleteRows(tbl: TableNode, indices: number[]): void {
  deleteGridRows(tbl, indices);
}

export function deleteCols(tbl: TableNode, indices: number[]): void {
  deleteGridColumns(tbl, indices);
}

export function forPickedCells(tbl: TableNode, picks: Array<{ row: number; col: number }>, fn: (cell: NonNullable<TableNode["rows"][0]["cells"][0]>) => void): void {
  const grid = buildGrid(tbl);
  const seen = new Set<unknown>();
  for (const p of picks) {
    const cell = grid[p.row]?.[p.col]?.cell;
    if (cell && !seen.has(cell)) { seen.add(cell); fn(cell); }
  }
}

export function setCellTextAlign(cell: TableNode["rows"][0]["cells"][0], align: "left" | "center" | "right" | "justify"): void {
  for (const bl of cell.blocks) {
    if (bl.type === "image") {
      // Images only carry left/center/right.
      if (align === "center" || align === "right") (bl as { align?: string }).align = align;
      else delete (bl as { align?: string }).align;
    } else if (bl.type === "paragraph" || bl.type === "heading" || bl.type === "quote") {
      (bl as { align?: string }).align = align;
    }
  }
}
