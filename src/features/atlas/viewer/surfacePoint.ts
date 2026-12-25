/** Where a click meets the surface of a mesh. The GPU says which mesh is in front; this finds the place on it. */

import type { AtlasElement } from "../data/model";
import type { AtlasGeometry } from "./renderer";

export type P3 = [number, number, number];
export interface Ray {
  from: P3;
  dir: P3;
}
export interface SurfaceHit {
  at: P3;
  /** The way the surface faces there, towards the viewer. */
  normal: P3;
}

const sub = (a: P3, b: P3): P3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a: P3, b: P3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: P3, b: P3): P3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];

/** Nearest triangle of the mesh the ray meets, on the kept side of a cutting plane; null when it misses. */
export function surfacePoint(ray: Ray, e: AtlasElement, geo: AtlasGeometry, clip: readonly number[] | null = null): SurfaceHit | null {
  const { positions: p, positionSize: size, indices, quant } = geo;
  const unit = p instanceof Uint16Array ? 1 / 65535 : 1;
  const min = quant?.min ?? [0, 0, 0];
  const ext = quant?.extent ?? [1, 1, 1];
  const vertex = (i: number): P3 => {
    const v = indices[i] * size;
    return [min[0] + p[v] * unit * ext[0], min[1] + p[v + 1] * unit * ext[1], min[2] + p[v + 2] * unit * ext[2]];
  };
  let best = Infinity;
  let hit: SurfaceHit | null = null;
  for (let i = e.o; i < e.o + e.n; i += 3) {
    // Möller-Trumbore, from both sides
    const a = vertex(i);
    const e1 = sub(vertex(i + 1), a);
    const e2 = sub(vertex(i + 2), a);
    const h = cross(ray.dir, e2);
    const det = dot(e1, h);
    if (Math.abs(det) < 1e-14) continue;
    const s = sub(ray.from, a);
    const u = dot(s, h) / det;
    if (u < 0 || u > 1) continue;
    const q = cross(s, e1);
    const v = dot(ray.dir, q) / det;
    if (v < 0 || u + v > 1) continue;
    const t = dot(e2, q) / det;
    if (t <= 0 || t >= best) continue;
    const at: P3 = [ray.from[0] + ray.dir[0] * t, ray.from[1] + ray.dir[1] * t, ray.from[2] + ray.dir[2] * t];
    if (clip && clip[0] * at[0] + clip[1] * at[1] + clip[2] * at[2] + clip[3] > 0) continue; // cut away, as in the shader
    const n = cross(e1, e2);
    const k = (dot(n, ray.dir) > 0 ? -1 : 1) / (Math.hypot(...n) || 1);
    best = t;
    hit = { at, normal: [n[0] * k, n[1] * k, n[2] * k] };
  }
  return hit;
}
