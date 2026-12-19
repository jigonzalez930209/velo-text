/**
 * Make MathJax output portable to other math renderers (Word OMML, LibreOffice
 * Math). MathJax uses private-use code points of its own fonts (mhchem arrows)
 * and a few shapes other engines reject (empty <mrow>/<mo>, ASCII accents).
 */

/** mhchem reaction arrows (MathJax private-use area) → standard Unicode. */
const PUA: Record<number, string> = {
  0xe428: "←", 0xe429: "→", 0xe42a: "↔", 0xe42b: "⟷",
  0xe42c: "⟵", 0xe42d: "⟶", 0xe42e: "⟷",
  0xe408: "⇌", 0xe409: "⇌", 0xe40a: "⇌",
};

/** Accents MathJax writes as ASCII inside <mover>. */
const ACCENTS: Record<string, string> = { "^": "\u02C6", "~": "\u02DC", "\u00AF": "\u00AF" };
/** Word's equation editor expects combining marks as accent characters. */
const COMBINING: Record<string, string> = { "^": "\u0302", "\u02C6": "\u0302", "~": "\u0303", "\u02DC": "\u0303", "\u00AF": "\u0305", "\u02C9": "\u0305", "\u2192": "\u20D7", ".": "\u0307", "\u02D9": "\u0307", "\u00A8": "\u0308", "\u02C7": "\u030C", "\u02D8": "\u0306", "\u00B4": "\u0301", "`": "\u0300" };

/** Accent as a combining character (OMML m:acc). */
export function combiningAccent(text: string): string {
  return COMBINING[text] ?? text;
}

/** Replace MathJax private-use glyphs with standard Unicode characters. */
export function portableText(text: string): string {
  return text.replace(/[\uE000-\uF8FF]/g, (c) => PUA[c.codePointAt(0)!] ?? (c.codePointAt(0)! >= 0xe400 && c.codePointAt(0)! <= 0xe4ff ? "→" : ""));
}

/** Map an accent character as used inside <mover accent> to its spacing accent. */
export function portableAccent(text: string): string {
  return ACCENTS[text] ?? text;
}

/**
 * Unicode Mathematical Alphanumeric Symbols for MathML variants. Office readers
 * apply variant attributes unevenly (LibreOffice ignores mathvariant; OMML
 * m:scr/m:sty are dropped by several DOCX readers), while 𝐯 ℝ 𝔤 𝒜 render anywhere.
 */
const ALPHA: Record<string, { upper: number; lower?: number; holes: Record<string, number> }> = {
  "double-struck": { upper: 0x1d538, lower: 0x1d552, holes: { C: 0x2102, H: 0x210d, N: 0x2115, P: 0x2119, Q: 0x211a, R: 0x211d, Z: 0x2124 } },
  "-tex-calligraphic": { upper: 0x1d49c, holes: { B: 0x212c, E: 0x2130, F: 0x2131, H: 0x210b, I: 0x2110, L: 0x2112, M: 0x2133, R: 0x211b } },
  script: { upper: 0x1d49c, lower: 0x1d4b6, holes: { B: 0x212c, E: 0x2130, F: 0x2131, H: 0x210b, I: 0x2110, L: 0x2112, M: 0x2133, R: 0x211b, e: 0x212f, g: 0x210a, o: 0x2134 } },
  fraktur: { upper: 0x1d504, lower: 0x1d51e, holes: { C: 0x212d, H: 0x210c, I: 0x2111, R: 0x211c, Z: 0x2128 } },
  bold: { upper: 0x1d400, lower: 0x1d41a, holes: {} },
};

export function hasMathLetters(variant: string): boolean {
  return variant in ALPHA;
}

/** Letters of `s` in the given variant (other characters unchanged). */
export function mathLetters(s: string, variant: string): string {
  const v = ALPHA[variant];
  if (!v) return s;
  return [...s].map((c) => {
    if (v.holes[c]) return String.fromCodePoint(v.holes[c]!);
    if (c >= "A" && c <= "Z") return String.fromCodePoint(v.upper + c.charCodeAt(0) - 65);
    if (v.lower && c >= "a" && c <= "z") return String.fromCodePoint(v.lower + c.charCodeAt(0) - 97);
    return c;
  }).join("");
}
