/**
 * Template render — resolve variables into a document copy.
 */
import type { PortableDocument } from "../../core/model/types.js";
import { parseVariableSource } from "../parser/parser.js";
import { safeResolve, formatValue, MAX_VALUE_LENGTH } from "./format.js";
import { evaluateExpression } from "../evaluator/index.js";
import { applyInlineConditions } from "./inline-conditions.js";

export { safeResolve, formatValue } from "./format.js";
export type { ResolveResult } from "./format.js";

export interface RenderOptions {
  mode?: "strict" | "tolerant";
  locale?: string;
  timezone?: string;
  missing?: "error" | "empty" | "keep";
}

export interface RenderResult {
  document: PortableDocument;
  diagnostics: Array<{ path?: string; code: string; severity: "error" | "warn" | "info"; message?: string }>;
  usedVariables: string[];
  unusedVariables: string[];
  hash: string | null;
}

/** Most items a loop block expands (the rest are dropped with a diagnostic). */
export const LOOP_LIMIT = 1000;

const PAGE_VARIABLES = new Set(["pageNumber", "totalPages", "documentTitle", "date"]);

/** Appends `suffix` to every node id in a copied subtree, so loop copies stay unique. */
function withSuffixedIds<T>(node: T, suffix: string): T {
  if (Array.isArray(node)) {
    for (const n of node) withSuffixedIds(n, suffix);
    return node;
  }
  if (node && typeof node === "object") {
    const o = node as Record<string, unknown>;
    if (typeof o.id === "string" && (typeof o.type === "string" || Array.isArray(o.cells) || Array.isArray(o.content) || Array.isArray(o.blocks))) {
      if (!o.id.endsWith(suffix)) o.id = `${o.id}${suffix}`;
    }
    for (const v of Object.values(o)) if (v && typeof v === "object") withSuffixedIds(v, suffix);
  }
  return node;
}

export function renderTemplate(document: PortableDocument, data: Record<string, unknown>, options: RenderOptions = {}): RenderResult {
  const { mode = "strict", locale = "es-AR", timezone = "America/Argentina/Buenos_Aires", missing = "error" } = options;
  const copy: PortableDocument = JSON.parse(JSON.stringify(document));
  const diagnostics: RenderResult["diagnostics"] = [];
  const used = new Set<string>();
  const unused = new Set<string>(Object.keys(data));

  type Blocks = PortableDocument["root"]["children"];
  type Scope = Record<string, unknown>;

  const warned = new Set<string>();
  /** Missing values that never stopped a render: reported once, without failing strict mode. */
  function warnMissing(path: string): void {
    if (warned.has(path)) return;
    warned.add(path);
    diagnostics.push({ path, code: "missing-variable", severity: "warn", message: `missing ${path}` });
  }

  /** `{{path}}` inside a link target. Exporters still drop targets that are not http(s) or mailto. */
  function resolveHref(href: string, scope: Scope): string {
    if (typeof href !== "string" || !href.includes("{{")) return href;
    return href.replace(/\{\{[^{}]*\}\}/g, (source) => {
      const v = parseVariableSource(source);
      if (!v.ok) return source;
      used.add(v.path);
      unused.delete(v.path.split(".")[0]!);
      const res = safeResolve(scope, v.path);
      if (res.found) return formatValue(res.value, v.format, locale, timezone);
      if (v.fallback === undefined) warnMissing(v.path);
      return v.fallback ?? "";
    });
  }

  /**
   * Expands conditionals and loops in place (at any depth: callouts, columns,
   * table cells…), then resolves variables in what is left.
   */
  function walkBlocks(blocks: Blocks, scope: Scope): void {
    let i = 0;
    while (i < blocks.length) {
      const block = blocks[i] as unknown as Record<string, unknown>;
      if (block.type === "conditional") {
        const expr = String(block.expression ?? "");
        const isTrue = evaluateExpression(expr, scope);
        const replacementBlocks = (isTrue ? (block.children as Array<Record<string, unknown>>) : (block.elseChildren as Array<Record<string, unknown>>)) ?? [];
        blocks.splice(i, 1, ...(replacementBlocks as unknown as Blocks));
        continue;
      }
      if (block.type === "loop") {
        const expanded = expandLoop(block, scope);
        // Already resolved with the item's scope: skip past them.
        blocks.splice(i, 1, ...expanded);
        i += expanded.length;
        continue;
      }
      walkBlock(block, scope);
      i++;
    }
  }

  /** One copy of the loop body per item (ids made unique), each resolved with `alias` bound to the item. */
  function expandLoop(block: Record<string, unknown>, scope: Scope): Blocks {
    const path = String(block.path ?? "");
    const alias = String(block.alias ?? "item");
    const body = (block.children as Blocks | undefined) ?? [];
    const empty = (block.emptyChildren as Blocks | undefined) ?? [];
    const res = safeResolve(scope, path);
    used.add(path);
    unused.delete(path.split(".")[0]!);
    const out: Blocks = [];
    const emit = (blocks: Blocks, itemScope: Scope, suffix: string): void => {
      const copy = withSuffixedIds(JSON.parse(JSON.stringify(blocks)) as Blocks, suffix);
      walkBlocks(copy, itemScope);
      out.push(...copy);
    };
    if (!res.found || !Array.isArray(res.value)) {
      diagnostics.push({ path, code: res.found ? "loop-not-array" : "missing-variable", severity: res.found ? "error" : missing === "error" ? "error" : "warn", message: `loop over ${path}: ${res.found ? "not an array" : "missing"}` });
      if (mode === "strict" && (res.found || missing === "error")) throw new Error(`loop ${path} is not an array`);
      emit(empty, scope, `_${String(block.id)}_empty`);
      return out;
    }
    const all = res.value as unknown[];
    if (all.length > LOOP_LIMIT) diagnostics.push({ path, code: "loop-limit", severity: "error", message: `limit ${LOOP_LIMIT}` });
    const items = all.slice(0, LOOP_LIMIT);
    if (!items.length) {
      emit(empty, scope, `_${String(block.id)}_empty`);
      return out;
    }
    items.forEach((item, idx) => {
      emit(body, { ...scope, [alias]: item, [`${alias}Index`]: idx + 1 }, `_${String(block.id)}_${idx}`);
    });
    // One list repeated per item reads (and numbers) as a single list.
    if (body.length === 1 && body[0]!.type === "list") {
      const lists = out.filter((b) => b.type === "list");
      if (lists.length === out.length && lists.length > 1) return [{ ...lists[0]!, items: lists.flatMap((l) => l.items) }];
    }
    return out;
  }

  function walkBlock(block: Record<string, unknown>, scope: Scope): void {
    const type = block.type as string;
    if (type === "paragraph" || type === "heading" || type === "quote") {
      const children = applyInlineConditions((block.children as Array<Record<string, unknown>> | undefined) ?? [], scope);
      const out: Array<Record<string, unknown>> = [];
      for (const inline of children) {
        if (inline.type === "variable") {
          const v = inline as unknown as { id: string; path: string; source: string; format?: string; fallback?: string; marks?: unknown; valueType: string };
          const res = safeResolve(scope, v.path);
          used.add(v.path);
          unused.delete(v.path.split(".")[0]!);
          if (!res.found) {
            if (v.fallback !== undefined) {
              out.push({ type: "text", id: `${v.id}_fb`, text: v.fallback, marks: v.marks });
              diagnostics.push({ path: v.path, code: "fallback-used", severity: "info" });
            } else if (missing === "error") {
              diagnostics.push({ path: v.path, code: "missing-variable", severity: "error", message: `missing ${v.path}` });
              if (mode === "strict") throw new Error(`missing variable ${v.path}`);
              out.push({ type: "text", id: `${v.id}_miss`, text: `{{${v.path}}}`, marks: v.marks });
            } else {
              out.push({ type: "text", id: `${v.id}_empty`, text: "", marks: v.marks });
            }
          } else {
            const formatted = formatValue(res.value, v.format, locale, timezone);
            if (formatted.length > MAX_VALUE_LENGTH) diagnostics.push({ path: v.path, code: "value-too-long", severity: "warn" });
            out.push({ type: "text", id: `${v.id}_val`, text: formatted.slice(0, MAX_VALUE_LENGTH), marks: v.marks });
          }
        } else if (inline.type === "link") {
          const link = inline as unknown as { id: string; href: string; children: Array<Record<string, unknown>> };
          const newChildren: Array<Record<string, unknown>> = [];
          for (const c of link.children) {
            if (c.type === "variable") {
              const v = c as unknown as { id: string; path: string; format?: string; fallback?: string; marks?: unknown };
              const res = safeResolve(scope, v.path);
              const markProp = v.marks ? { marks: v.marks } : {};
              used.add(v.path);
              unused.delete(v.path.split(".")[0]!);
              if (!res.found) {
                if (v.fallback !== undefined) newChildren.push({ type: "text", id: `${v.id}_fb`, text: v.fallback, ...markProp });
                else {
                  warnMissing(v.path);
                  newChildren.push(c);
                }
              } else {
                newChildren.push({ type: "text", id: `${v.id}_val`, text: formatValue(res.value, v.format, locale, timezone), ...markProp });
              }
            } else newChildren.push(c);
          }
          out.push({ ...inline, href: resolveHref(link.href, scope), children: newChildren });
        } else out.push(inline);
      }
      block.children = out;
    } else if (type === "table") {
      const tbl = block as unknown as {
        columns: unknown[];
        rows: Array<{ id: string; cells: Array<{ id: string; blocks: PortableDocument["root"]["children"] }> }>;
        repeat?: { path: string; alias: string; templateRowId: string; emptyFallback?: boolean };
      };
      const expanded = new Set<unknown>();
      if (tbl.repeat) {
        const rep = tbl.repeat;
        const res = safeResolve(scope, rep.path);
        used.add(rep.path);
        unused.delete(rep.path.split(".")[0]!);
        if (!res.found || !Array.isArray(res.value)) {
          diagnostics.push({ path: rep.path, code: "repeat-not-array", severity: "error" });
        } else {
          let templateRow = tbl.rows.find((r) => r.id === rep.templateRowId);
          if (!templateRow) {
            // Self-heal stale templateRowId saved by older editor versions.
            const aliasPrefix = `${rep.alias}.`;
            templateRow = tbl.rows.find((r) =>
              r.cells.some((c) => c.blocks.some((bl) =>
                (bl.type === "paragraph" || bl.type === "heading" || bl.type === "quote")
                && bl.children.some((inl) => inl.type === "variable" && typeof inl.path === "string" && inl.path.startsWith(aliasPrefix)),
              )),
            );
          }
          if (!templateRow) diagnostics.push({ code: "template-row-not-found", severity: "error" });
          else {
            const idx = tbl.rows.indexOf(templateRow);
            const limit = 1000;
            const arr = (res.value as unknown[]).slice(0, limit);
            if ((res.value as unknown[]).length > limit) diagnostics.push({ code: "repeat-limit", severity: "error", message: `limit ${limit}` });
            if (arr.length === 0 && !rep.emptyFallback) {
              tbl.rows.splice(idx, 1);
            } else {
              const newRows: typeof tbl.rows = [];
              for (let i = 0; i < arr.length; i++) {
                const item = arr[i];
                const dataWithAlias: Record<string, unknown> = { ...scope, [rep.alias]: item, [`${rep.alias}Index`]: i + 1, item };
                const newRow: typeof templateRow = JSON.parse(JSON.stringify(templateRow));
                newRow.id = `${templateRow.id}_r${i}`;
                for (const cell of newRow.cells) {
                  cell.id = `${cell.id}_r${i}`;
                  for (const b of cell.blocks) {
                    const bb = b as unknown as Record<string, unknown>;
                    if (bb.children) {
                      const out: Array<Record<string, unknown>> = [];
                      for (const inl of applyInlineConditions(bb.children as Array<Record<string, unknown>>, dataWithAlias)) {
                        if (inl.type === "variable" && typeof (inl as { path: string }).path === "string" && (inl as { path: string }).path.startsWith(`${rep.alias}.`)) {
                          const v = inl as unknown as { id: string; path: string; format?: string; fallback?: string; marks?: unknown };
                          const markProp = v.marks ? { marks: v.marks } : {};
                          const subPath = v.path.slice(rep.alias.length + 1);
                          const aliasRes = safeResolve(item, subPath);
                          let val: unknown = aliasRes.found ? aliasRes.value : undefined;
                          let found = aliasRes.found;
                          if (!found) {
                            const alt = safeResolve(dataWithAlias, v.path);
                            found = alt.found;
                            val = found ? (alt as { found: true; value: unknown }).value : undefined;
                          }
                          if (!found) {
                            if (v.fallback !== undefined) out.push({ type: "text", id: `${v.id}_fb`, text: v.fallback, ...markProp });
                            else {
                              warnMissing(v.path);
                              out.push({ type: "text", id: `${v.id}_miss`, text: "", ...markProp });
                            }
                          } else {
                            out.push({ type: "text", id: `${v.id}_r${i}`, text: formatValue(val, v.format, locale, timezone), ...markProp });
                          }
                        } else if (inl.type === "variable") {
                          const v = inl as unknown as { id: string; path: string; format?: string; fallback?: string; marks?: unknown };
                          const markProp = v.marks ? { marks: v.marks } : {};
                          const r = safeResolve(dataWithAlias, v.path);
                          if (!r.found) {
                            if (v.fallback !== undefined) out.push({ type: "text", id: `${v.id}_fb`, text: v.fallback, ...markProp });
                            else out.push(inl);
                          } else out.push({ type: "text", id: `${v.id}_r${i}`, text: formatValue(r.value, v.format, locale, timezone), ...markProp });
                        } else out.push(inl);
                      }
                      bb.children = out;
                    }
                  }
                }
                // Links, lists, nested blocks… inside the row see the item too.
                for (const cell of newRow.cells) {
                  walkBlocks(cell.blocks, dataWithAlias);
                  withSuffixedIds(cell.blocks, `_r${i}`);
                }
                expanded.add(newRow);
                newRows.push(newRow);
              }
              tbl.rows.splice(idx, 1, ...newRows);
            }
          }
        }
      }
      for (const row of tbl.rows) if (!expanded.has(row)) for (const cell of row.cells) walkBlocks(cell.blocks, scope);
    } else if (type === "list") {
      const list = block as unknown as { items: Array<{ id: string; content: Array<Record<string, unknown>>; nested?: unknown }> };
      for (const item of list.items) {
        const fakeBlock: Record<string, unknown> = { type: "paragraph", id: `${item.id}_p`, children: item.content };
        walkBlock(fakeBlock, scope);
        item.content = fakeBlock.children as Array<Record<string, unknown>>;
        if (item.nested) walkBlock(item.nested as Record<string, unknown>, scope);
      }
    } else if (type === "callout") {
      const co = block as unknown as { children?: PortableDocument["root"]["children"] };
      if (co.children) walkBlocks(co.children, scope);
    } else if (type === "columns") {
      for (const col of (block.columns as Array<{ blocks?: Blocks }> | undefined) ?? []) if (col.blocks) walkBlocks(col.blocks, scope);
    }
  }

  /** Header and footer variables. Page number, page count, title and date belong to the exporters. */
  function resolveZones(): void {
    const hf = copy.page?.headerFooter;
    if (!hf) return;
    const zones = [hf.header, hf.footer, hf.firstPageHeader, hf.firstPageFooter, hf.evenPageHeader, hf.evenPageFooter];
    for (const zone of zones) for (const side of ["left", "center", "right"] as const) {
      const nodes = zone?.[side];
      if (!nodes) continue;
      zone[side] = (applyInlineConditions(nodes as unknown as Array<Record<string, unknown>>, data) as unknown as typeof nodes).map((n) => {
        if (n.type !== "variable" || PAGE_VARIABLES.has(n.path)) return n;
        const res = safeResolve(data, n.path);
        used.add(n.path);
        unused.delete(n.path.split(".")[0]!);
        if (!res.found) {
          if (n.fallback === undefined) warnMissing(n.path);
          return n;
        }
        return { type: "text" as const, id: n.id, text: formatValue(res.value, n.format, locale, timezone), ...(n.marks ? { marks: n.marks } : {}) };
      });
    }
  }

  try {
    walkBlocks(copy.root.children, data);
    // Footnote bodies are documents of their own: same data, same rules.
    for (const fn of Object.values(copy.footnotes ?? {})) walkBlocks(fn.blocks, data);
    resolveZones();
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    diagnostics.push({ code: "render-error", severity: "error", message: msg });
    if (mode === "strict") throw e;
  }

  return {
    document: copy,
    diagnostics,
    usedVariables: [...used],
    unusedVariables: [...unused],
    hash: null,
  };
}

/** Every variable node of the document, at any depth, in reading order. */
export function inspectVariables(doc: PortableDocument): Array<{ id: string; path: string; source: string }> {
  const vars: Array<{ id: string; path: string; source: string }> = [];
  const walk = (node: unknown): void => {
    if (Array.isArray(node)) node.forEach(walk);
    else if (node && typeof node === "object") {
      if ((node as { type?: string }).type === "variable") vars.push(node as { id: string; path: string; source: string });
      else Object.values(node).forEach(walk);
    }
  };
  walk(doc.root.children);
  walk(doc.footnotes);
  return vars;
}
