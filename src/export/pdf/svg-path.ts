/**
 * Minimal SVG geometry helpers used to turn MathJax SVG output into PDF paths:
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

/** Tokenise and normalise an SVG path to absolute M/L/C/Z segments. */
export function parseSvgPath(d: string): Array<{ op: "M" | "L" | "C" | "Z"; pts: Pt[] }> {
  const toks = d.match(/[a-zA-Z]|[-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?/g) ?? [];
  const out: Array<{ op: "M" | "L" | "C" | "Z"; pts: Pt[] }> = [];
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
      // Elliptical arcs are not emitted by MathJax glyphs; approximate with a line.
      i += 5;
      cx = ox + num(); cy = oy + num();
      out.push({ op: "L", pts: [[cx, cy]] }); lastCtrl = lastQ = null;
    } else {
      i++;
    }
  }
  return out;
}
