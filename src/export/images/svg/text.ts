/** SVG text as outlines of the document fonts, so it looks the same everywhere. */
import { resolveDocumentFont, type DocumentFontId, type DocumentFontWeight } from "../../../fonts/catalog.js";
import { documentFontBytes } from "../../../fonts/index.js";
import { glyphAdvance, tableOffset, u16 } from "../../../fonts/ttf-metrics.js";
import { glyphOutline, type ContourPoint } from "../../../fonts/ttf-outline.js";
import type { PathSegment, Pt } from "../../pdf/svg-path.js";
import type { Box } from "./geometry.js";
import { length, type Style } from "./style.js";
import type { XmlElement } from "./xml.js";

export interface TextRun { path: PathSegment[]; style: Style }

interface Glyph { char: string; style: Style; x?: number; y?: number; dx: number; dy: number }

type StyleOf = (el: XmlElement, parent: Style, ancestors: XmlElement[]) => Style;

const SERIF = /serif|times|georgia|garamond|palatino|cambria|merriweather|playfair|lora/i;
const MONO = /mono|courier|consolas|menlo|code/i;

function fontOf(style: Style): Uint8Array {
  let id: DocumentFontId = "sans";
  for (const family of (style["font-family"] ?? "").split(",").map((f) => f.replace(/["']/g, "").trim()).filter(Boolean)) {
    const known = resolveDocumentFont(family)?.id;
    const guess = known ?? (MONO.test(family) ? "mono" : SERIF.test(family) && !/sans/i.test(family) ? "serif" : undefined);
    if (guess) { id = guess; break; }
  }
  const w = style["font-weight"] ?? "";
  const bold = /^bold/.test(w) || Number(w) >= 600;
  const italic = /italic|oblique/.test(style["font-style"] ?? "");
  const weight: DocumentFontWeight = bold ? (italic ? "boldItalic" : "bold") : italic ? "italic" : "regular";
  return documentFontBytes(id, weight);
}

const mid = (a: ContourPoint, b: ContourPoint): ContourPoint => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, on: true });

function glyphPath(contours: ContourPoint[][], x: number, y: number, k: number): PathSegment[] {
  const out: PathSegment[] = [];
  const at = (p: ContourPoint): Pt => [x + p.x * k, y - p.y * k];
  for (const c of contours) {
    if (c.length < 2) continue;
    const i0 = c.findIndex((p) => p.on);
    const start = i0 >= 0 ? c[i0]! : mid(c[0]!, c[c.length - 1]!);
    const rest = i0 >= 0 ? [...c.slice(i0 + 1), ...c.slice(0, i0)] : c;
    out.push({ op: "M", pts: [at(start)] });
    let from = start;
    let control: ContourPoint | null = null;
    const curve = (to: ContourPoint): void => {
      const [p, q, r] = [at(from), at(control!), at(to)];
      out.push({ op: "C", pts: [[p[0] + (2 / 3) * (q[0] - p[0]), p[1] + (2 / 3) * (q[1] - p[1])], [r[0] + (2 / 3) * (q[0] - r[0]), r[1] + (2 / 3) * (q[1] - r[1])], r] });
      from = to;
    };
    for (const p of [...rest, start]) {
      if (p.on) {
        if (control) curve(p);
        else if (p !== start) { out.push({ op: "L", pts: [at(p)] }); from = p; }
        control = null;
      } else {
        if (control) curve(mid(control, p));
        control = p;
      }
    }
    out.push({ op: "Z", pts: [] });
  }
  return out;
}

/** How far below `y` the baseline goes, in ems. */
function baselineShift(style: Style): number {
  switch (style["alignment-baseline"] ?? style["dominant-baseline"]) {
    case "middle": return 0.26;
    case "central": return 0.35;
    case "hanging": case "text-before-edge": case "text-top": return 0.75;
    case "text-after-edge": case "ideographic": case "text-bottom": return -0.21;
    default: return 0;
  }
}

/** Lays out a <text> element. One run per style, already positioned. */
export function layoutText(el: XmlElement, style: Style, styleOf: StyleOf, view: Box): { runs: TextRun[]; unsupported: string[] } {
  const glyphs: Glyph[] = [];
  const unsupported = new Set<string>();
  const keepSpaces = (e: XmlElement): boolean => e.attrs["xml:space"] === "preserve" || /white-space:\s*pre/.test(e.attrs.style ?? "");

  const walk = (node: XmlElement, st: Style, ancestors: XmlElement[], preserve: boolean): void => {
    const from = glyphs.length;
    for (const c of node.children) {
      if (typeof c !== "string") {
        if (c.tag === "textPath") unsupported.add("text along a path");
        if (c.tag !== "tspan" && c.tag !== "a" && c.tag !== "textPath") continue;
        const inner = styleOf(c, st, ancestors);
        if (inner.display !== "none") walk(c, inner, [...ancestors, c], preserve || keepSpaces(c));
        continue;
      }
      for (const char of preserve ? c.replace(/\s/g, " ") : c.replace(/\s+/g, " ")) {
        if (char === " " && !preserve && (glyphs.length === 0 || glyphs[glyphs.length - 1]!.char === " ")) continue;
        glyphs.push({ char, style: st, dx: 0, dy: 0 });
      }
    }
    // Positions are lists: one value per character.
    const em = Number(st["font-size"] ?? 16);
    const list = (name: string, whole: number): number[] => (node.attrs[name] ?? "").trim().split(/[\s,]+/).map((v) => length(v, whole, em) ?? NaN).filter(Number.isFinite);
    const each = (values: number[], set: (g: Glyph, v: number) => void): void => values.forEach((v, i) => { if (glyphs[from + i]) set(glyphs[from + i]!, v); });
    each(list("x", view.w), (g, v) => { g.x ??= v; });
    each(list("y", view.h), (g, v) => { g.y ??= v; });
    each(list("dx", view.w), (g, v) => { g.dx += v; });
    each(list("dy", view.h), (g, v) => { g.dy += v; });
  };
  walk(el, style, [], keepSpaces(el));
  if (!keepSpaces(el)) while (glyphs.length && glyphs[glyphs.length - 1]!.char === " ") glyphs.pop();

  const runs: TextRun[] = [];
  let [x, y] = [0, 0];
  for (let i = 0; i < glyphs.length;) {
    // Text is aligned by chunks: up to the next absolute position.
    let end = i + 1;
    while (end < glyphs.length && glyphs[end]!.x === undefined && glyphs[end]!.y === undefined) end++;
    const chunk = glyphs.slice(i, end).map((g) => {
      const font = fontOf(g.style);
      const size = Number(g.style["font-size"] ?? 16);
      const k = size / u16(font, tableOffset(font, "head") + 18);
      const cp = g.char.codePointAt(0)!;
      const outline = glyphOutline(font, cp);
      if (!outline && g.char.trim() && !/\p{M}|\u200d|\ufe0f/u.test(g.char)) unsupported.add("characters its fonts lack (such as emoji)");
      return { g, size, k, outline: outline ?? [], advance: (outline ? glyphAdvance(font, cp) * k : 0) + (length(g.style["letter-spacing"], 0, size) ?? 0) };
    });
    x = glyphs[i]!.x ?? x;
    y = glyphs[i]!.y ?? y;
    const width = chunk.reduce((n, c) => n + c.advance + c.g.dx, 0);
    const anchor = glyphs[i]!.style["text-anchor"];
    x -= anchor === "middle" ? width / 2 : anchor === "end" ? width : 0;
    for (const { g, size, k, outline, advance } of chunk) {
      x += g.dx;
      y += g.dy;
      const path = glyphPath(outline, x, y + baselineShift(g.style) * size, k);
      const last = runs[runs.length - 1];
      if (last?.style === g.style) last.path.push(...path);
      else runs.push({ path, style: g.style });
      x += advance;
    }
    i = end;
  }
  return { runs: runs.filter((r) => r.path.length), unsupported: [...unsupported] };
}
