/**
 * Server entry points (public API root, backend adapter) load every heavy
 * resource eagerly so the synchronous helpers (renderLatex, latexToOmml,
 * documentFontsCss…) work right away on Node. Browser entry points
 * (editor-web, vanilla, export) never import this module: they load MathJax and
 * the font bytes lazily.
 */
import "../core/math/engine.js";
import "../core/math/fonts-extended.js";
import { markExtendedMathFontsLoaded } from "../core/math/registry.js";
import { OFL_FONT_BYTES } from "../fonts/ofl-bytes.js";
import { registerDocumentFontBytes } from "../fonts/index.js";

registerDocumentFontBytes(OFL_FONT_BYTES);
markExtendedMathFontsLoaded();
