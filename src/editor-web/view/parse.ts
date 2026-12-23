/**
 * DOM → AST parser — parses contenteditable DOM into PortableDocument.
 */
import type { PortableDocument, BlockNode, TableNode, TableRow, TableCell, TablePreset, TableStyle, IdGenerator } from "../../core/model/types.js";
import { isTableLookFill, lookFromTableClass } from "../../core/model/table-look.js";
import { snapOfficeHex } from "../../core/model/office-colors.js";
import { pxToUm } from "../../export/layout/units.js";
import { parseInlines, nodeId } from "./parse-inlines.js";

export { parseInlines } from "./parse-inlines.js";

function cellBackgroundFromEl(tdEl: HTMLElement): string {
  const fromStyle = (tdEl.style.backgroundColor || tdEl.style.background || "").trim();
  if (fromStyle) return fromStyle;
  const attr = tdEl.getAttribute("style") ?? "";
  const m = /(?:^|;)\s*background(?:-color)?:\s*([^;]+)/i.exec(attr);
  return m?.[1]?.trim() ?? "";
}

const BLOCK_TAGS = new Set(["P", "H1", "H2", "H3", "H4", "H5", "H6", "BLOCKQUOTE", "UL", "OL", "TABLE", "HR", "FIGURE", "DIV", "ASIDE", "NAV"]);

/**
 * Blocks the editor shows but does not edit as text (contenteditable=false):
 * parsing their DOM back would lose data, so they are taken from the previous
 * document by id.
 */
const ATOMIC_BLOCKS = new Set(["code-block", "section-break", "table-of-contents", "conditional", "loop"]);

/** Every block of the document being re-parsed, by id (set by domToAst). */
let previousBlocks: Map<string, BlockNode> | null = null;
/** Track emitted block IDs during a single domToAst pass so Enter splits never duplicate IDs. */
let seenBlockIds: Set<string> | null = null;

function uniqueBlockId(el: HTMLElement, idGen: IdGenerator): string {
  const raw = nodeId(el, idGen);
  if (!seenBlockIds) return raw;
  if (!seenBlockIds.has(raw)) {
    seenBlockIds.add(raw);
    return raw;
  }
  const fresh = idGen.next();
  seenBlockIds.add(fresh);
  return fresh;
}

function collectBlocks(nodes: unknown, out: Map<string, BlockNode>): void {
  if (Array.isArray(nodes)) {
    for (const n of nodes) collectBlocks(n, out);
    return;
  }
  if (!nodes || typeof nodes !== "object") return;
  const o = nodes as Record<string, unknown>;
  if (typeof o.type === "string" && typeof o.id === "string" && (ATOMIC_BLOCKS.has(o.type) || o.type === "paragraph" || o.type === "table")) {
    out.set(o.id, o as unknown as BlockNode);
  }
  for (const v of Object.values(o)) if (v && typeof v === "object") collectBlocks(v, out);
}

export function parseBlockEl(el: HTMLElement, idGen: IdGenerator): BlockNode | null {
  const tag = el.tagName.toUpperCase();
  const ntype = el.getAttribute("data-node-type");
  const rawId = el.getAttribute("data-node-id") ?? "";
  const id = uniqueBlockId(el, idGen);

  if (ntype && ATOMIC_BLOCKS.has(ntype)) {
    const kept = previousBlocks?.get(rawId);
    if (ntype === "conditional" && el.querySelector(":scope > .pde-conditional-body")) {
      const bodyEl = el.querySelector(":scope > .pde-conditional-body") as HTMLElement;
      const elseEl = el.querySelector(":scope > .pde-conditional-else") as HTMLElement | null;
      const children: BlockNode[] = [];
      for (const c of Array.from(bodyEl.children)) {
        const b = parseBlockEl(c as HTMLElement, idGen);
        if (b) children.push(b);
      }
      const elseChildren: BlockNode[] = [];
      if (elseEl) {
        for (const c of Array.from(elseEl.children)) {
          const b = parseBlockEl(c as HTMLElement, idGen);
          if (b) elseChildren.push(b);
        }
      }
      const expr = el.getAttribute("data-expression") ?? (kept?.type === "conditional" ? kept.expression : "");
      return {
        type: "conditional",
        id,
        expression: expr,
        children: children.length ? children : [{ type: "paragraph", id: `${id}_p`, children: [{ type: "text", id: `${id}_t0`, text: "" }] }],
        ...(elseChildren.length ? { elseChildren } : {}),
      };
    }
    if (ntype === "loop" && el.querySelector(":scope > .pde-loop-body")) {
      const bodyEl = el.querySelector(":scope > .pde-loop-body") as HTMLElement;
      const emptyEl = el.querySelector(":scope > .pde-loop-empty") as HTMLElement | null;
      const children: BlockNode[] = [];
      for (const c of Array.from(bodyEl.children)) {
        const b = parseBlockEl(c as HTMLElement, idGen);
        if (b) children.push(b);
      }
      const emptyChildren: BlockNode[] = [];
      if (emptyEl) {
        for (const c of Array.from(emptyEl.children)) {
          const b = parseBlockEl(c as HTMLElement, idGen);
          if (b) emptyChildren.push(b);
        }
      }
      const path = el.getAttribute("data-path") ?? (kept?.type === "loop" ? kept.path : "");
      const alias = el.getAttribute("data-alias") ?? (kept?.type === "loop" ? kept.alias : "item");
      return {
        type: "loop",
        id,
        path,
        alias,
        children: children.length ? children : [{ type: "paragraph", id: `${id}_p`, children: [{ type: "text", id: `${id}_t0`, text: "" }] }],
        ...(emptyChildren.length ? { emptyChildren } : {}),
      };
    }
    return kept ? ({ ...(JSON.parse(JSON.stringify(kept)) as BlockNode), id }) : null;
  }
  if (ntype === "callout" || tag === "ASIDE") {
    const titleEl = el.querySelector(":scope > [data-callout-title]");
    const title = titleEl?.textContent?.trim() ?? "";
    const children: BlockNode[] = [];
    for (const child of Array.from(el.children)) {
      if (child === titleEl) continue;
      const b = parseBlockEl(child as HTMLElement, idGen);
      if (b) children.push(b);
    }
    if (!children.length) children.push({ type: "paragraph", id: `${id}_p`, children: [{ type: "text", id: `${id}_t0`, text: "" }] });
    const variantRaw = el.getAttribute("data-variant") ?? "info";
    const variant = (["info", "tip", "warning", "danger", "note"] as const).find((v) => v === variantRaw) ?? "info";
    return { type: "callout", id, variant, ...(title ? { title } : {}), children };
  }
  if (ntype === "page-break") return { type: "page-break", id };
  if (ntype === "equation-block") {
    const label = el.getAttribute("data-label") || "";
    return { type: "equation-block", id, latex: el.getAttribute("data-latex") ?? "", ...(label ? { label } : {}) };
  }
  if (ntype === "columns") {
    const cols = [];
    for (const child of Array.from(el.children)) {
      const colEl = child as HTMLElement;
      if (!colEl.classList.contains("pde-column")) continue;
      const colId = uniqueBlockId(colEl, idGen);
      const blocks: BlockNode[] = [];
      for (const bEl of Array.from(colEl.children)) {
        const b = parseBlockEl(bEl as HTMLElement, idGen);
        if (b) blocks.push(b);
      }
      if (!blocks.length) blocks.push({ type: "paragraph", id: `${colId}_p`, children: [{ type: "text", id: `${colId}_t0`, text: "" }] });
      const widthPct = Number(colEl.getAttribute("data-width-pct")) || undefined;
      const vaRaw = colEl.getAttribute("data-valign") || "";
      const vAlign = vaRaw === "middle" || vaRaw === "bottom" ? vaRaw as "middle" | "bottom" : undefined;
      cols.push({ id: colId, blocks, ...(widthPct ? { widthPct } : {}), ...(vAlign ? { vAlign } : {}) });
    }
    const gapAttr = el.getAttribute("data-gap-um");
    const gapUm = gapAttr !== null && gapAttr !== "" ? Number(gapAttr) : undefined;
    return { type: "columns", id, columns: cols, ...(gapUm !== undefined && Number.isFinite(gapUm) ? { gapUm } : {}) };
  }
  // Inline atomic nodes appearing as direct container children get wrapped in a paragraph
  if (ntype === "variable") {
    const vt = el.getAttribute("data-value-type");
    const valueType = (["string", "number", "boolean", "date", "image", "unknown"] as const).find((v) => v === vt) ?? "unknown";
    return {
      type: "paragraph",
      id: `${id}_w`,
      children: [{
        type: "variable",
        id,
        path: el.getAttribute("data-path") ?? "",
        source: el.getAttribute("data-source") ?? el.textContent ?? "",
        valueType,
      }],
    };
  }
  if (ntype === "equation") {
    return { type: "paragraph", id: `${id}_w`, children: [{ type: "equation", id, latex: el.getAttribute("data-latex") ?? "" }] };
  }
  if (ntype === "image" || tag === "FIGURE") {
    const imgEl = el.querySelector("img");
    const assetId = el.getAttribute("data-asset-id") ?? imgEl?.getAttribute("data-asset-id") ?? "";
    const wUm = Number(el.getAttribute("data-width-um")) || undefined;
    const hUm = Number(el.getAttribute("data-height-um")) || undefined;
    const alt = el.getAttribute("data-alt") ?? imgEl?.getAttribute("alt") ?? "";
    const title = el.getAttribute("data-title") ?? el.querySelector("figcaption")?.textContent ?? "";
    const alignRaw = el.style?.textAlign;
    const align = alignRaw && (alignRaw === "center" || alignRaw === "right") ? alignRaw : undefined;
    return { type: "image", id, assetId, alt, ...(title ? { title } : {}), ...(wUm ? { widthUm: wUm } : {}), ...(hUm ? { heightUm: hUm } : {}), ...(align ? { align } : {}) };
  }
  if (/^H[1-6]$/.test(tag)) {
    const alignRaw = (el as HTMLElement).style?.textAlign;
    const align = alignRaw && alignRaw !== "left" ? (alignRaw as "left" | "center" | "right" | "justify") : undefined;
    return { type: "heading", id, level: Number(tag[1]) as 1 | 2 | 3 | 4 | 5 | 6, children: parseInlines(el, idGen, {}, id), ...(align ? { align } : {}) };
  }
  if (tag === "BLOCKQUOTE") {
    const alignRaw = (el as HTMLElement).style?.textAlign;
    const align = alignRaw && alignRaw !== "left" ? (alignRaw as "left" | "center" | "right" | "justify") : undefined;
    return { type: "quote", id, children: parseInlines(el, idGen, {}, id), ...(align ? { align } : {}) };
  }
  if (tag === "UL" || tag === "OL") {
    const kind = tag === "UL" ? "unordered" : "ordered";
    const items = [];
    for (const li of Array.from(el.children)) {
      if (li.tagName.toUpperCase() !== "LI") continue;
      const liEl = li as HTMLElement;
      const nested = Array.from(liEl.children).find((c) => c.tagName.toUpperCase() === "UL" || c.tagName.toUpperCase() === "OL") as HTMLElement | undefined;
      const contentEl = liEl.cloneNode(true) as HTMLElement;
      // Remove the nested list from the CLONE, never from the live DOM element.
      const nestedClone = Array.from(contentEl.children).find((c) => c.tagName.toUpperCase() === "UL" || c.tagName.toUpperCase() === "OL");
      if (nestedClone) nestedClone.remove();
      const liId = uniqueBlockId(liEl, idGen);
      // Task items: the checkbox carries the state, not the text.
      const box = liEl.querySelector(":scope > input.pde-task-checkbox") as HTMLInputElement | null;
      contentEl.querySelector(":scope > input.pde-task-checkbox")?.remove();
      const content = parseInlines(contentEl, idGen, {}, liId);
      if (box && content[0]?.type === "text") content[0] = { ...content[0], text: content[0].text.replace(/^\s/, "") };
      items.push({
        id: liId,
        content,
        ...(nested ? { nested: parseBlockEl(nested, idGen) as never } : {}),
        ...(box ? { checked: box.checked } : {}),
      });
    }
    return { type: "list", id, kind, items } as BlockNode;
  }
  if (tag === "TABLE") {
    return parseTable(el, idGen);
  }
  if (tag === "HR") return { type: "horizontal-rule", id };

  // Default: paragraph (also <div>, generic elements)
  const style = (el as HTMLElement).style;
  // Header cells are centered by default, so there "left" is a choice to keep.
  const align = style?.textAlign && (style.textAlign !== "left" || el.closest("th")) ? (style.textAlign as "left" | "center" | "right" | "justify") : undefined;
  // Empty paragraphs render as a single <br> — parse that back as an empty text node
  const onlyBr = el.children.length === 1 && el.children[0]!.tagName.toUpperCase() === "BR" && !(el.textContent ?? "").trim();
  const children = onlyBr ? [] : parseInlines(el, idGen, {}, id);
  if (onlyBr) children.push({ type: "text", id: `${id}_t0`, text: "" });
  const indentRaw = el.getAttribute("data-indent-level") || (style?.paddingLeft ? String(Math.round(parseFloat(style.paddingLeft) / 24)) : "");
  const indentLevel = Number(indentRaw) || undefined;
  const prevP = rawId ? previousBlocks?.get(rawId) : undefined;
  const prevStyle = prevP?.type === "paragraph" && prevP.style ? (JSON.parse(JSON.stringify(prevP.style)) as Record<string, unknown>) : undefined;
  return { type: "paragraph", id, children, ...(align ? { align } : {}), ...(indentLevel ? { indentLevel } : {}), ...(prevStyle ? { style: prevStyle as never } : {}) };
}

function parseTable(el: HTMLElement, idGen: IdGenerator): TableNode {
  const id = nodeId(el, idGen);
  // Column widths from colgroup
  const colEls = Array.from(el.querySelectorAll("colgroup col"));
  let columns: Array<{ id: string; widthUm: number }> = [];
  if (colEls.length) {
    columns = colEls.map((c) => {
      const cEl = c as HTMLElement;
      const um = Number(cEl.getAttribute("data-col-width-um"));
      const w = parseFloat(cEl.style.width) || 0;
      return { id: cEl.getAttribute("data-col-id") || idGen.next(), widthUm: um > 0 ? um : (w > 0 ? pxToUm(w) : 40000) };
    });
  }

  // Rows: collect TRs from tbody/thead children and direct TR children
  const rowEls: HTMLElement[] = [];
  for (const child of Array.from(el.children)) {
    const t = child.tagName.toUpperCase();
    if (t === "TBODY" || t === "THEAD" || t === "TFOOT") {
      for (const tr of Array.from(child.children)) if (tr.tagName.toUpperCase() === "TR") rowEls.push(tr as HTMLElement);
    } else if (t === "TR") {
      rowEls.push(child as HTMLElement);
    }
  }

  const rows: TableRow[] = [];
  for (const trEl of rowEls) {
    const cells: TableCell[] = [];
    let tdElIsTh = false;
    for (const td of Array.from(trEl.children)) {
      if (td.tagName.toUpperCase() !== "TD" && td.tagName.toUpperCase() !== "TH") continue;
      const tdEl = td as HTMLElement;
      if (tdEl.tagName.toUpperCase() === "TH") tdElIsTh = true;
      const colSpan = Number(tdEl.getAttribute("colspan")) || 1;
      const rowSpan = Number(tdEl.getAttribute("rowspan")) || 1;
      const tdId = nodeId(tdEl, idGen);
      // Cell blocks: block elements inside; text nodes wrapped into a paragraph
      const blocks: BlockNode[] = [];
      let textAcc: Text[] = [];
      const flushText = () => {
        if (!textAcc.length) return;
        const holder = el.ownerDocument.createElement("div");
        for (const t of textAcc) holder.appendChild(t.cloneNode(true));
        blocks.push({ type: "paragraph", id: `${tdId}_p`, children: parseInlines(holder, idGen, {}, `${tdId}_p`) });
        textAcc = [];
      };
      for (const child of Array.from(tdEl.childNodes)) {
        if (child.nodeType === Node.TEXT_NODE) {
          textAcc.push(child as Text);
          continue;
        }
        if (child.nodeType === Node.ELEMENT_NODE) {
          const childEl = child as HTMLElement;
          if (BLOCK_TAGS.has(childEl.tagName.toUpperCase()) && childEl.tagName.toUpperCase() !== "DIV") {
            flushText();
            const b = parseBlockEl(childEl, idGen);
            if (b) blocks.push(b);
          } else if (childEl.tagName.toUpperCase() === "DIV" && childEl.getAttribute("data-node-type")) {
            flushText();
            const b = parseBlockEl(childEl, idGen);
            if (b) blocks.push(b);
          } else {
            textAcc.push(childEl as unknown as Text);
          }
        }
      }
      flushText();
      if (!blocks.length) blocks.push({ type: "paragraph", id: `${tdId}_p`, children: [] });
      const bgRaw = cellBackgroundFromEl(tdEl);
      const bg = bgRaw && !isTableLookFill(bgRaw) ? snapOfficeHex(bgRaw) : "";
      const vaAttr = tdEl.getAttribute("data-valign") || tdEl.style.verticalAlign;
      const vAlign = vaAttr === "top" || vaAttr === "bottom" ? vaAttr as "top" | "bottom" : undefined;
      const cellStyle = { ...(bg ? { background: bg } : {}), ...(vAlign ? { vAlign } : {}) };
      cells.push({ id: tdId, colSpan, rowSpan, blocks, ...(Object.keys(cellStyle).length ? { style: cellStyle } : {}) });
    }
    const hUm = Number(trEl.getAttribute("data-height-um")) || undefined;
    const header = trEl.getAttribute("data-header") === "true" || trEl.parentElement?.tagName.toUpperCase() === "THEAD" || tdElIsTh;
    rows.push({ id: nodeId(trEl, idGen), cells, ...(header ? { header: true as const } : {}), ...(hUm ? { heightUm: hUm } : {}) });
  }

  if (!columns.length) {
    const colCount = Math.max(1, ...rows.map((r) => r.cells.reduce((n, c) => n + c.colSpan, 0)));
    columns = Array.from({ length: colCount }, () => ({ id: idGen.next(), widthUm: 40000 }));
  }

  const style = tableStyleFromEl(el);
  const rawTblId = el.getAttribute("data-node-id") ?? "";
  let repeat: TableNode["repeat"] = undefined;
  const repeatAttr = el.getAttribute("data-repeat");
  if (repeatAttr) {
    try { repeat = JSON.parse(repeatAttr) as TableNode["repeat"]; } catch { repeat = undefined; }
  }
  if (!repeat && rawTblId) {
    const prevT = previousBlocks?.get(rawTblId);
    if (prevT?.type === "table" && prevT.repeat) repeat = JSON.parse(JSON.stringify(prevT.repeat)) as TableNode["repeat"];
  }
  return { type: "table", id, columns, rows, ...(style ? { style } : {}), ...(repeat ? { repeat } : {}) };
}

function tableStyleFromEl(el: HTMLElement): TableStyle | undefined {
  const className = el.className;
  const density = (["compact", "normal", "large"] as const).find((d) => className.includes(`pde-table--${d}`));
  const preset = (["grid-banded", "list-header", "accent", "plain", "grid", "list"] as const).find((p) =>
    className.includes(`pde-table--${p}`),
  ) as TablePreset | undefined;
  const lookAttr = el.getAttribute("data-look");
  let look: TableStyle["look"] = undefined;
  if (lookAttr) {
    try { look = JSON.parse(lookAttr) as TableStyle["look"]; } catch { look = undefined; }
  }
  if (!look) look = lookFromTableClass(className, preset);
  const width = el.getAttribute("data-width") === "auto" ? "auto" : undefined;
  if (!density && !preset && !width && !Object.keys(look ?? {}).length) return undefined;
  return { ...(width ? { width } : {}), ...(density ? { density } : {}), ...(preset ? { preset } : {}), ...(look && Object.keys(look).length ? { look } : {}) };
}

/**
 * Parse the whole editor container into a PortableDocument.
 * Preserves ids from data-node-id; keeps document metadata/envelope from `prev`.
 */
const UI_OVERLAY_CLASSES = ["pde-block-handle", "pde-block-menu", "pde-image-resize", "pde-col-resize", "pde-table-menu", "pde-footnotes"];

export function domToAst(container: HTMLElement, prev: PortableDocument, idGen: IdGenerator): PortableDocument {
  const doc: PortableDocument = JSON.parse(JSON.stringify(prev));
  doc.root.children = [];
  const before = previousBlocks;
  const beforeSeen = seenBlockIds;
  previousBlocks = new Map();
  seenBlockIds = new Set();
  collectBlocks(prev.root.children, previousBlocks);
  try {
    for (const el of Array.from(container.children)) {
      const el2 = el as HTMLElement;
      // Skip transient UI overlays (block handles, menus, resize handles)
      if (UI_OVERLAY_CLASSES.some((c) => el2.classList.contains(c))) continue;
      const block = parseBlockEl(el2, idGen);
      if (block) doc.root.children.push(block);
    }
  } finally {
    previousBlocks = before;
    seenBlockIds = beforeSeen;
  }
  return doc;
}