/**
 * DOCX output for lists (real Word numbering), task lists, code blocks and
 * callouts. Kept apart from document-xml.ts so each block stays readable.
 */
import { tokenizeLine } from "../../core/code-highlight/index.js";
import type { SupportedCodeLanguage } from "../../core/model/types.js";
import type { XmlWriter } from "../xml/writer.js";
import { CODE_STYLE, calloutStyle, taskMarker } from "../rich-style.js";

type Node = Record<string, unknown>;

/** What the body writer needs from the rest of the export (links, footnotes…). */
export interface DocxContext {
  /** rId → external URL, for word/_rels/document.xml.rels. */
  links: Map<string, string>;
  /** List instances (numId → abstract list), so each list restarts its numbering. */
  lists: Array<{ numId: number; abstractId: number }>;
  writeBlock(w: XmlWriter, block: Node): void;
  writeInline(w: XmlWriter, inline: Node): void;
}

/** Abstract list definitions in word/numbering.xml. */
const ABSTRACT_DECIMAL = 1;
const ABSTRACT_BULLET = 2;
/** Task lists: indented like bullets but without a bullet glyph (the box is the marker). */
const ABSTRACT_TASK = 3;

export function writeList(w: XmlWriter, ctx: DocxContext, block: Node, level = 0, inherited?: string): void {
  const items = (block.items as Node[] | undefined) ?? [];
  const isTask = items.some((it) => typeof it.checked === "boolean");
  const abstractId = isTask ? ABSTRACT_TASK : block.kind === "ordered" ? ABSTRACT_DECIMAL : ABSTRACT_BULLET;
  // A new top-level list (or a nested list of another kind) gets its own instance.
  let numId = inherited;
  if (!numId || level === 0) {
    const n = ctx.lists.length + 1;
    ctx.lists.push({ numId: n, abstractId });
    numId = String(n);
  }
  for (const item of items) {
    w.open("w:p");
    w.open("w:pPr").open("w:numPr").selfClose("w:ilvl", { "w:val": String(Math.min(level, 8)) }).selfClose("w:numId", { "w:val": numId }).close().close();
    if (typeof item.checked === "boolean") {
      w.open("w:r").open("w:t", { "xml:space": "preserve" }).text(`${taskMarker(item.checked)} `).close().close();
    }
    const content = (item.content as Node[] | undefined) ?? [];
    for (const c of content) ctx.writeInline(w, c);
    if (!content.length) w.open("w:r").open("w:t").text("").close().close();
    w.close();
    if (item.nested) {
      const nested = item.nested as Node;
      const sameKind = (nested.kind === "ordered") === (block.kind === "ordered");
      writeList(w, ctx, nested, level + 1, sameKind ? numId : undefined);
    }
  }
}

/** One paragraph per line, monospace, syntax colours from the shared tokenizer. */
export function writeCodeBlock(w: XmlWriter, block: Node): void {
  const lines = String(block.code ?? "").split("\n");
  const language = (block.language as SupportedCodeLanguage) ?? "plain";
  const first = Number(block.lineStart ?? 1);
  const width = String(first + lines.length - 1).length;
  lines.forEach((line, i) => {
    w.open("w:p");
    w.open("w:pPr").selfClose("w:pStyle", { "w:val": "CodeBlock" }).close();
    if (block.showLineNumbers !== false) codeRun(w, `${String(first + i).padStart(width)}  `, CODE_STYLE.lineNumber);
    for (const t of tokenizeLine(line, language)) codeRun(w, t.text, t.colorHex.replace("#", ""));
    if (!line) w.open("w:r").open("w:t").text("").close().close();
    w.close();
  });
}

function codeRun(w: XmlWriter, text: string, color: string): void {
  w.open("w:r");
  w.open("w:rPr").selfClose("w:color", { "w:val": color.toUpperCase() }).close();
  w.open("w:t", { "xml:space": "preserve" }).text(text).close();
  w.close();
}

/**
 * A one-cell table: tinted background, thick accent bar on the left, bold title.
 * Word and LibreOffice both render cell shading and borders faithfully.
 */
export function writeCallout(w: XmlWriter, ctx: DocxContext, block: Node): void {
  const style = calloutStyle(block.variant);
  w.open("w:tbl");
  w.open("w:tblPr");
  w.selfClose("w:tblW", { "w:w": "5000", "w:type": "pct" });
  w.open("w:tblBorders");
  for (const side of ["top", "bottom", "right", "insideH", "insideV"]) w.selfClose(`w:${side}`, { "w:val": "nil" });
  w.selfClose("w:left", { "w:val": "single", "w:sz": "24", "w:space": "0", "w:color": style.accent });
  w.close();
  w.open("w:tblCellMar");
  w.selfClose("w:top", { "w:w": "100", "w:type": "dxa" });
  w.selfClose("w:left", { "w:w": "180", "w:type": "dxa" });
  w.selfClose("w:bottom", { "w:w": "100", "w:type": "dxa" });
  w.selfClose("w:right", { "w:w": "180", "w:type": "dxa" });
  w.close();
  w.close(); // tblPr
  w.open("w:tblGrid").selfClose("w:gridCol", { "w:w": "9638" }).close();
  w.open("w:tr").open("w:tc");
  w.open("w:tcPr").selfClose("w:shd", { "w:val": "clear", "w:color": "auto", "w:fill": style.tint }).close();
  w.open("w:p");
  w.open("w:r");
  w.open("w:rPr").selfClose("w:b").selfClose("w:color", { "w:val": style.accent }).close();
  w.open("w:t", { "xml:space": "preserve" }).text(String(block.title || style.label)).close();
  w.close().close();
  const children = (block.children as Node[] | undefined) ?? [];
  for (const c of children) ctx.writeBlock(w, c);
  w.close().close(); // tc, tr
  w.close(); // tbl
  // Word merges adjacent tables: an empty paragraph keeps the callout separate.
  w.open("w:p").close();
}

/** word/numbering.xml: decimal, bullet and task (no glyph) lists, 9 levels each. */
export function buildNumbering(lists: DocxContext["lists"]): string {
  const levels = (kind: "decimal" | "bullet" | "none"): string => {
    let out = "";
    for (let l = 0; l < 9; l++) {
      const fmt = kind === "decimal" ? "decimal" : kind === "bullet" ? "bullet" : "none";
      const text = kind === "decimal" ? `%${l + 1}.` : kind === "bullet" ? ["\u2022", "\u25E6", "\u25AA"][l % 3]! : "";
      const ind = 360 * (l + 1);
      out += `<w:lvl w:ilvl="${l}"><w:start w:val="1"/><w:numFmt w:val="${fmt}"/>${kind === "none" ? '<w:suff w:val="nothing"/>' : ""}<w:lvlText w:val="${text}"/><w:lvlJc w:val="left"/>`
        + `<w:pPr><w:ind w:left="${ind}" w:hanging="${kind === "none" ? 0 : 360}"/></w:pPr></w:lvl>`;
    }
    return out;
  };
  return '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
    + '<w:numbering xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">'
    + `<w:abstractNum w:abstractNumId="1"><w:multiLevelType w:val="multilevel"/>${levels("decimal")}</w:abstractNum>`
    + `<w:abstractNum w:abstractNumId="2"><w:multiLevelType w:val="multilevel"/>${levels("bullet")}</w:abstractNum>`
    + `<w:abstractNum w:abstractNumId="3"><w:multiLevelType w:val="multilevel"/>${levels("none")}</w:abstractNum>`
    + lists.map((l) => `<w:num w:numId="${l.numId}"><w:abstractNumId w:val="${l.abstractId}"/>`
      + '<w:lvlOverride w:ilvl="0"><w:startOverride w:val="1"/></w:lvlOverride></w:num>').join("")
    + "</w:numbering>";
}
