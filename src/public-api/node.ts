/**
 * Node entry of the package root (`exports["."].node`): the same API as
 * ./index.ts, with MathJax, every glyph range and the document fonts loaded
 * eagerly so the synchronous helpers work from the first call. Bundlers resolve
 * the `browser` condition to ./index.ts instead, which loads them lazily.
 */
import "./eager.js";

export * from "./index.js";
