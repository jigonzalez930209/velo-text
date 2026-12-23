/** VP8 key frame decoder (lossy WebP), RFC 6386. Gives the same pixels as libwebp. */
import { AC_QUANT, COEFF_UPDATE_PROBS, DC_QUANT, DEFAULT_COEFF_PROBS, KF_BMODE_PROBS } from "./vp8-tables.js";

/** Arithmetic decoder, section 7. */
class BoolDecoder {
  private value = 0;
  private range = 255;
  /** Bits available in `value` below the top byte. */
  private bits = -8;

  constructor(private readonly buf: Uint8Array, private pos: number, private readonly end: number) {
    this.fill();
  }

  private fill(): void {
    while (this.bits < 0) {
      this.value = (this.value << 8) | (this.pos < this.end ? this.buf[this.pos]! : 0);
      this.pos++;
      this.bits += 8;
    }
  }

  bool(prob: number): number {
    const split = 1 + (((this.range - 1) * prob) >> 8);
    const big = split << this.bits;
    let bit = 0;
    if (this.value >= big) {
      this.value -= big;
      this.range -= split;
      bit = 1;
    } else this.range = split;
    if (this.range < 128) {
      const shift = Math.clz32(this.range) - 24;
      this.range <<= shift;
      this.bits -= shift;
      if (this.bits < 0) this.fill();
    }
    return bit;
  }

  literal(n: number): number {
    let v = 0;
    while (n--) v = (v << 1) | this.bool(128);
    return v;
  }

  /** Magnitude then sign. */
  signed(n: number): number {
    const v = this.literal(n);
    return this.bool(128) ? -v : v;
  }

  /** A signed value behind a presence flag; 0 when absent. */
  optional(n: number): number {
    return this.bool(128) ? this.signed(n) : 0;
  }
}

const DC = 0, TM = 1, VE = 2, HE = 3, LD = 4, RD = 5, VR = 6, VL = 7, HD = 8, HU = 9;
/** The luma mode that predicts the 16 subblocks one by one. */
const B_PRED = 10;
const BMODE_TREE = [-DC, 2, -TM, 4, -VE, 6, 8, 12, -HE, 10, -RD, -VR, -LD, 14, -VL, 16, -HD, -HU];
const ZIGZAG = [0, 1, 4, 8, 5, 2, 3, 6, 9, 12, 13, 10, 7, 11, 14, 15];
const BANDS = [0, 1, 2, 3, 6, 4, 5, 6, 6, 6, 6, 6, 6, 6, 6, 7, 0];
const CATEGORIES: ReadonlyArray<readonly [base: number, probs: readonly number[]]> = [
  [5, [159]], [7, [165, 145]], [11, [173, 148, 140]], [19, [176, 155, 140, 135]], [35, [180, 157, 141, 134, 130]],
  [67, [254, 254, 243, 230, 196, 177, 153, 140, 133, 130, 129]],
];

const clamp = (v: number, max: number): number => (v < 0 ? 0 : v > max ? max : v);

/** A plane with a one pixel border on the left and top (and 4 more on the right, for subblock prediction). */
interface Plane { data: Uint8Array; stride: number; origin: number }

function plane(w: number, h: number): Plane {
  const stride = w + 5;
  const data = new Uint8Array(stride * (h + 1));
  data.fill(127, 0, stride);
  for (let y = 1; y <= h; y++) data[y * stride] = 129;
  return { data, stride, origin: stride + 1 };
}

export interface YuvImage { y: Plane; u: Plane; v: Plane }

export function vp8Size(d: Uint8Array): { width: number; height: number } {
  if (d.length < 10 || d[0]! & 1 || d[3] !== 0x9d || d[4] !== 0x01 || d[5] !== 0x2a) throw new Error("not a VP8 key frame");
  return { width: (d[6]! | (d[7]! << 8)) & 0x3fff, height: (d[8]! | (d[9]! << 8)) & 0x3fff };
}

interface Quant { y1: [number, number]; y2: [number, number]; uv: [number, number] }

function decodeFrame(d: Uint8Array): YuvImage {
  const { width, height } = vp8Size(d);
  const firstSize = (d[0]! | (d[1]! << 8) | (d[2]! << 16)) >> 5;
  if (10 + firstSize > d.length) throw new Error("truncated VP8 data");
  const hd = new BoolDecoder(d, 10, 10 + firstSize);
  hd.literal(2); // color space, clamping type

  // Segments
  const segmented = hd.bool(128);
  let updateMap = 0;
  let absolute = 0;
  const segQuant = [0, 0, 0, 0];
  const segLevel = [0, 0, 0, 0];
  const segProbs = [255, 255, 255];
  if (segmented) {
    updateMap = hd.bool(128);
    if (hd.bool(128)) {
      absolute = hd.bool(128);
      for (let i = 0; i < 4; i++) segQuant[i] = hd.optional(7);
      for (let i = 0; i < 4; i++) segLevel[i] = hd.optional(6);
    }
    if (updateMap) for (let i = 0; i < 3; i++) if (hd.bool(128)) segProbs[i] = hd.literal(8);
  }

  // Loop filter
  const simple = hd.bool(128);
  const level = hd.literal(6);
  const sharpness = hd.literal(3);
  const refDelta = [0, 0, 0, 0];
  const modeDelta = [0, 0, 0, 0];
  const useDelta = hd.bool(128);
  if (useDelta && hd.bool(128)) {
    for (let i = 0; i < 4; i++) if (hd.bool(128)) refDelta[i] = hd.signed(6);
    for (let i = 0; i < 4; i++) if (hd.bool(128)) modeDelta[i] = hd.signed(6);
  }

  // Coefficient partitions: sizes first (3 bytes each, the last one is implicit)
  const partitions: BoolDecoder[] = [];
  const count = 1 << hd.literal(2);
  let at = 10 + firstSize + 3 * (count - 1);
  for (let i = 0; i < count; i++) {
    const s = 10 + firstSize + 3 * i;
    const size = i < count - 1 ? d[s]! | (d[s + 1]! << 8) | (d[s + 2]! << 16) : d.length - at;
    partitions.push(new BoolDecoder(d, at, Math.min(d.length, at + size)));
    at += size;
  }

  // Quantizers
  const q0 = hd.literal(7);
  const [y1dc, y2dc, y2ac, uvdc, uvac] = [0, 0, 0, 0, 0].map(() => hd.optional(4)) as [number, number, number, number, number];
  const quants: Quant[] = segQuant.map((sq) => {
    const q = segmented ? (absolute ? sq : q0 + sq) : q0;
    const dc = (delta: number, max = 127): number => DC_QUANT[clamp(q + delta, max)]!;
    const ac = (delta: number): number => AC_QUANT[clamp(q + delta, 127)]!;
    return { y1: [dc(y1dc), ac(0)], y2: [dc(y2dc) * 2, Math.max(8, Math.trunc((ac(y2ac) * 155) / 100))], uv: [dc(uvdc, 117), ac(uvac)] };
  });
  hd.bool(128); // refresh entropy: only matters to later frames
  const probs = Uint8Array.from(DEFAULT_COEFF_PROBS);
  for (let i = 0; i < probs.length; i++) if (hd.bool(COEFF_UPDATE_PROBS[i]!)) probs[i] = hd.literal(8);
  const skipProb = hd.bool(128) ? hd.literal(8) : -1;

  const mbw = (width + 15) >> 4;
  const mbh = (height + 15) >> 4;
  const img: YuvImage = { y: plane(mbw * 16, mbh * 16), u: plane(mbw * 8, mbh * 8), v: plane(mbw * 8, mbh * 8) };
  const aboveModes = new Uint8Array(mbw * 4);
  // "Had coefficients" flags of the blocks above and to the left: 4 Y, 2 U, 2 V, 1 Y2.
  const above = new Uint8Array(mbw * 9);
  const left = new Uint8Array(9);
  const coeffs = new Int16Array(25 * 16);
  const modes = new Uint8Array(16);
  const filters: Array<{ level: number; inner: boolean }> = [];

  for (let my = 0; my < mbh; my++) {
    const tokens = partitions[my & (count - 1)]!;
    const leftModes = new Uint8Array(4);
    left.fill(0);
    for (let mx = 0; mx < mbw; mx++) {
      const segment = updateMap ? (hd.bool(segProbs[0]!) ? 2 + hd.bool(segProbs[2]!) : hd.bool(segProbs[1]!)) : 0;
      let skip = skipProb >= 0 ? hd.bool(skipProb) === 1 : false;
      let ymode = B_PRED;
      if (hd.bool(145)) ymode = hd.bool(156) ? (hd.bool(128) ? TM : HE) : hd.bool(163) ? VE : DC;
      if (ymode === B_PRED) {
        for (let i = 0; i < 16; i++) {
          const p = (aboveModes[mx * 4 + (i & 3)]! * 10 + leftModes[i >> 2]!) * 9;
          let n = 0;
          do n = BMODE_TREE[n + hd.bool(KF_BMODE_PROBS[p + (n >> 1)]!)]!; while (n > 0);
          modes[i] = -n;
          aboveModes[mx * 4 + (i & 3)] = leftModes[i >> 2] = -n;
        }
      } else {
        aboveModes.fill(ymode, mx * 4, mx * 4 + 4);
        leftModes.fill(ymode);
      }
      const uvmode = hd.bool(142) ? (hd.bool(114) ? (hd.bool(183) ? TM : HE) : VE) : DC;

      const up = above.subarray(mx * 9, mx * 9 + 9);
      if (skip) {
        const y2 = [left[8]!, up[8]!];
        left.fill(0);
        up.fill(0);
        // Without a Y2 block of its own, the macroblock leaves that context alone.
        if (ymode === B_PRED) [left[8], up[8]] = y2 as [number, number];
      } else {
        coeffs.fill(0);
        skip = !readResidue(tokens, probs, quants[segment]!, ymode !== B_PRED, coeffs, up, left);
      }
      reconstruct(img, mx, my, mbw, ymode, modes, uvmode, skip ? null : coeffs);

      let lv = segmented ? (absolute ? segLevel[segment]! : level + segLevel[segment]!) : level;
      if (useDelta) lv += refDelta[0]! + (ymode === B_PRED ? modeDelta[0]! : 0);
      filters.push({ level: clamp(lv, 63), inner: !skip || ymode === B_PRED });
    }
  }
  if (level > 0) loopFilter(img, mbw, mbh, filters, simple === 1, sharpness);
  return img;
}

/** Reads the coefficients of a macroblock, already dequantized. False when there are none. */
function readResidue(d: BoolDecoder, probs: Uint8Array, q: Quant, hasY2: boolean, out: Int16Array, up: Uint8Array, left: Uint8Array): boolean {
  let any = false;
  let first = 0;
  let type = 3;
  if (hasY2) {
    const n = readBlock(d, probs, 1, up[8]! + left[8]!, 0, q.y2, out, 384);
    up[8] = left[8] = n > 0 ? 1 : 0;
    if (n > 0) inverseWht(out);
    first = 1;
    type = 0;
  }
  const block = (i: number, a: number, l: number, plane: number, from: number, quant: [number, number]): void => {
    const n = readBlock(d, probs, plane, up[a]! + left[l]!, from, quant, out, i * 16);
    up[a] = left[l] = n > from ? 1 : 0;
    if (n > 1 || out[i * 16] !== 0) any = true;
  };
  for (let i = 0; i < 16; i++) block(i, i & 3, i >> 2, type, first, q.y1);
  for (let i = 16; i < 24; i++) {
    const c = i < 20 ? 4 : 6;
    block(i, c + (i & 1), c + ((i >> 1) & 1), 2, 0, q.uv);
  }
  return any;
}

/** Section 13. Returns the position after the last coefficient. */
function readBlock(d: BoolDecoder, probs: Uint8Array, plane: number, ctx: number, n: number, q: [number, number], out: Int16Array, at: number): number {
  let p = (plane * 24 + BANDS[n]! * 3 + ctx) * 11;
  while (n < 16) {
    if (!d.bool(probs[p]!)) return n;
    while (!d.bool(probs[p + 1]!)) {
      if (++n === 16) return 16;
      p = (plane * 24 + BANDS[n]! * 3) * 11;
    }
    let v: number;
    if (!d.bool(probs[p + 2]!)) v = 1;
    else if (!d.bool(probs[p + 3]!)) v = !d.bool(probs[p + 4]!) ? 2 : 3 + d.bool(probs[p + 5]!);
    else {
      const cat = !d.bool(probs[p + 6]!) ? d.bool(probs[p + 7]!) : d.bool(probs[p + 8]!) ? 4 + d.bool(probs[p + 10]!) : 2 + d.bool(probs[p + 9]!);
      const [base, extra] = CATEGORIES[cat]!;
      v = 0;
      for (const e of extra) v = v + v + d.bool(e);
      v += base;
    }
    out[at + ZIGZAG[n]!] = (d.bool(128) ? -v : v) * q[n > 0 ? 1 : 0]!;
    n++;
    p = (plane * 24 + BANDS[n]! * 3 + (v > 1 ? 2 : 1)) * 11;
  }
  return 16;
}

/** Section 14.3: the 25th block holds the DC of the 16 luma blocks. */
function inverseWht(c: Int16Array): void {
  const t = new Int32Array(16);
  for (let i = 0; i < 4; i++) {
    const [a, b, e, f] = [c[384 + i]!, c[388 + i]!, c[392 + i]!, c[396 + i]!];
    const a1 = a + f, b1 = b + e, c1 = b - e, d1 = a - f;
    t[i] = a1 + b1; t[4 + i] = c1 + d1; t[8 + i] = a1 - b1; t[12 + i] = d1 - c1;
  }
  for (let i = 0; i < 4; i++) {
    const r = i * 4;
    const a1 = t[r]! + t[r + 3]!, b1 = t[r + 1]! + t[r + 2]!, c1 = t[r + 1]! - t[r + 2]!, d1 = t[r]! - t[r + 3]!;
    c[r * 16] = (a1 + b1 + 3) >> 3;
    c[(r + 1) * 16] = (c1 + d1 + 3) >> 3;
    c[(r + 2) * 16] = (a1 - b1 + 3) >> 3;
    c[(r + 3) * 16] = (d1 - c1 + 3) >> 3;
  }
}

const mulSin = (v: number): number => (v * 35468) >> 16;
const mulCos = (v: number): number => v + ((v * 20091) >> 16);
const idct = new Int32Array(16);

/** Section 14.4: adds the residue of one 4x4 block to its prediction. */
function addResidue(p: Plane, at: number, c: Int16Array, o: number): void {
  let any = 0;
  for (let i = 0; i < 16; i++) any |= c[o + i]!;
  if (!any) return;
  const { data, stride } = p;
  for (let i = 0; i < 4; i++) {
    const [i0, i4, i8, i12] = [c[o + i]!, c[o + 4 + i]!, c[o + 8 + i]!, c[o + 12 + i]!];
    const a = i0 + i8, b = i0 - i8, e = mulSin(i4) - mulCos(i12), f = mulCos(i4) + mulSin(i12);
    idct[i] = a + f; idct[12 + i] = a - f; idct[4 + i] = b + e; idct[8 + i] = b - e;
  }
  for (let y = 0; y < 4; y++) {
    const [i0, i1, i2, i3] = [idct[y * 4]!, idct[y * 4 + 1]!, idct[y * 4 + 2]!, idct[y * 4 + 3]!];
    const a = i0 + i2 + 4, b = i0 - i2 + 4, e = mulSin(i1) - mulCos(i3), f = mulCos(i1) + mulSin(i3);
    const r = at + y * stride;
    data[r] = clamp(data[r]! + ((a + f) >> 3), 255);
    data[r + 1] = clamp(data[r + 1]! + ((b + e) >> 3), 255);
    data[r + 2] = clamp(data[r + 2]! + ((b - e) >> 3), 255);
    data[r + 3] = clamp(data[r + 3]! + ((a - f) >> 3), 255);
  }
}

function reconstruct(img: YuvImage, mx: number, my: number, mbw: number, ymode: number, modes: Uint8Array, uvmode: number, c: Int16Array | null): void {
  const { y } = img;
  const at = y.origin + my * 16 * y.stride + mx * 16;
  if (ymode === B_PRED) {
    // The four pixels up and to the right of the macroblock serve its whole right column.
    const row = at - y.stride;
    const right = new Uint8Array(4);
    if (my > 0 && mx === mbw - 1) right.fill(y.data[row + 15]!);
    else right.set(y.data.subarray(row + 16, row + 20));
    for (let i = 0; i < 16; i++) {
      const b = at + (i >> 2) * 4 * y.stride + (i & 3) * 4;
      predict4(y, b, modes[i]!, (i & 3) === 3 ? right : null);
      if (c) addResidue(y, b, c, i * 16);
    }
  } else {
    predictBlock(y, at, 16, ymode, mx, my);
    if (c) for (let i = 0; i < 16; i++) addResidue(y, at + (i >> 2) * 4 * y.stride + (i & 3) * 4, c, i * 16);
  }
  for (const [p, first] of [[img.u, 16], [img.v, 20]] as const) {
    const o = p.origin + my * 8 * p.stride + mx * 8;
    predictBlock(p, o, 8, uvmode, mx, my);
    if (c) for (let i = 0; i < 4; i++) addResidue(p, o + (i >> 1) * 4 * p.stride + (i & 1) * 4, c, (first + i) * 16);
  }
}

/** Sections 12.2 and 12.3: whole block prediction. */
function predictBlock(p: Plane, at: number, size: number, mode: number, mx: number, my: number): void {
  const { data, stride } = p;
  const top = at - stride;
  if (mode === DC) {
    let sum = 0, n = 0;
    if (my > 0) { for (let i = 0; i < size; i++) sum += data[top + i]!; n += size; }
    if (mx > 0) { for (let i = 0; i < size; i++) sum += data[at + i * stride - 1]!; n += size; }
    const v = n ? Math.floor((sum + (n >> 1)) / n) : 128;
    for (let r = 0; r < size; r++) data.fill(v, at + r * stride, at + r * stride + size);
    return;
  }
  // The corner is 127 on the first row and 129 on the first column.
  const corner = my > 0 && mx === 0 ? 129 : data[top - 1]!;
  for (let r = 0; r < size; r++) {
    const row = at + r * stride;
    const l = data[row - 1]!;
    if (mode === VE) data.copyWithin(row, top, top + size);
    else if (mode === HE) data.fill(l, row, row + size);
    else for (let i = 0; i < size; i++) data[row + i] = clamp(l + data[top + i]! - corner, 255);
  }
}

const edge = new Uint8Array(13);

/** Section 12.3: subblock prediction. `edge` runs from the bottom left pixel, through the corner (4), to the top right. */
function predict4(p: Plane, at: number, mode: number, right: Uint8Array | null): void {
  const { data, stride: s } = p;
  const top = at - s;
  for (let i = 0; i < 4; i++) edge[3 - i] = data[at + i * s - 1]!;
  for (let i = 0; i < 9; i++) edge[4 + i] = data[top - 1 + i]!;
  if (right) edge.set(right, 9);
  const E = edge;
  const avg3 = (i: number): number => (E[i - 1]! + 2 * E[i]! + E[i + 1]! + 2) >> 2;
  const avg2 = (i: number): number => (E[i]! + E[i + 1]! + 1) >> 1;
  const set = (v: number, ...xy: number[]): void => {
    for (const n of xy) data[at + (n >> 2) * s + (n & 3)] = v;
  };
  switch (mode) {
    case DC: {
      let v = 4;
      for (let i = 0; i < 4; i++) v += E[i]! + E[5 + i]!;
      for (let r = 0; r < 4; r++) data.fill(v >> 3, at + r * s, at + r * s + 4);
      break;
    }
    case TM:
      for (let r = 0; r < 4; r++) for (let c = 0; c < 4; c++) data[at + r * s + c] = clamp(E[3 - r]! + E[5 + c]! - E[4]!, 255);
      break;
    case VE:
      for (let c = 0; c < 4; c++) set(avg3(5 + c), c, 4 + c, 8 + c, 12 + c);
      break;
    case HE:
      for (let r = 0; r < 4; r++) data.fill(r < 3 ? avg3(3 - r) : (E[1]! + 3 * E[0]! + 2) >> 2, at + r * s, at + r * s + 4);
      break;
    case LD:
      set(avg3(6), 0); set(avg3(7), 1, 4); set(avg3(8), 2, 5, 8); set(avg3(9), 3, 6, 9, 12);
      set(avg3(10), 7, 10, 13); set(avg3(11), 11, 14); set((E[11]! + 3 * E[12]! + 2) >> 2, 15);
      break;
    case RD:
      set(avg3(1), 12); set(avg3(2), 13, 8); set(avg3(3), 14, 9, 4); set(avg3(4), 15, 10, 5, 0);
      set(avg3(5), 11, 6, 1); set(avg3(6), 7, 2); set(avg3(7), 3);
      break;
    case VR:
      set(avg3(2), 12); set(avg3(3), 8); set(avg3(4), 13, 4); set(avg2(4), 9, 0); set(avg3(5), 14, 5);
      set(avg2(5), 10, 1); set(avg3(6), 15, 6); set(avg2(6), 11, 2); set(avg3(7), 7); set(avg2(7), 3);
      break;
    case VL:
      set(avg2(5), 0); set(avg3(6), 4); set(avg2(6), 8, 1); set(avg3(7), 5, 12); set(avg2(7), 9, 2);
      set(avg3(8), 13, 6); set(avg2(8), 10, 3); set(avg3(9), 14, 7); set(avg3(10), 11); set(avg3(11), 15);
      break;
    case HD:
      set(avg2(0), 12); set(avg3(1), 13); set(avg2(1), 8, 14); set(avg3(2), 9, 15); set(avg2(2), 10, 4);
      set(avg3(3), 11, 5); set(avg2(3), 6, 0); set(avg3(4), 7, 1); set(avg3(5), 2); set(avg3(6), 3);
      break;
    case HU:
      set(avg2(2), 0); set(avg3(2), 1); set(avg2(1), 2, 4); set(avg3(1), 3, 5); set(avg2(0), 6, 8);
      set((E[1]! + 3 * E[0]! + 2) >> 2, 7, 9); set(E[0]!, 10, 11, 12, 13, 14, 15);
      break;
  }
}

const s8 = (v: number): number => (v < -128 ? -128 : v > 127 ? 127 : v);

/** Section 15. Runs over the finished frame, since prediction uses unfiltered pixels. */
function loopFilter(img: YuvImage, mbw: number, mbh: number, mbs: Array<{ level: number; inner: boolean }>, simple: boolean, sharpness: number): void {
  const planes: Array<[Plane, number]> = simple ? [[img.y, 16]] : [[img.y, 16], [img.u, 8], [img.v, 8]];
  for (let my = 0; my < mbh; my++) {
    for (let mx = 0; mx < mbw; mx++) {
      const { level, inner } = mbs[my * mbw + mx]!;
      if (!level) continue;
      let interior = level;
      if (sharpness) interior = Math.min(interior >> (sharpness > 4 ? 2 : 1), 9 - sharpness);
      interior = Math.max(1, interior);
      const hev = level >= 40 ? 2 : level >= 15 ? 1 : 0;
      const mbLimit = (level + 2) * 2 + interior;
      const subLimit = level * 2 + interior;
      for (const [p, size] of planes) {
        const at = p.origin + my * size * p.stride + mx * size;
        const run = (from: number, across: number, along: number, limit: number, mb: boolean): void => {
          for (let i = 0; i < size; i++) filterEdge(p.data, from + i * along, across, limit, simple ? -1 : interior, hev, mb);
        };
        if (mx > 0) run(at, 1, p.stride, mbLimit, true);
        if (inner) for (let x = 4; x < size; x += 4) run(at + x, 1, p.stride, subLimit, false);
        if (my > 0) run(at, p.stride, 1, mbLimit, true);
        if (inner) for (let y = 4; y < size; y += 4) run(at + y * p.stride, p.stride, 1, subLimit, false);
      }
    }
  }
}

/** One pixel position of an edge; `s` steps across it. `interior` is -1 for the simple filter. */
function filterEdge(d: Uint8Array, at: number, s: number, limit: number, interior: number, hevLimit: number, mb: boolean): void {
  const p1 = d[at - 2 * s]!, p0 = d[at - s]!, q0 = d[at]!, q1 = d[at + s]!;
  if (Math.abs(p0 - q0) * 2 + (Math.abs(p1 - q1) >> 1) > limit) return;
  let hev = true;
  if (interior >= 0) {
    const p3 = d[at - 4 * s]!, p2 = d[at - 3 * s]!, q2 = d[at + 2 * s]!, q3 = d[at + 3 * s]!;
    if (Math.abs(p3 - p2) > interior || Math.abs(p2 - p1) > interior || Math.abs(p1 - p0) > interior
      || Math.abs(q3 - q2) > interior || Math.abs(q2 - q1) > interior || Math.abs(q1 - q0) > interior) return;
    hev = Math.abs(p1 - p0) > hevLimit || Math.abs(q1 - q0) > hevLimit;
    if (mb && !hev) {
      const w = s8(s8(p1 - q1) + 3 * (q0 - p0));
      const move = (k: number, p: number, q: number, o: number): void => {
        const a = (k * w + 63) >> 7;
        d[at - (o + 1) * s] = s8(p - 128 + a) + 128;
        d[at + o * s] = s8(q - 128 - a) + 128;
      };
      move(27, p0, q0, 0);
      move(18, p1, q1, 1);
      move(9, p2, q2, 2);
      return;
    }
  }
  const a = s8((hev ? s8(p1 - q1) : 0) + 3 * (q0 - p0));
  const f = s8(a + 4) >> 3;
  d[at] = s8(q0 - 128 - f) + 128;
  d[at - s] = s8(p0 - 128 + (s8(a + 3) >> 3)) + 128;
  if (!hev) {
    const h = (f + 1) >> 1;
    d[at + s] = s8(q1 - 128 - h) + 128;
    d[at - 2 * s] = s8(p1 - 128 + h) + 128;
  }
}

const clip6 = (v: number): number => (v < 0 ? 0 : v > 16383 ? 255 : v >> 6);

/** Decodes a VP8 key frame to RGB, smoothing the half resolution colors like libwebp does. */
export function decodeVp8(d: Uint8Array): { width: number; height: number; rgb: Uint8Array } {
  const { width, height } = vp8Size(d);
  if (!width || !height) throw new Error("empty VP8 image");
  const { y, u, v } = decodeFrame(d);
  const rgb = new Uint8Array(width * height * 3);
  const line = [new Uint8Array(width + 2), new Uint8Array(width + 2)] as const;
  const lastRow = (height + 1) >> 1;
  for (let r = 0; r < height; r++) {
    // Each row blends its own color row (3/4) with the nearest neighbor (1/4).
    const near = r >> 1;
    const far = clamp(r & 1 ? near + 1 : near - 1, lastRow - 1);
    [u, v].forEach((p, k) => {
      const a = p.origin + near * p.stride;
      const b = p.origin + far * p.stride;
      const out = line[k]!;
      out[0] = (3 * p.data[a]! + p.data[b]! + 2) >> 2;
      const pairs = (width - 1) >> 1;
      for (let x = 1; x <= pairs; x++) {
        const nl = p.data[a + x - 1]!, n = p.data[a + x]!, fl = p.data[b + x - 1]!, f = p.data[b + x]!;
        const sum = nl + n + fl + f + 8;
        out[2 * x - 1] = (((sum + 2 * (n + fl)) >> 3) + nl) >> 1;
        out[2 * x] = (((sum + 2 * (nl + f)) >> 3) + n) >> 1;
      }
      if (!(width & 1)) out[width - 1] = (3 * p.data[a + pairs]! + p.data[b + pairs]! + 2) >> 2;
    });
    const yr = y.origin + r * y.stride;
    for (let x = 0, o = r * width * 3; x < width; x++, o += 3) {
      const l = (y.data[yr + x]! * 19077) >> 8;
      const cu = line[0][x]!, cv = line[1][x]!;
      rgb[o] = clip6(l + ((cv * 26149) >> 8) - 14234);
      rgb[o + 1] = clip6(l - ((cu * 6419) >> 8) - ((cv * 13320) >> 8) + 8708);
      rgb[o + 2] = clip6(l + ((cu * 33050) >> 8) - 17685);
    }
  }
  return { width, height, rgb };
}
