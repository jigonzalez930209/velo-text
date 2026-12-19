/**
 * Lazy access to the MathJax engine (~1.5 MB minified).
 *
 * Browser bundles (editor) only reference ./engine.js through a dynamic
 * `import()`, so bundlers split MathJax into its own chunk that loads after the
 * editor is up. Server entry points (public API root, backend) import the engine
 * statically, which registers it immediately: on Node everything stays synchronous.
 *
 * Callers that need math synchronously either check {@link mathEngine} and fall
 * back, or `await loadMathEngine()` first (every async exporter does).
 */
import type { MathRender } from "./engine.js";
import type { MmlNode } from "@mathjax/src/js/core/MmlTree/MmlNode.js";

export interface MathEngine {
  renderLatex(latex: string, opts?: { display?: boolean }): MathRender;
  latexToMmlTree(latex: string, display?: boolean): MmlNode;
  /** Re-apply glyph ranges registered after a render needed them (drops the cache). */
  refreshFonts(): void;
}

let engine: MathEngine | null = null;
let loading: Promise<MathEngine> | null = null;
const listeners = new Set<() => void>();

/** Called by ./engine.js when it is evaluated (static or dynamic import). */
export function registerMathEngine(e: MathEngine): void {
  if (engine) return;
  engine = e;
  for (const fn of [...listeners]) {
    try {
      fn();
    } catch {
      /* a listener must not break the others */
    }
  }
  listeners.clear();
}

/** The engine if already loaded, otherwise null (never triggers a load). */
export function mathEngine(): MathEngine | null {
  return engine;
}

/** Load the engine (no-op when already loaded). Safe to call many times. */
export function loadMathEngine(): Promise<MathEngine> {
  if (engine) return Promise.resolve(engine);
  loading ??= import("./engine.js").then(() => {
    if (!engine) throw new Error("math engine failed to register");
    return engine;
  }).catch((err: unknown) => {
    loading = null; // allow a retry (e.g. transient chunk load failure)
    throw err;
  });
  return loading;
}

/** Run `fn` once the engine is available (immediately if it already is). */
export function onMathEngineReady(fn: () => void): () => void {
  if (engine) {
    fn();
    return () => undefined;
  }
  listeners.add(fn);
  return () => listeners.delete(fn);
}

// ── extended glyph ranges (≈ 9 MB: Cyrillic, Hebrew, extended Greek, Braille…) ──
let extended: Promise<void> | null = null;
let extendedReady = false;
const changeListeners = new Set<() => void>();

export function extendedMathFontsLoaded(): boolean {
  return extendedReady;
}

/** Mark the extended ranges as present (server entry imports them statically). */
export function markExtendedMathFontsLoaded(): void {
  extendedReady = true;
}

/**
 * Load the extended glyph ranges, then refresh the engine and notify
 * {@link onMathEngineChange} listeners so already-rendered formulas update.
 * The engine calls this itself the first time a formula needs such a glyph.
 */
export function loadExtendedMathFonts(): Promise<void> {
  if (extendedReady) return Promise.resolve();
  extended ??= Promise.all([loadMathEngine(), import("./fonts-extended.js")]).then(([e]) => {
    extendedReady = true;
    e.refreshFonts();
    for (const fn of [...changeListeners]) {
      try {
        fn();
      } catch {
        /* keep notifying */
      }
    }
  }).catch((err: unknown) => {
    extended = null;
    throw err;
  });
  return extended;
}

/**
 * Persistent listener: called when the engine becomes available (if it is not yet) and
 * whenever its output may change later (extended glyphs arrived). Returns an unsubscribe.
 */
export function onMathEngineChange(fn: () => void): () => void {
  changeListeners.add(fn);
  // Already loaded: the caller's current render is up to date, wait for changes only.
  const offReady = engine ? () => undefined : onMathEngineReady(fn);
  return () => {
    changeListeners.delete(fn);
    offReady();
  };
}

/** The loaded engine, or a clear error for synchronous callers that ran too early. */
export function requireMathEngine(): MathEngine {
  if (!engine) throw new Error("velo-text math engine not loaded: await loadMathEngine() first (exports do this automatically)");
  return engine;
}
