/**
 * UI icons — Lucide-compatible 24x24 stroke icons (ISC-licensed path data).
 * All SVGs are inline, zero dependencies, colored via `currentColor` so they
 * can be recolored with CSS variables or the `color` option at render time.
 */

export type IconName =
  | "bold"
  | "italic"
  | "underline"
  | "strikethrough"
  | "code"
  | "heading1"
  | "heading2"
  | "heading3"
  | "listUnordered"
  | "listOrdered"
  | "quote"
  | "link"
  | "image"
  | "imagePlus"
  | "table"
  | "variable"
  | "equation"
  | "alignLeft"
  | "alignCenter"
  | "alignRight"
  | "alignJustify"
  | "undo2"
  | "redo2"
  | "clearFormat"
  | "color"
  | "background"
  | "gripVertical"
  | "plus"
  | "trash"
  | "chevronDown"
  | "chevronLeft"
  | "chevronRight"
  | "palette"
  | "paintBucket"
  | "download"
  | "sliders"
  | "copy"
  | "move"
  | "columns3"
  | "mergeCells"
  | "mergeRight"
  | "mergeDown"
  | "splitCell"
  | "rows3"
  | "insertColLeft"
  | "insertColRight"
  | "insertRowAbove"
  | "insertRowBelow"
  | "deleteRow"
  | "deleteCol"
  | "rowHCompact"
  | "rowHNormal"
  | "rowHLarge"
  | "alignTop"
  | "alignMiddle"
  | "alignBottom"
  | "eraser"
  | "fileText"
  | "panelLeft"
  | "split"
  | "moreHorizontal"
  | "minus";

export interface IconOptions {
  size?: number;
  color?: string;
  className?: string;
  title?: string;
  strokeWidth?: number;
}

const ICONS: Record<IconName, string> = {
  bold: '<path d="M14 12a4 4 0 0 0 0-8H6v8"/><path d="M15 20a4 4 0 0 0 0-8H6v8"/>',
  italic: '<line x1="19" x2="10" y1="4" y2="4"/><line x1="14" x2="5" y1="20" y2="20"/><line x1="15" x2="9" y1="4" y2="20"/>',
  underline: '<path d="M6 4v6a6 6 0 0 0 12 0V4"/><line x1="4" x2="20" y1="20" y2="20"/>',
  strikethrough: '<path d="M16 4H9a3 3 0 0 0-2.83 4"/><path d="M14 12a4 4 0 0 1 0 8H6"/><line x1="4" x2="20" y1="12" y2="12"/>',
  code: '<polyline points="16 18 22 12 16 6"/><polyline points="8 6 2 12 8 18"/>',
  heading1: '<path d="M4 12h8"/><path d="M4 18V6"/><path d="M12 18V6"/><path d="m17 12 3-2v8"/>',
  heading2: '<path d="M4 12h8"/><path d="M4 18V6"/><path d="M12 18V6"/><path d="M21 18h-4c0-4 4-3 4-6 0-1.5-2-2.5-4-1"/>',
  heading3: '<path d="M4 12h8"/><path d="M4 18V6"/><path d="M12 18V6"/><path d="M17.5 10.5c1.7-1 3.5 0 3.5 1.5a2 2 0 0 1-2 2c-.7 0-1.4-.3-1.9-.8"/><path d="M17.5 15.5c1.7 1 3.5 0 3.5-1.5"/>',
  listUnordered: '<line x1="8" x2="21" y1="6" y2="6"/><line x1="8" x2="21" y1="12" y2="12"/><line x1="8" x2="21" y1="18" y2="18"/><line x1="3" x2="3.01" y1="6" y2="6"/><line x1="3" x2="3.01" y1="12" y2="12"/><line x1="3" x2="3.01" y1="18" y2="18"/>',
  listOrdered: '<line x1="10" x2="21" y1="6" y2="6"/><line x1="10" x2="21" y1="12" y2="12"/><line x1="10" x2="21" y1="18" y2="18"/><path d="M4 6h1v4"/><path d="M4 10h2"/><path d="M6 18H4c0-1 2-2 2-3s-1-1.5-2-1"/>',
  quote: '<path d="M3 21c3 0 7-1 7-8V5c0-1.25-.756-2.017-2-2H4c-1.25 0-2 .75-2 1.972V11c0 1.25.75 2 2 2 1 0 1 0 1 1v1c0 1-1 2-2 2s-1 .008-1 1.031V20c0 1 0 1 1 1z"/><path d="M15 21c3 0 7-1 7-8V5c0-1.25-.757-2.017-2-2h-4c-1.25 0-2 .75-2 1.972V11c0 1.25.75 2 2 2h.75c0 2.25.25 4-2.75 4v3c0 1 0 1 1 1z"/>',
  link: '<path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/>',
  image: '<rect x="3" y="3" width="18" height="18" rx="2" ry="2"/><circle cx="8.5" cy="8.5" r="1.5"/><polyline points="21 15 16 10 5 21"/>',
  imagePlus: '<rect x="3" y="3" width="18" height="18" rx="2" ry="2"/><circle cx="8.5" cy="8.5" r="1.5"/><polyline points="21 15 16 10 5 21"/><line x1="9" x2="9" y1="2" y2="6"/><line x1="3" x2="7" y1="4" y2="4"/>',
  table: '<path d="M12 3v18"/><rect x="3" y="3" width="18" height="18" rx="2"/><path d="M3 9h18"/><path d="M3 15h18"/>',
  variable: '<path d="M4 6h3.5l1 1.8 1-1.8h4.7v1.2h-2.6l-1.7 3.1 1.7 3.1h2.6V14.5H9.4l-1-1.9-1 1.9H3.5V13h2.3l1.5-2.7L5.8 7.3H3.5V6z"/><path d="M15 9.5h4.5v1.2h-1.8v3.8h-1.2v-3.8h-1.5V9.5z"/>',
  equation: '<path d="M18 7V5a1 1 0 0 0-1-1H6.5a.5.5 0 0 0-.4.8l4.5 6a2 2 0 0 1 0 2.4l-4.5 6a.5.5 0 0 0 .4.8H17a1 1 0 0 0 1-1v-2"/>',
  alignLeft: '<line x1="21" x2="3" y1="6" y2="6"/><line x1="15" x2="3" y1="12" y2="12"/><line x1="17" x2="3" y1="18" y2="18"/>',
  alignCenter: '<line x1="21" x2="3" y1="6" y2="6"/><line x1="17" x2="7" y1="12" y2="12"/><line x1="19" x2="5" y1="18" y2="18"/>',
  alignRight: '<line x1="21" x2="3" y1="6" y2="6"/><line x1="21" x2="9" y1="12" y2="12"/><line x1="21" x2="7" y1="18" y2="18"/>',
  alignJustify: '<line x1="21" x2="3" y1="6" y2="6"/><line x1="21" x2="3" y1="12" y2="12"/><line x1="21" x2="3" y1="18" y2="18"/>',
  undo2: '<path d="M9 14 4 9l5-5"/><path d="M4 9h10.5a5.5 5.5 0 0 1 5.5 5.5 5.5 5.5 0 0 1-5.5 5.5H11"/>',
  redo2: '<path d="m15 14 5-5-5-5"/><path d="M20 9H9.5A5.5 5.5 0 0 0 4 14.5 5.5 5.5 0 0 0 9.5 20H13"/>',
  clearFormat: '<path d="M4 7V4h16v3"/><path d="M5 20h6"/><path d="M13 4 8 20"/><path d="m15 15 5 5"/><path d="m20 15-5 5"/>',
  color: '<circle cx="13.5" cy="6.5" r=".5" fill="currentColor"/><circle cx="17.5" cy="10.5" r=".5" fill="currentColor"/><circle cx="8.5" cy="7.5" r=".5" fill="currentColor"/><circle cx="6.5" cy="12.5" r=".5" fill="currentColor"/><path d="M12 2C6.5 2 2 6.5 2 12s4.5 10 10 10c.926 0 1.648-.746 1.648-1.688 0-.437-.18-.835-.437-1.125-.29-.289-.438-.652-.438-1.125a1.64 1.64 0 0 1 1.668-1.668h1.996c3.051 0 5.555-2.503 5.555-5.554C21.965 6.012 17.461 2 12 2z"/>',
  background: '<rect x="3" y="3" width="18" height="18" rx="2"/><path d="M12 7v10"/><path d="M7 12h10"/>',
  gripVertical: '<circle cx="9" cy="12" r="1"/><circle cx="9" cy="5" r="1"/><circle cx="9" cy="19" r="1"/><circle cx="15" cy="12" r="1"/><circle cx="15" cy="5" r="1"/><circle cx="15" cy="19" r="1"/>',
  plus: '<path d="M5 12h14"/><path d="M12 5v14"/>',
  trash: '<path d="M3 6h18"/><path d="M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6"/><path d="M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2"/><line x1="10" x2="10" y1="11" y2="17"/><line x1="14" x2="14" y1="11" y2="17"/>',
  chevronDown: '<path d="m6 9 6 6 6-6"/>',
  chevronLeft: '<path d="m15 18-6-6 6-6"/>',
  chevronRight: '<path d="m9 18 6-6-6-6"/>',
  palette: '<circle cx="13.5" cy="6.5" r=".5" fill="currentColor"/><circle cx="17.5" cy="10.5" r=".5" fill="currentColor"/><circle cx="8.5" cy="7.5" r=".5" fill="currentColor"/><circle cx="6.5" cy="12.5" r=".5" fill="currentColor"/><path d="M12 2C6.5 2 2 6.5 2 12s4.5 10 10 10c.926 0 1.648-.746 1.648-1.688 0-.437-.18-.835-.437-1.125-.29-.289-.438-.652-.438-1.125a1.64 1.64 0 0 1 1.668-1.668h1.996c3.051 0 5.555-2.503 5.555-5.554C21.965 6.012 17.461 2 12 2z"/>',
  paintBucket: '<path d="m19 11-8-8-8.6 8.6a2 2 0 0 0 0 2.8l5.2 5.2c.8.8 2 .8 2.8 0L19 11Z"/><path d="m5 2 5 5"/><path d="M2 13h15"/><path d="M22 20a2 2 0 1 1-4 0c0-1.6 1.7-2.4 2-4 .3 1.6 2 2.4 2 4Z"/>',
  download: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" x2="12" y1="15" y2="3"/>',
  sliders: '<line x1="4" x2="4" y1="21" y2="14"/><line x1="4" x2="4" y1="10" y2="3"/><line x1="12" x2="12" y1="21" y2="12"/><line x1="12" x2="12" y1="8" y2="3"/><line x1="20" x2="20" y1="21" y2="16"/><line x1="20" x2="20" y1="12" y2="3"/><line x1="2" x2="6" y1="14" y2="14"/><line x1="10" x2="14" y1="8" y2="8"/><line x1="18" x2="22" y1="16" y2="16"/>',
  copy: '<rect x="9" y="9" width="13" height="13" rx="2" ry="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/>',
  move: '<polyline points="5 9 2 12 5 15"/><polyline points="9 5 12 2 15 5"/><polyline points="15 19 12 22 9 19"/><polyline points="19 9 22 12 19 15"/><line x1="2" x2="22" y1="12" y2="12"/><line x1="12" x2="12" y1="2" y2="22"/>',
  columns3: '<rect x="3" y="3" width="18" height="18" rx="2"/><path d="M9 3v18"/><path d="M15 3v18"/>',
  mergeCells: '<rect x="3" y="3" width="18" height="18" rx="2"/><path d="M3 12h4"/><path d="M17 12h4"/><path d="m9.5 9.5 2.5 2.5-2.5 2.5"/><path d="m14.5 9.5-2.5 2.5 2.5 2.5"/>',
  mergeRight: '<rect x="3" y="3" width="18" height="18" rx="2"/><path d="M12 3v5"/><path d="M12 16v5"/><path d="M7 12h10"/><path d="m14 9 3 3-3 3"/>',
  mergeDown: '<rect x="3" y="3" width="18" height="18" rx="2"/><path d="M3 12h5"/><path d="M16 12h5"/><path d="M12 7v10"/><path d="m9 14 3 3 3-3"/>',
  splitCell: '<rect x="3" y="3" width="18" height="18" rx="2"/><path d="M12 3v18"/><path d="M3 12h18"/>',
  rows3: '<rect x="3" y="3" width="18" height="18" rx="2"/><path d="M3 9h18"/><path d="M3 15h18"/>',
  insertColLeft: '<rect x="13" y="3" width="8" height="18" rx="1"/><path d="M13 9h8"/><path d="M13 15h8"/><path d="M10 12H3"/><path d="m7 8-4 4 4 4"/>',
  insertColRight: '<rect x="3" y="3" width="8" height="18" rx="1"/><path d="M3 9h8"/><path d="M3 15h8"/><path d="M14 12h7"/><path d="m18 8 4 4-4 4"/>',
  insertRowAbove: '<rect x="3" y="13" width="18" height="8" rx="1"/><path d="M9 13v8"/><path d="M15 13v8"/><path d="M12 10V3"/><path d="m8 7 4-4 4 4"/>',
  insertRowBelow: '<rect x="3" y="3" width="18" height="8" rx="1"/><path d="M9 3v8"/><path d="M15 3v8"/><path d="M12 14v7"/><path d="m8 17 4 4 4-4"/>',
  deleteRow: '<rect x="3" y="8" width="18" height="8" rx="1"/><path d="M9 8v8"/><path d="M15 8v8"/><path d="M5 12h14"/>',
  deleteCol: '<rect x="8" y="3" width="8" height="18" rx="1"/><path d="M8 9h8"/><path d="M8 15h8"/><path d="M4 12h16"/>',
  rowHCompact: '<rect x="4" y="5" width="16" height="3" rx="0.5"/><rect x="4" y="10.5" width="16" height="3" rx="0.5"/><rect x="4" y="16" width="16" height="3" rx="0.5"/>',
  rowHNormal: '<rect x="4" y="4" width="16" height="5" rx="0.5"/><rect x="4" y="10.5" width="16" height="5" rx="0.5"/><rect x="4" y="17" width="16" height="3" rx="0.5"/>',
  rowHLarge: '<rect x="4" y="3" width="16" height="8" rx="0.5"/><rect x="4" y="13" width="16" height="8" rx="0.5"/>',
  alignTop: '<rect x="5" y="4" width="14" height="3" rx="0.5"/><rect x="8" y="11" width="8" height="3"/><rect x="8" y="17" width="8" height="3"/>',
  alignMiddle: '<rect x="8" y="4" width="8" height="3"/><rect x="5" y="10.5" width="14" height="3" rx="0.5"/><rect x="8" y="17" width="8" height="3"/>',
  alignBottom: '<rect x="8" y="4" width="8" height="3"/><rect x="8" y="10" width="8" height="3"/><rect x="5" y="17" width="14" height="3" rx="0.5"/>',
  eraser: '<path d="m7 21-4.3-4.3c-1-1-1-2.5 0-3.4l9.6-9.6c1-1 2.5-1 3.4 0l5.6 5.6c1 1 1 2.5 0 3.4L13 21"/><path d="M22 21H7"/><path d="m5 11 9 9"/>',
  fileText: '<path d="M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7z"/><polyline points="14 2 14 8 20 8"/><line x1="16" x2="8" y1="13" y2="13"/><line x1="16" x2="8" y1="17" y2="17"/>',
  panelLeft: '<rect x="3" y="3" width="18" height="18" rx="2"/><path d="M9 3v18"/>',
  split: '<path d="M8 3v18"/><path d="M16 3v18"/>',
  moreHorizontal: '<circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/><circle cx="5" cy="12" r="1"/>',
  minus: '<line x1="5" x2="19" y1="12" y2="12"/>',
};

const VIEWBOX = "0 0 24 24";

/**
 * Render a Lucide-style icon to inline SVG.
 * Color via `currentColor` by default; override with `color` or CSS `--pde-icon-color`.
 */
export function getIconSvg(name: IconName, opts: IconOptions = {}): string {
  const inner = ICONS[name];
  if (!inner) throw new Error(`Unknown icon: ${name}`);
  const size = opts.size ?? 16;
  const color = opts.color ?? "currentColor";
  const strokeWidth = opts.strokeWidth ?? 2;
  const klass = ["pde-icon", `pde-icon--${name}`, opts.className].filter(Boolean).join(" ");
  const title = opts.title ? `<title>${escapeHtml(opts.title)}</title>` : "";
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="${VIEWBOX}" role="img" aria-hidden="${opts.title ? "false" : "true"}" class="${klass}" style="color:${escapeAttr(color)}" fill="none" stroke="currentColor" stroke-width="${strokeWidth}" stroke-linecap="round" stroke-linejoin="round">${title}${inner}</svg>`;
}

export function getAllIcons(opts: IconOptions = {}): Record<IconName, string> {
  const out = {} as Record<IconName, string>;
  for (const name of Object.keys(ICONS) as IconName[]) out[name] = getIconSvg(name, opts);
  return out;
}

export function listIconNames(): IconName[] {
  return Object.keys(ICONS) as IconName[];
}

/**
 * CSS for icons + selection color — icons inherit color, selection uses theme token.
 */
export const iconCss = `
.pde-icon {
  display: inline-block;
  vertical-align: middle;
  flex-shrink: 0;
  width: var(--pde-icon-size, 16px);
  height: var(--pde-icon-size, 16px);
  color: var(--pde-icon-color, currentColor);
  pointer-events: none;
}
.pde-root::selection {
  background: var(--pde-color-selection, #cbd7ff);
}
.pde-toolbar button:hover .pde-icon,
.pde-toolbar button[aria-pressed="true"] .pde-icon {
  color: var(--pde-color-primary, #3659e3);
}
.pde-toolbar button:disabled .pde-icon {
  color: var(--pde-color-muted, #667085);
  opacity: 0.5;
}
`;

function escapeHtml(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}
function escapeAttr(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");
}