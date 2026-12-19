/**
 * Core glyph ranges of the New Computer Modern SVG font, imported statically.
 *
 * MathJax normally loads ranges lazily with a computed `import()`, which bundlers
 * cannot resolve and which would make rendering asynchronous. These ranges cover
 * what formulas use in practice (measured on a 113-formula corpus: Latin with
 * accents, math alphabets, operators, arrows, shapes, accents). Rarely needed
 * scripts live in ./fonts-extended.ts and load on demand.
 *
 * The modules only register glyph data through `dynamicSetup()`; they are
 * referenced in FONT_RANGES (and listed in package.json "sideEffects") so
 * consumer bundlers never tree-shake them away.
 */
import * as r0 from "@mathjax/mathjax-newcm-font/js/svg/dynamic/calligraphic.js";
import * as r1 from "@mathjax/mathjax-newcm-font/js/svg/dynamic/double-struck.js";
import * as r2 from "@mathjax/mathjax-newcm-font/js/svg/dynamic/fraktur.js";
import * as r3 from "@mathjax/mathjax-newcm-font/js/svg/dynamic/latin.js";
import * as r4 from "@mathjax/mathjax-newcm-font/js/svg/dynamic/math.js";
import * as r5 from "@mathjax/mathjax-newcm-font/js/svg/dynamic/monospace.js";
import * as r6 from "@mathjax/mathjax-newcm-font/js/svg/dynamic/sans-serif.js";
import * as r7 from "@mathjax/mathjax-newcm-font/js/svg/dynamic/script.js";
import * as r8 from "@mathjax/mathjax-newcm-font/js/svg/dynamic/shapes.js";
import * as r9 from "@mathjax/mathjax-newcm-font/js/svg/dynamic/symbols.js";
import * as r10 from "@mathjax/mathjax-newcm-font/js/svg/dynamic/accents.js";
import * as r11 from "@mathjax/mathjax-newcm-font/js/svg/dynamic/accents-b-i.js";
import * as r12 from "@mathjax/mathjax-newcm-font/js/svg/dynamic/arrows.js";
import * as r13 from "@mathjax/mathjax-newcm-font/js/svg/dynamic/marrows.js";
import * as r14 from "@mathjax/mathjax-newcm-font/js/svg/dynamic/mshapes.js";
import * as r15 from "@mathjax/mathjax-newcm-font/js/svg/dynamic/variants.js";
import * as r16 from "@mathjax/mathjax-newcm-font/js/svg/dynamic/symbols-b-i.js";

/** Range names, so the engine can apply them after a lazy load. */
export const FONT_RANGES_NAMES: readonly string[] = ["calligraphic", "double-struck", "fraktur", "latin", "math", "monospace", "sans-serif", "script", "shapes", "symbols", "accents", "accents-b-i", "arrows", "marrows", "mshapes", "variants", "symbols-b-i"];

/** Core ranges, referenced so the imports are never dropped. */
export const FONT_RANGES: readonly object[] = [
  r0, r1, r2, r3, r4, r5, r6, r7, r8, r9, r10, r11, r12, r13, r14, r15, r16,
];
