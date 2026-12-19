/**
 * Static imports of every dynamic glyph range of the New Computer Modern SVG font.
 *
 * MathJax normally loads these ranges lazily with a computed `import()`, which
 * bundlers cannot resolve and which would make rendering asynchronous. Importing
 * them statically keeps the engine synchronous and isomorphic (Node + browser).
 * Each module only registers its glyph data through `dynamicSetup()`; the modules
 * are re-exported in FONT_RANGES (and listed in package.json "sideEffects") so
 * consumer bundlers never tree-shake them away.
 */
import * as r0 from "@mathjax/mathjax-newcm-font/js/svg/dynamic/PUA.js";
import * as r1 from "@mathjax/mathjax-newcm-font/js/svg/dynamic/accents-b-i.js";
import * as r2 from "@mathjax/mathjax-newcm-font/js/svg/dynamic/accents.js";
import * as r3 from "@mathjax/mathjax-newcm-font/js/svg/dynamic/arabic.js";
import * as r4 from "@mathjax/mathjax-newcm-font/js/svg/dynamic/arrows.js";
import * as r5 from "@mathjax/mathjax-newcm-font/js/svg/dynamic/braille-d.js";
import * as r6 from "@mathjax/mathjax-newcm-font/js/svg/dynamic/braille.js";
import * as r7 from "@mathjax/mathjax-newcm-font/js/svg/dynamic/calligraphic.js";
import * as r8 from "@mathjax/mathjax-newcm-font/js/svg/dynamic/cherokee.js";
import * as r9 from "@mathjax/mathjax-newcm-font/js/svg/dynamic/cyrillic-ss.js";
import * as r10 from "@mathjax/mathjax-newcm-font/js/svg/dynamic/cyrillic.js";
import * as r11 from "@mathjax/mathjax-newcm-font/js/svg/dynamic/devanagari.js";
import * as r12 from "@mathjax/mathjax-newcm-font/js/svg/dynamic/double-struck.js";
import * as r13 from "@mathjax/mathjax-newcm-font/js/svg/dynamic/fraktur.js";
import * as r14 from "@mathjax/mathjax-newcm-font/js/svg/dynamic/greek-ss.js";
import * as r15 from "@mathjax/mathjax-newcm-font/js/svg/dynamic/greek.js";
import * as r16 from "@mathjax/mathjax-newcm-font/js/svg/dynamic/hebrew.js";
import * as r17 from "@mathjax/mathjax-newcm-font/js/svg/dynamic/latin-b.js";
import * as r18 from "@mathjax/mathjax-newcm-font/js/svg/dynamic/latin-bi.js";
import * as r19 from "@mathjax/mathjax-newcm-font/js/svg/dynamic/latin-i.js";
import * as r20 from "@mathjax/mathjax-newcm-font/js/svg/dynamic/latin.js";
import * as r21 from "@mathjax/mathjax-newcm-font/js/svg/dynamic/marrows.js";
import * as r22 from "@mathjax/mathjax-newcm-font/js/svg/dynamic/math.js";
import * as r23 from "@mathjax/mathjax-newcm-font/js/svg/dynamic/monospace-ex.js";
import * as r24 from "@mathjax/mathjax-newcm-font/js/svg/dynamic/monospace-l.js";
import * as r25 from "@mathjax/mathjax-newcm-font/js/svg/dynamic/monospace.js";
import * as r26 from "@mathjax/mathjax-newcm-font/js/svg/dynamic/mshapes.js";
import * as r27 from "@mathjax/mathjax-newcm-font/js/svg/dynamic/phonetics-ss.js";
import * as r28 from "@mathjax/mathjax-newcm-font/js/svg/dynamic/phonetics.js";
import * as r29 from "@mathjax/mathjax-newcm-font/js/svg/dynamic/sans-serif-b.js";
import * as r30 from "@mathjax/mathjax-newcm-font/js/svg/dynamic/sans-serif-bi.js";
import * as r31 from "@mathjax/mathjax-newcm-font/js/svg/dynamic/sans-serif-ex.js";
import * as r32 from "@mathjax/mathjax-newcm-font/js/svg/dynamic/sans-serif-i.js";
import * as r33 from "@mathjax/mathjax-newcm-font/js/svg/dynamic/sans-serif-r.js";
import * as r34 from "@mathjax/mathjax-newcm-font/js/svg/dynamic/sans-serif.js";
import * as r35 from "@mathjax/mathjax-newcm-font/js/svg/dynamic/script.js";
import * as r36 from "@mathjax/mathjax-newcm-font/js/svg/dynamic/shapes.js";
import * as r37 from "@mathjax/mathjax-newcm-font/js/svg/dynamic/symbols-b-i.js";
import * as r38 from "@mathjax/mathjax-newcm-font/js/svg/dynamic/symbols.js";
import * as r39 from "@mathjax/mathjax-newcm-font/js/svg/dynamic/variants.js";

/** Every dynamic glyph range, referenced so the imports are never dropped. */
export const FONT_RANGES: readonly object[] = [
  r0, r1, r2, r3, r4, r5, r6, r7, r8, r9, r10, r11, r12, r13, r14, r15, r16, r17, r18, r19, r20, r21, r22, r23, r24, r25, r26, r27, r28, r29, r30, r31, r32, r33, r34, r35, r36, r37, r38, r39,
];
