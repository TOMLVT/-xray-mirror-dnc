/** Pure data model and 3D math for detached structure copies on the 3D stage, and the frames that gather them. No DOM. */

import { moved, type Rect, type SplitOrder, tidy, union } from "../board/model";
import { cloneFlowsForIds, type FlowConnector } from "../board/flowModel";

type Vec3 = [number, number, number];

export interface StageClone {
  id: string;
  /** Concept ID in the atlas (e.g. "FMA13114"). */
  concept: string;
  /** Specific mesh keys when this card shows a split-plan layer or subset of meshes. */
  meshes?: string[];
  /** Custom display label (e.g. when a split layer does not map to a single concept). */
  label?: string;
  /** Parent concept ID whose split plan created this card (for textbook colours & detail popup). */
  splitSource?: string;
  /** Split-plan layer ID (e.g. "coronary", "wall") when created by splitting an organ. */
  splitLayer?: string;
  /** World-space position of the clone's bounding centre [x, y, z] in metres. */
  pos: [number, number, number];
  /** Independent 3D rotation (radians) around its own centre. */
  yaw: number;
  pitch: number;
  /** Turned about the line of sight, before the other two; left out when it is not. */
  roll?: number;
  /** Uniform scale multiplier (1 = true anatomical size). */
  scale: number;
  /** Optional custom card frame [width, height] in world metres (set when user resizes card). */
  cardSize?: [number, number];
  /** The frame it lies in. It then goes by `at`, and `pos` is only where it was when it was put there. */
  frame?: string;
  /** Its place in the frame: metres to the right of the frame's middle, and below it. */
  at?: [number, number];
}

/** Snapshot of the organ clone that was split into a frame, enabling one-click collapse back. */
export interface StageFrameSplit {
  clone: StageClone;
  order?: SplitOrder;
}

/** A panel that faces the viewer and holds cards, as a frame does in Figma: they keep their places in it as the body turns. */
export interface StageFrame {
  id: string;
  name: string;
  /** World-space position of its middle. */
  pos: Vec3;
  /** Width and height in world metres. */
  size: [number, number];
  /** Present when this frame was created by splitting a structure into parts; supports collapsing back. */
  split?: StageFrameSplit;
}

export const MAX_CLONES = 40;
export const MIN_CLONE_SCALE = 0.25;
export const MAX_CLONE_SCALE = 4;

type Obj = Record<string, unknown>;
const isObj = (x: unknown): x is Obj => typeof x === "object" && x !== null && !Array.isArray(x);
const num = (x: unknown): x is number => typeof x === "number" && Number.isFinite(x);

const SPLIT_ORDERS = new Set<string>(["depth", "flow", "region", "kind"]);

/** Validate a serialised StageClone read from storage or an imported file. */
export const cloneOk = (x: unknown): x is StageClone =>
  isObj(x) &&
  typeof x.id === "string" &&
  x.id.length > 0 &&
  x.id.length <= 64 &&
  typeof x.concept === "string" &&
  x.concept.length > 0 &&
  x.concept.length <= 200 &&
  (x.meshes === undefined ||
    (Array.isArray(x.meshes) && x.meshes.length <= 5000 && x.meshes.every((k) => typeof k === "string" && k.length > 0 && k.length <= 64))) &&
  (x.label === undefined || (typeof x.label === "string" && x.label.length <= 200)) &&
  (x.splitSource === undefined || (typeof x.splitSource === "string" && x.splitSource.length > 0 && x.splitSource.length <= 200)) &&
  (x.splitLayer === undefined || (typeof x.splitLayer === "string" && x.splitLayer.length > 0 && x.splitLayer.length <= 120)) &&
  Array.isArray(x.pos) &&
  x.pos.length === 3 &&
  x.pos.every(num) &&
  num(x.yaw) &&
  num(x.pitch) &&
  (x.roll === undefined || num(x.roll)) &&
  num(x.scale) &&
  x.scale >= MIN_CLONE_SCALE &&
  x.scale <= MAX_CLONE_SCALE &&
  (x.cardSize === undefined ||
    (Array.isArray(x.cardSize) && x.cardSize.length === 2 && x.cardSize.every((v) => num(v) && v > 0 && v < 100))) &&
  (x.frame === undefined ? x.at === undefined : typeof x.frame === "string" && x.frame.length <= 64 && Array.isArray(x.at) && x.at.length === 2 && x.at.every(num));

const splitOk = (x: unknown): x is StageFrameSplit =>
  isObj(x) && cloneOk(x.clone) && (x.order === undefined || (typeof x.order === "string" && SPLIT_ORDERS.has(x.order)));

export const frameOk = (x: unknown): x is StageFrame =>
  isObj(x) &&
  typeof x.id === "string" &&
  x.id.length > 0 &&
  x.id.length <= 64 &&
  typeof x.name === "string" &&
  x.name.length <= 200 &&
  Array.isArray(x.pos) &&
  x.pos.length === 3 &&
  x.pos.every(num) &&
  Array.isArray(x.size) &&
  x.size.length === 2 &&
  x.size.every((v) => num(v) && v > 0 && v < 100) &&
  (x.split === undefined || splitOk(x.split));

/** R_y(yaw) * R_x(pitch) * R_z(roll), row by row. */
export function rotation(yaw: number, pitch: number, roll: number): number[] {
  const [cy, sy, cp, sp, cr, sr] = [Math.cos(yaw), Math.sin(yaw), Math.cos(pitch), Math.sin(pitch), Math.cos(roll), Math.sin(roll)];
  return [
    cy * cr + sy * sp * sr, sy * sp * cr - cy * sr, sy * cp,
    cp * sr, cp * cr, -sp,
    cy * sp * sr - sy * cr, sy * sr + cy * sp * cr, cy * cp,
  ];
}

/** The other way round: the angles of a turn, from where it takes the three axes. */
function anglesOf(x: readonly number[], y: readonly number[], z: readonly number[]): { yaw: number; pitch: number; roll: number } {
  const pitch = Math.asin(Math.max(-1, Math.min(1, -z[1])));
  // Looking straight along the upright, yaw and roll are one and the same turn.
  if (Math.abs(z[1]) > 0.999999) return { yaw: Math.atan2(-x[2], x[0]), pitch, roll: 0 };
  return { yaw: Math.atan2(z[0], z[2]), pitch, roll: Math.atan2(x[1], y[1]) };
}

/**
 * Build the column-major 4x4 model matrix and inverse eye transform for a clone:
 * w = R_y(yaw) * R_x(pitch) * R_z(roll) * (scale * (p - center)) + pos
 */
export function buildCloneTransform(
  center: readonly [number, number, number],
  pos: readonly [number, number, number],
  yaw: number,
  pitch: number,
  scale: number,
  roll = 0,
): { model: Float32Array; localEye: (eye: readonly number[]) => [number, number, number] } {
  const [r00, r01, r02, r10, r11, r12, r20, r21, r22] = rotation(yaw, pitch, roll);

  const m = new Float32Array(16);
  m[0] = r00 * scale;
  m[1] = r10 * scale;
  m[2] = r20 * scale;
  m[4] = r01 * scale;
  m[5] = r11 * scale;
  m[6] = r21 * scale;
  m[8] = r02 * scale;
  m[9] = r12 * scale;
  m[10] = r22 * scale;
  m[12] = pos[0] - (m[0] * center[0] + m[4] * center[1] + m[8] * center[2]);
  m[13] = pos[1] - (m[1] * center[0] + m[5] * center[1] + m[9] * center[2]);
  m[14] = pos[2] - (m[2] * center[0] + m[6] * center[1] + m[10] * center[2]);
  m[15] = 1;

  const invScale = 1 / Math.max(1e-6, scale);
  const localEye = (eye: readonly number[]): [number, number, number] => {
    const dx = eye[0] - pos[0];
    const dy = eye[1] - pos[1];
    const dz = eye[2] - pos[2];
    return [
      center[0] + (r00 * dx + r10 * dy + r20 * dz) * invScale,
      center[1] + (r01 * dx + r11 * dy + r21 * dz) * invScale,
      center[2] + (r02 * dx + r12 * dy + r22 * dz) * invScale,
    ];
  };
  return { model: m, localEye };
}

/** World-space bounding box of a clone, conservatively inflated by its bounding radius. */
export function cloneWorldBox(rawBox: readonly number[], pos: readonly number[], scale: number): number[] {
  const r = Math.max(0.01, (Math.hypot(rawBox[3] - rawBox[0], rawBox[4] - rawBox[1], rawBox[5] - rawBox[2]) / 2) * scale);
  return [pos[0] - r, pos[1] - r, pos[2] - r, pos[0] + r, pos[1] + r, pos[2] + r];
}

// ---- frames ----

/** The directions of the screen in the world, from the camera. */
export interface ScreenAxes {
  right: readonly number[];
  up: readonly number[];
}

/** The world point that lies `at` (metres to the right, metres down) from another one on the plane of the screen. */
export const onPlane = (from: readonly number[], at: readonly [number, number], { right, up }: ScreenAxes): Vec3 => [
  from[0] + right[0] * at[0] - up[0] * at[1],
  from[1] + right[1] * at[0] - up[1] * at[1],
  from[2] + right[2] * at[0] - up[2] * at[1],
];

/**
 * Cards and frames face the viewer whichever way the body is turned. Their places and angles are written down as seen
 * from the front; `off` is how far the whole of them has shifted from the middle of the body, as seen on the screen.
 */
export interface Facing {
  mid: readonly number[];
  off: readonly number[];
  axes: ScreenAxes & { forward: readonly number[] };
}
/** The screen's axes as seen from the front. */
export const FRONT = { right: [1, 0, 0], up: [0, 1, 0], forward: [0, 0, -1] } as const;

const dot = (a: readonly number[], b: readonly number[]): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
/** A direction in the world, as it is on the screen: right, up, towards the viewer. */
export const seenAs = (d: readonly number[], { right, up, forward }: Facing["axes"]): Vec3 => [dot(d, right), dot(d, up), -dot(d, forward)];
const inWorld = (v: readonly number[], { right, up, forward }: Facing["axes"]): Vec3 =>
  [0, 1, 2].map((i) => right[i] * v[0] + up[i] * v[1] - forward[i] * v[2]) as Vec3;

export function faced(p: readonly number[], { mid, off, axes }: Facing): Vec3 {
  const w = inWorld([p[0] - mid[0] + off[0], p[1] - mid[1] + off[1], p[2] - mid[2] + off[2]], axes);
  return [w[0] + mid[0], w[1] + mid[1], w[2] + mid[2]];
}
export function unfaced(w: readonly number[], { mid, off, axes }: Facing): Vec3 {
  const v = seenAs([w[0] - mid[0], w[1] - mid[1], w[2] - mid[2]], axes);
  return [v[0] + mid[0] - off[0], v[1] + mid[1] - off[1], v[2] + mid[2] - off[2]];
}
/** A model matrix written for the front, turned to the viewer. */
export function facedModel(m: Float32Array, f: Facing): Float32Array {
  const out = new Float32Array(16);
  for (const i of [0, 4, 8]) out.set(inWorld([m[i], m[i + 1], m[i + 2]], f.axes), i);
  out.set(faced([m[12], m[13], m[14]], f), 12);
  out[15] = 1;
  return out;
}
/** How `off` must change for everything to stay on the screen while the view turns about a point. */
export function holdStill(off: readonly number[], about: readonly number[], mid: readonly number[], was: Facing["axes"], now: Facing["axes"]): Vec3 {
  const d = [mid[0] - about[0], mid[1] - about[1], mid[2] - about[2]];
  const [a, b] = [seenAs(d, was), seenAs(d, now)];
  return [off[0] + a[0] - b[0], off[1] + a[1] - b[1], off[2] + a[2] - b[2]];
}
/** Cards and frames that were written down in the world, as before they faced the viewer: they stay as they were last seen. */
export function writeFacing(clones: readonly StageClone[], frames: readonly StageFrame[], f: Facing): void {
  for (const x of [...clones, ...frames]) x.pos = unfaced(x.pos, f);
  for (const c of clones) {
    const m = rotation(c.yaw, c.pitch, c.roll ?? 0);
    const [x, y, z] = [0, 1, 2].map((i) => seenAs([m[i], m[i + 3], m[i + 6]], f.axes));
    Object.assign(c, anglesOf(x, y, z));
  }
}

export const frameRect = (f: StageFrame): Rect => ({ l: -f.size[0] / 2, t: -f.size[1] / 2, r: f.size[0] / 2, b: f.size[1] / 2 });
/** A card's box, measured from the middle of its frame. */
export function memberRect(c: StageClone): Rect {
  const [w, h] = c.cardSize ?? [0, 0];
  return moved({ l: -w / 2, t: -h / 2, r: w / 2, b: h / 2 }, ...(c.at ?? [0, 0]));
}

/** Give a frame other edges (measured from its middle as it is now); what lies in it stays where it is on the screen. */
export function reframe(f: StageFrame, members: readonly StageClone[], r: Rect, axes: ScreenAxes): void {
  const mid: [number, number] = [(r.l + r.r) / 2, (r.t + r.b) / 2];
  f.pos = onPlane(f.pos, mid, axes);
  f.size = [r.r - r.l, r.b - r.t];
  for (const c of members) if (c.at) c.at = [c.at[0] - mid[0], c.at[1] - mid[1]];
}

/** The edges of a frame drawn close round its cards; null when it is empty. */
export function hugRect(members: readonly StageClone[], pad: number): Rect | null {
  const u = union(members.map(memberRect));
  return u && { l: u.l - pad, t: u.t - pad, r: u.r + pad, b: u.b + pad };
}

/** Put the cards of a frame in rows and columns, in the order they are read in now. */
export function tidyMembers(members: readonly StageClone[], gap: number): void {
  const rects = new Map(members.map((c) => [c, memberRect(c)]));
  const row = Math.max(1e-6, ...[...rects.values()].map((r) => r.b - r.t)) / 2;
  const line = (c: StageClone): number => Math.round((c.at?.[1] ?? 0) / row);
  const order = [...members].sort((p, q) => line(p) - line(q) || rects.get(p)!.l - rects.get(q)!.l);
  tidy(order.map((c) => rects.get(c)!), gap).forEach(([dx, dy], i) => {
    const at = order[i].at ?? [0, 0];
    order[i].at = [at[0] + dx, at[1] + dy];
  });
}

/** New ids for copied cards, frames, and flows, keeping frame memberships and flow links intact. */
export function withNewIds(
  clones: readonly StageClone[],
  frames: readonly StageFrame[],
  newId: () => string,
  flows: readonly FlowConnector[] = [],
): { clones: StageClone[]; frames: StageFrame[]; flows: FlowConnector[] } {
  const ids = new Map<string, string>();
  for (const f of frames) ids.set(f.id, newId());
  for (const c of clones) ids.set(c.id, newId());
  return {
    frames: frames.map((f) => ({ ...structuredClone(f), id: ids.get(f.id)! })),
    clones: clones.map((c) => ({ ...structuredClone(c), id: ids.get(c.id)!, ...(c.frame && { frame: ids.get(c.frame) ?? c.frame }) })),
    flows: cloneFlowsForIds(flows, ids, newId),
  };
}
