import type { PortableDocument } from "../core/model/types.js";
import { parseSizeUm, type Line } from "./context.js";
import { MarkdownError } from "./error.js";

/** Page sizes by name, portrait, in micrometers. */
export const PAGE_SIZES = {
  A3: [297_000, 420_000],
  A4: [210_000, 297_000],
  A5: [148_000, 210_000],
  Letter: [215_900, 279_400],
  Legal: [215_900, 355_600],
} as const;

export interface PageOptions {
  title?: string;
  /** What the document is for. Not printed: it helps to find a template. */
  description?: string;
  /** Number, currency and date language, e.g. `es-AR` (default) or `en-US`. */
  locale?: string;
  /** `A4` (default), `A3`, `A5`, `Letter` or `Legal`. */
  page?: string;
  orientation?: "portrait" | "landscape";
  /** One size for the four sides, e.g. `20mm` (default) or `2cm`. */
  margin?: string;
  /** `left | center | right`, or just one piece. `{{page}}` and `{{pages}}` are page numbers. */
  header?: string;
  footer?: string;
}

const KEYS = ["title", "description", "locale", "page", "orientation", "margin", "header", "footer"] as const satisfies ReadonlyArray<keyof PageOptions>;

export function pickPageOptions(from: PageOptions): PageOptions {
  return Object.fromEntries(KEYS.filter((k) => from[k] !== undefined).map((k) => [k, from[k]])) as PageOptions;
}

/** `key: value` lines between two `---` at the very top. `length` is how many lines it takes. */
export function readFrontMatter(lines: Line[]): { options: PageOptions; length: number } {
  if (lines[0]?.text.trim() !== "---") return { options: {}, length: 0 };
  const end = lines.findIndex((l, i) => i > 0 && l.text.trim() === "---");
  const body = lines.slice(1, end);
  // A document may simply start with a horizontal rule.
  if (end < 0 || !body.some((l) => /^\s*[\w-]+\s*:/.test(l.text))) return { options: {}, length: 0 };
  const options: Record<string, string> = {};
  for (const { text, n } of body) {
    if (!text.trim() || /^\s*#/.test(text)) continue;
    const m = text.match(/^\s*([\w-]+)\s*:\s*(.*?)\s*$/);
    if (!m) throw new MarkdownError(n, `"${text.trim()}" is not a "key: value" line`);
    const key = m[1]!.toLowerCase();
    if (!(KEYS as readonly string[]).includes(key)) throw new MarkdownError(n, `unknown option "${m[1]}"; available: ${KEYS.join(", ")}`);
    const value = m[2]!.replace(/^"(.*)"$/, "$1").replace(/^'(.*)'$/, "$1");
    if (value) options[key] = value;
  }
  return { options: options as PageOptions, length: end + 1 };
}

export function applyPageOptions(doc: PortableDocument, o: PageOptions): void {
  const page = doc.page;
  if (o.page) {
    const name = (Object.keys(PAGE_SIZES) as Array<keyof typeof PAGE_SIZES>).find((k) => k.toLowerCase() === o.page!.trim().toLowerCase());
    if (!name) throw new Error(`Unknown page size "${o.page}"; available: ${Object.keys(PAGE_SIZES).join(", ")}`);
    [page.widthUm, page.heightUm] = PAGE_SIZES[name];
  }
  if (o.orientation) {
    if (o.orientation !== "portrait" && o.orientation !== "landscape") throw new Error(`Unknown orientation "${o.orientation as string}"; use portrait or landscape`);
    page.orientation = o.orientation;
    if (o.orientation === "landscape") [page.widthUm, page.heightUm] = [page.heightUm, page.widthUm];
  }
  if (o.margin) {
    const um = parseSizeUm(/^[\d.]+$/.test(o.margin) ? `${o.margin}mm` : o.margin, page.widthUm);
    if (um === null || um * 2 >= Math.min(page.widthUm, page.heightUm)) throw new Error(`Invalid margin "${o.margin}"; use e.g. 20mm or 2cm`);
    page.marginUm = { top: um, right: um, bottom: um, left: um };
  }
  if (o.locale) {
    try {
      Intl.getCanonicalLocales(o.locale);
    } catch {
      throw new Error(`Invalid locale "${o.locale}"; use e.g. es-AR or en-US`);
    }
  }
}
