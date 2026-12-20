/**
 * Structural validator — Phase 2.1.2
 * Diagnostics with JSON Pointer, error limit, strict/tolerant modes.
 * Also validates LaTeX equation nodes (simple subset).
 */
import type { PortableDocument, BlockNode, InlineNode } from "../model/types.js";
import { latexSafetyErrors, validateLatex } from "../equation/index.js";
import { mathEngine } from "../math/registry.js";

/**
 * LaTeX checks. Structural by default (fast, no TeX parse); with `parse` the
 * formula is also parsed by MathJax, which reports unknown commands, bad
 * environments, misplaced `&`… (same result as the editor's live check).
 */
function checkLatex(latex: unknown, path: string, err: (path: string, code: string, message: string) => void, parse: boolean): void {
  if (typeof latex !== "string") {
    err(`${path}/latex`, "required", "equation latex required");
    return;
  }
  const found = parse ? validateLatex(latex).errors : latexSafetyErrors(latex);
  for (const e of found) {
    const message = e.code === "required" ? "equation latex required" : e.code === "too-long" ? "equation too long (max 2000 chars)" : `${e.message} in LaTeX: ${latex.slice(0, 30)}`;
    err(`${path}/latex`, e.code, message);
  }
}

export interface ValidationError {
  path: string;
  code: string;
  message: string;
  severity: "error" | "warn" | "info";
}

export interface ValidationResult {
  valid: boolean;
  errors: ValidationError[];
}

export interface ValidateOptions {
  strict?: boolean;
  maxErrors?: number;
  /**
   * Also parse every formula with MathJax (default false: structural checks only).
   * Needs the math engine: always loaded on the server entry; in the browser
   * `await loadMathEngine()` first, otherwise a single `latex-parse-skipped`
   * warning is reported and only structural checks run.
   */
  latexParse?: boolean;
}

const MAX_ERRORS = 100;

export function validateDocument(doc: PortableDocument, opts: ValidateOptions = {}): ValidationResult {
  const errors: ValidationError[] = [];
  const strict = opts.strict ?? true;
  const seenIds = new Set<string>();
  const latexParse = opts.latexParse === true && mathEngine() !== null;

  function err(path: string, code: string, message: string, severity: ValidationError["severity"] = "error"): void {
    if (errors.length >= (opts.maxErrors ?? MAX_ERRORS)) return;
    errors.push({ path, code, message, severity });
  }

  if (opts.latexParse && !latexParse) {
    err("", "latex-parse-skipped", "latexParse requested but the math engine is not loaded (await loadMathEngine()); structural LaTeX checks only", "warn");
  }

  // envelope
  if ((doc as unknown as Record<string, unknown>).schema !== "portable-doc") err("", "schema-type", `schema must be "portable-doc"`);
  if ((doc as PortableDocument).schemaVersion !== 1) err("/schemaVersion", "schema-version", `unsupported version ${(doc as PortableDocument).schemaVersion}`);
  if (typeof doc.id !== "string" || !doc.id) err("/id", "required", "id required");
  if (typeof doc.revision !== "number") err("/revision", "type", "revision must be number");
  if (!doc.root || doc.root.type !== "root") err("/root", "type", "root must be type root");
  if (doc.root && !Array.isArray(doc.root.children)) err("/root/children", "type", "root.children must be array");

  function checkId(id: string, path: string): void {
    if (typeof id !== "string" || !id) err(path, "id-required", "id required");
    else if (seenIds.has(id)) err(path, "duplicate-id", `duplicate id ${id}`);
    else seenIds.add(id);
  }

  if (doc.root?.id) checkId(doc.root.id, "/root/id");

  const validBlockTypes = new Set<BlockNode["type"]>([
    "paragraph",
    "heading",
    "quote",
    "list",
    "table",
    "image",
    "page-break",
    "horizontal-rule",
    "equation-block",
    "columns",
    "section-break",
    "table-of-contents",
    "code-block",
    "callout",
    "conditional",
    "loop",
  ]);
  const validInlineTypes = new Set<InlineNode["type"]>(["text", "variable", "link", "inline-image", "hard-break", "equation", "footnote-ref"]);

  function validateInline(node: InlineNode, path: string): void {
    if (!node || typeof (node as unknown as Record<string, unknown>).type !== "string") {
      err(path, "type", "inline node requires type");
      return;
    }
    checkId(node.id, `${path}/id`);
    if (!validInlineTypes.has(node.type as InlineNode["type"])) err(`${path}/type`, "unknown-type", `unknown inline type ${(node as {type:string}).type}`);
    if (node.type === "text") {
      if (typeof node.text !== "string") err(`${path}/text`, "type", "text.text must be string");
    }
    if (node.type === "variable") {
      if (typeof node.path !== "string" || !node.path) err(`${path}/path`, "required", "variable path required");
      else if (!/^[a-zA-Z_][a-zA-Z0-9_]*(\.[a-zA-Z_][a-zA-Z0-9_]*|\[\d+\])*$/.test(node.path)) {
        err(`${path}/path`, "invalid-path", `invalid variable path ${node.path}`);
      }
      if (node.source !== undefined && typeof node.source !== "string") err(`${path}/source`, "type", "source must be string");
    }
    if (node.type === "link") {
      if (typeof node.href !== "string") err(`${path}/href`, "type", "href must be string");
      if (node.href && /^javascript:/i.test(node.href)) err(`${path}/href`, "unsafe-url", "javascript: url forbidden");
      if (Array.isArray(node.children)) node.children.forEach((c, i) => validateInline(c as InlineNode, `${path}/children/${i}`));
    }
    if (node.type === "equation") checkLatex(node.latex, path, err, latexParse);
    if (node.type === "footnote-ref") {
      const fn = node as unknown as { footnoteId?: unknown; customMark?: unknown };
      if (typeof fn.footnoteId !== "string" || !fn.footnoteId) {
        err(`${path}/footnoteId`, "required", "footnoteId required");
      }
      if (fn.customMark !== undefined && typeof fn.customMark !== "string") {
        err(`${path}/customMark`, "type", "customMark must be string");
      }
    }
  }

  function validateBlock(node: BlockNode, path: string): void {
    if (!node || typeof (node as unknown as Record<string, unknown>).type !== "string") {
      err(path, "type", "block requires type");
      return;
    }
    checkId(node.id, `${path}/id`);
    if (!validBlockTypes.has(node.type)) err(`${path}/type`, "unknown-type", `unknown block type ${(node as {type:string}).type}`);
    if (node.type === "paragraph" || node.type === "heading" || node.type === "quote") {
      if (!Array.isArray(node.children)) err(`${path}/children`, "type", `${node.type} children must be array`);
      else node.children.forEach((c, i) => validateInline(c, `${path}/children/${i}`));
    }
    if (node.type === "list") {
      if (!Array.isArray(node.items)) err(`${path}/items`, "type", "list items must be array");
      else
        node.items.forEach((it, i) => {
          checkId(it.id, `${path}/items/${i}/id`);
          if (it.checked !== undefined && typeof it.checked !== "boolean") {
            err(`${path}/items/${i}/checked`, "type", "checked must be boolean");
          }
          if (Array.isArray(it.content)) it.content.forEach((c, j) => validateInline(c, `${path}/items/${i}/content/${j}`));
          if (it.nested) validateBlock(it.nested, `${path}/items/${i}/nested`);
        });
    }
    if (node.type === "table") {
      if (!Array.isArray(node.columns)) err(`${path}/columns`, "type", "columns must be array");
      if (!Array.isArray(node.rows)) err(`${path}/rows`, "type", "rows must be array");
      const colCount = node.columns?.length ?? 0;
      // Rows only list the cells that start in them: slots covered by a rowSpan
      // from above count towards the row width.
      const carry: number[] = new Array(colCount).fill(0);
      node.rows?.forEach((row, ri) => {
        checkId(row.id, `${path}/rows/${ri}/id`);
        if (!Array.isArray(row.cells)) err(`${path}/rows/${ri}/cells`, "type", "cells must be array");
        else {
          let spanSum = carry.filter((n) => n > 0).length;
          const next = carry.map((n) => Math.max(0, n - 1));
          let col = 0;
          row.cells.forEach((cell, ci) => {
            checkId(cell.id, `${path}/rows/${ri}/cells/${ci}/id`);
            while (col < colCount && carry[col]! > 0) col++;
            const cs = cell.colSpan ?? 1;
            const rs = cell.rowSpan ?? 1;
            spanSum += cs;
            if (rs > 1 && ri + rs > (node.rows?.length ?? 0)) err(`${path}/rows/${ri}/cells/${ci}`, "table-span", `rowSpan ${rs} exceeds table rows`);
            for (let k = 0; k < cs; k++) {
              if (col + k >= colCount) {
                err(`${path}/rows/${ri}/cells/${ci}`, "table-span", `colSpan ${cs} exceeds table columns`);
                break;
              }
              if (carry[col + k]! > 0) {
                err(`${path}/rows/${ri}/cells/${ci}`, "table-span", `colSpan ${cs} overlaps rowSpan at column ${col + k}`);
                break;
              }
              next[col + k] = Math.max(next[col + k]!, rs - 1);
            }
            col += cs;
            if (Array.isArray(cell.blocks)) cell.blocks.forEach((b, bi) => validateBlock(b, `${path}/rows/${ri}/cells/${ci}/blocks/${bi}`));
          });
          if (spanSum !== colCount && colCount > 0) err(`${path}/rows/${ri}`, "table-span", `row span ${spanSum} != columns ${colCount}`);
          for (let k = 0; k < colCount; k++) carry[k] = next[k]!;
        }
      });
      if (node.repeat) {
        if (typeof node.repeat.path !== "string") err(`${path}/repeat/path`, "type", "repeat.path required");
        if (typeof node.repeat.alias !== "string") err(`${path}/repeat/alias`, "type", "repeat.alias required");
        if (typeof node.repeat.templateRowId !== "string") err(`${path}/repeat/templateRowId`, "type", "repeat.templateRowId required");
      }
    }
    if (node.type === "image") {
      if (typeof node.assetId !== "string") err(`${path}/assetId`, "type", "image assetId required");
      if (node.assetId && !doc.assets?.[node.assetId] && strict) err(`${path}/assetId`, "missing-asset", `asset ${node.assetId} not in document.assets`);
    }
    if (node.type === "columns") {
      if (!Array.isArray(node.columns) || node.columns.length < 2) err(`${path}/columns`, "type", "columns requires at least 2 slots");
      else
        node.columns.forEach((col, i) => {
          checkId(col.id, `${path}/columns/${i}/id`);
          if (Array.isArray(col.blocks)) col.blocks.forEach((b, bi) => validateBlock(b, `${path}/columns/${i}/blocks/${bi}`));
        });
    }
    if (node.type === "equation-block") checkLatex(node.latex, path, err, latexParse);
    if (node.type === "section-break") {
      const s = (node as unknown as { settings?: Record<string, unknown> }).settings;
      if (s !== undefined && (typeof s !== "object" || s === null)) {
        err(`${path}/settings`, "type", "section settings must be object");
      } else if (s) {
        if (s.orientation !== undefined && s.orientation !== "portrait" && s.orientation !== "landscape") {
          err(`${path}/settings/orientation`, "enum", "orientation must be portrait or landscape");
        }
        if (s.widthUm !== undefined && (typeof s.widthUm !== "number" || s.widthUm <= 0)) {
          err(`${path}/settings/widthUm`, "range", "widthUm must be > 0");
        }
        if (s.heightUm !== undefined && (typeof s.heightUm !== "number" || s.heightUm <= 0)) {
          err(`${path}/settings/heightUm`, "range", "heightUm must be > 0");
        }
        if (s.restartPageNumbering !== undefined && typeof s.restartPageNumbering !== "boolean") {
          err(`${path}/settings/restartPageNumbering`, "type", "restartPageNumbering must be boolean");
        }
        if (s.startPageNumber !== undefined && (typeof s.startPageNumber !== "number" || s.startPageNumber < 1)) {
          err(`${path}/settings/startPageNumber`, "range", "startPageNumber must be >= 1");
        }
        if (s.marginsUm !== undefined) {
          const m = s.marginsUm as Record<string, unknown>;
          if (typeof m !== "object" || m === null) {
            err(`${path}/settings/marginsUm`, "type", "marginsUm must be object");
          } else {
            for (const side of ["top", "right", "bottom", "left"] as const) {
              if (m[side] !== undefined && (typeof m[side] !== "number" || (m[side] as number) < 0)) {
                err(`${path}/settings/marginsUm/${side}`, "range", `${side} margin must be >= 0`);
              }
            }
          }
        }
      }
    }
    if (node.type === "table-of-contents") {
      const toc = node as unknown as { maxDepth?: unknown; leaderStyle?: unknown };
      if (toc.maxDepth !== undefined && (typeof toc.maxDepth !== "number" || !Number.isInteger(toc.maxDepth) || (toc.maxDepth as number) < 1 || (toc.maxDepth as number) > 6)) {
        err(`${path}/maxDepth`, "range", "maxDepth must be integer between 1 and 6");
      }
      if (toc.leaderStyle !== undefined && !["dots", "line", "none"].includes(toc.leaderStyle as string)) {
        err(`${path}/leaderStyle`, "enum", "leaderStyle must be dots, line, or none");
      }
    }
    if (node.type === "code-block") {
      const cb = node as unknown as {
        code?: unknown;
        language?: unknown;
        showLineNumbers?: unknown;
        lineStart?: unknown;
      };
      if (typeof cb.code !== "string") {
        err(`${path}/code`, "type", "code must be string");
      }
      const validLangs = ["typescript", "javascript", "html", "css", "json", "sql", "python", "bash", "plain"];
      if (typeof cb.language !== "string" || !validLangs.includes(cb.language)) {
        err(`${path}/language`, "enum", `language must be one of: ${validLangs.join(", ")}`);
      }
      if (cb.showLineNumbers !== undefined && typeof cb.showLineNumbers !== "boolean") {
        err(`${path}/showLineNumbers`, "type", "showLineNumbers must be boolean");
      }
      if (cb.lineStart !== undefined && (typeof cb.lineStart !== "number" || !Number.isInteger(cb.lineStart) || cb.lineStart < 1)) {
        err(`${path}/lineStart`, "range", "lineStart must be integer >= 1");
      }
    }
    if (node.type === "callout") {
      const co = node as unknown as { variant?: unknown; title?: unknown; children?: unknown };
      const validVariants = ["info", "tip", "warning", "danger", "note"];
      if (typeof co.variant !== "string" || !validVariants.includes(co.variant)) {
        err(`${path}/variant`, "enum", `variant must be one of: ${validVariants.join(", ")}`);
      }
      if (co.title !== undefined && typeof co.title !== "string") {
        err(`${path}/title`, "type", "title must be string");
      }
      if (!Array.isArray(co.children)) {
        err(`${path}/children`, "type", "children must be array");
      } else {
        co.children.forEach((b: BlockNode, i: number) => validateBlock(b, `${path}/children/${i}`));
      }
    }
    if (node.type === "loop") {
      const loop = node as unknown as { path?: unknown; alias?: unknown; children?: unknown; emptyChildren?: unknown };
      if (typeof loop.path !== "string" || !/^[A-Za-z_][\w]*(\.[A-Za-z_][\w]*)*$/.test(loop.path)) {
        err(`${path}/path`, "required", "loop path must be a dotted data path (e.g. order.items)");
      }
      if (typeof loop.alias !== "string" || !/^[A-Za-z_]\w*$/.test(loop.alias) || ["__proto__", "constructor", "prototype"].includes(loop.alias)) {
        err(`${path}/alias`, "required", "loop alias must be an identifier");
      }
      for (const key of ["children", "emptyChildren"] as const) {
        const list = loop[key];
        if (list === undefined && key === "emptyChildren") continue;
        if (!Array.isArray(list)) err(`${path}/${key}`, "type", `${key} must be array`);
        else list.forEach((b: BlockNode, i: number) => validateBlock(b, `${path}/${key}/${i}`));
      }
    }
    if (node.type === "conditional") {
      const cond = node as unknown as { expression?: unknown; children?: unknown; elseChildren?: unknown };
      if (typeof cond.expression !== "string" || !cond.expression.trim()) {
        err(`${path}/expression`, "required", "expression required");
      }
      if (!Array.isArray(cond.children)) {
        err(`${path}/children`, "type", "children must be array");
      } else {
        cond.children.forEach((b: BlockNode, i: number) => validateBlock(b, `${path}/children/${i}`));
      }
      if (cond.elseChildren !== undefined) {
        if (!Array.isArray(cond.elseChildren)) {
          err(`${path}/elseChildren`, "type", "elseChildren must be array");
        } else {
          cond.elseChildren.forEach((b: BlockNode, i: number) => validateBlock(b, `${path}/elseChildren/${i}`));
        }
      }
    }
  }

  if (doc.root?.children) {
    doc.root.children.forEach((b, i) => validateBlock(b, `/root/children/${i}`));
  }

  // assets
  if (doc.assets) {
    for (const [k, a] of Object.entries(doc.assets)) {
      const p = `/assets/${k}`;
      if (a.id !== k) err(`${p}/id`, "asset-id-mismatch", `asset key ${k} != id ${a.id}`);
      if (!["image/png", "image/jpeg", "image/webp", "image/svg+xml"].includes(a.mediaType as string))
        err(`${p}/mediaType`, "media-type", `unsupported ${a.mediaType}`);
      if (typeof a.sha256 !== "string" || !/^[a-f0-9]{64}$/i.test(a.sha256)) err(`${p}/sha256`, "hash", "sha256 must be 64 hex");
      if (typeof a.byteLength !== "number" || a.byteLength < 0) err(`${p}/byteLength`, "type", "byteLength must be >=0");
    }
  }

  // footnotes
  if (doc.footnotes !== undefined) {
    if (typeof doc.footnotes !== "object" || doc.footnotes === null) {
      err("/footnotes", "type", "footnotes must be object");
    } else {
      for (const [k, fn] of Object.entries(doc.footnotes)) {
        const p = `/footnotes/${k}`;
        if (!fn || typeof fn !== "object") {
          err(p, "type", "footnote definition must be object");
          continue;
        }
        if (fn.id !== k) err(`${p}/id`, "id-mismatch", `footnote key ${k} != id ${fn.id}`);
        if (!Array.isArray(fn.blocks)) {
          err(`${p}/blocks`, "type", "footnote blocks must be array");
        } else {
          fn.blocks.forEach((b, i) => validateBlock(b, `${p}/blocks/${i}`));
        }
      }
    }
  }

  // page
  if (doc.page) {
    if (typeof doc.page.widthUm !== "number" || doc.page.widthUm <= 0) err("/page/widthUm", "range", "widthUm >0");
    if (typeof doc.page.heightUm !== "number" || doc.page.heightUm <= 0) err("/page/heightUm", "range", "heightUm >0");
    if (doc.page.headerFooter) {
      const hf = doc.page.headerFooter;
      if (typeof hf !== "object" || hf === null) {
        err("/page/headerFooter", "type", "headerFooter must be object");
      } else {
        if (hf.headerDistanceUm !== undefined && (typeof hf.headerDistanceUm !== "number" || hf.headerDistanceUm < 0)) {
          err("/page/headerFooter/headerDistanceUm", "range", "headerDistanceUm >= 0");
        }
        if (hf.footerDistanceUm !== undefined && (typeof hf.footerDistanceUm !== "number" || hf.footerDistanceUm < 0)) {
          err("/page/headerFooter/footerDistanceUm", "range", "footerDistanceUm >= 0");
        }
        const validateZone = (zone: unknown, zPath: string) => {
          if (!zone || typeof zone !== "object") {
            err(zPath, "type", `${zPath} must be object`);
            return;
          }
          const z = zone as Record<string, unknown>;
          for (const side of ["left", "center", "right"] as const) {
            if (z[side] !== undefined) {
              if (!Array.isArray(z[side])) {
                err(`${zPath}/${side}`, "type", `${side} must be array`);
              } else {
                (z[side] as InlineNode[]).forEach((inNode, idx) => validateInline(inNode, `${zPath}/${side}/${idx}`));
              }
            }
          }
        };

        if (hf.header) validateZone(hf.header, "/page/headerFooter/header");
        if (hf.footer) validateZone(hf.footer, "/page/headerFooter/footer");
        if (hf.firstPageHeader) validateZone(hf.firstPageHeader, "/page/headerFooter/firstPageHeader");
        if (hf.firstPageFooter) validateZone(hf.firstPageFooter, "/page/headerFooter/firstPageFooter");
        if (hf.evenPageHeader) validateZone(hf.evenPageHeader, "/page/headerFooter/evenPageHeader");
        if (hf.evenPageFooter) validateZone(hf.evenPageFooter, "/page/headerFooter/evenPageFooter");
      }
    }
  }

  // depth limit
  function depth(node: unknown, d = 0): void {
    if (d > 20) err("", "depth", "document too deep");
    const n = node as Record<string, unknown>;
    if (Array.isArray(n?.children)) (n.children as unknown[]).forEach((c) => depth(c, d + 1));
    if (Array.isArray(n?.rows))
      for (const r of n.rows as Array<Record<string, unknown>>) {
        for (const c of (r.cells as Array<Record<string, unknown>>) ?? []) {
          for (const b of (c.blocks as unknown[]) ?? []) depth(b, d + 1);
        }
      }
    if (Array.isArray(n?.columns))
      for (const col of n.columns as Array<Record<string, unknown>>) {
        if (Array.isArray(col.blocks)) for (const b of col.blocks) depth(b, d + 1);
      }
  }
  if (doc.root) depth(doc.root);

  function layoutNest(list: unknown[], d: number): void {
    for (const raw of list) {
      const b = raw as { type?: string; rows?: Array<{ cells: Array<{ blocks: unknown[] }> }>; columns?: Array<{ blocks?: unknown[] }> };
      if (b.type === "table" || b.type === "columns") {
        if (d >= 3) err("", "layout-depth", "nested table/columns max depth is 3");
        if (b.type === "table") for (const row of b.rows ?? []) for (const cell of row.cells) layoutNest(cell.blocks, d + 1);
        else for (const col of b.columns ?? []) layoutNest(col.blocks ?? [], d + 1);
      }
    }
  }
  if (doc.root?.children) layoutNest(doc.root.children, 0);

  return { valid: errors.filter((e) => e.severity === "error").length === 0, errors };
}

export function assertValid(doc: PortableDocument, opts?: ValidateOptions): ValidationResult {
  const res = validateDocument(doc, opts);
  if (!res.valid) {
    const msg = res.errors
      .slice(0, 5)
      .map((e) => `${e.path} ${e.code}: ${e.message}`)
      .join("; ");
    throw new Error(`Document invalid: ${msg}`);
  }
  return res;
}
