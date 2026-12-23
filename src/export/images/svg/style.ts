import type { XmlElement } from "./xml.js";

export type Rgb = [number, number, number];
export type Style = Record<string, string>;

/** Properties children take from their parent. */
const INHERITED = [
  "fill", "stroke", "stroke-width", "stroke-linecap", "stroke-linejoin", "stroke-miterlimit", "stroke-dasharray", "stroke-dashoffset",
  "fill-opacity", "stroke-opacity", "fill-rule", "clip-rule", "color", "font-family", "font-size", "font-weight", "font-style",
  "text-anchor", "letter-spacing", "visibility", "dominant-baseline", "marker-start", "marker-mid", "marker-end",
];
const OWN = ["opacity", "display", "clip-path", "mask", "filter", "stop-color", "stop-opacity", "transform", "alignment-baseline", "baseline-shift"];
const PROPERTIES = new Set([...INHERITED, ...OWN]);

interface Compound { tag?: string; id?: string; classes: string[] }
interface Rule { path: Compound[]; weight: number; style: Style }

function parseDeclarations(css: string): Style {
  const out: Style = {};
  for (const part of css.split(";")) {
    const i = part.indexOf(":");
    if (i < 0) continue;
    const name = part.slice(0, i).trim().toLowerCase();
    const value = part.slice(i + 1).replace(/!\s*important/i, "").trim();
    if (name === "font") Object.assign(out, parseFont(value));
    else if (name === "marker") out["marker-start"] = out["marker-mid"] = out["marker-end"] = value;
    else if (PROPERTIES.has(name)) out[name] = value;
  }
  return out;
}

/** The `font` shorthand: "italic bold 12px/1.2 Arial, sans-serif". */
function parseFont(v: string): Style {
  const m = v.match(/^(.*?)([\d.]+(?:px|pt|em|rem|%|mm|cm|in)?)(?:\/\S+)?\s+(.+)$/);
  if (!m) return {};
  const weight = m[1]!.match(/bold(?:er)?|\b\d00\b/);
  return { "font-size": m[2]!, "font-family": m[3]!, ...(/italic|oblique/.test(m[1]!) ? { "font-style": "italic" } : {}), ...(weight ? { "font-weight": weight[0] } : {}) };
}

/** Rules of the <style> elements. Selectors by tag, class, id and ancestor; the rest are ignored. */
export function parseStylesheet(css: string): Rule[] {
  const rules: Rule[] = [];
  const clean = css.replace(/\/\*[\s\S]*?\*\//g, "").replace(/<!--|-->/g, "").replace(/@(?:import|charset)[^;]*;/g, "");
  for (const m of clean.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    const style = parseDeclarations(m[2]!);
    for (const selector of m[1]!.split(",")) {
      const parts = selector.trim().split(/\s*>\s*|\s+/);
      const path = parts.map(parseCompound);
      if (path.some((c) => !c)) continue;
      const weight = (path as Compound[]).reduce((n, c) => n + (c.id ? 10_000 : 0) + c.classes.length * 100 + (c.tag ? 1 : 0), 0);
      rules.push({ path: path as Compound[], weight, style });
    }
  }
  return rules.sort((a, b) => a.weight - b.weight);
}

function parseCompound(s: string): Compound | null {
  if (!/^(?:[\w-]+|\*)?(?:[.#][\w-]+)*$/.test(s) || !s) return null;
  const tag = s.match(/^[\w-]+/)?.[0];
  const id = s.match(/#([\w-]+)/)?.[1];
  return { ...(tag ? { tag } : {}), ...(id ? { id } : {}), classes: [...s.matchAll(/\.([\w-]+)/g)].map((c) => c[1]!) };
}

function matches(c: Compound, el: XmlElement): boolean {
  if ((c.tag && c.tag !== el.tag) || (c.id && c.id !== el.attrs.id)) return false;
  if (!c.classes.length) return true;
  const own = (el.attrs.class ?? "").split(/\s+/);
  return c.classes.every((k) => own.includes(k));
}

const PAINTS = new Set(["fill", "stroke", "stop-color"]);
const isPaint = (v: string): boolean => /^(?:none|currentcolor|context-(?:fill|stroke)|url\(.*)$/i.test(v) || parseCssColor(v) !== null;

/** The style of an element: inherited, then attributes, stylesheet and `style`. */
export function computeStyle(el: XmlElement, parent: Style, ancestors: XmlElement[], rules: Rule[]): Style {
  const own: Style = {};
  for (const [k, v] of Object.entries(el.attrs)) if (PROPERTIES.has(k)) own[k] = v.trim();
  for (const r of rules) {
    if (!matches(r.path[r.path.length - 1]!, el)) continue;
    let i = r.path.length - 2;
    for (let a = ancestors.length - 1; a >= 0 && i >= 0; a--) if (matches(r.path[i]!, ancestors[a]!)) i--;
    if (i < 0) Object.assign(own, r.style);
  }
  if (el.attrs.style) Object.assign(own, parseDeclarations(el.attrs.style));
  const out: Style = {};
  for (const k of INHERITED) if (parent[k] !== undefined) out[k] = parent[k]!;
  for (const [k, raw] of Object.entries(own)) {
    // No variables here: only their fallback can be used.
    const v = raw.replace(/var\(\s*--[\w-]+\s*(?:,\s*((?:[^()]|\([^()]*\))*))?\)/g, (_, fallback?: string) => fallback?.trim() ?? "");
    if (v === "inherit" || !v || (PAINTS.has(k) && !isPaint(v))) {
      if (parent[k] !== undefined) out[k] = parent[k]!;
    } else out[k] = v;
  }
  // Relative sizes depend on the parent, so they are settled here.
  if (own["font-size"]) out["font-size"] = String(fontSize(own["font-size"], Number(parent["font-size"] ?? 16)));
  if (out.color === "currentColor") out.color = parent.color ?? "black";
  return out;
}

const FONT_SIZES: Record<string, number> = { "xx-small": 9, "x-small": 10, small: 13, medium: 16, large: 18, "x-large": 24, "xx-large": 32 };

function fontSize(v: string, parent: number): number {
  if (Object.hasOwn(FONT_SIZES, v)) return FONT_SIZES[v]!;
  if (v === "smaller") return parent / 1.2;
  if (v === "larger") return parent * 1.2;
  return length(v, parent, parent) ?? parent;
}

const UNITS: Record<string, number> = { "": 1, px: 1, pt: 4 / 3, pc: 16, mm: 96 / 25.4, cm: 96 / 2.54, in: 96, rem: 16 };

/** A length in pixels. `whole` is what 100% means. */
export function length(v: string | undefined, whole: number, em = 16): number | undefined {
  const m = v?.trim().match(/^([-+]?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?)(%|[a-z]*)$/i);
  if (!m) return undefined;
  const n = Number(m[1]);
  const unit = m[2]!.toLowerCase();
  if (unit === "%") return (n * whole) / 100;
  if (unit === "em") return n * em;
  if (unit === "ex") return (n * em) / 2;
  return Object.hasOwn(UNITS, unit) ? n * UNITS[unit]! : undefined;
}

/** A number or percentage from 0 to 1. */
export function fraction(v: string | undefined, fallback = 1): number {
  const n = v?.trim().endsWith("%") ? parseFloat(v) / 100 : parseFloat(v ?? "");
  return Number.isFinite(n) ? Math.min(1, Math.max(0, n)) : fallback;
}

/** CSS color names, packed as name + hex. */
const NAMES = new Map(
  ("aliceblue f0f8ff antiquewhite faebd7 aqua 00ffff aquamarine 7fffd4 azure f0ffff beige f5f5dc bisque ffe4c4 black 000000 blanchedalmond ffebcd blue 0000ff "
  + "blueviolet 8a2be2 brown a52a2a burlywood deb887 cadetblue 5f9ea0 chartreuse 7fff00 chocolate d2691e coral ff7f50 cornflowerblue 6495ed cornsilk fff8dc "
  + "crimson dc143c cyan 00ffff darkblue 00008b darkcyan 008b8b darkgoldenrod b8860b darkgray a9a9a9 darkgreen 006400 darkgrey a9a9a9 darkkhaki bdb76b "
  + "darkmagenta 8b008b darkolivegreen 556b2f darkorange ff8c00 darkorchid 9932cc darkred 8b0000 darksalmon e9967a darkseagreen 8fbc8f darkslateblue 483d8b "
  + "darkslategray 2f4f4f darkslategrey 2f4f4f darkturquoise 00ced1 darkviolet 9400d3 deeppink ff1493 deepskyblue 00bfff dimgray 696969 dimgrey 696969 "
  + "dodgerblue 1e90ff firebrick b22222 floralwhite fffaf0 forestgreen 228b22 fuchsia ff00ff gainsboro dcdcdc ghostwhite f8f8ff gold ffd700 goldenrod daa520 "
  + "gray 808080 green 008000 greenyellow adff2f grey 808080 honeydew f0fff0 hotpink ff69b4 indianred cd5c5c indigo 4b0082 ivory fffff0 khaki f0e68c "
  + "lavender e6e6fa lavenderblush fff0f5 lawngreen 7cfc00 lemonchiffon fffacd lightblue add8e6 lightcoral f08080 lightcyan e0ffff lightgoldenrodyellow fafad2 "
  + "lightgray d3d3d3 lightgreen 90ee90 lightgrey d3d3d3 lightpink ffb6c1 lightsalmon ffa07a lightseagreen 20b2aa lightskyblue 87cefa lightslategray 778899 "
  + "lightslategrey 778899 lightsteelblue b0c4de lightyellow ffffe0 lime 00ff00 limegreen 32cd32 linen faf0e6 magenta ff00ff maroon 800000 "
  + "mediumaquamarine 66cdaa mediumblue 0000cd mediumorchid ba55d3 mediumpurple 9370db mediumseagreen 3cb371 mediumslateblue 7b68ee mediumspringgreen 00fa9a "
  + "mediumturquoise 48d1cc mediumvioletred c71585 midnightblue 191970 mintcream f5fffa mistyrose ffe4e1 moccasin ffe4b5 navajowhite ffdead navy 000080 "
  + "oldlace fdf5e6 olive 808000 olivedrab 6b8e23 orange ffa500 orangered ff4500 orchid da70d6 palegoldenrod eee8aa palegreen 98fb98 paleturquoise afeeee "
  + "palevioletred db7093 papayawhip ffefd5 peachpuff ffdab9 peru cd853f pink ffc0cb plum dda0dd powderblue b0e0e6 purple 800080 rebeccapurple 663399 red ff0000 "
  + "rosybrown bc8f8f royalblue 4169e1 saddlebrown 8b4513 salmon fa8072 sandybrown f4a460 seagreen 2e8b57 seashell fff5ee sienna a0522d silver c0c0c0 "
  + "skyblue 87ceeb slateblue 6a5acd slategray 708090 slategrey 708090 snow fffafa springgreen 00ff7f steelblue 4682b4 tan d2b48c teal 008080 thistle d8bfd8 "
  + "tomato ff6347 turquoise 40e0d0 violet ee82ee wheat f5deb3 white ffffff whitesmoke f5f5f5 yellow ffff00 yellowgreen 9acd32").match(/\w+ \w+/g)!.map((p) => p.split(" ") as [string, string]),
);

/** A CSS color with its opacity; null when it is not one. */
export function parseCssColor(v: string): { rgb: Rgb; alpha: number } | null {
  const s = v.trim().toLowerCase();
  if (s === "transparent") return { rgb: [0, 0, 0], alpha: 0 };
  let hex = NAMES.get(s) ?? s.match(/^#([0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/)?.[1];
  if (hex) {
    if (hex.length < 6) hex = [...hex].map((c) => c + c).join("");
    const n = (i: number): number => parseInt(hex!.slice(i, i + 2), 16) / 255;
    return { rgb: [n(0), n(2), n(4)], alpha: hex.length === 8 ? n(6) : 1 };
  }
  const m = s.match(/^(rgb|hsl)a?\(([^)]*)\)$/);
  if (!m) return null;
  const p = m[2]!.split(/[\s,/]+/).filter(Boolean);
  if (p.length < 3) return null;
  const alpha = p[3] === undefined ? 1 : fraction(p[3]);
  if (m[1] === "rgb") {
    const rgb = p.slice(0, 3).map((x) => (x.endsWith("%") ? fraction(x, NaN) : Math.min(1, Math.max(0, parseFloat(x) / 255)))) as Rgb;
    return rgb.every(Number.isFinite) ? { rgb, alpha } : null;
  }
  const h = ((parseFloat(p[0]!) % 360) + 360) % 360;
  const [sat, light] = [parseFloat(p[1]!) / 100, parseFloat(p[2]!) / 100];
  if (![h, sat, light].every(Number.isFinite)) return null;
  const a = sat * Math.min(light, 1 - light);
  const f = (n: number): number => {
    const k = (n + h / 30) % 12;
    return light - a * Math.max(-1, Math.min(k - 3, 9 - k, 1));
  };
  return { rgb: [f(0), f(8), f(4)], alpha };
}
