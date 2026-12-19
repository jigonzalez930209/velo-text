/**
 * Extended glyph ranges (≈ 9 MB): extended Greek, Cyrillic, Hebrew, Arabic,
 * Devanagari, Cherokee, Braille, phonetics, extra monospace/sans-serif and
 * private-use glyphs. Loaded eagerly on the server (public-api/eager.ts) and on
 * demand in the browser the first time a formula needs one of them.
 */
import * as r0 from "@mathjax/mathjax-newcm-font/js/svg/dynamic/PUA.js";
import * as r1 from "@mathjax/mathjax-newcm-font/js/svg/dynamic/arabic.js";
import * as r2 from "@mathjax/mathjax-newcm-font/js/svg/dynamic/braille-d.js";
import * as r3 from "@mathjax/mathjax-newcm-font/js/svg/dynamic/braille.js";
import * as r4 from "@mathjax/mathjax-newcm-font/js/svg/dynamic/cherokee.js";
import * as r5 from "@mathjax/mathjax-newcm-font/js/svg/dynamic/cyrillic-ss.js";
import * as r6 from "@mathjax/mathjax-newcm-font/js/svg/dynamic/cyrillic.js";
import * as r7 from "@mathjax/mathjax-newcm-font/js/svg/dynamic/devanagari.js";
import * as r8 from "@mathjax/mathjax-newcm-font/js/svg/dynamic/greek-ss.js";
import * as r9 from "@mathjax/mathjax-newcm-font/js/svg/dynamic/greek.js";
import * as r10 from "@mathjax/mathjax-newcm-font/js/svg/dynamic/hebrew.js";
import * as r11 from "@mathjax/mathjax-newcm-font/js/svg/dynamic/latin-b.js";
import * as r12 from "@mathjax/mathjax-newcm-font/js/svg/dynamic/latin-bi.js";
import * as r13 from "@mathjax/mathjax-newcm-font/js/svg/dynamic/latin-i.js";
import * as r14 from "@mathjax/mathjax-newcm-font/js/svg/dynamic/monospace-ex.js";
import * as r15 from "@mathjax/mathjax-newcm-font/js/svg/dynamic/monospace-l.js";
import * as r16 from "@mathjax/mathjax-newcm-font/js/svg/dynamic/phonetics-ss.js";
import * as r17 from "@mathjax/mathjax-newcm-font/js/svg/dynamic/phonetics.js";
import * as r18 from "@mathjax/mathjax-newcm-font/js/svg/dynamic/sans-serif-b.js";
import * as r19 from "@mathjax/mathjax-newcm-font/js/svg/dynamic/sans-serif-bi.js";
import * as r20 from "@mathjax/mathjax-newcm-font/js/svg/dynamic/sans-serif-ex.js";
import * as r21 from "@mathjax/mathjax-newcm-font/js/svg/dynamic/sans-serif-i.js";
import * as r22 from "@mathjax/mathjax-newcm-font/js/svg/dynamic/sans-serif-r.js";

/** Range names, so the engine can apply them after a lazy load. */
export const EXTENDED_FONT_RANGES_NAMES: readonly string[] = ["PUA", "arabic", "braille-d", "braille", "cherokee", "cyrillic-ss", "cyrillic", "devanagari", "greek-ss", "greek", "hebrew", "latin-b", "latin-bi", "latin-i", "monospace-ex", "monospace-l", "phonetics-ss", "phonetics", "sans-serif-b", "sans-serif-bi", "sans-serif-ex", "sans-serif-i", "sans-serif-r"];

/** Extended ranges, referenced so the imports are never dropped. */
export const EXTENDED_FONT_RANGES: readonly object[] = [
  r0, r1, r2, r3, r4, r5, r6, r7, r8, r9, r10, r11, r12, r13, r14, r15, r16, r17, r18, r19, r20, r21, r22,
];
