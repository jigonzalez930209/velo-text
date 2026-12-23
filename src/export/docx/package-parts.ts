import { XmlWriter } from "../xml/writer.js";
import type { PortableDocument } from "../../core/model/types.js";
import { layoutStylesXml } from "./layout-parts.js";

/** Optional parts of word/ (headers, footers, footnotes): path and relationship. */
export interface ExtraPart {
  rId: string;
  /** Path inside word/, e.g. header1.xml. */
  target: string;
  kind: "header" | "footer" | "footnotes";
}

const EXTRA_CONTENT_TYPES: Record<ExtraPart["kind"], string> = {
  header: "application/vnd.openxmlformats-officedocument.wordprocessingml.header+xml",
  footer: "application/vnd.openxmlformats-officedocument.wordprocessingml.footer+xml",
  footnotes: "application/vnd.openxmlformats-officedocument.wordprocessingml.footnotes+xml",
};

export function buildContentTypes(doc: PortableDocument, extra: ExtraPart[] = []): string {
    const w = new XmlWriter().declaration();
    w.open("Types", { xmlns: "http://schemas.openxmlformats.org/package/2006/content-types" });
    w.selfClose("Default", { Extension: "rels", ContentType: "application/vnd.openxmlformats-package.relationships+xml" });
    w.selfClose("Default", { Extension: "xml", ContentType: "application/xml" });
    w.selfClose("Override", { PartName: "/word/document.xml", ContentType: "application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml" });
    w.selfClose("Override", { PartName: "/word/styles.xml", ContentType: "application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml" });
    w.selfClose("Override", { PartName: "/word/settings.xml", ContentType: "application/vnd.openxmlformats-officedocument.wordprocessingml.settings+xml" });
    w.selfClose("Override", { PartName: "/word/numbering.xml", ContentType: "application/vnd.openxmlformats-officedocument.wordprocessingml.numbering+xml" });
    for (const p of extra) w.selfClose("Override", { PartName: `/word/${p.target}`, ContentType: EXTRA_CONTENT_TYPES[p.kind] });
    w.selfClose("Override", { PartName: "/docProps/core.xml", ContentType: "application/vnd.openxmlformats-package.core-properties+xml" });
    w.selfClose("Override", { PartName: "/docProps/app.xml", ContentType: "application/vnd.openxmlformats-officedocument.extended-properties+xml" });
    const exts = new Set<string>();
    for (const a of Object.values(doc.assets ?? {})) {
      const fallback = a.mediaType === "image/svg+xml" || a.mediaType === "image/webp";
      const ext = fallback ? "png" : a.mediaType.split("/")[1]!.replace("jpeg", "jpg").replace("svg+xml", "svg");
      if (!exts.has(ext)) {
        exts.add(ext);
        const ct = fallback ? "image/png" : (a.mediaType === "image/svg+xml" ? "image/svg+xml" : `image/${ext}`);
        w.selfClose("Default", { Extension: ext, ContentType: ct });
      }
    }
    w.close();
    return w.toString();
  }

export function buildRels(): string {
    const w = new XmlWriter().declaration();
    w.open("Relationships", { xmlns: "http://schemas.openxmlformats.org/package/2006/relationships" });
    w.selfClose("Relationship", {
      Id: "rId1",
      Type: "http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument",
      Target: "word/document.xml",
    });
    w.selfClose("Relationship", { Id: "rId2", Type: "http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties", Target: "docProps/core.xml" });
    w.selfClose("Relationship", { Id: "rId3", Type: "http://schemas.openxmlformats.org/officeDocument/2006/relationships/extended-properties", Target: "docProps/app.xml" });
    w.close();
    return w.toString();
  }

export function buildDocRels(doc: PortableDocument, links: Map<string, string> = new Map(), extra: ExtraPart[] = []): string {
    const w = new XmlWriter().declaration();
    w.open("Relationships", { xmlns: "http://schemas.openxmlformats.org/package/2006/relationships" });
    let id = 1;
    for (const [assetId] of Object.entries(doc.assets ?? {})) {
      const asset = doc.assets[assetId]!;
      const fallback = asset.mediaType === "image/svg+xml" || asset.mediaType === "image/webp";
      const ext = fallback ? "png" : asset.mediaType.split("/")[1]!.replace("jpeg", "jpg").replace("svg+xml", "svg");
      w.selfClose("Relationship", {
        Id: `rId_${assetId}`,
        Type: "http://schemas.openxmlformats.org/officeDocument/2006/relationships/image",
        Target: `media/${assetId}.${ext}`,
      });
      id++;
    }
    w.selfClose("Relationship", { Id: "rIdStyles", Type: "http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles", Target: "styles.xml" });
    w.selfClose("Relationship", { Id: "rIdSettings", Type: "http://schemas.openxmlformats.org/officeDocument/2006/relationships/settings", Target: "settings.xml" });
    w.selfClose("Relationship", { Id: "rIdNumbering", Type: "http://schemas.openxmlformats.org/officeDocument/2006/relationships/numbering", Target: "numbering.xml" });
    for (const p of extra) {
      w.selfClose("Relationship", { Id: p.rId, Type: `http://schemas.openxmlformats.org/officeDocument/2006/relationships/${p.kind}`, Target: p.target });
    }
    for (const [rId, href] of links) {
      w.selfClose("Relationship", { Id: rId, Type: "http://schemas.openxmlformats.org/officeDocument/2006/relationships/hyperlink", Target: href, TargetMode: "External" });
    }
    w.close();
    return w.toString();
  }

/** Relationships part holding only external hyperlinks (e.g. footnotes.xml.rels). */
export function buildLinkRels(links: Map<string, string>): string {
    const w = new XmlWriter().declaration();
    w.open("Relationships", { xmlns: "http://schemas.openxmlformats.org/package/2006/relationships" });
    for (const [rId, href] of links) {
      w.selfClose("Relationship", { Id: rId, Type: "http://schemas.openxmlformats.org/officeDocument/2006/relationships/hyperlink", Target: href, TargetMode: "External" });
    }
    w.close();
    return w.toString();
  }

export function buildStyles(): string {
    const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"';
    const para = (id: string, name: string, pPr: string, rPr: string, extra = ""): string =>
      `<w:style w:type="paragraph" w:styleId="${id}"><w:name w:val="${name}"/>${extra}<w:pPr>${pPr}</w:pPr><w:rPr>${rPr}</w:rPr></w:style>`;
    const HEADING_PT = [20, 16, 14, 13, 12, 11];
    // Same body text as the PDF; without defaults Word falls back to Times New Roman 10.
    let styles = '<w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Arial" w:hAnsi="Arial" w:eastAsia="Arial" w:cs="Arial"/><w:sz w:val="22"/><w:szCs w:val="22"/></w:rPr></w:rPrDefault></w:docDefaults>';
    styles += para("Normal", "Normal", '<w:spacing w:after="120"/>', "", '<w:qFormat/>');
    HEADING_PT.forEach((pt, i) => {
      styles += para(`Heading${i + 1}`, `heading ${i + 1}`, `<w:keepNext/><w:spacing w:before="240" w:after="120"/><w:outlineLvl w:val="${i}"/>`,
        `<w:b/><w:sz w:val="${pt * 2}"/><w:szCs w:val="${pt * 2}"/>`, '<w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:qFormat/>');
    });
    styles += para("Quote", "Quote", '<w:ind w:left="567"/>', '<w:i/><w:color w:val="555555"/>', '<w:basedOn w:val="Normal"/>');
    styles += para("CodeBlock", "Code Block",
      '<w:pBdr><w:left w:val="single" w:sz="4" w:space="4" w:color="E2E8F0"/></w:pBdr><w:shd w:val="clear" w:color="auto" w:fill="F8FAFC"/><w:spacing w:after="0" w:line="240" w:lineRule="auto"/>',
      '<w:rFonts w:ascii="Liberation Mono" w:hAnsi="Liberation Mono" w:cs="Liberation Mono"/><w:sz w:val="18"/><w:szCs w:val="18"/>', '<w:basedOn w:val="Normal"/>');
    styles += layoutStylesXml();
    styles += '<w:style w:type="character" w:styleId="Hyperlink"><w:name w:val="Hyperlink"/><w:rPr><w:color w:val="2563EB"/><w:u w:val="single"/></w:rPr></w:style>';
    styles += '<w:style w:type="character" w:styleId="Code"><w:name w:val="Code"/><w:rPr><w:rFonts w:ascii="Liberation Mono" w:hAnsi="Liberation Mono" w:cs="Liberation Mono"/><w:shd w:val="clear" w:color="auto" w:fill="F1F5F9"/></w:rPr></w:style>';
    return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:styles ${W}>${styles}</w:styles>`;
  }

/** word/settings.xml (CT_Settings order: evenAndOddHeaders before footnotePr). */
export function buildSettings(opts: { evenAndOddHeaders?: boolean; footnotes?: boolean } = {}): string {
    const w = new XmlWriter().declaration();
    w.open("w:settings", { "xmlns:w": "http://schemas.openxmlformats.org/wordprocessingml/2006/main" });
    if (opts.evenAndOddHeaders) w.selfClose("w:evenAndOddHeaders");
    if (opts.footnotes) w.open("w:footnotePr").selfClose("w:footnote", { "w:id": "-1" }).selfClose("w:footnote", { "w:id": "0" }).close();
    w.close();
    return w.toString();
  }

export function buildCoreProps(doc: PortableDocument): string {
    const w = new XmlWriter().declaration();
    w.open("cp:coreProperties", {
      "xmlns:cp": "http://schemas.openxmlformats.org/package/2006/metadata/core-properties",
      "xmlns:dc": "http://purl.org/dc/elements/1.1/",
      "xmlns:dcterms": "http://purl.org/dc/terms/",
      "xmlns:xsi": "http://www.w3.org/2001/XMLSchema-instance",
    });
    w.open("dc:title").text((doc.metadata?.title as string) ?? "Untitled").close();
    w.open("dcterms:created", { "xsi:type": "dcterms:W3CDTF" }).text(doc.createdAt).close();
    w.open("dcterms:modified", { "xsi:type": "dcterms:W3CDTF" }).text(doc.updatedAt).close();
    w.close();
    return w.toString();
  }

export function buildAppProps(): string {
    const w = new XmlWriter().declaration();
    w.open("Properties", { xmlns: "http://schemas.openxmlformats.org/officeDocument/2006/extended-properties" });
    w.open("Application").text("velo-text").close().close();
    return w.toString();
  }
