import { cmapGlyph, s16, tableOffset, u16, u32 } from "./ttf-metrics.js";

/** A contour as on-curve and control points of quadratic curves, in font units, y up. */
export interface ContourPoint { x: number; y: number; on: boolean }

/** The outline of a character; null when the font does not have it. */
export function glyphOutline(buf: Uint8Array, codePoint: number): ContourPoint[][] | null {
  const gid = cmapGlyph(buf, codePoint);
  return gid ? contours(buf, gid, 0) : null;
}

function contours(buf: Uint8Array, gid: number, depth: number): ContourPoint[][] {
  const glyf = tableOffset(buf, "glyf");
  const loca = tableOffset(buf, "loca");
  if (glyf < 0 || loca < 0 || depth > 5) return [];
  const long = u16(buf, tableOffset(buf, "head") + 50) === 1;
  const offset = (i: number): number => (long ? u32(buf, loca + i * 4) : u16(buf, loca + i * 2) * 2);
  if (offset(gid) === offset(gid + 1)) return [];
  let p = glyf + offset(gid);
  const count = s16(buf, p);
  p += 10;
  return count < 0 ? composite(buf, p, depth) : simple(buf, p, count);
}

function simple(buf: Uint8Array, p: number, count: number): ContourPoint[][] {
  const ends = Array.from({ length: count }, (_, i) => u16(buf, p + i * 2));
  const total = count ? ends[count - 1]! + 1 : 0;
  p += count * 2;
  p += 2 + u16(buf, p); // hinting
  const flags: number[] = [];
  while (flags.length < total) {
    const f = buf[p++]!;
    flags.push(f);
    if (f & 8) for (let n = buf[p++]!; n > 0; n--) flags.push(f);
  }
  const axis = (short: number, same: number): number[] => {
    let v = 0;
    return flags.slice(0, total).map((f) => {
      if (f & short) v += f & same ? buf[p++]! : -buf[p++]!;
      else if (!(f & same)) { v += s16(buf, p); p += 2; }
      return v;
    });
  };
  const xs = axis(2, 16);
  const ys = axis(4, 32);
  return ends.map((end, i) => {
    const start = i ? ends[i - 1]! + 1 : 0;
    return Array.from({ length: end - start + 1 }, (_, k) => ({ x: xs[start + k]!, y: ys[start + k]!, on: (flags[start + k]! & 1) === 1 }));
  });
}

function composite(buf: Uint8Array, p: number, depth: number): ContourPoint[][] {
  const out: ContourPoint[][] = [];
  const f2 = (at: number): number => s16(buf, at) / 16384;
  for (let flags = 32; flags & 32;) {
    flags = u16(buf, p);
    const gid = u16(buf, p + 2);
    p += 4;
    let dx = 0, dy = 0;
    const words = flags & 1;
    if (flags & 2) {
      dx = words ? s16(buf, p) : (buf[p]! << 24) >> 24;
      dy = words ? s16(buf, p + 2) : (buf[p + 1]! << 24) >> 24;
    }
    p += words ? 4 : 2;
    let [a, b, c, d] = [1, 0, 0, 1];
    if (flags & 8) { a = d = f2(p); p += 2; }
    else if (flags & 64) { a = f2(p); d = f2(p + 2); p += 4; }
    else if (flags & 128) { a = f2(p); b = f2(p + 2); c = f2(p + 4); d = f2(p + 6); p += 8; }
    for (const contour of contours(buf, gid, depth + 1)) {
      out.push(contour.map(({ x, y, on }) => ({ x: a * x + c * y + dx, y: b * x + d * y + dy, on })));
    }
  }
  return out;
}
