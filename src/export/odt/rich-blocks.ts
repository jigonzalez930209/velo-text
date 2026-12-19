/**
 * ODT output for marks (automatic text styles), task lists, code blocks and
 * callouts, plus the named styles they rely on.
 */
import { tokenizeLine } from "../../core/code-highlight/index.js";
import type { SupportedCodeLanguage } from "../../core/model/types.js";
import type { XmlWriter } from "../xml/writer.js";
import { CALLOUT_STYLES, CODE_STYLE, calloutStyle, taskMarker } from "../rich-style.js";

type Node = Record<string, unknown>;

export interface OdtContext {
  styles: TextStyles;
  writeBlock(w: XmlWriter, block: Node): void;
  writeInline(w: XmlWriter, inline: Node): void;
}

export interface RunStyle {
  bold?: boolean;
  italic?: boolean;
  underline?: boolean;
  strike?: boolean;
  code?: boolean;
  /** Hex colour without '#'. */
  color?: string;
  sizePt?: number;
}

/**
 * One automatic text style per distinct combination of marks, named after
 * what it does (T_b_i, T_size_24, T_c2563eb…) so the output is deterministic.
 */
export class TextStyles {
  private readonly used = new Map<string, RunStyle>();

  /** Style name for a run, or undefined when the run is plain. */
  nameFor(style: RunStyle): string | undefined {
    const parts: string[] = [];
    if (style.bold) parts.push("b");
    if (style.italic) parts.push("i");
    if (style.underline) parts.push("u");
    if (style.strike) parts.push("s");
    if (style.code) parts.push("code");
    if (style.color) parts.push(`c${style.color.toLowerCase()}`);
    if (style.sizePt) parts.push(`size_${String(style.sizePt).replace(".", "_")}`);
    if (!parts.length) return undefined;
    const name = `T_${parts.join("_")}`;
    if (!this.used.has(name)) this.used.set(name, style);
    return name;
  }

  /** <style:style> elements for office:automatic-styles. */
  write(w: XmlWriter): void {
    for (const [name, s] of [...this.used].sort(([a], [b]) => a.localeCompare(b))) {
      const props: Record<string, string> = {};
      if (s.bold) Object.assign(props, { "fo:font-weight": "bold", "style:font-weight-complex": "bold" });
      if (s.italic) Object.assign(props, { "fo:font-style": "italic", "style:font-style-complex": "italic" });
      if (s.underline) Object.assign(props, { "style:text-underline-style": "solid", "style:text-underline-width": "auto", "style:text-underline-color": "font-color" });
      if (s.strike) Object.assign(props, { "style:text-line-through-style": "solid" });
      if (s.code) Object.assign(props, { "style:font-name": CODE_STYLE.fontFamily, "fo:font-family": `'${CODE_STYLE.fontFamily}'`, "fo:background-color": "#f1f5f9" });
      if (s.color) props["fo:color"] = `#${s.color}`;
      if (s.sizePt) props["fo:font-size"] = `${s.sizePt}pt`;
      w.open("style:style", { "style:name": name, "style:family": "text" }).selfClose("style:text-properties", props).close();
    }
  }
}

/** Valid font size in pt (0 < pt <= 400, one decimal), else undefined. */
export function validSize(v: unknown): number | undefined {
  return typeof v === "number" && Number.isFinite(v) && v > 0 && v <= 400 ? Math.round(v * 10) / 10 : undefined;
}

export function runStyleOf(marks: Record<string, unknown> | undefined): RunStyle {
  if (!marks) return {};
  const color = typeof marks.color === "string" && /^#?[0-9a-f]{6}$/i.test(marks.color) ? marks.color.replace("#", "") : undefined;
  return {
    bold: marks.bold === true,
    italic: marks.italic === true,
    underline: marks.underline === true,
    strike: marks.strike === true,
    code: marks.code === true,
    color,
    sizePt: validSize(marks.fontSizePt),
  };
}

export function writeList(w: XmlWriter, ctx: OdtContext, block: Node): void {
  const items = (block.items as Node[] | undefined) ?? [];
  const isTask = items.some((it) => typeof it.checked === "boolean");
  const listStyle = isTask ? "Task" : block.kind === "ordered" ? "Numbered" : "Bulleted";
  w.open("text:list", { "text:style-name": listStyle });
  for (const item of items) {
    w.open("text:list-item").open("text:p", { "text:style-name": "List_Item" });
    if (typeof item.checked === "boolean") w.text(`${taskMarker(item.checked)} `);
    for (const c of (item.content as Node[] | undefined) ?? []) ctx.writeInline(w, c);
    w.close();
    // ODF nests a sub-list inside the list item it belongs to.
    if (item.nested) writeList(w, ctx, item.nested as Node);
    w.close();
  }
  w.close();
}

export function writeCodeBlock(w: XmlWriter, ctx: OdtContext, block: Node): void {
  const lines = String(block.code ?? "").split("\n");
  const language = (block.language as SupportedCodeLanguage) ?? "plain";
  const first = Number(block.lineStart ?? 1);
  const width = String(first + lines.length - 1).length;
  lines.forEach((line, i) => {
    const style = lines.length === 1 ? "Code_Block" : i === 0 ? "Code_Block_First" : i === lines.length - 1 ? "Code_Block_Last" : "Code_Block";
    w.open("text:p", { "text:style-name": style });
    if (block.showLineNumbers !== false) span(w, ctx, `${String(first + i).padStart(width)}  `, CODE_STYLE.lineNumber);
    for (const t of tokenizeLine(line, language)) span(w, ctx, t.text, t.colorHex.replace("#", ""));
    w.close();
  });
}

function span(w: XmlWriter, ctx: OdtContext, text: string, color: string): void {
  const name = ctx.styles.nameFor({ color });
  w.open("text:span", { "text:style-name": name! });
  writeSpaced(w, text);
  w.close();
}

/**
 * Text with its spaces kept: ODF collapses runs of spaces and drops leading or
 * trailing ones, so those are written as <text:s> (always a literal space).
 */
export function writeSpaced(w: XmlWriter, text: string): void {
  const re = / {2,}|^ | $|\t/g;
  let last = 0;
  for (let m = re.exec(text); m; m = re.exec(text)) {
    if (m.index > last) w.text(text.slice(last, m.index));
    if (m[0] === "\t") w.selfClose("text:tab");
    else w.selfClose("text:s", m[0].length > 1 ? { "text:c": String(m[0].length) } : {});
    last = m.index + m[0].length;
  }
  if (last < text.length) w.text(text.slice(last));
}

export function writeCallout(w: XmlWriter, ctx: OdtContext, block: Node): void {
  const variant = CALLOUT_STYLES[block.variant as keyof typeof CALLOUT_STYLES] ? String(block.variant) : "info";
  const style = calloutStyle(variant);
  w.open("table:table", { "table:name": String(block.id), "table:style-name": "Callout" });
  w.selfClose("table:table-column", { "table:style-name": "Callout_Column" });
  w.open("table:table-row").open("table:table-cell", { "table:style-name": `Callout_${variant}`, "office:value-type": "string" });
  w.open("text:p", { "text:style-name": `Callout_Title_${variant}` }).text(String(block.title || style.label)).close();
  const children = (block.children as Node[] | undefined) ?? [];
  for (const c of children) ctx.writeBlock(w, c);
  w.close().close().close();
}

/** Automatic styles for callout tables (content.xml). */
export function writeCalloutAutomaticStyles(w: XmlWriter): void {
  w.open("style:style", { "style:name": "Callout", "style:family": "table" });
  w.selfClose("style:table-properties", { "style:width": "17cm", "table:align": "margins", "fo:margin-top": "0.2cm", "fo:margin-bottom": "0.3cm" });
  w.close();
  w.open("style:style", { "style:name": "Callout_Column", "style:family": "table-column" });
  w.selfClose("style:table-column-properties", { "style:column-width": "17cm" });
  w.close();
  for (const [variant, s] of Object.entries(CALLOUT_STYLES)) {
    w.open("style:style", { "style:name": `Callout_${variant}`, "style:family": "table-cell" });
    w.selfClose("style:table-cell-properties", {
      "fo:background-color": `#${s.tint}`,
      "fo:border-left": `0.06cm solid #${s.accent}`,
      "fo:border-top": "none",
      "fo:border-right": "none",
      "fo:border-bottom": "none",
      "fo:padding-left": "0.3cm",
      "fo:padding-right": "0.3cm",
      "fo:padding-top": "0.18cm",
      "fo:padding-bottom": "0.18cm",
    });
    w.close();
  }
}

/** Named styles (styles.xml): headings, lists, code, callout titles, links. */
export function writeRichNamedStyles(w: XmlWriter): void {
  const HEADING_PT = [20, 16, 14, 13, 12, 11];
  HEADING_PT.forEach((pt, i) => {
    w.open("style:style", { "style:name": `Heading_${i + 1}`, "style:display-name": `Heading ${i + 1}`, "style:family": "paragraph", "style:parent-style-name": "Standard", "style:next-style-name": "Standard", "style:default-outline-level": String(i + 1) });
    w.selfClose("style:paragraph-properties", { "fo:margin-top": "0.42cm", "fo:margin-bottom": "0.21cm", "fo:keep-with-next": "always" });
    w.selfClose("style:text-properties", { "fo:font-size": `${pt}pt`, "fo:font-weight": "bold", "style:font-weight-complex": "bold" });
    w.close();
  });
  w.open("style:style", { "style:name": "Quotations", "style:family": "paragraph", "style:parent-style-name": "Standard" });
  w.selfClose("style:paragraph-properties", { "fo:margin-left": "1cm", "fo:margin-bottom": "0.21cm" });
  w.selfClose("style:text-properties", { "fo:font-style": "italic", "fo:color": "#555555" });
  w.close();
  w.open("style:style", { "style:name": "List_Item", "style:display-name": "List Item", "style:family": "paragraph", "style:parent-style-name": "Standard" });
  w.selfClose("style:paragraph-properties", { "fo:margin-bottom": "0.1cm" });
  w.close();
  // Code: one paragraph per line; first/last lines carry the top/bottom padding.
  const code = (name: string, top: string, bottom: string): void => {
    w.open("style:style", { "style:name": name, "style:family": "paragraph", "style:parent-style-name": "Standard" });
    w.selfClose("style:paragraph-properties", {
      "fo:margin-top": "0cm",
      "fo:margin-bottom": "0cm",
      "fo:background-color": `#${CODE_STYLE.background}`,
      "fo:border-left": `0.04cm solid #${CODE_STYLE.border}`,
      "fo:padding-left": "0.2cm",
      "fo:padding-top": top,
      "fo:padding-bottom": bottom,
      "style:join-border": "true",
    });
    w.selfClose("style:text-properties", { "style:font-name": CODE_STYLE.fontFamily, "fo:font-family": `'${CODE_STYLE.fontFamily}'`, "fo:font-size": "9pt" });
    w.close();
  };
  code("Code_Block", "0cm", "0cm");
  code("Code_Block_First", "0.1cm", "0cm");
  code("Code_Block_Last", "0cm", "0.1cm");
  for (const [variant, s] of Object.entries(CALLOUT_STYLES)) {
    w.open("style:style", { "style:name": `Callout_Title_${variant}`, "style:family": "paragraph", "style:parent-style-name": "Standard" });
    w.selfClose("style:paragraph-properties", { "fo:margin-bottom": "0.1cm" });
    w.selfClose("style:text-properties", { "fo:font-weight": "bold", "fo:color": `#${s.accent}` });
    w.close();
  }
  w.open("style:style", { "style:name": "Internet_20_link", "style:display-name": "Internet link", "style:family": "text" });
  w.selfClose("style:text-properties", { "fo:color": "#2563eb", "style:text-underline-style": "solid", "style:text-underline-width": "auto", "style:text-underline-color": "font-color" });
  w.close();
  // List styles: numbered, bulleted, and task (no glyph: the box is the marker).
  const list = (name: string, kind: "number" | "bullet" | "none"): void => {
    w.open("text:list-style", { "style:name": name });
    for (let l = 1; l <= 10; l++) {
      const tag = kind === "number" ? "text:list-level-style-number" : "text:list-level-style-bullet";
      const attrs: Record<string, string> = { "text:level": String(l) };
      if (kind === "number") Object.assign(attrs, { "style:num-suffix": ".", "style:num-format": "1" });
      else attrs["text:bullet-char"] = kind === "bullet" ? ["\u2022", "\u25E6", "\u25AA"][(l - 1) % 3]! : "\u00A0";
      w.open(tag, attrs);
      w.open("style:list-level-properties", { "text:list-level-position-and-space-mode": "label-alignment" });
      const ind = (0.635 * l).toFixed(3);
      w.selfClose("style:list-level-label-alignment", {
        "text:label-followed-by": kind === "none" ? "nothing" : "listtab",
        "text:list-tab-stop-position": `${ind}cm`,
        "fo:text-indent": kind === "none" ? "0cm" : "-0.635cm",
        "fo:margin-left": `${ind}cm`,
      });
      w.close().close();
    }
    w.close();
  };
  list("Numbered", "number");
  list("Bulleted", "bullet");
  list("Task", "none");
}

/** Namespaces the rich styles need on office:document-styles. */
export const ODT_STYLE_NAMESPACES = {
  "xmlns:text": "urn:oasis:names:tc:opendocument:xmlns:text:1.0",
  "xmlns:table": "urn:oasis:names:tc:opendocument:xmlns:table:1.0",
};
