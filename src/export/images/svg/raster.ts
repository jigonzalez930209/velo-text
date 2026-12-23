/** Paints a scene into pixels. For formats that cannot hold vectors, and for effects PDF would need tricks for. */
import type { Matrix, Pt } from "../../pdf/svg-path.js";
import { mul } from "../../pdf/svg-path.js";
import { apply, flatten, invert, scaleOf, transformPath, type Polyline } from "./geometry.js";
import type { ClipPath, GradientStop, Group, Paint, SceneNode, Shape, StrokeStyle, SvgScene } from "./scene.js";

export interface RasterImage { width: number; height: number; rgb: Uint8Array; alpha: Uint8Array }

/** Vertical samples per pixel; horizontally the coverage is exact. */
const SAMPLES = 5;

/** Premultiplied RGBA. */
type Layer = Uint8ClampedArray;

export function rasterize(scene: SvgScene, longestSide: number): RasterImage {
  const k = longestSide / Math.max(scene.width, scene.height);
  const width = Math.max(1, Math.round(scene.width * k));
  const height = Math.max(1, Math.round(scene.height * k));
  const px = new Canvas(width, height, [width / scene.width, 0, 0, height / scene.height, 0, 0]).run(scene.root);
  const rgb = new Uint8Array(width * height * 3);
  const alpha = new Uint8Array(width * height);
  for (let i = 0; i < alpha.length; i++) {
    const a = px[i * 4 + 3]!;
    alpha[i] = a;
    if (a) for (let c = 0; c < 3; c++) rgb[i * 3 + c] = Math.min(255, Math.round((px[i * 4 + c]! * 255) / a));
  }
  return { width, height, rgb, alpha };
}

class Canvas {
  constructor(private readonly w: number, private readonly h: number, private readonly base: Matrix) {}

  run(root: Group): Layer {
    const layer = this.layer();
    this.group(root, layer, null);
    return layer;
  }

  private layer(): Layer {
    return new Uint8ClampedArray(this.w * this.h * 4);
  }

  private draw(nodes: SceneNode[], to: Layer, clip: Uint8Array | null): void {
    for (const n of nodes) {
      if (n.type === "group") this.group(n, to, clip);
      else this.shape(n, to, clip);
    }
  }

  private group(g: Group, to: Layer, clip: Uint8Array | null): void {
    for (const c of g.clips) clip = this.clip(c, clip);
    if (g.alpha === 1 && !g.mask) {
      this.draw(g.children, to, clip);
      return;
    }
    const own = this.layer();
    this.draw(g.children, own, clip);
    let mask: Layer | null = null;
    if (g.mask) {
      mask = this.layer();
      this.group(g.mask, mask, null);
    }
    for (let i = 0; i < own.length; i += 4) {
      if (!own[i + 3]) continue;
      // The luminance of premultiplied colors already counts their opacity.
      const f = g.alpha * (mask ? (0.2125 * mask[i]! + 0.7154 * mask[i + 1]! + 0.0721 * mask[i + 2]!) / 255 : 1);
      const under = 1 - (own[i + 3]! / 255) * f;
      for (let c = 0; c < 4; c++) to[i + c] = own[i + c]! * f + to[i + c]! * under;
    }
  }

  private clip(c: ClipPath, parent: Uint8Array | null): Uint8Array {
    const out = new Uint8Array(this.w * this.h);
    this.scan(flatten(transformPath(c.path, this.base), 0.1), c.evenOdd, (i, cover) => {
      out[i] = Math.round(cover * (parent ? parent[i]! : 255));
    });
    return out;
  }

  private shape(s: Shape, to: Layer, clip: Uint8Array | null): void {
    const m = mul(this.base, s.m);
    if (s.fill) this.paint(flatten(transformPath(s.path, m), 0.1), s.fill.evenOdd, s.fill.paint, s.fill.alpha, m, to, clip);
    if (s.stroke) {
      const k = scaleOf(m) || 1;
      const outline = strokeOutline(flatten(s.path, 0.1 / k), s.stroke, 0.1 / k);
      this.paint(outline.map((pts) => ({ pts: pts.map((p) => apply(m, p)), closed: true })), false, s.stroke.paint, s.stroke.alpha, m, to, clip);
    }
  }

  private paint(lines: Polyline[], evenOdd: boolean, paint: Paint, alpha: number, m: Matrix, to: Layer, clip: Uint8Array | null): void {
    const color = paint.kind === "solid" ? solidColor(paint.rgb) : gradientColor(paint, m);
    if (!color) return;
    this.scan(lines, evenOdd, (i, cover, x, y) => {
      const [r, g, b, a] = color(x, y);
      const f = a! * alpha * cover * (clip ? clip[i]! / 255 : 1);
      if (f <= 0) return;
      const o = i * 4;
      to[o] = r! * 255 * f + to[o]! * (1 - f);
      to[o + 1] = g! * 255 * f + to[o + 1]! * (1 - f);
      to[o + 2] = b! * 255 * f + to[o + 2]! * (1 - f);
      to[o + 3] = 255 * f + to[o + 3]! * (1 - f);
    });
  }

  /** Calls `hit` with every pixel an area touches and how much of it is covered (0 to 1). */
  private scan(lines: Polyline[], evenOdd: boolean, hit: (i: number, cover: number, x: number, y: number) => void): void {
    interface Edge { y0: number; y1: number; x: number; dx: number; dir: number }
    const starts = new Map<number, Edge[]>();
    let first = Infinity;
    let last = -Infinity;
    const rows = this.h * SAMPLES;
    for (const { pts } of lines) {
      for (let i = 0; i < pts.length; i++) {
        const a = pts[i]!, b = pts[(i + 1) % pts.length]!;
        const [top, bottom, dir] = a[1] < b[1] ? [a, b, 1] : [b, a, -1];
        // Sample rows whose center the edge crosses.
        const y0 = Math.max(0, Math.ceil(top[1] * SAMPLES - 0.5));
        const y1 = Math.min(rows, Math.ceil(bottom[1] * SAMPLES - 0.5));
        if (!(y0 < y1)) continue;
        const slope = (bottom[0] - top[0]) / (bottom[1] - top[1]);
        const e: Edge = { y0, y1, x: top[0] + ((y0 + 0.5) / SAMPLES - top[1]) * slope, dx: slope / SAMPLES, dir };
        const list = starts.get(y0);
        if (list) list.push(e);
        else starts.set(y0, [e]);
        first = Math.min(first, y0);
        last = Math.max(last, y1);
      }
    }
    if (first === Infinity) return;
    const { w } = this;
    // Coverage of the row: `partial` per pixel, and running changes for the full spans.
    const partial = new Float32Array(w + 1);
    const change = new Float32Array(w + 2);
    let active: Edge[] = [];
    const span = (from: number, to: number): void => {
      from = Math.max(0, from);
      to = Math.min(w, to);
      if (to <= from) return;
      const a = Math.floor(from), b = Math.floor(to);
      if (a === b) { partial[a]! += to - from; return; }
      partial[a]! += a + 1 - from;
      partial[b]! += to - b;
      change[a + 1]! += 1;
      change[b]! -= 1;
    };
    for (let y = Math.floor(first / SAMPLES); y < Math.ceil(last / SAMPLES); y++) {
      partial.fill(0);
      change.fill(0);
      for (let s = y * SAMPLES; s < (y + 1) * SAMPLES; s++) {
        active = active.filter((e) => e.y1 > s);
        const entering = starts.get(s);
        if (entering) active.push(...entering);
        active.sort((a, b) => a.x - b.x);
        let winding = 0;
        for (let i = 0; i < active.length; i++) {
          const e = active[i]!;
          winding += e.dir;
          if ((evenOdd ? i % 2 === 0 : winding !== 0) && active[i + 1]) span(e.x, active[i + 1]!.x);
        }
        for (const e of active) e.x += e.dx;
      }
      let full = 0;
      for (let x = 0; x < w; x++) {
        full += change[x]!;
        const cover = (full + partial[x]!) / SAMPLES;
        if (cover > 0.001) hit(y * w + x, Math.min(1, cover), x, y);
      }
    }
  }
}

type ColorAt = (x: number, y: number) => number[];

function solidColor(rgb: readonly number[]): ColorAt {
  const c = [...rgb, 1];
  return () => c;
}

export function stopAt(stops: GradientStop[], t: number): number[] {
  const next = stops.findIndex((s) => s.offset > t);
  const b = next < 0 ? stops[stops.length - 1]! : stops[next]!;
  const a = next <= 0 ? b : stops[next - 1]!;
  const f = b.offset > a.offset ? (t - a.offset) / (b.offset - a.offset) : 0;
  const mix = (u: number, v: number): number => u + (v - u) * f;
  return [mix(a.rgb[0], b.rgb[0]), mix(a.rgb[1], b.rgb[1]), mix(a.rgb[2], b.rgb[2]), mix(a.alpha, b.alpha)];
}

function gradientColor(p: Exclude<Paint, { kind: "solid" }>, m: Matrix): ColorAt | null {
  const inv = invert(mul(m, p.m));
  if (!inv) return null;
  const table = Array.from({ length: 257 }, (_, i) => stopAt(p.stops, i / 256));
  const lookUp = (t: number): number[] => {
    if (p.spread === "repeat") t -= Math.floor(t);
    else if (p.spread === "reflect") t = 1 - Math.abs(1 - (t - 2 * Math.floor(t / 2)));
    return table[Math.round(Math.min(1, Math.max(0, t)) * 256)]!;
  };
  if (p.kind === "linear") {
    const [x1, y1, x2, y2] = p.coords as [number, number, number, number];
    const [dx, dy] = [x2 - x1, y2 - y1];
    const d = dx * dx + dy * dy;
    return (x, y) => {
      const [u, v] = apply(inv, [x + 0.5, y + 0.5]);
      return lookUp(((u - x1) * dx + (v - y1) * dy) / d);
    };
  }
  // The largest circle, among those from the focus to the edge, that goes through the point.
  const [fx, fy, fr, cx, cy, r] = p.coords as [number, number, number, number, number, number];
  const [dx, dy, dr] = [cx - fx, cy - fy, r - fr];
  const a = dx * dx + dy * dy - dr * dr;
  return (x, y) => {
    const [u, v] = apply(inv, [x + 0.5, y + 0.5]);
    const b = (u - fx) * dx + (v - fy) * dy + fr * dr;
    const c = (u - fx) ** 2 + (v - fy) ** 2 - fr * fr;
    const t = Math.abs(a) < 1e-9 ? c / (2 * b) : (b - Math.sqrt(Math.max(0, b * b - a * c))) / a;
    return lookUp(Number.isFinite(t) ? t : 1);
  };
}

/** The area of a stroke as polygons that overlap, all turning the same way (fill them with the nonzero rule). */
export function strokeOutline(lines: Polyline[], s: StrokeStyle, tolerance: number): Pt[][] {
  const r = s.width / 2;
  const out: Pt[][] = [];
  const add = (...pts: Pt[]): void => {
    let area = 0;
    pts.forEach((p, i) => { const q = pts[(i + 1) % pts.length]!; area += p[0] * q[1] - q[0] * p[1]; });
    if (area) out.push(area < 0 ? pts.reverse() : pts);
  };
  const sides = Math.min(64, Math.max(8, Math.ceil(Math.PI / Math.acos(Math.max(0, 1 - tolerance / r)))));
  const disc = ([x, y]: Pt): void => add(...Array.from({ length: sides }, (_, i): Pt => [x + r * Math.cos((2 * Math.PI * i) / sides), y + r * Math.sin((2 * Math.PI * i) / sides)]));
  const normal = (a: Pt, b: Pt): Pt => {
    const d = Math.hypot(b[0] - a[0], b[1] - a[1]);
    return [(-(b[1] - a[1]) / d) * r, ((b[0] - a[0]) / d) * r];
  };
  const join = (p: Pt, n1: Pt, n2: Pt): void => {
    const cross = n1[0] * n2[1] - n1[1] * n2[0];
    const dot = n1[0] * n2[0] + n1[1] * n2[1];
    if (Math.abs(cross) < 1e-9 * r * r && dot > 0) return;
    if (s.join === 1) { disc(p); return; }
    const side = cross > 0 ? -1 : 1;
    const [a, b]: [Pt, Pt] = [[p[0] + side * n1[0], p[1] + side * n1[1]], [p[0] + side * n2[0], p[1] + side * n2[1]]];
    const cos2 = (1 + dot / (r * r)) / 2; // cosine squared of half the turn
    if (s.join === 0 && cos2 > 0 && 1 / Math.sqrt(cos2) <= s.miter) {
      add(p, a, [p[0] + (side * (n1[0] + n2[0])) / (2 * cos2), p[1] + (side * (n1[1] + n2[1])) / (2 * cos2)], b);
    } else add(p, a, b);
  };
  const cap = (p: Pt, n: Pt, forward: number): void => {
    if (s.cap === 1) disc(p);
    else if (s.cap === 2) {
      const d: Pt = [n[1] * forward, -n[0] * forward];
      add([p[0] + n[0], p[1] + n[1]], [p[0] - n[0], p[1] - n[1]], [p[0] - n[0] + d[0], p[1] - n[1] + d[1]], [p[0] + n[0] + d[0], p[1] + n[1] + d[1]]);
    }
  };
  for (const line of lines.flatMap((l) => (s.dash.length ? dashes(l, s.dash, s.dashOffset) : [l]))) {
    const pts = line.pts.filter((p, i) => !i || Math.hypot(p[0] - line.pts[i - 1]![0], p[1] - line.pts[i - 1]![1]) > 1e-9);
    if (line.closed && pts.length > 1 && Math.hypot(pts[0]![0] - pts[pts.length - 1]![0], pts[0]![1] - pts[pts.length - 1]![1]) < 1e-9) pts.pop();
    if (pts.length < 2) {
      // A dot, when the caps give it a shape. A lone "move to" draws nothing.
      if (line.pts.length > 1 || line.closed) {
        if (s.cap === 1) disc(pts[0]!);
        else if (s.cap === 2) { cap(pts[0]!, [0, r], 1); cap(pts[0]!, [0, r], -1); }
      }
      continue;
    }
    const n = line.closed ? pts.length : pts.length - 1;
    const normals = Array.from({ length: n }, (_, i) => normal(pts[i]!, pts[(i + 1) % pts.length]!));
    normals.forEach((nm, i) => {
      const a = pts[i]!, b = pts[(i + 1) % pts.length]!;
      add([a[0] + nm[0], a[1] + nm[1]], [b[0] + nm[0], b[1] + nm[1]], [b[0] - nm[0], b[1] - nm[1]], [a[0] - nm[0], a[1] - nm[1]]);
      if (i) join(a, normals[i - 1]!, nm);
    });
    if (line.closed) join(pts[0]!, normals[n - 1]!, normals[0]!);
    else {
      cap(pts[0]!, normals[0]!, -1);
      cap(pts[pts.length - 1]!, normals[n - 1]!, 1);
    }
  }
  return out;
}

function dashes(line: Polyline, pattern: number[], offset: number): Polyline[] {
  const total = pattern.reduce((a, b) => a + b, 0);
  const pts = line.closed ? [...line.pts, line.pts[0]!] : line.pts;
  const size = pts.reduce((n, p, i) => (i ? n + Math.hypot(p[0] - pts[i - 1]![0], p[1] - pts[i - 1]![1]) : 0), 0);
  // Too fine to tell apart: draw it solid instead of making millions of pieces.
  if (size / total > 20_000) return [line];
  let i = 0;
  let left = ((offset % total) + total) % total;
  while (left >= pattern[i]!) { left -= pattern[i]!; i = (i + 1) % pattern.length; }
  left = pattern[i]! - left;
  const out: Polyline[] = [];
  let cur: Pt[] | null = i % 2 === 0 ? [pts[0]!] : null;
  for (let p = 1; p < pts.length; p++) {
    let a = pts[p - 1]!;
    const b = pts[p]!;
    let d = Math.hypot(b[0] - a[0], b[1] - a[1]);
    while (d > left) {
      const f = left / d;
      a = [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f];
      d -= left;
      if (cur) { cur.push(a); out.push({ pts: cur, closed: false }); cur = null; } else cur = [a];
      do { i = (i + 1) % pattern.length; left = pattern[i]!; if (!left) { if (cur) { out.push({ pts: [cur[0]!, cur[0]!], closed: false }); cur = null; } else cur = [a]; } } while (!left);
    }
    left -= d;
    if (cur) cur.push(b);
  }
  if (cur) out.push({ pts: cur, closed: false });
  return out;
}

