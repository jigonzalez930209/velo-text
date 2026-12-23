/** Reading templates, data and images from disk, and writing the results. Shared by the CLI and the MCP server. */
import fs from "node:fs";
import path from "node:path";
import type { PortableDocument } from "../core/model/types.js";
import type { ImageMap, RenderFileOptions, RenderFormat, RenderedFile } from "../render/index.js";

/** Turns a path given by the user into an absolute one, or throws if it is not allowed. */
export type PathResolver = (p: string) => string;

const FORMATS: Record<string, RenderFormat> = { ".pdf": "pdf", ".docx": "docx", ".odt": "odt" };

export function formatOf(file: string): RenderFormat {
  const ext = path.extname(file).toLowerCase();
  if (!Object.hasOwn(FORMATS, ext)) throw new Error(`"${file}" must end in .pdf, .docx or .odt`);
  return FORMATS[ext]!;
}

function readText(file: string, shown: string): string {
  try {
    return fs.readFileSync(file, "utf8");
  } catch (e) {
    const code = (e as NodeJS.ErrnoException).code;
    throw new Error(code === "ENOENT" ? `File not found: ${shown}` : `Cannot read ${shown} (${code ?? String(e)})`);
  }
}

export function readJsonObject(file: string, shown: string): Record<string, unknown> {
  let value: unknown;
  try {
    value = JSON.parse(readText(file, shown).replace(/^\uFEFF/, ""));
  } catch (e) {
    if (e instanceof SyntaxError) throw new Error(`${shown} is not valid JSON: ${e.message}`);
    throw e;
  }
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error(`${shown} must contain a JSON object, like { "name": "Ada" }`);
  return value as Record<string, unknown>;
}

/** A template: Markdown, or a document saved as JSON. */
export function readTemplate(file: string, shown: string): string | PortableDocument {
  if (path.extname(file).toLowerCase() !== ".json") return readText(file, shown);
  const doc = readJsonObject(file, shown);
  if (doc.schema !== "portable-doc") throw new Error(`${shown} is not a velo-text document (its "schema" should be "portable-doc"). To pass data, use a Markdown template and send this file as the data.`);
  return doc as unknown as PortableDocument;
}

/** Loads the images a template names, relative to `baseDir`. The ones not found are left out: the render reports them. */
export async function readImages(source: string | PortableDocument, baseDir: string, resolve: PathResolver): Promise<ImageMap> {
  const { inspectTemplate } = await import("../render/index.js");
  const images: ImageMap = {};
  for (const name of inspectTemplate(source).images) {
    if (/^[a-z][a-z0-9+.-]+:/i.test(name)) throw new Error(`Image "${name}" is not a local file; download it first and use its path`);
    const file = resolve(path.resolve(baseDir, name));
    if (fs.existsSync(file)) images[name] = new Uint8Array(fs.readFileSync(file));
  }
  return images;
}

export interface WrittenFile {
  path: string;
  format: RenderFormat;
  bytes: number;
  pages?: number;
}

/** Renders every output first and writes only if all of them worked. */
export async function renderToFiles(
  source: string | PortableDocument, data: Record<string, unknown>, outputs: string[], options: RenderFileOptions,
): Promise<{ files: WrittenFile[]; warnings: string[] }> {
  const { render } = await import("../render/index.js");
  const done: Array<{ out: string; file: RenderedFile }> = [];
  for (const out of outputs) done.push({ out, file: await render(source, formatOf(out), data, options) });
  for (const { out, file } of done) {
    fs.mkdirSync(path.dirname(out), { recursive: true });
    fs.writeFileSync(out, file.bytes);
  }
  return {
    files: done.map(({ out, file }) => ({ path: out, format: file.format, bytes: file.bytes.length, ...(file.pages ? { pages: file.pages } : {}) })),
    warnings: [...new Set(done.flatMap(({ file }) => file.warnings))],
  };
}

/** Only allows paths inside `root`, symbolic links included. */
export function confineTo(root: string): PathResolver {
  const base = fs.realpathSync(path.resolve(root));
  return (p) => {
    const target = path.resolve(base, p);
    // The file may not exist yet: check the closest folder that does.
    let existing = target;
    while (!fs.existsSync(existing) && path.dirname(existing) !== existing) existing = path.dirname(existing);
    const real = path.join(fs.realpathSync(existing), path.relative(existing, target));
    const rel = path.relative(base, real);
    if (rel === ".." || rel.startsWith(`..${path.sep}`) || path.isAbsolute(rel)) throw new Error(`"${p}" is outside the allowed folder ${base}. Use a path inside it, or start the server with --root <folder>.`);
    return real;
  };
}
