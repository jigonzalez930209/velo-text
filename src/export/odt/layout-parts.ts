/**
 * ODT page structure: page layouts and master pages (one per section),
 * headers/footers with page-number/page-count fields, footnotes and the
 * table of contents.
 */
import type { HeaderFooterZone, PortableDocument } from "../../core/model/types.js";
import type { XmlWriter } from "../xml/writer.js";
import {
  documentInfo,
  headerFooterSet,
  headingBookmark,
  zonePieces,
  type DocumentInfo,
  type HeaderFooterSet,
  type PageGeometry,
  type TocEntry,
} from "../layout/document-outline.js";

type Node = Record<string, unknown>;

const cm = (um: number): string => `${(um / 10_000).toFixed(3)}cm`;

export function contentWidthUm(g: PageGeometry): number {
  return g.widthUm - g.marginUm.left - g.marginUm.right;
}

/** Master page of a section: the base one is "Standard" (what LibreOffice applies by default). */
export interface OdtSection {
  master: string;
  layout: string;
  geometry: PageGeometry;
}

/**
 * Page layouts (office:automatic-styles of styles.xml). The header/footer
 * distances become the space between the zone and the body.
 */
export function writePageLayouts(w: XmlWriter, sections: OdtSection[], doc: PortableDocument): void {
  const hf = doc.page.headerFooter;
  const set = headerFooterSet(hf);
  for (const s of sections) {
    const g = s.geometry;
    w.open("style:page-layout", { "style:name": s.layout });
    const props: Record<string, string> = {
      "fo:page-width": cm(g.widthUm),
      "fo:page-height": cm(g.heightUm),
      "style:print-orientation": g.landscape ? "landscape" : "portrait",
      "fo:margin-left": cm(g.marginUm.left),
      "fo:margin-right": cm(g.marginUm.right),
      // With a header/footer the page margin is where the zone starts (its distance from the edge).
      "fo:margin-top": cm(set && Object.keys(set.header).length ? (hf?.headerDistanceUm ?? 12700) : g.marginUm.top),
      "fo:margin-bottom": cm(set && Object.keys(set.footer).length ? (hf?.footerDistanceUm ?? 12700) : g.marginUm.bottom),
    };
    w.selfClose("style:page-layout-properties", props);
    if (set && Object.keys(set.header).length) {
      const gap = Math.max(1000, g.marginUm.top - (hf?.headerDistanceUm ?? 12700) - 5000);
      w.open("style:header-style").selfClose("style:header-footer-properties", { "fo:min-height": "0.5cm", "fo:margin-bottom": cm(gap) }).close();
    }
    if (set && Object.keys(set.footer).length) {
      const gap = Math.max(1000, g.marginUm.bottom - (hf?.footerDistanceUm ?? 12700) - 5000);
      w.open("style:footer-style").selfClose("style:header-footer-properties", { "fo:min-height": "0.5cm", "fo:margin-top": cm(gap) }).close();
    }
    w.close();
  }
}

/** office:master-styles: every section's master page with its headers and footers. */
export function writeMasterPages(w: XmlWriter, sections: OdtSection[], doc: PortableDocument): void {
  const set = headerFooterSet(doc.page.headerFooter);
  const info = documentInfo(doc);
  w.open("office:master-styles");
  for (const s of sections) {
    w.open("style:master-page", { "style:name": s.master, "style:page-layout-name": s.layout });
    if (set) writeZones(w, set, info);
    w.close();
  }
  w.close();
}

function writeZones(w: XmlWriter, set: HeaderFooterSet, info: DocumentInfo): void {
  for (const kind of ["header", "footer"] as const) {
    const zones = set[kind];
    if (!Object.keys(zones).length) continue;
    const base = zones.default ?? {};
    const style = kind === "header" ? "Header" : "Footer";
    // Element order: header, header-left, header-first, footer, footer-left, footer-first.
    w.open(`style:${kind}`);
    zoneParagraph(w, base, info, style);
    w.close();
    if (zones.even) {
      w.open(`style:${kind}-left`);
      zoneParagraph(w, zones.even, info, style);
      w.close();
    }
    if (zones.first) {
      w.open(`style:${kind}-first`);
      zoneParagraph(w, zones.first, info, style);
      w.close();
    }
  }
}

/** Left / centre / right on one line: the Header/Footer styles carry the tab stops. */
function zoneParagraph(w: XmlWriter, zone: HeaderFooterZone, info: DocumentInfo, style: string): void {
  w.open("text:p", { "text:style-name": style });
  [zone.left, zone.center, zone.right].forEach((nodes, i) => {
    if (i > 0) w.selfClose("text:tab");
    for (const piece of zonePieces(nodes, info)) {
      if ("field" in piece) {
        if (piece.field === "pageNumber") w.open("text:page-number", { "text:select-page": "current" }).text("1").close();
        else w.open("text:page-count").text("1").close();
      } else if (piece.text) w.text(piece.text);
    }
  });
  w.close();
}

/** Header/Footer paragraph styles: centre and right tab stops for the base page width. */
export function writeZoneStyles(w: XmlWriter, base: PageGeometry): void {
  const width = contentWidthUm(base);
  for (const name of ["Header", "Footer"]) {
    w.open("style:style", { "style:name": name, "style:family": "paragraph", "style:parent-style-name": "Standard", "style:class": "extra" });
    w.open("style:paragraph-properties", { "fo:margin-bottom": "0cm" });
    w.open("style:tab-stops");
    w.selfClose("style:tab-stop", { "style:position": cm(width / 2), "style:type": "center" });
    w.selfClose("style:tab-stop", { "style:position": cm(width), "style:type": "right" });
    w.close().close();
    w.selfClose("style:text-properties", { "fo:font-size": "9pt" });
    w.close();
  }
}

// ---------------------------------------------------------------- footnotes

export interface OdtFootnotes {
  marks: Map<string, string>;
  /** Footnotes already written (a second reference only repeats the mark). */
  written: Set<string>;
}

export function writeFootnoteRef(w: XmlWriter, notes: OdtFootnotes, footnoteId: string, doc: PortableDocument, writeBlock: (w: XmlWriter, b: Node) => void): void {
  const mark = notes.marks.get(footnoteId) ?? "?";
  if (notes.written.has(footnoteId)) {
    w.open("text:span", { "text:style-name": "Footnote_20_anchor" }).text(mark).close();
    return;
  }
  notes.written.add(footnoteId);
  w.open("text:note", { "text:id": `ftn_${footnoteId.replace(/[^A-Za-z0-9_]/g, "_")}`, "text:note-class": "footnote" });
  // An explicit label shows our mark as is (1, 2… or the custom one).
  w.open("text:note-citation", { "text:label": mark }).text(mark).close();
  w.open("text:note-body");
  const blocks = (doc.footnotes?.[footnoteId]?.blocks ?? []) as unknown as Node[];
  if (!blocks.length) w.selfClose("text:p", { "text:style-name": "Footnote" });
  for (const b of blocks) writeBlock(w, b);
  w.close().close();
}

// ---------------------------------------------------------------- table of contents

const LEADER: Record<string, string> = { dots: ".", line: "_", none: " " };

/**
 * A table of contents with its body already filled in (titles linked to the
 * heading bookmarks, page numbers from the PDF pagination). LibreOffice shows
 * it as written and can rebuild it from the source definition.
 */
export function writeToc(w: XmlWriter, entries: TocEntry[], pages: Map<string, number>, block: Node, name: string): void {
  const depth = Math.min(Math.max(Number(block.maxDepth ?? 3), 1), 6);
  const leader = LEADER[String(block.leaderStyle ?? "dots")] ?? ".";
  w.open("text:table-of-content", { "text:style-name": "Sect_TOC", "text:protected": "true", "text:name": name });
  w.open("text:table-of-content-source", { "text:outline-level": String(depth) });
  w.selfClose("text:index-title-template");
  for (let l = 1; l <= depth; l++) {
    w.open("text:table-of-content-entry-template", { "text:outline-level": String(l), "text:style-name": `Contents_20_${l}` });
    w.selfClose("text:index-entry-link-start", { "text:style-name": "Index_20_Link" });
    w.selfClose("text:index-entry-text");
    w.selfClose("text:index-entry-tab-stop", { "style:type": "right", "style:leader-char": leader });
    w.selfClose("text:index-entry-page-number");
    w.selfClose("text:index-entry-link-end");
    w.close();
  }
  w.close();
  w.open("text:index-body");
  for (const e of entries) {
    w.open("text:p", { "text:style-name": `Contents_20_${Math.min(e.level, 6)}` });
    w.open("text:a", { "xlink:type": "simple", "xlink:href": `#${headingBookmark(e.id)}`, "text:style-name": "Index_20_Link", "text:visited-style-name": "Index_20_Link" });
    w.text(e.title);
    w.selfClose("text:tab");
    w.text(String(pages.get(e.id) ?? 1));
    w.close().close();
  }
  if (!entries.length) w.open("text:p", { "text:style-name": "Contents_20_1" }).text("No table of contents entries found.").close();
  w.close().close();
}

/** Named styles for notes and the table of contents (styles.xml office:styles). */
export function writeLayoutNamedStyles(w: XmlWriter, base: PageGeometry, leaderStyle = "dots"): void {
  w.open("style:style", { "style:name": "Footnote", "style:family": "paragraph", "style:parent-style-name": "Standard", "style:class": "extra" });
  w.selfClose("style:paragraph-properties", { "fo:margin-left": "0.3cm", "fo:text-indent": "-0.3cm", "fo:margin-bottom": "0cm" });
  w.selfClose("style:text-properties", { "fo:font-size": "9pt" });
  w.close();
  w.open("style:style", { "style:name": "Footnote_20_anchor", "style:display-name": "Footnote anchor", "style:family": "text" });
  w.selfClose("style:text-properties", { "style:text-position": "super 58%" });
  w.close();
  w.open("style:style", { "style:name": "Footnote_20_Symbol", "style:display-name": "Footnote Symbol", "style:family": "text" });
  w.close();
  w.open("style:style", { "style:name": "Index_20_Link", "style:display-name": "Index Link", "style:family": "text" });
  w.close();
  const width = contentWidthUm(base);
  const leader = LEADER[leaderStyle] ?? ".";
  for (let l = 1; l <= 6; l++) {
    w.open("style:style", { "style:name": `Contents_20_${l}`, "style:display-name": `Contents ${l}`, "style:family": "paragraph", "style:parent-style-name": "Standard", "style:class": "index" });
    w.open("style:paragraph-properties", { "fo:margin-left": cm((l - 1) * 4230), "fo:margin-bottom": "0.1cm" });
    w.open("style:tab-stops");
    const tab: Record<string, string> = { "style:position": cm(width - (l - 1) * 4230), "style:type": "right" };
    if (leader.trim()) Object.assign(tab, { "style:leader-style": leader === "." ? "dotted" : "solid", "style:leader-text": leader });
    w.selfClose("style:tab-stop", tab);
    w.close().close();
    if (l === 1) w.selfClose("style:text-properties", { "fo:font-weight": "bold" });
    w.close();
  }
}

/** Notes configuration: numbering is ours (explicit labels), placed at the page bottom. */
export function writeNotesConfiguration(w: XmlWriter): void {
  w.selfClose("text:notes-configuration", {
    "text:note-class": "footnote",
    // LibreOffice applies citation-body-style-name to the mark in the text
    // (raised) and citation-style-name to the mark in the note.
    "text:citation-style-name": "Footnote_20_Symbol",
    "text:citation-body-style-name": "Footnote_20_anchor",
    "style:num-format": "1",
    "text:start-value": "0",
    "text:footnotes-position": "page",
    "text:start-numbering-at": "document",
  });
}

export { headingBookmark };
