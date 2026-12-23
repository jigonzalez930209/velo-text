import fs from "node:fs";
import path from "node:path";
import type { PortableDocument } from "../core/model/types.js";
import { confineTo, formatOf, readImages, readJsonObject, readTemplate, renderToFiles } from "../cli/files.js";
import { packageRootFromCliModule } from "../cli/install-skill.js";
import { markdownToDocument } from "../markdown/index.js";
import { inspectTemplate, render } from "../render/index.js";

type Args = Record<string, unknown>;

export interface ToolOutput {
  text: string;
  structured?: Record<string, unknown>;
}

export interface Tool {
  name: string;
  title: string;
  description: string;
  inputSchema: Record<string, unknown>;
  annotations: Record<string, boolean>;
  run(args: Args): Promise<ToolOutput>;
}

/** Folder of the saved templates, inside the root. */
const TEMPLATES = "templates";

const TEMPLATE = { type: "string", description: 'Name of a saved template, e.g. "invoice" (see list_templates), or the path of a .md file.' };

const OUTPUT = {
  data: { type: "object", description: "Values for the {{variables}}. Use this or data_path." },
  data_path: { type: "string", description: "A .json file with the values." },
  output_paths: { type: "array", items: { type: "string" }, minItems: 1, description: 'Files to write; the extension picks the format, e.g. ["report.pdf", "report.docx"].' },
  missing: { type: "string", enum: ["error", "empty", "keep"], description: "Missing data: fail (default), leave blank, or print the {{tag}}." },
  overwrite: { type: "boolean", description: "Replace output files that already exist. Default false." },
};

const WRITES = { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false };
const READS = { readOnlyHint: true, openWorldHint: false };

interface Source {
  source: string | PortableDocument;
  /** Images are relative to it. */
  baseDir: string;
}

/** The tools the server offers. Every path is confined to `root`. */
export function createTools(root: string): Tool[] {
  const resolve = confineTo(root);

  /** The file of a template: a name lives in the templates folder; anything with an extension is a path. */
  const templateFile = (template: string): string => (/\.(?:md|markdown|json)$/i.test(template) ? template : path.join(TEMPLATES, `${checkName(template)}.md`));

  const readSaved = (template: string): Source => {
    const shown = templateFile(template);
    const file = resolve(shown);
    if (shown !== template && !fs.existsSync(file)) {
      const names = listNames(resolve(TEMPLATES));
      throw new Error(`There is no template "${template}". ${names.length ? `Available: ${names.join(", ")}` : "None is saved yet: create it with save_template"}.`);
    }
    return { source: readTemplate(file, shown), baseDir: path.dirname(file) };
  };

  const write = async ({ source, baseDir }: Source, args: Args): Promise<ToolOutput> => {
    if (args.data !== undefined && args.data_path !== undefined) throw new Error("Pass either data or data_path, not both");
    const data = args.data_path !== undefined ? readJsonObject(resolve(args.data_path as string), args.data_path as string) : (args.data as Args | undefined) ?? {};
    const outputs = (args.output_paths as string[]).map((p) => {
      formatOf(p);
      const file = resolve(p);
      if (!args.overwrite && fs.existsSync(file)) throw new Error(`${p} already exists. Pass overwrite: true to replace it, or choose another name.`);
      return file;
    });
    const images = await readImages(source, baseDir, resolve);
    const { files, warnings } = await renderToFiles(source, data, outputs, { images, ...(args.missing ? { missing: args.missing as "empty" } : {}) });
    const text = [
      ...files.map((f) => `Created ${f.path}${f.pages ? ` (${f.pages} page${f.pages > 1 ? "s" : ""})` : ""}`),
      ...warnings.map((w) => `Warning: ${w}`),
    ].join("\n");
    return { text, structured: { files, warnings } };
  };

  return [
    {
      name: "save_template",
      title: "Save a template",
      description:
        "Saves a reusable document: you write all of its text in Markdown once, with {{variables}}, {{#if}} and {{#each}} where the values change, and from then on fill_template only needs the values. "
        + "Use it whenever a document will be made more than once (invoices, contracts, certificates, letters). Call get_syntax_guide first if you have not used it. "
        + "The template is checked and tried with sample data before it is saved; the answer lists the data it needs.",
      inputSchema: {
        type: "object",
        properties: {
          name: { type: "string", description: 'Short name, e.g. "invoice" or "legal/contract".' },
          markdown: { type: "string", description: "The whole document. A `description:` line in the front matter helps to find it later." },
          overwrite: { type: "boolean", description: "Replace the template if the name is taken. Default false." },
        },
        required: ["name", "markdown"],
        additionalProperties: false,
      },
      annotations: WRITES,
      async run(args) {
        const name = checkName(args.name as string);
        const markdown = args.markdown as string;
        const shown = path.join(TEMPLATES, `${name}.md`);
        const file = resolve(shown);
        const exists = fs.existsSync(file);
        if (exists && !args.overwrite) throw new Error(`The template "${name}" already exists. Read it with inspect_template; to replace it pass overwrite: true.`);
        const info = inspectTemplate(markdown);
        const images = await readImages(markdown, path.dirname(file), resolve);
        const missingImages = info.images.filter((i) => !Object.hasOwn(images, i));
        // Sample data brings out what only shows when rendering: a bad formula, a damaged image…
        const trial = await render(markdown, "pdf", info.sampleData, { images, missing: "empty" });
        const warnings = trial.warnings.filter((w) => !w.startsWith("Missing images"));
        if (missingImages.length) warnings.push(`Put these images in ${path.dirname(shown)}/ before filling the template: ${missingImages.join(", ")}`);
        fs.mkdirSync(path.dirname(file), { recursive: true });
        fs.writeFileSync(file, markdown.endsWith("\n") ? markdown : `${markdown}\n`);
        const { fields, sampleData } = info;
        const text = [
          `${exists ? "Replaced" : "Saved"} the template "${name}" (${shown}). With sample data it takes ${trial.pages} page${trial.pages === 1 ? "" : "s"}.`,
          ...warnings.map((w) => `Warning: ${w}`),
          fields.length ? `Fill it with fill_template and data shaped like this:\n${JSON.stringify(sampleData, null, 2)}` : "It has no {{variables}}: every document made from it will be the same.",
        ].join("\n");
        return { text, structured: { name, path: shown, fields, images: info.images, sampleData, warnings } };
      },
    },
    {
      name: "list_templates",
      title: "List templates",
      description: "The saved templates and the data each one needs. Look here before writing a document from scratch.",
      inputSchema: { type: "object", additionalProperties: false },
      annotations: READS,
      async run() {
        const templates = listNames(resolve(TEMPLATES)).map((name) => {
          try {
            const { source } = readSaved(name);
            const { description, title } = markdownToDocument(source as string).metadata;
            const { fields } = inspectTemplate(source);
            const of = (required: boolean): string[] => fields.filter((f) => f.required === required).map((f) => f.path);
            return { name, ...(title ? { title } : {}), ...(description ? { description } : {}), required: of(true), optional: of(false) };
          } catch (e) {
            return { name, error: (e as Error).message };
          }
        });
        return { text: templates.length ? JSON.stringify(templates, null, 2) : "No templates saved yet. Create one with save_template.", structured: { templates } };
      },
    },
    {
      name: "fill_template",
      title: "Fill a template",
      description:
        "Makes PDF, DOCX or ODT files from a saved template: you only pass the values. "
        + "If data is missing nothing is written and the error lists every missing field. inspect_template gives the shape of the data.",
      inputSchema: { type: "object", properties: { template: TEMPLATE, ...OUTPUT }, required: ["template", "output_paths"], additionalProperties: false },
      annotations: WRITES,
      run: async (args) => write(readSaved(args.template as string), args),
    },
    {
      name: "create_document",
      title: "Create PDF, Word or ODT",
      description:
        "Turns Markdown into finished PDF, DOCX or ODT files in one step, for documents made only once: reports, letters, anything with tables, images, formulas or page numbers. "
        + "Call get_syntax_guide first if you have not used it. For a document that will be made again with other values, use save_template and fill_template.",
      inputSchema: {
        type: "object",
        properties: { markdown: { type: "string", description: "The whole document. It may use {{variables}}, filled from data." }, ...OUTPUT },
        required: ["markdown", "output_paths"],
        additionalProperties: false,
      },
      annotations: WRITES,
      run: async (args) => write({ source: args.markdown as string, baseDir: resolve(".") }, args),
    },
    {
      name: "inspect_template",
      title: "Inspect a template",
      description: "Shows the text of a saved template with the data and images it needs, and sample data in the right shape. Read it before changing a template. Writes nothing.",
      inputSchema: { type: "object", properties: { template: TEMPLATE }, required: ["template"], additionalProperties: false },
      annotations: READS,
      async run(args) {
        const { source } = readSaved(args.template as string);
        const info = inspectTemplate(source);
        const markdown = typeof source === "string" ? source : undefined;
        return { text: `${JSON.stringify(info, null, 2)}${markdown ? `\n\nMarkdown:\n\n${markdown}` : ""}`, structured: { ...info, ...(markdown ? { markdown } : {}) } };
      },
    },
    {
      name: "get_syntax_guide",
      title: "Markdown syntax guide",
      description: "How to write documents and templates: page setup, headers and footers, tables, columns, callouts, images, formulas, and the {{…}} template tags.",
      inputSchema: { type: "object", additionalProperties: false },
      annotations: READS,
      async run() {
        return { text: fs.readFileSync(path.join(packageRootFromCliModule(import.meta.url), "skill", "markdown.md"), "utf8") };
      },
    },
  ];
}

/** Letters, digits, spaces, dashes and folders: names that work on every system. */
const isName = (name: string): boolean => name.split("/").every((part) => /^[\p{L}\p{N}](?:[\p{L}\p{N} _-]*[\p{L}\p{N}_-])?$/u.test(part));

function checkName(name: string): string {
  const clean = name.trim();
  if (!isName(clean)) {
    throw new Error(`"${name}" is not a valid template name; use letters, numbers, "-" and "_", e.g. "invoice" or "legal/contract"`);
  }
  return clean;
}

function listNames(folder: string): string[] {
  if (!fs.existsSync(folder)) return [];
  const walk = (prefix: string): string[] => fs.readdirSync(path.join(folder, prefix), { withFileTypes: true }).flatMap((f) => {
    if (f.isDirectory()) return walk(`${prefix}${f.name}/`);
    return f.isFile() && f.name.endsWith(".md") ? [`${prefix}${f.name.slice(0, -3)}`] : [];
  });
  return walk("").filter(isName).sort();
}

/** Checks arguments against the few JSON Schema features the tools use. Returns a message, or null. */
export function checkArguments(schema: Record<string, unknown>, args: Args): string | null {
  const props = (schema.properties ?? {}) as Record<string, { type: string; enum?: string[]; minItems?: number }>;
  for (const key of (schema.required as string[] | undefined) ?? []) if (args[key] === undefined) return `Missing argument "${key}"`;
  for (const [key, value] of Object.entries(args)) {
    if (!Object.hasOwn(props, key)) return `Unknown argument "${key}"; available: ${Object.keys(props).join(", ") || "none"}`;
    const p = props[key]!;
    const type = Array.isArray(value) ? "array" : value === null ? "null" : typeof value;
    if (type !== p.type) return `"${key}" must be ${p.type === "array" || p.type === "object" ? "an" : "a"} ${p.type}, not ${type}`;
    if (p.enum && !p.enum.includes(value as string)) return `"${key}" must be one of: ${p.enum.join(", ")}`;
    if (Array.isArray(value) && (value.length < (p.minItems ?? 0) || value.some((v) => typeof v !== "string" || !v))) return `"${key}" must be a list of at least ${p.minItems ?? 0} file name(s)`;
  }
  return null;
}
