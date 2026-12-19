/**
 * LaTeX equations — public helpers.
 *
 * Typesetting and validation are delegated to MathJax 4 (see core/math/engine.ts),
 * the same engine used by the PDF, DOCX and ODT exporters, so every surface accepts
 * and renders exactly the same LaTeX. Works on server (Node) and client (browser).
 */
import { renderLatex, MAX_LATEX_LENGTH } from "../math/engine.js";

export { MAX_LATEX_LENGTH };

/** Primitives that read/write files or redefine TeX; rejected even before parsing. */
const FORBIDDEN_COMMANDS = ["\\input", "\\write", "\\def", "\\include", "\\catcode", "\\openout", "\\immediate", "\\loop", "\\repeat", "\\newcommand", "\\renewcommand", "\\require", "\\href", "\\url"];

export interface LatexValidationResult {
  valid: boolean;
  errors: Array<{ code: string; message: string }>;
}

export function validateLatex(latex: string): LatexValidationResult {
  const errors: LatexValidationResult["errors"] = [];
  if (!latex || !latex.trim()) errors.push({ code: "required", message: "latex required" });
  else if (latex.length > MAX_LATEX_LENGTH) errors.push({ code: "too-long", message: `max ${MAX_LATEX_LENGTH} chars` });
  else {
    for (const forb of FORBIDDEN_COMMANDS) {
      if (new RegExp(`${forb.replace(/\\/g, "\\\\")}(?![a-zA-Z])`).test(latex)) errors.push({ code: "forbidden-command", message: `forbidden ${forb}` });
    }
    if (!errors.length) {
      const r = renderLatex(latex);
      if (!r.ok) {
        const msg = r.error ?? "invalid latex";
        const code = /brace/i.test(msg) ? "unbalanced-braces" : /undefined control sequence/i.test(msg) ? "unknown-command" : "parse-error";
        errors.push({ code, message: msg });
      }
    }
  }
  return { valid: errors.length === 0, errors };
}

export { latexToHtml, latexToMathml } from "./html.js";

export function latexToPlainText(latex: string): string {
  return `$${latex}$`;
}

export const equationCss = `
.pde-equation {
  font-family: "Cambria Math", "Latin Modern Math", "STIX Two Math", serif;
  display: inline-block;
  vertical-align: middle;
  background: var(--pde-color-surface, #f7f8fa);
  border: 1px solid var(--pde-color-border, #d8dce3);
  border-radius: var(--pde-radius-sm, 4px);
  padding: 1px 6px;
  margin: 4px;
  white-space: nowrap;
  color: var(--pde-color-text, #17191c);
}
.pde-equation svg {
  display: inline-block;
  overflow: visible;
}
.pde-equation-error {
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  font-size: 0.9em;
  color: var(--pde-color-danger, #b42318);
  text-decoration: wavy underline;
}
.pde-equation--block {
  display: block;
  text-align: center;
  margin: 12px auto;
  padding: 8px 12px;
  max-width: 90%;
  white-space: normal;
  overflow-x: auto;
}
`;
