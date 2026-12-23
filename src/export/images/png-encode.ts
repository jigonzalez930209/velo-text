/**
 * Pixels → PNG. In `encodePngRgb`, IDAT uses uncompressed DEFLATE stored blocks
 * so encoding is deterministic and has no runtime dependencies.
 */
import { crc32 } from "../zip/crc32.js";

function adler32(data: Uint8Array): number {
  let a = 1;
  let b = 0;
  for (let i = 0; i < data.length; i++) {
    a += data[i]!;
    if (a >= 65521) a -= 65521;
    b += a;
    if (b >= 65521) b -= 65521;
  }
  return ((b << 16) | a) >>> 0;
}

function concat(parts: Uint8Array[]): Uint8Array {
  const total = parts.reduce((n, p) => n + p.length, 0);
  const out = new Uint8Array(total);
  let off = 0;
  for (const p of parts) {
    out.set(p, off);
    off += p.length;
  }
  return out;
}

/** zlib-wrapped uncompressed DEFLATE (CMF/FLG + stored blocks + Adler-32). */
export function zlibStore(raw: Uint8Array): Uint8Array {
  const parts: Uint8Array[] = [new Uint8Array([0x78, 0x01])];
  if (raw.length === 0) {
    parts.push(new Uint8Array([0x01, 0x00, 0x00, 0xff, 0xff]));
  } else {
    let off = 0;
    while (off < raw.length) {
      const n = Math.min(65535, raw.length - off);
      const last = off + n >= raw.length;
      const header = new Uint8Array(5);
      header[0] = last ? 0x01 : 0x00;
      header[1] = n & 0xff;
      header[2] = (n >> 8) & 0xff;
      const nlen = (~n) & 0xffff;
      header[3] = nlen & 0xff;
      header[4] = (nlen >> 8) & 0xff;
      parts.push(header, raw.subarray(off, off + n));
      off += n;
    }
  }
  const trail = new Uint8Array(4);
  new DataView(trail.buffer).setUint32(0, adler32(raw), false);
  parts.push(trail);
  return concat(parts);
}

function chunk(type: string, data: Uint8Array): Uint8Array {
  const out = new Uint8Array(12 + data.length);
  const view = new DataView(out.buffer);
  view.setUint32(0, data.length, false);
  out[4] = type.charCodeAt(0);
  out[5] = type.charCodeAt(1);
  out[6] = type.charCodeAt(2);
  out[7] = type.charCodeAt(3);
  out.set(data, 8);
  const crcSrc = out.subarray(4, 8 + data.length);
  view.setUint32(8 + data.length, crc32(crcSrc), false);
  return out;
}

/** zlib-wrapped DEFLATE from the platform (Node or browser), or uncompressed without one. */
async function zlibCompress(raw: Uint8Array): Promise<Uint8Array> {
  try {
    const zlib = await import("node:zlib");
    return new Uint8Array(zlib.deflateSync(raw));
  } catch {
    if (typeof CompressionStream === "undefined") return zlibStore(raw);
    const stream = new Blob([raw as BlobPart]).stream().pipeThrough(new CompressionStream("deflate"));
    return new Uint8Array(await new Response(stream).arrayBuffer());
  }
}

/** Row filters, the one that most often wins first so the others give up early. */
const FILTERS = [2, 4, 1, 3, 0];
const FIRST_ROW_FILTERS = [1, 0];

/**
 * Compresses pixels the PNG way: each row is stored as the difference with its
 * neighbors that looks smallest. PDF reads the same bytes with `/Predictor 15`.
 */
export function packPixels(px: Uint8Array, width: number, channels: number): Promise<Uint8Array> {
  const stride = width * channels;
  const height = stride ? px.length / stride : 0;
  const out = new Uint8Array(height * (stride + 1));
  const rows = Array.from({ length: 5 }, () => new Uint8Array(stride));
  for (let y = 0; y < height; y++) {
    const at = y * stride;
    let best = 0;
    let bestCost = Infinity;
    // A row equal to the one above is common in drawings: nothing beats all zeros.
    for (const f of y ? FILTERS : FIRST_ROW_FILTERS) {
      if (bestCost === 0) break;
      const row = rows[f]!;
      let cost = 0;
      for (let i = 0; i < stride && cost < bestCost; i++) {
        const l = i >= channels ? px[at + i - channels]! : 0;
        const t = y ? px[at + i - stride]! : 0;
        let p = 0;
        if (f === 1) p = l;
        else if (f === 2) p = t;
        else if (f === 3) p = (l + t) >> 1;
        else if (f === 4) {
          const tl = y && i >= channels ? px[at + i - stride - channels]! : 0;
          const a = Math.abs(t - tl);
          const b = Math.abs(l - tl);
          const c = Math.abs(l + t - 2 * tl);
          p = a <= b && a <= c ? l : b <= c ? t : tl;
        }
        const v = (px[at + i]! - p) & 255;
        row[i] = v;
        cost += v < 128 ? v : 256 - v;
      }
      if (cost < bestCost) { best = f; bestCost = cost; }
    }
    out[y * (stride + 1)] = best;
    out.set(rows[best]!, y * (stride + 1) + 1);
  }
  return zlibCompress(out);
}

const SIGNATURE = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

function pngFile(width: number, height: number, colorType: 2 | 6, idat: Uint8Array): Uint8Array {
  const ihdr = new Uint8Array(13);
  const v = new DataView(ihdr.buffer);
  v.setUint32(0, width, false);
  v.setUint32(4, height, false);
  ihdr[8] = 8;
  ihdr[9] = colorType;
  return concat([SIGNATURE, chunk("IHDR", ihdr), chunk("IDAT", idat), chunk("IEND", new Uint8Array(0))]);
}

/** Compressed PNG, with transparency when `alpha` is given. */
export async function encodePng(width: number, height: number, rgb: Uint8Array, alpha?: Uint8Array): Promise<Uint8Array> {
  if (!alpha) return pngFile(width, height, 2, await packPixels(rgb, width, 3));
  const rgba = new Uint8Array(width * height * 4);
  for (let i = 0, from = 0, to = 0; i < alpha.length; i++) {
    rgba[to++] = rgb[from++]!;
    rgba[to++] = rgb[from++]!;
    rgba[to++] = rgb[from++]!;
    rgba[to++] = alpha[i]!;
  }
  return pngFile(width, height, 6, await packPixels(rgba, width, 4));
}

export function encodePngRgb(rgb: Uint8Array, width: number, height: number): Uint8Array {
  const stride = width * 3;
  const raw = new Uint8Array(height * (1 + stride));
  for (let y = 0; y < height; y++) {
    const row = y * (1 + stride);
    raw[row] = 0;
    raw.set(rgb.subarray(y * stride, (y + 1) * stride), row + 1);
  }
  return pngFile(width, height, 2, zlibStore(raw));
}
