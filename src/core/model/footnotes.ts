/**
 * Footnote numbering shared by the editor and every exporter: a footnote's
 * mark is its customMark, or 1, 2, 3… in the order it is first referenced.
 */
import type { PortableDocument } from "./types.js";

/**
 * Mark of every referenced footnote: its customMark, or 1, 2, 3… in the order
 * the footnotes are first referenced (later references reuse the same mark).
 */
export function footnoteMarks(doc: PortableDocument): Map<string, string> {
  const marks = new Map<string, string>();
  let next = 1;
  walk(doc.root.children, (n) => {
    if (n.type !== "footnote-ref" || typeof n.footnoteId !== "string") return;
    if (marks.has(n.footnoteId)) return;
    const custom = typeof n.customMark === "string" && n.customMark ? n.customMark : undefined;
    marks.set(n.footnoteId, custom ?? String(next++));
  });
  return marks;
}

/** Copy of the document where every footnote-ref carries its resolved mark. */
export function withFootnoteMarks(doc: PortableDocument): PortableDocument {
  const marks = footnoteMarks(doc);
  if (!marks.size) return doc;
  const copy = structuredClone(doc);
  walk(copy.root.children, (n) => {
    if (n.type === "footnote-ref" && typeof n.footnoteId === "string" && !n.customMark) {
      n.customMark = marks.get(n.footnoteId) ?? "?";
    }
  });
  return copy;
}

/** Depth-first walk in document order over every object node. */
function walk(node: unknown, visit: (n: Record<string, unknown>) => void): void {
  if (Array.isArray(node)) {
    for (const c of node) walk(c, visit);
    return;
  }
  if (!node || typeof node !== "object") return;
  const o = node as Record<string, unknown>;
  visit(o);
  for (const v of Object.values(o)) if (v && typeof v === "object") walk(v, visit);
}
