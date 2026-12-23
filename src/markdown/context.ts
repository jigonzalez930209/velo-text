import type { DocumentFootnote, IdGenerator, ImageBlockNode, SupportedCodeLanguage } from "../core/model/types.js";

/** One source line and its 1-based number in the original file (kept through nesting). */
export interface Line {
  text: string;
  n: number;
}

export type ImageAttrs = Partial<Pick<ImageBlockNode, "alt" | "title" | "widthUm" | "heightUm" | "align">>;

/** State shared by the block and inline parsers while reading one document. */
export interface ParseContext {
  ids: IdGenerator;
  locale: string;
  /** Usable page width: percentages and table columns are measured against it. */
  contentWidthUm: number;
  /** Alias of the innermost `{{#each}}`, so `{{this.x}}` can be understood. */
  alias: string | null;
  /** Asset id → source written in the Markdown. */
  images: Record<string, string>;
  /** Presentation of each inline image, used when it is promoted to a block. */
  imageAttrs: Map<string, ImageAttrs>;
  footnotes: Record<string, DocumentFootnote>;
  footnoteRefs: Map<string, number>;
}

const UNIT_UM: Record<string, number> = { mm: 1000, cm: 10_000, in: 25_400, pt: 25_400 / 72, px: 25_400 / 96 };

/** `40mm`, `4cm`, `200px`, `50%`… in micrometers; null when it is not a size. */
export function parseSizeUm(value: string, percentOfUm: number): number | null {
  const m = value.trim().match(/^(\d+(?:\.\d+)?)(mm|cm|in|pt|px|%)?$/);
  if (!m) return null;
  const n = Number(m[1]);
  if (!(n > 0)) return null;
  return Math.round(m[2] === "%" ? (n / 100) * percentOfUm : n * UNIT_UM[m[2] ?? "px"]!);
}

/** Asset id for an image source: safe inside packages, stable for the same source. */
export function imageId(ctx: ParseContext, src: string): string {
  for (const [id, known] of Object.entries(ctx.images)) if (known === src) return id;
  const slug = src.replace(/^.*[\\/]/, "").replace(/\.[a-z0-9]+$/i, "").replace(/[^a-zA-Z0-9]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 40) || "image";
  let id = `img_${slug}`;
  for (let i = 2; Object.hasOwn(ctx.images, id); i++) id = `img_${slug}_${i}`;
  ctx.images[id] = src;
  return id;
}

const LANGUAGES: Record<string, SupportedCodeLanguage> = {
  ts: "typescript", tsx: "typescript", typescript: "typescript",
  js: "javascript", jsx: "javascript", mjs: "javascript", node: "javascript", javascript: "javascript",
  html: "html", xml: "html", svg: "html", vue: "html", svelte: "html",
  css: "css", scss: "css", less: "css",
  json: "json", jsonc: "json", json5: "json",
  sql: "sql", postgres: "sql", mysql: "sql",
  py: "python", python: "python",
  sh: "bash", bash: "bash", shell: "bash", zsh: "bash", console: "bash",
};

export function codeLanguage(name: string): SupportedCodeLanguage {
  return Object.hasOwn(LANGUAGES, name.toLowerCase()) ? LANGUAGES[name.toLowerCase()]! : "plain";
}
