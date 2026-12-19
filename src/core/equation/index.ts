/**
 * LaTeX equations — public helpers.
 *
 * Typesetting and validation are delegated to MathJax 4 (see core/math/engine.ts),
 * the same engine used by the PDF, DOCX and ODT exporters, so every surface accepts
 * and renders exactly the same LaTeX. Works on server (Node) and client (browser).
 */
import { MAX_LATEX_LENGTH } from "../math/limits.js";
import { loadMathEngine, mathEngine } from "../math/registry.js";

export { MAX_LATEX_LENGTH };

/** Primitives that read/write files or redefine TeX; rejected even before parsing. */
const FORBIDDEN_COMMANDS = ["\\input", "\\write", "\\def", "\\include", "\\catcode", "\\openout", "\\immediate", "\\loop", "\\repeat", "\\newcommand", "\\renewcommand", "\\require", "\\href", "\\url"];

/**
 * Cheap structural checks (no TeX parsing): length, forbidden primitives matched
 * as whole command names (so `\definecolor` is not mistaken for `\def`), and brace
 * balance ignoring escaped `\{` / `\}`. Shared by the schema validator.
 */
export function latexSafetyErrors(latex: string): LatexValidationResult["errors"] {
  const errors: LatexValidationResult["errors"] = [];
  if (!latex || !latex.trim()) return [{ code: "required", message: "latex required" }];
  if (latex.length > MAX_LATEX_LENGTH) return [{ code: "too-long", message: `max ${MAX_LATEX_LENGTH} chars` }];
  const commands = new Set(latex.match(/\\[a-zA-Z]+/g) ?? []);
  for (const forb of FORBIDDEN_COMMANDS) {
    if (commands.has(forb)) errors.push({ code: "forbidden-command", message: `forbidden ${forb}` });
  }
  let depth = 0;
  for (let i = 0; i < latex.length && depth >= 0; i++) {
    const ch = latex[i];
    if (ch === "\\") i++; // skip the escaped character (\{, \}, \\)
    else if (ch === "{") depth++;
    else if (ch === "}") depth--;
  }
  if (depth !== 0) errors.push({ code: "unbalanced-braces", message: "unbalanced braces" });
  return errors;
}

export interface LatexValidationResult {
  valid: boolean;
  errors: Array<{ code: string; message: string }>;
}

export function validateLatex(latex: string): LatexValidationResult {
  const errors = latexSafetyErrors(latex);
  const engine = mathEngine();
  if (!engine) {
    // MathJax still loading (browser): structural checks only; parse errors show once it is ready.
    void loadMathEngine().catch(() => undefined);
  } else if (!errors.length) {
    const r = engine.renderLatex(latex);
    if (!r.ok) {
      const msg = r.error ?? "invalid latex";
      const code = /brace/i.test(msg) ? "unbalanced-braces" : /undefined control sequence/i.test(msg) ? "unknown-command" : "parse-error";
      errors.push({ code, message: msg });
    }
  }
  return { valid: errors.length === 0, errors };
}

export { latexToHtml, latexToMathml } from "./html.js";
export { loadMathEngine, onMathEngineReady, onMathEngineChange, loadExtendedMathFonts } from "../math/registry.js";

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
.pde-equation-pending {
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  font-size: 0.9em;
  opacity: 0.6;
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
