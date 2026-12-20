export interface TablePick {
  row: number;
  col: number;
}

export function cellPick(cell: HTMLElement | null): TablePick | null {
  if (!cell) return null;
  const tr = cell.closest("tr");
  const table = cell.closest("table.pde-table");
  if (!tr || !table) return null;
  const row = Array.from(table.querySelectorAll("tbody tr, tr")).indexOf(tr);
  const col = Number(cell.getAttribute("data-col-index") ?? Array.from(tr.children).indexOf(cell));
  if (row < 0 || col < 0) return null;
  return { row, col };
}

export function rectPicks(a: TablePick, b: TablePick): TablePick[] {
  const r0 = Math.min(a.row, b.row);
  const r1 = Math.max(a.row, b.row);
  const c0 = Math.min(a.col, b.col);
  const c1 = Math.max(a.col, b.col);
  const out: TablePick[] = [];
  for (let r = r0; r <= r1; r++) for (let c = c0; c <= c1; c++) out.push({ row: r, col: c });
  return out;
}

/** Drag selection covers the rectangular grid range (including inside headers/first column so users can merge them). */
export function expandDrag(_table: HTMLTableElement, a: TablePick, b: TablePick): TablePick[] {
  return rectPicks(a, b);
}

/** Grid rectangle covered by a rendered cell. */
function domRect(cell: HTMLElement): { r0: number; c0: number; r1: number; c1: number } | null {
  const p = cellPick(cell);
  if (!p) return null;
  return {
    r0: p.row,
    c0: p.col,
    r1: p.row + Math.max(1, Number(cell.getAttribute("rowspan")) || 1) - 1,
    c1: p.col + Math.max(1, Number(cell.getAttribute("colspan")) || 1) - 1,
  };
}

export function paintCellClasses(table: HTMLTableElement, sel: TablePick[], active: TablePick | null): void {
  for (const el of Array.from(table.querySelectorAll("td, th")) as HTMLElement[]) {
    el.classList.remove("pde-cell-sel", "pde-cell-active", "pde-cell-merged");
    const r = domRect(el);
    if (!r) continue;
    if (r.r1 > r.r0 || r.c1 > r.c0) el.classList.add("pde-cell-merged");
    const hit = (p: TablePick): boolean => p.row >= r.r0 && p.row <= r.r1 && p.col >= r.c0 && p.col <= r.c1;
    if (sel.some(hit)) el.classList.add("pde-cell-sel");
    if (active && hit(active)) el.classList.add("pde-cell-active");
  }
}
