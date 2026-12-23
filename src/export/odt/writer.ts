/**
 * OdtWriter — Phase 8
 * ODF 1.3: mimetype STORE first, META-INF/manifest.xml, content.xml, styles.xml, meta.xml, settings.xml
 */
import { cellVAlign } from "../../core/model/table-look.js";
import { cellFillHex, columnShares, styledCellBlocks } from "../table-style.js";
import { OdtTableStyles } from "./table-styles.js";
import { loadExportAssets } from "../assets.js";
import { XmlWriter } from "../xml/writer.js";
import { ZipWriter } from "../zip/zipWriter.js";
import { ODT_DEFAULT_SIZE_PT, writeFormulaFrame, writeFormulaManifest, writeFormulaParts, type OdtFormula } from "./formula.js";
import type { PortableDocument, BinarySink, Clock, TableNode } from "../../core/model/types.js";
import { buildGrid } from "../../core/model/table-grid.js";
import { isAllowedUri } from "../rich-style.js";
import {
  ODT_STYLE_NAMESPACES,
  TextStyles,
  runStyleOf,
  writeCallout,
  writeCalloutAutomaticStyles,
  writeCodeBlock,
  writeList,
  writeRichNamedStyles,
  writeSpaced,
  type OdtContext,
} from "./rich-blocks.js";
import {
  writeFootnoteRef,
  writeLayoutNamedStyles,
  writeMasterPages,
  writeNotesConfiguration,
  writePageLayouts,
  writeToc,
  writeZoneStyles,
  type OdtFootnotes,
  type OdtSection,
} from "./layout-parts.js";
import { basePageGeometry, footnoteMarks, headingBookmark, sectionGeometry, tocEntries } from "../layout/document-outline.js";
import { headingPageNumbers } from "../pdf/layout-pages.js";
import type { SectionSettings } from "../../core/model/types.js";

interface ResolvedAssetStub {
  id: string;
  mediaType: string;
  data?: Uint8Array;
}

export class OdtWriter {
  private readonly clock: Clock;
  /** MathML of each equation found while building content.xml (Object N/). */
  private formulas: OdtFormula[] = [];
  /** Size (pt) of the text the next formula sits in: follows the paragraph's runs. */
  private contextSizePt = ODT_DEFAULT_SIZE_PT;
  /** Per-export state shared with the rich block writers. */
  private ctx!: OdtContext;
  /** Page geometry of every section; [0] is the document's ("Standard" master page). */
  private sections: OdtSection[] = [];
  private sectionIndex = 0;
  /**
   * What the next paragraph must start with: a new master page (section break)
   * and/or a new page (page break). ODF puts both on the paragraph's style.
   */
  private pendingMaster: { master?: string; pageNumber?: number; breakBefore?: boolean } | null = null;
  /** Automatic paragraph styles carrying a master page or a page break. */
  private masterStyles = new Map<string, { parent: string; master?: string; pageNumber?: number; breakBefore?: boolean; align?: string }>();
  private tableStyles = new OdtTableStyles();
  private notes: OdtFootnotes = { marks: new Map(), written: new Set() };
  private inFootnote = false;
  private headingPages: Map<string, number> | null = null;
  private tocCount = 0;
  constructor(opts: { clock?: Clock } = {}) {
    this.clock = opts.clock ?? { nowIso: () => new Date().toISOString() };
  }

  async write(document: PortableDocument, assets: Record<string, ResolvedAssetStub> | null, sink: BinarySink): Promise<{ byteLength: number }> {
    await loadExportAssets();
    const zip = new ZipWriter();
    this.formulas = [];
    this.prepareLayout(document);
    this.ctx = {
      styles: new TextStyles(),
      writeBlock: (w, b) => this.writeBlock(w, b, document),
      writeInline: (w, i) => this.writeInline(w, i, document),
    };
    const content = this.buildContent(document);
    zip.add("mimetype", "application/vnd.oasis.opendocument.text", { method: 0 });
    zip.add("META-INF/manifest.xml", this.buildManifest(document));
    zip.add("content.xml", content);
    writeFormulaParts(zip, this.formulas);
    zip.add("styles.xml", this.buildStyles(document));
    zip.add("meta.xml", this.buildMeta(document));
    zip.add("settings.xml", this.buildSettings());

    const input: Record<string, { id: string; mediaType: string; data: Uint8Array }> = {};
    for (const [id, asset] of Object.entries(assets ?? {})) {
      if (asset.data) input[id] = { id, mediaType: asset.mediaType, data: asset.data };
    }
    for (const [id, asset] of Object.entries(input)) {
      const ext = asset.mediaType.split("/")[1]!.replace("svg+xml", "svg");
      zip.add(`Pictures/${id}.${ext}`, asset.data);
    }

    const bytes = zip.build();
    await sink.write(bytes);
    await sink.close?.();
    return { byteLength: bytes.length };
  }

  /** Sections, footnote marks and TOC page numbers, before content.xml is written. */
  private prepareLayout(doc: PortableDocument): void {
    this.sections = [{ master: "Standard", layout: "pm1", geometry: basePageGeometry(doc) }];
    for (const b of doc.root.children) {
      if (b.type !== "section-break") continue;
      const n = this.sections.length;
      this.sections.push({ master: `Section_${n}`, layout: `pm${n + 1}`, geometry: sectionGeometry(doc, b.settings as SectionSettings | undefined) });
    }
    this.sectionIndex = 0;
    this.pendingMaster = null;
    this.masterStyles = new Map();
    this.tableStyles = new OdtTableStyles();
    this.notes = { marks: footnoteMarks(doc), written: new Set() };
    this.inFootnote = false;
    this.headingPages = doc.root.children.some((b) => b.type === "table-of-contents") ? headingPageNumbers(doc) : null;
    this.tocCount = 0;
  }

  /**
   * Paragraph style for a block: the base one, or — right after a section
   * break — an automatic style that also switches the master page.
   */
  private paraStyle(base: string, align?: unknown): string {
    const own = align === "center" || align === "right" || align === "justify" ? align : undefined;
    if (!this.pendingMaster || this.inFootnote) {
      if (!own) return base;
      this.masterStyles.set(`PA_${own}_${base}`, { parent: base, align: own });
      return `PA_${own}_${base}`;
    }
    const { master, pageNumber, breakBefore } = this.pendingMaster;
    this.pendingMaster = null;
    const name = `${master ? `MP_${master}` : "PB"}${own ? `_${own}` : ""}_${base}`;
    this.masterStyles.set(name, { parent: base, master, pageNumber, breakBefore: !master && breakBefore, align: own });
    return name;
  }

  private buildManifest(doc: PortableDocument): string {
    const w = new XmlWriter().declaration();
    w.open("manifest:manifest", { "xmlns:manifest": "urn:oasis:names:tc:opendocument:xmlns:manifest:1.0" });
    w.selfClose("manifest:file-entry", { "manifest:full-path": "/", "manifest:media-type": "application/vnd.oasis.opendocument.text" });
    w.selfClose("manifest:file-entry", { "manifest:full-path": "content.xml", "manifest:media-type": "text/xml" });
    w.selfClose("manifest:file-entry", { "manifest:full-path": "styles.xml", "manifest:media-type": "text/xml" });
    w.selfClose("manifest:file-entry", { "manifest:full-path": "meta.xml", "manifest:media-type": "text/xml" });
    w.selfClose("manifest:file-entry", { "manifest:full-path": "settings.xml", "manifest:media-type": "text/xml" });
    writeFormulaManifest(w, this.formulas.length);
    for (const [id, a] of Object.entries(doc.assets ?? {})) {
      const ext = a.mediaType.split("/")[1]!.replace("svg+xml", "svg");
      w.selfClose("manifest:file-entry", { "manifest:full-path": `Pictures/${id}.${ext}`, "manifest:media-type": a.mediaType });
    }
    w.close();
    return w.toString();
  }

  private buildContent(doc: PortableDocument): string {
    const w = new XmlWriter().declaration();
    w.open("office:document-content", {
      "xmlns:office": "urn:oasis:names:tc:opendocument:xmlns:office:1.0",
      "xmlns:text": "urn:oasis:names:tc:opendocument:xmlns:text:1.0",
      "xmlns:draw": "urn:oasis:names:tc:opendocument:xmlns:drawing:1.0",
      "xmlns:fo": "urn:oasis:names:tc:opendocument:xmlns:xsl-fo-compatible:1.0",
      "xmlns:style": "urn:oasis:names:tc:opendocument:xmlns:style:1.0",
      "xmlns:svg": "urn:oasis:names:tc:opendocument:xmlns:svg-compatible:1.0",
      "xmlns:xlink": "http://www.w3.org/1999/xlink",
      "xmlns:table": "urn:oasis:names:tc:opendocument:xmlns:table:1.0",
      "office:version": "1.3",
    });
    // The body is written first: it decides which automatic styles exist.
    const body = new XmlWriter();
    for (const block of doc.root.children) this.writeBlock(body, block as unknown as Record<string, unknown>, doc);
    w.open("office:automatic-styles");
    this.ctx.styles.write(w);
    writeCalloutAutomaticStyles(w);
    this.tableStyles.write(w);
    for (const [name, m] of this.masterStyles) {
      const attrs: Record<string, string> = { "style:name": name, "style:family": "paragraph", "style:parent-style-name": m.parent };
      if (m.master) attrs["style:master-page-name"] = m.master;
      w.open("style:style", attrs);
      // A master page switch already starts a page; "auto" keeps counting, a number restarts it.
      w.selfClose("style:paragraph-properties", {
        ...(m.align ? { "fo:text-align": m.align === "right" ? "end" : m.align } : {}),
        ...(m.master ? { "style:page-number": m.pageNumber !== undefined ? String(m.pageNumber) : "auto" } : m.breakBefore ? { "fo:break-before": "page" } : {}),
      });
      w.close();
    }
    w.open("style:style", { "style:name": "Sect_TOC", "style:family": "section" }).close();
    w.close();
    w.open("office:body").open("office:text");
    w.raw(body.toString());
    w.close().close().close();
    return w.toString();
  }

  private writeBlock(w: XmlWriter, block: Record<string, unknown>, doc: PortableDocument): void {
    // After a section break only a paragraph can switch the master page:
    // blocks that are not one get an empty paragraph in front.
    if (this.pendingMaster && !this.inFootnote && !["paragraph", "heading", "quote", "equation-block", "section-break", "page-break"].includes(block.type as string)) {
      w.selfClose("text:p", { "text:style-name": this.paraStyle("Standard") });
    }
    switch (block.type as string) {
      case "paragraph": {
        this.contextSizePt = ODT_DEFAULT_SIZE_PT;
        w.open("text:p", { "text:style-name": this.paraStyle(this.inFootnote ? "Footnote" : block.tight ? "Table_Text" : "Standard", block.align) });
        for (const inl of (block.children as Array<Record<string, unknown>>) ?? []) this.writeInline(w, inl, doc);
        w.close();
        break;
      }
      case "heading": {
        const level = (block.level as number) ?? 1;
        w.open("text:h", { "text:style-name": this.paraStyle(`Heading_${Math.min(Math.max(level, 1), 6)}`, block.align), "text:outline-level": String(level) });
        // Bookmark for the table of contents links.
        if (!this.inFootnote) w.selfClose("text:bookmark", { "text:name": headingBookmark(block.id as string) });
        for (const inl of (block.children as Array<Record<string, unknown>>) ?? []) this.writeInline(w, inl, doc);
        w.close();
        break;
      }
      case "quote": {
        w.open("text:p", { "text:style-name": this.paraStyle("Quotations") });
        for (const inl of (block.children as Array<Record<string, unknown>>) ?? []) this.writeInline(w, inl, doc);
        w.close();
        break;
      }
      case "list":
        this.contextSizePt = ODT_DEFAULT_SIZE_PT;
        writeList(w, this.ctx, block);
        break;
      case "code-block":
        writeCodeBlock(w, this.ctx, block);
        break;
      case "callout":
        writeCallout(w, this.ctx, block);
        break;
      case "section-break": {
        const next = this.sections[++this.sectionIndex];
        if (next) this.pendingMaster = { master: next.master, pageNumber: next.geometry.startPageNumber };

        break;
      }
      case "table-of-contents":
        writeToc(w, tocEntries(doc, Number(block.maxDepth ?? 3)), this.headingPages ?? new Map(), block, `TOC${++this.tocCount}`);
        break;
      case "table": {
        const tbl = block as unknown as TableNode;
        this.openTable(w, block.id as string, columnShares(tbl.columns.map((c) => c.widthUm)));
        const tgrid = buildGrid(tbl);
        const headers = tbl.rows.findIndex((r) => !r.header);
        tbl.rows.forEach((row, ri) => {
          if (ri === 0 && headers > 0) w.open("table:table-header-rows");
          w.open("table:table-row");
          const slots = tgrid[ri] ?? [];
          for (let c = 0; c < slots.length; c++) {
            const slot = slots[c];
            // Every grid slot needs an element: slots swallowed by a span are "covered".
            if (!slot || slot.originRow !== ri || slot.originCol !== c) {
              w.selfClose("table:covered-table-cell");
              continue;
            }
            const fill = cellFillHex(tbl, slot.cell, ri, c);
            w.open("table:table-cell", {
              "table:style-name": this.tableStyles.cell(cellVAlign(slot.cell), fill, true),
              "table:number-columns-spanned": String(slot.cell.colSpan ?? 1),
              "table:number-rows-spanned": String(slot.cell.rowSpan ?? 1),
            });
            this.writeCellBlocks(w, styledCellBlocks(slot.cell, row.header === true, fill), doc);
            w.close();
          }
          w.close();
          if (ri === headers - 1) w.close();
        });
        w.close();
        break;
      }
      case "columns": {
        const cols = (block.columns as Array<Record<string, unknown>>) ?? [];
        this.openTable(w, block.id as string, columnShares(cols.map((c) => (c.widthPct as number | undefined) ?? 100 / cols.length)));
        w.open("table:table-row");
        for (const col of cols) {
          const va = col.vAlign === "middle" || col.vAlign === "bottom" ? col.vAlign : "top";
          w.open("table:table-cell", { "table:style-name": this.tableStyles.cell(va, null, false) });
          this.writeCellBlocks(w, (col.blocks as Array<Record<string, unknown>>) ?? [], doc);
          w.close();
        }
        w.close();
        w.close();
        break;
      }
      case "image": {
        const asset = doc.assets[block.assetId as string];
        if (!asset) {
          w.open("text:p").text(`[missing image ${block.assetId as string}]`).close();
          break;
        }
        const ext = asset.mediaType.split("/")[1]!.replace("svg+xml", "svg");
        const align = block.align === "center" || block.align === "right" ? (block.align as string) : "left";
        const para = align === "left" ? "Standard" : `Align_${align}`;
        const wCm = (((block.widthUm as number) ?? 150000) / 10_000).toFixed(2);
        const hCm = (((block.heightUm as number) ?? 90000) / 10_000).toFixed(2);
        w.open("text:p", { "text:style-name": para })
          .open("draw:frame", { "draw:name": block.id as string, "draw:style-name": "Graphics", "svg:width": `${wCm}cm`, "svg:height": `${hCm}cm` });
        w.selfClose("draw:image", {
          "xlink:href": `Pictures/${block.assetId as string}.${ext}`,
          "xlink:type": "simple",
          "xlink:show": "embed",
          "xlink:actuate": "onLoad",
        });
        w.close().close();
        break;
      }
      case "page-break":
        // ODF has no break element: the next paragraph starts the page (fo:break-before).
        if (!this.inFootnote) this.pendingMaster = { ...(this.pendingMaster ?? {}), breakBefore: true };
        break;
      case "horizontal-rule":
        w.open("text:p", { "text:style-name": "Horizontal_20_Line" }).close();
        break;
      case "equation-block": {
        this.contextSizePt = ODT_DEFAULT_SIZE_PT;
        // Native ODF formula object (MathML); invalid LaTeX falls back to the source text.
        w.open("text:p", { "text:style-name": this.paraStyle("Equation") });
        if (!this.writeFormula(w, block.latex as string, true)) {
          w.open("text:span", { "text:style-name": "Equation" }).text(`$${block.latex as string}$`).close();
        }
        w.close();
        break;
      }
      default:
        w.open("text:p").text(`[${block.type as string}]`).close();
    }
  }

  /** Table opening: full text width, columns by share. */
  private openTable(w: XmlWriter, id: string, shares: number[]): void {
    const g = (this.sections[this.sectionIndex] ?? this.sections[0]!).geometry;
    const styles = this.tableStyles.table(g.widthUm - g.marginUm.left - g.marginUm.right, shares);
    w.open("table:table", { "table:name": id, "table:style-name": styles.table });
    for (const name of styles.columns) w.selfClose("table:table-column", { "table:style-name": name });
  }

  private writeCellBlocks(w: XmlWriter, blocks: Array<Record<string, unknown>>, doc: PortableDocument): void {
    for (const b of blocks) this.writeBlock(w, b.type === "paragraph" ? { ...b, tight: true } : b, doc);
    if (!blocks.length) w.selfClose("text:p", { "text:style-name": "Table_Text" });
  }

  private writeFormula(w: XmlWriter, latex: string, display: boolean): boolean {
    return writeFormulaFrame(w, latex, display, this.formulas, this.contextSizePt);
  }

  private writeInline(w: XmlWriter, inl: Record<string, unknown>, doc: PortableDocument): void {
    if (inl.type === "text") {
      const style = runStyleOf(inl.marks as Record<string, unknown> | undefined);
      // Formulas after this run take its size (same rule as the editor and PDF).
      this.contextSizePt = style.sizePt ?? ODT_DEFAULT_SIZE_PT;
      const name = this.ctx.styles.nameFor(style);
      if (name) w.open("text:span", { "text:style-name": name });
      writeSpaced(w, inl.text as string);
      if (name) w.close();
    } else if (inl.type === "variable") {
      w.text(inl.source as string);
    } else if (inl.type === "link") {
      const href = inl.href as string | undefined;
      const children = (inl.children as Array<Record<string, unknown>>) ?? [];
      // Unsafe or missing target: keep the text, drop the link.
      if (isAllowedUri(href)) w.open("text:a", { "xlink:type": "simple", "xlink:href": href!.trim(), "text:style-name": "Internet_20_link" });
      for (const c of children) this.writeInline(w, c, doc);
      if (isAllowedUri(href)) w.close();
    } else if (inl.type === "footnote-ref") {
      writeFootnoteRef(w, this.notes, inl.footnoteId as string, doc, (fw, b) => {
        const was = this.inFootnote;
        this.inFootnote = true;
        this.writeBlock(fw, b, doc);
        this.inFootnote = was;
      });
    } else if (inl.type === "hard-break") {
      w.selfClose("text:line-break");
    } else if (inl.type === "inline-image") {
      const a = doc.assets[inl.assetId as string];
      const ext = a ? a.mediaType.split("/")[1]! : "png";
      w.open("draw:frame", { "draw:name": inl.id as string })
        .selfClose("draw:image", { "xlink:href": `Pictures/${inl.assetId as string}.${ext}` })
        .close();
    } else if (inl.type === "equation") {
      if (!this.writeFormula(w, inl.latex as string, inl.display === true)) {
        w.open("text:span", { "text:style-name": "Equation" }).text(`$${inl.latex as string}$`).close();
      }
    } else w.text(`[${inl.type as string}]`);
  }

  private buildStyles(doc: PortableDocument): string {
    const w = new XmlWriter().declaration();
    w.open("office:document-styles", {
      "xmlns:office": "urn:oasis:names:tc:opendocument:xmlns:office:1.0",
      "xmlns:style": "urn:oasis:names:tc:opendocument:xmlns:style:1.0",
      "xmlns:fo": "urn:oasis:names:tc:opendocument:xmlns:xsl-fo-compatible:1.0",
      "xmlns:svg": "urn:oasis:names:tc:opendocument:xmlns:svg-compatible:1.0",
      ...ODT_STYLE_NAMESPACES,
      "office:version": "1.3",
    });
    w.open("office:styles");
    writeNotesConfiguration(w);
    w.open("style:default-style", { "style:family": "paragraph" }).selfClose("style:paragraph-properties");
    // Same body text as the PDF.
    w.selfClose("style:text-properties", { "fo:font-family": "Arial, 'Liberation Sans', sans-serif" }).close();
    w.open("style:style", { "style:name": "Standard", "style:family": "paragraph" });
    w.selfClose("style:paragraph-properties", { "fo:margin-bottom": "0.21cm" });
    w.close();
    w.open("style:style", { "style:name": "Table_Text", "style:display-name": "Table Text", "style:family": "paragraph", "style:parent-style-name": "Standard" });
    w.selfClose("style:paragraph-properties", { "fo:margin-top": "0cm", "fo:margin-bottom": "0cm" });
    w.close();
    w.open("style:style", { "style:name": "Horizontal_20_Line", "style:display-name": "Horizontal Line", "style:family": "paragraph", "style:parent-style-name": "Standard" });
    w.selfClose("style:paragraph-properties", { "fo:margin-bottom": "0.4cm", "fo:border-bottom": "0.02cm solid #999999", "fo:border-top": "none", "fo:border-left": "none", "fo:border-right": "none" });
    w.close();
    writeRichNamedStyles(w);
    writeZoneStyles(w, this.sections[0]!.geometry);
    writeLayoutNamedStyles(w, this.sections[0]!.geometry);
    for (const a of ["center", "right"] as const) {
      w.open("style:style", { "style:name": `Align_${a}`, "style:family": "paragraph", "style:parent-style-name": "Standard" });
      w.selfClose("style:paragraph-properties", { "fo:text-align": a });
      w.close();
    }
    // Display equations: centered paragraph with vertical breathing room.
    w.open("style:style", { "style:name": "Equation", "style:family": "paragraph", "style:parent-style-name": "Standard" });
    w.selfClose("style:paragraph-properties", { "fo:text-align": "center", "fo:margin-top": "0.2cm", "fo:margin-bottom": "0.2cm" });
    w.close();
    // Formula frames: as-char, vertical position from the baseline (see MathBaselineAlignment).
    w.open("style:style", { "style:name": "Formula", "style:family": "graphic" });
    w.selfClose("style:graphic-properties", { "style:vertical-pos": "from-top", "style:vertical-rel": "baseline" });
    w.close();
    // Fallback text for invalid LaTeX.
    w.open("style:style", { "style:name": "Equation", "style:family": "text" });
    w.selfClose("style:text-properties", { "style:font-name": "Liberation Mono", "fo:font-family": "monospace" });
    w.close();
    w.close(); // office:styles
    // Page size, margins and orientation of every section, then their master pages.
    w.open("office:automatic-styles");
    writePageLayouts(w, this.sections, doc);
    w.close();
    writeMasterPages(w, this.sections, doc);
    w.close();
    return w.toString();
  }

  private buildMeta(doc: PortableDocument): string {
    const w = new XmlWriter().declaration();
    w.open("office:document-meta", { "xmlns:office": "urn:oasis:names:tc:opendocument:xmlns:office:1.0", "xmlns:meta": "urn:oasis:names:tc:opendocument:xmlns:meta:1.0", "office:version": "1.3" });
    w.open("office:meta");
    w.open("meta:creation-date").text(doc.createdAt).close();
    w.open("dc:title", { "xmlns:dc": "http://purl.org/dc/elements/1.1/" }).text((doc.metadata?.title as string) ?? "Untitled").close();
    w.close().close();
    return w.toString();
  }

  private buildSettings(): string {
    const w = new XmlWriter().declaration();
    w.open("office:document-settings", {
      "xmlns:office": "urn:oasis:names:tc:opendocument:xmlns:office:1.0",
      "xmlns:config": "urn:oasis:names:tc:opendocument:xmlns:config:1.0",
      "office:version": "1.3",
    });
    // Align each formula's baseline with the text baseline (LibreOffice uses the
    // formula's own metrics; svg:y on the frame is only the fallback position).
    w.open("office:settings").open("config:config-item-set", { "config:name": "ooo:configuration-settings" });
    w.open("config:config-item", { "config:name": "MathBaselineAlignment", "config:type": "boolean" }).text("true").close();
    w.close().close().close();
    return w.toString();
  }
}
