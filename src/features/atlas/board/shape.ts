/** The outline of a structure on a board: how large it is from any side, and where a place on it comes to lie. */

import type { Atlas } from "../data/model";
import { HIDDEN_BY_DEFAULT } from "../data/model";
import { straysOf } from "../split/plan";
import type { AtlasGeometry } from "../viewer/renderer";
import type { OrganItem, Pt, Rect } from "./model";

type V3 = [number, number, number];

/** What lies to the right, up, and towards the viewer, seen from these angles (as the camera round the body). */
export function facing(yaw: number, pitch: number): { right: V3; up: V3; back: V3 } {
  const [sy, cy, sp, cp] = [Math.sin(yaw), Math.cos(yaw), Math.sin(pitch), Math.cos(pitch)];
  return { right: [cy, 0, -sy], up: [-sp * sy, cp, -sp * cy], back: [cp * sy, sp, cp * cy] };
}
const dot = (a: ArrayLike<number>, b: V3, o = 0): number => a[o] * b[0] + a[o + 1] * b[1] + a[o + 2] * b[2];

export interface Shape {
  /** Meshes, by their number in the atlas. */
  els: number[];
  center: V3;
  /** Half the way across its box: nothing of it is further from the middle. */
  reach: number;
  /** Its outermost points, measured from the middle: enough to tell its size from any side. */
  points: Float32Array;
}

/** Directions spread evenly over a sphere. */
const AROUND: V3[] = Array.from({ length: 128 }, (_, i) => {
  const y = 1 - (2 * (i + 0.5)) / 128;
  const a = i * Math.PI * (3 - Math.sqrt(5));
  const r = Math.sqrt(1 - y * y);
  return [r * Math.cos(a), y, r * Math.sin(a)];
});
const SAMPLES = 24_000;

export function outline(atlas: Atlas, geo: AtlasGeometry, els: number[]): Shape {
  const b = atlas.bbox(els) ?? [0, 0, 0, 0, 0, 0];
  const center: V3 = [(b[0] + b[3]) / 2, (b[1] + b[4]) / 2, (b[2] + b[5]) / 2];
  const reach = Math.max(1e-4, Math.hypot(b[3] - b[0], b[4] - b[1], b[5] - b[2]) / 2);
  const total = els.reduce((n, e) => n + atlas.elements[e].n, 0);
  const step = Math.max(1, Math.floor(total / SAMPLES));
  const unit = geo.positions instanceof Uint16Array ? 1 / 65535 : 1;
  const min = geo.quant?.min ?? [0, 0, 0];
  const ext = geo.quant?.extent ?? [1, 1, 1];
  const far = new Float32Array(AROUND.length).fill(-Infinity);
  const points = new Float32Array(AROUND.length * 3);
  for (const e of els) {
    const { o, n } = atlas.elements[e];
    for (let i = o; i < o + n; i += step) {
      const v = geo.indices[i] * geo.positionSize;
      const x = min[0] + geo.positions[v] * unit * ext[0] - center[0];
      const y = min[1] + geo.positions[v + 1] * unit * ext[1] - center[1];
      const z = min[2] + geo.positions[v + 2] * unit * ext[2] - center[2];
      for (let k = 0; k < AROUND.length; k++) {
        const d = AROUND[k];
        const s = x * d[0] + y * d[1] + z * d[2];
        if (s <= far[k]) continue;
        far[k] = s;
        points[k * 3] = x;
        points[k * 3 + 1] = y;
        points[k * 3 + 2] = z;
      }
    }
  }
  return { els, center, reach, points };
}

/** Meshes of a whole layer, of the body, or of a structure (without copies the source left on the other side). */
export function conceptEls(atlas: Atlas, concept: string): number[] {
  const all = atlas.elements.map((_, i) => i);
  if (concept === "body") return all.filter((i) => !HIDDEN_BY_DEFAULT.has(atlas.elements[i].t));
  if (concept.startsWith("layer:")) return all.filter((i) => atlas.elements[i].t === concept.slice(6));
  const ci = atlas.findById(concept);
  if (ci < 0) return [];
  const strays = new Set(straysOf(atlas, ci));
  return atlas.concepts[ci].el.filter((e) => !strays.has(e));
}

let cache: { atlas: Atlas; keys: Map<string, number>; of: Map<string, Shape>; meshes: Map<string, string> } | null = null;

/** The shape of an item, or null when this atlas has nothing of it. */
export function shapeOf(atlas: Atlas, geo: AtlasGeometry, item: Pick<OrganItem, "concept" | "meshes">): Shape | null {
  if (cache?.atlas !== atlas) cache = { atlas, keys: new Map(atlas.elements.map((e, i) => [e.k, i])), of: new Map(), meshes: new Map() };
  const key = item.meshes ? `m:${item.meshes.join()}` : item.concept;
  let s = cache.of.get(key);
  if (!s) {
    const els = item.meshes ? item.meshes.map((k) => cache!.keys.get(k)).filter((i): i is number => i !== undefined) : conceptEls(atlas, item.concept);
    s = outline(atlas, geo, els);
    cache.of.set(key, s);
  }
  return s.els.length ? s : null;
}

/** Its box before it is turned in the plane, measured from the item's own place, in board units. */
export function boxFrom(s: Shape, item: Pick<OrganItem, "scale" | "yaw" | "pitch">): Rect {
  const { right, up } = facing(item.yaw, item.pitch);
  const r = { l: Infinity, t: Infinity, r: -Infinity, b: -Infinity };
  for (let i = 0; i < s.points.length; i += 3) {
    const x = dot(s.points, right, i) * item.scale;
    const y = -dot(s.points, up, i) * item.scale;
    r.l = Math.min(r.l, x);
    r.r = Math.max(r.r, x);
    r.t = Math.min(r.t, y);
    r.b = Math.max(r.b, y);
  }
  return r;
}

type Placed = Pick<OrganItem, "x" | "y" | "roll" | "scale" | "yaw" | "pitch">;

/** Where a place in the body (metres) comes to lie on the board. */
export function placeOn(s: Shape, item: Placed, p: readonly number[]): Pt {
  const { right, up } = facing(item.yaw, item.pitch);
  const d: V3 = [p[0] - s.center[0], p[1] - s.center[1], p[2] - s.center[2]];
  const u = dot(d, right) * item.scale;
  const v = -dot(d, up) * item.scale;
  const a = (item.roll * Math.PI) / 180;
  return [item.x + u * Math.cos(a) - v * Math.sin(a), item.y + u * Math.sin(a) + v * Math.cos(a)];
}

/** The line of sight through a place of the board, in the body's own measures. */
export function sightThrough(s: Shape, item: Placed, at: Pt): { from: V3; dir: V3 } {
  const { right, up, back } = facing(item.yaw, item.pitch);
  const a = (-item.roll * Math.PI) / 180;
  const [x, y] = [at[0] - item.x, at[1] - item.y];
  const u = (x * Math.cos(a) - y * Math.sin(a)) / item.scale;
  const v = -(x * Math.sin(a) + y * Math.cos(a)) / item.scale;
  const from = [0, 1, 2].map((i) => s.center[i] + right[i] * u + up[i] * v + back[i] * s.reach * 2) as V3;
  return { from, dir: [-back[0], -back[1], -back[2]] };
}

export type PlaceSide = "front" | "back" | "left" | "right";
export const PLACE_SIDES: readonly PlaceSide[] = ["front", "back", "left", "right"];

const SIDE_YAW: Record<PlaceSide, number> = {
  front: 0,
  back: Math.PI,
  left: Math.PI / 2,
  right: -Math.PI / 2,
};

/** Camera yaw (radians) for an anatomical side of the patient. */
export const placeYaw = (side: PlaceSide): number => SIDE_YAW[side];

/** Normalize any yaw angle into (-π, π]. */
export function normalizeYaw(yaw: number): number {
  let a = (((yaw + Math.PI) % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI) - Math.PI;
  if (a <= -Math.PI) a += 2 * Math.PI;
  return a;
}

/** Closest canonical anatomical side to a given yaw angle. */
export function nearestPlaceSide(yaw: number): PlaceSide {
  const a = normalizeYaw(yaw);
  if (Math.abs(a) <= Math.PI / 4) return "front";
  if (Math.abs(a) >= (3 * Math.PI) / 4) return "back";
  return a > 0 ? "left" : "right";
}

/** Project a 3D world point onto the orthographic (right, -up) plane for `drawnAt`. */
export function projectCenter(center: readonly number[], yaw: number, pitch: number, scale: number): { x: number; y: number } {
  const { right, up } = facing(yaw, pitch);
  const cx = center[0] ?? 0;
  const cy = center[1] ?? 0;
  const cz = center[2] ?? 0;
  return {
    x: (cx * right[0] + cy * right[1] + cz * right[2]) * scale,
    y: -(cx * up[0] + cy * up[1] + cz * up[2]) * scale,
  };
}

/** The matrix that draws it, and where the viewer stands: far off, so everything is seen from one direction. */
export function drawnAt(s: Shape, item: Placed, view: { x: number; y: number; zoom: number }, width: number, height: number): { mvp: Float32Array; eye: number[] } {
  const { right, up, back } = facing(item.yaw, item.pitch);
  const a = (item.roll * Math.PI) / 180;
  const kx = (2 * view.zoom) / width;
  const ky = (2 * view.zoom) / height;
  const m = new Float32Array(16);
  const rows: [V3, number][] = [
    [[0, 1, 2].map((i) => kx * item.scale * (Math.cos(a) * right[i] + Math.sin(a) * up[i])) as V3, kx * (item.x - view.x)],
    [[0, 1, 2].map((i) => ky * item.scale * (Math.cos(a) * up[i] - Math.sin(a) * right[i])) as V3, -ky * (item.y - view.y)],
    [[0, 1, 2].map((i) => -back[i] / (s.reach * 1.02)) as V3, 0],
  ];
  rows.forEach(([row, plus], r) => {
    for (let c = 0; c < 3; c++) m[c * 4 + r] = row[c];
    m[12 + r] = plus - dot(s.center, row);
  });
  m[15] = 1;
  return { mvp: m, eye: [0, 1, 2].map((i) => s.center[i] + back[i] * 1000) };
}
