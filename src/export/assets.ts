/**
 * Heavy runtime resources an export needs (MathJax, glyph ranges, document font
 * bytes). They are loaded lazily so browser bundles can split them out; every
 * async export entry point awaits this first, so callers never have to.
 */
import { loadExtendedMathFonts, loadMathEngine } from "../core/math/registry.js";
import { loadDocumentFonts } from "../fonts/index.js";

/**
 * `fonts`: PDF export, which draws glyph outlines and embeds the OFL fonts, also
 * needs the extended math glyph ranges and the font bytes. DOCX/ODT only need
 * the engine (they write OMML/MathML that the office suite typesets).
 */
export async function loadExportAssets(opts: { fonts?: boolean } = {}): Promise<void> {
  await Promise.all([
    loadMathEngine(),
    opts.fonts ? loadExtendedMathFonts() : undefined,
    opts.fonts ? loadDocumentFonts() : undefined,
  ]);
}
