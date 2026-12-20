import { latexToOmml, OMML_NS } from "./omml.js";
import { XmlWriter } from "../xml/writer.js";
import type { PortableDocument, TableNode } from "../../core/model/types.js";
import { buildGrid } from "../../core/model/table-grid.js";
import { umToEmu } from "../layout/units.js";
import { isAllowedUri } from "../rich-style.js";
import { writeCallout, writeCodeBlock, writeList, type DocxContext } from "./rich-blocks.js";
import {
  buildHeaderFooterParts,
  umToTwips,
  writeFootnoteRef,
  writeSectPr,
  writeToc,
  type FootnoteState,
  type HeaderFooterPart,
} from "./layout-parts.js";
import {
  basePageGeometry,
  footnoteMarks,
  headingBookmark,
  sectionGeometry,
  tocEntries,
  type PageGeometry,
} from "../layout/document-outline.js";
import { headingPageNumbers } from "../pdf/layout-pages.js";
import type { SectionSettings } from "../../core/model/types.js";

/** Everything the body writer tracks besides the XML itself. */
export interface DocxState extends DocxContext {
  footnotes: FootnoteState;
  headerFooter: { parts: HeaderFooterPart[]; evenAndOdd: boolean; titlePage: boolean };
  /** Geometry of the section being written (changes at each section break). */
  geometry: PageGeometry;
  /** Heading id → page number, from the PDF pagination (only when there is a TOC). */
  headingPages: Map<string, number> | null;
  /** Bookmark ids are numeric and unique per document. */
  bookmarkSeq: number;
}

export interface DocxBody {
  xml: string;
  /** Relationships and parts the body refers to (links, list instances, headers, footnotes…). */
  ctx: DocxState;
}

/** word/document.xml, plus what the other parts need to match it. */
export function buildDocumentParts(doc: PortableDocument): DocxBody {
  const geometry = basePageGeometry(doc);
  const ctx: DocxState = {
    links: new Map(),
    lists: [],
    writeBlock: (w, b) => writeBlock(w, b, doc, ctx),
    writeInline: (w, i) => writeInline(w, i, doc, ctx),
    footnotes: { ids: new Map(), marks: footnoteMarks(doc) },
    headerFooter: buildHeaderFooterParts(doc, geometry),
    geometry,
    headingPages: doc.root.children.some((b) => b.type === "table-of-contents") ? headingPageNumbers(doc) : null,
    bookmarkSeq: 0,
  };
  return { xml: renderDocument(doc, ctx), ctx };
}

export function buildDocument(doc: PortableDocument): string {
  return buildDocumentParts(doc).xml;
}

function contentTwips(g: PageGeometry): number {
  return umToTwips(g.widthUm - g.marginUm.left - g.marginUm.right);
}

function sectPr(w: XmlWriter, doc: PortableDocument, ctx: DocxState): void {
  const hf = doc.page.headerFooter;
  writeSectPr(w, ctx.geometry, ctx.headerFooter, hf?.headerDistanceUm, hf?.footerDistanceUm);
}

function renderDocument(doc: PortableDocument, ctx: DocxState): string {
    const w = new XmlWriter().declaration();
    w.open("w:document", {
      "xmlns:w": "http://schemas.openxmlformats.org/wordprocessingml/2006/main",
      "xmlns:r": "http://schemas.openxmlformats.org/officeDocument/2006/relationships",
      "xmlns:wp": "http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing",
      "xmlns:a": "http://schemas.openxmlformats.org/drawingml/2006/main",
      "xmlns:pic": "http://schemas.openxmlformats.org/drawingml/2006/picture",
      "xmlns:m": OMML_NS,
    });
    w.open("w:body");
    for (const block of doc.root.children) writeBlock(w, block as unknown as Record<string, unknown>, doc, ctx);
    // The last section's properties close the body.
    sectPr(w, doc, ctx);
    w.close().close();
    return w.toString();
  }

function writeBlock(w: XmlWriter, block: Record<string, unknown>, doc: PortableDocument, ctx: DocxState): void {
    switch (block.type as string) {
      case "paragraph": {
        w.open("w:p");
        writeParagraphProps(w, block);
        for (const inl of (block.children as Array<Record<string, unknown>>) ?? []) writeInline(w, inl, doc, ctx);
        // ensure at least one run if empty
        if (!block.children || (block.children as unknown[]).length === 0) {
          w.open("w:r").open("w:t").text("").close().close();
        }
        w.close();
        break;
      }
      case "heading": {
        const level = (block.level as number) ?? 1;
        // Every heading is a bookmark target (TOC links, cross references).
        const bm = String(ctx.bookmarkSeq++);
        w.open("w:p");
        w.open("w:pPr").open("w:pStyle", { "w:val": `Heading${Math.min(Math.max(level, 1), 6)}` }).close().close();
        w.selfClose("w:bookmarkStart", { "w:id": bm, "w:name": headingBookmark(block.id as string) });
        for (const inl of (block.children as Array<Record<string, unknown>>) ?? []) writeInline(w, inl, doc, ctx);
        w.selfClose("w:bookmarkEnd", { "w:id": bm });
        w.close();
        break;
      }
      case "quote": {
        w.open("w:p");
        w.open("w:pPr").open("w:pStyle", { "w:val": "Quote" }).close().close();
        for (const inl of (block.children as Array<Record<string, unknown>>) ?? []) writeInline(w, inl, doc, ctx);
        w.close();
        break;
      }
      case "list":
        writeList(w, ctx, block);
        break;
      case "code-block":
        writeCodeBlock(w, block);
        break;
      case "section-break": {
        // Word closes a section with the sectPr of the paragraph that ends it.
        w.open("w:p").open("w:pPr");
        sectPr(w, doc, ctx);
        w.close().close();
        ctx.geometry = sectionGeometry(doc, block.settings as SectionSettings | undefined);
        break;
      }
      case "table-of-contents":
        writeToc(w, tocEntries(doc, Number(block.maxDepth ?? 3)), ctx.headingPages ?? new Map(), block, contentTwips(ctx.geometry));
        break;
      case "callout":
        writeCallout(w, ctx, block);
        break;
      case "table": {
        w.open("w:tbl");
        w.open("w:tblPr").selfClose("w:tblW", { "w:w": "0", "w:type": "auto" }).close();
        // grid
        w.open("w:tblGrid");
        for (const _col of (block.columns as unknown[]) ?? []) w.selfClose("w:gridCol", { "w:w": "3000" });
        w.close();
        const tgrid = buildGrid(block as unknown as TableNode);
        ((block.rows as Array<Record<string, unknown>>) ?? []).forEach((_row, ri) => {
          w.open("w:tr");
          const slots = tgrid[ri] ?? [];
          for (let c = 0; c < slots.length;) {
            const slot = slots[c];
            const cell = slot?.cell as unknown as Record<string, unknown> | undefined;
            const colSpan = Math.max(1, (cell?.colSpan as number) || 1);
            // Slot covered by a cell that started in an earlier row: Word wants an
            // explicit continuation cell (`w:vMerge` without a value).
            const continued = !!slot && slot.originRow < ri;
            w.open("w:tc");
            w.open("w:tcPr");
            if (colSpan > 1) w.selfClose("w:gridSpan", { "w:val": String(colSpan) });
            if (continued) w.selfClose("w:vMerge");
            else if (cell && (cell.rowSpan as number) > 1) w.selfClose("w:vMerge", { "w:val": "restart" });
            const va = (cell?.style as { vAlign?: string } | undefined)?.vAlign;
            w.selfClose("w:vAlign", { "w:val": va === "top" ? "top" : va === "bottom" ? "bottom" : "center" });
            w.close();
            if (!continued) for (const b of (cell?.blocks as Array<Record<string, unknown>>) ?? []) writeBlock(w, b, doc, ctx);
            // ensure cell has at least one paragraph
            if (continued || !cell?.blocks || (cell.blocks as unknown[]).length === 0) w.open("w:p").close();
            w.close();
            c += slot ? colSpan : 1;
          }
          w.close();
        });
        w.close();
        break;
      }
      case "columns": {
        w.open("w:tbl");
        w.open("w:tblPr").selfClose("w:tblW", { "w:w": "0", "w:type": "auto" }).close();
        w.open("w:tblGrid");
        for (const _col of (block.columns as unknown[]) ?? []) w.selfClose("w:gridCol", { "w:w": "4500" });
        w.close();
        w.open("w:tr");
        for (const col of (block.columns as Array<Record<string, unknown>>) ?? []) {
          w.open("w:tc");
          const cva = (col.vAlign as string | undefined);
          w.open("w:tcPr");
          w.selfClose("w:vAlign", { "w:val": cva === "bottom" ? "bottom" : cva === "middle" ? "center" : "top" });
          w.close();
          for (const b of (col.blocks as Array<Record<string, unknown>>) ?? []) writeBlock(w, b, doc, ctx);
          if (!col.blocks || (col.blocks as unknown[]).length === 0) w.open("w:p").close();
          w.close();
        }
        w.close();
        w.close();
        break;
      }
      case "image": {
        const asset = doc.assets[block.assetId as string];
        if (!asset) {
          w.open("w:p").open("w:r").open("w:t").text(`[missing image ${block.assetId as string}]`).close().close().close();
          break;
        }
        w.open("w:p");
        writeParagraphProps(w, block);
        w.open("w:r").open("w:drawing");
        const widthEmu = umToEmu((block.widthUm as number) ?? 150000);
        const heightEmu = umToEmu((block.heightUm as number) ?? 90000);
        w.open("wp:inline", { distT: "0", distB: "0", distL: "0", distR: "0" });
        w.selfClose("wp:extent", { cx: String(widthEmu), cy: String(heightEmu) });
        w.selfClose("wp:docPr", { id: "1", name: block.id as string, descr: asset.alt ?? "" });
        w.open("a:graphic").open("a:graphicData", { uri: "http://schemas.openxmlformats.org/drawingml/2006/picture" });
        w.open("pic:pic");
        w.open("pic:nvPicPr").selfClose("pic:cNvPr", { id: "0", name: asset.alt ?? "" }).selfClose("pic:cNvPicPr").close();
        w.open("pic:blipFill").selfClose("a:blip", { "r:embed": `rId_${block.assetId as string}` }).open("a:stretch").selfClose("a:fillRect").close().close();
        w.open("pic:spPr").selfClose("a:xfrm").open("a:prstGeom", { prst: "rect" }).selfClose("a:avLst").close().close();
        // close pic:pic, a:graphicData, a:graphic, wp:inline, w:drawing, w:r, w:p  = 7 closes
        w.close().close().close().close().close().close().close();
        break;
      }
      case "page-break": {
        w.open("w:p").open("w:r").selfClose("w:br", { "w:type": "page" }).close().close();
        break;
      }
      case "horizontal-rule": {
        w.open("w:p").open("w:pPr").open("w:pBdr").open("w:bottom", { "w:val": "single", "w:sz": "6", "w:space": "1", "w:color": "999999" }).close().close().close();
        w.open("w:r").open("w:t").text("").close().close().close();
        break;
      }
      case "equation-block": {
        // Native Word equation (OMML); invalid LaTeX falls back to italic source text.
        const latex = (block as unknown as { latex: string }).latex;
        const omml = latexToOmml(latex, true);
        w.open("w:p");
        w.open("w:pPr").selfClose("w:jc", { "w:val": "center" }).close();
        if (omml) {
          w.raw(omml).close();
          break;
        }
        w.open("w:r");
        w.open("w:rPr").selfClose("w:i").close();
        w.open("w:t", { "xml:space": "preserve" }).text(`$${(block as unknown as { latex: string }).latex}$`).close().close().close();
        break;
      }
      default:
        w.open("w:p").open("w:r").open("w:t").text(`[${block.type as string}]`).close().close().close();
    }
  }

function writeParagraphProps(w: XmlWriter, block: Record<string, unknown>): void {
    const align = block.align as string | undefined;
    if (align) {
      w.open("w:pPr");
      const map: Record<string, string> = { left: "left", center: "center", right: "right", justify: "both" };
      w.selfClose("w:jc", { "w:val": map[align] ?? align });
      w.close();
    }
  }

function writeInline(w: XmlWriter, inl: Record<string, unknown>, doc: PortableDocument, ctx: DocxState): void {
    if (inl.type === "text") {
      w.open("w:r");
      const marks = inl.marks as Record<string, unknown> | undefined;
      if (marks && Object.keys(marks).length) {
        // CT_RPr element order matters to Word: rStyle, rFonts, b, i, strike, color, sz, highlight, u.
        w.open("w:rPr");
        if (marks.link) w.selfClose("w:rStyle", { "w:val": "Hyperlink" });
        else if (marks.code) w.selfClose("w:rStyle", { "w:val": "Code" });
        if (marks.bold) w.selfClose("w:b");
        if (marks.italic) w.selfClose("w:i");
        if (marks.strike) w.selfClose("w:strike");
        if (marks.color) w.selfClose("w:color", { "w:val": String(marks.color).replace("#", "").slice(0, 6) });
        const pt = marks.fontSizePt;
        if (typeof pt === "number" && pt > 0 && pt <= 400) {
          const half = String(Math.round(pt * 2));
          w.selfClose("w:sz", { "w:val": half }).selfClose("w:szCs", { "w:val": half });
        }
        if (marks.underline) w.selfClose("w:u", { "w:val": "single" });
        w.close();
      }
      w.open("w:t", { "xml:space": "preserve" }).text(inl.text as string).close().close();
    } else if (inl.type === "variable") {
      w.open("w:r").open("w:t", { "xml:space": "preserve" }).text(inl.source as string).close().close();
    } else if (inl.type === "link") {
      const href = inl.href as string | undefined;
      const children = (inl.children as Array<Record<string, unknown>>) ?? [];
      if (!isAllowedUri(href)) {
        // Unsafe or missing target: keep the text, drop the link.
        for (const c of children) writeInline(w, c, doc, ctx);
        return;
      }
      const rId = `rIdLink${ctx.links.size + 1}`;
      ctx.links.set(rId, href!.trim());
      w.open("w:hyperlink", { "r:id": rId, "w:history": "1" });
      for (const c of children) writeInline(w, { ...c, marks: { ...(c.marks as object | undefined), link: true } }, doc, ctx);
      w.close();
    } else if (inl.type === "footnote-ref") {
      writeFootnoteRef(w, ctx.footnotes, inl.footnoteId as string);
    } else if (inl.type === "hard-break") {
      w.open("w:r").selfClose("w:br").close();
    } else if (inl.type === "inline-image") {
      w.open("w:r").open("w:t").text(`[image ${inl.assetId as string}]`).close().close();
    } else if (inl.type === "equation") {
      const omml = latexToOmml((inl as unknown as { latex: string }).latex, false);
      if (omml) {
        w.raw(omml);
        return;
      }
      w.open("w:r");
      w.open("w:rPr").selfClose("w:i").close();
      w.open("w:t", { "xml:space": "preserve" }).text(`$${(inl as unknown as { latex: string }).latex}$`).close().close();
    }
  }
