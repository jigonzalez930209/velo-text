/**
 * Markdown → PortableDocument. The short way to write a document: GitHub
 * Markdown, `{{template}}` tags, `$math$` and a small front matter for the page.
 * Pure (no DOM, no fs). Syntax reference: skill/markdown.md.
 */
import { createDocument, createIdGenerator } from "../core/model/factories.js";
import type { Clock, HeaderFooterZone, InlineNode, JsonValue, PortableDocument } from "../core/model/types.js";
import { extractFootnotes, parseBlocks } from "./blocks.js";
import type { Line, ParseContext } from "./context.js";
import { MarkdownError } from "./error.js";
import { applyPageOptions, pickPageOptions, readFrontMatter, type PageOptions } from "./front-matter.js";
import { parseInline, splitOutsideTags } from "./inline.js";

export { MarkdownError } from "./error.js";
export { PAGE_SIZES } from "./front-matter.js";
export type { PageOptions } from "./front-matter.js";

export interface MarkdownOptions extends PageOptions {
  /** Document id (default: generated). */
  id?: string;
  /** Fix it to get identical bytes on every run. */
  clock?: Clock;
}

/**
 * Turns Markdown into a document you can export, open in the editor or store.
 * Options win over the front matter. Throws `MarkdownError` with the line number
 * when the source has a mistake.
 *
 * @example markdownToDocument("# Hello {{name}}\n\nWelcome to **velo-text**.")
 */
export function markdownToDocument(markdown: string, options: MarkdownOptions = {}): PortableDocument {
  const all = markdown.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n").split("\n").map((text, i): Line => ({ text, n: i + 1 }));
  const front = readFrontMatter(all);
  const settings: PageOptions = { ...front.options, ...pickPageOptions(options) };
  const ids = createIdGenerator("md");
  const doc = createDocument({
    idGenerator: ids,
    ...(options.id ? { id: options.id } : {}),
    ...(options.clock ? { clock: options.clock } : {}),
    ...(settings.locale ? { locale: settings.locale } : {}),
  });
  applyPageOptions(doc, settings);

  const ctx: ParseContext = {
    ids, locale: doc.locale, alias: null, images: {}, imageAttrs: new Map(), footnotes: {}, footnoteRefs: new Map(),
    contentWidthUm: doc.page.widthUm - doc.page.marginUm.left - doc.page.marginUm.right,
  };
  const { lines, notes } = extractFootnotes(all.slice(front.length));
  doc.root.children = parseBlocks(lines, ctx);
  for (const [id, body] of notes) ctx.footnotes[`fn_${id}`] = { id: `fn_${id}`, blocks: parseBlocks(body, ctx) };
  for (const [id, line] of ctx.footnoteRefs) {
    if (!notes.has(id)) throw new MarkdownError(line, `footnote [^${id}] has no text; add a line "[^${id}]: …"`);
  }
  if (notes.size) doc.footnotes = ctx.footnotes;

  const header = settings.header ? zone(settings.header, "left", ctx) : undefined;
  const footer = settings.footer ? zone(settings.footer, "center", ctx) : undefined;
  if (header || footer) doc.page.headerFooter = { ...(header ? { header } : {}), ...(footer ? { footer } : {}) };

  const firstHeading = doc.root.children.find((b) => b.type === "heading");
  const heading = firstHeading?.type === "heading" ? plainTitle(firstHeading.children) : "";
  const title = settings.title ?? heading;
  if (title) doc.metadata = { ...doc.metadata, title };
  if (settings.description) doc.metadata = { ...doc.metadata, description: settings.description };
  if (Object.keys(ctx.images).length) doc.extensions = { images: ctx.images as Record<string, JsonValue> };
  return doc;
}

/** Title taken from the first heading; none when it depends on data. */
function plainTitle(nodes: InlineNode[]): string {
  return nodes.every((n) => n.type === "text" && !n.text.startsWith("{{")) ? nodes.map((n) => (n.type === "text" ? n.text : "")).join("") : "";
}

/** `left | center | right`; a single piece goes to `single`. `{{page}}` and `{{pages}}` are page numbers. */
function zone(text: string, single: "left" | "center", ctx: ParseContext): HeaderFooterZone {
  const parts = splitOutsideTags(text, "|").map((p) => p.trim());
  if (parts.length > 3) throw new MarkdownError(1, `"${text}" has ${parts.length} parts; a header or footer takes up to three: left | center | right`);
  const read = (s: string): InlineNode[] => parseInline(s.replace(/\{\{\s*page\s*\}\}/g, "{{pageNumber}}").replace(/\{\{\s*pages\s*\}\}/g, "{{totalPages}}").replace(/\{\{\s*title\s*\}\}/g, "{{documentTitle}}"), ctx, 1);
  if (parts.length === 1) return { [single]: read(parts[0]!) };
  const [left, center, right] = parts.length === 2 ? [parts[0], "", parts[1]] : parts;
  return { ...(left ? { left: read(left) } : {}), ...(center ? { center: read(center) } : {}), ...(right ? { right: read(right) } : {}) };
}
