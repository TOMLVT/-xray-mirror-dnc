// Arrows between layers that lie anywhere on the stage: curves that bend round the other layers and their names.
import type { Outline } from "./layout";

export type Rect = [left: number, top: number, right: number, bottom: number];

/** How far an arrow bows out sideways, as a part of the way it goes, and where along it its text is (0 to 1). */
export interface Bend {
  bow: number;
  at: number;
}

export interface Curve {
  /** From, the point it bends towards, and to. */
  a: [number, number];
  c: [number, number];
  b: [number, number];
}

const BOWS = [0.12, -0.12, 0.28, -0.28, 0.46, -0.46, 0.68, -0.68, 0.95, -0.95];
const PLACES = [0.5, 0.4, 0.6, 0.3, 0.7, 0.22, 0.78];
const STEPS = 26;
/** Space between an arrow and the layer it leaves or meets. */
const CLEAR = 7;

const middle = (o: Outline): [number, number] => [(o.l + o.r) / 2, (o.t + o.b) / 2];

/** Where the way from the middle of a layer towards a point leaves it, taking the layer as an oval. */
function edge(o: Outline, to: [number, number]): [number, number] {
  const [x, y] = middle(o);
  const [dx, dy] = [to[0] - x, to[1] - y];
  const d = Math.hypot(dx, dy) || 1;
  const [rx, ry] = [Math.max(4, (o.r - o.l) / 2), Math.max(4, (o.b - o.t) / 2)];
  const reach = 1 / Math.hypot(dx / d / rx, dy / d / ry) + CLEAR;
  return [x + (dx / d) * reach, y + (dy / d) * reach];
}

export function curve(from: Outline, to: Outline, bow: number): Curve {
  const [p, q] = [middle(from), middle(to)];
  const [dx, dy] = [q[0] - p[0], q[1] - p[1]];
  const c: [number, number] = [(p[0] + q[0]) / 2 - dy * bow, (p[1] + q[1]) / 2 + dx * bow];
  return { a: edge(from, c), c, b: edge(to, c) };
}

export function pointOn({ a, c, b }: Curve, t: number): [number, number] {
  const [u, v, w] = [(1 - t) * (1 - t), 2 * t * (1 - t), t * t];
  return [a[0] * u + c[0] * v + b[0] * w, a[1] * u + c[1] * v + b[1] * w];
}

const inside = (r: Rect, [x, y]: [number, number], pad: number): boolean => x > r[0] - pad && x < r[2] + pad && y > r[1] - pad && y < r[3] + pad;
const shared = (a: Rect, b: Rect): number => Math.max(0, Math.min(a[2], b[2]) - Math.max(a[0], b[0])) * Math.max(0, Math.min(a[3], b[3]) - Math.max(a[1], b[1]));

/**
 * Choose a bend for each arrow: short, clear of the layers it does not join, of all names, and of the other
 * arrows. `room`: the part of the stage nothing else covers. `last`: the bends used until now, which are kept
 * unless another is clearly better, so arrows do not jump about while a layer is dragged.
 */
export function bendLinks(layers: Outline[], names: (Rect | null)[], links: { from: number; to: number; w: number; h: number }[], room: Rect, last: (Bend | null)[] = []): Bend[] {
  type Choice = { cost: number; bend: Bend; path: [number, number][]; text: Rect; span: Rect };
  const ovals = layers.map((o) => ({ m: middle(o), rx: Math.max(4, (o.r - o.l) / 2) + 9, ry: Math.max(4, (o.b - o.t) / 2) + 9 }));
  // What does not depend on the other arrows, once for each way an arrow could go.
  const ways = links.map((l, k) =>
    BOWS.map((bow) => {
      const cv = curve(layers[l.from], layers[l.to], bow);
      const path = Array.from({ length: STEPS + 1 }, (_, i) => pointOn(cv, i / STEPS));
      let cost = Math.abs(bow) * 9;
      if (Math.hypot(cv.a[0] - cv.b[0], cv.a[1] - cv.b[1]) < 26) cost += 20; // no way to see between layers this close
      ovals.forEach((o, i) => {
        if (i === l.from || i === l.to) return;
        const n = path.filter((p) => ((p[0] - o.m[0]) / o.rx) ** 2 + ((p[1] - o.m[1]) / o.ry) ** 2 < 1).length;
        if (n) cost += 12 + 3 * n;
      });
      for (const n of names) if (n) cost += 2.2 * path.filter((p) => inside(n, p, 3)).length;
      cost += path.filter((p) => !inside(room, p, 0)).length;
      if (last[k]?.bow === bow) cost -= 3;
      const texts = PLACES.map((at) => {
        const [x, y] = pointOn(cv, at);
        const text: Rect = [x - l.w / 2, y - l.h / 2, x + l.w / 2, y + l.h / 2];
        const area = Math.max(1, l.w * l.h);
        let over = area - shared(text, room);
        for (const o of layers) over += shared(text, [o.l, o.t, o.r, o.b]);
        for (const n of names) if (n) over += 3 * shared(text, n);
        return { at, text, cost: (over / area) * 14 + Math.abs(at - 0.5) * 6 - (last[k]?.bow === bow && last[k]?.at === at ? 2 : 0) };
      });
      const [xs, ys] = [path.map((p) => p[0]), path.map((p) => p[1])];
      const span: Rect = [Math.min(...xs) - 10, Math.min(...ys) - 10, Math.max(...xs) + 10, Math.max(...ys) + 10];
      return { bow, path, cost, texts, span };
    }),
  );
  const chosen: (Choice | null)[] = links.map(() => null);
  // The first round settles the arrows one after the other, the second lets each make room for those after it.
  for (let round = 0; round < 2; round++)
    links.forEach((l, k) => {
      const others = chosen.filter((c, i): c is Choice => c !== null && i !== k);
      const area = Math.max(1, l.w * l.h);
      let best: Choice | null = null;
      for (const way of ways[k]) {
        let cost = way.cost;
        for (const o of others)
          for (const p of way.path) {
            if (inside(o.text, p, 3)) cost += 3.5;
            if (inside(o.span, p, 0) && o.path.some((q) => Math.abs(q[0] - p[0]) < 10 && Math.abs(q[1] - p[1]) < 10)) cost += 0.8;
          }
        for (const t of way.texts) {
          let sum = cost + t.cost;
          for (const o of others) {
            sum += (shared(t.text, o.text) / area) * 56;
            if (shared(t.text, o.span) && o.path.some((q) => inside(t.text, q, 2))) sum += 6;
          }
          if (!best || sum < best.cost) best = { cost: sum, bend: { bow: way.bow, at: t.at }, path: way.path, text: t.text, span: way.span };
        }
      }
      chosen[k] = best;
    });
  return chosen.map((c) => c!.bend);
}

/** A curve and its arrowhead as SVG paths; the line stops where the head begins. */
export function drawCurve(cv: Curve): { line: string; head: string } {
  const { a, c, b } = cv;
  const d = Math.hypot(b[0] - c[0], b[1] - c[1]) || 1;
  const [ux, uy] = [(b[0] - c[0]) / d, (b[1] - c[1]) / d];
  const [x, y] = [b[0] - ux * 9, b[1] - uy * 9];
  const f = (v: number): string => v.toFixed(1);
  return {
    line: `M${f(a[0])} ${f(a[1])}Q${f(c[0])} ${f(c[1])} ${f(x)} ${f(y)}`,
    head: `M${f(b[0])} ${f(b[1])}L${f(x - uy * 5)} ${f(y + ux * 5)}L${f(x + uy * 5)} ${f(y - ux * 5)}z`,
  };
}
