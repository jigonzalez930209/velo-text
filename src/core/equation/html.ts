/** LaTeX → HTML (inline SVG) and MathML, via the shared MathJax engine. */
import { loadMathEngine, mathEngine } from "../math/registry.js";

function escapeHtml(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

/**
 * Typeset LaTeX as a self-contained `<svg>` (scales with the surrounding font
 * size, inherits `color`). Invalid input renders the escaped source in a
 * `.pde-equation-error` span whose `title` carries the TeX error.
 *
 * While MathJax is still loading (browser, first paint) the escaped source is
 * returned in a `.pde-equation-pending` span and the engine load is started;
 * the editor re-renders when it is ready.
 */
export function latexToHtml(latex: string, opts: { display?: boolean } = {}): string {
  const engine = mathEngine();
  if (!engine) {
    void loadMathEngine().catch(() => undefined);
    return `<span class="pde-equation-pending">${escapeHtml(latex)}</span>`;
  }
  const r = engine.renderLatex(latex, opts);
  if (r.ok) return r.svg;
  return `<span class="pde-equation-error" title="${escapeHtml(r.error ?? "invalid latex")}">${escapeHtml(latex)}</span>`;
}

/** Presentation MathML for the formula, or null when invalid or the engine is not loaded yet. */
export function latexToMathml(latex: string, opts: { display?: boolean } = {}): string | null {
  const r = mathEngine()?.renderLatex(latex, opts);
  return r?.ok ? r.mathml : null;
}
