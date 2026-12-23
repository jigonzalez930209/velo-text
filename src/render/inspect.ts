import type { PortableDocument } from "../core/model/types.js";
import { markdownToDocument } from "../markdown/index.js";
import { tokenizeExpression } from "../template/evaluator/index.js";
import { parseVariableSource } from "../template/parser/parser.js";
import { listImages } from "./images.js";

export interface TemplateField {
  path: string;
  format?: string;
  /** False when the template gives a default or only uses it in a condition. */
  required: boolean;
}

export interface TemplateInfo {
  /** Data the template reads. Fields of a list look like `items[].name`. */
  fields: TemplateField[];
  /** Images to pass in `images`. */
  images: string[];
  /** Data with the right shape and made-up values, ready to edit. */
  sampleData: Record<string, unknown>;
}

const PAGE_VARIABLES = new Set(["pageNumber", "totalPages", "documentTitle", "date"]);

/** Which data and images a template needs. Accepts Markdown or a document. */
export function inspectTemplate(source: string | PortableDocument): TemplateInfo {
  const doc = typeof source === "string" ? markdownToDocument(source) : source;
  const fields = new Map<string, TemplateField>();
  type Scope = Record<string, string>;

  const absolute = (path: string, scope: Scope): string | null => {
    const [head = "", ...tail] = path.split(/\.|(?=\[)/);
    if (Object.keys(scope).some((alias) => head === `${alias}Index`)) return null;
    return [Object.hasOwn(scope, head) ? scope[head]! : head, ...tail].join(".").replace(/\.\[/g, "[");
  };
  const add = (path: string, scope: Scope, required: boolean, format?: string): void => {
    const full = absolute(path, scope);
    if (!full) return;
    const known = fields.get(full);
    fields.set(full, { path: full, ...(format ?? known?.format ? { format: format ?? known?.format } : {}), required: required || !!known?.required });
  };
  const addExpression = (expr: string, scope: Scope): void => {
    for (const t of tokenizeExpression(expr)) if (t.type === "IDENTIFIER") add(t.value.replace(/\.length$/, "[]"), scope, false);
  };
  const enter = (path: string, alias: string, scope: Scope): Scope => {
    const list = `${absolute(path, scope) ?? path}[]`;
    fields.set(list, { path: list, required: true });
    return { ...scope, [alias]: list };
  };

  const walk = (node: unknown, scope: Scope, zone = false): void => {
    if (Array.isArray(node)) {
      for (const n of node) walk(n, scope, zone);
      return;
    }
    if (!node || typeof node !== "object") return;
    const n = node as Record<string, unknown>;
    if (n.type === "variable") {
      if (!(zone && PAGE_VARIABLES.has(n.path as string))) add(n.path as string, scope, n.fallback === undefined, n.format as string | undefined);
    } else if (n.type === "text") {
      for (const m of String(n.text).matchAll(/\{\{#if\s+([^{}]+?)\}\}/g)) addExpression(m[1]!, scope);
    } else if (n.type === "loop") {
      const inner = enter(n.path as string, n.alias as string, scope);
      walk(n.children, inner);
      walk(n.emptyChildren, scope);
    } else if (n.type === "table" && n.repeat) {
      const repeat = n.repeat as { path: string; alias: string; templateRowId: string };
      const inner = enter(repeat.path, repeat.alias, scope);
      for (const row of n.rows as Array<{ id: string; cells: unknown }>) walk(row.cells, row.id === repeat.templateRowId ? inner : scope);
    } else {
      if (n.type === "conditional") addExpression(String(n.expression), scope);
      if (n.type === "link") {
        for (const m of String(n.href).matchAll(/\{\{[^{}]*\}\}/g)) {
          const v = parseVariableSource(m[0]);
          if (v.ok) add(v.path, scope, v.fallback === undefined, v.format);
        }
      }
      for (const v of Object.values(n)) walk(v, scope, zone);
    }
  };
  walk(doc.root.children, {});
  walk(doc.footnotes, {});
  walk(doc.page.headerFooter, {}, true);

  const all = [...fields.values()];
  return { fields: all, images: listImages(doc).map((i) => i.source), sampleData: sample(all) };
}

function sample(fields: TemplateField[]): Record<string, unknown> {
  const root: Record<string, unknown> = {};
  for (const f of fields) {
    // `a.b[].c` → a, b, [], c
    const parts = f.path.replace(/\[(\d*)\]/g, ".[]").split(".").filter(Boolean);
    let cur: unknown = root;
    parts.forEach((key, i) => {
      const next = parts[i + 1];
      const value = next === "[]" ? [] : next !== undefined ? {} : f.required ? sampleValue(key, f.format) : true;
      if (key === "[]") {
        const list = cur as unknown[];
        // A longer path (or an earlier one) may already have filled the slot.
        if (!list.length && (next !== undefined || !fields.some((o) => o.path.startsWith(`${f.path}.`)))) list.push(next === undefined ? "text" : value);
        else if (next !== undefined && typeof list[0] !== "object") list[0] = value;
        cur = list[0];
        return;
      }
      if (!cur || typeof cur !== "object") return;
      const obj = cur as Record<string, unknown>;
      const known = Object.hasOwn(obj, key) ? obj[key] : undefined;
      if (known === undefined || (next !== undefined && typeof known !== "object")) Object.defineProperty(obj, key, { value, enumerable: true, writable: true, configurable: true });
      cur = obj[key];
    });
  }
  return root;
}

function sampleValue(key: string, format: string | undefined): unknown {
  const kind = format?.split(":")[0]?.trim();
  if (kind === "currency" || kind === "number") return 1234.5;
  if (kind === "percent") return 0.21;
  if (kind === "date") return "2026-01-31";
  return key;
}
