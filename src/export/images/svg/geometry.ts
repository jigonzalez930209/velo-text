import { mul, type Matrix, type PathSegment, type Pt } from "../../pdf/svg-path.js";

export const apply = (m: Matrix, [x, y]: Pt): Pt => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];

export function transformPath(path: PathSegment[], m: Matrix): PathSegment[] {
  return path.map((s) => ({ op: s.op, pts: s.pts.map((p) => apply(m, p)) }));
}

/** Null when the matrix flattens everything to a line. */
export function invert(m: Matrix): Matrix | null {
  const det = m[0] * m[3] - m[1] * m[2];
  if (!Number.isFinite(det) || Math.abs(det) < 1e-12) return null;
  const [a, b, c, d] = [m[3] / det, -m[1] / det, -m[2] / det, m[0] / det];
  return [a, b, c, d, -(a * m[4] + c * m[5]), -(b * m[4] + d * m[5])];
}

/** How much a matrix enlarges things, on average. */
export const scaleOf = (m: Matrix): number => Math.sqrt(Math.abs(m[0] * m[3] - m[1] * m[2]));

export interface Polyline { pts: Pt[]; closed: boolean }

/** Turns curves into short lines, `tolerance` away from the curve at most. */
export function flatten(path: PathSegment[], tolerance: number): Polyline[] {
  const out: Polyline[] = [];
  let cur: Polyline | null = null;
  const start = (p: Pt): Polyline => {
    const line: Polyline = { pts: [p], closed: false };
    out.push(line);
    return line;
  };
  for (const { op, pts } of path) {
    if (op === "M") cur = start(pts[0]!);
    else if (op === "Z") {
      if (cur) {
        cur.closed = true;
        // Drawing may go on from the point where the shape was closed.
        cur = { pts: [cur.pts[0]!], closed: false };
      }
    } else {
      if (!cur) cur = start([0, 0]);
      else if (out[out.length - 1] !== cur) out.push(cur);
      if (op === "L") cur.pts.push(pts[0]!);
      else {
        const [p0, p1, p2, p3] = [cur.pts[cur.pts.length - 1]!, pts[0]!, pts[1]!, pts[2]!];
        const bend = Math.max(Math.hypot(p0[0] - 2 * p1[0] + p2[0], p0[1] - 2 * p1[1] + p2[1]), Math.hypot(p1[0] - 2 * p2[0] + p3[0], p1[1] - 2 * p2[1] + p3[1]));
        const n = Math.min(200, Math.max(1, Math.ceil(Math.sqrt((0.75 * bend) / tolerance))));
        for (let i = 1; i <= n; i++) {
          const t = i / n, u = 1 - t;
          const [a, b, c, d] = [u * u * u, 3 * u * u * t, 3 * u * t * t, t * t * t];
          cur.pts.push([a * p0[0] + b * p1[0] + c * p2[0] + d * p3[0], a * p0[1] + b * p1[1] + c * p2[1] + d * p3[1]]);
        }
      }
    }
  }
  return out;
}

export interface Box { x: number; y: number; w: number; h: number }

export function boxOf(path: PathSegment[]): Box | null {
  let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity];
  for (const { pts } of flatten(path, 0.05)) {
    for (const [x, y] of pts) {
      x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y);
    }
  }
  return x1 >= x0 ? { x: x0, y: y0, w: x1 - x0, h: y1 - y0 } : null;
}

export const boxMatrix = (b: Box): Matrix => [b.w, 0, 0, b.h, b.x, b.y];

/** Fits a viewBox into a rectangle, as preserveAspectRatio asks. */
export function viewBoxMatrix(box: Box, w: number, h: number, preserve = ""): Matrix {
  let sx = w / box.w;
  let sy = h / box.h;
  if (/none/.test(preserve)) return [sx, 0, 0, sy, -box.x * sx, -box.y * sy];
  sx = sy = /slice/.test(preserve) ? Math.max(sx, sy) : Math.min(sx, sy);
  const place = (v: string, room: number): number => (v === "Min" ? 0 : v === "Max" ? room : room / 2);
  const [, ax = "Mid", ay = "Mid"] = preserve.match(/x(Min|Mid|Max)Y(Min|Mid|Max)/) ?? [];
  return mul([1, 0, 0, 1, place(ax, w - box.w * sx), place(ay, h - box.h * sy)], [sx, 0, 0, sy, -box.x * sx, -box.y * sy]);
}

const KAPPA = 0.5522847498;

export function ellipsePath(cx: number, cy: number, rx: number, ry: number): PathSegment[] {
  const kx = rx * KAPPA, ky = ry * KAPPA;
  return [
    { op: "M", pts: [[cx + rx, cy]] },
    { op: "C", pts: [[cx + rx, cy + ky], [cx + kx, cy + ry], [cx, cy + ry]] },
    { op: "C", pts: [[cx - kx, cy + ry], [cx - rx, cy + ky], [cx - rx, cy]] },
    { op: "C", pts: [[cx - rx, cy - ky], [cx - kx, cy - ry], [cx, cy - ry]] },
    { op: "C", pts: [[cx + kx, cy - ry], [cx + rx, cy - ky], [cx + rx, cy]] },
    { op: "Z", pts: [] },
  ];
}

export function rectPath(x: number, y: number, w: number, h: number, rx = 0, ry = 0): PathSegment[] {
  rx = Math.min(rx, w / 2);
  ry = Math.min(ry, h / 2);
  if (rx <= 0 || ry <= 0) return [{ op: "M", pts: [[x, y]] }, { op: "L", pts: [[x + w, y]] }, { op: "L", pts: [[x + w, y + h]] }, { op: "L", pts: [[x, y + h]] }, { op: "Z", pts: [] }];
  const kx = rx * (1 - KAPPA), ky = ry * (1 - KAPPA);
  const [r, b] = [x + w, y + h];
  return [
    { op: "M", pts: [[x + rx, y]] },
    { op: "L", pts: [[r - rx, y]] }, { op: "C", pts: [[r - kx, y], [r, y + ky], [r, y + ry]] },
    { op: "L", pts: [[r, b - ry]] }, { op: "C", pts: [[r, b - ky], [r - kx, b], [r - rx, b]] },
    { op: "L", pts: [[x + rx, b]] }, { op: "C", pts: [[x + kx, b], [x, b - ky], [x, b - ry]] },
    { op: "L", pts: [[x, y + ry]] }, { op: "C", pts: [[x, y + ky], [x + kx, y], [x + rx, y]] },
    { op: "Z", pts: [] },
  ];
}
