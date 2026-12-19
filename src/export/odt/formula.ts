/**
 * ODT equations as embedded ODF formula objects: each formula is a sub-document
 * `Object N/content.xml` holding MathML (from the shared MathJax engine), shown
 * in the text flow through an as-char `draw:frame`. Editable in LibreOffice Math.
 */
import { requireMathEngine } from "../../core/math/registry.js";
import { toOdfMathml } from "./mathml-odf.js";

export { toOdfMathml };
import type { XmlWriter } from "../xml/writer.js";
import type { ZipWriter } from "../zip/zipWriter.js";

/** LibreOffice's default text size (Standard paragraph style), used when no size is set. */
export const ODT_DEFAULT_SIZE_PT = 12;

export interface OdtFormula {
  mathml: string;
}

/**
 * Emit the frame for a formula and queue its MathML in `formulas`.
 * Returns false (writing nothing) when the LaTeX is invalid.
 *
 * The frame carries no size: LibreOffice lays the formula out itself, sizes the
 * frame and, with the document setting MathBaselineAlignment, puts the formula
 * baseline on the text baseline. (Estimated frame sizes made LibreOffice scale
 * the formula to fit them, shrinking short formulas and shifting baselines.)
 * `sizePt` is the size of the surrounding text; the formula follows it.
 */
export function writeFormulaFrame(
  w: XmlWriter,
  latex: string,
  display: boolean,
  formulas: OdtFormula[],
  sizePt: number = ODT_DEFAULT_SIZE_PT,
): boolean {
  const r = requireMathEngine().renderLatex(latex ?? "", { display });
  if (!r.ok) return false;
  // Whole points, within what LibreOffice Math accepts.
  const size = Math.max(4, Math.min(96, Math.round(sizePt)));
  formulas.push({ mathml: withMathSize(toOdfMathml(r.mathml, latex), size) });
  const n = formulas.length;
  w.open("draw:frame", { "draw:name": `Formula${n}`, "draw:style-name": "Formula", "text:anchor-type": "as-char" });
  w.selfClose("draw:object", { "xlink:href": `./Object ${n}`, "xlink:type": "simple", "xlink:show": "embed", "xlink:actuate": "onLoad" });
  w.close();
  return true;
}

/**
 * Set the formula size with `<mstyle mathsize>` inside the single top-level
 * `<mrow>` (LibreOffice ignores BaseFontHeight in an embedded object's settings).
 */
export function withMathSize(mathml: string, sizePt: number): string {
  if (sizePt === ODT_DEFAULT_SIZE_PT) return mathml;
  const open = "<semantics><mrow>";
  const close = "</mrow><annotation";
  const i = mathml.indexOf(open);
  const j = mathml.lastIndexOf(close);
  if (i < 0 || j < i) return mathml;
  const start = i + open.length;
  return `${mathml.slice(0, start)}<mstyle mathsize="${sizePt}pt">${mathml.slice(start, j)}</mstyle>${mathml.slice(j)}`;
}

export function writeFormulaManifest(w: XmlWriter, count: number): void {
  for (let i = 1; i <= count; i++) {
    w.selfClose("manifest:file-entry", { "manifest:full-path": `Object ${i}/`, "manifest:media-type": "application/vnd.oasis.opendocument.formula" });
    w.selfClose("manifest:file-entry", { "manifest:full-path": `Object ${i}/content.xml`, "manifest:media-type": "text/xml" });
  }
}

export function writeFormulaParts(zip: ZipWriter, formulas: OdtFormula[]): void {
  formulas.forEach((f, i) => {
    zip.add(`Object ${i + 1}/content.xml`, `<?xml version="1.0" encoding="UTF-8"?>${f.mathml}`);
  });
}
