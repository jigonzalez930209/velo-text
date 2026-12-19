/** LaTeX → HTML (inline SVG) and MathML, via the shared MathJax engine. */
import { renderLatex } from "../math/engine.js";

function escapeHtml(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

/**
 * Typeset LaTeX as a self-contained `<svg>` (scales with the surrounding font
 * size, inherits `color`). Invalid input renders the escaped source in a
 * `.pde-equation-error` span whose `title` carries the TeX error.
 */
export function latexToHtml(latex: string, opts: { display?: boolean } = {}): string {
  const r = renderLatex(latex, opts);
  if (r.ok) return r.svg;
  return `<span class="pde-equation-error" title="${escapeHtml(r.error ?? "invalid latex")}">${escapeHtml(latex)}</span>`;
}

/** Presentation MathML for the formula, or null when the LaTeX is invalid. */
export function latexToMathml(latex: string, opts: { display?: boolean } = {}): string | null {
  const r = renderLatex(latex, opts);
  return r.ok ? r.mathml : null;
}
