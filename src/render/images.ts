import type { BlockNode, ImageBlockNode, InlineImageNode, PortableDocument } from "../core/model/types.js";
import { getDimensions } from "../assets/dimensions/index.js";
import { sha256Hex } from "../assets/hashing/index.js";
import { sniffImage } from "../assets/sniff/index.js";
import { loadSvg } from "../export/images/svg/index.js";
import { decodeWebp as checkWebp } from "../export/images/webp/index.js";

/** Image bytes by the name used in the document: `{ "logo.png": bytes }`. */
export type ImageMap = Record<string, Uint8Array>;

const PX_UM = 25_400 / 96;
/** Kept free beside an image in a column. */
const COLUMN_PAD_UM = 4_000;

/** Every image used by the document: asset id and the source written in the Markdown. */
export function listImages(doc: PortableDocument): Array<{ id: string; source: string }> {
  const sources = (doc.extensions?.images ?? {}) as Record<string, string>;
  const ids = new Set(imageNodes(doc).map((n) => n.assetId));
  return [...ids].map((id) => ({ id, source: Object.hasOwn(sources, id) ? sources[id]! : id }));
}

function imageNodes(doc: PortableDocument): Array<ImageBlockNode | InlineImageNode> {
  const out: Array<ImageBlockNode | InlineImageNode> = [];
  const walk = (node: unknown): void => {
    if (Array.isArray(node)) node.forEach(walk);
    else if (node && typeof node === "object") {
      const type = (node as { type?: string }).type;
      if (type === "image" || type === "inline-image") out.push(node as ImageBlockNode);
      else Object.values(node).forEach(walk);
    }
  };
  walk(doc.root.children);
  walk(doc.footnotes);
  walk(doc.page.headerFooter);
  return out;
}

export interface AttachedImages {
  assets: Record<string, { id: string; mediaType: string; data: Uint8Array }>;
  /** Sources with no bytes. */
  missing: string[];
  warnings: string[];
}

/**
 * Registers the image bytes in `doc` (which is modified) and gives every image
 * without an explicit size its natural one, never wider than the page.
 */
export async function attachImages(doc: PortableDocument, images: ImageMap, format: "pdf" | "docx" | "odt"): Promise<AttachedImages> {
  const result: AttachedImages = { assets: {}, missing: [], warnings: [] };
  const sizes = new Map<string, { w: number; h: number }>();
  for (const { id, source } of listImages(doc)) {
    const data = [source, id, source.replace(/^\.\//, "")].map((k) => (Object.hasOwn(images, k) ? images[k] : undefined)).find(Boolean);
    if (!data) {
      result.missing.push(source);
      continue;
    }
    const mediaType = sniffImage(data).mediaType;
    if (!mediaType) throw new Error(`Image "${source}" is not a PNG, JPEG, WebP or SVG file`);
    let dim = getDimensions(data, mediaType);
    try {
      if (mediaType === "image/svg+xml") {
        const svg = await loadSvg(data);
        dim = { widthPx: Math.max(1, Math.round(svg.width)), heightPx: Math.max(1, Math.round(svg.height)) };
        // LibreOffice and browsers draw SVG on their own.
        if (svg.unsupported.length && format !== "odt" && !("document" in globalThis)) result.warnings.push(`SVG image "${source}" is drawn without ${svg.unsupported.join(", ")}`);
      } else if (mediaType === "image/webp") checkWebp(data);
    } catch (e) {
      throw new Error(`Image "${source}" is damaged: ${(e as Error).message}`);
    }
    if (dim) sizes.set(id, { w: dim.widthPx * PX_UM, h: dim.heightPx * PX_UM });
    result.assets[id] = { id, mediaType, data };
    doc.assets[id] = {
      id, kind: "image", mediaType, storageKey: `assets/${id}`, sha256: await sha256Hex(data), byteLength: data.length,
      ...(dim ?? {}), alt: doc.assets[id]?.alt ?? "",
    };
  }
  const fit = (node: ImageBlockNode | InlineImageNode, room: number): void => {
    const natural = sizes.get(node.assetId);
    if (natural && !(node.widthUm && node.heightUm)) {
      const ratio = natural.h / natural.w;
      const w = node.widthUm ?? (node.heightUm ? node.heightUm / ratio : Math.min(natural.w, room));
      node.widthUm = w;
      node.heightUm ??= w * ratio;
    }
    if (!node.widthUm || !node.heightUm) return;
    const shrink = Math.min(1, room / node.widthUm);
    node.widthUm = Math.round(node.widthUm * shrink);
    node.heightUm = Math.round(node.heightUm * shrink);
  };
  const walk = (node: unknown, room: number): void => {
    if (Array.isArray(node)) node.forEach((n) => walk(n, room));
    else if (node && typeof node === "object") {
      const n = node as BlockNode | InlineImageNode;
      if (n.type === "image" || n.type === "inline-image") fit(n, room);
      else if (n.type === "columns") for (const c of n.columns) walk(c.blocks, (room * (c.widthPct ?? 100 / n.columns.length)) / 100 - COLUMN_PAD_UM);
      else Object.values(n).forEach((v) => walk(v, room));
    }
  };
  walk([doc.root.children, doc.footnotes, doc.page.headerFooter], doc.page.widthUm - doc.page.marginUm.left - doc.page.marginUm.right);
  return result;
}

/** Shows the alternative text where an image has no bytes. */
export function replaceMissingImages(doc: PortableDocument, missing: string[]): void {
  const ids = new Set(listImages(doc).filter((i) => missing.includes(i.source)).map((i) => i.id));
  const walk = (node: unknown): void => {
    if (Array.isArray(node)) {
      node.forEach((n: unknown, i) => {
        const img = n as ImageBlockNode;
        if (img?.type === "image" && ids.has(img.assetId)) {
          const p: BlockNode = { type: "paragraph", id: img.id, children: [{ type: "text", id: `${img.id}_alt`, text: img.alt ?? "", marks: { italic: true } }] };
          node[i] = p;
        } else walk(n);
      });
    } else if (node && typeof node === "object") Object.values(node).forEach(walk);
  };
  walk(doc.root.children);
}
