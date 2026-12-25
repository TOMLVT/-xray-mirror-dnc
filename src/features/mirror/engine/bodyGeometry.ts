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

/** One vertebra in ~cm units: vertebral body, bridging disc, arch, facets and processes. */
export function vertebraParts(): THREE.BufferGeometry[] {
  const body = sweep(
    [[0, -1.02, 0], [0, -0.86, 0], [0, 0, 0], [0, 0.86, 0], [0, 1.02, 0]],
    [[0, 1.4, 1.02], [0.16, 1.72, 1.22], [0.5, 1.7, 1.2], [0.84, 1.76, 1.24], [1, 1.44, 1.04]],
    [1, 0, 0],
    { segments: 12, radial: 16 },
  );
  // Thin disc below the body closes the gap to the next vertebra while following the spine curve.
  const disc = sweep(
    [[0, -1.3, 0], [0, -1.02, 0]],
    [[0, 1.58, 0.96], [1, 1.46, 0.9]],
    [1, 0, 0],
    { segments: 6, radial: 16 },
  );
  const arch = new THREE.TorusGeometry(1.05, 0.38, 8, 22);
  arch.rotateX(Math.PI / 2);
  arch.scale(1.25, 1, 0.92);
  arch.translate(0, 0, -2.45);
  return [
    body,
    disc,
    arch,
    // pedicles and lamina bridge
    ...both([tube([[1.05, 0, -0.95], [1.1, 0, -2.0], [0.8, 0, -2.9]], 0.42, { segments: 10, radial: 10 })]),
    tube([[-0.85, 0, -2.86], [0, 0.08, -3.1], [0.85, 0, -2.86]], 0.42, { segments: 14, radial: 10 }),
    // spinous process angled down and back
    sweep(
      [[0, 0.08, -3.12], [0, -0.32, -4.2], [0, -0.96, -5.45]],
      [[0, 0.44, 0.36], [0.45, 0.34, 0.27], [1, 0.16, 0.13]],
      [1, 0, 0],
      { segments: 12, radial: 10 },
    ),
    // transverse processes and articular facets
    ...both([
      sweep(
        [[0.95, 0, -1.8], [1.95, 0.12, -2.35], [2.95, 0.24, -2.86]],
        [[0, 0.4, 0.34], [0.55, 0.33, 0.28], [1, 0.22, 0.2]],
        [0, 1, 0],
        { segments: 12, radial: 10 },
      ),
      blob([2.95, 0.24, -2.86], [0.34, 0.32, 0.28], [10, 8]),
      blob([1.02, 0.82, -2.14], [0.36, 0.42, 0.32], [10, 8]),
      blob([1.02, -0.82, -2.14], [0.36, 0.42, 0.32], [10, 8]),
    ]),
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
    bone.push(
      blob([1.3, yv, zv - 1.6], [r + 0.1, r + 0.1, r + 0.1], [10, 8]),
      sweep(pts, [[0, 0.56, 0.46], [0.15, r + 0.26, r - 0.04], [1, r + 0.16, r - 0.09]], [0, 1, 0], { segments: 58, radial: 9 }),
    );
    const end = pts[pts.length - 1];
    let target: V | null = null;
    if (i <= 7) target = [i === 1 ? 2.4 : 1.6, STERNUM_ATTACH_Y[i - 1], 8.3 + i * 0.08];
    else if (i <= 10) target = COSTAL_MARGIN[i - 8];
    if (target) {
      const mid: V = [(end[0] + target[0]) / 2, (end[1] + target[1]) / 2 - (i > 7 ? 0 : 0.6), (end[2] + target[2]) / 2 + 1.0];
      cartilage.push(sweep([end, mid, target], [[0, r + 0.12, r - 0.1], [1, 0.52, 0.36]], [0, 1, 0], { segments: 22, radial: 9 }));
    }
  }
  return { bone, cartilage };
}

function shoulderGirdleParts(): THREE.BufferGeometry[] {
  const clavicle = sweep(
    [[2.2, -2.9, 7.7], [6.8, -2.2, 8.1], [11.8, -0.8, 5.8], [16.2, 0.6, 1.7], [19.2, 1.25, -0.9]],
    [[0, 1.18, 1.05], [0.14, 0.86, 0.78], [0.46, 0.72, 0.64], [0.78, 0.88, 0.68], [1, 1.04, 0.72]],
    [0, 1, 0],
    { segments: 44, radial: 12 },
  );
  const blade: V[] = [
    [7.2, 1.3, -10.1],
    [11.2, 1.6, -9.1],
    [14.3, 0.6, -6.9],
    [16.0, -2.1, -5.0],
    [14.4, -7.8, -7.1],
    [10.8, -15.8, -9.3],
    [8.0, -8.2, -10.6],
  ];
  return [
    clavicle,
    blob([2.4, -2.9, 7.65], [1.35, 1.45, 1.2], [16, 12]),
    plate(blade, [-0.35, 0, -0.6]),
    tube(blade, 0.48, { closed: true, segments: 72, radial: 10 }),
    sweep(
      [[7.8, -2.8, -11.0], [12.2, -1.2, -10.2], [16.0, 0.8, -6.8], [18.6, 1.75, -2.7], [19.1, 1.5, -0.7]],
      [[0, 0.52, 0.45], [0.58, 0.76, 0.6], [1, 1.0, 0.58]],
      [0, 0, 1],
      { segments: 42, radial: 11 },
    ),
    // acromion, coracoid and the glenoid socket that overlaps the humeral head
    blob([18.2, 1.1, -1.6], [1.25, 1.4, 1.35], [18, 12]),
    blob([16.4, -4.4, -4.8], [0.95, 1.25, 1.1], [14, 10]),
    tube([[14.7, 0.4, -6.2], [15.8, 0.8, -3.2], [16.6, -0.2, -1.6]], 0.62, { segments: 16, radial: 10 }),
    blob([18.0, 0.2, -0.7], [1.95, 2.15, 1.55], [20, 14]),
    tube([[16.8, -1.7, -3.9], [17.8, -0.4, -2.3], [18.2, 0.0, -1.0]], 0.72, { segments: 16, radial: 10 }),
  ];
}

export interface ChestGeometry {
  bone: THREE.BufferGeometry;
  cartilage: THREE.BufferGeometry;
}

export function buildChest(): ChestGeometry {
  const { bone, cartilage } = ribParts();
  const sternum = sweep(
    [[0, -2.1, 7.2], [0, -4.2, 8.0], [0, -8.2, 8.4], [0, -14.4, 8.7], [0, -19.8, 9.0], [0, -23.1, 8.6]],
    [[0, 3.15, 1.0], [0.12, 2.55, 0.82], [0.24, 2.0, 0.7], [0.38, 1.55, 0.58], [0.78, 1.62, 0.56], [0.85, 0.95, 0.38], [0.94, 0.55, 0.28], [1, 0.18, 0.16]],
    [1, 0, 0],
    { segments: 42, radial: 14 },
  );
  const spine: THREE.BufferGeometry[] = [];
  for (let i = 1; i <= 12; i++) {
    const { y, z } = thoracicAt(i);
    spine.push(...vertebraAt(y, z, 0.9 + i * 0.013, -0.25));
  }
  return {
    bone: merge([...both(bone), sternum, ...spine, ...both(shoulderGirdleParts())]),
    cartilage: merge(both(cartilage)),
  };
}

// ------------------------------ pelvis ------------------------------

export function buildPelvis(): THREE.BufferGeometry {
  // Right/left innominate bone: broad iliac wing, curved crest, acetabular cup and the
  // ischiopubic ring framing the obturator foramen. The two sides meet at the symphysis.
  const crest: V[] = [
    [3.0, 11.4, -7.5], [6.8, 13.6, -6.3], [11.0, 14.6, -2.9], [13.6, 12.6, 1.6],
    [13.3, 9.0, 5.1], [11.6, 6.8, 6.1],
  ];
  const lower: V[] = [
    [2.9, 5.5, -7.2], [5.2, 3.2, -6.0], [7.2, 1.2, -3.5], [8.7, -0.3, -0.4],
    [9.8, 0.4, 2.3], [10.4, 2.4, 4.8],
  ];
  const acetabulum = new THREE.TorusGeometry(2.25, 0.58, 12, 30);
  acetabulum.rotateY(Math.PI / 2 - 0.28);
  acetabulum.translate(9.7, 0.25, 0.65);
  const hip = [
    sheet(
      crest,
      lower,
      24,
      10,
      (u, v) => [
        -1.65 * Math.sin(Math.PI * v) * (0.35 + 0.65 * Math.sin(Math.PI * u)),
        0.45 * Math.sin(Math.PI * v),
        0.5 * Math.sin(Math.PI * v),
      ],
    ),
    tube(crest, 0.74, { segments: 52, radial: 11 }),
    // anterior superior / inferior iliac spines and posterior iliac corner
    blob([11.7, 6.8, 6.1], [1.15, 1.55, 1.05], [14, 10]),
    blob([10.0, 2.7, 4.9], [0.95, 1.35, 0.95], [12, 8]),
    blob([3.0, 11.3, -7.4], [1.1, 1.45, 1.15], [14, 10]),
    tube([[3.0, 11.2, -7.4], [2.55, 8.6, -8.0], [2.9, 5.6, -7.2]], 0.55, { segments: 16, radial: 9 }),
    acetabulum,
    blob([9.7, 0.3, 0.55], [1.6, 1.95, 2.15], [18, 12]),
    // ilium above + ischium and pubis around the obturator foramen
    tube(
      [
        [9.5, 3.4, 2.2], [9.1, 0.6, 2.8], [8.2, -2.6, 2.2], [7.1, -5.4, 0.0],
        [6.4, -7.8, -1.2], [5.2, -8.4, 0.9], [4.7, -8.0, 3.1], [3.1, -7.5, 5.0],
        [1.7, -6.2, 5.9], [1.15, -4.4, 6.15], [2.1, -3.3, 6.05], [5.0, -2.5, 5.5],
        [8.0, -1.2, 4.15], [9.65, -0.2, 2.65],
      ],
      0.92,
      { closed: true, segments: 76, radial: 11 },
    ),
    blob([6.3, -8.1, -0.9], [1.65, 1.35, 1.75], [16, 12]),
    blob([1.2, -4.35, 6.15], [1.45, 1.8, 1.0], [16, 12]),
  ];
  return merge([
    // sacral body: a tapered triangular plate between the iliac wings
    sweep(
      [
        [0, 10.4, -6.6], [0, 7.2, -8.3], [0, 3.4, -9.5],
        [0, -0.2, -9.3], [0, -3.2, -8.1], [0, -5.2, -6.8],
      ],
      [[0, 4.9, 2.0], [0.2, 4.3, 1.55], [0.5, 3.2, 1.14], [0.76, 2.0, 0.86], [0.92, 1.05, 0.6], [1, 0.38, 0.28]],
      [1, 0, 0],
      { segments: 42, radial: 16 },
    ),
    ...both(hip),
    // sacral promontory and coccyx
    blob([0, 10.0, -5.3], [2.75, 1.15, 1.85], [18, 12]),
    sweep(
      [[0, -4.7, -7.0], [0, -7.0, -6.1], [0, -8.8, -5.0]],
      [[0, 1.15, 0.85], [0.55, 0.78, 0.58], [1, 0.34, 0.25]],
      [1, 0, 0],
      { segments: 18, radial: 10 },
    ),
    // fibrocartilaginous pubic symphysis joining both pubic bodies across the midline
    tube([[-1.6, -4.25, 6.15], [0, -4.35, 6.55], [1.6, -4.25, 6.15]], 1.08, { segments: 26, radial: 12 }),
    // sacroiliac joints
    ...both([tube([[1.9, 9.6, -6.8], [3.3, 10.6, -6.9]], 0.72, { segments: 12, radial: 9 })]),
  ]);
}

// ------------------------------ limbs ------------------------------

/** Reference lengths (cm) of the limb pieces between landmarks. */
export const LIMB_REF = { humerus: 30, forearm: 25, femur: 43, shin: 40, foot: 22, hand: 8.5 } as const;

export function buildHumerus(): THREE.BufferGeometry {
  return merge([
    // humeral head, anatomical neck, greater and lesser tubercles
    blob([0.55, 0, -0.15], [2.35, 2.35, 2.35], [22, 16]),
    blob([1.25, 1.35, 0.85], [1.35, 1.25, 1.15], [16, 12]),
    blob([1.5, -1.0, 0.95], [0.92, 0.9, 0.85], [14, 10]),
    sweep(
      [[2, 0, 0], [7, 0, 0.1], [14, 0, 0.22], [21, 0, 0.16], [26.2, 0, 0.04], [28.9, 0, 0]],
      [[0, 1.88, 1.84], [0.12, 1.58, 1.52], [0.3, 1.28, 1.24], [0.55, 1.2, 1.16], [0.78, 1.4, 1.2], [0.9, 1.95, 1.3], [1, 2.62, 1.34]],
      [0, 1, 0],
      { segments: 58, radial: 16 },
    ),
    // deltoid tuberosity and supracondylar ridges
    sweep(
      [[8.6, 1.05, 0.45], [12.4, 1.16, 0.75], [16.8, 0.86, 0.35]],
      [[0, 0.34, 0.28], [0.45, 0.52, 0.38], [1, 0.26, 0.22]],
      [0, 1, 0],
      { segments: 14, radial: 9 },
    ),
    blob([29.1, -2.15, 0.06], [1.02, 1.36, 1.08], [16, 12]),
    blob([29.25, 2.0, -0.1], [1.0, 1.28, 1.06], [16, 12]),
    sweep(
      [[28.2, -0.58, 0.1], [29.4, -0.58, 0.12], [30.0, -0.58, 0.1]],
      [[0, 1.44, 1.15], [0.5, 1.66, 1.24], [1, 1.42, 1.12]],
      [0, 1, 0],
      { segments: 12, radial: 14 },
    ),
    sweep(
      [[28.3, 1.18, 0.22], [29.45, 1.18, 0.25], [30.05, 1.18, 0.22]],
      [[0, 1.2, 1.08], [0.5, 1.36, 1.16], [1, 1.15, 1.04]],
      [0, 1, 0],
      { segments: 12, radial: 14 },
    ),
  ]);
}

export function buildRadius(): THREE.BufferGeometry {
  return merge([
    blob([0.25, 1.2, 0], [0.86, 1.16, 1.14], [16, 12]),
    blob([1.55, 1.18, -0.15], [0.62, 0.82, 0.78], [12, 9]),
    sweep(
      [[0.8, 1.2, 0], [5.5, 1.24, 0.2], [12, 1.38, 0.16], [18.8, 1.54, 0.03], [23.4, 1.64, 0], [25.25, 1.7, 0]],
      [[0, 0.84, 0.82], [0.1, 0.72, 0.68], [0.42, 0.78, 0.7], [0.78, 1.08, 0.86], [0.92, 1.52, 0.96], [1, 1.82, 1.02]],
      [0, 1, 0],
      { segments: 46, radial: 14 },
    ),
    blob([25.35, 1.7, 0.35], [0.62, 0.98, 0.82], [14, 10]),
  ]);
}

export function buildUlna(): THREE.BufferGeometry {
  return merge([
    // olecranon and coronoid process wrap the humeral trochlea from behind
    blob([-1.05, -1.1, -0.45], [1.72, 1.36, 1.6], [18, 12]),
    blob([0.55, -0.88, 1.05], [0.8, 0.86, 0.72], [14, 10]),
    sweep(
      [[-1.5, -1.1, -0.2], [2, -1.1, 0], [10, -1.3, 0.12], [19, -1.5, 0.06], [24.55, -1.62, 0]],
      [[0, 1.34, 1.44], [0.12, 1.2, 1.14], [0.32, 0.82, 0.82], [0.76, 0.6, 0.62], [1, 0.86, 0.88]],
      [0, 1, 0],
      { segments: 46, radial: 14 },
    ),
    blob([24.6, -1.62, 0], [0.64, 1.05, 1.0], [14, 10]),
  ]);
}

export function buildFemur(): THREE.BufferGeometry {
  return merge([
    blob([0.35, -0.6, 0], [2.42, 2.42, 2.42], [22, 16]),
    sweep(
      [[0.35, -0.6, 0], [1.7, 1.15, 0], [2.95, 3.25, -0.1]],
      [[0, 1.66, 1.45], [0.45, 1.7, 1.48], [1, 1.88, 1.55]],
      [0, 0, 1],
      { segments: 16, radial: 14 },
    ),
    blob([2.25, 4.45, -0.3], [2.2, 1.48, 1.62], [18, 12]),
    blob([1.9, 2.4, 0.95], [1.15, 1.1, 1.15], [14, 10]),
    sweep(
      [[3.5, 3.35, 0], [10, 2.62, 0.55], [22, 1.42, 0.86], [33.5, 0.55, 0.55], [39.2, 0, 0.06]],
      [[0, 2.08, 1.86], [0.18, 1.58, 1.52], [0.48, 1.44, 1.4], [0.76, 1.66, 1.52], [1, 2.58, 2.06]],
      [0, 1, 0],
      { segments: 56, radial: 16 },
    ),
    // linea aspera ridge down the shaft
    sweep(
      [[12, 0.78, -1.25], [24, 0.58, -1.28], [35, 0.28, -1.12]],
      [[0, 0.26, 0.22], [0.5, 0.34, 0.28], [1, 0.22, 0.2]],
      [1, 0, 0],
      { segments: 22, radial: 8 },
    ),
    // One continuous bicondylar distal femur (two gentle condylar bulges) instead of
    // separate spheres, so the knee silhouette flows out of the shaft.
    sweep(
      [[41.0, -4.1, -0.52], [41.35, -2.35, -0.58], [41.45, 0, -0.5], [41.35, 2.35, -0.58], [41.0, 4.1, -0.52]],
      [
        [0, 1.35, 1.55], [0.14, 2.05, 2.28], [0.4, 1.78, 1.96], [0.5, 1.42, 1.72],
        [0.6, 1.78, 1.96], [0.86, 2.05, 2.28], [1, 1.35, 1.55],
      ],
      [1, 0, 0],
      { segments: 34, radial: 18 },
    ),
    sweep(
      [[40.35, 0, 1.0], [41.4, 0, 1.38], [42.2, 0, 1.16]],
      [[0, 1.75, 1.2], [0.5, 1.95, 1.28], [1, 1.62, 1.06]],
      [0, 1, 0],
      { segments: 14, radial: 14 },
    ),
  ]);
}

export function buildPatella(): THREE.BufferGeometry {
  return blob([41.3, 0, 3.4], [2.2, 2.0, 1.0]);
}

export function buildTibia(): THREE.BufferGeometry {
  return merge([
    // Single broad tibial plateau with rounded condyles, blending into the shaft.
    blob([38.95, -0.4, 0], [1.68, 4.05, 2.58], [24, 16]),
    blob([4.0, 0, 1.85], [1.5, 1.05, 0.86], [16, 12]),
    sweep(
      [[2, -0.3, 0], [12, -0.4, 0.62], [24, -0.48, 0.44], [32, -0.46, 0.26], [38.2, -0.4, 0]],
      [[0, 2.7, 2.08], [0.25, 1.46, 1.55], [0.55, 1.28, 1.3], [0.8, 1.4, 1.32], [1, 1.94, 1.62]],
      [0, 1, 0],
      { segments: 52, radial: 14 },
    ),
    blob([40.35, -1.95, 0.08], [1.36, 0.86, 1.04], [16, 12]),
    blob([38.9, -0.4, 1.35], [1.2, 1.55, 0.9], [14, 10]),
  ]);
}

export function buildFibula(): THREE.BufferGeometry {
  return merge([
    blob([2.8, 3.1, -1.0], [1.02, 1.05, 1.04], [16, 12]),
    tube([[3.5, 3.0, -1.0], [20, 2.65, -0.8], [37.8, 2.3, -0.6]], 0.57, { segments: 42, radial: 11 }),
    blob([40.75, 2.52, -0.6], [1.56, 0.86, 1.06], [16, 12]),
  ]);
}

export function buildFoot(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [
    // calcaneus, talus and the tarsal cluster
    blob([3.2, 2.1, 0.25], [3.75, 2.1, 1.78], [18, 12]),
    blob([6.4, 4.85, 0], [2.45, 1.78, 1.82], [18, 12]),
    blob([8.0, 3.7, -1.3], [1.2, 1.35, 1.55], [14, 10]),
    blob([8.2, 3.1, 1.35], [1.48, 1.18, 1.18], [14, 10]),
    blob([9.5, 3.6, -2.15], [0.88, 1.0, 0.95], [12, 8]),
    blob([9.8, 3.55, -0.85], [0.92, 1.02, 0.95], [12, 8]),
    blob([9.9, 3.4, 0.35], [0.92, 0.98, 0.95], [12, 8]),
  ];
  const metaBase: V[] = [[11.2, 3.55, -2.75], [11.7, 3.75, -1.25], [11.9, 3.65, 0.25], [11.8, 3.3, 1.65], [11.2, 2.75, 2.85]];
  const metaHead: V[] = [[17.7, 1.45, -3.05], [18.2, 1.25, -1.28], [18.1, 1.12, 0.48], [17.6, 1.02, 1.95], [16.9, 0.98, 3.28]];
  const toeLen = [3.4, 2.7, 2.5, 2.3, 2.0];
  for (let i = 0; i < 5; i++) {
    const r = i === 0 ? 0.88 : i === 4 ? 0.48 : 0.56;
    parts.push(
      sweep(
        [metaBase[i], metaHead[i]],
        [[0, r * 1.18, r * 1.12], [0.22, r * 0.86, r * 0.82], [0.82, r * 0.82, r * 0.78], [1, r * 1.22, r * 1.12], [1.02, r * 0.5, r * 0.5]],
        [0, 1, 0],
        { segments: 16, radial: 10 },
      ),
    );
    blob(metaBase[i], [r * 1.25, r * 1.2, r * 1.1], [10, 8]);
    blob(metaHead[i], [r * 1.3, r * 1.22, r * 1.15], [10, 8]);
    const dir = new THREE.Vector3().subVectors(v3(metaHead[i]), v3(metaBase[i])).normalize();
    const p1 = new THREE.Vector3().fromArray(metaHead[i]).addScaledVector(dir, toeLen[i] * 0.46);
    const p2 = new THREE.Vector3().fromArray(metaHead[i]).addScaledVector(dir, toeLen[i]);
    const mid = p1.clone().lerp(p2, 0.5);
    parts.push(
      tube([metaHead[i], p1.toArray() as V, mid.toArray() as V, p2.toArray() as V], i === 0 ? 0.68 : 0.38, { segments: 14, radial: 8 }),
      blob(p1.toArray() as V, [r * 0.98, r * 0.95, r * 0.95], [10, 8]),
      blob(p2.toArray() as V, [r * 0.9, r * 0.72, r * 0.84], [10, 8]),
    );
  }
  return merge(parts);
}

/**
 * Coarse hand from the six pose hand points, used when the detailed hand tracker
 * has no detection. Local +x is wrist→fingers; proportions match the dataset hand
 * (MCP knuckles near x≈8.5 cm, fingertips near x≈17.5 cm) so it scales seamlessly
 * with the forearm.
 */
export function buildCoarseHand(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [
    // carpal block and palm
    sweep(
      [[0.55, 0, 0], [3.4, 0, 0.08], [6.1, 0, 0.12], [8.45, 0, 0.1]],
      [[0, 1.85, 1.08], [0.3, 2.72, 1.22], [0.66, 3.48, 1.08], [1, 3.3, 0.92]],
      [0, 1, 0],
      { segments: 34, radial: 16 },
    ),
    blob([0.85, 0, 0], [1.42, 2.35, 1.2], [16, 12]),
  ];
  // four finger rays: [MCP y, total phalanx length]
  const fingers: readonly (readonly [number, number])[] = [
    [-1.95, 7.6],
    [-0.66, 8.85],
    [0.64, 8.15],
    [1.88, 6.55],
  ];
  for (const [y, total] of fingers) {
    const x0 = 8.45;
    const y0 = y * 0.9;
    const spread = y * 0.08;
    const joints = [0, 0.46, 0.78, 1];
    const radii = [0.64, 0.56, 0.48, 0.36];
    let prev: V = [x0, y0, 0.1];
    blob(prev, [0.72, 0.72, 0.66], [12, 9]);
    parts.push(
      sweep(
        [[x0 - 0.4, y0, 0.1], [x0 + total * 0.46, y0 + spread * 0.45, 0.2], [x0 + total, y0 + spread, 0.12]],
        [[0, 0.64, 0.58], [0.45, 0.52, 0.48], [0.8, 0.42, 0.4], [1, 0.32, 0.3]],
        [0, 1, 0],
        { segments: 24, radial: 10 },
      ),
    );
    for (let k = 1; k < joints.length; k++) {
      const t = k / (joints.length - 1);
      const p: V = [x0 + total * (k === 1 ? 0.46 : k === 2 ? 0.78 : 1), y0 + spread * (k === 1 ? 0.45 : k === 2 ? 0.78 : 1), 0.16];
      if (k < 3) {
        blob(p, [radii[k] * 1.05, radii[k] * 1.05, radii[k] * 0.96], [10, 8]);
        const q: V = [x0 + total * (k === 1 ? 0.45 : 0.78) + 0.35, p[1] + spread * 0.15, 0.16];
        parts.push(tube([p, q], radii[k] * 0.82, { segments: 8, radial: 8 }));
      }
      prev = p;
      void t;
    }
    // thumb-side pad on each digit tip
    blob(prev, [0.38, 0.34, 0.32], [10, 8]);
  }
  // thumb: metacarpal + proximal + distal phalanx, abducted toward +y
  const thumbPts: V[] = [[2.1, 2.25, 0.38], [4.55, 3.62, 0.82], [6.55, 4.45, 1.22], [8.65, 5.08, 1.56]];
  for (let k = 0; k < thumbPts.length - 1; k++) {
    const r = k === 0 ? 0.8 : k === 1 ? 0.64 : 0.51;
    parts.push(
      sweep(
        [thumbPts[k], thumbPts[k + 1]],
        [[0, r * 1.1, r * 1.02], [0.24, r * 0.92, r * 0.86], [0.8, r * 0.9, r * 0.84], [1, r * 1.12, r * 1.02]],
        [1, 0, 0],
        { segments: 14, radial: 10 },
      ),
      blob(thumbPts[k], [r * 1.12, r * 1.12, r * 1.02], [12, 9]),
    );
  }
  blob(thumbPts[thumbPts.length - 1], [0.57, 0.48, 0.45], [12, 9]);
  return merge(parts);
}

export function buildVertebra(): THREE.BufferGeometry {
  return merge(vertebraParts());
}

// ------------------------------ soft-tissue body silhouette ------------------------------

/**
 * Closed elliptical loft down the torso: rings are [y, halfWidth, halfDepth, centerZ].
 * Used only as the dark soft-tissue silhouette (and its blue rim) behind the bones,
 * mirroring the head's skin veil/outline so the whole figure reads as one body.
 */
function torsoLoft(rings: readonly (readonly [number, number, number, number])[], radial = 36): THREE.BufferGeometry {
  const pos: number[] = [];
  const idx: number[] = [];
  for (const [y, rx, rz, cz] of rings) {
    for (let j = 0; j < radial; j++) {
      const phi = (j / radial) * Math.PI * 2;
      const c = Math.cos(phi);
      const s = Math.sin(phi);
      // Flatten front/back slightly like a torso, keeping the silhouette smooth.
      const shape = 0.86 + 0.14 * Math.abs(c);
      pos.push(rx * c, y, cz + rz * s * shape);
    }
  }
  for (let i = 0; i < rings.length - 1; i++) {
    for (let j = 0; j < radial; j++) {
      const j2 = (j + 1) % radial;
      const a = i * radial + j;
      const b = (i + 1) * radial + j;
      const c = (i + 1) * radial + j2;
      const d = i * radial + j2;
      idx.push(a, b, d, b, c, d);
    }
  }
  // Open ends overlap the neck/pelvis/limb shells; no flat end caps means no bright seam rings
  // where the torso, pelvis and neck silhouettes meet.
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  geo.computeBoundingSphere();
  return geo;
}

export interface BodyShellGeometries {
  torso: THREE.BufferGeometry;
  pelvis: THREE.BufferGeometry;
  neck: THREE.BufferGeometry;
  upperArm: THREE.BufferGeometry;
  forearm: THREE.BufferGeometry;
  thigh: THREE.BufferGeometry;
  shin: THREE.BufferGeometry;
  foot: THREE.BufferGeometry;
  hand: THREE.BufferGeometry;
}

/**
 * Anatomical soft-tissue envelopes in the same local centimetre frames as the
 * bones (chest/pelvis/limb/foot/hand), so the body gets a continuous dark
 * silhouette and blue rim like the head mesh and hand silhouettes.
 */
export function buildBodyShellGeometries(): BodyShellGeometries {
  const torso = torsoLoft([
    [9.6, 6.6, 6.0, -0.6],
    [7.8, 12.5, 8.4, -0.7],
    [4.6, 17.8, 9.8, -0.8],
    [0.2, 20.3, 10.6, -0.8],
    [-5.0, 19.0, 10.8, -0.8],
    [-12.0, 17.8, 10.6, -0.7],
    [-19.5, 16.8, 10.0, -0.4],
    [-27.0, 15.5, 9.2, -0.1],
    [-34.0, 14.1, 8.5, 0.2],
    [-38.5, 13.3, 8.0, 0.4],
  ]);
  const pelvis = torsoLoft([
    [11.6, 12.9, 8.2, 0.2],
    [8.0, 15.6, 9.7, 0],
    [3.2, 17.4, 10.6, -0.4],
    [-2.6, 17.0, 10.8, -0.4],
    [-8.2, 15.5, 9.6, 0.1],
    [-12.8, 13.6, 8.1, 0.5],
  ]);
  const neck = merge([sweep(
    [[-1, 0, 0], [4, 0, 0], [9, 0, 0], [14, 0, 0], [16, 0, 0]],
    [[0, 4.4, 4.0], [0.15, 5.3, 4.9], [0.5, 4.9, 4.6], [0.8, 4.8, 4.5], [1, 5.2, 4.8]],
    [0, 1, 0],
    { segments: 26, radial: 18 },
  )]);
  const upperArm = merge([sweep(
    [[-2.5, 0, 0], [1, 0, 0], [8, 0, 0], [16, 0, 0], [24, 0, 0], [30, 0, 0], [32.5, 0, 0]],
    [[0, 3.1, 2.9], [0.1, 5.1, 4.8], [0.22, 5.45, 5.2], [0.48, 4.75, 4.55], [0.72, 4.15, 4.0], [0.9, 3.55, 3.35], [1, 3.0, 2.85]],
    [0, 1, 0],
    { segments: 46, radial: 20 },
  )]);
  const forearm = merge([sweep(
    [[-2, 0, 0], [2, 0, 0], [8, 0, 0], [15, 0, 0], [21, 0, 0], [25, 0, 0], [27, 0, 0]],
    [[0, 3.4, 3.2], [0.11, 4.25, 3.95], [0.34, 4.1, 3.8], [0.6, 3.55, 3.3], [0.82, 3.05, 2.85], [1, 2.55, 2.4]],
    [0, 1, 0],
    { segments: 40, radial: 20 },
  )]);
  const thigh = merge([sweep(
    [[-3, 0, 0], [2, 0, 0], [11, 0, 0], [22, 0, 0], [33, 0, 0], [41, 0, 0], [45.5, 0, 0]],
    [[0, 6.4, 6.0], [0.07, 8.0, 7.5], [0.28, 7.85, 7.35], [0.52, 6.85, 6.5], [0.74, 5.8, 5.55], [0.92, 5.05, 4.85], [1, 4.45, 4.25]],
    [0, 1, 0],
    { segments: 52, radial: 22 },
  )]);
  const shin = merge([sweep(
    [[-3, 0, 0], [3, 0, 0], [12, 0, 0], [22, 0, 0], [32, 0, 0], [39, 0, 0], [43, 0, 0]],
    [[0, 4.15, 3.95], [0.11, 5.2, 4.95], [0.33, 5.2, 4.95], [0.56, 4.55, 4.35], [0.76, 3.95, 3.75], [0.92, 3.3, 3.15], [1, 2.75, 2.6]],
    [0, 1, 0],
    { segments: 46, radial: 20 },
  )]);
  const foot = merge([sweep(
    [[0, 2.15, 0], [5, 2.75, 0], [10, 2.75, 0], [15.5, 1.9, 0], [20.5, 1.3, 0], [22.5, 1.15, 0]],
    [[0, 2.35, 2.25], [0.1, 3.35, 3.0], [0.45, 2.85, 3.45], [0.75, 2.25, 4.15], [0.93, 1.45, 3.9], [1, 0.95, 3.55]],
    [0, 1, 0],
    { segments: 38, radial: 20 },
  )]);
  // Coarse hand soft shell in the same local scale as buildCoarseHand.
  const handParts: THREE.BufferGeometry[] = [
    sweep(
      [[0.55, 0, 0], [3.4, 0, 0.08], [6.1, 0, 0.12], [8.45, 0, 0.1]],
      [[0, 2.15, 1.35], [0.3, 3.25, 1.52], [0.68, 3.85, 1.35], [1, 3.55, 1.15]],
      [0, 1, 0],
      { segments: 30, radial: 16 },
    ),
  ];
  const fingerShells: readonly (readonly [number, number])[] = [
    [-1.95, 7.6],
    [-0.66, 8.85],
    [0.64, 8.15],
    [1.88, 6.55],
  ];
  for (const [y, total] of fingerShells) {
    const x0 = 8.0;
    const y0 = y * 0.9;
    const spread = y * 0.08;
    handParts.push(sweep(
      [[x0, y0, 0.1], [x0 + total * 0.46, y0 + spread * 0.45, 0.18], [x0 + total, y0 + spread, 0.12]],
      [[0, 0.82, 0.74], [0.45, 0.69, 0.63], [0.8, 0.58, 0.54], [1, 0.43, 0.4]],
      [0, 1, 0],
      { segments: 24, radial: 12 },
    ));
  }
  const thumbShell: V[] = [[2.1, 2.25, 0.38], [4.55, 3.62, 0.82], [6.55, 4.45, 1.22], [8.65, 5.08, 1.56]];
  handParts.push(sweep(
    thumbShell,
    [[0, 1.0, 0.92], [0.34, 0.86, 0.8], [0.72, 0.72, 0.66], [1, 0.62, 0.56]],
    [1, 0, 0],
    { segments: 28, radial: 12 },
  ));
  const hand = merge(handParts);
  return { torso, pelvis, neck, upperArm, forearm, thigh, shin, foot, hand };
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
