/** An SVG scene as a PDF form: real vectors, sharp at any size. */
import type { GradientStop, Group, Paint, SceneNode, Shape, SvgScene } from "../images/svg/scene.js";
import { mul, type Matrix, type PathSegment } from "./svg-path.js";

/** A PDF number. Huge ones, which only broken files have, are cut to what readers take. */
function num(n: number, digits: number): string {
  const s = (Number.isNaN(n) ? 0 : Math.min(1e7, Math.max(-1e7, n))).toFixed(digits).replace(/\.?0+$/, "");
  return s === "-0" ? "0" : s;
}
const f = (n: number): string => num(n, 4);
/** Matrices need more digits: some files scale by very small factors. */
const f6 = (n: number): string => num(n, 8);

/** False for effects this writer leaves to pixels: masks, translucent gradients, and groups that blend as one. */
export function fitsPdf(scene: SvgScene): boolean {
  const paintOk = (p: Paint | undefined): boolean => !p || p.kind === "solid" || (p.spread === "pad" && p.stops.every((s) => s.alpha === 1));
  const parts = (nodes: SceneNode[]): number => nodes.reduce((n, c) => n + (c.type === "group" ? parts(c.children) : (c.fill ? 1 : 0) + (c.stroke ? 1 : 0)), 0);
  const ok = (n: SceneNode): boolean => (n.type === "shape"
    ? paintOk(n.fill?.paint) && paintOk(n.stroke?.paint)
    : !n.mask && (n.alpha === 1 || parts(n.children) <= 1) && n.children.every(ok));
  return ok(scene.root);
}

/** The dictionary entries and the content of the form. It fills the unit square, like an image does. */
export function svgForm(scene: SvgScene): { dict: string; content: string } {
  const { width: w, height: h } = scene;
  const states = new Map<string, string>();
  const patterns: string[] = [];
  // The form is as tall as the image, with y up: `flip` takes scene coordinates to it.
  const flip: Matrix = [1, 0, 0, -1, 0, h];

  const pathOps = (path: PathSegment[]): string => path.map(({ op, pts }) => (op === "Z" ? "h" : `${pts.map((p) => `${f(p[0])} ${f(p[1])}`).join(" ")} ${op.toLowerCase()}`)).join("\n") + "\n";
  const alphaOp = (kind: "ca" | "CA", alpha: number): string => {
    const key = `/${kind} ${f(alpha)}`;
    if (!states.has(key)) states.set(key, `G${states.size}`);
    return `/${states.get(key)!} gs\n`;
  };
  const paintOp = (p: Paint, m: Matrix, stroke: boolean): string => {
    if (p.kind === "solid") return `${p.rgb.map(f).join(" ")} ${stroke ? "RG" : "rg"}\n`;
    // Patterns ignore the current matrix: theirs starts at the form.
    patterns.push(`<< /PatternType 2 /Matrix [${mul(mul(flip, m), p.m).map(f6).join(" ")}] /Shading << /ShadingType ${p.kind === "linear" ? 2 : 3} /ColorSpace /DeviceRGB /Coords [${p.coords.map(f6).join(" ")}] /Extend [true true] /Function ${stopsFunction(p.stops)} >> >>`);
    return `/Pattern ${stroke ? "CS" : "cs"} /P${patterns.length - 1} ${stroke ? "SCN" : "scn"}\n`;
  };
  const shape = (s: Shape, alpha: number): string => {
    let out = `q ${s.m.map(f6).join(" ")} cm\n`;
    if (s.fill) out += alphaOp("ca", s.fill.alpha * alpha) + paintOp(s.fill.paint, s.m, false) + pathOps(s.path) + (s.fill.evenOdd ? "f*\n" : "f\n");
    if (s.stroke) {
      const k = s.stroke;
      out += `${alphaOp("CA", k.alpha * alpha)}${paintOp(k.paint, s.m, true)}${f(k.width)} w ${k.cap} J ${k.join} j ${f(k.miter)} M [${k.dash.map(f).join(" ")}] ${f(k.dashOffset)} d\n${pathOps(s.path)}S\n`;
    }
    return `${out}Q\n`;
  };
  const group = (g: Group, alpha: number): string => {
    const inner = g.children.map((c) => (c.type === "group" ? group(c, alpha * g.alpha) : shape(c, alpha * g.alpha))).join("");
    if (!g.clips.length || !inner) return inner;
    // An empty clip hides everything.
    const clips = g.clips.map((c) => `${c.path.length ? pathOps(c.path) : "0 0 0 0 re\n"}${c.evenOdd ? "W*" : "W"} n\n`).join("");
    return `q\n${clips}${inner}Q\n`;
  };

  const content = `${flip.map(f).join(" ")} cm\n${group(scene.root, 1)}`;
  const resources = [
    states.size ? `/ExtGState << ${[...states].map(([v, name]) => `/${name} << ${v} >>`).join(" ")} >>` : "",
    patterns.length ? `/Pattern << ${patterns.map((p, i) => `/P${i} ${p}`).join(" ")} >>` : "",
  ].filter(Boolean).join(" ");
  return {
    dict: `/Type /XObject /Subtype /Form /BBox [0 0 ${f(w)} ${f(h)}] /Matrix [${f6(1 / w)} 0 0 ${f6(1 / h)} 0 0] /Resources << ${resources} >>`,
    content,
  };
}

function stopsFunction(stops: GradientStop[]): string {
  const all = [...stops];
  if (all[0]!.offset > 0) all.unshift({ ...all[0]!, offset: 0 });
  if (all[all.length - 1]!.offset < 1) all.push({ ...all[all.length - 1]!, offset: 1 });
  // Two stops at the same place are a hard edge; PDF wants growing bounds.
  const parts = all.slice(1).map((b, i) => ({ a: all[i]!, b })).filter(({ a, b }) => b.offset - a.offset > 1e-6);
  const fn = ({ a, b }: { a: GradientStop; b: GradientStop }): string => `<< /FunctionType 2 /Domain [0 1] /C0 [${a.rgb.map(f).join(" ")}] /C1 [${b.rgb.map(f).join(" ")}] /N 1 >>`;
  if (parts.length === 1) return fn(parts[0]!);
  return `<< /FunctionType 3 /Domain [0 1] /Functions [${parts.map(fn).join(" ")}] /Bounds [${parts.slice(1).map((p) => f6(p.a.offset)).join(" ")}] /Encode [${parts.map(() => "0 1").join(" ")}] >>`;
}
