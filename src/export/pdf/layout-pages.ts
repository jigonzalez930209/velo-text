import type { PortableDocument } from "../../core/model/types.js";
import { parseMath } from "./equation.js";
import type { PdfLine, PdfPage, Segment } from "./pdf-model.js";
import { pdfPageMetrics } from "./page-metrics.js";
import { emitTable, inlineToSegments, lineVerticalExtent } from "./layout-table.js";
import { emitColumns } from "./layout-columns.js";
import { segmentWidthPt } from "./paint.js";

/** Fit an image into the page content box without overflowing. */
export function pdfImageDisplayPt(
  widthUm: number,
  heightUm: number,
  maxWidthPt: number,
  maxHeightPt: number,
): { wPt: number; hPt: number } {
  const wUm = widthUm > 0 ? widthUm : 150000;
  const hUm = heightUm > 0 ? heightUm : 90000;
  let wPt = Math.max(8, (wUm / 25400) * 72);
  let hPt = Math.max(8, (hUm / 25400) * 72);
  if (wPt > maxWidthPt && wPt > 0) {
    hPt *= maxWidthPt / wPt;
    wPt = maxWidthPt;
  }
  if (hPt > maxHeightPt && hPt > 0) {
    wPt *= maxHeightPt / hPt;
    hPt = maxHeightPt;
  }
  return { wPt, hPt };
}

export function buildPdfPages(doc: PortableDocument): PdfPage[] {
  const m = pdfPageMetrics(doc);
  const pageHeightPt = m.heightPt;
  const pageWidthPt = m.widthPt;
  const marginPt = m.marginLeftPt;
  const bottomPt = m.marginBottomPt;
  const maxWidth = pageWidthPt - m.marginLeftPt - m.marginRightPt;
  const lines: PdfLine[] = [];
  const pageOf = (rows: PdfPage["lines"]): PdfPage => ({
    lines: rows, widthPt: pageWidthPt, heightPt: pageHeightPt, marginPt,
  });

  const wrap = (segs: Segment[], align: string, style: string, baseSize: number): void => {
    const from = lines.length;
    let cur: Segment[] = [];
    let curW = 0;
    const flushLine = () => {
      if (cur.length) {
        const sizePt = Math.max(baseSize, ...cur.map((s) => s.kind === "text" ? s.sizePt : 0));
        lines.push({ segments: cur, yPt: 0, sizePt, align: align as never, style });
      }
      cur = [];
      curW = 0;
    };
    const push = (seg: Segment, w: number): void => {
      if (curW + w > maxWidth && cur.length) flushLine();
      cur.push(seg);
      curW += w;
    };
    for (const s of segs) {
      if (s.kind === "text") {
        for (const part of s.text.split(/(\s+)/)) {
          if (!part) continue;
          push({ ...s, text: part }, segmentWidthPt(part, s.sizePt, s.face));
        }
      } else if (s.kind === "math") push(s, s.math.widthPt + 8);
      else push(s, 0);
    }
    flushLine();
    if (lines.length > from) lines[lines.length - 1]!.style = `${style} last`;
  };

  for (const b of doc.root.children) {
    if (b.type === "paragraph") wrap(inlineToSegments(b.children as never, 11), (b as { align?: string }).align ?? "left", "paragraph", 11);
    else if (b.type === "heading") wrap(inlineToSegments(b.children as never, 20 - b.level * 2, { headingBold: true }), "left", "heading", 20 - b.level * 2);
    else if (b.type === "quote") wrap(inlineToSegments(b.children as never, 11), "left", "quote", 11);
    else if (b.type === "list") {
      for (const it of b.items) {
        const prefix = b.kind === "ordered" ? "1. " : "•  ";
        wrap([{ kind: "text", text: prefix, sizePt: 11, face: "Fa" }, ...inlineToSegments(it.content as never, 11)], "left", "list", 11);
      }
    } else if (b.type === "table") emitTable(lines, b, maxWidth);
    else if (b.type === "columns") emitColumns(lines, b, maxWidth);
    else if (b.type === "equation-block") {
      const math = parseMath(b.latex ?? "", 12, { display: true });
      lines.push({ segments: [{ kind: "math", math, sizePt: 12 }], yPt: 0, sizePt: 12, align: "center", style: "equation-block" });
    } else if (b.type === "horizontal-rule") {
      lines.push({ segments: [{ kind: "rule", widthPt: 0 }], yPt: 0, sizePt: 11, align: "left", style: "hr" });
    } else if (b.type === "page-break") {
      lines.push({ segments: [{ kind: "rule", widthPt: 0 }], yPt: 0, sizePt: 11, align: "left", style: "page-break" });
    } else if (b.type === "image") {
      const align = b.align === "center" || b.align === "right" ? b.align : "left";
      lines.push({
        segments: [{ kind: "text", text: "", sizePt: 0 }],
        yPt: 0, sizePt: 11, align, style: `image ${b.assetId} ${b.widthUm ?? 0} ${b.heightUm ?? 0}`,
      });
    }
  }

  const pages: PdfPage[] = [];
  let cur: Array<{ line: PdfLine; yPt: number }> = [];
  let y = pageHeightPt - m.marginTopPt;
  const usableH = pageHeightPt - m.marginTopPt - bottomPt;
  const usableW = maxWidth;
  const startPage = (): void => {
    if (!cur.length) return;
    pages.push(pageOf(cur));
    cur = [];
    y = pageHeightPt - m.marginTopPt;
  };
  const need = (heightPt: number): void => {
    if (heightPt <= 0 || !cur.length) return;
    if (y - heightPt < bottomPt) startPage();
  };
  let tableRow = -1;
  for (const line of lines) {
    if (line.style === "page-break") {
      startPage();
      y = pageHeightPt - m.marginTopPt;
      continue;
    }
    if (line.style === "table-top") {
      cur.push({ line, yPt: y });
      continue;
    }
    if (line.style.startsWith("table-cell") || line.style.startsWith("flow-cell")) {
      const parts = line.style.split(" ");
      const ri = Number(parts[3]);
      const rowH = Number(parts[5]) || 30;
      if (ri !== tableRow) {
        need(rowH);
        tableRow = ri;
      }
      cur.push({ line, yPt: y });
      continue;
    }
    if (line.style === "table-bottom") {
      need(24);
      cur.push({ line, yPt: y });
      y -= 24;
    } else if (line.style.startsWith("table-row-end")) {
      const rowH = Number(line.style.split(" ")[1]) || 30;
      cur.push({ line, yPt: y });
      y -= rowH;
      tableRow = -1;
    } else if (line.style.startsWith("image ")) {
      const parts = line.style.split(" ");
      const { hPt } = pdfImageDisplayPt(Number(parts[2]) || 0, Number(parts[3]) || 0, usableW, usableH);
      const cost = hPt + 13;
      need(cost);
      cur.push({ line, yPt: y });
      y -= cost;
    } else {
      const ext = lineVerticalExtent(line, 16);
      const paraGap = line.style.endsWith(" last") ? 4 : 2;
      const cost = ext.above + ext.below + paraGap;
      need(cost);
      y -= ext.above;
      cur.push({ line, yPt: y });
      y -= ext.below + paraGap;
    }
  }
  if (cur.length) pages.push(pageOf(cur));
  if (pages.length === 0) pages.push(pageOf([]));
  return pages;
}
