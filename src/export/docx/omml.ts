/**
 * LaTeX → Office Math Markup Language (OMML), so equations exported to DOCX are
 * native, editable Word equations. The TeX is parsed by MathJax (same engine as
 * the editor and the PDF) and its MathML tree is mapped to OMML elements.
 */
import { requireMathEngine } from "../../core/math/registry.js";
import { combiningAccent, hasMathLetters, mathLetters, portableText } from "../../core/math/portable.js";
import type { MmlNode } from "@mathjax/src/js/core/MmlTree/MmlNode.js";

export const OMML_NS = "http://schemas.openxmlformats.org/officeDocument/2006/math";

type Node = MmlNode & { isInferred?: boolean; getText?: () => string };

const NARY = new Set(["∑", "∏", "∐", "∫", "∬", "∭", "∮", "∯", "∰", "⋃", "⋂", "⋁", "⋀", "⨁", "⨂", "⨀", "⨄", "⨆"]);

function esc(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

function kids(n: Node): Node[] {
  const out: Node[] = [];
  for (const c of (n.childNodes ?? []) as Node[]) {
    if (!c) continue;
    if (c.isInferred) out.push(...kids(c));
    else out.push(c);
  }
  return out;
}

function child(n: Node, i: number): Node | null {
  const c = ((n.childNodes ?? []) as Array<Node | null>)[i] ?? null;
  return c;
}

function textOf(n: Node): string {
  if (n.kind === "text") return n.getText?.() ?? "";
  return kids(n).map(textOf).join("");
}

function attr(n: Node, name: string): unknown {
  return (n.attributes as unknown as { get(k: string): unknown }).get(name);
}

/** Unwrap single-child wrappers (mrow, TeXAtom, mstyle) to reach a token. */
function core(n: Node | null): Node | null {
  let c = n;
  while (c && ["mrow", "TeXAtom", "mstyle", "mpadded"].includes(c.kind)) {
    const k = kids(c);
    if (k.length !== 1) break;
    c = k[0]!;
  }
  return c;
}

function naryChar(base: Node | null): string | null {
  const c = core(base);
  if (!c || c.kind !== "mo") return null;
  const t = textOf(c);
  return NARY.has(t) || attr(c, "largeop") === true ? t : null;
}

/** MathML mathvariant → OMML script (`m:scr`) and style (`m:sty`). */
const VARIANTS: Record<string, { scr?: string; sty?: string }> = {
  normal: { sty: "p" },
  bold: { sty: "b" },
  italic: { sty: "i" },
  "bold-italic": { sty: "bi" },
  "double-struck": { scr: "double-struck", sty: "p" },
  script: { scr: "script", sty: "p" },
  "bold-script": { scr: "script", sty: "b" },
  fraktur: { scr: "fraktur", sty: "p" },
  "bold-fraktur": { scr: "fraktur", sty: "b" },
  "sans-serif": { scr: "sans-serif", sty: "p" },
  "bold-sans-serif": { scr: "sans-serif", sty: "b" },
  "sans-serif-italic": { scr: "sans-serif", sty: "i" },
  "sans-serif-bold-italic": { scr: "sans-serif", sty: "bi" },
  monospace: { scr: "monospace", sty: "p" },
  // MathJax's calligraphic (\mathcal) is a script style.
  "-tex-calligraphic": { scr: "script", sty: "p" },
  "-tex-bold-calligraphic": { scr: "script", sty: "b" },
};

/**
 * A math run. `variant` is the MathML mathvariant; `upright` forces plain style
 * when no variant says otherwise (operators, text, multi-letter identifiers).
 */
function run(text: string, variant: unknown, upright: boolean): string {
  // Invisible operators (function application, invisible times, …) carry no glyph.
  text = portableText(text.replace(/[\u2061-\u2064]/g, ""));
  if (!text) return "";
  let v = typeof variant === "string" ? VARIANTS[variant] : undefined;
  if (typeof variant === "string" && hasMathLetters(variant)) {
    // 𝐯 ℝ 𝔤 𝒜 as Unicode math letters: readers that drop m:scr/m:sty still show
    // them styled. Upright so Word does not slant them again.
    text = mathLetters(text, variant);
    if (!/[A-Za-z0-9]/.test(text)) v = { sty: "p" };
  }
  const scr = v?.scr ? `<m:scr m:val="${v.scr}"/>` : "";
  const styVal = v?.sty ?? (upright ? "p" : undefined);
  const sty = styVal ? `<m:sty m:val="${styVal}"/>` : "";
  const rPr = scr || sty ? `<m:rPr>${scr}${sty}</m:rPr>` : "";
  return `<m:r>${rPr}<m:t xml:space="preserve">${esc(text)}</m:t></m:r>`;
}

const SCRIPTS = new Set(["msub", "msup", "msubsup"]);

const RELATIONS = new Set([..."=<>≤≥≠≈≡∼≃≅∝≪≫∈∉∋⊂⊃⊆⊇→←↔⇒⇐⇔⟶⟵⟹⟸⟺↦∣∥⊥≺≻⪯⪰"]);
/** TeX relation class (mo texClass REL = 3) or a well-known relation symbol. */
function isRelation(n: Node): boolean {
  const c = core(n);
  if (!c || c.kind !== "mo") return false;
  return (c as unknown as { texClass?: number }).texClass === 3 || RELATIONS.has(textOf(c));
}

const arg = (tag: string, n: Node | null): string => `<m:${tag}>${n ? conv(n) : ""}</m:${tag}>`;

function nary(chr: string, sub: Node | null, sup: Node | null, body: string, undOvr: boolean): string {
  const pr = `<m:naryPr><m:chr m:val="${esc(chr)}"/><m:limLoc m:val="${undOvr ? "undOvr" : "subSup"}"/>${sub ? "" : "<m:subHide m:val=\"1\"/>"}${sup ? "" : "<m:supHide m:val=\"1\"/>"}</m:naryPr>`;
  return `<m:nary>${pr}${arg("sub", sub)}${arg("sup", sup)}<m:e>${body}</m:e></m:nary>`;
}

function isFence(n: Node | undefined): boolean {
  return !!n && n.kind === "mo" && (attr(n, "fence") === true || attr(n, "stretchy") === true);
}

function convSeq(list: Node[]): string {
  const chunks: string[] = [];
  for (let i = 0; i < list.length; i++) {
    const n = list[i]!;
    // A large operator followed by its operand: put the operand in the n-ary body.
    const base = n.kind === "msubsup" || n.kind === "munderover" || n.kind === "msub" || n.kind === "munder" || n.kind === "msup" || n.kind === "mover" ? child(n, 0) : n.kind === "mo" ? n : null;
    const chr = base ? naryChar(base) : null;
    if (chr) {
      const under = n.kind === "munder" || n.kind === "munderover";
      const sub = n.kind === "msub" || n.kind === "msubsup" || n.kind === "munder" || n.kind === "munderover" ? child(n, 1) : null;
      const sup = n.kind === "msup" || n.kind === "mover" ? child(n, 1) : n.kind === "msubsup" || n.kind === "munderover" ? child(n, 2) : null;
      // The operand runs up to the next relation (∑ xᵢ = 5 → body "xᵢ", then "= 5").
      let end = i + 1;
      while (end < list.length && !isRelation(list[end]!)) end++;
      chunks.push(nary(chr, sub, sup, convSeq(list.slice(i + 1, end)), under));
      chunks.push(convSeq(list.slice(end)));
      return chunks.join("");
    }
    // Function application (\sin x, \lim_{x\to0} f, \max(a,b), \log_2 n). Word
    // writes these as m:func (name + argument); without it LibreOffice's DOCX import
    // mis-nests the parts (e.g. lim pulled into the following fraction).
    const fn = functionName(list, i);
    if (fn) {
      const start = i + fn;
      const end = argumentEnd(list, start);
      chunks.push(`<m:func><m:fName>${conv(n)}</m:fName><m:e>${convSeq(list.slice(start, end))}</m:e></m:func>`);
      i = end - 1;
      continue;
    }
    // mhchem (and \vphantom tricks) put scripts on an empty base; Word would draw a
    // placeholder box, so attach the script to the preceding element instead.
    if (SCRIPTS.has(n.kind) && chunks.length && conv(child(n, 0) ?? n).trim() === "") {
      chunks.push(scripts(n, chunks.pop()!));
      continue;
    }
    chunks.push(conv(n));
  }
  return chunks.join("");
}

function isApplyFunction(n: Node): boolean {
  return n.kind === "mo" && textOf(n) === "\u2061";
}

const SCRIPTED = new Set(["msub", "msup", "msubsup", "munder", "mover", "munderover"]);

/**
 * Is list[i] a function name? Returns how many nodes the name takes (1, or 2
 * with the invisible U+2061 MathJax adds after \sin, \log…), or 0.
 * \lim, \max, \det… come as a multi-letter operator `mo` (possibly scripted).
 */
function functionName(list: Node[], i: number): number {
  const n = list[i]!;
  if (isApplyFunction(n)) return 0;
  if (i + 1 < list.length && isApplyFunction(list[i + 1]!)) return 2;
  const base = SCRIPTED.has(n.kind) ? child(n, 0) : n;
  return base?.kind === "mo" && /^[A-Za-z]{2,}$/.test(textOf(base)) ? 1 : 0;
}

/** End (exclusive) of a function argument: one element, or a whole (…) group. */
function argumentEnd(list: Node[], start: number): number {
  const first = list[start];
  if (!first || isRelation(first) || isApplyFunction(first)) return start;
  const open = first.kind === "mo" && (first as unknown as { texClass?: number }).texClass === 4;
  if (!open) return start + 1;
  let depth = 0;
  for (let k = start; k < list.length; k++) {
    const tc = list[k]!.kind === "mo" ? (list[k] as unknown as { texClass?: number }).texClass : undefined;
    if (tc === 4) depth++;
    else if (tc === 5 && --depth === 0) return k + 1;
  }
  return start + 1; // unbalanced: just the bracket
}

function scripts(n: Node, base: string): string {
  const e = `<m:e>${base}</m:e>`;
  if (n.kind === "msup") return `<m:sSup>${e}${arg("sup", child(n, 1))}</m:sSup>`;
  if (n.kind === "msub") return `<m:sSub>${e}${arg("sub", child(n, 1))}</m:sSub>`;
  return `<m:sSubSup>${e}${arg("sub", child(n, 1))}${arg("sup", child(n, 2))}</m:sSubSup>`;
}

function conv(n: Node): string {
  switch (n.kind) {
    case "text":
      return run(n.getText?.() ?? "", undefined, false);
    case "mi": {
      const t = textOf(n);
      return run(t, attr(n, "mathvariant"), [...t].length > 1);
    }
    case "mn":
      return run(textOf(n), attr(n, "mathvariant"), false);
    case "mo":
      return run(textOf(n), attr(n, "mathvariant"), true);
    case "mtext":
    case "ms":
      return run(textOf(n), attr(n, "mathvariant"), true);
    case "mspace":
      return run("\u2009", undefined, true);
    case "mphantom":
    case "none":
    case "mprescripts":
      return "";
    case "mfrac": {
      const lt = (n.attributes as unknown as { getExplicit(k: string): unknown }).getExplicit("linethickness");
      const pr = lt !== undefined && parseFloat(String(lt)) === 0 ? "<m:fPr><m:type m:val=\"noBar\"/></m:fPr>" : "";
      return `<m:f>${pr}${arg("num", child(n, 0))}${arg("den", child(n, 1))}</m:f>`;
    }
    case "msqrt":
      return `<m:rad><m:radPr><m:degHide m:val="1"/></m:radPr><m:deg/><m:e>${convSeq(kids(n))}</m:e></m:rad>`;
    case "mroot":
      return `<m:rad>${arg("deg", child(n, 1))}${arg("e", child(n, 0))}</m:rad>`;
    case "msup":
      return `<m:sSup>${arg("e", child(n, 0))}${arg("sup", child(n, 1))}</m:sSup>`;
    case "msub":
      return `<m:sSub>${arg("e", child(n, 0))}${arg("sub", child(n, 1))}</m:sSub>`;
    case "msubsup":
      return `<m:sSubSup>${arg("e", child(n, 0))}${arg("sub", child(n, 1))}${arg("sup", child(n, 2))}</m:sSubSup>`;
    case "mover": {
      const over = core(child(n, 1));
      if (attr(n, "accent") === true && over && over.kind === "mo") {
        return `<m:acc><m:accPr><m:chr m:val="${esc(combiningAccent(textOf(over)))}"/></m:accPr>${arg("e", child(n, 0))}</m:acc>`;
      }
      return `<m:limUpp>${arg("e", child(n, 0))}${arg("lim", child(n, 1))}</m:limUpp>`;
    }
    case "munder":
      return `<m:limLow>${arg("e", child(n, 0))}${arg("lim", child(n, 1))}</m:limLow>`;
    case "munderover":
      return `<m:limUpp><m:e><m:limLow>${arg("e", child(n, 0))}${arg("lim", child(n, 1))}</m:limLow></m:e>${arg("lim", child(n, 2))}</m:limUpp>`;
    case "mtable": {
      const rows = kids(n).filter((r) => r.kind === "mtr" || r.kind === "mlabeledtr");
      const cols = Math.max(1, ...rows.map((r) => kids(r).filter((c) => c.kind === "mtd").length));
      const body = rows.map((r) => `<m:mr>${kids(r).filter((c) => c.kind === "mtd").map((c) => `<m:e>${convSeq(kids(c))}</m:e>`).join("")}</m:mr>`).join("");
      return `<m:m><m:mPr><m:mcs><m:mc><m:mcPr><m:count m:val="${cols}"/><m:mcJc m:val="center"/></m:mcPr></m:mc></m:mcs></m:mPr>${body}</m:m>`;
    }
    case "menclose":
      return `<m:borderBox><m:e>${convSeq(kids(n))}</m:e></m:borderBox>`;
    case "semantics":
      return child(n, 0) ? conv(child(n, 0)!) : "";
    case "mrow":
    case "inferredMrow": {
      const k = kids(n);
      // \left( … \right) → delimiter object
      if (k.length >= 2 && isFence(k[0]) && isFence(k[k.length - 1]) && attr(k[0]!, "fence") === true) {
        const beg = textOf(k[0]!);
        const end = textOf(k[k.length - 1]!);
        const pr = `<m:dPr><m:begChr m:val="${esc(beg)}"/><m:endChr m:val="${esc(end)}"/></m:dPr>`;
        return `<m:d>${pr}<m:e>${convSeq(k.slice(1, -1))}</m:e></m:d>`;
      }
      return convSeq(k);
    }
    default:
      return convSeq(kids(n));
  }
}

/**
 * OMML for a LaTeX formula: `<m:oMathPara>` when display, `<m:oMath>` otherwise.
 * Returns null when the LaTeX is invalid (caller falls back to plain text).
 * The `m` prefix must be bound to {@link OMML_NS} on the document root.
 */
export function latexToOmml(latex: string, display = false): string | null {
  const engine = requireMathEngine(); // throws a clear error when called before loading
  let tree: MmlNode;
  try {
    tree = engine.latexToMmlTree(latex, display);
  } catch {
    return null;
  }
  const math = `<m:oMath>${convSeq(kids(tree as Node))}</m:oMath>`;
  return display ? `<m:oMathPara>${math}</m:oMathPara>` : math;
}
