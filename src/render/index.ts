/**
 * The short API: Markdown (or a document) plus data in, a finished file out.
 *
 * @example const pdf = await toPdf("# Hello {{name}}", { name: "Ada" });
 */
import type { Clock, PortableDocument } from "../core/model/types.js";
import { validateDocument } from "../core/schema/validator.js";
import { loadExportAssets } from "../export/assets.js";
import { DocxWriter } from "../export/docx/writer.js";
import { OdtWriter } from "../export/odt/writer.js";
import { collectPdfDiagnostics } from "../export/pdf/diagnostics.js";
import { PdfWriter } from "../export/pdf/writer.js";
import { markdownToDocument, type PageOptions } from "../markdown/index.js";
import { fitAutoTables } from "../markdown/table.js";
import { renderTemplate, type RenderResult } from "../template/resolver/resolver.js";
import { attachImages, replaceMissingImages, type ImageMap } from "./images.js";

export { inspectTemplate } from "./inspect.js";
export type { TemplateField, TemplateInfo } from "./inspect.js";
export type { ImageMap } from "./images.js";

export type RenderFormat = "pdf" | "docx" | "odt";

export const MEDIA_TYPES: Record<RenderFormat, string> = {
  pdf: "application/pdf",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  odt: "application/vnd.oasis.opendocument.text",
};

/** Page options (`title`, `locale`, `page`, `margin`…) apply to Markdown sources only. */
export interface RenderFileOptions extends PageOptions {
  /** Image bytes by the name used in the document: `{ "logo.png": bytes }`. */
  images?: ImageMap;
  /**
   * What to do when the data lacks something the template uses:
   * `error` (default) lists everything missing, `empty` leaves it blank and
   * `keep` prints the `{{tag}}`.
   */
  missing?: "error" | "empty" | "keep";
  /** Time zone for dates with a time, e.g. `America/Argentina/Buenos_Aires` (default). */
  timezone?: string;
  /** Fix it to get identical bytes on every run. */
  clock?: Clock;
}

export interface RenderedFile {
  bytes: Uint8Array;
  format: RenderFormat;
  mediaType: string;
  /** Page count (PDF only: Word and LibreOffice paginate on their own). */
  pages?: number;
  /** Things worth a look that did not stop the file from being made. */
  warnings: string[];
}

/** The data lacks values or images the template needs. `missing` has their names. */
export class MissingDataError extends Error {
  readonly missing: string[];

  constructor(values: string[], images: string[]) {
    const parts: string[] = [];
    if (values.length) parts.push(`Missing data: ${values.join(", ")}. Pass the values, or write a default in the template: {{${values[0]} ?? "-"}}.`);
    if (images.length) parts.push(`Missing images: ${images.join(", ")}. Pass their bytes in options.images: { "${images[0]}": bytes }.`);
    super(parts.join(" "));
    this.name = "MissingDataError";
    this.missing = [...values, ...images];
  }
}

/** Renders Markdown or a document to PDF, DOCX or ODT. */
export async function render(
  source: string | PortableDocument,
  format: RenderFormat,
  data: Record<string, unknown> = {},
  options: RenderFileOptions = {},
): Promise<RenderedFile> {
  if (!Object.hasOwn(MEDIA_TYPES, format)) throw new Error(`Unknown format "${String(format)}"; use pdf, docx or odt`);
  const missing = options.missing ?? "error";
  const template = typeof source === "string" ? markdownToDocument(source, options) : source;
  await loadExportAssets({ fonts: format === "pdf" });

  // Tolerant on purpose: it goes on after the first gap, so all of them get listed.
  const fill = (gapMode: "empty" | "error"): RenderResult => renderTemplate(template, data, {
    mode: "tolerant", missing: gapMode, locale: template.locale, ...(options.timezone ? { timezone: options.timezone } : {}),
  });
  // This mode reports the gaps; "empty" only blanks them.
  const rendered = fill("error");
  if (missing === "empty") rendered.document = fill("empty").document;
  const doc = rendered.document;
  const images = await attachImages(doc, options.images ?? {}, format);
  const isGap = (d: { code: string }): boolean => d.code === "missing-variable" || d.code === "repeat-not-array";
  const gapDiags = rendered.diagnostics.filter(isGap);
  // Without the list, its rows cannot resolve either: only the list is worth reporting.
  const aliases = repeatAliases(template, new Set(gapDiags.filter((d) => d.code === "repeat-not-array").map((d) => d.path)));
  const gaps = unique(gapDiags.map((d) => d.path ?? "?")).filter((p) => !aliases.has(p.split(/[.[]/)[0]!.replace(/Index$/, "")));
  if (missing === "error" && (gaps.length || images.missing.length)) throw new MissingDataError(gaps, images.missing);

  const failed = rendered.diagnostics.find((d) => d.severity === "error" && !isGap(d));
  if (failed) throw new Error(failed.code.endsWith("-limit") ? `"${failed.path ?? "list"}" has too many items (${failed.message})` : failed.message ?? failed.code);
  if (images.missing.length) replaceMissingImages(doc, images.missing);

  fitAutoTables(doc);
  const checked = validateDocument(doc, { latexParse: true });
  const isFormula = (e: { path: string }): boolean => e.path.endsWith("/latex");
  const invalid = checked.errors.filter((e) => e.severity === "error" && !isFormula(e));
  if (invalid.length) throw new Error(`Invalid document: ${invalid.slice(0, 5).map((e) => `${e.path} ${e.message}`).join("; ")}`);

  const chunks: Uint8Array[] = [];
  const sink = { write: (c: Uint8Array): void => void chunks.push(c), close: (): void => {} };
  const clock = options.clock ?? { nowIso: () => new Date().toISOString() };
  const warnings = [...images.warnings, ...checked.errors.filter(isFormula).map((e) => `Invalid formula, printed as text: ${e.message}`)];
  if (gaps.length) warnings.push(`Missing data: ${gaps.join(", ")}`);
  if (images.missing.length) warnings.push(`Missing images: ${images.missing.join(", ")}`);

  let pages: number | undefined;
  if (format === "pdf") {
    pages = (await new PdfWriter({ clock }).write(doc, sink, images.assets)).pages;
    warnings.push(...collectPdfDiagnostics(doc, images.assets).filter((d) => d.code !== "pdf-latex-invalid").map((d) => d.message));
  } else if (format === "docx") await new DocxWriter({ clock }).write(doc, images.assets, sink);
  else await new OdtWriter({ clock }).write(doc, images.assets, sink);

  return { bytes: join(chunks), format, mediaType: MEDIA_TYPES[format], ...(pages !== undefined ? { pages } : {}), warnings: unique(warnings) };
}

/** Markdown (or a document) and data → PDF bytes. */
export async function toPdf(source: string | PortableDocument, data?: Record<string, unknown>, options?: RenderFileOptions): Promise<Uint8Array> {
  return (await render(source, "pdf", data, options)).bytes;
}

/** Markdown (or a document) and data → Word bytes. */
export async function toDocx(source: string | PortableDocument, data?: Record<string, unknown>, options?: RenderFileOptions): Promise<Uint8Array> {
  return (await render(source, "docx", data, options)).bytes;
}

/** Markdown (or a document) and data → LibreOffice bytes. */
export async function toOdt(source: string | PortableDocument, data?: Record<string, unknown>, options?: RenderFileOptions): Promise<Uint8Array> {
  return (await render(source, "odt", data, options)).bytes;
}

function repeatAliases(doc: PortableDocument, paths: Set<string | undefined>): Set<string> {
  const out = new Set<string>();
  const walk = (node: unknown): void => {
    if (!node || typeof node !== "object") return;
    const repeat = (node as { repeat?: { path?: string; alias?: string } }).repeat;
    if (repeat?.alias && paths.has(repeat.path)) out.add(repeat.alias);
    Object.values(node).forEach(walk);
  };
  if (paths.size) walk(doc.root.children);
  return out;
}

const unique = (list: string[]): string[] => [...new Set(list)];

function join(chunks: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(chunks.reduce((n, c) => n + c.length, 0));
  let at = 0;
  for (const c of chunks) {
    out.set(c, at);
    at += c.length;
  }
  return out;
}
