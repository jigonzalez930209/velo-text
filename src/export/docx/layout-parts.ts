/**
 * DOCX page structure: section properties (size, margins, orientation,
 * numbering restarts), header/footer parts with live PAGE/NUMPAGES fields,
 * footnotes.xml and the table of contents field.
 */
import type { HeaderFooterZone, PortableDocument } from "../../core/model/types.js";
import { XmlWriter } from "../xml/writer.js";
import {
  documentInfo,
  headerFooterSet,
  headingBookmark,
  zonePieces,
  type DocumentInfo,
  type HeaderFooterKind,
  type PageGeometry,
  type TocEntry,
} from "../layout/document-outline.js";

type Node = Record<string, unknown>;

const W_NS = "http://schemas.openxmlformats.org/wordprocessingml/2006/main";
const R_NS = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";

export function umToTwips(um: number): number {
  return Math.round((um / 25400) * 1440);
}

// ---------------------------------------------------------------- headers / footers

export interface HeaderFooterPart {
  rId: string;
  /** Path inside word/. */
  target: string;
  kind: "header" | "footer";
  type: HeaderFooterKind;
  xml: string;
}

/** One part per header/footer kind the document uses, written for the first section's width. */
export function buildHeaderFooterParts(doc: PortableDocument, geometry: PageGeometry): { parts: HeaderFooterPart[]; evenAndOdd: boolean; titlePage: boolean } {
  const set = headerFooterSet(doc.page.headerFooter);
  if (!set) return { parts: [], evenAndOdd: false, titlePage: false };
  const info = documentInfo(doc);
  const contentTwips = umToTwips(geometry.widthUm - geometry.marginUm.left - geometry.marginUm.right);
  const parts: HeaderFooterPart[] = [];
  for (const kind of ["header", "footer"] as const) {
    let n = 0;
    for (const type of ["default", "first", "even"] as const) {
      const zone = set[kind][type];
      if (!zone) continue;
      n++;
      const name = `${kind}${n}.xml`;
      parts.push({ rId: `rId${kind === "header" ? "Hdr" : "Ftr"}${n}`, target: name, kind, type, xml: zoneXml(kind, zone, info, contentTwips) });
    }
  }
  return { parts, evenAndOdd: set.evenAndOdd, titlePage: set.titlePage };
}

/** Left / centre / right on one line, with a centre and a right tab stop. */
function zoneXml(kind: "header" | "footer", zone: HeaderFooterZone, info: DocumentInfo, contentTwips: number): string {
  const w = new XmlWriter().declaration();
  w.open(kind === "header" ? "w:hdr" : "w:ftr", { "xmlns:w": W_NS, "xmlns:r": R_NS });
  w.open("w:p");
  w.open("w:pPr");
  w.selfClose("w:pStyle", { "w:val": kind === "header" ? "Header" : "Footer" });
  w.open("w:tabs");
  w.selfClose("w:tab", { "w:val": "center", "w:pos": String(Math.round(contentTwips / 2)) });
  w.selfClose("w:tab", { "w:val": "right", "w:pos": String(contentTwips) });
  w.close();
  w.close();
  const sides = [zone.left, zone.center, zone.right];
  sides.forEach((nodes, i) => {
    if (i > 0) w.open("w:r").selfClose("w:tab").close();
    for (const piece of zonePieces(nodes, info)) {
      if ("field" in piece) {
        const instr = piece.field === "pageNumber" ? " PAGE " : " NUMPAGES ";
        w.open("w:fldSimple", { "w:instr": instr }).open("w:r").open("w:t").text("1").close().close().close();
      } else if (piece.text) {
        w.open("w:r");
        runProps(w, piece.marks);
        w.open("w:t", { "xml:space": "preserve" }).text(piece.text).close();
        w.close();
      }
    }
  });
  w.close().close();
  return w.toString();
}

function runProps(w: XmlWriter, marks: Record<string, unknown> | undefined): void {
  if (!marks || !(marks.bold || marks.italic || marks.color)) return;
  w.open("w:rPr");
  if (marks.bold) w.selfClose("w:b");
  if (marks.italic) w.selfClose("w:i");
  if (typeof marks.color === "string" && /^#?[0-9a-f]{6}$/i.test(marks.color)) w.selfClose("w:color", { "w:val": marks.color.replace("#", "").toUpperCase() });
  w.close();
}

// ---------------------------------------------------------------- sections

/** <w:sectPr> for one section (schema order: references, footnotePr, type, pgSz, pgMar, pgNumType, titlePg). */
export function writeSectPr(w: XmlWriter, g: PageGeometry, hf: { parts: HeaderFooterPart[]; titlePage: boolean }, headerDistanceUm?: number, footerDistanceUm?: number): void {
  w.open("w:sectPr");
  for (const kind of ["header", "footer"] as const) {
    for (const p of hf.parts.filter((x) => x.kind === kind)) {
      w.selfClose(kind === "header" ? "w:headerReference" : "w:footerReference", { "w:type": p.type, "r:id": p.rId });
    }
  }
  const pgSz: Record<string, string> = { "w:w": String(umToTwips(g.widthUm)), "w:h": String(umToTwips(g.heightUm)) };
  if (g.landscape) pgSz["w:orient"] = "landscape";
  w.selfClose("w:pgSz", pgSz);
  w.selfClose("w:pgMar", {
    "w:top": String(umToTwips(g.marginUm.top)),
    "w:right": String(umToTwips(g.marginUm.right)),
    "w:bottom": String(umToTwips(g.marginUm.bottom)),
    "w:left": String(umToTwips(g.marginUm.left)),
    "w:header": String(umToTwips(headerDistanceUm ?? 12700)),
    "w:footer": String(umToTwips(footerDistanceUm ?? 12700)),
    "w:gutter": "0",
  });
  if (g.startPageNumber !== undefined) w.selfClose("w:pgNumType", { "w:start": String(g.startPageNumber) });
  if (hf.titlePage) w.selfClose("w:titlePg");
  w.close();
}

// ---------------------------------------------------------------- footnotes

export interface FootnoteState {
  /** footnoteId → numeric w:id (1, 2…), assigned at the first reference. */
  ids: Map<string, number>;
  marks: Map<string, string>;
}

/** The reference run: superscript mark, linked to the note the first time only. */
export function writeFootnoteRef(w: XmlWriter, state: FootnoteState, footnoteId: string): void {
  const mark = state.marks.get(footnoteId) ?? "?";
  const first = !state.ids.has(footnoteId);
  w.open("w:r");
  w.open("w:rPr").selfClose("w:rStyle", { "w:val": "FootnoteReference" }).close();
  if (first) {
    state.ids.set(footnoteId, state.ids.size + 1);
    // Our marks are explicit (1, 2… or custom), so Word shows them as written.
    w.selfClose("w:footnoteReference", { "w:customMarkFollows": "1", "w:id": String(state.ids.get(footnoteId)) });
  }
  w.open("w:t").text(mark).close();
  w.close();
}

/** word/footnotes.xml: the two separators, then every referenced note. */
export function buildFootnotes(doc: PortableDocument, state: FootnoteState, writeBlock: (w: XmlWriter, b: Node) => void): string {
  const w = new XmlWriter().declaration();
  w.open("w:footnotes", { "xmlns:w": W_NS, "xmlns:r": R_NS, "xmlns:m": "http://schemas.openxmlformats.org/officeDocument/2006/math" });
  w.open("w:footnote", { "w:type": "separator", "w:id": "-1" }).open("w:p").open("w:r").selfClose("w:separator").close().close().close();
  w.open("w:footnote", { "w:type": "continuationSeparator", "w:id": "0" }).open("w:p").open("w:r").selfClose("w:continuationSeparator").close().close().close();
  for (const [footnoteId, id] of state.ids) {
    const mark = state.marks.get(footnoteId) ?? "?";
    const blocks = (doc.footnotes?.[footnoteId]?.blocks ?? []) as unknown as Node[];
    w.open("w:footnote", { "w:id": String(id) });
    // The mark opens the first paragraph; other blocks follow as written.
    const [first, ...rest] = blocks;
    w.open("w:p");
    w.open("w:pPr").selfClose("w:pStyle", { "w:val": "FootnoteText" }).close();
    w.open("w:r").open("w:rPr").selfClose("w:rStyle", { "w:val": "FootnoteReference" }).close().open("w:t").text(mark).close().close();
    w.open("w:r").open("w:t", { "xml:space": "preserve" }).text(" ").close().close();
    if (first && first.type === "paragraph") {
      const inner = new XmlWriter();
      writeBlock(inner, first);
      // Keep the paragraph's runs, drop its own <w:p>/<w:pPr> wrapper.
      w.raw(inner.toString().replace(/^<w:p>(<w:pPr>.*?<\/w:pPr>)?/, "").replace(/<\/w:p>$/, ""));
      w.close();
    } else {
      w.close();
      if (first) writeBlock(w, first);
    }
    for (const b of rest) writeBlock(w, b);
    w.close();
  }
  w.close();
  return w.toString();
}

// ---------------------------------------------------------------- table of contents

const LEADER: Record<string, string> = { dots: "dot", line: "underscore", none: "none" };

/**
 * A TOC field whose cached result is already filled in (titles, links to the
 * heading bookmarks, page numbers from the PDF pagination), so it reads right
 * without a field update; Word refreshes it on demand.
 */
export function writeToc(w: XmlWriter, entries: TocEntry[], pages: Map<string, number>, block: Node, contentTwips: number): void {
  const depth = Number(block.maxDepth ?? 3);
  const leader = LEADER[String(block.leaderStyle ?? "dots")] ?? "dot";
  const begin = (): void => {
    w.open("w:r").selfClose("w:fldChar", { "w:fldCharType": "begin" }).close();
    w.open("w:r").open("w:instrText", { "xml:space": "preserve" }).text(` TOC \\o "1-${depth}" \\h \\z \\u `).close().close();
    w.open("w:r").selfClose("w:fldChar", { "w:fldCharType": "separate" }).close();
  };
  const end = (): void => {
    w.open("w:r").selfClose("w:fldChar", { "w:fldCharType": "end" }).close();
  };
  if (!entries.length) {
    w.open("w:p");
    begin();
    w.open("w:r").open("w:t").text("No table of contents entries found.").close().close();
    end();
    w.close();
    return;
  }
  entries.forEach((e, i) => {
    w.open("w:p");
    w.open("w:pPr");
    w.selfClose("w:pStyle", { "w:val": `TOC${e.level}` });
    w.open("w:tabs").selfClose("w:tab", { "w:val": "right", "w:leader": leader, "w:pos": String(contentTwips) }).close();
    w.close();
    if (i === 0) begin();
    w.open("w:hyperlink", { "w:anchor": headingBookmark(e.id), "w:history": "1" });
    w.open("w:r").open("w:t", { "xml:space": "preserve" }).text(e.title).close().close();
    w.open("w:r").selfClose("w:tab").close();
    w.open("w:r").open("w:t").text(String(pages.get(e.id) ?? 1)).close().close();
    w.close();
    if (i === entries.length - 1) end();
    w.close();
  });
}

/** Paragraph styles the page structure relies on (appended to styles.xml). */
export function layoutStylesXml(): string {
  const para = (id: string, name: string, pPr: string, rPr: string, extra = ""): string =>
    `<w:style w:type="paragraph" w:styleId="${id}"><w:name w:val="${name}"/>${extra}<w:pPr>${pPr}</w:pPr><w:rPr>${rPr}</w:rPr></w:style>`;
  let xml = para("Header", "header", '<w:spacing w:after="0"/>', '<w:sz w:val="18"/><w:szCs w:val="18"/>', '<w:basedOn w:val="Normal"/>');
  xml += para("Footer", "footer", '<w:spacing w:after="0"/>', '<w:sz w:val="18"/><w:szCs w:val="18"/>', '<w:basedOn w:val="Normal"/>');
  xml += para("FootnoteText", "footnote text", '<w:spacing w:after="0"/>', '<w:sz w:val="18"/><w:szCs w:val="18"/>', '<w:basedOn w:val="Normal"/>');
  xml += '<w:style w:type="character" w:styleId="FootnoteReference"><w:name w:val="footnote reference"/><w:rPr><w:vertAlign w:val="superscript"/></w:rPr></w:style>';
  for (let l = 1; l <= 6; l++) {
    xml += para(`TOC${l}`, `toc ${l}`, `<w:spacing w:after="60"/><w:ind w:left="${(l - 1) * 240}"/>`, l === 1 ? "<w:b/>" : "", '<w:basedOn w:val="Normal"/><w:next w:val="Normal"/>');
  }
  return xml;
}
