import type { PortableDocument } from "../../core/model/types.js";
import { umToPx } from "../layout/units.js";
import { sniffImage } from "../../assets/sniff/index.js";
import { decodeImageForPdf, rasterizeSvg, SVG_RASTER_PX, type DecodedImage } from "../pdf/image.js";
import { encodePng } from "./png-encode.js";
import { loadSvg, rasterize } from "./svg/index.js";
import { decodeWebp } from "./webp/index.js";
import { decodeViaBitmap } from "./rasterize.js";

export interface PreparedAsset {
  id: string;
  mediaType: string;
  data: Uint8Array;
  decoded: DecodedImage | null;
}

export function targetEmbedPx(origW: number, origH: number, widthUm: number, heightUm: number): { w: number; h: number } {
  if (widthUm <= 0 && heightUm <= 0) return { w: origW, h: origH };
  const tw = widthUm > 0 ? Math.max(1, Math.round(umToPx(widthUm))) : Math.max(1, Math.round(origW * (umToPx(heightUm) / origH)));
  const th = heightUm > 0 ? Math.max(1, Math.round(umToPx(heightUm))) : Math.max(1, Math.round(origH * (tw / origW)));
  if (tw >= origW && th >= origH) return { w: origW, h: origH };
  const scale = Math.min(tw / origW, th / origH, 1);
  return { w: Math.max(1, Math.round(origW * scale)), h: Math.max(1, Math.round(origH * scale)) };
}

/**
 * Decode for PDF XObjects. Keep source pixels as-is (no downscale).
 * JPEG is DCT passthrough, SVG stays vector, PNG/WebP become RGB.
 */
export async function prepareExportImages(
  _doc: PortableDocument,
  assets: Record<string, { id: string; mediaType: string; data: Uint8Array }>,
): Promise<Record<string, PreparedAsset>> {
  const out: Record<string, PreparedAsset> = {};
  for (const [id, ref] of Object.entries(assets)) {
    let decoded = await decodeImageForPdf(ref.data, ref.mediaType);
    if (!decoded || (!decoded.rgb && !decoded.jpeg && !decoded.svg) || decoded.widthPx === 0) {
      decoded = await decodeViaBitmap(ref.data);
    }
    out[id] = { id, mediaType: ref.mediaType, data: ref.data, decoded };
  }
  return out;
}

/** A PNG of an SVG or WebP image, for formats that do not take them. Null when it cannot be read. */
export async function toPng(data: Uint8Array, mediaType: string): Promise<Uint8Array | null> {
  try {
    if ((sniffImage(data).mediaType ?? mediaType) === "image/webp") {
      const { width, height, rgb, alpha } = decodeWebp(data);
      return await encodePng(width, height, rgb, alpha);
    }
    const scene = await loadSvg(data);
    const drawn = scene.unsupported.length ? await rasterizeSvg(data) : null;
    if (drawn?.rgb) return await encodePng(drawn.widthPx, drawn.heightPx, drawn.rgb, drawn.alpha);
    const { width, height, rgb, alpha } = rasterize(scene, SVG_RASTER_PX);
    return await encodePng(width, height, rgb, alpha);
  } catch {
    return null;
  }
}
