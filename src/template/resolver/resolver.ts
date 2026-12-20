/**
 * Template render — resolve variables into a document copy.
 */
import type { PortableDocument } from "../../core/model/types.js";
import { safeResolve, formatValue, MAX_VALUE_LENGTH } from "./format.js";
import { evaluateExpression } from "../evaluator/index.js";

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

/** Appends `suffix` to every node id in a copied subtree, so loop copies stay unique. */
function withSuffixedIds<T>(node: T, suffix: string): T {
  if (Array.isArray(node)) {
    for (const n of node) withSuffixedIds(n, suffix);
    return node;
  }
  if (node && typeof node === "object") {
    const o = node as Record<string, unknown>;
    if (typeof o.id === "string" && (typeof o.type === "string" || Array.isArray(o.cells) || Array.isArray(o.content) || Array.isArray(o.blocks))) {
      o.id = `${o.id}${suffix}`;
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
    return out;
  }

  function walkBlock(block: Record<string, unknown>, scope: Scope): void {
    const type = block.type as string;
    if (type === "paragraph" || type === "heading" || type === "quote") {
      const children = block.children as Array<Record<string, unknown>>;
      const out: Array<Record<string, unknown>> = [];
      for (const inline of children ?? []) {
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
        } else if (inline.type === "text" && typeof (inline as { text?: string }).text === "string") {
          let text = (inline as { text: string }).text;
          if (text.includes("{{#if ")) {
            const ifRegex = /\{\{#if\s+([^{}]+?)\}\}([\s\S]*?)(?:\{\{else\}\}([\s\S]*?))?\{\{\/if\}\}/g;
            let prevText = "";
            while (prevText !== text && text.includes("{{#if ")) {
              prevText = text;
              text = text.replace(ifRegex, (_m, expr, truthy, falsy) => {
                const isTrue = evaluateExpression(String(expr).trim(), scope);
                return isTrue ? truthy : (falsy ?? "");
              });
            }
            out.push({ ...inline, text });
          } else {
            out.push(inline);
          }
        } else if (inline.type === "link") {
          const link = inline as unknown as { id: string; href: string; children: Array<Record<string, unknown>> };
          const newChildren: Array<Record<string, unknown>> = [];
          for (const c of link.children) {
            if (c.type === "variable") {
              const v = c as unknown as { id: string; path: string; format?: string; fallback?: string; marks?: unknown };
              const res = safeResolve(scope, v.path);
              const markProp = v.marks ? { marks: v.marks } : {};
              if (!res.found) {
                if (v.fallback !== undefined) newChildren.push({ type: "text", id: `${v.id}_fb`, text: v.fallback, ...markProp });
                else newChildren.push(c);
              } else {
                newChildren.push({ type: "text", id: `${v.id}_val`, text: formatValue(res.value, v.format, locale, timezone), ...markProp });
              }
            } else newChildren.push(c);
          }
          out.push({ ...inline, children: newChildren });
        } else out.push(inline);
      }
      block.children = out;
    } else if (type === "table") {
      const tbl = block as unknown as {
        columns: unknown[];
        rows: Array<{ id: string; cells: Array<{ id: string; blocks: PortableDocument["root"]["children"] }> }>;
        repeat?: { path: string; alias: string; templateRowId: string; emptyFallback?: boolean };
      };
      if (tbl.repeat) {
        const rep = tbl.repeat;
        const res = safeResolve(scope, rep.path);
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
                const dataWithAlias: Record<string, unknown> = { ...scope, [rep.alias]: item, item };
                const newRow: typeof templateRow = JSON.parse(JSON.stringify(templateRow));
                newRow.id = `${templateRow.id}_r${i}`;
                for (const cell of newRow.cells) {
                  cell.id = `${cell.id}_r${i}`;
                  for (const b of cell.blocks) {
                    const bb = b as unknown as Record<string, unknown>;
                    if (bb.children) {
                      const out: Array<Record<string, unknown>> = [];
                      for (const inl of bb.children as Array<Record<string, unknown>>) {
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
                            else out.push({ type: "text", id: `${v.id}_miss`, text: "", ...markProp });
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
                newRows.push(newRow);
              }
              tbl.rows.splice(idx, 1, ...newRows);
            }
          }
        }
      }
      for (const row of tbl.rows) for (const cell of row.cells) walkBlocks(cell.blocks, scope);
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

  try {
    walkBlocks(copy.root.children, data);
    // Footnote bodies are documents of their own: same data, same rules.
    for (const fn of Object.values(copy.footnotes ?? {})) walkBlocks(fn.blocks, data);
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

export function inspectVariables(doc: PortableDocument): Array<{ id: string; path: string; source: string }> {
  const vars: Array<{ id: string; path: string; source: string }> = [];
  function walk(blocks: PortableDocument["root"]["children"]): void {
    for (const b of blocks) {
      const bb = b as unknown as Record<string, unknown>;
      if (Array.isArray(bb.children)) {
        for (const c of bb.children as Array<Record<string, unknown>>) if (c.type === "variable") vars.push(c as unknown as { id: string; path: string; source: string });
      }
      if (bb.type === "table") {
        const t = b as unknown as { rows: Array<{ cells: Array<{ blocks: PortableDocument["root"]["children"] }> }> };
        for (const r of t.rows) for (const cell of r.cells) walk(cell.blocks);
      }
      if (bb.type === "list") {
        const list = b as unknown as { items: Array<{ content: Array<Record<string, unknown>>; nested?: unknown }> };
        for (const it of list.items) {
          for (const c of it.content) if (c.type === "variable") vars.push(c as unknown as { id: string; path: string; source: string });
          if (it.nested) walk([it.nested as unknown as PortableDocument["root"]["children"][number]]);
        }
      }
    }
  }
  walk(doc.root.children);
  return vars;
}
