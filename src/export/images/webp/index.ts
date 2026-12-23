/** WebP decoder with no dependencies: lossy, lossless, transparency, and the first frame of animations. */
import { decodeVp8, vp8Size } from "./vp8.js";
import { decodeVp8l, decodeVp8lStream, vp8lSize } from "./vp8l.js";

export interface WebpImage {
  width: number;
  height: number;
  rgb: Uint8Array;
  /** Present when some pixel is not opaque. */
  alpha?: Uint8Array;
}

/** Above this the pixels alone would take over 300 MB. */
const MAX_PIXELS = 80_000_000;

interface Chunk { id: string; data: Uint8Array }

function readChunks(b: Uint8Array, start: number): Chunk[] {
  const out: Chunk[] = [];
  const view = new DataView(b.buffer, b.byteOffset, b.byteLength);
  for (let at = start; at + 8 <= b.length;) {
    const size = view.getUint32(at + 4, true);
    out.push({ id: String.fromCharCode(...b.subarray(at, at + 4)), data: b.subarray(at + 8, Math.min(b.length, at + 8 + size)) });
    at += 8 + size + (size & 1);
  }
  return out;
}

const u24 = (d: Uint8Array, at: number): number => d[at]! | (d[at + 1]! << 8) | (d[at + 2]! << 16);

/** Pixels already decoded, for as long as memory allows: an export asks for them more than once. */
const cache = new WeakMap<Uint8Array, WeakRef<WebpImage>>();

/** Throws when the file is damaged. */
export function decodeWebp(bytes: Uint8Array): WebpImage {
  const known = cache.get(bytes)?.deref();
  if (known) return known;
  const img = decode(bytes);
  cache.set(bytes, new WeakRef(img));
  return img;
}

function decode(bytes: Uint8Array): WebpImage {
  const chunks = readChunks(bytes, 12);
  const canvas = chunks.find((c) => c.id === "VP8X")?.data;
  const frame = chunks.find((c) => c.id === "ANMF")?.data;
  if (!frame || !canvas || frame.length < 16 || canvas.length < 10) return decodeFrame(chunks);
  return place(decodeFrame(readChunks(frame, 16)), u24(frame, 0) * 2, u24(frame, 3) * 2, u24(canvas, 4) + 1, u24(canvas, 7) + 1);
}

function checkSize({ width, height }: { width: number; height: number }): void {
  if (width * height > MAX_PIXELS) throw new Error(`the image is too large (${width}×${height})`);
}

function decodeFrame(chunks: Chunk[]): WebpImage {
  const lossless = chunks.find((c) => c.id === "VP8L")?.data;
  if (lossless) {
    checkSize(vp8lSize(lossless));
    const { width, height, argb } = decodeVp8l(lossless);
    const rgb = new Uint8Array(argb.length * 3);
    const alpha = new Uint8Array(argb.length);
    argb.forEach((p, i) => {
      rgb[i * 3] = p >>> 16;
      rgb[i * 3 + 1] = p >>> 8;
      rgb[i * 3 + 2] = p;
      alpha[i] = p >>> 24;
    });
    return withAlpha({ width, height, rgb }, alpha);
  }
  const lossy = chunks.find((c) => c.id === "VP8 ")?.data;
  if (!lossy) throw new Error("no image data");
  checkSize(vp8Size(lossy));
  const img = decodeVp8(lossy);
  const alph = chunks.find((c) => c.id === "ALPH")?.data;
  return alph?.length ? withAlpha(img, decodeAlpha(alph, img.width, img.height)) : img;
}

function withAlpha(img: WebpImage, alpha: Uint8Array): WebpImage {
  return alpha.some((a) => a < 255) ? { ...img, alpha } : img;
}

function decodeAlpha(d: Uint8Array, w: number, h: number): Uint8Array {
  const out = new Uint8Array(w * h);
  if ((d[0]! & 3) === 1) decodeVp8lStream(d, 1, w, h).forEach((p, i) => { out[i] = p >>> 8; });
  else out.set(d.subarray(1, 1 + w * h));
  const filter = (d[0]! >> 2) & 3;
  if (!filter) return out;
  for (let y = 0, i = 0; y < h; y++) {
    for (let x = 0; x < w; x++, i++) {
      const l = x ? out[i - 1]! : y ? out[i - w]! : 0;
      const t = y ? out[i - w]! : l;
      const p = filter === 1 || !y ? l : filter === 2 || !x ? t : Math.min(255, Math.max(0, l + t - out[i - w - 1]!));
      out[i] = out[i]! + p;
    }
  }
  return out;
}

/** Puts an animation frame on its canvas, transparent around it. */
function place(f: WebpImage, x: number, y: number, width: number, height: number): WebpImage {
  if (f.width === width && f.height === height) return f;
  checkSize({ width, height });
  if (x + f.width > width || y + f.height > height) throw new Error("the frame does not fit the canvas");
  const rgb = new Uint8Array(width * height * 3);
  const alpha = new Uint8Array(width * height);
  for (let r = 0; r < f.height; r++) {
    const to = (y + r) * width + x;
    const from = r * f.width;
    rgb.set(f.rgb.subarray(from * 3, (from + f.width) * 3), to * 3);
    if (f.alpha) alpha.set(f.alpha.subarray(from, from + f.width), to);
    else alpha.fill(255, to, to + f.width);
  }
  return { width, height, rgb, alpha };
}
