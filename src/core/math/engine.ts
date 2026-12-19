/**
 * Isomorphic LaTeX engine backed by MathJax 4 (TeX input → SVG / MathML output).
 *
 * - Runs identically in Node (server-side export) and in the browser (editor):
 *   it uses MathJax's `liteAdaptor`, so no DOM is required.
 * - Fully synchronous: every glyph range of the font is imported statically
 *   (see ./fonts.ts) and MathJax's dynamic loader is replaced by a no-op.
 * - One parser for every surface (editor, validation, PDF, DOCX, ODT), so what
 *   the user sees in the editor is what lands in every export.
 */
import { mathjax } from "@mathjax/src/js/mathjax.js";
import { TeX } from "@mathjax/src/js/input/tex.js";
import { SVG } from "@mathjax/src/js/output/svg.js";
import { liteAdaptor, type LiteAdaptor } from "@mathjax/src/js/adaptors/liteAdaptor.js";
import { RegisterHTMLHandler } from "@mathjax/src/js/handlers/html.js";
import { STATE } from "@mathjax/src/js/core/MathItem.js";
import { SerializedMmlVisitor } from "@mathjax/src/js/core/MmlTree/SerializedMmlVisitor.js";
import type { MmlNode } from "@mathjax/src/js/core/MmlTree/MmlNode.js";
import "@mathjax/src/js/input/tex/base/BaseConfiguration.js";
import "@mathjax/src/js/input/tex/ams/AmsConfiguration.js";
import "@mathjax/src/js/input/tex/boldsymbol/BoldsymbolConfiguration.js";
import "@mathjax/src/js/input/tex/textmacros/TextMacrosConfiguration.js";
import "@mathjax/src/js/input/tex/cancel/CancelConfiguration.js";
import "@mathjax/src/js/input/tex/color/ColorConfiguration.js";
import "@mathjax/src/js/input/tex/mathtools/MathtoolsConfiguration.js";
import "@mathjax/src/js/input/tex/braket/BraketConfiguration.js";
import "@mathjax/src/js/input/tex/cases/CasesConfiguration.js";
import "@mathjax/src/js/input/tex/gensymb/GensymbConfiguration.js";
import "@mathjax/src/js/input/tex/upgreek/UpgreekConfiguration.js";
import "@mathjax/src/js/input/tex/mhchem/MhchemConfiguration.js";
import { MathJaxNewcmFont } from "@mathjax/mathjax-newcm-font/js/svg.js";
import { MathJaxMhchemFontExtension } from "@mathjax/mathjax-mhchem-font-extension/js/svg.js";
import { FONT_RANGES } from "./fonts.js";
import { patchSyncFontLoading } from "./font-patch.js";
import { extendedMathFontsLoaded, loadExtendedMathFonts, registerMathEngine } from "./registry.js";

/**
 * TeX packages enabled. Deliberately excludes packages that can define macros
 * (newcommand, configmacros), load code (require, autoload) or inject markup
 * (html, texhtml, href via action): documents are untrusted input.
 */
export const MATH_PACKAGES = [
  "base", "ams", "boldsymbol", "textmacros", "cancel", "color", "mathtools",
  "braket", "cases", "gensymb", "upgreek", "mhchem",
] as const;

import { MAX_LATEX_LENGTH } from "./limits.js";

export { MAX_LATEX_LENGTH };

/** Plain, serialisable copy of MathJax's SVG output (decoupled from liteAdaptor). */
export interface SvgNode {
  tag: string;
  attrs: Record<string, string>;
  children: SvgNode[];
  text?: string;
}

export interface MathRender {
  ok: boolean;
  /** TeX parse error message (only when ok === false). */
  error?: string;
  /** Standalone `<svg>` markup, safe to inline in HTML. */
  svg: string;
  /** Presentation MathML (`<math>`), for ODT and accessibility. */
  mathml: string;
  /** Box metrics in em: width, height above baseline, depth below baseline. */
  widthEm: number;
  heightEm: number;
  depthEm: number;
  /** SVG tree with viewBox in 1/1000 em units (y down, baseline at y = 0). */
  tree: SvgNode | null;
}

interface Engine {
  adaptor: LiteAdaptor;
  doc: ReturnType<typeof mathjax.document>;
  mml: SerializedMmlVisitor;
  /** Clear TeX state shared across conversions (\label names, equation numbers). */
  reset: () => void;
}

let engine: Engine | null = null;
let adaptor: LiteAdaptor | null = null;

type DynamicFiles = Record<string, { promise: unknown; failed: boolean }>;
const dynamicFiles = (): DynamicFiles => (MathJaxNewcmFont as unknown as { dynamicFiles: DynamicFiles }).dynamicFiles;

function getEngine(): Engine {
  if (engine) return engine;
  // Glyph ranges are registered by static imports (core: FONT_RANGES; extended:
  // fonts-extended.ts, loaded on demand), so MathJax's loader is a sync no-op.
  if (FONT_RANGES.length === 0) throw new Error("math font ranges missing from bundle");
  mathjax.asyncLoad = () => undefined;
  (mathjax as unknown as { asyncIsSynchronous: boolean }).asyncIsSynchronous = true;
  if (!adaptor) {
    adaptor = liteAdaptor();
    RegisterHTMLHandler(adaptor);
    // Extra glyphs (stretchy reaction arrows) required by \ce{} from mhchem.
    MathJaxNewcmFont.addExtension(MathJaxMhchemFontExtension as never);
    patchSyncFontLoading(MathJaxNewcmFont.prototype);
  }
  const tex = new TeX({
    packages: [...MATH_PACKAGES],
    // Surface parse errors to callers instead of rendering an <merror>.
    formatError: (_jax: unknown, err: Error) => {
      throw err;
    },
    maxMacros: 1000,
    maxBuffer: 5 * 1024,
  });
  const font = new MathJaxNewcmFont();
  const svg = new SVG({ fontCache: "none", font, linebreaks: { inline: false } } as never);
  const doc = mathjax.document("", { InputJax: tex, OutputJax: svg });
  engine = { adaptor, doc, mml: new SerializedMmlVisitor(), reset: () => tex.reset() };
  return engine;
}

// ── small LRU cache: the editor re-renders often and exports repeat formulas ──
const CACHE_MAX = 256;
const cache = new Map<string, MathRender>();

function cacheGet(key: string): MathRender | undefined {
  const hit = cache.get(key);
  if (hit) {
    cache.delete(key);
    cache.set(key, hit);
  }
  return hit;
}

function cacheSet(key: string, value: MathRender): void {
  cache.set(key, value);
  if (cache.size > CACHE_MAX) cache.delete(cache.keys().next().value as string);
}

function toPlain(adaptor: LiteAdaptor, node: unknown): SvgNode {
  const n = node as never;
  const kind = adaptor.kind(n);
  if (kind === "#text") return { tag: "#text", attrs: {}, children: [], text: adaptor.value(n) };
  const attrs: Record<string, string> = {};
  for (const a of adaptor.allAttributes(n)) attrs[a.name] = a.value;
  return { tag: kind, attrs, children: adaptor.childNodes(n).map((c) => toPlain(adaptor, c)) };
}

function failure(error: string): MathRender {
  return { ok: false, error, svg: "", mathml: "", widthEm: 0, heightEm: 0, depthEm: 0, tree: null };
}

function preflight(latex: string): string | null {
  if (!latex || !latex.trim()) return "latex required";
  if (latex.length > MAX_LATEX_LENGTH) return `max ${MAX_LATEX_LENGTH} chars`;
  return null;
}

/** Render LaTeX once and get every representation (SVG, MathML, metrics). Never throws. */
export function renderLatex(latex: string, opts: { display?: boolean } = {}): MathRender {
  const display = opts.display === true;
  const key = `${display ? "D" : "I"}${latex}`;
  const hit = cacheGet(key);
  if (hit) return hit;
  const pre = preflight(latex);
  if (pre) return failure(pre);
  let result: MathRender;
  try {
    const { adaptor, doc, mml, reset } = getEngine();
    // Every formula is independent: labels from earlier renders must not leak in.
    reset();
    const container = doc.convert(latex, { display });
    const svgEl = adaptor.firstChild(container) as never;
    const viewBox = (adaptor.getAttribute(svgEl, "viewBox") ?? "0 0 0 0").split(/\s+/).map(Number);
    const [, minY = 0, w = 0, h = 0] = viewBox;
    // data-latex attributes would duplicate the source in every <g>; drop them.
    stripAttr(adaptor, svgEl, "data-latex");
    reset();
    const tree = doc.convert(latex, { display, end: STATE.CONVERT }) as MmlNode;
    result = {
      ok: true,
      svg: adaptor.outerHTML(svgEl),
      // data-* attributes are MathJax internals, not MathML: keep the output standard.
      mathml: mml.visitTree(tree).replace(/ data-[a-z-]+="[^"]*"/g, ""),
      widthEm: w / 1000,
      heightEm: -minY / 1000,
      depthEm: (h + minY) / 1000,
      tree: toPlain(adaptor, svgEl),
    };
  } catch (err) {
    result = failure(errorMessage(err));
  }
  if (missingGlyphRange()) {
    // A glyph lives in an extended range that is not loaded yet: the output uses a
    // plain-text fallback. Do not cache it; fetch the range (listeners re-render).
    void loadExtendedMathFonts().catch(() => undefined);
  } else {
    cacheSet(key, result);
  }
  return result;
}

function stripAttr(adaptor: LiteAdaptor, node: never, name: string): void {
  if (adaptor.kind(node) === "#text") return;
  adaptor.removeAttribute(node, name);
  for (const c of adaptor.childNodes(node)) stripAttr(adaptor, c as never, name);
}

/** Internal MathML tree (for OMML conversion). Throws on invalid TeX. */
export function latexToMmlTree(latex: string, display = false): MmlNode {
  const pre = preflight(latex);
  if (pre) throw new Error(pre);
  const { doc, reset } = getEngine();
  reset();
  return doc.convert(latex, { display, end: STATE.CONVERT }) as MmlNode;
}

/** Validate with the real TeX parser. */
export function checkLatex(latex: string): { ok: boolean; error?: string } {
  const r = renderLatex(latex);
  return r.ok ? { ok: true } : { ok: false, error: r.error };
}

function missingGlyphRange(): boolean {
  if (extendedMathFontsLoaded()) return false;
  for (const f of Object.values(dynamicFiles())) if (f.failed) return true;
  return false;
}

/**
 * Apply glyph ranges registered after the font was built: ranges that failed
 * (their module was not loaded yet) become loadable again, the font is rebuilt
 * on the next render, and cached output is dropped.
 */
export function refreshFonts(): void {
  for (const f of Object.values(dynamicFiles())) {
    if (f.failed) {
      f.failed = false;
      f.promise = null;
    }
  }
  engine = null;
  cache.clear();
}

/** Test hook: clear the render cache. */
export function clearMathCache(): void {
  cache.clear();
}

function errorMessage(err: unknown): string {
  if (err && typeof err === "object" && "message" in err) return String((err as { message: unknown }).message);
  return String(err);
}

// Make the engine reachable through the lazy registry (core/math/registry.ts).
registerMathEngine({ renderLatex, latexToMmlTree, refreshFonts });
