/**
 * A board: a practice page without the body, on which structures and words are laid out freely, as on the canvas of
 * a design tool. One unit is one CSS pixel at 100%; x runs to the right and y down. No DOM in here.
 */

import type { Rgb } from "../data/model";
import { type FlowConnector, flowOk, MAX_FLOWS } from "./flowModel";

interface Base {
  id: string;
  /** Its own name; "" for the structure's name in the interface language. */
  name: string;
  /** Where its middle is. */
  x: number;
  y: number;
  /** Turned in the plane of the board, in degrees, clockwise. */
  roll: number;
  /** 0 (clear) to 1 (solid). */
  alpha: number;
  /** One colour for the whole of it; null for its own colours. */
  color: Rgb | null;
  hidden: boolean;
  locked: boolean;
  /** The frame it lies in, if any. */
  frame?: string;
}

export interface OrganItem extends Base {
  kind: "organ";
  /** Id of a structure of the file's atlas, "layer:bone" for a whole layer, or "body". */
  concept: string;
  /** The meshes it is made of (source keys); without them, all of the structure's. */
  meshes?: string[];
  /** Meshes of it that are switched off. */
  off?: string[];
  /** Board units per metre. */
  scale: number;
  /** The side it is seen from, as the camera's angles round the body, in radians. */
  yaw: number;
  pitch: number;
  /** It lies on a card, as beside the body: how wide and high that is. */
  card?: [number, number];
  /** Source structure concept ID when created by splitting an organ (inherits recipe tints & detail notes). */
  splitSource?: string;
  /** Layer ID inside the source structure's split plan (e.g. "coronary", "wall"). */
  splitLayer?: string;
}

export interface TextItem extends Base {
  kind: "text";
  text: string;
  /** Height of the letters. */
  size: number;
}

export type SplitOrder = "depth" | "flow" | "region" | "kind";

/** Metadata stored on a frame produced by splitting an organ so it can be collapsed back cleanly. */
export interface SplitOrigin {
  /** Snapshot of the original organ item before it was split into parts. */
  organ: OrganItem;
  /** Anatomical ordering of the split plan, if split from a plan. */
  order?: SplitOrder;
}

/** A panel that gathers others. It lies under all of them, and is neither turned nor coloured. */
export interface FrameItem extends Base {
  kind: "frame";
  w: number;
  h: number;
  /** Present when this frame holds parts split from an organ and supports collapsing back. */
  split?: SplitOrigin;
}

export type BoardItem = OrganItem | TextItem | FrameItem;

export interface BoardView {
  /** The place of the board in the middle of the screen. */
  x: number;
  y: number;
  zoom: number;
}

export interface Board {
  /** Back to front. */
  items: BoardItem[];
  /** Flow connectors joining cards, frames, and items. */
  flows?: FlowConnector[];
  view: BoardView;
  /** Names are written over the structures. */
  names: boolean;
}

export const newBoard = (): Board => ({ items: [], view: { x: 0, y: 0, zoom: 1 }, names: true });

export interface Rect {
  l: number;
  t: number;
  r: number;
  b: number;
}
export type Pt = [number, number];

export const union = (rects: readonly Rect[]): Rect | null =>
  rects.length
    ? {
        l: Math.min(...rects.map((r) => r.l)),
        t: Math.min(...rects.map((r) => r.t)),
        r: Math.max(...rects.map((r) => r.r)),
        b: Math.max(...rects.map((r) => r.b)),
      }
    : null;
export const moved = (r: Rect, dx: number, dy: number): Rect => ({ l: r.l + dx, t: r.t + dy, r: r.r + dx, b: r.b + dy });
export const meets = (a: Rect, b: Rect): boolean => a.l < b.r && b.l < a.r && a.t < b.b && b.t < a.b;
export const spin = ([x, y]: Pt, degrees: number): Pt => {
  const a = (degrees * Math.PI) / 180;
  return [x * Math.cos(a) - y * Math.sin(a), x * Math.sin(a) + y * Math.cos(a)];
};
/** The upright box round a box turned about the origin. */
export function turnedBox(r: Rect, degrees: number): Rect {
  const pts = ([[r.l, r.t], [r.r, r.t], [r.r, r.b], [r.l, r.b]] as Pt[]).map((p) => spin(p, degrees));
  const xs = pts.map((p) => p[0]);
  const ys = pts.map((p) => p[1]);
  return { l: Math.min(...xs), t: Math.min(...ys), r: Math.max(...xs), b: Math.max(...ys) };
}
/** Room round a structure on its card, and the least a card takes up; as beside the body. */
const CARD_PAD = 18;
const CARD_LEAST = 116;
/** How far a box reaches to either side of the middle, both ways. */
const across = (r: Rect): [number, number] => [2 * Math.max(-r.l, r.r, 0), 2 * Math.max(-r.t, r.b, 0)];
/** A card for a structure with this box; `k` times as large where the board is looked at from afar. */
export function cardFor(box: Rect, k = 1): [number, number] {
  const [w, h] = across(box);
  return [Math.max(w + 2 * CARD_PAD * k, CARD_LEAST * k), Math.max(h + 2 * CARD_PAD * k, CARD_LEAST * k)];
}
/** The box of a card about its middle. Turned to a longer side, the structure still fits. */
export function cardRect(box: Rect, card: readonly [number, number]): Rect {
  const [mw, mh] = across(box);
  const [w, h] = [Math.max(card[0], mw * 1.06), Math.max(card[1], mh * 1.06)];
  return { l: -w / 2, t: -h / 2, r: w / 2, b: h / 2 };
}
/** A card pulled to another size: what is on it gets smaller when it would no longer fit, by this much. */
export function fitOnCard(box: Rect, w: number, h: number): number {
  const [mw, mh] = across(box);
  return Math.min(1, w / Math.max(1e-6, mw * 1.12), h / Math.max(1e-6, mh * 1.12));
}

// ---- frames ----

export const middleOf = (r: Rect): Pt => [(r.l + r.r) / 2, (r.t + r.b) / 2];
export const frameBox = (f: FrameItem): Rect => ({ l: f.x - f.w / 2, t: f.y - f.h / 2, r: f.x + f.w / 2, b: f.y + f.h / 2 });
export function setFrameBox(f: FrameItem, r: Rect): void {
  [f.x, f.y] = middleOf(r);
  [f.w, f.h] = [r.r - r.l, r.b - r.t];
}
export const membersOf = (items: readonly BoardItem[], id: string): BoardItem[] => items.filter((i) => i.frame === id);
/** These, and everything in the frames among them. */
export function withMembers(items: readonly BoardItem[], list: readonly BoardItem[]): BoardItem[] {
  const ids = new Set(list.map((i) => i.id));
  return items.filter((i) => ids.has(i.id) || (i.frame !== undefined && ids.has(i.frame)));
}
/** These, without what goes along with a frame that is among them. */
export function tops(list: readonly BoardItem[]): BoardItem[] {
  const ids = new Set(list.map((i) => i.id));
  return list.filter((i) => i.frame === undefined || !ids.has(i.frame));
}
/** A frame close round a box: more room above, where the names are. */
export const hugBox = (r: Rect, k = 1): Rect => ({ l: r.l - 20 * k, t: r.t - 28 - 20 * k, r: r.r + 20 * k, b: r.b + 20 * k });
/** A box pulled by an edge or a corner ("n", "se"); `both`: the opposite side goes the other way. */
export function pullBox(from: Rect, dir: string, dx: number, dy: number, both: boolean, least: number): Rect {
  const r = { ...from };
  const [x, y] = middleOf(from);
  if (dir.includes("w")) r.l = Math.min(r.l + dx, both ? x - least / 2 : r.r - least);
  if (dir.includes("e")) r.r = Math.max(r.r + dx, both ? x + least / 2 : r.l + least);
  if (dir.includes("n")) r.t = Math.min(r.t + dy, both ? y - least / 2 : r.b - least);
  if (dir.includes("s")) r.b = Math.max(r.b + dy, both ? y + least / 2 : r.t + least);
  if (!both) return r;
  if (dir.includes("w")) r.r = 2 * x - r.l;
  else if (dir.includes("e")) r.l = 2 * x - r.r;
  if (dir.includes("n")) r.b = 2 * y - r.t;
  else if (dir.includes("s")) r.t = 2 * y - r.b;
  return r;
}

/** -180 up to 180. */
export const normalDegrees = (d: number): number => {
  const n = ((((d + 180) % 360) + 360) % 360) - 180;
  return n === -180 ? 180 : n;
};

// ---- looking at the board ----

export const MIN_ZOOM = 0.05;
export const MAX_ZOOM = 20;
export const clampZoom = (z: number): number => Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, z));

/** Zoom so that the place under the pointer stays there; `px`, `py` are measured from the middle of the screen. */
export function zoomAt(v: BoardView, factor: number, px: number, py: number): BoardView {
  const zoom = clampZoom(v.zoom * factor);
  return { x: v.x + px / v.zoom - px / zoom, y: v.y + py / v.zoom - py / zoom, zoom };
}

/** A view that shows the whole of a box. */
export function fitView(r: Rect, width: number, height: number, pad = 72, most = 2): BoardView {
  const room = (n: number): number => Math.max(40, n - 2 * Math.min(pad, n * 0.16));
  const zoom = clampZoom(Math.min(most, room(width) / Math.max(1, r.r - r.l), room(height) / Math.max(1, r.b - r.t)));
  return { x: (r.l + r.r) / 2, y: (r.t + r.b) / 2, zoom };
}

// ---- moving things ----

export interface Guide {
  axis: "x" | "y";
  /** Where the line is, and from where to where it runs. */
  at: number;
  from: number;
  to: number;
}

/** Pull a box that is being moved onto the edges and middles of the others, when it is within `reach` of them. */
export function snap(box: Rect, others: readonly Rect[], reach: number): { dx: number; dy: number; guides: Guide[] } {
  const lines = (r: Rect, x: boolean): number[] => (x ? [r.l, (r.l + r.r) / 2, r.r] : [r.t, (r.t + r.b) / 2, r.b]);
  const pull = (x: boolean): number => {
    let best = Infinity;
    for (const o of others) for (const a of lines(o, x)) for (const b of lines(box, x)) if (Math.abs(a - b) < Math.abs(best)) best = a - b;
    return Math.abs(best) <= reach ? best : 0;
  };
  const dx = pull(true);
  const dy = pull(false);
  const at = moved(box, dx, dy);
  const guides: Guide[] = [];
  for (const axis of ["x", "y"] as const) {
    const x = axis === "x";
    for (const a of lines(at, x)) {
      const on = others.filter((o) => lines(o, x).some((b) => Math.abs(a - b) < 0.01));
      if (!on.length) continue;
      const all = union([at, ...on])!;
      guides.push({ axis, at: a, from: x ? all.t : all.l, to: x ? all.b : all.r });
    }
  }
  return { dx, dy, guides };
}

export type AlignTo = "left" | "center" | "right" | "top" | "middle" | "bottom";
/** How far each box has to go to stand in line with the others. */
export function align(rects: readonly Rect[], to: AlignTo): Pt[] {
  const all = union(rects);
  if (!all) return [];
  return rects.map((r): Pt => {
    switch (to) {
      case "left": return [all.l - r.l, 0];
      case "right": return [all.r - r.r, 0];
      case "center": return [(all.l + all.r - r.l - r.r) / 2, 0];
      case "top": return [0, all.t - r.t];
      case "bottom": return [0, all.b - r.b];
      case "middle": return [0, (all.t + all.b - r.t - r.b) / 2];
    }
  });
}

/** Equal gaps between the boxes, along x or y; the outer two stay where they are. */
export function distribute(rects: readonly Rect[], axis: "x" | "y"): Pt[] {
  const lo = (r: Rect): number => (axis === "x" ? r.l : r.t);
  const hi = (r: Rect): number => (axis === "x" ? r.r : r.b);
  const order = rects.map((_, i) => i).sort((a, b) => lo(rects[a]) + hi(rects[a]) - lo(rects[b]) - hi(rects[b]));
  const out = rects.map((): Pt => [0, 0]);
  if (rects.length < 3) return out;
  const first = rects[order[0]];
  const last = rects[order[order.length - 1]];
  const gap = (hi(last) - lo(first) - rects.reduce((n, r) => n + hi(r) - lo(r), 0)) / (rects.length - 1);
  let at = lo(first);
  for (const i of order) {
    out[i] = axis === "x" ? [at - lo(rects[i]), 0] : [0, at - lo(rects[i])];
    at += hi(rects[i]) - lo(rects[i]) + gap;
  }
  return out;
}

/** Rows and columns with room between them, about the place where the boxes are now; in reading order. */
export function tidy(rects: readonly Rect[], gap = 48): Pt[] {
  const all = union(rects);
  if (!all) return [];
  const w = Math.max(...rects.map((r) => r.r - r.l));
  const h = Math.max(...rects.map((r) => r.b - r.t));
  const columns = Math.ceil(Math.sqrt((rects.length * (h + gap)) / (w + gap)) * 1.2);
  const n = Math.max(1, Math.min(rects.length, columns));
  const rows = Math.ceil(rects.length / n);
  const left = (all.l + all.r) / 2 - (n * (w + gap)) / 2;
  const top = (all.t + all.b) / 2 - (rows * (h + gap)) / 2;
  return rects.map((r, i): Pt => [left + ((i % n) + 0.5) * (w + gap) - (r.l + r.r) / 2, top + (Math.floor(i / n) + 0.5) * (h + gap) - (r.t + r.b) / 2]);
}

/** How many times larger a box gets when its corner, on a line from `anchor`, is pulled to the pointer. */
export function pullFactor(anchor: Pt, corner: Pt, pointer: Pt): number {
  const [ax, ay] = [corner[0] - anchor[0], corner[1] - anchor[1]];
  const long = ax * ax + ay * ay;
  return long ? ((pointer[0] - anchor[0]) * ax + (pointer[1] - anchor[1]) * ay) / long : 1;
}

/** A place for a box of this size near `at` where it lies over nothing. */
export function freePlace(at: Pt, w: number, h: number, taken: readonly Rect[], gap = 32): Pt {
  const free = (x: number, y: number): boolean => !taken.some((t) => meets(t, { l: x - w / 2 - gap / 2, r: x + w / 2 + gap / 2, t: y - h / 2 - gap / 2, b: y + h / 2 + gap / 2 }));
  if (free(...at)) return at;
  const step = Math.max(24, Math.min(w, h) / 3);
  for (let ring = 1; ring < 40; ring++) {
    let best: Pt | null = null;
    let near = Infinity;
    for (let i = -ring; i <= ring; i++) {
      for (const [a, b] of [[i, -ring], [i, ring], [-ring, i], [ring, i]]) {
        const p: Pt = [at[0] + a * step, at[1] + b * step];
        const d = Math.hypot(a, b * 1.3); // rather beside than under
        if (d < near && free(...p)) [best, near] = [p, d];
      }
    }
    if (best) return best;
  }
  return at;
}

// ---- order ----

export type OrderTo = "front" | "back" | "forward" | "backward";
/** The items in a new order: some of them brought to the front, or one step nearer. */
export function reorder<T extends { id: string }>(items: readonly T[], ids: ReadonlySet<string>, to: OrderTo): T[] {
  const on = items.filter((i) => ids.has(i.id));
  const rest = items.filter((i) => !ids.has(i.id));
  if (to === "front") return [...rest, ...on];
  if (to === "back") return [...on, ...rest];
  const out = [...items];
  const up = to === "forward";
  for (let k = 0; k < out.length; k++) {
    const i = up ? out.length - 1 - k : k;
    const j = up ? i + 1 : i - 1;
    if (ids.has(out[i].id) && out[j] && !ids.has(out[j].id)) [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

/** Move some items to just over (or under) another one. */
export function moveBeside<T extends { id: string }>(items: readonly T[], ids: ReadonlySet<string>, to: string, over: boolean): T[] {
  if (ids.has(to)) return [...items];
  const rest = items.filter((i) => !ids.has(i.id));
  const at = rest.findIndex((i) => i.id === to);
  if (at < 0) return [...items];
  rest.splice(over ? at + 1 : at, 0, ...items.filter((i) => ids.has(i.id)));
  return rest;
}

// ---- checking what comes from storage or a file ----

type Obj = Record<string, unknown>;
const isObj = (x: unknown): x is Obj => typeof x === "object" && x !== null && !Array.isArray(x);
const num = (x: unknown, lo = -1e7, hi = 1e7): x is number => typeof x === "number" && x >= lo && x <= hi;
const str = (x: unknown, max: number): x is string => typeof x === "string" && x.length <= max;
const keys = (x: unknown): boolean => x === undefined || (Array.isArray(x) && x.length <= 10_000 && x.every((k) => str(k, 200)));

export const MAX_ITEMS = 500;
export const BOARD_TEXT_MAX = 2000;

const isSplitOrder = (x: unknown): x is SplitOrder => x === "depth" || x === "flow" || x === "region" || x === "kind";

const baseOk = (i: Obj): boolean =>
  str(i.id, 64) && str(i.name, 200) && num(i.x) && num(i.y) && num(i.roll) && num(i.alpha, 0, 1) &&
  (i.color === null || (Array.isArray(i.color) && i.color.length === 3 && i.color.every((c) => num(c, 0, 1)))) &&
  typeof i.hidden === "boolean" && typeof i.locked === "boolean" && (i.frame === undefined || str(i.frame, 64));

const organOk = (i: unknown): boolean =>
  isObj(i) && baseOk(i) && i.kind === "organ" && str(i.concept, 200) && keys(i.meshes) && keys(i.off) &&
  num(i.scale, 1e-3) && num(i.yaw) && num(i.pitch) &&
  (i.card === undefined || (Array.isArray(i.card) && i.card.length === 2 && i.card.every((n) => num(n, 1e-3)))) &&
  (i.splitSource === undefined || str(i.splitSource, 200)) &&
  (i.splitLayer === undefined || str(i.splitLayer, 64));

const splitOriginOk = (s: unknown): boolean =>
  isObj(s) && organOk(s.organ) && (s.order === undefined || isSplitOrder(s.order));

const itemOk = (i: unknown): boolean =>
  isObj(i) && baseOk(i) &&
  (i.kind === "text"
    ? str(i.text, BOARD_TEXT_MAX) && num(i.size, 1, 1e5)
    : i.kind === "frame"
    ? num(i.w, 1e-3) && num(i.h, 1e-3) && (i.split === undefined || splitOriginOk(i.split))
    : organOk(i));

export const boardOk = (b: unknown): b is Board =>
  isObj(b) && Array.isArray(b.items) && b.items.length <= MAX_ITEMS && b.items.every(itemOk) && typeof b.names === "boolean" &&
  (b.flows === undefined || (Array.isArray(b.flows) && b.flows.length <= MAX_FLOWS && b.flows.every(flowOk))) &&
  isObj(b.view) && num(b.view.x) && num(b.view.y) && num(b.view.zoom, MIN_ZOOM, MAX_ZOOM);
