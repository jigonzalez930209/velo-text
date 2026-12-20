/**
 * DOM → AST parser — Phase 4.1.1 / 4.1.2
 * Parses the contenteditable DOM back into the canonical PortableDocument.
 * The AST is the source of truth; DOM is an editable view that mirrors it.
 *
 * ID policy (critical for history idempotence):
 *  - elements with `data-node-id` keep their ID
 *  - text nodes / hard breaks get deterministic IDs derived from their parent block
 *    (`<blockId>_t<index>`, `<blockId>_br<index>`) so repeated parses are stable
 *  - inline atomic nodes wrapped at container level get deterministic wrapper IDs
 */
import type { PortableDocument, BlockNode, InlineNode, TextMarks, TableNode, TableRow, TableCell, IdGenerator } from "../../core/model/types.js";
import { pxToUm } from "../../export/layout/units.js";
import { resolveDocumentFont } from "../../fonts/catalog.js";

export function nodeId(el: HTMLElement, idGen: IdGenerator): string {
  return el.getAttribute("data-node-id") || idGen.next();
}

function mergeTexts(nodes: InlineNode[]): InlineNode[] {
  const out: InlineNode[] = [];
  for (const n of nodes) {
    const last = out[out.length - 1];
    if (n.type === "text" && last && last.type === "text" && JSON.stringify((n as { marks?: TextMarks }).marks ?? {}) === JSON.stringify((last as { marks?: TextMarks }).marks ?? {})) {
      (last as { text: string }).text += (n as { text: string }).text;
    } else {
      out.push(n);
    }
  }
  return out;
}

interface ParseCtx {
  baseId: string;
  counter: number;
}

function nextInlineId(ctx: ParseCtx, prefix: string): string {
  return `${ctx.baseId}_${prefix}${ctx.counter++}`;
}

export function parseInlines(root: HTMLElement, idGen: IdGenerator, marks: TextMarks = {}, baseId?: string): InlineNode[] {
  const ctx: ParseCtx = { baseId: baseId ?? root.getAttribute("data-node-id") ?? "n", counter: 0 };
  const out: InlineNode[] = [];
  const walk = (node: Node, m: TextMarks): void => {
    if (node.nodeType === Node.TEXT_NODE) {
      const text = node.textContent ?? "";
      if (text) out.push({ type: "text", id: nextInlineId(ctx, "t"), text, ...(Object.keys(m).length ? { marks: { ...m } } : {}) });
      return;
    }
    if (node.nodeType !== Node.ELEMENT_NODE) return;
    const el = node as HTMLElement;
    const tag = el.tagName.toUpperCase();
    const ntype = el.getAttribute("data-node-type");
    if (ntype === "variable") {
      const vt = el.getAttribute("data-value-type");
      const valueType = (["string", "number", "boolean", "date", "image", "unknown"] as const).find((v) => v === vt) ?? "unknown";
      out.push({
        type: "variable",
        id: nodeId(el, idGen),
        path: el.getAttribute("data-path") ?? "",
        source: el.getAttribute("data-source") ?? el.textContent ?? "",
        valueType,
        ...(Object.keys(m).length ? { marks: { ...m } } : {}),
        ...(el.getAttribute("data-format") ? { format: el.getAttribute("data-format")! } : {}),
        ...(el.getAttribute("data-fallback") ? { fallback: el.getAttribute("data-fallback")! } : {}),
      });
    } else if (ntype === "equation") {
      out.push({ type: "equation", id: nodeId(el, idGen), latex: el.getAttribute("data-latex") ?? "", ...(el.classList.contains("pde-equation--block") ? { display: true as const } : {}) });
    } else if (ntype === "footnote-ref") {
      const customMark = el.getAttribute("data-custom-mark");
      out.push({ type: "footnote-ref", id: nodeId(el, idGen), footnoteId: el.getAttribute("data-footnote-id") ?? "", ...(customMark ? { customMark } : {}) });
    } else if (ntype === "link" || tag === "A") {
      // data-href keeps targets the view would not put in href (unsafe ones).
      const href = el.getAttribute("data-href") || el.getAttribute("href") || "#";
      const title = el.getAttribute("title") || "";
      const linkId = nodeId(el, idGen);
      out.push({
        type: "link",
        id: linkId,
        href,
        ...(title ? { title } : {}),
        children: parseInlines(el, idGen, m, `${linkId}_l${ctx.counter++}`) as never,
      });
    } else if (tag === "IMG") {
      const wUm = Number(el.getAttribute("data-width-um")) || undefined;
      const hUm = Number(el.getAttribute("data-height-um")) || undefined;
      out.push({
        type: "inline-image",
        id: nodeId(el, idGen),
        assetId: el.getAttribute("data-asset-id") ?? "",
        ...(wUm ? { widthUm: wUm } : {}),
        ...(hUm ? { heightUm: hUm } : {}),
      });
    } else if (tag === "BR") {
      out.push({ type: "hard-break", id: nextInlineId(ctx, "br") });
    } else if (tag === "STRONG" || tag === "B") {
      for (const c of Array.from(el.childNodes)) walk(c, { ...m, bold: true });
    } else if (tag === "EM" || tag === "I") {
      for (const c of Array.from(el.childNodes)) walk(c, { ...m, italic: true });
    } else if (tag === "U") {
      for (const c of Array.from(el.childNodes)) walk(c, { ...m, underline: true });
    } else if (tag === "S" || tag === "DEL") {
      for (const c of Array.from(el.childNodes)) walk(c, { ...m, strike: true });
    } else if (tag === "CODE") {
      for (const c of Array.from(el.childNodes)) walk(c, { ...m, code: true });
    } else if ((tag === "SPAN" || tag === "FONT") && !ntype) {
      const extra: TextMarks = { ...m };
      const color = el.style.color || el.getAttribute("color") || "";
      const bg = el.style.backgroundColor;
      const fs = el.style.fontSize;
      const ff = el.style.fontFamily || el.getAttribute("face") || "";
      if (color) extra.color = color;
      if (bg) extra.background = bg;
      if (fs) {
        const n = parseFloat(fs);
        extra.fontSizePt = fs.endsWith("px") ? Math.round(n * 72 / 96) : n;
      }
      if (ff) {
        const raw = ff.replace(/['"]/g, "").split(",")[0]?.trim();
        extra.fontFamily = resolveDocumentFont(raw)?.cssName ?? raw;
      }
      for (const c of Array.from(el.childNodes)) walk(c, extra);
    } else {
      for (const c of Array.from(el.childNodes)) walk(c, m);
    }
  };
  for (const child of Array.from(root.childNodes)) walk(child, marks);
  return mergeTexts(out);
}
