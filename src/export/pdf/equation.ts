/**
 * PDF math layout — LaTeX is typeset by MathJax (see core/math/engine.ts) and its
 * SVG glyph outlines are converted into PDF vector path operators. The result is
 * pixel-identical to the editor rendering, independent of the PDF fonts, and works
 * the same on server (Node) and client (browser).
 *
 * Output is a MathBox with width/ascent/descent relative to a baseline (y = 0).
 * `vector` holds ready-to-paint PDF operators in box-local points (y up); `runs`
 * only carry text MathJax could not outline (e.g. CJK inside \text{}).
 */

import { mapCharToPdfWinAnsi } from "../../fonts/win-ansi.js";
import type { SvgNode } from "../../core/math/engine.js";
import { loadMathEngine, mathEngine } from "../../core/math/registry.js";
import { mul, parseColor, parseSvgPath, parseTransform, type Matrix, type Pt } from "./svg-path.js";

export { parseColor, parseSvgPath, parseTransform } from "./svg-path.js";

export type MathFont = "Helvetica" | "Symbol";

export interface MathRun {
  text: string;
  font: MathFont;
  sizePt: number;
  xPt: number; // from left edge of the box
  yPt: number; // baseline offset (positive = up)
}

export interface MathRule {
  xPt: number;
  yPt: number;
  widthPt: number;
  heightPt: number;
}

export interface MathPath {
  points: Array<{ xPt: number; yPt: number }>;
  widthPt: number;
}

export interface MathBox {
  widthPt: number;
  ascentPt: number;
  descentPt: number;
  runs: MathRun[];
  rules: MathRule[];
  paths?: MathPath[];
  /** PDF path operators (box-local pt, baseline at y = 0, y up), painted inside q … Q. */
  vector?: string;
  /** TeX error message when the source could not be typeset. */
  error?: string;
  /** True when MathJax was not loaded yet and the box is a text placeholder. */
  pending?: boolean;
}

// ── Helvetica AFM widths (per 1000 units) — standard set ──
const HW: Record<string, number> = {
  " ": 278, "!": 278, '"': 355, "#": 556, "$": 556, "%": 889, "&": 667, "'": 191, "(": 333, ")": 333,
  "*": 389, "+": 584, ",": 278, "-": 333, ".": 278, "/": 278, ":": 278, ";": 278, "<": 584, "=": 584,
  ">": 584, "?": 556, "@": 1015,
  "A": 667, "B": 667, "C": 722, "D": 722, "E": 667, "F": 611, "G": 778, "H": 722, "I": 278, "J": 500,
  "K": 667, "L": 556, "M": 833, "N": 722, "O": 778, "P": 667, "Q": 778, "R": 722, "S": 667, "T": 611,
  "U": 722, "V": 667, "W": 944, "X": 667, "Y": 667, "Z": 611,
  "a": 556, "b": 556, "c": 500, "d": 556, "e": 556, "f": 278, "g": 556, "h": 556, "i": 222, "j": 222,
  "k": 500, "l": 222, "m": 833, "n": 556, "o": 556, "p": 556, "q": 556, "r": 333, "s": 500, "t": 278,
  "u": 556, "v": 500, "w": 722, "x": 500, "y": 500, "z": 500,
  "0": 556, "1": 556, "2": 556, "3": 556, "4": 556, "5": 556, "6": 556, "7": 556, "8": 556, "9": 556,
  "{": 334, "}": 334, "[": 278, "]": 278, "|": 260, "\\": 278, "`": 333, "^": 584, "_": 556,
};

export function helveticaWidthPt(text: string, sizePt: number): number {
  let w = 0;
  for (const ch of text) w += (HW[ch] ?? 500) * sizePt / 1000;
  return w;
}

// ── SVG → PDF vector conversion ──

function f(n: number): string {
  const r = Math.round(n * 1000) / 1000;
  return Object.is(r, -0) ? "0" : String(r);
}

interface PaintState { m: Matrix; fill: [number, number, number] | null; stroke: [number, number, number] | null; strokeWidth: number }

/**
 * Typeset LaTeX and return a MathBox with vector outlines. Never throws: invalid
 * TeX yields a box with the raw source as Helvetica text and `error` set.
 */
export function parseMath(latex: string, baseSizePt = 11, opts: { display?: boolean } = {}): MathBox {
  const engine = mathEngine();
  if (!engine) {
    // Editor page preview before MathJax arrived: approximate with the source text
    // (exports always await the engine, so they never reach this branch).
    void loadMathEngine().catch(() => undefined);
    const sizePt = baseSizePt;
    const text = latex.trim() ? latex : "?";
    return { widthPt: helveticaWidthPt(text, sizePt), ascentPt: sizePt * 0.8, descentPt: sizePt * 0.2, runs: [{ text, font: "Helvetica", sizePt, xPt: 0, yPt: 0 }], rules: [], paths: [], pending: true };
  }
  const r = engine.renderLatex(latex, { display: opts.display });
  if (!r.ok || !r.tree) {
    const text = latex.trim() ? latex : "?";
    const sizePt = baseSizePt;
    return {
      widthPt: helveticaWidthPt(text, sizePt),
      ascentPt: sizePt * 0.8,
      descentPt: sizePt * 0.2,
      runs: [{ text, font: "Helvetica", sizePt, xPt: 0, yPt: 0 }],
      rules: [],
      paths: [],
      error: r.error ?? "invalid latex",
    };
  }
  const k = baseSizePt / 1000;
  const vb = (r.tree.attrs.viewBox ?? "0 0 0 0").split(/\s+/).map(Number);
  const minX = vb[0] ?? 0;
  // SVG user units (1/1000 em, y down) → box-local PDF points (y up, baseline 0).
  const base: Matrix = [k, 0, 0, -k, -minX * k, 0];
  const runs: MathRun[] = [];
  let ops = "";
  let lastFill = "";
  let lastStroke = "";
  const fillOp = (c: [number, number, number]): void => {
    const s = `${f(c[0])} ${f(c[1])} ${f(c[2])} rg`;
    if (s !== lastFill) { ops += s + "\n"; lastFill = s; }
  };
  const strokeOp = (c: [number, number, number], w: number): void => {
    const s = `${f(c[0])} ${f(c[1])} ${f(c[2])} RG ${f(w)} w`;
    if (s !== lastStroke) { ops += s + "\n"; lastStroke = s; }
  };
  const apply = (m: Matrix, x: number, y: number): Pt => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];
  const scaleOf = (m: Matrix): number => Math.sqrt(Math.abs(m[0] * m[3] - m[1] * m[2]));

  const walk = (n: SvgNode, st: PaintState): void => {
    if (n.tag === "#text") return;
    const a = n.attrs;
    let m = st.m;
    if (n.tag === "svg" && n !== r.tree) m = mul(m, [1, 0, 0, 1, Number(a.x ?? 0) || 0, Number(a.y ?? 0) || 0]);
    if (a.transform) m = mul(m, parseTransform(a.transform));
    const fc = parseColor(a.fill);
    const sc = parseColor(a.stroke);
    const next: PaintState = {
      m,
      fill: fc === undefined ? st.fill : fc,
      stroke: sc === undefined ? st.stroke : sc,
      strokeWidth: a["stroke-width"] !== undefined ? Number(a["stroke-width"]) || 0 : st.strokeWidth,
    };
    switch (n.tag) {
      case "path": {
        if (!a.d || !next.fill) break;
        let seg = "";
        for (const s of parseSvgPath(a.d)) {
          if (s.op === "Z") { seg += "h\n"; continue; }
          seg += s.pts.map((p) => apply(m, p[0], p[1]).map(f).join(" ")).join(" ") + ` ${s.op === "M" ? "m" : s.op === "L" ? "l" : "c"}\n`;
        }
        if (seg) { fillOp(next.fill); ops += seg + "f\n"; }
        break;
      }
      case "rect": {
        const x = Number(a.x ?? 0) || 0, y = Number(a.y ?? 0) || 0;
        const w = Number(a.width ?? 0) || 0, h = Number(a.height ?? 0) || 0;
        if (w <= 0 || h <= 0) break;
        const corners = [apply(m, x, y), apply(m, x + w, y), apply(m, x + w, y + h), apply(m, x, y + h)];
        if (next.fill) {
          fillOp(next.fill);
          ops += `${corners[0].map(f).join(" ")} m ${corners.slice(1).map((c) => c.map(f).join(" ") + " l").join(" ")} h f\n`;
        }
        if (next.stroke && next.strokeWidth > 0 && a.fill === "none") {
          strokeOp(next.stroke, next.strokeWidth * scaleOf(m));
          ops += `${corners[0].map(f).join(" ")} m ${corners.slice(1).map((c) => c.map(f).join(" ") + " l").join(" ")} h S\n`;
        }
        break;
      }
      case "line": {
        const color = next.stroke ?? next.fill;
        const sw = next.strokeWidth;
        if (!color || sw <= 0) break;
        const p1 = apply(m, Number(a.x1 ?? 0) || 0, Number(a.y1 ?? 0) || 0);
        const p2 = apply(m, Number(a.x2 ?? 0) || 0, Number(a.y2 ?? 0) || 0);
        strokeOp(color, sw * scaleOf(m));
        ops += `${p1.map(f).join(" ")} m ${p2.map(f).join(" ")} l S\n`;
        break;
      }
      case "text": {
        const txt = n.children.map((c) => c.text ?? "").join("");
        if (!txt) break;
        const fs = parseFloat(a["font-size"] ?? "1000") || 1000;
        const [x, y] = apply(m, 0, 0);
        runs.push({ text: txt, font: "Helvetica", sizePt: fs * scaleOf(m), xPt: x, yPt: y });
        return;
      }
    }
    for (const c of n.children) walk(c, next);
  };
  walk(r.tree, { m: base, fill: [0, 0, 0], stroke: [0, 0, 0], strokeWidth: 0 });
  return {
    widthPt: r.widthEm * baseSizePt,
    ascentPt: r.heightEm * baseSizePt,
    descentPt: r.depthEm * baseSizePt,
    runs,
    rules: [],
    paths: [],
    vector: ops,
  };
}

/** Padding of the PDF math chip, shared by paint and line layout. */
export const MATH_CHIP_PAD_X = 5;
export const MATH_CHIP_PAD_Y = 8;

export function mathVisualExtents(math: MathBox): { abovePt: number; belowPt: number; innerH: number } {
  let top = math.ascentPt;
  let bot = math.descentPt;
  for (const path of math.paths ?? []) {
    for (const pt of path.points) {
      top = Math.max(top, pt.yPt);
      bot = Math.max(bot, -pt.yPt);
    }
  }
  for (const r of math.runs) {
    top = Math.max(top, r.yPt + r.sizePt * 0.8);
    bot = Math.max(bot, -r.yPt + r.sizePt * 0.25);
  }
  const innerH = Math.max(14, top + bot);
  return {
    abovePt: top + MATH_CHIP_PAD_Y,
    belowPt: bot + MATH_CHIP_PAD_Y,
    innerH,
  };
}

/** PDF literal string for Symbol / Type1 fonts (WinAnsi bytes, not UTF-8). */
export function pdfLiteralString(str: string): string {
  let out = "(";
  for (const ch of str.normalize("NFC")) {
    const b = mapCharToPdfWinAnsi(ch);
    if (b === null) continue;
    if (b === 0x5c) out += "\\\\";
    else if (b === 0x28) out += "\\(";
    else if (b === 0x29) out += "\\)";
    else if (b < 128) out += String.fromCharCode(b);
    else out += `\\${b.toString(8).padStart(3, "0")}`;
  }
  return out + ")";
}
