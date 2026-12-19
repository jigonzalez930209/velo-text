/**
 * Work-around for MathJax's synchronous font loading (see patchSyncFontLoading).
 */
interface DynamicFile {
  promise?: Promise<void>;
  setup: (font: unknown) => void;
}

type CharTable = Record<number, unknown>;

/**
 * MathJax's synchronous loader runs a glyph range's `setup()` only the first time
 * the range is requested. Variants inherit glyphs through prototype chains, and
 * after some renders (e.g. mhchem arrows followed by \mathbb) a stale "not loaded"
 * placeholder for an already-loaded range can shadow the real glyph. `getChar()`
 * then asks to load the range again, nothing happens, and it recurses until the
 * stack overflows. Here, a placeholder whose range is already loaded is removed
 * from the whole chain and the range's (idempotent) `setup()` is re-applied, so a
 * lookup always ends with the real glyph or "unknown char" — never a loop.
 */
export function patchSyncFontLoading(proto: unknown): void {
  type Font = { variant: Record<string, { chars: CharTable }>; getChar(name: string, n: number): unknown; __veloPatched?: boolean };
  // Patch the class prototype: MathJax may create more than one font instance.
  const p = proto as Font;
  if (p.__veloPatched) return;
  p.__veloPatched = true;
  const original = p.getChar;
  p.getChar = function (this: Font, name: string, n: number): unknown {
    const variant = this.variant[name];
    const entry = variant?.chars[n] as DynamicFile | unknown[] | undefined;
    if (variant && entry && !Array.isArray(entry) && (entry as DynamicFile).promise) {
      for (let table: CharTable | null = variant.chars; table; table = Object.getPrototypeOf(table) as CharTable | null) {
        if (Object.prototype.hasOwnProperty.call(table, n) && !Array.isArray(table[n])) delete table[n];
      }
      (entry as DynamicFile).setup(this);
      const again = variant.chars[n];
      if (again && !Array.isArray(again)) return undefined;
    }
    return original.call(this, name, n);
  };
}
