// Small geometry kit for the atlas build tools: k-d tree nearest neighbours, rigid / similarity
// transforms (x' = s R x + t), principal axes and a trimmed ICP that can also fit a complete
// model onto a partial target.
import { fitSimilarity, transform } from "./vhf-lower-limb.mjs";
import { KDTree } from "./kdtree.mjs";

export { fitSimilarity, transform, KDTree };

export const IDENTITY = { s: 1, R: [[1, 0, 0], [0, 1, 0], [0, 0, 1]], t: [0, 0, 0] };

/** B after A: x -> B(A(x)). */
export function compose(B, A) {
  return {
    s: B.s * A.s,
    R: [0, 1, 2].map((r) => [0, 1, 2].map((c) => B.R[r][0] * A.R[0][c] + B.R[r][1] * A.R[1][c] + B.R[r][2] * A.R[2][c])),
    t: [0, 1, 2].map((r) => B.s * (B.R[r][0] * A.t[0] + B.R[r][1] * A.t[1] + B.R[r][2] * A.t[2]) + B.t[r]),
  };
}

export function apply(T, p) {
  return [0, 1, 2].map((a) => T.s * (T.R[a][0] * p[0] + T.R[a][1] * p[1] + T.R[a][2] * p[2]) + T.t[a]);
}

/** Rotation by angle (radians) about a unit axis through a point, as a transform. */
export function rotationAbout(axis, angle, center) {
  const [x, y, z] = normalize(axis);
  const c = Math.cos(angle), s = Math.sin(angle), C = 1 - c;
  const R = [
    [c + x * x * C, x * y * C - z * s, x * z * C + y * s],
    [y * x * C + z * s, c + y * y * C, y * z * C - x * s],
    [z * x * C - y * s, z * y * C + x * s, c + z * z * C],
  ];
  const Rc = [0, 1, 2].map((a) => R[a][0] * center[0] + R[a][1] * center[1] + R[a][2] * center[2]);
  return { s: 1, R, t: [0, 1, 2].map((a) => center[a] - Rc[a]) };
}

/** Smallest rotation about `center` that turns direction u onto direction v. */
export function rotationBetween(u, v, center) {
  const a = normalize(u), b = normalize(v);
  const axis = cross(a, b);
  const sin = Math.hypot(...axis);
  const cos = dot(a, b);
  if (sin < 1e-9) return cos > 0 ? { ...IDENTITY, t: [0, 0, 0] } : rotationAbout(perpendicular(a), Math.PI, center);
  return rotationAbout(axis, Math.atan2(sin, cos), center);
}

export const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
export const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
export const scale = (a, k) => [a[0] * k, a[1] * k, a[2] * k];
export const norm = (a) => Math.hypot(a[0], a[1], a[2]);
export function normalize(a) {
  const n = norm(a) || 1;
  return [a[0] / n, a[1] / n, a[2] / n];
}
function perpendicular(a) {
  return normalize(Math.abs(a[0]) < 0.9 ? cross(a, [1, 0, 0]) : cross(a, [0, 1, 0]));
}

export function centroid(p) {
  const c = [0, 0, 0];
  const n = p.length / 3;
  for (let i = 0; i < p.length; i += 3) (c[0] += p[i]), (c[1] += p[i + 1]), (c[2] += p[i + 2]);
  return [c[0] / n, c[1] / n, c[2] / n];
}

export function concat(arrs) {
  const o = new Float32Array(arrs.reduce((t, x) => t + x.length, 0));
  let k = 0;
  for (const x of arrs) o.set(x, k), (k += x.length);
  return o;
}

/** Every k-th point, so that at most `max` remain. */
export function subsample(pos, max) {
  const n = pos.length / 3;
  const step = Math.max(1, Math.ceil(n / max));
  const out = new Float32Array(Math.ceil(n / step) * 3);
  let o = 0;
  for (let i = 0; i < n; i += step) (out[o++] = pos[i * 3]), (out[o++] = pos[i * 3 + 1]), (out[o++] = pos[i * 3 + 2]);
  return out.subarray(0, o);
}

/** Principal axes (unit vectors, largest variance first) and centroid. */
export function principalAxes(pos) {
  const c = centroid(pos);
  const C = [[0, 0, 0], [0, 0, 0], [0, 0, 0]];
  for (let i = 0; i < pos.length; i += 3) {
    const d = [pos[i] - c[0], pos[i + 1] - c[1], pos[i + 2] - c[2]];
    for (let r = 0; r < 3; r++) for (let k = 0; k < 3; k++) C[r][k] += d[r] * d[k];
  }
  // Jacobi on the 3x3 covariance.
  const a = C.map((r) => r.slice());
  const V = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
  for (let sweep = 0; sweep < 50; sweep++) {
    let off = a[0][1] ** 2 + a[0][2] ** 2 + a[1][2] ** 2;
    if (off < 1e-24) break;
    for (let p = 0; p < 3; p++)
      for (let q = p + 1; q < 3; q++) {
        if (Math.abs(a[p][q]) < 1e-30) continue;
        const th = (a[q][q] - a[p][p]) / (2 * a[p][q]);
        const t = Math.sign(th || 1) / (Math.abs(th) + Math.sqrt(th * th + 1));
        const cs = 1 / Math.sqrt(t * t + 1), sn = t * cs;
        for (let k = 0; k < 3; k++) {
          const akp = a[k][p], akq = a[k][q];
          a[k][p] = cs * akp - sn * akq;
          a[k][q] = sn * akp + cs * akq;
        }
        for (let k = 0; k < 3; k++) {
          const apk = a[p][k], aqk = a[q][k];
          a[p][k] = cs * apk - sn * aqk;
          a[q][k] = sn * apk + cs * aqk;
        }
        for (let k = 0; k < 3; k++) {
          const vkp = V[k][p], vkq = V[k][q];
          V[k][p] = cs * vkp - sn * vkq;
          V[k][q] = sn * vkp + cs * vkq;
        }
      }
  }
  const order = [0, 1, 2].sort((i, j) => a[j][j] - a[i][i]);
  return { center: c, axes: order.map((i) => [V[0][i], V[1][i], V[2][i]]), variances: order.map((i) => a[i][i] / (pos.length / 3)) };
}

/**
 * Trimmed ICP fitting T so that T(src) lies on dst.
 *   mode "forward": every source point is matched to its nearest target point (src ⊂ dst);
 *   mode "reverse": every target point is matched to its nearest moved source point, so a complete
 *                   model can be fitted onto a partial target (dst ⊂ src);
 *   kind "similarity" (default) or "rigid" (s kept).
 * Returns { transform, rms } with rms measured in the fitting direction over the kept pairs.
 */
export function icp(src, dst, init, { mode = "forward", trim = 0.85, iterations = 50, kind = "similarity", samples = 2000 } = {}) {
  const S = subsample(src, samples);
  const D = subsample(dst, samples * 2);
  const dstTree = new KDTree(D);
  let X = init;
  let rms = Infinity;
  for (let it = 0; it < iterations; it++) {
    const moved = transform(S, X);
    const pairs = [];
    if (mode === "forward") {
      for (let i = 0; i < moved.length; i += 3) {
        const [j, d] = dstTree.nearest(moved[i], moved[i + 1], moved[i + 2]);
        pairs.push([i, j * 3, d, 0]);
      }
    } else {
      const tree = new KDTree(moved);
      const Dq = subsample(D, samples);
      for (let i = 0; i < Dq.length; i += 3) {
        const [j, d] = tree.nearest(Dq[i], Dq[i + 1], Dq[i + 2]);
        pairs.push([j * 3, i, d, 1]);
      }
      var DqRef = Dq;
    }
    pairs.sort((a, b) => a[2] - b[2]);
    const keep = pairs.slice(0, Math.max(3, Math.floor(pairs.length * trim)));
    const A = new Float32Array(keep.length * 3);
    const B = new Float32Array(keep.length * 3);
    let sum = 0;
    keep.forEach(([i, j, d, rev], k) => {
      for (let a = 0; a < 3; a++) {
        A[k * 3 + a] = moved[i + a];
        B[k * 3 + a] = rev ? DqRef[j + a] : D[j + a];
      }
      sum += d;
    });
    rms = Math.sqrt(sum / keep.length);
    let step = fitSimilarity(A, B);
    if (kind === "rigid") {
      // Re-solve translation with s = 1.
      const ca = centroid(A), cb = centroid(B);
      const Rc = [0, 1, 2].map((r) => step.R[r][0] * ca[0] + step.R[r][1] * ca[1] + step.R[r][2] * ca[2]);
      step = { s: 1, R: step.R, t: [0, 1, 2].map((r) => cb[r] - Rc[r]) };
    }
    X = compose(step, X);
    if (Math.abs(step.s - 1) + Math.hypot(...step.t) < 1e-7) break;
  }
  return { transform: X, rms };
}

/** Nearest-point distance from each point of `pts` to the cloud in `tree` (metres). */
export function distances(pts, tree) {
  const out = new Float32Array(pts.length / 3);
  for (let i = 0; i < out.length; i++) out[i] = Math.sqrt(tree.nearest(pts[i * 3], pts[i * 3 + 1], pts[i * 3 + 2])[1]);
  return out;
}
