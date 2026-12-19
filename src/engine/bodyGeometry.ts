import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";

/**
 * Procedural adult skeleton for the body below the head, built in centimetres
 * from textbook proportions (approximate adult male, ~175 cm). Every part lives
 * in its own local frame and is placed each frame from pose landmarks:
 *
 *  - chest space:  origin between the shoulder landmarks, +x subject's left, +y up, +z forward.
 *  - pelvis space: origin between the hip landmarks, same axes.
 *  - limb bones:   +x along the bone from proximal to distal joint (reference length), +y the
 *                  bone's "across" axis (lateral, flexion axis or thumb side), +z the remaining axis.
 *  - vertebra:     +y up the spine, +z anterior.
 *  - foot:         origin at the heel landmark, +x toward the toes, +y up, +z lateral.
 *  - hand (coarse): origin at the wrist, +x toward the knuckles, +y toward the thumb.
 */

type V = [number, number, number];
type Profile = readonly (readonly [number, number, number])[]; // [t 0..1, radiusA, radiusB]

const v3 = (p: V) => new THREE.Vector3(p[0], p[1], p[2]);

function lerpProfile(profile: Profile, t: number): [number, number] {
  if (t <= profile[0][0]) return [profile[0][1], profile[0][2]];
  for (let i = 1; i < profile.length; i++) {
    const [t1, a1, b1] = profile[i];
    if (t <= t1) {
      const [t0, a0, b0] = profile[i - 1];
      const k = (t - t0) / (t1 - t0 || 1);
      return [a0 + (a1 - a0) * k, b0 + (b1 - b0) * k];
    }
  }
  const last = profile[profile.length - 1];
  return [last[1], last[2]];
}

/**
 * Sweep an elliptical cross-section along a path. `ref` picks the direction of
 * radius A (it is projected onto each ring's plane); radius B is perpendicular.
 */
export function sweep(
  points: readonly V[],
  profile: Profile,
  ref: V = [0, 1, 0],
  opts: { segments?: number; radial?: number; closed?: boolean } = {},
): THREE.BufferGeometry {
  const closed = opts.closed ?? false;
  const segments = opts.segments ?? Math.max(6, points.length * 6);
  const radial = opts.radial ?? 8;
  const curve = new THREE.CatmullRomCurve3(points.map(v3), closed, "centripetal");
  const samples = curve.getSpacedPoints(segments);
  if (closed) samples.pop();
  const n = samples.length;
  const pos: number[] = [];
  const idx: number[] = [];
  const refV = v3(ref).normalize();
  const A = new THREE.Vector3();
  const B = new THREE.Vector3();
  const T = new THREE.Vector3();
  const lastA = new THREE.Vector3(1, 0, 0);
  for (let i = 0; i < n; i++) {
    const prev = samples[closed ? (i - 1 + n) % n : Math.max(0, i - 1)];
    const next = samples[closed ? (i + 1) % n : Math.min(n - 1, i + 1)];
    T.subVectors(next, prev).normalize();
    A.copy(refV).addScaledVector(T, -refV.dot(T));
    if (A.lengthSq() < 1e-6) A.copy(lastA);
    A.normalize();
    lastA.copy(A);
    B.crossVectors(T, A).normalize();
    const [ra, rb] = lerpProfile(profile, closed ? 0 : i / (n - 1));
    for (let j = 0; j < radial; j++) {
      const phi = (j / radial) * Math.PI * 2;
      const c = Math.cos(phi);
      const s = Math.sin(phi);
      const p = samples[i];
      pos.push(p.x + A.x * ra * c + B.x * rb * s, p.y + A.y * ra * c + B.y * rb * s, p.z + A.z * ra * c + B.z * rb * s);
    }
  }
  const rings = closed ? n : n - 1;
  for (let i = 0; i < rings; i++) {
    const i2 = (i + 1) % n;
    for (let j = 0; j < radial; j++) {
      const j2 = (j + 1) % radial;
      const a = i * radial + j;
      const b = i2 * radial + j;
      const c = i2 * radial + j2;
      const d = i * radial + j2;
      idx.push(a, b, d, b, c, d);
    }
  }
  if (!closed) {
    // Rounded-off ends: a fan to the centre of each end ring.
    for (const [ring, sign] of [[0, -1], [n - 1, 1]] as const) {
      const centre = pos.length / 3;
      const p = samples[ring];
      pos.push(p.x, p.y, p.z);
      for (let j = 0; j < radial; j++) {
        const a = ring * radial + j;
        const b = ring * radial + ((j + 1) % radial);
        if (sign < 0) idx.push(centre, b, a);
        else idx.push(centre, a, b);
      }
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  geo.setIndex(idx);
  return geo;
}

/** Constant-radius tube. */
const tube = (points: readonly V[], r: number, opts: { segments?: number; radial?: number; closed?: boolean } = {}) =>
  sweep(points, [[0, r, r], [1, r, r]], [0, 1, 0], opts);

/** Ellipsoid. */
function blob(c: V, r: V, detail: [number, number] = [12, 8]): THREE.BufferGeometry {
  const geo = new THREE.SphereGeometry(1, detail[0], detail[1]);
  geo.scale(r[0], r[1], r[2]);
  geo.translate(c[0], c[1], c[2]);
  return geo;
}

/** Thin sheet spanning two curves (for flat bones: ilium, scapula blade). */
function sheet(top: readonly V[], bottom: readonly V[], uSteps: number, vSteps: number, bulge: (u: number, v: number) => V): THREE.BufferGeometry {
  const ct = new THREE.CatmullRomCurve3(top.map(v3), false, "centripetal");
  const cb = new THREE.CatmullRomCurve3(bottom.map(v3), false, "centripetal");
  const pos: number[] = [];
  const idx: number[] = [];
  for (let i = 0; i <= uSteps; i++) {
    const u = i / uSteps;
    const a = ct.getPoint(u);
    const b = cb.getPoint(u);
    for (let j = 0; j <= vSteps; j++) {
      const v = j / vSteps;
      const off = bulge(u, v);
      pos.push(a.x + (b.x - a.x) * v + off[0], a.y + (b.y - a.y) * v + off[1], a.z + (b.z - a.z) * v + off[2]);
    }
  }
  const row = vSteps + 1;
  for (let i = 0; i < uSteps; i++) {
    for (let j = 0; j < vSteps; j++) {
      const a = i * row + j;
      idx.push(a, a + row, a + 1, a + row, a + row + 1, a + 1);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  geo.setIndex(idx);
  return geo;
}

/** Fan-triangulated closed outline, pushed out at the middle (a gently curved plate). */
function plate(outline: readonly V[], bulge: V, steps = 40): THREE.BufferGeometry {
  const curve = new THREE.CatmullRomCurve3(outline.map(v3), true, "centripetal");
  const ring = curve.getSpacedPoints(steps);
  ring.pop();
  const c = new THREE.Vector3();
  for (const p of ring) c.add(p);
  c.divideScalar(ring.length);
  const pos: number[] = [];
  const idx: number[] = [];
  const rings = 3;
  for (let k = 0; k <= rings; k++) {
    const f = k / rings; // 0 = centre, 1 = edge
    const lift = 1 - f * f;
    for (const p of ring) {
      pos.push(c.x + (p.x - c.x) * f + bulge[0] * lift, c.y + (p.y - c.y) * f + bulge[1] * lift, c.z + (p.z - c.z) * f + bulge[2] * lift);
    }
  }
  const n = ring.length;
  for (let k = 0; k < rings; k++) {
    for (let j = 0; j < n; j++) {
      const a = k * n + j;
      const b = k * n + ((j + 1) % n);
      idx.push(a, a + n, b, b, a + n, b + n);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  geo.setIndex(idx);
  return geo;
}

function mirrorX(geo: THREE.BufferGeometry): THREE.BufferGeometry {
  const out = geo.clone();
  out.applyMatrix4(new THREE.Matrix4().makeScale(-1, 1, 1));
  // Mirroring flips the winding; swap two indices per triangle so outward normals stay outward.
  const index = out.getIndex();
  if (index) {
    const arr = index.array as Uint16Array | Uint32Array;
    for (let i = 0; i < arr.length; i += 3) {
      const t = arr[i + 1];
      arr[i + 1] = arr[i + 2];
      arr[i + 2] = t;
    }
    index.needsUpdate = true;
  }
  return out;
}

/** Merge parts (any mix of indexed / non-indexed) into one geometry with fresh normals. */
export function merge(parts: readonly THREE.BufferGeometry[]): THREE.BufferGeometry {
  const prepared = parts.map((g) => {
    const geo = g.index ? g.toNonIndexed() : g.clone();
    for (const name of Object.keys(geo.attributes)) if (name !== "position") geo.deleteAttribute(name);
    return geo;
  });
  const out = mergeGeometries(prepared, false);
  if (!out) throw new Error("Could not merge skeleton geometry");
  out.computeVertexNormals();
  out.computeBoundingSphere();
  return out;
}

const both = (parts: THREE.BufferGeometry[]) => [...parts, ...parts.map(mirrorX)];

// ------------------------------ vertebra ------------------------------

/** One vertebra, ~1 cm units before scaling: body, arch, spinous and transverse processes. */
export function vertebraParts(): THREE.BufferGeometry[] {
  const body = new THREE.CylinderGeometry(1.8, 1.8, 1.7, 14, 1);
  body.scale(1, 1, 0.74);
  const arch = new THREE.TorusGeometry(1.05, 0.32, 6, 16);
  arch.rotateX(Math.PI / 2);
  arch.translate(0, 0, -2.5);
  return [
    body,
    arch,
    tube([[0, 0, -3.4], [0, -0.6, -4.6], [0, -1.3, -5.6]], 0.38, { radial: 6 }),
    ...both([tube([[0.9, 0, -2.3], [2.0, 0.1, -2.6], [3.0, 0.25, -3.0]], 0.34, { radial: 6 })]),
  ];
}

const vertebraAt = (y: number, z: number, scale: number, tilt = 0) =>
  vertebraParts().map((g) => {
    g.scale(scale, scale, scale);
    if (tilt) g.rotateX(tilt);
    g.translate(0, y, z);
    return g;
  });

// ------------------------------ chest ------------------------------

const RIB_W = [6.5, 9.2, 11.2, 12.6, 13.6, 14.2, 14.5, 14.5, 14.1, 13.3, 12, 10.3];
const RIB_ZF = [6.0, 7.3, 8.0, 8.4, 8.6, 8.4, 8.0, 7.0, 5.5, 3.8, 1.0, -1.5];
const RIB_TH = [2.3, 2.35, 2.4, 2.42, 2.42, 2.4, 2.35, 2.25, 2.1, 1.95, 1.65, 1.35];
const RIB_END_Y = [-3.5, -6, -9, -12, -15, -17.5, -20, -22.5, -24.5, -26, -26.5, -26.5];
const STERNUM_ATTACH_Y = [-4.5, -7.5, -10.5, -13, -15.5, -17.5, -19.5];
const COSTAL_MARGIN: V[] = [
  [5.0, -22.0, 8.0],
  [7.6, -24.0, 6.5],
  [9.8, -25.6, 4.6],
];

/** Height and depth of thoracic vertebra i (1..12) in chest space. */
export function thoracicAt(i: number): { y: number; z: number } {
  return { y: 3 - (i - 1) * 2.2, z: -4.5 - 1.5 * Math.sin((Math.PI * (i - 1)) / 11) };
}

/** End of the thoracic spine (below T12) and the top of the neck (C7), chest space. */
export const CHEST_SPINE_BOTTOM: V = [0, -23.4, -4.6];
export const CHEST_NECK_BASE: V = [0, 5.2, -4.0];
/** Top of the sacrum (S1), pelvis space. */
export const PELVIS_SPINE_TOP: V = [0, 10.8, -5.4];

function ribParts(): { bone: THREE.BufferGeometry[]; cartilage: THREE.BufferGeometry[] } {
  const bone: THREE.BufferGeometry[] = [];
  const cartilage: THREE.BufferGeometry[] = [];
  for (let i = 1; i <= 12; i++) {
    const { y: yv, z: zv } = thoracicAt(i);
    const zb = zv - 3.4;
    const zf = RIB_ZF[i - 1];
    const w = RIB_W[i - 1];
    const cz = (zf + zb) / 2;
    const dz = (zf - zb) / 2;
    const th0 = 0.22;
    const th1 = RIB_TH[i - 1];
    const drop = yv - RIB_END_Y[i - 1];
    const pts: V[] = [[1.3, yv, zv - 1.6]];
    const N = 9;
    for (let k = 0; k <= N; k++) {
      const s = k / N;
      const th = th0 + (th1 - th0) * s;
      pts.push([w * Math.sin(th), yv - drop * Math.pow(s, 1.25), cz - dz * Math.cos(th)]);
    }
    const r = i === 1 ? 0.62 : 0.5;
    bone.push(sweep(pts, [[0, 0.55, 0.45], [0.15, r + 0.25, r - 0.05], [1, r + 0.15, r - 0.1]], [0, 1, 0], { segments: 44, radial: 6 }));
    const end = pts[pts.length - 1];
    let target: V | null = null;
    if (i <= 7) target = [i === 1 ? 2.4 : 1.6, STERNUM_ATTACH_Y[i - 1], 8.3 + i * 0.08];
    else if (i <= 10) target = COSTAL_MARGIN[i - 8];
    if (target) {
      const mid: V = [(end[0] + target[0]) / 2, (end[1] + target[1]) / 2 - (i > 7 ? 0 : 0.6), (end[2] + target[2]) / 2 + 1.0];
      cartilage.push(sweep([end, mid, target], [[0, r + 0.1, r - 0.1], [1, 0.5, 0.35]], [0, 1, 0], { segments: 16, radial: 6 }));
    }
  }
  return { bone, cartilage };
}

function shoulderGirdleParts(): THREE.BufferGeometry[] {
  const clavicle = sweep(
    [[2.4, -3.0, 7.6], [7, -2.0, 8.0], [12, -0.5, 5.5], [16, 1.0, 1.5], [18, 1.6, -1.0]],
    [[0, 1.0, 0.9], [0.5, 0.7, 0.65], [1, 0.95, 0.6]],
    [0, 1, 0],
    { segments: 30, radial: 7 },
  );
  const blade: V[] = [
    [7.5, 1.0, -10.0],
    [11.5, 1.2, -8.8],
    [14.5, 0.3, -6.5],
    [16.0, -2.2, -4.6],
    [14.0, -8.0, -7.0],
    [10.5, -15.5, -9.2],
    [8.0, -8.0, -10.4],
  ];
  return [
    clavicle,
    plate(blade, [-0.3, 0, -0.5]),
    tube(blade, 0.45, { closed: true, segments: 60, radial: 6 }),
    sweep(
      [[8.0, -2.5, -10.8], [12.5, -1.0, -10.0], [16.0, 1.0, -6.5], [18.3, 1.8, -2.6], [18.8, 1.6, -0.6]],
      [[0, 0.45, 0.4], [0.7, 0.7, 0.55], [1, 0.9, 0.5]],
      [0, 0, 1],
      { segments: 30, radial: 6 },
    ),
    blob([16.6, -1.6, -3.6], [0.7, 1.8, 1.3]),
    tube([[14.6, 0.4, -5.8], [15.2, 0.8, -3.0], [15.0, 0.0, -0.8]], 0.5, { radial: 6 }),
  ];
}

export interface ChestGeometry {
  bone: THREE.BufferGeometry;
  cartilage: THREE.BufferGeometry;
}

export function buildChest(): ChestGeometry {
  const { bone, cartilage } = ribParts();
  const sternum = sweep(
    [[0, -3.3, 7.6], [0, -7.8, 8.2], [0, -14, 8.6], [0, -19.6, 8.9], [0, -22.6, 8.5]],
    [[0, 2.6, 0.7], [0.22, 1.9, 0.6], [0.3, 1.5, 0.55], [0.75, 1.5, 0.5], [0.82, 0.9, 0.35], [1, 0.3, 0.25]],
    [1, 0, 0],
    { segments: 30, radial: 10 },
  );
  const spine: THREE.BufferGeometry[] = [];
  for (let i = 1; i <= 12; i++) {
    const { y, z } = thoracicAt(i);
    spine.push(...vertebraAt(y, z, 0.82 + i * 0.012, -0.25));
  }
  return {
    bone: merge([...both(bone), sternum, ...spine, ...both(shoulderGirdleParts())]),
    cartilage: merge(both(cartilage)),
  };
}

// ------------------------------ pelvis ------------------------------

export function buildPelvis(): THREE.BufferGeometry {
  const crest: V[] = [[4.0, 8.8, -8.3], [7.8, 12.2, -6.4], [11.6, 13.4, -2.4], [13.2, 11.6, 2.0], [12.1, 8.0, 5.4], [10.8, 4.8, 5.0]];
  const lower: V[] = [[3.0, 4.2, -7.2], [5.6, 3.2, -5.2], [7.8, 2.4, -2.6], [9.0, 2.4, 0.0], [9.8, 2.8, 2.4], [10.2, 3.6, 4.0]];
  const acetabulum = new THREE.TorusGeometry(2.3, 0.55, 8, 22);
  acetabulum.rotateY(Math.PI / 2 - 0.35);
  acetabulum.translate(9.0, 0.3, 0.6);
  const hip = [
    sheet(crest, lower, 16, 7, (u, v) => [-1.7 * Math.sin(Math.PI * v) * (0.4 + 0.6 * Math.sin(Math.PI * u)), 0, 0.4 * Math.sin(Math.PI * v)]),
    tube(crest, 0.65, { segments: 36, radial: 7 }),
    tube([crest[0], [3.4, 6.5, -8.0], lower[0]], 0.6, { radial: 6 }),
    acetabulum,
    blob([9.0, 2.0, 0.2], [1.5, 2.1, 2.2]),
    tube(
      [[8.6, -1.3, 2.6], [6.0, -1.8, 5.2], [2.6, -2.6, 6.4], [1.3, -4.6, 6.2], [2.6, -6.8, 4.6], [5.4, -8.0, 1.2], [7.6, -6.3, -1.2], [8.6, -3.2, -0.6]],
      0.95,
      { closed: true, segments: 50, radial: 7 },
    ),
    blob([6.2, -8.0, -0.2], [1.4, 1.6, 1.8]),
  ];
  const sacrum = sweep(
    [[0, 9.6, -6.6], [0, 6.0, -8.6], [0, 2.0, -9.6], [0, -1.8, -9.0], [0, -4.4, -7.4], [0, -5.6, -6.2]],
    [[0, 5.2, 2.2], [0.25, 4.6, 1.4], [0.5, 3.3, 1.0], [0.7, 2.0, 0.8], [0.9, 1.0, 0.6], [1, 0.4, 0.3]],
    [1, 0, 0],
    { segments: 36, radial: 12 },
  );
  return merge([
    ...both(hip),
    tube([[-1.4, -3.6, 6.3], [0, -3.7, 6.5], [1.4, -3.6, 6.3]], 1.1, { radial: 7 }),
    sacrum,
    blob([0, 9.6, -5.0], [2.6, 1.1, 1.9]),
  ]);
}

// ------------------------------ limbs ------------------------------

/** Reference lengths (cm) of the limb pieces between landmarks. */
export const LIMB_REF = { humerus: 30, forearm: 25, femur: 43, shin: 40, foot: 22, hand: 8.5 } as const;

export function buildHumerus(): THREE.BufferGeometry {
  return merge([
    blob([0.6, 0, -0.4], [2.3, 2.3, 2.3]),
    blob([2.2, 0.9, 1.1], [1.3, 1.2, 1.1]),
    sweep(
      [[2, 0, 0], [8, 0, 0.1], [18, 0, 0.2], [26.5, 0, 0], [28.6, 0, 0]],
      [[0, 2.0, 2.0], [0.08, 1.5, 1.5], [0.23, 1.15, 1.15], [0.62, 1.1, 1.05], [0.83, 1.6, 0.95], [0.94, 2.8, 1.0], [1, 3.1, 1.1]],
      [0, 1, 0],
      { segments: 40, radial: 10 },
    ),
    blob([29.2, 0, 0.3], [1.3, 2.3, 1.3]),
  ]);
}

export function buildRadius(): THREE.BufferGeometry {
  return merge([
    blob([0.2, 1.1, 0], [0.8, 1.1, 1.1]),
    sweep(
      [[0.8, 1.1, 0], [6, 1.2, 0.1], [14, 1.35, 0.15], [22.5, 1.6, 0], [25.2, 1.7, 0]],
      [[0, 0.8, 0.8], [0.1, 0.7, 0.65], [0.5, 0.8, 0.7], [0.85, 1.4, 0.95], [1, 1.75, 1.0]],
      [0, 1, 0],
      { segments: 32, radial: 8 },
    ),
  ]);
}

export function buildUlna(): THREE.BufferGeometry {
  return merge([
    blob([-0.9, -1.1, -0.3], [1.6, 1.3, 1.5]),
    sweep(
      [[-1.5, -1.1, -0.2], [2, -1.1, 0], [10, -1.3, 0.1], [20, -1.5, 0], [24.6, -1.6, 0]],
      [[0, 1.3, 1.4], [0.12, 1.2, 1.1], [0.3, 0.8, 0.8], [0.8, 0.6, 0.6], [1, 0.85, 0.85]],
      [0, 1, 0],
      { segments: 32, radial: 8 },
    ),
  ]);
}

export function buildFemur(): THREE.BufferGeometry {
  return merge([
    blob([0.3, -0.6, 0], [2.4, 2.4, 2.4]),
    sweep([[0.3, -0.6, 0], [1.8, 1.4, 0], [3.0, 3.2, 0]], [[0, 1.5, 1.3], [1, 1.7, 1.4]], [0, 0, 1], { radial: 8 }),
    blob([2.2, 4.4, -0.3], [2.2, 1.4, 1.6]),
    blob([6.5, 0.8, -0.8], [0.9, 0.9, 0.9]),
    sweep(
      [[3.5, 3.4, 0], [10, 2.6, 0.5], [22, 1.4, 0.8], [34, 0.5, 0.5], [39.5, 0, 0]],
      [[0, 2.0, 1.8], [0.2, 1.5, 1.5], [0.5, 1.4, 1.4], [0.78, 1.6, 1.5], [1, 2.6, 2.0]],
      [0, 1, 0],
      { segments: 44, radial: 10 },
    ),
    blob([41.6, 2.2, -0.6], [2.0, 1.9, 2.6]),
    blob([41.6, -2.2, -0.6], [2.0, 1.9, 2.6]),
  ]);
}

export function buildPatella(): THREE.BufferGeometry {
  return blob([41.3, 0, 3.4], [2.2, 2.0, 1.0]);
}

export function buildTibia(): THREE.BufferGeometry {
  return merge([
    blob([1.0, -0.2, 0], [1.6, 3.8, 2.6]),
    blob([4.0, 0, 1.8], [1.4, 1.0, 0.8]),
    sweep(
      [[2, -0.3, 0], [12, -0.4, 0.6], [30, -0.5, 0.3], [38, -0.4, 0]],
      [[0, 2.6, 2.0], [0.25, 1.4, 1.5], [0.75, 1.2, 1.2], [1, 1.8, 1.5]],
      [0, 1, 0],
      { segments: 40, radial: 9 },
    ),
    blob([38.8, -0.4, 0], [1.4, 2.0, 1.6]),
    blob([40.3, -1.9, 0], [1.3, 0.8, 1.0]),
  ]);
}

export function buildFibula(): THREE.BufferGeometry {
  return merge([
    blob([2.8, 3.1, -1.0], [1.0, 1.0, 1.0]),
    tube([[3.5, 3.0, -1.0], [20, 2.6, -0.8], [38, 2.3, -0.6]], 0.55, { segments: 30, radial: 7 }),
    blob([40.8, 2.5, -0.6], [1.5, 0.8, 1.0]),
  ]);
}

export function buildFoot(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [
    blob([3.2, 2.2, 0.3], [3.6, 2.0, 1.5]),
    blob([6.5, 5.0, 0], [2.3, 1.5, 1.6]),
    blob([9.3, 4.2, -1.0], [1.0, 1.2, 1.5]),
    blob([9.0, 2.3, 1.5], [1.4, 1.1, 1.1]),
    blob([11.3, 3.8, -0.8], [1.3, 1.0, 1.9]),
  ];
  const metaBase: V[] = [[12.5, 3.6, -2.2], [12.8, 3.8, -0.8], [12.8, 3.5, 0.5], [12.6, 3.1, 1.7], [11.6, 2.5, 2.8]];
  const metaHead: V[] = [[19.2, 1.3, -2.8], [19.4, 1.2, -1.0], [19.0, 1.1, 0.6], [18.4, 1.0, 1.9], [17.6, 1.0, 3.2]];
  const tips: V[] = [[22.4, 0.9, -3.0], [21.8, 0.7, -1.1], [21.2, 0.7, 0.7], [20.5, 0.7, 2.1], [19.7, 0.7, 3.5]];
  for (let i = 0; i < 5; i++) {
    const r = i === 0 ? 0.85 : 0.55;
    parts.push(sweep([metaBase[i], metaHead[i]], [[0, r, r], [0.85, r * 0.8, r * 0.8], [1, r * 1.1, r * 1.1]], [0, 1, 0], { segments: 10, radial: 7 }));
    const mid: V = [(metaHead[i][0] + tips[i][0]) / 2, metaHead[i][1] + 0.35, (metaHead[i][2] + tips[i][2]) / 2];
    parts.push(tube([metaHead[i], mid, tips[i]], i === 0 ? 0.7 : 0.42, { segments: 10, radial: 6 }));
  }
  return merge(parts);
}

/** Wrist and palm from the six pose hand points, used when the hand tracker has no hand there. */
export function buildCoarseHand(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [blob([1.2, 0, 0], [1.3, 2.4, 1.0])];
  const ys = [1.9, 0.6, -0.7, -1.9];
  for (const y of ys) {
    parts.push(tube([[2.4, y * 0.55, 0], [5.5, y * 0.85, 0.1], [8.5, y, 0]], 0.45, { segments: 10, radial: 6 }));
    parts.push(tube([[8.8, y, 0.05], [10.8, y * 1.05, 0.2], [12.6, y * 1.1, 0.1]], 0.36, { segments: 8, radial: 6 }));
  }
  parts.push(tube([[2.0, 2.0, 0.3], [3.8, 3.2, 0.7], [5.5, 4.2, 1.0]], 0.5, { segments: 8, radial: 6 }));
  parts.push(tube([[5.8, 4.4, 1.1], [7.0, 5.0, 1.3], [8.3, 5.6, 1.4]], 0.4, { segments: 8, radial: 6 }));
  return merge(parts);
}

export function buildVertebra(): THREE.BufferGeometry {
  return merge(vertebraParts());
}

export interface BodyGeometries {
  chest: THREE.BufferGeometry;
  cartilage: THREE.BufferGeometry;
  pelvis: THREE.BufferGeometry;
  vertebra: THREE.BufferGeometry;
  humerus: THREE.BufferGeometry;
  radius: THREE.BufferGeometry;
  ulna: THREE.BufferGeometry;
  femur: THREE.BufferGeometry;
  patella: THREE.BufferGeometry;
  tibia: THREE.BufferGeometry;
  fibula: THREE.BufferGeometry;
  foot: THREE.BufferGeometry;
  hand: THREE.BufferGeometry;
}

export function buildBodyGeometries(): BodyGeometries {
  const chest = buildChest();
  return {
    chest: chest.bone,
    cartilage: chest.cartilage,
    pelvis: buildPelvis(),
    vertebra: buildVertebra(),
    humerus: buildHumerus(),
    radius: buildRadius(),
    ulna: buildUlna(),
    femur: buildFemur(),
    patella: buildPatella(),
    tibia: buildTibia(),
    fibula: buildFibula(),
    foot: buildFoot(),
    hand: buildCoarseHand(),
  };
}
