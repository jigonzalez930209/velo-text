import type { TableNode, TableCell } from "./types.js";

/** One slot of the resolved table grid. */
export interface GridSlot {
  cell: TableCell;
  /** Index of the row holding the cell (its origin row). */
  originRow: number;
  /** Index of the cell inside `rows[originRow].cells`. */
  cellIndex: number;
  /** Grid column where the cell starts. */
  originCol: number;
}

export interface GridRect {
  r0: number;
  c0: number;
  r1: number;
  c1: number;
}

/**
 * Resolve the table into a rows × columns grid. Rows only store the cells that
 * START in them (HTML semantics), so slots covered by a rowSpan from above are
 * skipped when placing the cells of the following rows.
 */
export function buildGrid(tbl: TableNode): Array<Array<GridSlot | undefined>> {
  const cols = Math.max(tbl.columns.length, 1);
  const grid: Array<Array<GridSlot | undefined>> = tbl.rows.map(() => new Array<GridSlot | undefined>(cols).fill(undefined));
  tbl.rows.forEach((row, ri) => {
    let c = 0;
    row.cells.forEach((cell, ci) => {
      while (c < cols && grid[ri]![c]) c++;
      const cs = Math.max(1, cell.colSpan || 1);
      const rs = Math.max(1, cell.rowSpan || 1);
      for (let dr = 0; dr < rs && ri + dr < grid.length; dr++) {
        for (let dc = 0; dc < cs && c + dc < cols; dc++) {
          grid[ri + dr]![c + dc] = { cell, originRow: ri, cellIndex: ci, originCol: c };
        }
      }
      c += cs;
    });
  });
  return grid;
}

/** Grid rectangle covered by the cell that starts at `rows[row].cells[cellIndex]`. */
export function cellRect(tbl: TableNode, row: number, cellIndex: number): GridRect | null {
  const cell = tbl.rows[row]?.cells[cellIndex];
  if (!cell) return null;
  const grid = buildGrid(tbl);
  for (let c = 0; c < grid[row]!.length; c++) {
    const s = grid[row]![c];
    if (s && s.cell === cell) return { r0: row, c0: c, r1: row + Math.max(1, cell.rowSpan || 1) - 1, c1: c + Math.max(1, cell.colSpan || 1) - 1 };
  }
  return null;
}

/** Total slots a row occupies, counting cells spanning down from earlier rows. */
export function rowSlotCount(grid: Array<Array<GridSlot | undefined>>, ri: number): number {
  return grid[ri]?.filter(Boolean).length ?? 0;
}

/**
 * Grow `rect` until no cell crosses its border (so the result can be merged
 * into a single rectangular cell without cutting another merged cell).
 */
export function expandRect(tbl: TableNode, rect: GridRect): GridRect {
  const grid = buildGrid(tbl);
  let { r0, c0, r1, c1 } = rect;
  r0 = Math.max(0, r0); c0 = Math.max(0, c0);
  r1 = Math.min(grid.length - 1, r1); c1 = Math.min((grid[0]?.length ?? 1) - 1, c1);
  let changed = true;
  while (changed) {
    changed = false;
    for (let r = r0; r <= r1; r++) {
      for (let c = c0; c <= c1; c++) {
        const s = grid[r]![c];
        if (!s) continue;
        const sr1 = s.originRow + Math.max(1, s.cell.rowSpan || 1) - 1;
        const sc1 = s.originCol + Math.max(1, s.cell.colSpan || 1) - 1;
        if (s.originRow < r0) { r0 = s.originRow; changed = true; }
        if (s.originCol < c0) { c0 = s.originCol; changed = true; }
        if (sr1 > r1) { r1 = sr1; changed = true; }
        if (sc1 > c1) { c1 = sc1; changed = true; }
      }
    }
  }
  return { r0, c0, r1, c1 };
}

/** Expand any list of picked grid coordinates to the smallest mergeable rectangle. */
export function rectOfPicks(tbl: TableNode, picks: Array<{ row: number; col: number }>): GridRect | null {
  if (!picks.length) return null;
  return expandRect(tbl, {
    r0: Math.min(...picks.map((p) => p.row)),
    c0: Math.min(...picks.map((p) => p.col)),
    r1: Math.max(...picks.map((p) => p.row)),
    c1: Math.max(...picks.map((p) => p.col)),
  });
}

const isEmptyBlock = (b: TableCell["blocks"][number]): boolean =>
  b.type === "paragraph" && (b.children as Array<{ type: string; text?: string }>).every((n) => n.type === "text" && !n.text);

/**
 * Merge every cell inside `rect` (expanded so no other merged cell is cut) into
 * the top-left one. Content of the absorbed cells is appended; empty ones are dropped.
 * Returns false when the rectangle is a single cell.
 */
export function mergeRect(tbl: TableNode, rect: GridRect): boolean {
  const r = expandRect(tbl, rect);
  const grid = buildGrid(tbl);
  const anchor = grid[r.r0]?.[r.c0]?.cell;
  if (!anchor) return false;
  const absorbed = new Set<TableCell>();
  const extra: TableCell["blocks"] = [];
  for (let ri = r.r0; ri <= r.r1; ri++) {
    for (let c = r.c0; c <= r.c1; c++) {
      const s = grid[ri]![c];
      if (!s || s.cell === anchor || absorbed.has(s.cell)) continue;
      absorbed.add(s.cell);
      extra.push(...s.cell.blocks.filter((b) => !isEmptyBlock(b)));
    }
  }
  if (!absorbed.size) return false;
  for (const row of tbl.rows) row.cells = row.cells.filter((c) => !absorbed.has(c));
  if (extra.length) {
    const own = anchor.blocks.filter((b) => !isEmptyBlock(b));
    anchor.blocks = [...own, ...extra];
  }
  anchor.colSpan = r.c1 - r.c0 + 1;
  anchor.rowSpan = r.r1 - r.r0 + 1;
  return true;
}

/** Number of cells of `ri` that start left of grid column `c`. */
function cellsBefore(grid: Array<Array<GridSlot | undefined>>, ri: number, c: number): number {
  const seen = new Set<TableCell>();
  for (let k = 0; k < c; k++) {
    const s = grid[ri]![k];
    if (s && s.originRow === ri) seen.add(s.cell);
  }
  return seen.size;
}

/** Undo any merge of the cell starting at `rows[row].cells[cellIndex]` (both axes). */
export function splitSpan(tbl: TableNode, row: number, cellIndex: number, makeCell: () => TableCell): boolean {
  const cell = tbl.rows[row]?.cells[cellIndex];
  if (!cell || ((cell.colSpan || 1) <= 1 && (cell.rowSpan || 1) <= 1)) return false;
  const grid = buildGrid(tbl);
  const rect = cellRect(tbl, row, cellIndex)!;
  cell.colSpan = 1;
  cell.rowSpan = 1;
  for (let r = rect.r0; r <= rect.r1; r++) {
    let inserted = 0;
    for (let c = rect.c0; c <= rect.c1; c++) {
      if (r === rect.r0 && c === rect.c0) continue;
      tbl.rows[r]!.cells.splice(cellsBefore(grid, r, c) + inserted, 0, makeCell());
      inserted++;
    }
  }
  return true;
}

/** Insert a column before grid column `at`; merged cells crossing it grow instead. */
export function insertGridColumn(tbl: TableNode, at: number, makeCell: () => TableCell, makeColumn: () => TableNode["columns"][number]): void {
  const cols = tbl.columns.length;
  const pos = Math.max(0, Math.min(at, cols));
  const grid = buildGrid(tbl);
  const grown = new Set<TableCell>();
  tbl.rows.forEach((row, ri) => {
    const s = pos < cols ? grid[ri]![pos] : undefined;
    if (s && s.originCol < pos) {
      if (!grown.has(s.cell)) { grown.add(s.cell); s.cell.colSpan = (s.cell.colSpan || 1) + 1; }
      return;
    }
    row.cells.splice(cellsBefore(grid, ri, pos), 0, makeCell());
  });
  tbl.columns.splice(pos, 0, makeColumn());
}

/** Delete grid columns; merged cells shrink and fully removed ones disappear. */
export function deleteGridColumns(tbl: TableNode, indices: number[]): void {
  const uniq = [...new Set(indices)].filter((i) => i >= 0 && i < tbl.columns.length).sort((a, b) => b - a);
  for (const c of uniq) {
    if (tbl.columns.length <= 1) break;
    const grid = buildGrid(tbl);
    const done = new Set<TableCell>();
    for (let ri = 0; ri < tbl.rows.length; ri++) {
      const s = grid[ri]![c];
      if (!s || done.has(s.cell)) continue;
      done.add(s.cell);
      if ((s.cell.colSpan || 1) > 1) s.cell.colSpan -= 1;
      else tbl.rows[s.originRow]!.cells.splice(tbl.rows[s.originRow]!.cells.indexOf(s.cell), 1);
    }
    tbl.columns.splice(c, 1);
  }
}

/** Insert a row before grid row `at`; merged cells crossing it grow instead. */
export function insertGridRow(tbl: TableNode, at: number, makeRow: () => TableNode["rows"][number], makeCell: () => TableCell): void {
  const pos = Math.max(0, Math.min(at, tbl.rows.length));
  const grid = buildGrid(tbl);
  const row = makeRow();
  row.cells = [];
  const grown = new Set<TableCell>();
  for (let c = 0; c < tbl.columns.length; c++) {
    const s = pos < tbl.rows.length ? grid[pos]![c] : undefined;
    if (s && s.originRow < pos) {
      if (!grown.has(s.cell)) { grown.add(s.cell); s.cell.rowSpan = (s.cell.rowSpan || 1) + 1; }
      continue;
    }
    row.cells.push(makeCell());
  }
  tbl.rows.splice(pos, 0, row);
}

/** Delete grid rows; merged cells shrink, and ones starting in a deleted row move down. */
export function deleteGridRows(tbl: TableNode, indices: number[]): void {
  const uniq = [...new Set(indices)].filter((i) => i >= 0 && i < tbl.rows.length).sort((a, b) => b - a);
  for (const ri of uniq) {
    if (tbl.rows.length <= 1) break;
    const grid = buildGrid(tbl);
    const done = new Set<TableCell>();
    // Iterate right-to-left so splicing moved cells into rows[ri + 1] never
    // shifts the insertion index for cells further left in the same row.
    for (let c = tbl.columns.length - 1; c >= 0; c--) {
      const s = grid[ri]![c];
      if (!s || done.has(s.cell)) continue;
      done.add(s.cell);
      if ((s.cell.rowSpan || 1) <= 1) continue;
      s.cell.rowSpan -= 1;
      if (s.originRow === ri) tbl.rows[ri + 1]!.cells.splice(cellsBefore(grid, ri + 1, s.originCol), 0, s.cell);
    }
    tbl.rows.splice(ri, 1);
  }
}
