/** VP8L decoder (lossless WebP, also used for the transparency of lossy files), RFC 9649 section 3. */

class BitReader {
  private pos: number;
  private bits = 0;
  private count = 0;

  constructor(private readonly buf: Uint8Array, start: number) {
    this.pos = start;
  }

  /** Makes at least 16 bits available (zeros past the end, up to a limit). */
  private fill(): void {
    while (this.count <= 16) {
      if (this.pos > this.buf.length + 8) throw new Error("truncated VP8L data");
      this.bits |= (this.buf[this.pos] ?? 0) << this.count;
      this.pos++;
      this.count += 8;
    }
  }

  read(n: number): number {
    if (n > 16) return this.read(16) + this.read(n - 16) * 65536;
    this.fill();
    const v = this.bits & ((1 << n) - 1);
    this.skip(n);
    return v;
  }

  peek(): number {
    this.fill();
    return this.bits;
  }

  skip(n: number): void {
    this.bits >>>= n;
    this.count -= n;
  }
}

const FAST_BITS = 8;

/** Canonical prefix code: a table for the short codes, a search by length for the rest. */
class PrefixCode {
  private readonly fast = new Int32Array(1 << FAST_BITS).fill(-1);
  private readonly counts = new Uint16Array(16);
  private readonly symbols: Uint16Array;
  /** The only symbol, which takes no bits; -1 otherwise. */
  private readonly single: number = -1;

  constructor(lengths: Uint8Array) {
    let used = 0;
    let last = 0;
    lengths.forEach((l, s) => {
      if (l) { this.counts[l]!++; used++; last = s; }
    });
    this.symbols = new Uint16Array(used);
    if (used <= 1) {
      this.single = last;
      return;
    }
    const offsets = new Uint16Array(16);
    const next = new Uint16Array(16);
    let code = 0;
    for (let l = 1; l < 16; l++) {
      offsets[l] = offsets[l - 1]! + this.counts[l - 1]!;
      code = (code + this.counts[l - 1]!) << 1;
      next[l] = code;
    }
    if (next[15]! + this.counts[15]! !== 1 << 15) throw new Error("invalid prefix code");
    lengths.forEach((l, s) => {
      if (!l) return;
      this.symbols[offsets[l]!++] = s;
      const c = next[l]!++;
      if (l > FAST_BITS) return;
      let rev = 0;
      for (let i = 0; i < l; i++) rev |= ((c >> i) & 1) << (l - 1 - i);
      for (let i = rev; i < 1 << FAST_BITS; i += 1 << l) this.fast[i] = (s << 4) | l;
    });
  }

  read(r: BitReader): number {
    if (this.single >= 0) return this.single;
    const bits = r.peek();
    const hit = this.fast[bits & ((1 << FAST_BITS) - 1)]!;
    if (hit >= 0) {
      r.skip(hit & 15);
      return hit >> 4;
    }
    let code = 0, first = 0, index = 0;
    for (let l = 1; l < 16; l++) {
      code |= (bits >> (l - 1)) & 1;
      const n = this.counts[l]!;
      if (code - first < n) {
        r.skip(l);
        return this.symbols[index + code - first]!;
      }
      index += n;
      first = (first + n) << 1;
      code <<= 1;
    }
    throw new Error("invalid prefix code");
  }
}

const LENGTH_ORDER = [17, 18, 0, 1, 2, 3, 4, 5, 16, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15];

function readPrefixCode(r: BitReader, alphabet: number): PrefixCode {
  const lengths = new Uint8Array(alphabet);
  if (r.read(1)) {
    const two = r.read(1);
    const first = r.read(r.read(1) ? 8 : 1);
    lengths[first] = 1;
    if (two) lengths[r.read(8)] = 1;
    return new PrefixCode(lengths);
  }
  const meta = new Uint8Array(19);
  const n = 4 + r.read(4);
  for (let i = 0; i < n; i++) meta[LENGTH_ORDER[i]!] = r.read(3);
  const code = new PrefixCode(meta);
  let left = r.read(1) ? 2 + r.read(2 + 2 * r.read(3)) : alphabet;
  let previous = 8;
  for (let i = 0; i < alphabet && left > 0; left--) {
    const s = code.read(r);
    if (s < 16) {
      lengths[i++] = s;
      if (s) previous = s;
      continue;
    }
    const repeat = s === 16 ? 3 + r.read(2) : s === 17 ? 3 + r.read(3) : 11 + r.read(7);
    if (i + repeat > alphabet) throw new Error("invalid code lengths");
    lengths.fill(s === 16 ? previous : 0, i, i + repeat);
    i += repeat;
  }
  return new PrefixCode(lengths);
}

/** Offsets of the 120 nearest pixels, as [x, y] pairs. */
const NEAR = [
  0, 1, 1, 0, 1, 1, -1, 1, 0, 2, 2, 0, 1, 2, -1, 2, 2, 1, -2, 1, 2, 2, -2, 2, 0, 3, 3, 0, 1, 3, -1, 3, 3, 1, -3, 1, 2, 3, -2, 3, 3, 2,
  -3, 2, 0, 4, 4, 0, 1, 4, -1, 4, 4, 1, -4, 1, 3, 3, -3, 3, 2, 4, -2, 4, 4, 2, -4, 2, 0, 5, 3, 4, -3, 4, 4, 3, -4, 3, 5, 0, 1, 5, -1, 5,
  5, 1, -5, 1, 2, 5, -2, 5, 5, 2, -5, 2, 4, 4, -4, 4, 3, 5, -3, 5, 5, 3, -5, 3, 0, 6, 6, 0, 1, 6, -1, 6, 6, 1, -6, 1, 2, 6, -2, 6, 6, 2,
  -6, 2, 4, 5, -4, 5, 5, 4, -5, 4, 3, 6, -3, 6, 6, 3, -6, 3, 0, 7, 7, 0, 1, 7, -1, 7, 5, 5, -5, 5, 7, 1, -7, 1, 4, 6, -4, 6, 6, 4, -6, 4,
  2, 7, -2, 7, 7, 2, -7, 2, 3, 7, -3, 7, 7, 3, -7, 3, 5, 6, -5, 6, 6, 5, -6, 5, 8, 0, 4, 7, -4, 7, 7, 4, -7, 4, 8, 1, 8, 2, 6, 6, -6, 6,
  8, 3, 5, 7, -5, 7, 7, 5, -7, 5, 8, 4, 6, 7, -6, 7, 7, 6, -7, 6, 8, 5, 7, 7, -7, 7, 8, 6, 8, 7,
];

function readExtra(r: BitReader, prefix: number): number {
  if (prefix < 4) return prefix + 1;
  const extra = (prefix - 2) >> 1;
  return ((2 + (prefix & 1)) << extra) + r.read(extra) + 1;
}

const blocks = (size: number, bits: number): number => (size + (1 << bits) - 1) >> bits;

/** An entropy coded image, as ARGB pixels. Only the main one may switch codes by block. */
function readPixels(r: BitReader, width: number, height: number, main: boolean): Uint32Array {
  const cacheBits = r.read(1) ? r.read(4) : 0;
  if (cacheBits > 11) throw new Error("invalid color cache");
  const cache = new Uint32Array(cacheBits ? 1 << cacheBits : 0);
  let codeBits = 0;
  let codeMap: Uint32Array | null = null;
  let groupCount = 1;
  if (main && r.read(1)) {
    codeBits = r.read(3) + 2;
    codeMap = readPixels(r, blocks(width, codeBits), blocks(height, codeBits), false);
    for (let i = 0; i < codeMap.length; i++) {
      codeMap[i] = (codeMap[i]! >>> 8) & 0xffff;
      groupCount = Math.max(groupCount, codeMap[i]! + 1);
    }
  }
  const alphabets = [280 + cache.length, 256, 256, 256, 40];
  const groups = Array.from({ length: groupCount }, () => alphabets.map((a) => readPrefixCode(r, a)));

  const out = new Uint32Array(width * height);
  const mapWidth = blocks(width, codeBits);
  let g = groups[0]!;
  const store = (i: number, argb: number): void => {
    out[i] = argb;
    if (cacheBits) cache[Math.imul(0x1e35a7bd, argb) >>> (32 - cacheBits)] = argb;
  };
  for (let i = 0; i < out.length;) {
    if (codeMap) {
      const x = i % width;
      g = groups[codeMap[(Math.floor(i / width) >> codeBits) * mapWidth + (x >> codeBits)]!]!;
    }
    const s = g[0]!.read(r);
    if (s < 256) {
      const red = g[1]!.read(r);
      const blue = g[2]!.read(r);
      store(i++, ((g[3]!.read(r) << 24) | (red << 16) | (s << 8) | blue) >>> 0);
    } else if (s < 280) {
      const length = readExtra(r, s - 256);
      const code = readExtra(r, g[4]!.read(r));
      const distance = code > 120 ? code - 120 : Math.max(1, NEAR[code * 2 - 2]! + NEAR[code * 2 - 1]! * width);
      if (distance > i || i + length > out.length) throw new Error("invalid back reference");
      for (const end = i + length; i < end; i++) store(i, out[i - distance]!);
    } else {
      if (s - 280 >= cache.length) throw new Error("invalid color cache index");
      store(i++, cache[s - 280]!);
    }
  }
  return out;
}

const PREDICT = 0, CROSS_COLOR = 1, SUBTRACT_GREEN = 2, PALETTE = 3;

/** Decodes an image stream without its header (the size comes from elsewhere). Pixels are ARGB. */
export function decodeVp8lStream(data: Uint8Array, start: number, width: number, height: number): Uint32Array {
  const r = new BitReader(data, start);
  const transforms: Array<{ type: number; bits: number; data: Uint32Array; width: number }> = [];
  let w = width;
  while (r.read(1)) {
    const type = r.read(2);
    if (transforms.some((t) => t.type === type)) throw new Error("repeated transform");
    if (type === PALETTE) {
      const size = r.read(8) + 1;
      const colors = readPixels(r, size, 1, false);
      for (let i = 1; i < size; i++) colors[i] = addPixels(colors[i]!, colors[i - 1]!);
      const bits = size <= 2 ? 3 : size <= 4 ? 2 : size <= 16 ? 1 : 0;
      transforms.push({ type, bits, data: colors, width: w });
      w = blocks(w, bits);
    } else if (type === SUBTRACT_GREEN) transforms.push({ type, bits: 0, data: new Uint32Array(0), width: w });
    else {
      const bits = r.read(3) + 2;
      transforms.push({ type, bits, data: readPixels(r, blocks(w, bits), blocks(height, bits), false), width: w });
    }
  }
  let px = readPixels(r, w, height, true);
  for (const t of transforms.reverse()) {
    if (t.type === PREDICT) undoPredict(px, t.width, height, t.bits, t.data);
    else if (t.type === CROSS_COLOR) undoCrossColor(px, t.width, t.bits, t.data);
    else if (t.type === SUBTRACT_GREEN) {
      for (let i = 0; i < px.length; i++) {
        const green = (px[i]! >>> 8) & 255;
        px[i] = addPixels(px[i]!, (green << 16) | green);
      }
    } else px = undoPalette(px, t.width, height, t.bits, t.data);
  }
  return px;
}

/** Adds the four channels, each modulo 256. */
function addPixels(a: number, b: number): number {
  return ((((a & 0xff00ff00) >>> 0) + ((b & 0xff00ff00) >>> 0)) & 0xff00ff00 | ((a & 0x00ff00ff) + (b & 0x00ff00ff)) & 0x00ff00ff) >>> 0;
}

const average = (a: number, b: number): number => ((((a ^ b) & 0xfefefefe) >>> 1) + (a & b)) >>> 0;
const channels = [24, 16, 8, 0];
const clamp8 = (v: number): number => (v < 0 ? 0 : v > 255 ? 255 : v);

function select(l: number, t: number, tl: number): number {
  let toLeft = 0;
  let toTop = 0;
  for (const s of channels) {
    const c = (tl >>> s) & 255;
    toLeft += Math.abs(((t >>> s) & 255) - c);
    toTop += Math.abs(((l >>> s) & 255) - c);
  }
  return toLeft < toTop ? l : t;
}

function perChannel(f: (shift: number) => number): number {
  return ((f(24) << 24) | (f(16) << 16) | (f(8) << 8) | f(0)) >>> 0;
}

function predictPixel(mode: number, px: Uint32Array, i: number, w: number): number {
  const l = px[i - 1]!, t = px[i - w]!, tr = px[i - w + 1]!, tl = px[i - w - 1]!;
  switch (mode) {
    case 1: return l;
    case 2: return t;
    case 3: return tr;
    case 4: return tl;
    case 5: return average(average(l, tr), t);
    case 6: return average(l, tl);
    case 7: return average(l, t);
    case 8: return average(tl, t);
    case 9: return average(t, tr);
    case 10: return average(average(l, tl), average(t, tr));
    case 11: return select(l, t, tl);
    case 12: return perChannel((s) => clamp8(((l >>> s) & 255) + ((t >>> s) & 255) - ((tl >>> s) & 255)));
    case 13: {
      const a = average(l, t);
      return perChannel((s) => {
        const v = (a >>> s) & 255;
        return clamp8(v + Math.trunc((v - ((tl >>> s) & 255)) / 2));
      });
    }
    default: return 0xff000000;
  }
}

function undoPredict(px: Uint32Array, w: number, h: number, bits: number, modes: Uint32Array): void {
  const perRow = blocks(w, bits);
  for (let y = 0, i = 0; y < h; y++) {
    for (let x = 0; x < w; x++, i++) {
      const p = y === 0 ? (x === 0 ? 0xff000000 : px[i - 1]!)
        : x === 0 ? px[i - w]!
        : predictPixel((modes[(y >> bits) * perRow + (x >> bits)]! >>> 8) & 15, px, i, w);
      px[i] = addPixels(px[i]!, p);
    }
  }
}

function undoCrossColor(px: Uint32Array, w: number, bits: number, elements: Uint32Array): void {
  const perRow = blocks(w, bits);
  const delta = (t: number, c: number): number => (((t << 24) >> 24) * ((c << 24) >> 24)) >> 5;
  for (let i = 0; i < px.length; i++) {
    const e = elements[(Math.floor(i / w) >> bits) * perRow + ((i % w) >> bits)]!;
    const p = px[i]!;
    const green = p >>> 8;
    const red = ((p >>> 16) + delta(e, green)) & 255;
    const blue = (p + delta(e >>> 8, green) + delta(e >>> 16, red)) & 255;
    px[i] = ((p & 0xff00ff00) | (red << 16) | blue) >>> 0;
  }
}

/** Swaps indexes for colors; with few colors, several indexes share one pixel. */
function undoPalette(px: Uint32Array, w: number, h: number, bits: number, colors: Uint32Array): Uint32Array {
  const out = new Uint32Array(w * h);
  const packed = blocks(w, bits);
  const size = 8 >> bits;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const green = (px[y * packed + (x >> bits)]! >>> 8) & 255;
      out[y * w + x] = colors[(green >> ((x & ((1 << bits) - 1)) * size)) & ((1 << size) - 1)] ?? 0;
    }
  }
  return out;
}

export function vp8lSize(d: Uint8Array): { width: number; height: number } {
  if (d.length < 5 || d[0] !== 0x2f) throw new Error("not VP8L data");
  const bits = (d[1]! | (d[2]! << 8) | (d[3]! << 16) | (d[4]! << 24)) >>> 0;
  if (bits >>> 29) throw new Error("unknown VP8L version");
  return { width: (bits & 0x3fff) + 1, height: ((bits >>> 14) & 0x3fff) + 1 };
}

export function decodeVp8l(d: Uint8Array): { width: number; height: number; argb: Uint32Array } {
  const { width, height } = vp8lSize(d);
  return { width, height, argb: decodeVp8lStream(d, 5, width, height) };
}
