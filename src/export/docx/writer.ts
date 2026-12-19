/**
 * DocxWriter — Phase 9
 * Open XML package: [Content_Types].xml, _rels/.rels, word/document.xml, styles, settings, rels, media, docProps.
 */
import { loadExportAssets } from "../assets.js";
import { ZipWriter } from "../zip/zipWriter.js";
import type { PortableDocument, BinarySink, Clock } from "../../core/model/types.js";
import { buildDocumentParts } from "./document-xml.js";
import { buildNumbering } from "./rich-blocks.js";
import { placeholderPng, needsRasterFallback } from "../../assets/png/placeholder.js";
import { prepareExportImages } from "../images/prepare.js";
import {
  buildAppProps,
  buildContentTypes,
  buildCoreProps,
  buildDocRels,
  buildRels,
  buildSettings,
  buildStyles,
} from "./package-parts.js";

interface ResolvedAssetStub {
  id: string;
  mediaType: string;
  data?: Uint8Array;
}

export class DocxWriter {
  private readonly clock: Clock;
  constructor(opts: { clock?: Clock } = {}) {
    this.clock = opts.clock ?? { nowIso: () => new Date().toISOString() };
  }

  async write(
    document: PortableDocument,
    assets: Record<string, ResolvedAssetStub> | null,
    sink: BinarySink,
  ): Promise<{ byteLength: number }> {
    await loadExportAssets();
    void this.clock;
    const zip = new ZipWriter();
    zip.add("[Content_Types].xml", buildContentTypes(document));
    zip.add("_rels/.rels", buildRels());
    const body = buildDocumentParts(document);
    zip.add("word/document.xml", body.xml);
    zip.add("word/styles.xml", buildStyles());
    zip.add("word/settings.xml", buildSettings());
    zip.add("word/numbering.xml", buildNumbering(body.ctx.lists));
    zip.add("word/_rels/document.xml.rels", buildDocRels(document, body.ctx.links));
    zip.add("docProps/core.xml", buildCoreProps(document));
    zip.add("docProps/app.xml", buildAppProps());

    const input: Record<string, { id: string; mediaType: string; data: Uint8Array }> = {};
    for (const [id, asset] of Object.entries(assets ?? {})) {
      if (asset.data) input[id] = { id, mediaType: asset.mediaType, data: asset.data };
    }
    const prepared = await prepareExportImages(document, input);
    let needPng = false;
    for (const [id, asset] of Object.entries(prepared)) {
      const ext = asset.mediaType.split("/")[1]!.replace("jpeg", "jpg").replace("svg+xml", "svg");
      zip.add(`word/media/${id}.${ext}`, asset.data);
      if (needsRasterFallback(asset.mediaType)) {
        zip.add(`word/media/${id}.png`, placeholderPng());
        needPng = true;
      }
    }
    void needPng;

    const bytes = zip.build();
    await sink.write(bytes);
    await sink.close?.();
    return { byteLength: bytes.length };
  }
}
