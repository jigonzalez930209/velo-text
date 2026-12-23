/** Turns an SVG file into a list of shapes ready to paint, with every reference and style settled. */
import { IDENTITY, mul, parseSvgPath, parseTransform, type Matrix, type PathSegment, type Pt } from "../../pdf/svg-path.js";
import { boxMatrix, boxOf, ellipsePath, rectPath, scaleOf, transformPath, viewBoxMatrix, type Box } from "./geometry.js";
import { computeStyle, fraction, length, parseCssColor, parseStylesheet, type Rgb, type Style } from "./style.js";
import { layoutText } from "./text.js";
import { parseXml, type XmlElement } from "./xml.js";

export interface GradientStop { offset: number; rgb: Rgb; alpha: number }

export type Paint =
  | { kind: "solid"; rgb: Rgb }
  /** `m` takes the coordinates of the gradient to those of the shape. */
  | { kind: "linear" | "radial"; coords: number[]; m: Matrix; stops: GradientStop[]; spread: "pad" | "reflect" | "repeat" };

export interface StrokeStyle { width: number; cap: 0 | 1 | 2; join: 0 | 1 | 2; miter: number; dash: number[]; dashOffset: number }

export interface Shape {
  type: "shape";
  path: PathSegment[];
  /** From the coordinates of the path to those of the image. */
  m: Matrix;
  fill?: { paint: Paint; alpha: number; evenOdd: boolean };
  stroke?: StrokeStyle & { paint: Paint; alpha: number };
}

export interface ClipPath { path: PathSegment[]; evenOdd: boolean }

export interface Group {
  type: "group";
  alpha: number;
  /** In the coordinates of the image; all of them apply. */
  clips: ClipPath[];
  mask?: Group;
  children: SceneNode[];
}

export type SceneNode = Shape | Group;

export interface SvgScene {
  /** Natural size, in pixels. The scene uses these coordinates, y down. */
  width: number;
  height: number;
  root: Group;
  /** Features left out, as readable names. */
  unsupported: string[];
}

const MAX_SHAPES = 50_000;
/** Counting every copy that <use> makes. */
const MAX_ELEMENTS = 200_000;
const MAX_DEPTH = 60;
const SKIP = new Set([
  "defs", "symbol", "clipPath", "mask", "linearGradient", "radialGradient", "pattern", "marker", "style", "title", "desc", "metadata", "script",
  "filter", "namedview", "animate", "animateTransform", "animateMotion", "set", "font", "cursor", "view",
]);
const UNDRAWN: Record<string, string> = { image: "embedded images", foreignObject: "HTML content (foreignObject)", video: "video" };

interface State {
  style: Style;
  m: Matrix;
  view: Box;
  ancestors: XmlElement[];
  /** References being followed, to stop at loops. */
  refs: string[];
  /** Inside a marker, the style of the line it belongs to. */
  context?: Style;
}

const isElement = (c: XmlElement | string): c is XmlElement => typeof c !== "string";
const href = (el: XmlElement): string => (el.attrs.href ?? el.attrs["xlink:href"] ?? "").trim();
const urlId = (v: string | undefined): string | undefined => v?.match(/^url\(\s*["']?#([^"')]+)["']?\s*\)/)?.[1];
export const textOf = (el: XmlElement): string => el.children.map((c) => (isElement(c) ? "" : c)).join("");

function parseViewBox(el: XmlElement): Box | null {
  const n = (el.attrs.viewBox ?? "").trim().split(/[\s,]+/).map(Number);
  return n.length === 4 && n.every(Number.isFinite) && n[2]! > 0 && n[3]! > 0 ? { x: n[0]!, y: n[1]!, w: n[2]!, h: n[3]! } : null;
}

/** Throws when the file is not a readable SVG. */
export function buildScene(data: Uint8Array): SvgScene {
  const svg = parseXml(data);
  if (svg.tag !== "svg") throw new Error("it is not an SVG");
  return new SceneBuilder(svg).build();
}

class SceneBuilder {
  private readonly ids = new Map<string, XmlElement>();
  private readonly rules;
  private readonly unsupported = new Set<string>();
  private shapes = 0;
  private elements = 0;

  constructor(private readonly svg: XmlElement) {
    let css = "";
    const walk = (el: XmlElement): void => {
      if (el.attrs.id && !this.ids.has(el.attrs.id)) this.ids.set(el.attrs.id, el);
      if (el.tag === "style") css += textOf(el);
      el.children.filter(isElement).forEach(walk);
    };
    walk(svg);
    this.rules = parseStylesheet(css);
  }

  build(): SvgScene {
    const box = parseViewBox(this.svg);
    const { width: aw, height: ah } = this.svg.attrs;
    const size = (v: string | undefined): number | undefined => (v?.includes("%") ? undefined : length(v, 0));
    let w = size(aw);
    let h = size(ah);
    if (box) {
      w ??= h ? (h * box.w) / box.h : box.w;
      h ??= (w * box.h) / box.w;
    }
    w = w && w > 0 ? w : 300;
    h = h && h > 0 ? h : 150;
    const view = box ?? { x: 0, y: 0, w, h };
    const m = viewBoxMatrix(view, w, h, this.svg.attrs.preserveAspectRatio);
    const style = computeStyle(this.svg, {}, [], this.rules);
    const root: Group = { type: "group", alpha: fraction(style.opacity), clips: [], children: this.children(this.svg, { style, m, view, ancestors: [this.svg], refs: [] }) };
    return { width: w, height: h, root, unsupported: [...this.unsupported] };
  }

  private children(el: XmlElement, s: State): SceneNode[] {
    return el.children.filter(isElement).flatMap((c) => this.element(c, s));
  }

  private element(el: XmlElement, parent: State): SceneNode[] {
    if (SKIP.has(el.tag)) return [];
    if (Object.hasOwn(UNDRAWN, el.tag)) {
      this.unsupported.add(UNDRAWN[el.tag]!);
      return [];
    }
    if (++this.elements > MAX_ELEMENTS) throw new Error("it has too many elements");
    if (parent.ancestors.length > MAX_DEPTH) throw new Error("its elements are nested too deeply");
    const style = computeStyle(el, parent.style, parent.ancestors, this.rules);
    if (style.display === "none") return [];
    const m = mul(parent.m, parseTransform(style.transform?.replace(/(deg|px)\b/g, "")));
    const s: State = { ...parent, style, m, ancestors: [...parent.ancestors, el] };
    const { nodes, bounds } = this.content(el, s);
    return this.wrap(nodes, s, bounds);
  }

  /** What an element draws, and its box when references may need it. */
  private content(el: XmlElement, s: State): { nodes: SceneNode[]; bounds: () => Box | null } {
    const of = (nodes: SceneNode[], path?: PathSegment[]): { nodes: SceneNode[]; bounds: () => Box | null } =>
      ({ nodes, bounds: () => (path ? boxOf(path) : null) });
    switch (el.tag) {
      case "g": case "a": case "switch":
        return of(this.children(el, s));
      case "svg":
        return of(this.viewport(el, s, el.attrs.width, el.attrs.height, el.attrs.x, el.attrs.y));
      case "use":
        return of(this.use(el, s));
      case "text": {
        const text = layoutText(el, s.style, (child, style, ancestors) => computeStyle(child, style, [...s.ancestors, ...ancestors], this.rules), s.view);
        for (const u of text.unsupported) this.unsupported.add(u);
        const all = text.runs.flatMap((r) => r.path);
        return of(text.runs.flatMap((r) => this.shape(r.path, { ...s, style: r.style }, all)), all);
      }
      default: {
        const path = this.geometry(el, s);
        if (!path) return of([]);
        return of([...this.shape(path, s), ...this.markers(path, s)], path);
      }
    }
  }

  private num(el: XmlElement, name: string, s: State, axis: "w" | "h" | "d"): number {
    const { w, h } = s.view;
    const whole = axis === "w" ? w : axis === "h" ? h : Math.sqrt((w * w + h * h) / 2);
    return length(el.attrs[name], whole, Number(s.style["font-size"] ?? 16)) ?? 0;
  }

  private geometry(el: XmlElement, s: State): PathSegment[] | null {
    const n = (name: string, axis: "w" | "h" | "d"): number => this.num(el, name, s, axis);
    switch (el.tag) {
      case "path": return parseSvgPath(el.attrs.d ?? "");
      case "rect": {
        const [w, h] = [n("width", "w"), n("height", "h")];
        if (w <= 0 || h <= 0) return null;
        const rx = el.attrs.rx ? n("rx", "w") : n("ry", "h");
        return rectPath(n("x", "w"), n("y", "h"), w, h, rx, el.attrs.ry ? n("ry", "h") : rx);
      }
      case "circle": {
        const r = n("r", "d");
        return r > 0 ? ellipsePath(n("cx", "w"), n("cy", "h"), r, r) : null;
      }
      case "ellipse": {
        const [rx, ry] = [n("rx", "w"), n("ry", "h")];
        return rx > 0 && ry > 0 ? ellipsePath(n("cx", "w"), n("cy", "h"), rx, ry) : null;
      }
      case "line": return [{ op: "M", pts: [[n("x1", "w"), n("y1", "h")]] }, { op: "L", pts: [[n("x2", "w"), n("y2", "h")]] }];
      case "polyline": case "polygon": {
        const v = (el.attrs.points ?? "").match(/[-+]?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?/gi)?.map(Number) ?? [];
        if (v.length < 4) return null;
        const path: PathSegment[] = [];
        for (let i = 0; i + 1 < v.length; i += 2) path.push({ op: i ? "L" : "M", pts: [[v[i]!, v[i + 1]!]] });
        if (el.tag === "polygon") path.push({ op: "Z", pts: [] });
        return path;
      }
      default: return null;
    }
  }

  /** `boxPath` is what gradients measure, when it is not the path itself (each word of a text, for instance). */
  private shape(path: PathSegment[], s: State, boxPath = path): Shape[] {
    const context = (v: string | undefined): string | undefined => (v === "context-stroke" ? s.context?.stroke : v === "context-fill" ? s.context?.fill : v);
    const { style } = s;
    if (!path.length || (style.visibility && style.visibility !== "visible")) return [];
    if (++this.shapes > MAX_SHAPES) throw new Error("it has too many shapes");
    const box = (): Box | null => boxOf(boxPath);
    const shape: Shape = { type: "shape", path, m: s.m };
    const fill = this.paint(context(style.fill) ?? "black", style, box);
    const fillAlpha = (fill?.alpha ?? 0) * fraction(style["fill-opacity"]);
    if (fill && fillAlpha > 0) shape.fill = { paint: fill.paint, alpha: fillAlpha, evenOdd: style["fill-rule"] === "evenodd" };
    const stroke = this.paint(context(style.stroke) ?? "none", style, box);
    const strokeAlpha = (stroke?.alpha ?? 0) * fraction(style["stroke-opacity"]);
    const size = (v: string | undefined): number | undefined => length(v, Math.sqrt((s.view.w ** 2 + s.view.h ** 2) / 2), Number(style["font-size"] ?? 16));
    const width = size(style["stroke-width"]) ?? 1;
    if (stroke && strokeAlpha > 0 && width > 0) {
      let dash = (style["stroke-dasharray"] ?? "none").split(/[\s,]+/).map((v) => size(v) ?? NaN);
      if (dash.some((d) => !(d >= 0)) || !dash.some((d) => d > 0)) dash = [];
      if (dash.length % 2) dash = [...dash, ...dash];
      shape.stroke = {
        paint: stroke.paint, alpha: strokeAlpha, width, dash, dashOffset: size(style["stroke-dashoffset"]) ?? 0,
        cap: style["stroke-linecap"] === "round" ? 1 : style["stroke-linecap"] === "square" ? 2 : 0,
        join: style["stroke-linejoin"] === "round" ? 1 : style["stroke-linejoin"] === "bevel" ? 2 : 0,
        miter: Math.max(1, Number(style["stroke-miterlimit"] ?? 4) || 4),
      };
    }
    return shape.fill || shape.stroke ? [shape] : [];
  }

  private paint(value: string, style: Style, box: () => Box | null): { paint: Paint; alpha: number } | null {
    const id = urlId(value);
    if (id) {
      const paint = this.gradient(id, box);
      if (paint) return paint;
      const fallback = value.replace(/^url\([^)]*\)\s*/, "");
      return fallback ? this.paint(fallback, style, box) : null;
    }
    if (value === "none") return null;
    const c = parseCssColor(/^currentcolor$/i.test(value) ? style.color ?? "black" : value) ?? { rgb: [0, 0, 0] as Rgb, alpha: 1 };
    return { paint: { kind: "solid", rgb: c.rgb }, alpha: c.alpha };
  }

  private gradient(id: string, box: () => Box | null): { paint: Paint; alpha: number } | null {
    const el = this.ids.get(id);
    if (!el) return null;
    if (el.tag === "pattern") this.unsupported.add("pattern fills");
    if (el.tag !== "linearGradient" && el.tag !== "radialGradient") return null;
    // A gradient may borrow its attributes and stops from others.
    const chain: XmlElement[] = [];
    for (let g: XmlElement | undefined = el; g && !chain.includes(g); g = this.ids.get(href(g).slice(1))) chain.push(g);
    const attr = (name: string): string | undefined => chain.find((g) => g.attrs[name] !== undefined)?.attrs[name];
    const stopsFrom = chain.find((g) => g.children.some((c) => isElement(c) && c.tag === "stop"));
    let last = 0;
    const stops = (stopsFrom?.children ?? []).filter(isElement).filter((c) => c.tag === "stop").map((c): GradientStop => {
      const st = computeStyle(c, computeStyle(stopsFrom!, {}, [], this.rules), [stopsFrom!], this.rules);
      const color = parseCssColor(/^currentcolor$/i.test(st["stop-color"] ?? "") ? st.color ?? "black" : st["stop-color"] ?? "black") ?? { rgb: [0, 0, 0] as Rgb, alpha: 1 };
      last = Math.max(last, fraction(c.attrs.offset, 0));
      return { offset: last, rgb: color.rgb, alpha: color.alpha * fraction(st["stop-opacity"]) };
    });
    if (!stops.length) return null;
    const solid = (s: GradientStop): { paint: Paint; alpha: number } => ({ paint: { kind: "solid", rgb: s.rgb }, alpha: s.alpha });
    if (stops.length === 1) return solid(stops[0]!);

    const user = attr("gradientUnits") === "userSpaceOnUse";
    const b = user ? null : box();
    // A gradient relative to a shape with no width or no height paints nothing.
    if (!user && (!b || !b.w || !b.h)) return null;
    const { w, h } = parseViewBox(this.svg) ?? { w: 100, h: 100 };
    const n = (name: string, fallback: string, whole: number): number => length(attr(name) ?? fallback, user ? whole : 1) ?? 0;
    const m = mul(b ? boxMatrix(b) : IDENTITY, parseTransform(attr("gradientTransform")));
    const method = attr("spreadMethod");
    const spread = method === "reflect" || method === "repeat" ? method : "pad";
    if (el.tag === "linearGradient") {
      const coords = [n("x1", "0%", w), n("y1", "0%", h), n("x2", "100%", w), n("y2", "0%", h)];
      if (coords[0] === coords[2] && coords[1] === coords[3]) return solid(stops[stops.length - 1]!);
      return { paint: { kind: "linear", coords, m, stops, spread }, alpha: 1 };
    }
    const d = Math.sqrt((w * w + h * h) / 2);
    const [cx, cy, r] = [n("cx", "50%", w), n("cy", "50%", h), n("r", "50%", d)];
    if (r <= 0) return solid(stops[stops.length - 1]!);
    let fx = attr("fx") === undefined ? cx : n("fx", "0", w);
    let fy = attr("fy") === undefined ? cy : n("fy", "0", h);
    const off = Math.hypot(fx - cx, fy - cy) / (r * 0.999);
    if (off > 1) { fx = cx + (fx - cx) / off; fy = cy + (fy - cy) / off; }
    return { paint: { kind: "radial", coords: [fx, fy, n("fr", "0%", d), cx, cy, r], m, stops, spread }, alpha: 1 };
  }

  private use(el: XmlElement, s: State): SceneNode[] {
    const id = href(el).startsWith("#") ? href(el).slice(1) : "";
    const target = this.ids.get(id);
    if (!target) {
      if (!id && href(el)) this.unsupported.add("references to other files");
      return [];
    }
    if (s.refs.includes(id)) return [];
    const m = mul(s.m, [1, 0, 0, 1, this.num(el, "x", s, "w"), this.num(el, "y", s, "h")]);
    const inner: State = { ...s, m, refs: [...s.refs, id] };
    if (target.tag !== "symbol" && target.tag !== "svg") return this.element(target, inner);
    const style = computeStyle(target, s.style, s.ancestors, this.rules);
    return this.viewport(target, { ...inner, style }, el.attrs.width ?? target.attrs.width, el.attrs.height ?? target.attrs.height);
  }

  /** The content of a nested <svg> or a <symbol>, clipped to its rectangle. */
  private viewport(el: XmlElement, s: State, width?: string, height?: string, x?: string, y?: string): SceneNode[] {
    const w = length(width ?? "100%", s.view.w) ?? s.view.w;
    const h = length(height ?? "100%", s.view.h) ?? s.view.h;
    if (w <= 0 || h <= 0) return [];
    const at = mul(s.m, [1, 0, 0, 1, length(x, s.view.w) ?? 0, length(y, s.view.h) ?? 0]);
    const box = parseViewBox(el);
    const view = box ?? { x: 0, y: 0, w, h };
    const m = box ? mul(at, viewBoxMatrix(box, w, h, el.attrs.preserveAspectRatio)) : at;
    const children = this.children(el, { ...s, m, view, ancestors: [...s.ancestors, el] });
    if (el.attrs.overflow === "visible" || !children.length) return children;
    return [{ type: "group", alpha: 1, clips: [{ path: transformPath(rectPath(0, 0, w, h), at), evenOdd: false }], children }];
  }

  /** Applies opacity, clip and mask. */
  private wrap(nodes: SceneNode[], s: State, bounds: () => Box | null): SceneNode[] {
    const { style } = s;
    if (style.filter && style.filter !== "none") this.unsupported.add("filters (shadows, blur)");
    if (!nodes.length) return [];
    const alpha = fraction(style.opacity);
    if (alpha <= 0) return [];
    const box = (): Box | null => bounds() ?? sceneBox(nodes, s.m);
    const clipId = urlId(style["clip-path"]);
    const clip = clipId ? this.clip(clipId, s, box) : [];
    const maskId = urlId(style.mask);
    const mask = maskId ? this.mask(maskId, s, box) : undefined;
    if (alpha === 1 && !clip.length && !mask) return nodes;
    return [{ type: "group", alpha, clips: clip, ...(mask ? { mask } : {}), children: nodes }];
  }

  private units(value: string | undefined, s: State, box: () => Box | null): State | null {
    if (value !== "objectBoundingBox") return s;
    const b = box();
    return b ? { ...s, m: mul(s.m, boxMatrix(b)) } : null;
  }

  private clip(id: string, s: State, box: () => Box | null): ClipPath[] {
    const el = this.ids.get(id);
    if (el?.tag !== "clipPath" || s.refs.includes(id)) return [];
    const inner = this.units(el.attrs.clipPathUnits, { ...s, style: computeStyle(el, {}, [], this.rules), refs: [...s.refs, id] }, box);
    if (!inner) return [];
    const m = mul(inner.m, parseTransform(el.attrs.transform));
    const shapes = leaves(this.children(el, { ...inner, m, ancestors: [this.svg, el] }));
    const evenOdd = shapes.length === 1 && this.clipRule(el) === "evenodd";
    const own = urlId(inner.style["clip-path"]);
    return [{ path: shapes.flatMap((n) => transformPath(n.path, n.m)), evenOdd }, ...(own ? this.clip(own, inner, box) : [])];
  }

  private clipRule(el: XmlElement): string | undefined {
    const child = el.children.find(isElement);
    return child && computeStyle(child, computeStyle(el, {}, [], this.rules), [el], this.rules)["clip-rule"];
  }

  private mask(id: string, s: State, box: () => Box | null): Group | undefined {
    const el = this.ids.get(id);
    if (el?.tag !== "mask" || s.refs.includes(id)) return undefined;
    const inner = this.units(el.attrs.maskContentUnits, { ...s, style: computeStyle(el, {}, [], this.rules), refs: [...s.refs, id] }, box);
    return { type: "group", alpha: 1, clips: [], children: inner ? this.children(el, { ...inner, ancestors: [this.svg, el] }) : [] };
  }

  /** Arrow heads and the like, at the vertices of a line. */
  private markers(path: PathSegment[], s: State): SceneNode[] {
    const { style } = s;
    const [first, mid, end] = [urlId(style["marker-start"]), urlId(style["marker-mid"]), urlId(style["marker-end"])];
    if (!first && !mid && !end) return [];
    const vertices: Array<{ at: Pt; into?: Pt; out?: Pt }> = [];
    let begin: Pt = [0, 0];
    for (const { op, pts } of path) {
      const at = op === "Z" ? begin : pts[pts.length - 1]!;
      const prev = vertices[vertices.length - 1];
      if (op === "M") begin = at;
      if (op !== "M" && prev) {
        // The direction of a curve is that of its control points.
        const away = [...pts, at].find((p) => p[0] !== prev.at[0] || p[1] !== prev.at[1]);
        const from = [prev.at, ...pts.slice(0, -1)].reverse().find((p) => p[0] !== at[0] || p[1] !== at[1]);
        if (away) prev.out = [away[0] - prev.at[0], away[1] - prev.at[1]];
        vertices.push({ at, ...(from ? { into: [at[0] - from[0], at[1] - from[1]] as Pt } : {}) });
      } else vertices.push({ at });
    }
    return vertices.flatMap((v, i) => [
      ...(i === 0 ? this.marker(first, v, s, true) : []),
      ...(i > 0 && i < vertices.length - 1 ? this.marker(mid, v, s, false) : []),
      ...(i === vertices.length - 1 ? this.marker(end, v, s, false) : []),
    ]);
  }

  private marker(id: string | undefined, v: { at: Pt; into?: Pt; out?: Pt }, s: State, start: boolean): SceneNode[] {
    const el = id ? this.ids.get(id) : undefined;
    if (!id || el?.tag !== "marker" || s.refs.includes(id)) return [];
    const unit = ([x, y]: Pt = [0, 0]): Pt => { const d = Math.hypot(x, y) || 1; return [x / d, y / d]; };
    const [a, b] = [unit(v.into), unit(v.out)];
    const orient = el.attrs.orient ?? "0";
    let angle = orient.startsWith("auto") ? (Math.atan2(a[1] + b[1], a[0] + b[0]) * 180) / Math.PI : parseFloat(orient) || 0;
    if (orient === "auto-start-reverse" && start) angle += 180;
    const scale = el.attrs.markerUnits === "userSpaceOnUse" ? 1 : length(s.style["stroke-width"], 0) ?? 1;
    const [w, h] = [length(el.attrs.markerWidth, 0) ?? 3, length(el.attrs.markerHeight, 0) ?? 3];
    if (!(w > 0 && h > 0)) return [];
    const box = parseViewBox(el);
    const fit = box ? viewBoxMatrix(box, w, h, el.attrs.preserveAspectRatio) : IDENTITY;
    const [rx, ry] = [length(el.attrs.refX, box?.w ?? w) ?? 0, length(el.attrs.refY, box?.h ?? h) ?? 0];
    const at = mul(mul(s.m, parseTransform(`translate(${v.at[0]} ${v.at[1]}) rotate(${angle}) scale(${scale})`)), [1, 0, 0, 1, -(fit[0] * rx + fit[4]), -(fit[3] * ry + fit[5])]);
    const children = this.children(el, { ...s, style: computeStyle(el, {}, [], this.rules), m: mul(at, fit), view: box ?? { x: 0, y: 0, w, h }, ancestors: [this.svg, el], refs: [...s.refs, id], context: s.style });
    if (!children.length || el.attrs.overflow === "visible" || /overflow:\s*visible/.test(el.attrs.style ?? "")) return children;
    return [{ type: "group", alpha: 1, clips: [{ path: transformPath(rectPath(0, 0, w, h), at), evenOdd: false }], children }];
  }
}

export function leaves(nodes: SceneNode[]): Shape[] {
  return nodes.flatMap((n) => (n.type === "shape" ? [n] : leaves(n.children)));
}

/** The box of several shapes, in the coordinates `m` starts from. */
function sceneBox(nodes: SceneNode[], m: Matrix): Box | null {
  const k = scaleOf(m);
  if (!k) return null;
  const det = m[0] * m[3] - m[1] * m[2];
  const inv: Matrix = [m[3] / det, -m[1] / det, -m[2] / det, m[0] / det, (m[2] * m[5] - m[3] * m[4]) / det, (m[1] * m[4] - m[0] * m[5]) / det];
  return boxOf(leaves(nodes).flatMap((n) => transformPath(n.path, mul(inv, n.m))));
}
