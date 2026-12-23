import { helveticaWidthPt, MATH_PAD_X, mathVisualExtents, pdfLiteralString, type MathBox } from "./equation.js";
import { pdfEscape, type PdfLine, type PdfPage, type TextSegment } from "./pdf-model.js";
import type { PortableDocument } from "../../core/model/types.js";
import { cellImagePt, pdfImageDisplayPt } from "./image-size.js";
import { cssColorToPdfRgb, hexToPdfRgb, paintTextRun, segmentWidthPt } from "./paint.js";
import { CODE_STYLE, calloutStyle } from "../rich-style.js";

/** "r g b" operands for a hex colour without '#'. */
function hexToPdfRgbOps(hex: string): string {
  return hexToPdfRgb(`#${hex}`) ?? "0 0 0";
}
import { TABLE_FILLS } from "../../core/model/table-look.js";

function tableCellFillToken(parts: string[]): string | null {
  const tagged = parts.find((p) => p.startsWith("F#") || p === "F-");
  if (tagged) return tagged === "F-" ? null : tagged.slice(1);
  const fill = parts[7];
  if (!fill || fill === "-") return null;
  return fill.startsWith("#") || fill.includes("rgb") ? fill : `#${fill.replace("#", "")}`;
}

export function pageContentStream(
  page: PdfPage,
  doc: PortableDocument,
  imageObjects: Map<string, number>,
): { stream: string } {
  void doc;
  let s = "";
  const marginPt = page.marginPt;
  let cursorX = marginPt;
  let tableState: { colW: number[]; row: number; x: number; y: number } | null = null;
  const pageWidthPt = page.widthPt;

  for (const { line, yPt } of page.lines) {
    const y = yPt;
    if (line.style === "page-break") continue;
    if (line.style === "hr") {
      s += `0.4 w 0.6 0.6 0.6 RG ${marginPt} ${y} m ${pageWidthPt - marginPt} ${y} l S\n`;
      continue;
    }
    if (line.style === "table-top" || line.style === "table-bottom" || line.style.startsWith("table-row-end")) {
      // The next row starts at the margin again, whatever its index (another table, a page split…).
      tableState = null;
      continue;
    }
    if (line.style.startsWith("table-cell") || line.style.startsWith("flow-cell")) {
      const parts = line.style.split(" ");
      const ri = Number(parts[3]);
      const cw = Number(parts[4]);
      const rowH = Number(parts[5]) || 28;
      const isTable = line.style.startsWith("table-cell");
      if (tableState === null || tableState.row !== ri) {
        tableState = { colW: [], row: ri, x: marginPt, y };
      }
      const fill = isTable ? tableCellFillToken(parts) : undefined;
      const rgb = fill ? cssColorToPdfRgb(fill) : null;
      const whiteFg = parts.includes("fgW") || (parts.includes("white") && (fill ?? "").toLowerCase() === TABLE_FILLS.header);
      if (rgb) {
        s += `${rgb} rg ${tableState.x.toFixed(2)} ${(y - rowH).toFixed(2)} ${cw.toFixed(2)} ${rowH.toFixed(2)} re f\n0 0 0 rg\n`;
      }
      if (isTable) {
        const noTop = parts.includes("no-top");
        const noBot = parts.includes("no-bot");
        const x0 = tableState.x;
        const x1 = x0 + cw;
        const y0 = y - rowH;
        const y1 = y;
        s += `0.3 w 0.45 0.45 0.45 RG\n`;
        if (!noTop && !noBot) {
          s += `${x0.toFixed(2)} ${y0.toFixed(2)} ${cw.toFixed(2)} ${rowH.toFixed(2)} re S\n`;
        } else {
          // Draw edges individually so no horizontal line cuts through a rowSpan cell.
          if (!noTop) s += `${x0.toFixed(2)} ${y1.toFixed(2)} m ${x1.toFixed(2)} ${y1.toFixed(2)} l S\n`;
          if (!noBot) s += `${x0.toFixed(2)} ${y0.toFixed(2)} m ${x1.toFixed(2)} ${y0.toFixed(2)} l S\n`;
          s += `${x0.toFixed(2)} ${y0.toFixed(2)} m ${x0.toFixed(2)} ${y1.toFixed(2)} l S\n`;
          s += `${x1.toFixed(2)} ${y0.toFixed(2)} m ${x1.toFixed(2)} ${y1.toFixed(2)} l S\n`;
        }
      }
      if (isTable && parts.includes("skip")) {
        // Slot covered by a merged cell from an earlier row: fill/outer edges already painted.
        tableState.x += cw;
        cursorX = tableState.x;
        continue;
      }
      const rows = splitCellRows(line.segments);
      const fontSize = 11;
      const advances = rows.map((rowSegs) => cellRowAdvance(rowSegs, isTable ? 12 : 14));
      const textH = advances.reduce((n, a) => n + a, 0);
      const imgTok = isTable ? parts[8] : parts[7];
      const imgId = imgTok && imgTok !== "-" && !imgTok.startsWith("va-") ? imgTok : undefined;
      const objNum = imgId ? imageObjects.get(imgId) : undefined;
      const img = objNum ? cellImagePt(Number(isTable ? parts[9] : parts[8]), Number(isTable ? parts[10] : parts[9]), cw) : null;
      const imgLast = parts.includes("img-last");
      const imgRoom = img ? img.hPt + 6 : 0;
      const blockH = textH + imgRoom || (isTable ? 12 : 14);
      const pad = isTable ? 8 : 12;
      const vAlign = parts.includes("va-bottom") ? "bottom" : parts.includes("va-middle") ? "middle" : "top";
      let ty = y - (rowH - blockH) / 2 - pad;
      if (vAlign === "top") ty = y - pad;
      else if (vAlign === "bottom") ty = y - rowH + blockH - 4;
      const cellAlign = (isTable && (parts[6] === "center" || parts[6] === "right"))
        ? parts[6]
        : (line.align === "center" || line.align === "right" ? line.align : "left");
      // Text and image go one below the other, in the order they were written. `ty` is a baseline.
      let imgTop = ty + (isTable ? 4 : 8);
      if (imgLast) imgTop -= textH + 2;
      else ty -= imgRoom + (img && textH ? 4 : 0);
      let rowI = 0;
      for (const rowSegs of rows) {
        let textW = 0;
        for (const seg of rowSegs) {
          textW += seg.kind === "text" ? segmentWidthPt(seg.text, seg.sizePt || fontSize, seg.face) : seg.kind === "math" ? seg.math.widthPt + MATH_PAD_X * 2 : 0;
        }
        let sx = tableState.x + 4;
        if (cellAlign === "center") sx = tableState.x + Math.max(4, (cw - textW) / 2);
        else if (cellAlign === "right") sx = tableState.x + Math.max(4, cw - 4 - textW);
        for (const seg of rowSegs) {
          if (seg.kind === "text") {
            const painted = paintTextRun(seg.text, sx, ty, paintOpts(seg, fontSize, whiteFg));
            s += painted.ops;
            sx += painted.width;
          } else if (seg.kind === "math") {
            s += mathOps(seg.math, sx + MATH_PAD_X, ty, "F3", "F2");
            sx += seg.math.widthPt + MATH_PAD_X * 2;
          }
        }
        ty -= advances[rowI++] ?? 14;
      }
      if (img && imgId) {
        const { wPt, hPt } = img;
        const name = `Im${imgId.replace(/[^A-Za-z0-9]/g, "_")}`;
        // The image honours the cell's horizontal alignment (centered / right).
        const imgX = cellAlign === "center" ? tableState.x + Math.max(4, (cw - wPt) / 2)
          : cellAlign === "right" ? tableState.x + Math.max(4, cw - 4 - wPt)
          : tableState.x + 4;
        s += `q ${wPt.toFixed(2)} 0 0 ${hPt.toFixed(2)} ${imgX.toFixed(2)} ${(imgTop - hPt).toFixed(2)} cm /${name} Do Q\n`;
      }
      const gap = isTable ? 0 : Number(parts[6]) || 0;
      tableState.x += cw + gap;
      cursorX = tableState.x;
      continue;
    }
    if (line.style.startsWith("image ")) {
      const parts = line.style.split(" ");
      const assetId = parts[1];
      const wUm = Number(parts[2]) || 150000;
      const hUm = Number(parts[3]) || 90000;
      const objNum = imageObjects.get(assetId);
      const maxW = pageWidthPt - marginPt * 2;
      const maxH = Math.max(24, y - marginPt);
      const { wPt, hPt } = pdfImageDisplayPt(wUm, hUm, maxW, maxH);
      if (!objNum) {
        s += `BT /F1 9 Tf 1 0 0 1 ${marginPt} ${y} Tm (${pdfEscape(`[missing image ${assetId}]`)}) Tj ET\n`;
        continue;
      }
      const x = line.align === "center"
        ? (pageWidthPt - wPt) / 2
        : line.align === "right"
          ? pageWidthPt - marginPt - wPt
          : marginPt;
      const yy = y - hPt;
      const name = `Im${assetId.replace(/[^A-Za-z0-9]/g, "_")}`;
      s += `q ${wPt.toFixed(2)} 0 0 ${hPt.toFixed(2)} ${x.toFixed(2)} ${yy.toFixed(2)} cm /${name} Do Q\n`;
      cursorX = marginPt;
      continue;
    }
    if (line.style === "equation-block") {
      const mathSeg = line.segments.find((x): x is { kind: "math"; math: MathBox; sizePt: number } => x.kind === "math");
      if (mathSeg) {
        const x = (pageWidthPt - mathSeg.math.widthPt) / 2;
        s += mathOps(mathSeg.math, x, y, "F3", "F2");
      }
      cursorX = marginPt;
      continue;
    }

    if (line.style === "footnote-divider") {
      s += `0.5 w 0.4 0.4 0.4 RG\n${marginPt.toFixed(2)} ${y.toFixed(2)} m ${(marginPt + 141.7).toFixed(2)} ${y.toFixed(2)} l S\n0 0 0 RG\n`;
      cursorX = marginPt;
      continue;
    }

    if (line.style.startsWith("code-line")) {
      const rightMarginPt = page.marginRightPt ?? marginPt;
      const w = pageWidthPt - marginPt - rightMarginPt;
      const band = line.bandPt ?? { above: 10, below: 3 };
      s += `q ${hexToPdfRgbOps(CODE_STYLE.background)} rg ${marginPt.toFixed(2)} ${(y - band.below).toFixed(2)} ${w.toFixed(2)} ${(band.above + band.below).toFixed(2)} re f Q\n`;
    }

    if (line.style.startsWith("callout-")) {
      const parts = line.style.split(" ");
      const variant = parts[1] || "info";
      const rightMarginPt = page.marginRightPt ?? marginPt;
      const w = pageWidthPt - marginPt - rightMarginPt;
      const look = calloutStyle(variant);
      const band = line.bandPt ?? { above: 11, below: 4 };
      const top = y + band.above;
      const bottom = y - band.below;
      s += `q ${hexToPdfRgbOps(look.tint)} rg ${marginPt.toFixed(2)} ${bottom.toFixed(2)} ${w.toFixed(2)} ${(top - bottom).toFixed(2)} re f Q\n`;
      s += `q 2.5 w ${hexToPdfRgbOps(look.accent)} RG ${marginPt.toFixed(2)} ${bottom.toFixed(2)} m ${marginPt.toFixed(2)} ${top.toFixed(2)} l S Q\n`;
    }

    if (/^quote( |$)/.test(line.style)) {
      const band = line.bandPt ?? { above: 11, below: 4 };
      s += `q 2 w 0.8 0.82 0.85 RG ${(marginPt + 1).toFixed(2)} ${(y - band.below).toFixed(2)} m ${(marginPt + 1).toFixed(2)} ${(y + band.above).toFixed(2)} l S Q\n`;
    }

    if (line.style.startsWith("list-task")) {
      const isChecked = line.style.includes("checked") && !line.style.includes("unchecked");
      // Nested tasks: the box moves with the indent spaces the layout put before the text.
      const depth = Number(/indent-(\d+)/.exec(line.style)?.[1] ?? 0);
      const bx = marginPt + (depth ? segmentWidthPt("    ".repeat(depth), 11, "Fa") : 0);
      s += `q 0.8 w 0.4 0.4 0.4 RG ${bx.toFixed(2)} ${(y - 1).toFixed(2)} 10.00 10.00 re S Q\n`;
      if (isChecked) {
        const by = y - 1;
        s += `q 1.2 w 0.1 0.6 0.2 RG ${(bx + 2).toFixed(2)} ${(by + 5).toFixed(2)} m ${(bx + 4.5).toFixed(2)} ${(by + 2.5).toFixed(2)} l ${(bx + 8).toFixed(2)} ${(by + 8).toFixed(2)} l S Q\n`;
      }
    }

    if (line.style.startsWith("toc-entry ")) {
      const parts = line.style.split(" ");
      const indent = Number(parts[3]) || 0;
      const leaderStyle = parts[4] || "dots";
      const targetPageNum = parts[5] || "1";
      const title = line.segments.map((s) => (s.kind === "text" ? s.text : "")).join("");
      const rightMarginPt = page.marginRightPt ?? marginPt;
      const usableRightX = pageWidthPt - rightMarginPt;
      const leftX = marginPt + indent;
      const sizePt = line.sizePt || 10;
      const face = line.segments[0]?.kind === "text" ? line.segments[0].face : undefined;

      const titlePainted = paintTextRun(title, leftX, y, { sizePt, face });
      s += titlePainted.ops;

      const numW = segmentWidthPt(targetPageNum, sizePt, face);
      const pagePainted = paintTextRun(targetPageNum, usableRightX - numW, y, { sizePt, face });
      s += pagePainted.ops;

      if (leaderStyle === "dots") {
        const dotStart = leftX + titlePainted.width + 6;
        const dotEnd = usableRightX - numW - 6;
        if (dotEnd > dotStart) {
          const dotUnit = ". ";
          const dotUnitW = segmentWidthPt(dotUnit, sizePt);
          const count = Math.max(1, Math.floor((dotEnd - dotStart) / dotUnitW));
          const dots = dotUnit.repeat(count);
          const dotsPainted = paintTextRun(dots, dotStart, y, { sizePt });
          s += dotsPainted.ops;
        }
      } else if (leaderStyle === "line") {
        const lineStart = leftX + titlePainted.width + 6;
        const lineEnd = usableRightX - numW - 6;
        if (lineEnd > lineStart) {
          s += `0.5 w 0.4 0.4 0.4 RG\n${lineStart.toFixed(2)} ${(y + 2).toFixed(2)} m ${lineEnd.toFixed(2)} ${(y + 2).toFixed(2)} l S\n0 0 0 RG\n`;
        }
      }
      cursorX = marginPt;
      continue;
    }

    const segs = line.segments;
    let x = marginPt + (line.indentPt ?? 0);
    if (line.align === "center" || line.align === "right") {
      let w = 0;
      for (const seg of segs) {
        w += seg.kind === "text" ? segmentWidthPt(seg.text, seg.sizePt, seg.face) : seg.kind === "math" ? seg.math.widthPt + MATH_PAD_X * 2 : 0;
      }
      const rightMarginPt = page.marginRightPt ?? marginPt;
      x = line.align === "center" ? (pageWidthPt - w) / 2 : pageWidthPt - rightMarginPt - w;
    }
    cursorX = x;
    const firstText = segs.find((seg) => seg.kind === "text" && seg.text.length > 0);
    const sizePt = line.sizePt || (firstText && firstText.kind === "text" ? firstText.sizePt : 11);
    let inText = false;
    for (const seg of segs) {
      if (seg.kind === "text" && seg.text.length === 0) continue;
      if (seg.kind === "text") {
        const painted = paintTextRun(seg.text, cursorX, y, paintOpts(seg, sizePt, false));
        s += painted.ops;
        cursorX += painted.width;
        inText = true;
      } else if (seg.kind === "math") {
        s += mathOps(seg.math, cursorX + MATH_PAD_X, y, "F3", "F2");
        cursorX += seg.math.widthPt + MATH_PAD_X * 2;
        inText = true;
      }
    }
    void inText;
  }
  return { stream: s };
}

function paintOpts(seg: TextSegment, fallbackSize: number, whiteFg: boolean) {
  return {
    sizePt: seg.sizePt || fallbackSize,
    face: seg.face,
    color: seg.color || (whiteFg ? "#ffffff" : undefined),
    background: seg.background,
    underline: seg.underline,
    strike: seg.strike,
    risePt: seg.risePt,
  };
}

function splitCellRows(segs: PdfLine["segments"]): PdfLine["segments"][] {
  const rows: PdfLine["segments"][] = [[]];
  for (const seg of segs) {
    if (seg.kind === "rule") rows.push([]);
    else rows[rows.length - 1]!.push(seg);
  }
  return rows.filter((r) => r.length);
}

function cellRowAdvance(rowSegs: PdfLine["segments"], fallback: number): number {
  let h = fallback;
  for (const seg of rowSegs) {
    if (seg.kind === "math") {
      const e = mathVisualExtents(seg.math);
      h = Math.max(h, e.abovePt + e.belowPt);
    } else if (seg.kind === "text") h = Math.max(h, seg.sizePt + 3);
  }
  return h;
}

function mathOps(math: MathBox, x: number, y: number, f1: string, f2: string): string {
  let s = "";
  const ox = x;
  if (math.vector) s += `q 1 0 0 1 ${x.toFixed(2)} ${y.toFixed(2)} cm\n${math.vector}Q\n0 0 0 rg 0 0 0 RG\n`;
  for (const r of math.runs) {
    const fn = r.font === "Symbol" ? f2 : f1;
    s += `BT /${fn} ${r.sizePt.toFixed(2)} Tf 1 0 0 1 ${(ox + r.xPt).toFixed(2)} ${(y + r.yPt).toFixed(2)} Tm ${pdfLiteralString(r.text)} Tj ET\n`;
  }
  for (const rl of math.rules) {
    s += `0.6 w 0 0 0 RG 0 0 0 rg ${(x + rl.xPt).toFixed(2)} ${(y + rl.yPt - rl.heightPt / 2).toFixed(2)} ${rl.widthPt.toFixed(2)} ${rl.heightPt.toFixed(2)} re f S\n`;
  }
  for (const path of math.paths ?? []) {
    if (path.points.length < 2) continue;
    const p0 = path.points[0]!;
    s += `1 J 1 j ${path.widthPt.toFixed(2)} w 0 0 0 RG ${(x + p0.xPt).toFixed(2)} ${(y + p0.yPt).toFixed(2)} m`;
    for (let i = 1; i < path.points.length; i++) {
      const p = path.points[i]!;
      s += ` ${(x + p.xPt).toFixed(2)} ${(y + p.yPt).toFixed(2)} l`;
    }
    s += ` S\n0 J 0 j\n`;
  }
  return s;
}
