import { pdfImageDisplayPt } from "./image-size.js";
export { pdfImageDisplayPt };
import type { HeaderFooterZone, HeadingNode, InlineNode, PortableDocument, SectionSettings } from "../../core/model/types.js";
import { MATH_PAD_X, parseMath } from "./equation.js";
import type { PdfHeadingAnchor, PdfLine, PdfPage, PdfTocLink, PdfUriLink, Segment } from "./pdf-model.js";
import { pdfPageMetrics } from "./page-metrics.js";
import { emitTable, inlineToSegments, lineVerticalExtent } from "./layout-table.js";
import { emitColumns } from "./layout-columns.js";
import { segmentWidthPt } from "./paint.js";
import type { PdfFace } from "./fonts.js";
import { resolveDynamicVariables } from "../layout/dynamic-vars.js";
import { withFootnoteMarks } from "../layout/document-outline.js";
import { tokenizeLine } from "../../core/code-highlight/index.js";
import { pdfDocFaceForMarks } from "../../fonts/catalog.js";
import { CODE_STYLE, calloutStyle } from "../rich-style.js";
import type { ListNode } from "../../core/model/types.js";

/**
 * Page number of each heading as the PDF paginates the document. DOCX and ODT
 * use it to fill their table of contents, so all three formats agree.
 */
export function headingPageNumbers(doc: PortableDocument): Map<string, number> {
  const pages = new Map<string, number>();
  buildPdfPages(doc).forEach((page, i) => {
    for (const h of page.headings ?? []) if (!pages.has(h.id)) pages.set(h.id, page.pageNumber ?? i + 1);
  });
  return pages;
}

export function buildPdfPages(source: PortableDocument): PdfPage[] {
  // Footnote refs get their final mark (1, 2, 3… or the custom one) up front.
  const doc = withFootnoteMarks(source);
  const m = pdfPageMetrics(doc);
  const pageHeightPt = m.heightPt;
  const pageWidthPt = m.widthPt;
  const marginPt = m.marginLeftPt;
  const bottomPt = m.marginBottomPt;
  const maxWidth = pageWidthPt - m.marginLeftPt - m.marginRightPt;
  const lines: PdfLine[] = [];

  const pt = (um: number): number => Math.round((um / 25400) * 72);
  const hf = doc.page.headerFooter;
  const headerDistPt = hf ? pt(hf.headerDistanceUm ?? 12700) : 0;
  const footerDistPt = hf ? pt(hf.footerDistanceUm ?? 12700) : 0;
  const effectiveTopPt = (hf?.header || hf?.firstPageHeader || hf?.evenPageHeader)
    ? Math.max(m.marginTopPt, headerDistPt + 16)
    : m.marginTopPt;
  const effectiveBottomPt = (hf?.footer || hf?.firstPageFooter || hf?.evenPageFooter)
    ? Math.max(bottomPt, footerDistPt + 16)
    : bottomPt;

  let activeWidthPt = pageWidthPt;
  let activeHeightPt = pageHeightPt;
  let activeMarginLeftPt = marginPt;
  let activeMarginRightPt = m.marginRightPt;
  let activeMaxWidth = maxWidth;

  /** `indentPt` shifts every line; `hangPt` only the ones after the first. */
  const wrap = (segs: Segment[], align: string, style: string, baseSize: number, opts: { indentPt?: number; hangPt?: number } = {}): void => {
    const from = lines.length;
    const lineIndent = (): number => (opts.indentPt ?? 0) + (lines.length > from ? opts.hangPt ?? 0 : 0);
    let cur: Segment[] = [];
    let curW = 0;
    const flushLine = () => {
      if (cur.length) {
        const sizePt = Math.max(baseSize, ...cur.map((s) => s.kind === "text" ? s.sizePt : 0));
        const indentPt = lineIndent();
        lines.push({ segments: cur, yPt: 0, sizePt, align: align as never, style, ...(indentPt ? { indentPt } : {}) });
      }
      cur = [];
      curW = 0;
    };
    const push = (seg: Segment, w: number): void => {
      if (curW + w > activeMaxWidth - lineIndent() && cur.length) {
        flushLine();
        if (seg.kind === "text" && !seg.text.trim()) return; // no leading space on a new line
      }
      cur.push(seg);
      curW += w;
    };
    for (const s of segs) {
      if (s.kind === "text") {
        for (const part of s.text.split(/(\s+)/)) {
          if (!part) continue;
          push({ ...s, text: part }, segmentWidthPt(part, s.sizePt, s.face));
        }
      } else if (s.kind === "math") push(s, s.math.widthPt + MATH_PAD_X * 2);
      else flushLine(); // hard break
    }
    flushLine();
    if (lines.length > from) lines[lines.length - 1]!.style = `${style} last`;
  };

  /** Footnote id → its lines (9 pt, wrapped to the text width), filled at the first reference. */
  const footnoteLines = new Map<string, Segment[][]>();
  const layoutFootnote = (fnId: string, mark: string, maxW: number): Segment[][] => {
    const out: Segment[][] = [];
    const blocks = doc.footnotes?.[fnId]?.blocks ?? [];
    blocks.forEach((fb, i) => {
      if (fb.type !== "paragraph" && fb.type !== "quote") return;
      const segs = inlineToSegments(fb.children as never, 9);
      const lead: Segment[] = i === 0 ? [{ kind: "text", text: `${mark}  `, sizePt: 9, face: "Fa" }] : [];
      out.push(...wrapSegments([...lead, ...segs], maxW));
    });
    if (!out.length) out.push([{ kind: "text", text: mark, sizePt: 9, face: "Fa" }]);
    return out;
  };

  for (const b of doc.root.children) {
    if (b.type === "paragraph" || b.type === "quote") {
      const from = lines.length;
      const segs = inlineToSegments(b.children as never, 11);
      if (b.type === "quote") for (const s of segs) if (s.kind === "text") s.color ??= "#555555";
      wrap(segs, (b as { align?: string }).align ?? "left", b.type, 11, { indentPt: b.type === "quote" ? 12 : 0 });
      // Footnotes referenced here: laid out once (wrapped, links kept) and
      // attached to the line so the page that holds it also holds the note.
      const fnRefs = (b.children ?? []).filter((c) => (c as { type: string }).type === "footnote-ref");
      for (const fnRef of fnRefs) {
        const fnId = (fnRef as unknown as { footnoteId: string }).footnoteId;
        if (!footnoteLines.has(fnId)) {
          const mark = (fnRef as unknown as { customMark?: string }).customMark ?? "1";
          footnoteLines.set(fnId, layoutFootnote(fnId, mark, activeMaxWidth));
        }
        if (lines.length > from) lines[lines.length - 1]!.style += ` fn:${fnId}`;
      }
    } else if (b.type === "heading") wrap(inlineToSegments(b.children as never, 20 - b.level * 2, { headingBold: true }), b.align ?? "left", `heading ${b.id} ${b.level}`, 20 - b.level * 2);
    else if (b.type === "list") {
      // Nested lists are indented with spaces in the body font (lines carry no indent of their own).
      const emitList = (list: ListNode, depth: number): void => {
        const pad = "    ".repeat(depth);
        list.items.forEach((it, idx) => {
          if (it.checked !== undefined) {
            const from = lines.length;
            wrap(
              [{ kind: "text", text: `${pad}    `, sizePt: 11, face: "Fa" }, ...inlineToSegments(it.content as never, 11)],
              "left",
              `list-task ${it.checked ? "checked" : "unchecked"}${depth ? ` indent-${depth}` : ""}`,
              11,
              { hangPt: segmentWidthPt(`${pad}    `, 11, "Fa") },
            );
            // Only the first line of a wrapped task carries the checkbox.
            for (let i = from + 1; i < lines.length; i++) lines[i]!.style = lines[i]!.style.replace("list-task", "task-cont");
          } else {
            // Glyphs every embedded document font has (U+25E6 ◦ is missing from Liberation/Noto subsets).
            const bullets = ["\u2022", "\u2013", "\u00B7"];
            const prefix = list.kind === "ordered" ? `${idx + 1}. ` : `${bullets[depth % 3]}  `;
            wrap([{ kind: "text", text: pad + prefix, sizePt: 11, face: "Fa" }, ...inlineToSegments(it.content as never, 11)], "left", "list", 11, { hangPt: segmentWidthPt(pad + prefix, 11, "Fa") });
          }
          if (it.nested) emitList(it.nested, depth + 1);
        });
      };
      emitList(b, 0);
    } else if (b.type === "table") emitTable(lines, b, activeMaxWidth);
    else if (b.type === "columns") emitColumns(lines, b, activeMaxWidth);
    else if (b.type === "equation-block") {
      const math = parseMath(b.latex ?? "", 12, { display: true });
      lines.push({ segments: [{ kind: "math", math, sizePt: 12 }], yPt: 0, sizePt: 12, align: "center", style: "equation-block" });
    } else if (b.type === "horizontal-rule") {
      lines.push({ segments: [{ kind: "rule", widthPt: 0 }], yPt: 0, sizePt: 11, align: "left", style: "hr" });
    } else if (b.type === "page-break") {
      lines.push({ segments: [{ kind: "rule", widthPt: 0 }], yPt: 0, sizePt: 11, align: "left", style: "page-break" });
    } else if (b.type === "section-break") {
      const s = b.settings ?? {};
      let wPt = s.widthUm ? pt(s.widthUm) : pageWidthPt;
      let hPt = s.heightUm ? pt(s.heightUm) : pageHeightPt;
      if (s.orientation === "landscape" && wPt < hPt) {
        const tmp = wPt; wPt = hPt; hPt = tmp;
      } else if (s.orientation === "portrait" && wPt > hPt) {
        const tmp = wPt; wPt = hPt; hPt = tmp;
      }
      activeWidthPt = wPt;
      activeHeightPt = hPt;
      if (s.marginsUm) {
        activeMarginLeftPt = pt(s.marginsUm.left);
        activeMarginRightPt = pt(s.marginsUm.right);
      }
      activeMaxWidth = activeWidthPt - activeMarginLeftPt - activeMarginRightPt;
      lines.push({
        segments: [{ kind: "rule", widthPt: 0 }],
        yPt: 0,
        sizePt: 11,
        align: "left",
        style: `section-break ${JSON.stringify(b.settings ?? {})}`,
      });
    } else if (b.type === "table-of-contents") {
      const maxDepth = b.maxDepth ?? 3;
      const leaderStyle = b.leaderStyle ?? "dots";
      const headings = doc.root.children.filter((c): c is HeadingNode => c.type === "heading" && c.level <= maxDepth);
      for (const h of headings) {
        const title = (h.children ?? []).map((c) => (c.type === "text" ? c.text : "")).join("");
        const indent = (h.level - 1) * 16;
        lines.push({
          segments: [{ kind: "text", text: title, sizePt: 10, face: pdfDocFaceForMarks(h.level === 1, false) ?? "Fa" }],
          yPt: 0,
          sizePt: 10,
          align: "left",
          style: `toc-entry ${h.id} ${h.level} ${indent} ${leaderStyle}`,
        });
      }
    } else if (b.type === "image") {
      const align = b.align === "center" || b.align === "right" ? b.align : "left";
      lines.push({
        segments: [{ kind: "text", text: "", sizePt: 0 }],
        yPt: 0, sizePt: 11, align, style: `image ${b.assetId} ${b.widthUm ?? 0} ${b.heightUm ?? 0}`,
      });
    } else if (b.type === "code-block") {
      const code = b.code ?? "";
      const codeLines = code.split("\n");
      const showLineNumbers = b.showLineNumbers !== false;
      const lineStart = b.lineStart ?? 1;

      for (let i = 0; i < codeLines.length; i++) {
        const lineNum = lineStart + i;
        const lineText = codeLines[i]!;
        const tokens = tokenizeLine(lineText, b.language);
        const segs: Segment[] = [];

        if (showLineNumbers) {
          segs.push({
            kind: "text",
            text: `${String(lineNum).padStart(3, " ")} `,
            sizePt: 9,
            face: monoFace(false),
            color: `#${CODE_STYLE.lineNumber}`,
          });
        }

        for (const t of tokens) {
          segs.push({
            kind: "text",
            text: t.text,
            sizePt: 9,
            face: monoFace(t.kind === "keyword"),
            color: t.colorHex,
          });
        }

        lines.push({
          segments: segs,
          yPt: 0,
          sizePt: 9,
          align: "left",
          style: `code-line ${b.id}_${i}${i === 0 ? " start" : ""}`,
        });
      }
      if (lines.length) lines[lines.length - 1]!.style += " end";
    } else if (b.type === "callout") {
      const variant = b.variant ?? "info";
      const look = calloutStyle(variant);
      lines.push({
        segments: [
          { kind: "text", text: "  ", sizePt: 10, face: "Fa" },
          { kind: "text", text: b.title || look.label, sizePt: 10, face: pdfDocFaceForMarks(true, false) ?? "Fb", color: `#${look.accent}` },
        ],
        yPt: 0,
        sizePt: 10,
        align: "left",
        style: `callout-title ${variant} ${b.id} start`,
      });

      const row = (lead: string, segs: Segment[]): void => {
        const text = `  ${lead}`;
        wrap([{ kind: "text", text, sizePt: 10, face: "Fa" }, ...segs], "left", `callout-line ${variant} ${b.id}`, 10, { hangPt: segmentWidthPt(text, 10, "Fa") });
      };
      const listRows = (list: ListNode, depth: number): void => list.items.forEach((it, i) => {
        const marker = it.checked !== undefined ? (it.checked ? "[x] " : "[ ] ") : list.kind === "ordered" ? `${i + 1}. ` : "\u2022  ";
        row("    ".repeat(depth) + marker, inlineToSegments(it.content as never, 10));
        if (it.nested) listRows(it.nested, depth + 1);
      });
      for (const child of b.children ?? []) {
        if (child.type === "paragraph" || child.type === "quote") row("", inlineToSegments(child.children as never, 10));
        else if (child.type === "heading") row("", inlineToSegments(child.children as never, 11, { headingBold: true }));
        else if (child.type === "list") listRows(child, 0);
        else if (child.type === "code-block") for (const text of child.code.split("\n")) row("", [{ kind: "text", text: text || " ", sizePt: 9, face: monoFace(false) }]);
      }
      lines[lines.length - 1]!.style += " end";
    }
  }

  let curWidthPt = pageWidthPt;
  let curHeightPt = pageHeightPt;
  let curMarginLeftPt = marginPt;
  let curMarginRightPt = m.marginRightPt;
  let curMarginTopPt = m.marginTopPt;
  let curMarginBottomPt = bottomPt;
  let curEffectiveTopPt = effectiveTopPt;
  let curEffectiveBottomPt = effectiveBottomPt;
  let curSectionPageNum: number | undefined;
  let curHeadings: PdfHeadingAnchor[] = [];
  let curTocLinks: PdfTocLink[] = [];
  let curUriLinks: PdfUriLink[] = [];

  const pageOf = (rows: PdfPage["lines"]): PdfPage => {
    const pNum = curSectionPageNum !== undefined ? curSectionPageNum++ : undefined;
    return {
      lines: rows,
      widthPt: curWidthPt,
      heightPt: curHeightPt,
      marginPt: curMarginLeftPt,
      marginRightPt: curMarginRightPt,
      pageNumber: pNum,
      headings: curHeadings,
      tocLinks: curTocLinks,
      uriLinks: curUriLinks,
    };
  };

  /** Clickable areas of the line's links (left-aligned text lines). */
  const collectUriLinks = (line: PdfLine, yPt: number): void => {
    let segX = curMarginLeftPt + (line.indentPt ?? 0);
    for (const seg of line.segments) {
      const segW = seg.kind === "text"
        ? segmentWidthPt(seg.text, seg.sizePt, seg.face)
        : (seg.kind === "math" ? seg.math.widthPt + MATH_PAD_X * 2 : (seg.kind === "rule" ? seg.widthPt : 0));
      if (seg.kind === "text" && seg.linkHref) {
        curUriLinks.push({ rectPt: [segX, yPt - 2, segX + segW, yPt + seg.sizePt + 2], uri: seg.linkHref });
      }
      segX += segW;
    }
  };

  let curFootnotes: string[] = [];
  let curFootnoteReservePt = 0;
  const FOOTNOTE_LINE_PT = 11;

  const flushFootnotesToCur = (): void => {
    if (!curFootnotes.length) return;
    const rows = curFootnotes.flatMap((id) => (footnoteLines.get(id) ?? []).map((segments) => ({ id, segments })));
    const dividerY = curEffectiveBottomPt + rows.length * FOOTNOTE_LINE_PT + 4;
    cur.push({
      line: { segments: [{ kind: "rule", widthPt: 141.7 }], yPt: 0, sizePt: 10, align: "left", style: "footnote-divider" },
      yPt: dividerY,
    });
    rows.forEach((row, i) => {
      const fnY = curEffectiveBottomPt + (rows.length - 1 - i) * FOOTNOTE_LINE_PT;
      const line: PdfLine = { segments: row.segments, yPt: 0, sizePt: 9, align: "left", style: `footnote ${row.id}` };
      cur.push({ line, yPt: fnY });
      collectUriLinks(line, fnY);
    });
  };

  const pages: PdfPage[] = [];
  let cur: Array<{ line: PdfLine; yPt: number }> = [];
  let y = curHeightPt - curEffectiveTopPt;
  const startPage = (): void => {
    if (!cur.length) return;
    flushFootnotesToCur();
    pages.push(pageOf(cur));
    cur = [];
    curHeadings = [];
    curTocLinks = [];
    curUriLinks = [];
    curFootnotes = [];
    curFootnoteReservePt = 0;
    y = curHeightPt - curEffectiveTopPt;
  };
  const need = (heightPt: number): void => {
    if (heightPt <= 0 || !cur.length) return;
    if (y - heightPt < curEffectiveBottomPt + curFootnoteReservePt) startPage();
  };
  let tableRow = -1;
  let headingId: string | undefined;
  /** Header rows of the current table, drawn again when it goes on to another page. */
  let headerRows: PdfLine[] = [];
  let headerHeightPt = 0;
  for (const line of lines) {
    for (const m of line.style.matchAll(/ fn:(\S+)/g)) {
      const fnId = m[1]!;
      if (curFootnotes.includes(fnId)) continue;
      curFootnotes.push(fnId);
      curFootnoteReservePt += (footnoteLines.get(fnId)?.length ?? 1) * FOOTNOTE_LINE_PT + (curFootnotes.length === 1 ? 6 : 0);
    }
    if (line.style === "page-break") {
      startPage();
      y = curHeightPt - curEffectiveTopPt;
      continue;
    }
    if (line.style.startsWith("section-break")) {
      startPage();
      const settingsStr = line.style.slice("section-break ".length);
      let s: SectionSettings = {};
      try { s = JSON.parse(settingsStr); } catch {}
      let wPt = s.widthUm ? pt(s.widthUm) : pageWidthPt;
      let hPt = s.heightUm ? pt(s.heightUm) : pageHeightPt;
      if (s.orientation === "landscape" && wPt < hPt) {
        const tmp = wPt; wPt = hPt; hPt = tmp;
      } else if (s.orientation === "portrait" && wPt > hPt) {
        const tmp = wPt; wPt = hPt; hPt = tmp;
      }
      curWidthPt = wPt;
      curHeightPt = hPt;
      if (s.marginsUm) {
        curMarginLeftPt = pt(s.marginsUm.left);
        curMarginRightPt = pt(s.marginsUm.right);
        curMarginTopPt = pt(s.marginsUm.top);
        curMarginBottomPt = pt(s.marginsUm.bottom);
      }
      curEffectiveTopPt = (hf?.header || hf?.firstPageHeader || hf?.evenPageHeader)
        ? Math.max(curMarginTopPt, headerDistPt + 16)
        : curMarginTopPt;
      curEffectiveBottomPt = (hf?.footer || hf?.firstPageFooter || hf?.evenPageFooter)
        ? Math.max(curMarginBottomPt, footerDistPt + 16)
        : curMarginBottomPt;
      if (s.restartPageNumbering) {
        curSectionPageNum = s.startPageNumber ?? 1;
      }
      y = curHeightPt - curEffectiveTopPt;
      continue;
    }
    if (line.style === "table-top") {
      headerRows = [];
      headerHeightPt = 0;
      cur.push({ line, yPt: y });
      continue;
    }
    if (line.style.startsWith("table-cell") || line.style.startsWith("flow-cell")) {
      const parts = line.style.split(" ");
      const ri = Number(parts[3]);
      const rowH = Number(parts[5]) || 30;
      const isHeader = parts.includes("hdr");
      if (ri !== tableRow) {
        const page = pages.length;
        need(rowH);
        tableRow = ri;
        // Not worth it when the header would take most of the page.
        if (pages.length > page && !isHeader && line.style.startsWith("table-cell") && headerHeightPt + rowH < y / 2) {
          let top = y;
          for (const h of headerRows) {
            cur.push({ line: h, yPt: top });
            if (h.style.startsWith("table-row-end")) top -= Number(h.style.split(" ")[1]) || 30;
          }
          y = top;
        }
      }
      if (isHeader) headerRows.push(line);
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
      if (headerRows.length && !headerRows[headerRows.length - 1]!.style.startsWith("table-row-end") && headerRows.includes(cur[cur.length - 2]!.line)) {
        headerRows.push(line);
        headerHeightPt += rowH;
      }
      y -= rowH;
      tableRow = -1;
    } else if (line.style.startsWith("image ")) {
      const parts = line.style.split(" ");
      const usableW = curWidthPt - curMarginLeftPt - curMarginRightPt;
      const usableH = curHeightPt - curEffectiveTopPt - curEffectiveBottomPt;
      const { hPt } = pdfImageDisplayPt(Number(parts[2]) || 0, Number(parts[3]) || 0, usableW, usableH);
      const cost = hPt + 13;
      need(cost);
      cur.push({ line, yPt: y });
      y -= cost;
    } else {
      const ext = lineVerticalExtent(line, 16);
      // " end" closes a boxed block (code, callout): its background stops there
      // and the block gets the extra space a paragraph would.
      const blockEnd = line.style.endsWith(" end") || line.style === "quote last";
      const paraGap = blockEnd ? 8 : line.style.endsWith(" last") ? 4 : 2;
      const isHeading = line.style.startsWith("heading ");
      // A heading sits closer to its own text than to what came before, and never ends a page.
      if (isHeading || (line.style.startsWith("callout-title") && !blockEnd)) need(HEADING_SPACE_PT + ext.above + ext.below + paraGap + 20);
      const padTop = / start( |$)/.test(line.style) ? 4 : isHeading && cur.length && headingId !== line.style.split(" ")[1] ? HEADING_SPACE_PT : 0;
      headingId = isHeading ? line.style.split(" ")[1] : undefined;
      const cost = padTop + ext.above + ext.below + paraGap;
      need(cost);
      y -= padTop + ext.above;
      line.bandPt = { above: ext.above + padTop, below: ext.below + (blockEnd ? 0 : paraGap) };
      cur.push({ line, yPt: y });
      if (line.style.startsWith("heading ")) {
        const parts = line.style.split(" ");
        const hId = parts[1]!;
        const hLevel = Number(parts[2]) || 1;
        const title = line.segments.map((s) => (s.kind === "text" ? s.text : "")).join("");
        curHeadings.push({ id: hId, title, level: hLevel, yPt: y });
      } else if (line.style.startsWith("toc-entry ")) {
        const parts = line.style.split(" ");
        const hId = parts[1]!;
        const indent = Number(parts[3]) || 0;
        const leftX = curMarginLeftPt + indent;
        const rightX = curWidthPt - curMarginRightPt;
        curTocLinks.push({
          rectPt: [leftX, y - 2, rightX, y + 12],
          headingId: hId,
        });
      }

      collectUriLinks(line, y);
      y -= ext.below + paraGap;
    }
  }
  if (cur.length) {
    flushFootnotesToCur();
    pages.push(pageOf(cur));
  }
  if (pages.length === 0) pages.push(pageOf([]));

  // Cross-reference TOC entries with resolved heading page numbers
  const headingPageMap = new Map<string, number>();
  pages.forEach((page, idx) => {
    const pNum = page.pageNumber ?? (idx + 1);
    for (const h of page.headings ?? []) {
      if (!headingPageMap.has(h.id)) {
        headingPageMap.set(h.id, pNum);
      }
    }
  });

  for (const page of pages) {
    for (const row of page.lines) {
      if (row.line.style.startsWith("toc-entry ")) {
        const parts = row.line.style.split(" ");
        const hId = parts[1]!;
        const targetPage = headingPageMap.get(hId) ?? 1;
        row.line.style = `${row.line.style} ${targetPage}`;
      }
    }
  }

  if (hf) {
    const totalPages = pages.length;
    const docTitle = (doc.metadata?.title as string) ?? "";
    const docDate = (doc.metadata?.date as string) ?? (doc.createdAt ? doc.createdAt.slice(0, 10) : "");

    pages.forEach((page, idx) => {
      const pageNum = page.pageNumber ?? (idx + 1);
      const isFirst = pageNum === 1;
      const isEven = pageNum % 2 === 0;
      const headerY = page.heightPt - headerDistPt;
      const footerY = footerDistPt;

      const hZone: HeaderFooterZone | undefined = (isFirst && hf.firstPageDifferent)
        ? hf.firstPageHeader
        : (isEven && hf.oddEvenDifferent ? (hf.evenPageHeader ?? hf.header) : hf.header);
      const fZone: HeaderFooterZone | undefined = (isFirst && hf.firstPageDifferent)
        ? hf.firstPageFooter
        : (isEven && hf.oddEvenDifferent ? (hf.evenPageFooter ?? hf.footer) : hf.footer);

      const vars = {
        pageNumber: pageNum,
        totalPages,
        documentTitle: docTitle,
        date: docDate,
      };

      const addZoneLines = (zone: HeaderFooterZone | undefined, yPt: number, kind: "header" | "footer") => {
        if (!zone) return;
        const addSide = (nodes: InlineNode[] | undefined, align: "left" | "center" | "right") => {
          if (!nodes || !nodes.length) return;
          const resolved = resolveDynamicVariables(nodes, vars);
          const segs = inlineToSegments(resolved as never, 9);
          if (segs.length) {
            page.lines.push({
              line: {
                segments: segs,
                yPt,
                sizePt: 9,
                align,
                style: `running-${kind} ${kind}-${align}`,
              },
              yPt,
            });
          }
        };
        addSide(zone.left, "left");
        addSide(zone.center, "center");
        addSide(zone.right, "right");
      };

      addZoneLines(hZone, headerY, "header");
      addZoneLines(fZone, footerY, "footer");
    });
  }

  return pages;
}

const HEADING_SPACE_PT = 8;

/** Code font (Liberation Mono, embedded like every document font). */
function monoFace(bold: boolean): PdfFace {
  return pdfDocFaceForMarks(bold, false, "mono") ?? "Fa";
}

/** Greedy word wrap of segments into lines no wider than maxW (pt). */
function wrapSegments(segs: Segment[], maxW: number): Segment[][] {
  const out: Segment[][] = [];
  let cur: Segment[] = [];
  let curW = 0;
  const push = (seg: Segment, w: number): void => {
    if (curW + w > maxW && cur.length) {
      out.push(cur);
      cur = [];
      curW = 0;
      if (seg.kind === "text" && !seg.text.trim()) return; // no leading space on a new line
    }
    cur.push(seg);
    curW += w;
  };
  for (const s of segs) {
    if (s.kind === "text") {
      for (const part of s.text.split(/(\s+)/)) if (part) push({ ...s, text: part }, segmentWidthPt(part, s.sizePt, s.face));
    } else if (s.kind === "math") push(s, s.math.widthPt + MATH_PAD_X * 2);
    else if (cur.length) {
      // hard break
      out.push(cur);
      cur = [];
      curW = 0;
    }
  }
  if (cur.length) out.push(cur);
  return out.map(mergeRuns);
}

/** Joins neighbouring text segments that look the same (fewer PDF text runs). */
function mergeRuns(line: Segment[]): Segment[] {
  const out: Segment[] = [];
  for (const seg of line) {
    const prev = out[out.length - 1];
    if (
      prev && prev.kind === "text" && seg.kind === "text"
      && prev.sizePt === seg.sizePt && prev.face === seg.face && prev.color === seg.color && prev.background === seg.background
      && prev.underline === seg.underline && prev.strike === seg.strike && prev.linkHref === seg.linkHref && prev.risePt === seg.risePt
    ) out[out.length - 1] = { ...prev, text: prev.text + seg.text };
    else out.push(seg);
  }
  return out;
}
