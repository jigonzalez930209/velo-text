import { buildGrid } from "../../core/model/table-grid.js";
import { isAllowedUri } from "../rich-style.js";
import type { TableNode } from "../../core/model/types.js";
import type { TextMarks } from "../../core/model/primitives.js";
import { DENSITY_PT, TABLE_FILLS, cellFill, cellVAlign } from "../../core/model/table-look.js";
import { cssToHex6 } from "../../core/model/office-colors.js";
import { cellImagePt } from "./image-size.js";
import { MATH_PAD_X, parseMath, helveticaWidthPt, mathVisualExtents } from "./equation.js";
import { pdfFaceForMarks } from "./fonts.js";
import { segmentWidthPt } from "./paint.js";
import { copyTextSeg, type PdfLine, type Segment, type TextSegment } from "./pdf-model.js";

type Inline = {
  type: string;
  text?: string;
  source?: string;
  latex?: string;
  marks?: TextMarks;
  children?: Array<{ text?: string; marks?: TextMarks }>;
};

export { isAllowedUri };

function textStyle(marks: TextMarks | undefined, defaultSizePt: number, headingBold?: boolean, linkHref?: string): Omit<TextSegment, "kind" | "text"> {
  return {
    sizePt: marks?.fontSizePt && marks.fontSizePt > 0 ? marks.fontSizePt : defaultSizePt,
    face: pdfFaceForMarks(!!(marks?.bold || headingBold), !!marks?.italic, marks?.code ? "mono" : marks?.fontFamily),
    color: cssToHex6(marks?.color) ?? marks?.color,
    background: cssToHex6(marks?.background) ?? marks?.background,
    underline: !!marks?.underline,
    strike: !!marks?.strike,
    linkHref,
  };
}

export function inlineToSegments(children: Inline[], sizePt: number, opts?: { headingBold?: boolean }): Segment[] {
  const segs: Segment[] = [];
  let buf = "";
  let style = textStyle(undefined, sizePt, opts?.headingBold);
  const flush = () => {
    if (buf) segs.push({ kind: "text", text: buf, ...style });
    buf = "";
  };
  const append = (text: string, marks?: TextMarks, linkHref?: string) => {
    const next = textStyle(marks, sizePt, opts?.headingBold, linkHref);
    if (
      next.sizePt !== style.sizePt || next.face !== style.face || next.color !== style.color
      || next.background !== style.background || next.underline !== style.underline || next.strike !== style.strike
      || next.linkHref !== style.linkHref
    ) {
      flush();
      style = next;
    }
    buf += text;
  };
  for (const c of children) {
    if (c.type === "text") append(c.text ?? "", c.marks);
    else if (c.type === "variable") append(c.source ?? "", c.marks);
    else if (c.type === "hard-break") { flush(); segs.push({ kind: "rule", widthPt: 0 }); }
    else if (c.type === "equation") {
      flush();
      segs.push({ kind: "math", math: parseMath(c.latex ?? "", sizePt, { display: (c as { display?: boolean }).display === true }), sizePt });
    } else if (c.type === "link") {
      const href = (c as unknown as { href?: string }).href;
      const validHref = isAllowedUri(href) ? href : undefined;
      for (const child of c.children ?? []) {
        // Unsafe or missing target: plain text, like DOCX and ODT.
        if (validHref) append(child.text ?? "", { ...child.marks, underline: true, color: child.marks?.color ?? "#2563eb" }, validHref);
        else append(child.text ?? "", child.marks);
      }
    } else if (c.type === "footnote-ref") {
      flush();
      const mark = (c as unknown as { customMark?: string }).customMark ?? "1";
      segs.push({
        kind: "text",
        text: mark,
        sizePt: Math.max(6, Math.round(sizePt * 0.7)),
        face: pdfFaceForMarks(false, false),
        risePt: Math.round(sizePt * 0.35 * 10) / 10,
      });
    }
  }
  flush();
  return segs;
}

export function wrapSegs(segs: Segment[], maxWidth: number): Segment[][] {
  const lines: Segment[][] = [];
  let cur: Segment[] = [];
  let curW = 0;
  const flush = () => { if (cur.length) lines.push(cur); cur = []; curW = 0; };
  for (const s of segs) {
    if (s.kind === "rule") { flush(); continue; }
    const w = s.kind === "text" ? segmentWidthPt(s.text, s.sizePt, s.face) : s.kind === "math" ? s.math.widthPt + MATH_PAD_X * 2 : 0;
    if (s.kind === "text") {
      for (const part of s.text.split(/(\s+)/)) {
        if (!part) continue;
        let rest = part;
        while (rest) {
          const pw = segmentWidthPt(rest, s.sizePt, s.face);
          if (curW + pw > maxWidth && cur.length) {
            flush();
            if (!rest.trim()) break; // no leading space on a new line
            continue;
          }
          if (pw > maxWidth && rest.length > 1) {
            let n = rest.length - 1;
            while (n > 1 && segmentWidthPt(rest.slice(0, n), s.sizePt, s.face) > maxWidth) n--;
            cur.push(copyTextSeg(s, rest.slice(0, n)));
            curW += segmentWidthPt(rest.slice(0, n), s.sizePt, s.face);
            rest = rest.slice(n);
            flush();
          } else {
            cur.push(copyTextSeg(s, rest));
            curW += pw;
            rest = "";
          }
        }
      }
    } else {
      if (curW + w > maxWidth && cur.length) flush();
      cur.push(s);
      curW += w;
    }
  }
  flush();
  return lines.length ? lines : [[]];
}

export function wrappedBlockHeight(rows: Segment[][], minLine = 14): number {
  let h = 8;
  for (const row of rows) {
    let lh = minLine;
    for (const s of row) {
      if (s.kind === "math") {
        const e = mathVisualExtents(s.math);
        lh = Math.max(lh, e.abovePt + e.belowPt);
      } else if (s.kind === "text") lh = Math.max(lh, s.sizePt + 3);
    }
    h += lh;
  }
  return h;
}

export function flattenWrapped(rows: Segment[][]): Segment[] {
  const out: Segment[] = [];
  rows.forEach((row, i) => {
    if (i) out.push({ kind: "rule", widthPt: 0 });
    out.push(...row);
  });
  return out;
}

export function emitTable(lines: PdfLine[], tbl: TableNode, maxWidth: number): void {
  const totalUm = tbl.columns.reduce((n, c) => n + c.widthUm, 0) || 1;
  const colW = tbl.columns.map((c) => (c.widthUm / totalUm) * maxWidth);
  const grid = buildGrid(tbl);
  const baseH = DENSITY_PT[tbl.style?.density ?? "normal"] ?? 28;
  lines.push({ segments: [{ kind: "rule", widthPt: 0 }], yPt: 0, sizePt: 9, align: "left", style: "table-top" });
  for (let ri = 0; ri < tbl.rows.length; ri++) {
    const row = tbl.rows[ri]!;
    let h = row.heightUm ? Math.max(baseH, (row.heightUm / 25400) * 72) : baseH;
    const packed: Segment[][] = [];
    const imgs: Array<{ id: string; w: number; h: number } | null> = [];
    const imgsLast: boolean[] = [];
    // Resolve the row against the grid: each own cell gets the width of all the
    // columns it spans; slots covered from an earlier row keep a reference to
    // the originating cell so fills and outer borders stay contiguous.
    const slots: Array<{
      cell: (typeof row.cells)[number] | null;
      originCell: (typeof row.cells)[number] | null;
      originRow: number;
      originCol: number;
      col: number;
      width: number;
      noTop: boolean;
      noBot: boolean;
    }> = [];
    for (let c = 0; c < colW.length;) {
      const slot = grid[ri]?.[c];
      if (!slot) {
        slots.push({ cell: null, originCell: null, originRow: ri, originCol: c, col: c, width: colW[c]!, noTop: false, noBot: false });
        c++;
        continue;
      }
      const span = Math.max(1, slot.cell.colSpan || 1);
      const rspan = Math.max(1, slot.cell.rowSpan || 1);
      const end = Math.min(colW.length, c + span);
      let width = 0;
      for (let k = c; k < end; k++) width += colW[k]!;
      const noTop = ri > slot.originRow;
      const noBot = ri < slot.originRow + rspan - 1;
      slots.push({
        cell: slot.originRow === ri ? slot.cell : null,
        originCell: slot.cell,
        originRow: slot.originRow,
        originCol: slot.originCol,
        col: c,
        width,
        noTop,
        noBot,
      });
      c = end;
    }
    for (const slot of slots) {
      const segs: Segment[] = [];
      let img: { id: string; w: number; h: number } | null = null;
      let imgLast = false;
      for (const bl of slot.cell?.blocks ?? []) {
        if (bl.type === "paragraph") segs.push(...inlineToSegments(bl.children as never, 11));
        else if (bl.type === "image") {
          img = { id: bl.assetId, w: bl.widthUm ?? 40000, h: bl.heightUm ?? 20000 };
          imgLast = segs.length > 0;
        }
      }
      const wrapped = wrapSegs(segs, Math.max(20, slot.width - 8));
      const imgH = img ? cellImagePt(img.w, img.h, slot.width).hPt + 12 : 0;
      h = Math.max(h, imgH + (img && !segs.length ? 0 : wrappedBlockHeight(wrapped, 14)));
      imgsLast.push(imgLast);
      packed.push(flattenWrapped(wrapped));
      imgs.push(img);
    }
    slots.forEach((slot, si) => {
      const cell = slot.cell;
      const paintCell = slot.originCell;
      const fill = paintCell ? cssToHex6(cellFill(paintCell, tbl, slot.originRow, slot.originCol) ?? "") : "";
      const fillTok = fill ? `F${fill}` : "F-";
      const img = imgs[si];
      const imgBits = img ? ` ${img.id} ${img.w} ${img.h}` : " - 0 0";
      const first = cell?.blocks[0] as { align?: string } | undefined;
      const cellAlign = first?.align ?? (row.header ? "center" : "left");
      const fgTok = fill === TABLE_FILLS.header ? " fgW" : " fgK";
      const va = cell ? cellVAlign(cell) : "middle";
      const edgeTok = `${slot.noTop ? " no-top" : ""}${slot.noBot ? " no-bot" : ""}`;
      lines.push({
        segments: packed[si] ?? [],
        yPt: 0,
        sizePt: 9,
        align: cellAlign === "center" || cellAlign === "right" ? cellAlign : "left",
        style: `table-cell ${slot.col} ${row.id} ${ri} ${slot.width} ${h} ${cellAlign} ${fillTok}${imgBits}${fgTok} va-${va}${edgeTok}${cell ? "" : " skip"}${row.header ? " hdr" : ""}${img && imgsLast[si] ? " img-last" : ""}`,
      });
    });
    lines.push({ segments: [{ kind: "rule", widthPt: 0 }], yPt: 0, sizePt: 9, align: "left", style: `table-row-end ${h}` });
  }
  lines.push({ segments: [{ kind: "rule", widthPt: 0 }], yPt: 0, sizePt: 9, align: "left", style: "table-bottom" });
}

export function lineVerticalExtent(line: PdfLine, fallback: number): { above: number; below: number } {
  const size = Math.max(
    line.sizePt || 11,
    ...line.segments.map((s) => s.kind === "text" ? s.sizePt : 0),
  );
  let above = size * 0.8;
  let below = size * 0.28 + 2;
  const minTotal = fallback;
  for (const seg of line.segments) {
    if (seg.kind !== "math") continue;
    const e = mathVisualExtents(seg.math);
    above = Math.max(above, e.abovePt);
    below = Math.max(below, e.belowPt);
  }
  if (above + below < minTotal) below += minTotal - (above + below);
  return { above, below };
}

export function mathLineAdvance(line: PdfLine, fallback: number): number {
  const e = lineVerticalExtent(line, fallback);
  return e.above + e.below;
}
