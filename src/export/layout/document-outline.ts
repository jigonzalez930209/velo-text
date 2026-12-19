/**
 * Document structure every exporter needs the same way: footnote marks,
 * table-of-contents entries, page sections and header/footer variables.
 * Keeping it here is what makes PDF, DOCX and ODT number and paginate alike.
 */
import type {
  HeaderFooterConfig,
  HeaderFooterZone,
  HeadingNode,
  InlineNode,
  PortableDocument,
  SectionSettings,
} from "../../core/model/types.js";
import type { PageMarginsUm } from "../../core/model/primitives.js";

// ---------------------------------------------------------------- footnotes

/**
 * Mark of every referenced footnote: its customMark, or 1, 2, 3… in the order
 * the footnotes are first referenced (later references reuse the same mark).
 */
export function footnoteMarks(doc: PortableDocument): Map<string, string> {
  const marks = new Map<string, string>();
  let next = 1;
  walk(doc.root.children, (n) => {
    if (n.type !== "footnote-ref" || typeof n.footnoteId !== "string") return;
    if (marks.has(n.footnoteId)) return;
    const custom = typeof n.customMark === "string" && n.customMark ? n.customMark : undefined;
    marks.set(n.footnoteId, custom ?? String(next++));
  });
  return marks;
}

/** Copy of the document where every footnote-ref carries its resolved mark. */
export function withFootnoteMarks(doc: PortableDocument): PortableDocument {
  const marks = footnoteMarks(doc);
  if (!marks.size) return doc;
  const copy = structuredClone(doc);
  walk(copy.root.children, (n) => {
    if (n.type === "footnote-ref" && typeof n.footnoteId === "string" && !n.customMark) {
      n.customMark = marks.get(n.footnoteId) ?? "?";
    }
  });
  return copy;
}

/** Depth-first walk in document order over every object node. */
function walk(node: unknown, visit: (n: Record<string, unknown>) => void): void {
  if (Array.isArray(node)) {
    for (const c of node) walk(c, visit);
    return;
  }
  if (!node || typeof node !== "object") return;
  const o = node as Record<string, unknown>;
  visit(o);
  for (const v of Object.values(o)) if (v && typeof v === "object") walk(v, visit);
}

// ---------------------------------------------------------------- headings / TOC

export interface TocEntry {
  id: string;
  level: number;
  title: string;
}

/** Top-level headings up to maxDepth, as the PDF table of contents lists them. */
export function tocEntries(doc: PortableDocument, maxDepth = 3): TocEntry[] {
  return doc.root.children
    .filter((c): c is HeadingNode => c.type === "heading" && c.level <= maxDepth)
    .map((h) => ({ id: h.id, level: h.level, title: plainText(h.children ?? []) }));
}

export function plainText(nodes: InlineNode[]): string {
  return nodes
    .map((n) => {
      if (n.type === "text") return n.text;
      if (n.type === "variable") return n.fallback ?? n.source ?? "";
      if (n.type === "link") return plainText(n.children as InlineNode[]);
      return "";
    })
    .join("");
}

/** Bookmark name of a heading (DOCX/ODT TOC links). Letters, digits and _ only. */
export function headingBookmark(id: string): string {
  return `_Toc_${id.replace(/[^A-Za-z0-9_]/g, "_")}`.slice(0, 40);
}

// ---------------------------------------------------------------- sections

export interface PageGeometry {
  widthUm: number;
  heightUm: number;
  marginUm: PageMarginsUm;
  landscape: boolean;
  /** Page number this section starts at, when it restarts numbering. */
  startPageNumber?: number;
}

/** Page geometry of the document (first section). */
export function basePageGeometry(doc: PortableDocument): PageGeometry {
  const p = doc.page;
  const landscape = p.orientation === "landscape" || p.widthUm > p.heightUm;
  return { widthUm: p.widthUm, heightUm: p.heightUm, marginUm: { ...p.marginUm }, landscape };
}

/**
 * Geometry after a section break: explicit size, else the document's; the
 * orientation swaps width and height when they disagree (same rule as the PDF).
 */
export function sectionGeometry(doc: PortableDocument, s: SectionSettings = {}): PageGeometry {
  let widthUm = s.widthUm ?? doc.page.widthUm;
  let heightUm = s.heightUm ?? doc.page.heightUm;
  if ((s.orientation === "landscape" && widthUm < heightUm) || (s.orientation === "portrait" && widthUm > heightUm)) {
    [widthUm, heightUm] = [heightUm, widthUm];
  }
  const restart = s.restartPageNumbering === true || typeof s.startPageNumber === "number";
  return {
    widthUm,
    heightUm,
    marginUm: { ...(s.marginsUm ?? doc.page.marginUm) },
    landscape: widthUm > heightUm,
    startPageNumber: restart ? Math.max(1, Math.round(s.startPageNumber ?? 1)) : undefined,
  };
}

// ---------------------------------------------------------------- headers / footers

export type HeaderFooterKind = "default" | "first" | "even";

export interface HeaderFooterSet {
  header: Partial<Record<HeaderFooterKind, HeaderFooterZone>>;
  footer: Partial<Record<HeaderFooterKind, HeaderFooterZone>>;
  titlePage: boolean;
  evenAndOdd: boolean;
}

/** Which header/footer zones exist, by kind (Word and ODF both think this way). */
export function headerFooterSet(hf: HeaderFooterConfig | undefined): HeaderFooterSet | null {
  if (!hf) return null;
  const has = (z?: HeaderFooterZone): z is HeaderFooterZone => !!z && !!(z.left?.length || z.center?.length || z.right?.length);
  const set: HeaderFooterSet = { header: {}, footer: {}, titlePage: hf.firstPageDifferent === true, evenAndOdd: hf.oddEvenDifferent === true };
  if (has(hf.header)) set.header.default = hf.header;
  if (has(hf.footer)) set.footer.default = hf.footer;
  if (set.titlePage) {
    // An empty first-page zone is meaningful: a blank first header (title pages).
    set.header.first = hf.firstPageHeader ?? {};
    set.footer.first = hf.firstPageFooter ?? {};
  }
  if (set.evenAndOdd) {
    if (has(hf.evenPageHeader) || set.header.default) set.header.even = hf.evenPageHeader ?? set.header.default;
    if (has(hf.evenPageFooter) || set.footer.default) set.footer.even = hf.evenPageFooter ?? set.footer.default;
  }
  const any = Object.keys(set.header).length + Object.keys(set.footer).length;
  return any ? set : null;
}

/** Dynamic header/footer variable named by a text placeholder or a variable node. */
export type PageField = "pageNumber" | "totalPages" | "documentTitle" | "date";

export interface DocumentInfo {
  title: string;
  date: string;
}

/** Title and date as the PDF resolves them. */
export function documentInfo(doc: PortableDocument): DocumentInfo {
  return {
    title: (doc.metadata?.title as string) ?? "",
    date: (doc.metadata?.date as string) ?? (doc.createdAt ? doc.createdAt.slice(0, 10) : ""),
  };
}

export type ZonePiece = { text: string; marks?: Record<string, unknown> } | { field: "pageNumber" | "totalPages" };

/**
 * A zone's inline content as text pieces and live page fields: page numbers
 * become fields in DOCX/ODT, the title and date are plain text.
 */
export function zonePieces(nodes: InlineNode[] | undefined, info: DocumentInfo): ZonePiece[] {
  const out: ZonePiece[] = [];
  const pushText = (text: string, marks?: Record<string, unknown>): void => {
    const re = /\{\{(pageNumber|totalPages|documentTitle|date)\}\}/g;
    let last = 0;
    for (let m = re.exec(text); m; m = re.exec(text)) {
      if (m.index > last) out.push({ text: text.slice(last, m.index), marks });
      out.push(fieldPiece(m[1] as PageField, info, marks));
      last = m.index + m[0].length;
    }
    if (last < text.length) out.push({ text: text.slice(last), marks });
  };
  for (const n of nodes ?? []) {
    if (n.type === "text") pushText(n.text, n.marks as Record<string, unknown> | undefined);
    else if (n.type === "variable") {
      const key = (["pageNumber", "totalPages", "documentTitle", "date"] as const).find((k) => n.path === k || n.source === `{{${k}}}`);
      if (key) out.push(fieldPiece(key, info, n.marks as Record<string, unknown> | undefined));
      else pushText(n.fallback ?? n.source ?? "", n.marks as Record<string, unknown> | undefined);
    } else if (n.type === "link") pushText(plainText(n.children as InlineNode[]));
  }
  return out;
}

function fieldPiece(f: PageField, info: DocumentInfo, marks?: Record<string, unknown>): ZonePiece {
  if (f === "pageNumber" || f === "totalPages") return { field: f };
  return { text: f === "documentTitle" ? info.title : info.date, marks };
}
