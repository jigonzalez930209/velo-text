/**
 * ODT equations as embedded ODF formula objects: each formula is a sub-document
 * `Object N/content.xml` holding MathML (from the shared MathJax engine), shown
 * in the text flow through an as-char `draw:frame`. Editable in LibreOffice Math.
 */
import { renderLatex } from "../../core/math/engine.js";
import { toOdfMathml } from "./mathml-odf.js";

export { toOdfMathml };
import type { XmlWriter } from "../xml/writer.js";
import type { ZipWriter } from "../zip/zipWriter.js";

const FORMULA_SIZE_PT = 12;

function cm(em: number): string {
  return `${(((em * FORMULA_SIZE_PT) / 72) * 2.54).toFixed(3)}cm`;
}

/**
 * Emit the frame for a formula and queue its MathML in `formulas`.
 * Returns false (writing nothing) when the LaTeX is invalid.
 */
export function writeFormulaFrame(w: XmlWriter, latex: string, display: boolean, formulas: string[]): boolean {
  const r = renderLatex(latex ?? "", { display });
  if (!r.ok) return false;
  // LibreOffice Math always lays fractions/limits out in display style, so size
  // the frame with display metrics or the formula is squeezed to fit.
  const box = display ? r : renderLatex(latex, { display: true });
  formulas.push(toOdfMathml(r.mathml, latex));
  const n = formulas.length;
  w.open("draw:frame", {
    "draw:name": `Formula${n}`,
    "text:anchor-type": "as-char",
    "svg:y": `-${cm(box.depthEm)}`,
    "svg:width": cm(box.widthEm),
    "svg:height": cm(box.heightEm + box.depthEm),
  });
  w.selfClose("draw:object", { "xlink:href": `./Object ${n}`, "xlink:type": "simple", "xlink:show": "embed", "xlink:actuate": "onLoad" });
  w.close();
  return true;
}

export function writeFormulaManifest(w: XmlWriter, count: number): void {
  for (let i = 1; i <= count; i++) {
    w.selfClose("manifest:file-entry", { "manifest:full-path": `Object ${i}/`, "manifest:media-type": "application/vnd.oasis.opendocument.formula" });
    w.selfClose("manifest:file-entry", { "manifest:full-path": `Object ${i}/content.xml`, "manifest:media-type": "text/xml" });
  }
}

export function writeFormulaParts(zip: ZipWriter, formulas: string[]): void {
  formulas.forEach((mathml, i) => {
    zip.add(`Object ${i + 1}/content.xml`, `<?xml version="1.0" encoding="UTF-8"?>${mathml}`);
  });
}
