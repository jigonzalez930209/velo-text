/**
 * Tables — Phase 4.2.2
 * Insert/delete rows and columns, spans, Tab/Shift+Tab navigation, cell selection.
 * All operations are pure and return a new document; they do not mutate the input.
 */
import { buildGrid, cellRect, deleteGridColumns, deleteGridRows, insertGridColumn, insertGridRow, mergeRect, splitSpan } from "../../core/model/table-grid.js";
import type { PortableDocument, TableNode, TableCell } from "../../core/model/types.js";

function clone<T>(v: T): T {
  return JSON.parse(JSON.stringify(v));
}

function findTable(doc: PortableDocument, tableId: string): TableNode | null {
  for (const b of doc.root.children) if (b.id === tableId && b.type === "table") return b as TableNode;
  // Also search inside table cells (nested tables not in v1, but handle recursion)
  const search = (blocks: PortableDocument["root"]["children"]): TableNode | null => {
    for (const block of blocks) {
      if (block.type === "table" && block.id === tableId) return block;
      if (block.type === "table") {
        for (const row of block.rows) for (const cell of row.cells) {
          const found = search(cell.blocks);
          if (found) return found;
        }
      }
    }
    return null;
  };
  return search(doc.root.children);
}

export function insertRowAfter(doc: PortableDocument, tableId: string, rowIndex: number): PortableDocument {
  const copy: PortableDocument = clone(doc);
  const table = findTable(copy, tableId);
  if (!table) throw new Error(`table ${tableId} not found`);
  const template = table.rows[rowIndex];
  if (!template) throw new Error("row not found");
  const uid = (): string => `${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
  insertGridRow(
    table,
    rowIndex + 1,
    () => ({ id: `${template.id}_copy_${uid()}`, ...(template.heightUm ? { heightUm: template.heightUm } : {}), cells: [] }),
    () => ({
      id: `cell_${uid()}`,
      colSpan: 1,
      rowSpan: 1,
      blocks: [{ type: "paragraph", id: `p_${uid()}`, children: [{ type: "text", id: `t_${uid()}`, text: "" }] } as unknown as TableCell["blocks"][number]],
    }),
  );
  return copy;
}

export function deleteRow(doc: PortableDocument, tableId: string, rowIndex: number): PortableDocument {
  const copy: PortableDocument = clone(doc);
  const table = findTable(copy, tableId);
  if (!table) throw new Error(`table ${tableId} not found`);
  if (table.rows.length <= 1) throw new Error("cannot delete last row");
  deleteGridRows(table, [rowIndex]);
  return copy;
}

export function insertColumnAfter(doc: PortableDocument, tableId: string, colIndex: number): PortableDocument {
  const copy: PortableDocument = clone(doc);
  const table = findTable(copy, tableId);
  if (!table) throw new Error(`table ${tableId} not found`);
  const uid = (): string => `${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
  insertGridColumn(
    table,
    colIndex + 1,
    () => ({
      id: `cell_${uid()}`,
      colSpan: 1,
      rowSpan: 1,
      blocks: [{ type: "paragraph", id: `p_${uid()}`, children: [{ type: "text", id: `t_${uid()}`, text: "" }] } as unknown as TableCell["blocks"][number]],
    }),
    () => ({ id: `col_${uid()}`, widthUm: 40000 }),
  );
  return copy;
}

export function deleteColumn(doc: PortableDocument, tableId: string, colIndex: number): PortableDocument {
  const copy: PortableDocument = clone(doc);
  const table = findTable(copy, tableId);
  if (!table) throw new Error(`table ${tableId} not found`);
  if (table.columns.length <= 1) throw new Error("cannot delete last column");
  deleteGridColumns(table, [colIndex]);
  return copy;
}

/**
 * Tab navigation: given current grid coordinates, return next distinct cell
 * in reading order (span-aware). Returns null at table edges.
 */
export function getNextCell(table: TableNode, rowIdx: number, colIdx: number, direction: "forward" | "backward" = "forward"): { row: number; col: number; wrap: boolean } | null {
  const colCount = table.columns.length;
  const rowCount = table.rows.length;
  if (!colCount || !rowCount) return null;
  const hasCells = table.rows.every((r) => Array.isArray(r.cells));
  if (!hasCells) {
    if (direction === "forward") {
      let nc = colIdx + 1, nr = rowIdx, wrap = false;
      if (nc >= colCount) { nc = 0; nr++; wrap = true; }
      return nr >= rowCount ? null : { row: nr, col: nc, wrap };
    }
    let nc = colIdx - 1, nr = rowIdx;
    if (nc < 0) { nc = colCount - 1; nr--; }
    return nr < 0 ? null : { row: nr, col: nc, wrap: false };
  }
  const grid = buildGrid(table);
  const order: Array<{ row: number; col: number }> = [];
  const seen = new Set<TableCell>();
  for (let r = 0; r < rowCount; r++) {
    for (let c = 0; c < colCount; c++) {
      const slot = grid[r]?.[c];
      if (!slot || seen.has(slot.cell)) continue;
      seen.add(slot.cell);
      order.push({ row: slot.originRow, col: slot.originCol });
    }
  }
  const curSlot = grid[rowIdx]?.[colIdx];
  const curIdx = curSlot
    ? order.findIndex((p) => p.row === curSlot.originRow && p.col === curSlot.originCol)
    : -1;
  if (direction === "forward") {
    const next = curIdx >= 0 ? order[curIdx + 1] : order.find((p) => p.row > rowIdx || (p.row === rowIdx && p.col > colIdx));
    if (!next) return null;
    return { row: next.row, col: next.col, wrap: next.row !== rowIdx };
  }
  const prev = curIdx >= 0 ? order[curIdx - 1] : [...order].reverse().find((p) => p.row < rowIdx || (p.row === rowIdx && p.col < colIdx));
  if (!prev) return null;
  return { row: prev.row, col: prev.col, wrap: false };
}

/**
 * Handle Tab key inside a table — returns the next cell to focus or a command to create a row.
 */
export function handleTableTab(doc: PortableDocument, tableId: string, currentRow: number, currentCol: number, shiftKey: boolean): { doc: PortableDocument; next: { row: number; col: number } | null; createdRow: boolean } {
  const table = findTable(doc, tableId);
  if (!table) throw new Error(`table ${tableId} not found`);
  const next = getNextCell(table, currentRow, currentCol, shiftKey ? "backward" : "forward");
  if (next) return { doc, next, createdRow: false };
  // At end: create new row
  if (!shiftKey) {
    const newDoc = insertRowAfter(doc, tableId, table.rows.length - 1);
    return { doc: newDoc, next: { row: table.rows.length, col: 0 }, createdRow: true };
  }
  return { doc, next: null, createdRow: false };
}

/**
 * Cell selection — track selected cells for toolbar actions and copy.
 */
export interface CellSelection {
  tableId: string;
  cells: Array<{ row: number; col: number }>;
}

export function createCellSelection(tableId: string, row: number, col: number): CellSelection {
  return { tableId, cells: [{ row, col }] };
}

export function extendCellSelection(sel: CellSelection, row: number, col: number): CellSelection {
  // For MVP, just add; full range selection would compute rectangular area
  if (sel.cells.some((c) => c.row === row && c.col === col)) return sel;
  return { tableId: sel.tableId, cells: [...sel.cells, { row, col }] };
}

/**
 * Update colSpan/rowSpan cleanly using grid merge/split helpers.
 */
export function setCellSpan(doc: PortableDocument, tableId: string, rowIdx: number, colIdx: number, colSpan: number, rowSpan: number): PortableDocument {
  const copy: PortableDocument = clone(doc);
  const table = findTable(copy, tableId);
  if (!table) throw new Error(`table ${tableId} not found`);
  const rect = cellRect(table, rowIdx, colIdx);
  if (!rect) throw new Error("cell not found");
  if (colSpan < 1 || rowSpan < 1) throw new Error("span must be >=1");
  const r1 = rect.r0 + rowSpan - 1;
  const c1 = rect.c0 + colSpan - 1;
  if (r1 >= table.rows.length || c1 >= table.columns.length) throw new Error("span exceeds table bounds");
  const uid = (): string => `${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
  const makeCell = (): TableCell => ({
    id: `cell_${uid()}`,
    colSpan: 1,
    rowSpan: 1,
    blocks: [{ type: "paragraph", id: `p_${uid()}`, children: [{ type: "text", id: `t_${uid()}`, text: "" }] } as unknown as TableCell["blocks"][number]],
  });
  if (colSpan === 1 && rowSpan === 1) {
    splitSpan(table, rowIdx, colIdx, makeCell);
  } else {
    if ((table.rows[rowIdx]!.cells[colIdx]!.colSpan || 1) > 1 || (table.rows[rowIdx]!.cells[colIdx]!.rowSpan || 1) > 1) {
      splitSpan(table, rowIdx, colIdx, makeCell);
    }
    mergeRect(table, { r0: rect.r0, c0: rect.c0, r1, c1 });
  }
  return copy;
}
