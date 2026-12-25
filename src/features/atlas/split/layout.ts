// Places the layers on screen: a grid read like text, left to right and top to bottom.

export interface Box {
  /** Width and height in metres. */
  w: number;
  h: number;
  /** Narrowest column that still fits its name, in CSS pixels. */
  min: number;
}

export interface Area {
  /** Stage size and the space kept free at its edges, in CSS pixels. */
  w: number;
  h: number;
  top: number;
  bottom: number;
  side: number;
  /** Height kept under each layer for its name, and space between layers. */
  label: number;
  gap: number;
}

export interface Layout {
  /** Metres per CSS pixel at which everything fits. */
  scale: number;
  cols: number;
  /** Centre of each layer from the centre of the stage, in pixels, y upwards. */
  cells: { x: number; y: number; row: number }[];
}

export function layoutLayers(boxes: Box[], area: Area): Layout {
  const n = boxes.length;
  const availW = Math.max(40, area.w - 2 * area.side);
  const availH = Math.max(40, area.h - area.top - area.bottom);
  let best: { scale: number; cols: number; colW: number[]; rowH: number[]; min: number[] } | null = null;
  for (let cols = 1; cols <= n; cols++) {
    const rows = Math.ceil(n / cols);
    const colW = new Array<number>(cols).fill(0);
    const rowH = new Array<number>(rows).fill(0);
    const min = new Array<number>(cols).fill(0);
    boxes.forEach((b, i) => {
      min[i % cols] = Math.max(min[i % cols], b.min);
      colW[i % cols] = Math.max(colW[i % cols], b.w);
      rowH[Math.floor(i / cols)] = Math.max(rowH[Math.floor(i / cols)], b.h);
    });
    const freeH = availH - rows * area.label - (rows - 1) * area.gap;
    if (freeH < rows * 24) continue;
    // Smallest scale (metres per pixel) at which the columns fit, narrow ones widened to hold a name.
    const width = (s: number): number => colW.reduce((t, w, i) => t + Math.max(min[i], w / s), 0) + (cols - 1) * area.gap;
    if (cols > 1 && width(Infinity) > availW) continue;
    let lo = rowH.reduce((t, h) => t + h, 0) / freeH;
    if (width(lo) > availW) {
      let hi = lo * 2;
      while (width(hi) > availW && hi < lo * 1e6) hi *= 2;
      for (let k = 0; k < 40; k++) {
        const mid = (lo + hi) / 2;
        if (width(mid) > availW) lo = mid;
        else hi = mid;
      }
      lo = hi;
    }
    if (!best || lo < best.scale * 0.999) best = { scale: lo, cols, colW, rowH, min };
  }
  if (!best) {
    // No room even for the names: one row, as small as it takes.
    const colW = boxes.map((b) => b.w);
    const rowH = [Math.max(...boxes.map((b) => b.h))];
    best = { scale: Math.max(colW.reduce((t, w) => t + w, 0) / availW, rowH[0] / availH), cols: n, colW, rowH, min: boxes.map(() => 0) };
  }
  const { scale, cols } = best;
  const px = best.colW.map((w, i) => Math.max(best.min[i], w / scale));
  const py = best.rowH.map((h) => h / scale + area.label);
  const totalH = py.reduce((t, h) => t + h, 0) + (py.length - 1) * area.gap;
  const totalW = px.reduce((t, w) => t + w, 0) + (cols - 1) * area.gap;
  const midY = (area.bottom - area.top) / 2; // centre of the free space, from the stage centre, y up
  const at = (sizes: number[], i: number): number => sizes.slice(0, i).reduce((t, v) => t + v + area.gap, 0) + sizes[i] / 2;
  const cells = boxes.map((_, i) => {
    const row = Math.floor(i / cols);
    // A last row that is not full is centred.
    const inRow = Math.min(cols, n - row * cols);
    const rowW = px.slice(0, inRow).reduce((t, w) => t + w, 0) + (inRow - 1) * area.gap;
    return {
      x: at(px, i % cols) - (inRow < cols ? rowW : totalW) / 2,
      y: midY + totalH / 2 - at(py, row) + area.label / 2,
      row,
    };
  });
  return { scale, cols, cells };
}

/** Spread label heights so none overlap: each stays as near as it can to where it wants to be. */
export function spreadLabels(want: number[], heights: number[], lo: number, hi: number, gap: number): number[] {
  const out = want.slice();
  const order = want.map((_, i) => i).sort((a, b) => want[a] - want[b]);
  let y = lo;
  for (const i of order) {
    out[i] = Math.max(y + heights[i] / 2, want[i]);
    y = out[i] + heights[i] / 2 + gap;
  }
  y = hi;
  for (const i of order.reverse()) {
    out[i] = Math.min(y - heights[i] / 2, out[i]);
    y = out[i] - heights[i] / 2 - gap;
  }
  return out;
}

// ---- the stack: one layer behind the other, the first in front at the lower left ----

/** Space kept around a layer, the smallest place for one, and the part of a place that must stay uncovered. */
const PAD = 6;
const MIN_PLACE = 100;
const SEEN = 0.66;

export interface Stack {
  /** Metres per CSS pixel. */
  scale: number;
  /** Size of the place each layer has, and the step to the one behind it (right and up), in pixels. */
  w: number;
  h: number;
  dx: number;
  dy: number;
  /** Centre of each layer from the centre of the stage, in pixels, y upwards. */
  cells: { x: number; y: number }[];
}

/** Lay n layers, none larger than `box` (metres), out as a stack; null when they would be too small. `step`: least step to the right. */
export function stackLayers(n: number, box: { w: number; h: number }, area: Area, step: number): Stack | null {
  const availW = area.w - 2 * area.side;
  const availH = area.h - area.top - area.bottom - area.label;
  if (n < 2 || availW < MIN_PLACE || availH < MIN_PLACE) return null;
  const size = (s: number): [number, number] => [Math.max(MIN_PLACE, box.w / s + 2 * PAD), Math.max(MIN_PLACE, box.h / s + 2 * PAD)];
  let best: Stack | null = null;
  for (let rx = 0.85; rx > 0.24; rx -= 0.05) {
    const ry = Math.max(0.1, 1 - (1 - SEEN) / (1 - rx));
    const steps = (w: number, h: number): [number, number] => [Math.max(step, rx * w), Math.max(14, ry * h)];
    const fits = (s: number): boolean => {
      const [w, h] = size(s);
      const [dx, dy] = steps(w, h);
      return w + (n - 1) * dx <= availW && h + (n - 1) * dy <= availH;
    };
    let hi = Math.max(box.w, box.h) / 20;
    if (!fits(hi)) continue;
    let lo = 0;
    for (let k = 0; k < 40; k++) {
      const mid = (lo + hi) / 2;
      if (fits(mid)) hi = mid;
      else lo = mid;
    }
    if (best && hi > best.scale * 0.97) continue;
    const [w, h] = size(hi);
    const [dx, least] = steps(w, h);
    // Height to spare makes the climb steeper, up to a slant that still reads from left to right.
    const dy = Math.max(least, Math.min(0.45 * dx, (availH - h) / (n - 1)));
    const midY = (area.bottom - area.top - area.label) / 2;
    best = { scale: hi, w, h, dx, dy, cells: Array.from({ length: n }, (_, i) => ({ x: (i - (n - 1) / 2) * dx, y: midY + (i - (n - 1) / 2) * dy })) };
  }
  // Too many layers for the room there is: a grid shows more.
  return best && Math.max(box.w, box.h) / best.scale >= 56 ? best : null;
}

/** The outline of a layer on the stage in CSS pixels, y downwards. */
export interface Outline {
  l: number;
  t: number;
  r: number;
  b: number;
  /** The nearest place to x where there is some of the layer: it may be in pieces with gaps between. */
  on(x: number): number;
  /** Lowest and highest point of the layer there. */
  low(x: number): number;
  high(x: number): number;
}

const BINS = 14;
/** The outline of points on the stage. */
export function outline(pts: [number, number][]): Outline {
  let [l, t, r, b] = [Infinity, Infinity, -Infinity, -Infinity];
  for (const [x, y] of pts) {
    l = Math.min(l, x);
    r = Math.max(r, x);
    t = Math.min(t, y);
    b = Math.max(b, y);
  }
  const lows = new Array<number>(BINS).fill(-Infinity);
  const highs = new Array<number>(BINS).fill(Infinity);
  const bin = (x: number): number => Math.max(0, Math.min(BINS - 1, Math.floor(((x - l) / Math.max(1e-6, r - l)) * BINS)));
  for (const [x, y] of pts) {
    const i = bin(x);
    lows[i] = Math.max(lows[i], y);
    highs[i] = Math.min(highs[i], y);
  }
  /** The strip at x, or the nearest one that has any of the layer in it. */
  const strip = (x: number): number => {
    const i = bin(x);
    for (let d = 0; d < BINS; d++) for (const j of [i + d, i - d]) if (Number.isFinite(lows[j] ?? NaN)) return j;
    return i;
  };
  const on = (x: number): number => (strip(x) === bin(x) ? x : l + ((strip(x) + 0.5) / BINS) * (r - l));
  return { l, t, r, b, on, low: (x) => lows[strip(x)], high: (x) => highs[strip(x)] };
}

/** Where the name of a layer goes: its left and lower edge, and the place on the layer its line runs down to. */
export interface NamePlace {
  x: number;
  y: number;
  px: number;
}

/**
 * Put a one-line name over each stacked layer: in the middle if it can be, else moved aside or up until
 * it is clear of the other layers and names. `top`: how high names may go.
 */
export function placeNames(layers: Outline[], sizes: { w: number; h: number }[], width: number, top: number): NamePlace[] {
  const GAP = 5;
  type Box = [number, number, number, number];
  const hit = (a: Box, b: Box): number => Math.max(0, Math.min(a[2], b[2]) - Math.max(a[0], b[0]) + GAP) * Math.max(0, Math.min(a[3], b[3]) - Math.max(a[1], b[1]) + GAP);
  const names: Box[] = [];
  const out = new Array<NamePlace>(layers.length);
  for (let i = layers.length - 1; i >= 0; i--) {
    const o = layers[i];
    const { w, h } = sizes[i];
    // Over the part of the layer that is on the stage.
    const px = o.on((Math.max(o.l, Math.min(8, o.r)) + Math.min(o.r, Math.max(width - 8, o.l))) / 2);
    let best: { cost: number; x: number; y: number; box: Box } | null = null;
    for (let rise = 14; rise <= 74; rise += 6) {
      const y = Math.max(top + h, o.t - rise);
      // From the middle to either side, as long as the line still meets the name.
      for (const side of [0, -0.12, 0.12, -0.24, 0.24, -0.36, 0.36, -0.42, 0.42]) {
        const x = Math.max(6, Math.min(width - w - 6, px - w / 2 + side * w));
        const box: Box = [x, y - h, x + w, y];
        let over = 0;
        for (const b of names) over += 4 * hit(box, b);
        layers.forEach((q, j) => {
          if (j !== i) over += hit(box, [q.l, q.t, q.r, q.b]);
        });
        const cost = over * 10 + rise + Math.abs(side) * 30;
        if (!best || cost < best.cost) best = { cost, x, y, box };
      }
    }
    names.push(best!.box);
    out[i] = { x: best!.x, y: best!.y, px };
  }
  return out;
}

/** An arrow from one layer to another: down from the first, along, and up to the second. */
export interface Route {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  /** Height of the level part, and the middle of its text. */
  y: number;
  tx: number;
  /** Whether enough of the level part is on the stage to carry the text. */
  seen: boolean;
}

/** Run the arrows under the layers (the first in front), each on a level of its own so none covers another's text. */
export function routeLinks(layers: Outline[], links: { from: number; to: number; w: number; h: number }[], width: number): Route[] {
  // Where under each layer its arrows may end: the part no layer in front covers.
  const ports = links.map(() => ({ from: 0, to: 0 }));
  layers.forEach((c, i) => {
    const front = i ? layers[i - 1].r : -Infinity;
    const inset = Math.min(16, (c.r - c.l) * 0.15);
    const hi = c.r - inset;
    const lo = Math.min((hi + c.l) / 2, Math.max(c.l + inset, front + 8));
    const ends = links.flatMap((l, k) => [...(l.from === i ? [{ k, end: "from" as const, other: l.to }] : []), ...(l.to === i ? [{ k, end: "to" as const, other: l.from }] : [])]);
    // Going left, near ones first; then going right, far ones first: so the runs nest instead of crossing.
    const rank = (o: number): number => (o < i ? i - o : 1000 - (o - i));
    ends.sort((a, b) => rank(a.other) - rank(b.other));
    ends.forEach((e, j) => (ports[e.k][e.end] = c.on(lo + ((hi - lo) * (j + 1)) / (ends.length + 1))));
  });
  const taken: [number, number, number, number][] = [];
  const out = new Array<Route>(links.length);
  const order = links.map((_, k) => k).sort((a, b) => Math.abs(links[a].from - links[a].to) - Math.abs(links[b].from - links[b].to) || Math.min(links[a].from, links[a].to) - Math.min(links[b].from, links[b].to));
  for (const k of order) {
    const l = links[k];
    const x1 = ports[k].from;
    const x2 = ports[k].to;
    // Its level is worked out from the middle, so it stays the same however the stage is moved over it.
    const tx = (x1 + x2) / 2;
    const left = Math.min(x1, x2, tx - l.w / 2) - 5;
    const right = Math.max(x1, x2, tx + l.w / 2) + 5;
    const half = Math.max(5, l.h / 2) + 3;
    let y = 0;
    for (const c of layers) if (c.l < right && left < c.r) y = Math.max(y, c.b);
    y += half + 10;
    for (let moved = true; moved; ) {
      moved = false;
      for (const [a, t, b, d] of taken)
        if (a < right && left < b && t < y + half && y - half < d) {
          y = d + half + 1; // past it for certain: rounding must not leave them touching, or this never ends
          moved = true;
        }
    }
    taken.push([left, y - half, right, y + half]);
    // On a stage moved aside, the text keeps to the part of the run still in view.
    const from = Math.max(0, Math.min(x1, x2));
    const to = Math.min(width, Math.max(x1, x2));
    const at = Math.max(l.w / 2 + 6, Math.min(width - l.w / 2 - 6, (from + to) / 2));
    out[k] = { seen: to - from > 24, x1, y1: layers[l.from].low(x1), x2, y2: layers[l.to].low(x2), y, tx: at };
  }
  return out;
}
