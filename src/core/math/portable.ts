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
