/**
 * A lesson diagram as data: base shapes in the diagram's own units (x to the right, y up) and steps
 * that emphasize, hide or add shapes, each with a caption. Any subject can use it: a course describes
 * the picture, and `layoutDiagram` turns it into marks with one scale for every step and labels moved
 * apart. Emphasis changes line weight and dash as well as color, so it never depends on color alone.
 */

export type Xy = [number, number];
export type Emphasis = 'normal' | 'focus' | 'faint';
export type LineStyle = 'solid' | 'dashed' | 'dotted';
export type Place = 'n' | 'ne' | 'e' | 'se' | 's' | 'sw' | 'w' | 'nw';

interface Common {
  /** Lets a step emphasize or hide this base shape. */
  id?: string;
  label?: string;
  emphasis?: Emphasis;
}
export type Shape =
  | (Common & { type: 'point'; at: Xy; place?: Place })
  | (Common & { type: 'segment'; from: Xy; to: Xy; style?: LineStyle; arrow?: 'end' | 'both' })
  | (Common & { type: 'polygon'; points: Xy[]; style?: LineStyle; fill?: 'none' | 'shade' | 'hatch' })
  /** The angle at `at` from the ray toward `from` to the ray toward `to`, the smaller way round. */
  | (Common & { type: 'angle'; at: Xy; from: Xy; to: Xy; right?: boolean })
  | (Common & { type: 'circle'; center: Xy; radius: number; style?: LineStyle })
  /** Degrees counterclockwise from the positive x direction, from `start` to `end`. */
  | (Common & { type: 'arc'; center: Xy; radius: number; start: number; end: number; style?: LineStyle })
  | (Common & { type: 'curve'; points: Xy[]; style?: LineStyle })
  | (Common & {
      type: 'axes';
      x: [number, number];
      y: [number, number];
      /** Distance between ticks; 0 or left out for no ticks. */
      step?: number;
      grid?: boolean;
      names?: { x?: string; y?: string };
    })
  /** A measurement line beside `from`–`to`, with end ticks and its label. `side` is seen from `from`. */
  | (Common & { type: 'dimension'; from: Xy; to: Xy; label: string; side?: 'left' | 'right' })
  | (Common & { type: 'text'; at: Xy; label: string });

export interface DiagramStep {
  caption: string;
  /** IDs of base shapes to emphasize in this step. */
  focus?: string[];
  /** IDs of base shapes to leave out of this step. */
  hide?: string[];
  /** Shapes drawn only in this step, on top of the base. */
  shapes?: Shape[];
}

export interface Diagram {
  /** What the picture shows, for a screen reader. */
  alt: string;
  /**
   * `equal`: one unit is as long across as up, so shapes keep their true proportions (geometry).
   * `fit`: each direction fills the picture (a graph whose axes measure different things, such as
   * hours and meters). Left out: `fit` when a graph's axes differ in span by more than 2 to 1.
   */
  scale?: 'equal' | 'fit';
  shapes: Shape[];
  steps: DiagramStep[];
}

export const LIMITS = { shapes: 30, stepShapes: 15, steps: 8, label: 32, caption: 240 } as const;
export const VIEW = { width: 400, height: 250, margin: 30 } as const;

const finite = (p: unknown): p is Xy =>
  Array.isArray(p) && p.length === 2 && p.every((n) => typeof n === 'number' && Number.isFinite(n));
const rad = Math.PI / 180;

function shapeProblem(s: Shape): string | undefined {
  const label = 'label' in s ? s.label : undefined;
  if (label !== undefined && (!label.trim() || label.length > LIMITS.label))
    return `labels need 1 to ${LIMITS.label} characters`;
  const points: unknown[] =
    s.type === 'point' || s.type === 'text'
      ? [s.at]
      : s.type === 'segment' || s.type === 'dimension'
        ? [s.from, s.to]
        : s.type === 'polygon' || s.type === 'curve'
          ? s.points
          : s.type === 'angle'
            ? [s.at, s.from, s.to]
            : s.type === 'circle' || s.type === 'arc'
              ? [s.center]
              : [s.x, s.y];
  if (!points.every(finite)) return 'every position needs two finite numbers';
  switch (s.type) {
    case 'segment':
    case 'dimension':
      if (Math.hypot(s.to[0] - s.from[0], s.to[1] - s.from[1]) === 0)
        return 'a line needs two different ends';
      return;
    case 'polygon':
      return s.points.length < 3 ? 'a polygon needs at least 3 points' : undefined;
    case 'curve':
      return s.points.length < 2 ? 'a curve needs at least 2 points' : undefined;
    case 'angle': {
      const a = Math.hypot(s.from[0] - s.at[0], s.from[1] - s.at[1]);
      const b = Math.hypot(s.to[0] - s.at[0], s.to[1] - s.at[1]);
      return a && b ? undefined : 'an angle needs rays that leave its corner';
    }
    case 'circle':
    case 'arc':
      if (!(s.radius > 0)) return 'a radius must be more than 0';
      if (s.type === 'arc' && !(Number.isFinite(s.start) && Number.isFinite(s.end) && s.start !== s.end))
        return 'an arc needs different start and end angles';
      return;
    case 'point':
    case 'text':
      return;
    case 'axes':
      if (!(s.x[0] < s.x[1] && s.y[0] < s.y[1])) return 'each axis needs a minimum below its maximum';
      if (s.step && (s.x[1] - s.x[0]) / s.step + (s.y[1] - s.y[0]) / s.step > 60) return 'use fewer ticks';
      return;
  }
}

/** What's wrong with a diagram, for an author, or undefined. The JSON schema checks the field types. */
export function diagramProblem(d: Diagram): string | undefined {
  if (!d.alt.trim()) return 'Describe the diagram for a screen reader.';
  if (d.shapes.length > LIMITS.shapes) return `Use at most ${LIMITS.shapes} base shapes.`;
  if (!d.steps.length || d.steps.length > LIMITS.steps) return `Use 1 to ${LIMITS.steps} steps.`;
  const ids = new Set<string>();
  for (const [i, s] of d.shapes.entries()) {
    const problem = shapeProblem(s);
    if (problem) return `Shape ${i + 1}: ${problem}.`;
    if (s.id !== undefined) {
      if (ids.has(s.id)) return `Shape ${i + 1}: the ID “${s.id}” is used twice.`;
      ids.add(s.id);
    }
  }
  for (const [n, step] of d.steps.entries()) {
    if (!step.caption.trim() || step.caption.length > LIMITS.caption)
      return `Step ${n + 1}: write a caption of at most ${LIMITS.caption} characters.`;
    const missing = [...(step.focus ?? []), ...(step.hide ?? [])].find((id) => !ids.has(id));
    if (missing) return `Step ${n + 1}: no base shape has the ID “${missing}”.`;
    if ((step.shapes?.length ?? 0) > LIMITS.stepShapes)
      return `Step ${n + 1}: use at most ${LIMITS.stepShapes} added shapes.`;
    for (const [i, s] of (step.shapes ?? []).entries()) {
      const problem = shapeProblem(s);
      if (problem) return `Step ${n + 1}, shape ${i + 1}: ${problem}.`;
    }
  }
  const box = bounds(d);
  if (box.right - box.left <= 0 && box.top - box.bottom <= 0) return 'Give the diagram some size.';
}

interface Box {
  left: number;
  right: number;
  bottom: number;
  top: number;
}

function arcPoints(center: Xy, radius: number, start: number, end: number, n = 24): Xy[] {
  return Array.from({ length: n + 1 }, (_, i) => {
    const a = (start + ((end - start) * i) / n) * rad;
    return [center[0] + radius * Math.cos(a), center[1] + radius * Math.sin(a)];
  });
}

function extent(s: Shape): Xy[] {
  switch (s.type) {
    case 'point':
    case 'text':
      return [s.at];
    case 'segment':
    case 'dimension':
      return [s.from, s.to];
    case 'polygon':
    case 'curve':
      return s.points;
    case 'angle':
      return [s.at];
    case 'circle':
      return arcPoints(s.center, s.radius, 0, 360, 8);
    case 'arc':
      return arcPoints(s.center, s.radius, s.start, s.end, 8);
    case 'axes':
      return [
        [s.x[0], s.y[0]],
        [s.x[1], s.y[1]],
      ];
  }
}

/** The region every step's shapes share, so a length keeps its size from one step to the next. */
function bounds(d: Diagram): Box {
  const all = [...d.shapes, ...d.steps.flatMap((s) => s.shapes ?? [])].flatMap(extent);
  const xs = all.map((p) => p[0]),
    ys = all.map((p) => p[1]);
  return { left: Math.min(...xs), right: Math.max(...xs), bottom: Math.min(...ys), top: Math.max(...ys) };
}

export type Mark =
  | {
      kind: 'path';
      d: string;
      emphasis: Emphasis;
      style: LineStyle;
      fill?: 'shade' | 'hatch';
      thin?: boolean;
    }
  | { kind: 'dot'; x: number; y: number; emphasis: Emphasis }
  | { kind: 'label'; x: number; y: number; text: string; emphasis: Emphasis; small?: boolean };

interface Rect {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}
/** Rough text sizes for 14 px (11 px when small) bold system-ui, enough to keep labels apart. */
const CHAR = 8,
  LINE = 17;
const labelSize = (text: string, small?: boolean): Xy => [
  [...text].length * (small ? 6.4 : CHAR) + 6,
  small ? 13 : LINE,
];
/** How far a label's center must sit from a line, along the line's normal `n`, to clear it. */
const clearance = (n: Xy, text: string) => {
  const [w, h] = labelSize(text);
  return (Math.abs(n[0]) * w + Math.abs(n[1]) * h) / 2 + 4;
};
const labelRect = (x: number, y: number, text: string, small?: boolean): Rect => {
  const [w, h] = labelSize(text, small);
  return { x0: x - w / 2, y0: y - h / 2, x1: x + w / 2, y1: y + h / 2 };
};
const overlaps = (a: Rect, b: Rect) => a.x0 < b.x1 && b.x0 < a.x1 && a.y0 < b.y1 && b.y0 < a.y1;
const compass: Record<Place, Xy> = {
  n: [0, -1],
  ne: [0.8, -0.8],
  e: [1, 0],
  se: [0.8, 0.8],
  s: [0, 1],
  sw: [-0.8, 0.8],
  w: [-1, 0],
  nw: [-0.8, -0.8],
};
const order: Place[] = ['ne', 'nw', 'se', 'sw', 'n', 'e', 'w', 's'];

const fmt = (n: number) => Number(n.toFixed(1));
const path = (pts: Xy[], close = false) =>
  pts.map((p, i) => `${i ? 'L' : 'M'}${fmt(p[0])} ${fmt(p[1])}`).join('') + (close ? 'Z' : '');

/** A smooth path through the points (Catmull–Rom as cubic Béziers). */
function smooth(pts: Xy[]) {
  if (pts.length < 3) return path(pts);
  let d = `M${fmt(pts[0][0])} ${fmt(pts[0][1])}`;
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[Math.max(0, i - 1)],
      p1 = pts[i],
      p2 = pts[i + 1],
      p3 = pts[Math.min(pts.length - 1, i + 2)];
    const c1: Xy = [p1[0] + (p2[0] - p0[0]) / 6, p1[1] + (p2[1] - p0[1]) / 6];
    const c2: Xy = [p2[0] - (p3[0] - p1[0]) / 6, p2[1] - (p3[1] - p1[1]) / 6];
    d += `C${fmt(c1[0])} ${fmt(c1[1])} ${fmt(c2[0])} ${fmt(c2[1])} ${fmt(p2[0])} ${fmt(p2[1])}`;
  }
  return d;
}

function arrowHead(tip: Xy, from: Xy): string {
  const a = Math.atan2(tip[1] - from[1], tip[0] - from[0]);
  const side = (t: number): Xy => [tip[0] - 11 * Math.cos(a + t), tip[1] - 11 * Math.sin(a + t)];
  return path([side(0.45), tip, side(-0.45)]);
}

/** The shapes one step shows, with their emphasis. */
export function stepShapes(d: Diagram, index: number): Shape[] {
  const step = d.steps[Math.min(Math.max(index, 0), d.steps.length - 1)];
  const focus = new Set(step.focus ?? []),
    hide = new Set(step.hide ?? []);
  return [
    ...d.shapes
      .filter((s) => !s.id || !hide.has(s.id))
      .map((s) => (s.id && focus.has(s.id) ? { ...s, emphasis: 'focus' as const } : s)),
    ...(step.shapes ?? []),
  ];
}

/** Marks in screen units (y down) for one step, in a VIEW-sized box, with the labels placed last. */
export function layoutDiagram(d: Diagram, index: number): Mark[] {
  const box = bounds(d);
  const { width, height, margin } = VIEW;
  const spanX = Math.max(box.right - box.left, 1e-9),
    spanY = Math.max(box.top - box.bottom, 1e-9);
  const sx = (width - 2 * margin) / spanX,
    sy = (height - 2 * margin) / spanY;
  const axes = [...d.shapes, ...d.steps.flatMap((st) => st.shapes ?? [])].find((sh) => sh.type === 'axes');
  const ratio = axes ? (axes.x[1] - axes.x[0]) / (axes.y[1] - axes.y[0]) : 1;
  const fit = d.scale ? d.scale === 'fit' : ratio > 2 || ratio < 0.5;
  const kx = fit ? sx : Math.min(sx, sy),
    ky = fit ? sy : Math.min(sx, sy);
  const ox = (width - spanX * kx) / 2,
    oy = (height - spanY * ky) / 2;
  const at = (p: Xy): Xy => [ox + (p[0] - box.left) * kx, oy + (box.top - p[1]) * ky];

  const lines: Mark[] = [];
  const dots: Mark[] = [];
  const taken: Rect[] = [];
  /** Points along the drawn lines; a label avoids them when it has a free spot. */
  const ink: Xy[] = [];
  const trace = (pts: Xy[], close = false) => {
    const all = close ? [...pts, pts[0]] : pts;
    for (let i = 0; i + 1 < all.length; i++) {
      const [a, b] = [all[i], all[i + 1]];
      const n = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 5));
      for (let k = 0; k <= n; k++) ink.push([a[0] + ((b[0] - a[0]) * k) / n, a[1] + ((b[1] - a[1]) * k) / n]);
    }
    return path(pts, close);
  };
  /** Each wanted label with the spots it may use, best first. */
  const wanted: { text: string; emphasis: Emphasis; spots: Xy[]; small?: boolean }[] = [];
  const ring = (c: Xy, r: number, first?: Place): Xy[] =>
    (first ? [first, ...order.filter((p) => p !== first)] : order).map((p) => [
      c[0] + compass[p][0] * r,
      c[1] + compass[p][1] * r,
    ]);

  for (const s of stepShapes(d, index)) {
    const emphasis = s.emphasis ?? 'normal';
    const style = ('style' in s && s.style) || (emphasis === 'faint' ? 'dashed' : 'solid');
    const stroke = (dd: string, fill?: 'shade' | 'hatch', thin?: boolean) =>
      lines.push({ kind: 'path', d: dd, emphasis, style, fill, thin });
    switch (s.type) {
      case 'point': {
        const p = at(s.at);
        dots.push({ kind: 'dot', x: p[0], y: p[1], emphasis });
        taken.push({ x0: p[0] - 6, y0: p[1] - 6, x1: p[0] + 6, y1: p[1] + 6 });
        if (s.label)
          wanted.push({ text: s.label, emphasis, spots: [...ring(p, 19, s.place), ...ring(p, 28)] });
        break;
      }
      case 'segment': {
        const a = at(s.from),
          b = at(s.to);
        stroke(trace([a, b]));
        if (s.arrow) lines.push({ kind: 'path', d: arrowHead(b, a), emphasis, style: 'solid' });
        if (s.arrow === 'both') lines.push({ kind: 'path', d: arrowHead(a, b), emphasis, style: 'solid' });
        if (s.label) {
          const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
          const n: Xy = [(a[1] - b[1]) / len, (b[0] - a[0]) / len];
          const spots: Xy[] = [];
          const off = clearance(n, s.label);
          for (const extra of [0, 12])
            for (const t of [0.5, 0.35, 0.65])
              for (const k of [1, -1]) {
                const m: Xy = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
                spots.push([m[0] + n[0] * (off + extra) * k, m[1] + n[1] * (off + extra) * k]);
              }
          wanted.push({ text: s.label, emphasis, spots });
        }
        break;
      }
      case 'polygon': {
        const pts = s.points.map(at);
        stroke(trace(pts, true), s.fill && s.fill !== 'none' ? s.fill : undefined);
        if (s.label) {
          const c: Xy = [
            pts.reduce((t, p) => t + p[0], 0) / pts.length,
            pts.reduce((t, p) => t + p[1], 0) / pts.length,
          ];
          wanted.push({ text: s.label, emphasis, spots: [c, ...ring(c, 14)] });
        }
        break;
      }
      case 'angle': {
        const c = at(s.at),
          u = at(s.from),
          v = at(s.to);
        let a0 = Math.atan2(u[1] - c[1], u[0] - c[0]),
          a1 = Math.atan2(v[1] - c[1], v[0] - c[0]);
        let sweep = a1 - a0;
        while (sweep > Math.PI) sweep -= 2 * Math.PI;
        while (sweep < -Math.PI) sweep += 2 * Math.PI;
        if (sweep < 0) [a0, a1, sweep] = [a1, a0, -sweep];
        const r = 22;
        if (s.right) {
          const e0: Xy = [Math.cos(a0) * 13, Math.sin(a0) * 13],
            e1: Xy = [Math.cos(a1) * 13, Math.sin(a1) * 13];
          stroke(
            path([
              [c[0] + e0[0], c[1] + e0[1]],
              [c[0] + e0[0] + e1[0], c[1] + e0[1] + e1[1]],
              [c[0] + e1[0], c[1] + e1[1]],
            ]),
          );
        } else {
          const p0: Xy = [c[0] + r * Math.cos(a0), c[1] + r * Math.sin(a0)];
          const p1: Xy = [c[0] + r * Math.cos(a1), c[1] + r * Math.sin(a1)];
          stroke(`M${fmt(p0[0])} ${fmt(p0[1])}A${r} ${r} 0 0 1 ${fmt(p1[0])} ${fmt(p1[1])}`);
        }
        if (s.label) {
          const mid = a0 + sweep / 2;
          const spots: Xy[] = [38, 50, 62].map((k) => [c[0] + k * Math.cos(mid), c[1] + k * Math.sin(mid)]);
          wanted.push({ text: s.label, emphasis, spots });
        }
        break;
      }
      case 'circle':
      case 'arc': {
        const pts = arcPoints(
          s.center,
          s.radius,
          s.type === 'arc' ? s.start : 0,
          s.type === 'arc' ? s.end : 360,
          72,
        ).map(at);
        stroke(trace(pts, s.type === 'circle'));
        if (s.label) {
          const mid = s.type === 'arc' ? (s.start + s.end) / 2 : 45;
          const p = at([
            s.center[0] + s.radius * Math.cos(mid * rad),
            s.center[1] + s.radius * Math.sin(mid * rad),
          ]);
          wanted.push({ text: s.label, emphasis, spots: ring(p, 14) });
        }
        break;
      }
      case 'curve': {
        const pts = s.points.map(at);
        trace(pts);
        stroke(smooth(pts));
        if (s.label) wanted.push({ text: s.label, emphasis, spots: ring(pts[pts.length - 1], 16, 'e') });
        break;
      }
      case 'axes': {
        const y0 = Math.min(Math.max(0, s.y[0]), s.y[1]),
          x0 = Math.min(Math.max(0, s.x[0]), s.x[1]);
        if (s.grid && s.step)
          for (let x = Math.ceil(s.x[0] / s.step) * s.step; x <= s.x[1] + 1e-9; x += s.step)
            lines.push({
              kind: 'path',
              d: path([at([x, s.y[0]]), at([x, s.y[1]])]),
              emphasis: 'faint',
              style: 'solid',
              thin: true,
            });
        if (s.grid && s.step)
          for (let y = Math.ceil(s.y[0] / s.step) * s.step; y <= s.y[1] + 1e-9; y += s.step)
            lines.push({
              kind: 'path',
              d: path([at([s.x[0], y]), at([s.x[1], y])]),
              emphasis: 'faint',
              style: 'solid',
              thin: true,
            });
        const xa = at([s.x[0], y0]),
          xb = at([s.x[1], y0]),
          ya = at([x0, s.y[0]]),
          yb = at([x0, s.y[1]]);
        stroke(trace([xa, xb]));
        stroke(trace([ya, yb]));
        lines.push({ kind: 'path', d: arrowHead(xb, xa), emphasis, style: 'solid' });
        lines.push({ kind: 'path', d: arrowHead(yb, ya), emphasis, style: 'solid' });
        if (s.step)
          for (const axis of ['x', 'y'] as const) {
            const [lo, hi] = s[axis];
            for (let v = Math.ceil(lo / s.step) * s.step; v <= hi + 1e-9; v += s.step) {
              const value = Number(v.toFixed(6));
              if (value === 0 || value === hi) continue;
              const p = at(axis === 'x' ? [value, y0] : [x0, value]);
              stroke(
                axis === 'x'
                  ? path([
                      [p[0], p[1] - 4],
                      [p[0], p[1] + 4],
                    ])
                  : path([
                      [p[0] - 4, p[1]],
                      [p[0] + 4, p[1]],
                    ]),
              );
              wanted.push({
                text: String(value),
                emphasis: 'normal',
                small: true,
                spots: axis === 'x' ? [[p[0], p[1] + 14]] : [[p[0] - 14, p[1]]],
              });
            }
          }
        if (s.names?.x)
          wanted.push({
            text: s.names.x,
            emphasis,
            spots: [
              [xb[0] - 4, xb[1] - 14],
              [xb[0] - 4, xb[1] + 16],
            ],
          });
        if (s.names?.y)
          wanted.push({
            text: s.names.y,
            emphasis,
            spots: [
              [yb[0] + 16, yb[1] + 6],
              [yb[0] - 16, yb[1] + 6],
            ],
          });
        break;
      }
      case 'dimension': {
        const a = at(s.from),
          b = at(s.to);
        const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
        const k = s.side === 'right' ? -1 : 1;
        // Left of the direction from → to, on a screen whose y runs down.
        const n: Xy = [((b[1] - a[1]) / len) * k, (-(b[0] - a[0]) / len) * k];
        const off = 18;
        const a2: Xy = [a[0] + n[0] * off, a[1] + n[1] * off],
          b2: Xy = [b[0] + n[0] * off, b[1] + n[1] * off];
        lines.push({
          kind: 'path',
          d:
            path([a, [a2[0] + n[0] * 5, a2[1] + n[1] * 5]]) + path([b, [b2[0] + n[0] * 5, b2[1] + n[1] * 5]]),
          emphasis: 'faint',
          style: 'solid',
          thin: true,
        });
        const m: Xy = [(a2[0] + b2[0]) / 2, (a2[1] + b2[1]) / 2];
        const u: Xy = [(b2[0] - a2[0]) / len, (b2[1] - a2[1]) / len];
        // The line stops either side of its label when there's room, so no stroke runs through the text.
        const [w, h] = labelSize(s.label);
        const gap = (Math.abs(u[0]) * w + Math.abs(u[1]) * h) / 2 + 3;
        if (len > 2 * gap + 16) {
          stroke(trace([a2, [m[0] - u[0] * gap, m[1] - u[1] * gap]]), undefined, true);
          stroke(trace([[m[0] + u[0] * gap, m[1] + u[1] * gap], b2]), undefined, true);
          wanted.push({ text: s.label, emphasis, spots: [m] });
        } else {
          stroke(trace([a2, b2]), undefined, true);
          const out = clearance(n, s.label);
          wanted.push({
            text: s.label,
            emphasis,
            spots: [1, -1].map((k): Xy => [m[0] + n[0] * out * k, m[1] + n[1] * out * k]),
          });
        }
        lines.push({
          kind: 'path',
          d: arrowHead(b2, a2) + arrowHead(a2, b2),
          emphasis,
          style: 'solid',
          thin: true,
        });
        break;
      }
      case 'text':
        wanted.push({ text: s.label, emphasis, spots: [at(s.at), ...ring(at(s.at), 12)] });
        break;
    }
  }

  const inside = (r: Rect) => r.x0 >= 2 && r.y0 >= 2 && r.x1 <= width - 2 && r.y1 <= height - 2;
  const labels: Mark[] = [];
  // The shapes' own labels go first, those with the fewest spots to choose from before the rest. Tick
  // numbers (small) go last and are left out where they'd collide.
  const main = wanted.filter((x) => !x.small).sort((p, q) => p.spots.length - q.spots.length);
  for (const w of [...main, ...wanted.filter((x) => x.small)]) {
    const rects = w.spots.map((p) => labelRect(p[0], p[1], w.text, w.small));
    const cost = (r: Rect) =>
      (inside(r) ? 0 : 1000) +
      (taken.some((t) => overlaps(r, t)) ? 100 : 0) +
      ink.filter(([x, y]) => x > r.x0 && x < r.x1 && y > r.y0 && y < r.y1).length;
    const costs = rects.map(cost);
    const pick = costs.indexOf(Math.min(...costs));
    if (w.small && costs[pick] >= 100) continue;
    taken.push(rects[pick]);
    labels.push({
      kind: 'label',
      x: w.spots[pick][0],
      y: w.spots[pick][1],
      text: w.text,
      emphasis: w.emphasis,
      small: w.small,
    });
  }
  return [...lines, ...dots, ...labels];
}
