/** How a table cell looks in Word and LibreOffice: the same rules the PDF paints with. */
import type { TableCell, TableNode } from "../core/model/types.js";
import { cssToHex6 } from "../core/model/office-colors.js";
import { TABLE_FILLS, TABLE_HEADER_FG, cellFill } from "../core/model/table-look.js";

type Node = Record<string, unknown>;

/** Border colour of table cells (hex, no #). */
export const TABLE_BORDER = "737373";

/** Background of a cell as hex without '#', or null. */
export function cellFillHex(table: TableNode, cell: TableCell | undefined, row: number, col: number): string | null {
  return cssToHex6(cellFill(cell, table, row, col) ?? "")?.replace("#", "") ?? null;
}

/** Share of the table width each column takes (sums 1). */
export function columnShares(widths: number[]): number[] {
  const total = widths.reduce((a, b) => a + b, 0);
  return widths.map((w) => (total > 0 ? w / total : 1 / widths.length));
}

/** Cell content with what depends on its place: header text is white on the header fill and centered by default. */
export function styledCellBlocks(cell: TableCell | undefined, isHeader: boolean, fill: string | null): Node[] {
  const blocks = (cell?.blocks ?? []) as unknown as Node[];
  const white = fill !== null && `#${fill}`.toLowerCase() === TABLE_FILLS.header;
  if (!isHeader && !white) return blocks;
  return blocks.map((b) => (b.type !== "paragraph" ? b : {
    ...b,
    ...(isHeader && !b.align ? { align: "center" } : {}),
    children: ((b.children as Node[] | undefined) ?? []).map((n) => {
      const marks = n.marks as Node | undefined;
      return white && n.type === "text" && !marks?.color ? { ...n, marks: { ...marks, color: TABLE_HEADER_FG } } : n;
    }),
  }));
}
