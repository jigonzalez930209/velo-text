/**
 * SVG geometry helpers, for formulas (MathJax output) and SVG images:
 * affine transforms, colours and path data normalised to absolute M/L/C/Z.
 */


export type Matrix = [number, number, number, number, number, number];
export const IDENTITY: Matrix = [1, 0, 0, 1, 0, 0];

export function mul(m: Matrix, n: Matrix): Matrix {
  return [
    m[0] * n[0] + m[2] * n[1],
    m[1] * n[0] + m[3] * n[1],
    m[0] * n[2] + m[2] * n[3],
    m[1] * n[2] + m[3] * n[3],
    m[0] * n[4] + m[2] * n[5] + m[4],
    m[1] * n[4] + m[3] * n[5] + m[5],
  ];
}

export function parseTransform(src: string | undefined): Matrix {
  let m: Matrix = IDENTITY;
  if (!src) return m;
  const re = /(matrix|translate|scale|rotate|skewX|skewY)\s*\(([^)]*)\)/g;
  let hit: RegExpExecArray | null;
  while ((hit = re.exec(src))) {
    const a = hit[2]!.split(/[\s,]+/).filter(Boolean).map(Number);
    let t: Matrix = IDENTITY;
    switch (hit[1]) {
      case "matrix": if (a.length === 6) t = a as Matrix; break;
      case "translate": t = [1, 0, 0, 1, a[0] ?? 0, a[1] ?? 0]; break;
      case "scale": t = [a[0] ?? 1, 0, 0, a[1] ?? a[0] ?? 1, 0, 0]; break;
      case "rotate": {
        const r = ((a[0] ?? 0) * Math.PI) / 180;
        t = [Math.cos(r), Math.sin(r), -Math.sin(r), Math.cos(r), 0, 0];
        if (a.length === 3) t = mul(mul([1, 0, 0, 1, a[1]!, a[2]!], t), [1, 0, 0, 1, -a[1]!, -a[2]!]);
        break;
      }
      case "skewX": t = [1, 0, Math.tan(((a[0] ?? 0) * Math.PI) / 180), 1, 0, 0]; break;
      case "skewY": t = [1, Math.tan(((a[0] ?? 0) * Math.PI) / 180), 0, 1, 0, 0]; break;
    }
    m = mul(m, t);
  }
  return m;
}

const NAMED: Record<string, [number, number, number]> = {
  black: [0, 0, 0], white: [1, 1, 1], red: [1, 0, 0], green: [0, 0.5, 0], blue: [0, 0, 1],
  cyan: [0, 1, 1], magenta: [1, 0, 1], yellow: [1, 1, 0], gray: [0.5, 0.5, 0.5], grey: [0.5, 0.5, 0.5],
  orange: [1, 0.65, 0], purple: [0.5, 0, 0.5], brown: [0.65, 0.16, 0.16], lime: [0, 1, 0],
  olive: [0.5, 0.5, 0], teal: [0, 0.5, 0.5], navy: [0, 0, 0.5], maroon: [0.5, 0, 0], pink: [1, 0.75, 0.8],
  violet: [0.93, 0.51, 0.93], darkgray: [0.25, 0.25, 0.25], lightgray: [0.75, 0.75, 0.75],
};

/** Parse an SVG colour; null for none/transparent, undefined to inherit. */
export function parseColor(v: string | undefined): [number, number, number] | null | undefined {
  if (v === undefined || v === "" || v === "currentColor" || v === "inherit") return undefined;
  const s = v.trim().toLowerCase();
  if (s === "none" || s === "transparent") return null;
  if (NAMED[s]) return NAMED[s];
  let m = /^#([0-9a-f]{3}|[0-9a-f]{6})$/.exec(s);
  if (m) {
    const h = m[1]!.length === 3 ? m[1]!.split("").map((c) => c + c).join("") : m[1]!;
    return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16) / 255) as [number, number, number];
  }
  m = /^rgba?\(([^)]*)\)$/.exec(s);
  if (m) {
    const p = m[1]!.split(/[\s,/]+/).filter(Boolean).slice(0, 3).map((x) => (x.endsWith("%") ? parseFloat(x) / 100 : parseFloat(x) / 255));
    if (p.length === 3 && p.every((x) => Number.isFinite(x))) return p.map((x) => Math.min(1, Math.max(0, x))) as [number, number, number];
  }
  return undefined;
}

export type Pt = [number, number];

export type PathSegment = { op: "M" | "L" | "C" | "Z"; pts: Pt[] };

/** An elliptical arc as cubic curves (SVG 1.1, appendix F.6). */
function arcToCurves(x1: number, y1: number, rx: number, ry: number, angle: number, large: boolean, sweep: boolean, x2: number, y2: number): PathSegment[] {
  if (x1 === x2 && y1 === y2) return [];
  rx = Math.abs(rx);
  ry = Math.abs(ry);
  if (!rx || !ry) return [{ op: "L", pts: [[x2, y2]] }];
  const phi = (angle * Math.PI) / 180;
  const cos = Math.cos(phi), sin = Math.sin(phi);
  const dx = (x1 - x2) / 2, dy = (y1 - y2) / 2;
  const px = cos * dx + sin * dy, py = cos * dy - sin * dx;
  const grow = Math.sqrt((px / rx) ** 2 + (py / ry) ** 2);
  if (grow > 1) { rx *= grow; ry *= grow; }
  const d = (rx * py) ** 2 + (ry * px) ** 2;
  const k = (large === sweep ? -1 : 1) * Math.sqrt(Math.max(0, ((rx * ry) ** 2 - d) / d));
  const cx = (k * rx * py) / ry, cy = (-k * ry * px) / rx;
  const ox = cos * cx - sin * cy + (x1 + x2) / 2, oy = sin * cx + cos * cy + (y1 + y2) / 2;
  const from = Math.atan2((py - cy) / ry, (px - cx) / rx);
  let turn = Math.atan2((-py - cy) / ry, (-px - cx) / rx) - from;
  if (sweep && turn < 0) turn += 2 * Math.PI;
  if (!sweep && turn > 0) turn -= 2 * Math.PI;
  const n = Math.max(1, Math.ceil(Math.abs(turn) / (Math.PI / 2) - 1e-9));
  const step = turn / n;
  const h = (4 / 3) * Math.tan(step / 4);
  const at = (u: number, v: number): Pt => [ox + cos * rx * u - sin * ry * v, oy + sin * rx * u + cos * ry * v];
  return Array.from({ length: n }, (_, i) => {
    const a = from + i * step, b = a + step;
    const end: Pt = i === n - 1 ? [x2, y2] : at(Math.cos(b), Math.sin(b));
    return { op: "C", pts: [at(Math.cos(a) - h * Math.sin(a), Math.sin(a) + h * Math.cos(a)), at(Math.cos(b) + h * Math.sin(b), Math.sin(b) - h * Math.cos(b)), end] };
  });
}

/** Splits path data into commands and numbers. The flags of an arc may be stuck to what follows ("a1 1 0 01.5.5"). */
function tokenizePath(d: string): string[] {
  const out: string[] = [];
  const re = /([a-df-zA-DF-Z])|[-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?/g;
  let arc = false;
  let n = 0;
  let hit: RegExpExecArray | null;
  while ((hit = re.exec(d))) {
    if (hit[1]) {
      arc = hit[1] === "A" || hit[1] === "a";
      n = 0;
    } else if (arc) {
      const place = n++ % 7;
      if ((place === 3 || place === 4) && hit[0].length > 1 && /^[01]/.test(hit[0])) {
        out.push(hit[0][0]!);
        re.lastIndex = hit.index + 1;
        continue;
      }
    }
    out.push(hit[0]);
  }
  return out;
}

/** Tokenise and normalise an SVG path to absolute M/L/C/Z segments. */
export function parseSvgPath(d: string): PathSegment[] {
  const toks = tokenizePath(d);
  const out: PathSegment[] = [];
  let i = 0;
  let cmd = "";
  let cx = 0, cy = 0, sx = 0, sy = 0;
  let lastCtrl: Pt | null = null;
  let lastQ: Pt | null = null;
  const num = (): number => Number(toks[i++]);
  const isNum = (): boolean => i < toks.length && !/^[a-zA-Z]$/.test(toks[i]!);
  while (i < toks.length) {
    if (/^[a-zA-Z]$/.test(toks[i]!)) cmd = toks[i++]!;
    else if (!cmd) { i++; continue; }
    const rel = cmd === cmd.toLowerCase();
    const C = cmd.toUpperCase();
    const ox = rel ? cx : 0, oy = rel ? cy : 0;
    if (C === "Z") {
      out.push({ op: "Z", pts: [] });
      cx = sx; cy = sy; lastCtrl = lastQ = null;
      continue;
    }
    if (!isNum()) continue;
    if (C === "M") {
      cx = ox + num(); cy = oy + num(); sx = cx; sy = cy;
      out.push({ op: "M", pts: [[cx, cy]] });
      cmd = rel ? "l" : "L";
      lastCtrl = lastQ = null;
    } else if (C === "L") {
      cx = ox + num(); cy = oy + num();
      out.push({ op: "L", pts: [[cx, cy]] }); lastCtrl = lastQ = null;
    } else if (C === "H") {
      cx = ox + num(); out.push({ op: "L", pts: [[cx, cy]] }); lastCtrl = lastQ = null;
    } else if (C === "V") {
      cy = (rel ? cy : 0) + num(); out.push({ op: "L", pts: [[cx, cy]] }); lastCtrl = lastQ = null;
    } else if (C === "C" || C === "S") {
      let c1: Pt;
      if (C === "C") c1 = [ox + num(), oy + num()];
      else c1 = lastCtrl ? [2 * cx - lastCtrl[0], 2 * cy - lastCtrl[1]] : [cx, cy];
      const c2: Pt = [ox + num(), oy + num()];
      const p: Pt = [ox + num(), oy + num()];
      out.push({ op: "C", pts: [c1, c2, p] });
      lastCtrl = c2; lastQ = null; cx = p[0]; cy = p[1];
    } else if (C === "Q" || C === "T") {
      let q: Pt;
      if (C === "Q") q = [ox + num(), oy + num()];
      else q = lastQ ? [2 * cx - lastQ[0], 2 * cy - lastQ[1]] : [cx, cy];
      const p: Pt = [ox + num(), oy + num()];
      out.push({ op: "C", pts: [[cx + (2 / 3) * (q[0] - cx), cy + (2 / 3) * (q[1] - cy)], [p[0] + (2 / 3) * (q[0] - p[0]), p[1] + (2 / 3) * (q[1] - p[1])], p] });
      lastQ = q; lastCtrl = null; cx = p[0]; cy = p[1];
    } else if (C === "A") {
      const [rx, ry, angle, large, sweep] = [num(), num(), num(), num(), num()] as [number, number, number, number, number];
      const x = ox + num(), y = oy + num();
      out.push(...arcToCurves(cx, cy, rx, ry, angle, large !== 0, sweep !== 0, x, y));
      cx = x; cy = y; lastCtrl = lastQ = null;
    } else {
      i++;
    }
  }
  // Broken data is drawn up to the mistake.
  const bad = out.findIndex((s) => s.pts.some((p) => !Number.isFinite(p[0]) || !Number.isFinite(p[1])));
  return bad < 0 ? out : out.slice(0, bad);
}
