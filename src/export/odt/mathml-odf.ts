/**
 * MathJax MathML → MathML that LibreOffice Math imports faithfully.
 *
 * LibreOffice converts imported MathML to its own StarMath language, and a few
 * shapes MathJax emits break that conversion (verified with LibreOffice 26.2):
 * - several children directly under <math> become separate lines;
 * - an unpaired "{" (cases) becomes a bare `lbrace` error unless marked as fence;
 * - a lone stretchy <mo> (mhchem arrows) becomes an empty `left … right`;
 * - scripts on an empty/phantom base (mhchem subscripts) lose their base;
 * - `linethickness="0"` (\binom) is ignored, so a fraction bar is drawn;
 * - `<mover accent="true">` drops the accent; without the flag it is kept;
 * - `mathvariant` is ignored, so \mathbb etc. need Unicode math letters.
 */
import { portableAccent, portableText } from "../../core/math/portable.js";

interface El { tag: string; attrs: Record<string, string>; kids: Array<El | string> }

const ENT: Record<string, string> = { lt: "<", gt: ">", amp: "&", quot: '"', apos: "'" };

function decode(t: string): string {
  return t.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e: string) => {
    if (e[0] === "#") return String.fromCodePoint(e[1] === "x" || e[1] === "X" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10));
    return ENT[e] ?? m;
  });
}

function encode(t: string): string {
  return t.replace(/[&<>"]/g, (c) => `&${({ "&": "amp", "<": "lt", ">": "gt", '"': "quot" } as Record<string, string>)[c]};`)
    .replace(/[^\x20-\x7e]/gu, (c) => `&#x${c.codePointAt(0)!.toString(16).toUpperCase()};`);
}

function parse(xml: string): El {
  const root: El = { tag: "#root", attrs: {}, kids: [] };
  const stack: El[] = [root];
  const re = /<(\/?)([a-zA-Z][\w:-]*)((?:\s+[\w:-]+="[^"]*")*)\s*(\/?)>|([^<]+)/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(xml))) {
    const top = stack[stack.length - 1]!;
    if (m[5] !== undefined) {
      if (m[5].trim()) top.kids.push(decode(m[5].trim()));
    } else if (m[1]) {
      if (stack.length > 1) stack.pop();
    } else {
      const attrs: Record<string, string> = {};
      for (const a of m[3]!.matchAll(/([\w:-]+)="([^"]*)"/g)) attrs[a[1]!] = decode(a[2]!);
      const el: El = { tag: m[2]!, attrs, kids: [] };
      top.kids.push(el);
      if (!m[4]) stack.push(el);
    }
  }
  return root;
}

function serialize(n: El | string): string {
  if (typeof n === "string") return encode(n);
  const attrs = Object.entries(n.attrs).map(([k, v]) => ` ${k}="${encode(v)}"`).join("");
  return `<${n.tag}${attrs}>${n.kids.map(serialize).join("")}</${n.tag}>`;
}

const text = (n: El | string): string => (typeof n === "string" ? n : n.kids.map(text).join(""));
const el = (tag: string, kids: Array<El | string>, attrs: Record<string, string> = {}): El => ({ tag, attrs, kids });
const isEmpty = (n: El | string | undefined): boolean => !n || (typeof n !== "string" && n.tag !== "mspace" && n.kids.every(isEmpty) && !text(n));

const BRACKETS = new Set(["(", ")", "[", "]", "{", "}", "|", "‖", "⟨", "⟩", "⌊", "⌋", "⌈", "⌉"]);
const SCRIPT_TAGS = new Set(["msub", "msup", "msubsup"]);
/** Elements whose children form a sequence (empty items can be dropped safely). */
const SEQUENCE_TAGS = new Set(["mrow", "math", "mtd", "msqrt", "mstyle", "mpadded", "mphantom", "menclose", "semantics"]);

/** Unicode Mathematical Alphanumeric Symbols for the variants LibreOffice ignores. */
const ALPHA: Record<string, { upper: number; lower?: number; holes: Record<string, number> }> = {
  "double-struck": { upper: 0x1d538, lower: 0x1d552, holes: { C: 0x2102, H: 0x210d, N: 0x2115, P: 0x2119, Q: 0x211a, R: 0x211d, Z: 0x2124 } },
  "-tex-calligraphic": { upper: 0x1d49c, holes: { B: 0x212c, E: 0x2130, F: 0x2131, H: 0x210b, I: 0x2110, L: 0x2112, M: 0x2133, R: 0x211b } },
  script: { upper: 0x1d49c, lower: 0x1d4b6, holes: { B: 0x212c, E: 0x2130, F: 0x2131, H: 0x210b, I: 0x2110, L: 0x2112, M: 0x2133, R: 0x211b, e: 0x212f, g: 0x210a, o: 0x2134 } },
  fraktur: { upper: 0x1d504, lower: 0x1d51e, holes: { C: 0x212d, H: 0x210c, I: 0x2111, R: 0x211c, Z: 0x2128 } },
  bold: { upper: 0x1d400, lower: 0x1d41a, holes: {} },
};

function styleLetters(s: string, variant: string): string {
  const v = ALPHA[variant];
  if (!v) return s;
  return [...s].map((c) => {
    if (v.holes[c]) return String.fromCodePoint(v.holes[c]!);
    if (c >= "A" && c <= "Z") return String.fromCodePoint(v.upper + c.charCodeAt(0) - 65);
    if (v.lower && c >= "a" && c <= "z") return String.fromCodePoint(v.lower + c.charCodeAt(0) - 97);
    return c;
  }).join("");
}

function fix(n: El): El {
  // Children first; strings are cleaned of private-use and invisible operators.
  const kids: Array<El | string> = [];
  const sequence = SEQUENCE_TAGS.has(n.tag);
  for (const k of n.kids) {
    if (typeof k === "string") {
      const t = portableText(k.replace(/[\u2061-\u2064]/g, ""));
      if (t) kids.push(t);
      continue;
    }
    if (k.tag === "mphantom") continue;
    const f = fix(k);
    if (f.tag === "mpadded") { kids.push(...f.kids); continue; }
    // mhchem: a script on an empty base takes the previous sibling as its base.
    if (SCRIPT_TAGS.has(f.tag) && isEmpty(f.kids[0]) && kids.length) {
      f.kids[0] = kids.pop()!;
    }
    if (sequence && f.tag === "mrow" && isEmpty(f)) continue;
    // A lone operator wrapped in its own <mrow> (\binom, \big…): unwrap so it can fence.
    const only = f.kids[0];
    if (sequence && f.tag === "mrow" && f.kids.length === 1 && typeof only !== "string" && only!.tag === "mo") { kids.push(only!); continue; }
    if (sequence && f.tag === "mo" && !text(f) && f.attrs.fence !== "true") continue;
    kids.push(f);
  }
  n.kids = kids;
  const a = n.attrs;
  if (n.tag === "mi" && a.mathvariant && ALPHA[a.mathvariant]) {
    n.kids = [styleLetters(text(n), a.mathvariant)];
    delete a.mathvariant;
  }
  // "normal" only matters for letters; on symbols (∞) it becomes `nitalic`, which
  // breaks LibreOffice's layout of limits (\sum_{…}^{\infty}).
  if (a.mathvariant === "normal" && !/[A-Za-z]/.test(text(n))) delete a.mathvariant;
  if (n.tag === "mo" && a.stretchy === "true" && a.fence !== "true" && !BRACKETS.has(text(n))) delete a.stretchy;
  // Named operators (\lim, \max, \det…): LibreOffice keeps only the first letter of an <mo>.
  if (n.tag === "mo" && /^[A-Za-z]{2,}$/.test(text(n))) return el("mi", n.kids);
  if (n.tag === "mover" || n.tag === "munder") {
    delete a.accent;
    const acc = n.kids[1];
    if (acc && typeof acc !== "string" && acc.tag === "mo") acc.kids = [portableAccent(text(acc)).replace("\u20D7", "\u2192")];
  }
  if (n.tag === "mfrac" && a.linethickness !== undefined && parseFloat(a.linethickness) === 0) {
    // \binom and friends: LibreOffice ignores linethickness, use a one-column table.
    return el("mtable", n.kids.map((k) => el("mtr", [el("mtd", [k])])));
  }
  if (n.tag === "mrow") {
    // cases: "{" … <mo fence></mo> must both be fences to become left lbrace … right none.
    const first = n.kids[0];
    const last = n.kids[n.kids.length - 1];
    if (first && last && first !== last && typeof first !== "string" && typeof last !== "string"
      && first.tag === "mo" && BRACKETS.has(text(first)) && last.tag === "mo"
      && (last.attrs.fence === "true" || BRACKETS.has(text(last)))) {
      // Also \left( … \right) and matrix parentheses: stretch around the content.
      first.attrs.fence = "true";
      first.attrs.stretchy = "true";
      last.attrs.stretchy = "true";
    }
  }
  return n;
}

/** MathML for an ODF formula object (single <mrow> in <semantics>, TeX annotation). */
export function toOdfMathml(mathml: string, latex: string): string {
  const root = parse(mathml);
  const math = root.kids.find((k): k is El => typeof k !== "string" && k.tag === "math");
  if (!math) return mathml;
  const body = fix(el("mrow", math.kids));
  const semantics = el("semantics", [body, el("annotation", [latex], { encoding: "application/x-tex" })]);
  return serialize(el("math", [semantics], { xmlns: "http://www.w3.org/1998/Math/MathML", ...(math.attrs.display ? { display: math.attrs.display } : {}) }));
}
