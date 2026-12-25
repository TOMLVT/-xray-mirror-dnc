/**
 * Pure math for full-body tracking: landmark smoothing, depth repair from
 * bone-length priors, head pose from a handful of points, posture angles.
 * No Three.js and no DOM here, so every piece is unit-tested directly.
 */

export type P3 = [number, number, number];

/** MediaPipe Pose Landmarker (BlazePose, 33 points). "Left" is the subject's own left. */
export const POSE = {
  nose: 0,
  leftEyeInner: 1,
  leftEye: 2,
  leftEyeOuter: 3,
  rightEyeInner: 4,
  rightEye: 5,
  rightEyeOuter: 6,
  leftEar: 7,
  rightEar: 8,
  mouthLeft: 9,
  mouthRight: 10,
  leftShoulder: 11,
  rightShoulder: 12,
  leftElbow: 13,
  rightElbow: 14,
  leftWrist: 15,
  rightWrist: 16,
  leftPinky: 17,
  rightPinky: 18,
  leftIndex: 19,
  rightIndex: 20,
  leftThumb: 21,
  rightThumb: 22,
  leftHip: 23,
  rightHip: 24,
  leftKnee: 25,
  rightKnee: 26,
  leftAnkle: 27,
  rightAnkle: 28,
  leftHeel: 29,
  rightHeel: 30,
  leftFootIndex: 31,
  rightFootIndex: 32,
} as const;

export const POSE_COUNT = 33;

/** Skeleton lines for the tracking-data overlay. */
export const POSE_CONNECTIONS: readonly (readonly [number, number])[] = [
  [11, 12], [11, 13], [13, 15], [12, 14], [14, 16],
  [15, 17], [15, 19], [15, 21], [17, 19], [16, 18], [16, 20], [16, 22], [18, 20],
  [11, 23], [12, 24], [23, 24],
  [23, 25], [25, 27], [27, 29], [29, 31], [27, 31],
  [24, 26], [26, 28], [28, 30], [30, 32], [28, 32],
  [0, 2], [0, 5], [2, 7], [5, 8], [9, 10],
];

// Reference adult (cm). Landmark spacing as the pose model places it, not bony landmarks.
export const REF = {
  shoulderWidth: 38,
  hipWidth: 20,
  torso: 50,
  upperArm: 30,
  forearm: 25,
  thigh: 43,
  shin: 40,
  foot: 22,
} as const;

// ------------------------------ One Euro filter ------------------------------

function alpha(cutoff: number, dt: number): number {
  const tau = 1 / (2 * Math.PI * cutoff);
  return 1 / (1 + tau / dt);
}

/**
 * One Euro filter (Casiez et al., CHI 2012): heavy smoothing when still,
 * little lag when moving fast. The same filter MediaPipe uses for landmarks.
 */
export class OneEuro {
  private x: number | null = null;
  private dx = 0;
  private t = 0;

  constructor(
    public minCutoff = 1,
    public beta = 0,
    public dCutoff = 1,
  ) {}

  reset(): void {
    this.x = null;
    this.dx = 0;
  }

  /** `tSec` in seconds; `scale` divides the speed so the filter is size-invariant. */
  filter(value: number, tSec: number, scale = 1): number {
    if (this.x === null) {
      this.x = value;
      this.t = tSec;
      return value;
    }
    if (tSec <= this.t) return this.x;
    const dt = Math.min(0.5, tSec - this.t);
    this.t = tSec;
    const rawDx = (value - this.x) / dt;
    this.dx += alpha(this.dCutoff, dt) * (rawDx - this.dx);
    const cutoff = this.minCutoff + this.beta * Math.abs(this.dx / (scale || 1));
    this.x += alpha(cutoff, dt) * (value - this.x);
    return this.x;
  }
}

export interface RawLandmark {
  x: number;
  y: number;
  z?: number;
  visibility?: number;
  presence?: number;
}

export interface SmoothedLandmarks {
  /** Pixel space: x right, y UP (Three.js ortho), z toward the camera. */
  pts: P3[];
  visible: boolean[];
  /** Raw tracker visibility after smoothing, 0..1. */
  vis: number[];
}

/**
 * Smooths 33 pose landmarks in stage pixels with a size-aware One Euro filter,
 * and gates each point with hysteresis so bones do not flicker at the edge of
 * visibility or the edge of the picture.
 */
export class PoseSmoother {
  private readonly fx: OneEuro[] = [];
  private readonly fy: OneEuro[] = [];
  private readonly fz: OneEuro[] = [];
  private readonly on: boolean[] = [];
  private readonly vis: number[] = [];

  private readonly seen: boolean[] = [];

  constructor(count = POSE_COUNT, minCutoff = 0.35, beta = 18) {
    for (let i = 0; i < count; i++) {
      this.fx.push(new OneEuro(minCutoff, beta, 1));
      this.fy.push(new OneEuro(minCutoff, beta, 1));
      this.fz.push(new OneEuro(minCutoff * 0.6, beta, 1));
      this.on.push(false);
      this.vis.push(0);
      this.seen.push(false);
    }
  }

  reset(): void {
    for (let i = 0; i < this.fx.length; i++) {
      this.fx[i].reset();
      this.fy[i].reset();
      this.fz[i].reset();
      this.on[i] = false;
      this.vis[i] = 0;
      this.seen[i] = false;
    }
  }

  update(lms: readonly RawLandmark[], tSec: number, W: number, H: number): SmoothedLandmarks {
    // Body size in pixels makes the speed term scale-free (near or far from the camera).
    const sh = lms[POSE.leftShoulder] && lms[POSE.rightShoulder]
      ? Math.hypot((lms[11].x - lms[12].x) * W, (lms[11].y - lms[12].y) * H)
      : W * 0.25;
    const scale = Math.max(20, sh);
    const pts: P3[] = [];
    const visible: boolean[] = [];
    for (let i = 0; i < this.fx.length; i++) {
      const p = lms[i];
      if (!p) {
        pts.push([0, 0, 0]);
        visible.push(false);
        this.on[i] = false;
        continue;
      }
      const v = Math.min(p.visibility ?? 1, p.presence ?? 1);
      if (this.seen[i]) this.vis[i] += (v - this.vis[i]) * 0.5;
      else this.vis[i] = v;
      this.seen[i] = true;
      const inside = p.x > -0.03 && p.x < 1.03 && p.y > -0.03 && p.y < 1.03;
      if (this.on[i]) this.on[i] = this.vis[i] > 0.35 && inside;
      else this.on[i] = this.vis[i] > 0.6 && inside;
      const x = this.fx[i].filter(p.x * W, tSec, scale);
      const y = this.fy[i].filter((1 - p.y) * H, tSec, scale);
      const z = this.fz[i].filter(-(p.z ?? 0) * W, tSec, scale);
      pts.push([x, y, z]);
      visible.push(this.on[i]);
    }
    return { pts, visible, vis: this.vis.slice() };
  }
}

// ------------------------------ depth from bone lengths ------------------------------

export interface Segment {
  a: number;
  b: number;
  /** Reference length / body-size unit, and the plausible range of that ratio. */
  ratio: number;
  min: number;
  max: number;
}

const seg = (a: number, b: number, len: number, lo = 0.75, hi = 1.3): Segment => ({
  a,
  b,
  ratio: len / REF.shoulderWidth,
  min: (len * lo) / REF.shoulderWidth,
  max: (len * hi) / REF.shoulderWidth,
});

/** Limb chains, parent before child, so a corrected joint feeds the next bone. */
export const LIMB_SEGMENTS: readonly Segment[] = [
  seg(POSE.leftShoulder, POSE.leftElbow, REF.upperArm),
  seg(POSE.leftElbow, POSE.leftWrist, REF.forearm),
  seg(POSE.rightShoulder, POSE.rightElbow, REF.upperArm),
  seg(POSE.rightElbow, POSE.rightWrist, REF.forearm),
  seg(POSE.leftHip, POSE.leftKnee, REF.thigh),
  seg(POSE.leftKnee, POSE.leftAnkle, REF.shin),
  seg(POSE.rightHip, POSE.rightKnee, REF.thigh),
  seg(POSE.rightKnee, POSE.rightAnkle, REF.shin),
];

/** Body-size unit in pixels that survives turning (shoulders shrink) and bending (torso shrinks). */
export function bodyUnit(pts: readonly P3[], visible: readonly boolean[]): number | null {
  const L = POSE.leftShoulder;
  const R = POSE.rightShoulder;
  if (!visible[L] || !visible[R]) return null;
  const sw = Math.hypot(pts[L][0] - pts[R][0], pts[L][1] - pts[R][1]);
  let unit = sw;
  if (visible[POSE.leftHip] && visible[POSE.rightHip]) {
    const mx = (pts[L][0] + pts[R][0]) / 2 - (pts[23][0] + pts[24][0]) / 2;
    const my = (pts[L][1] + pts[R][1]) / 2 - (pts[23][1] + pts[24][1]) / 2;
    unit = Math.max(sw, Math.hypot(mx, my) * (REF.shoulderWidth / REF.torso));
  }
  return unit > 1 ? unit : null;
}

/**
 * Monocular depth from the tracker is noisy. A bone has a fixed length, so once
 * its full (front-on) length is known, the depth step between its two joints
 * follows from how short it looks: dz = ±sqrt(L² − d²). The sign comes from the
 * tracker. Lengths are learned as a slowly decaying maximum of the projected
 * length, kept inside anthropometric bounds.
 */
export class DepthFromLength {
  readonly ratios: number[];

  constructor(private readonly segments: readonly Segment[] = LIMB_SEGMENTS, private readonly decay = 0.996) {
    this.ratios = segments.map((s) => s.ratio);
  }

  apply(pts: P3[], visible: readonly boolean[], unit: number, blend = 0.65): void {
    this.segments.forEach((s, i) => {
      if (!visible[s.a] || !visible[s.b]) return;
      const a = pts[s.a];
      const b = pts[s.b];
      const d2 = Math.hypot(b[0] - a[0], b[1] - a[1]);
      const k = Math.min(s.max, Math.max(s.min, Math.max(this.ratios[i] * this.decay, d2 / unit)));
      this.ratios[i] = k;
      const L = k * unit;
      const rawDz = b[2] - a[2];
      const mag = Math.sqrt(Math.max(0, L * L - d2 * d2));
      // When the tracker is unsure of the sign (tiny raw step), lean on the raw value.
      const conf = Math.min(1, Math.abs(rawDz) / (0.1 * L + 1e-6));
      const est = Math.sign(rawDz || 1) * mag;
      const dz = rawDz + (est - rawDz) * blend * conf;
      b[2] = a[2] + dz;
    });
  }
}

// ------------------------------ similarity fit (Horn 1987) ------------------------------

export interface Similarity {
  scale: number;
  /** Row-major 3×3 rotation. */
  R: number[];
  t: P3;
  rms: number;
}

function jacobiEigen4(A: number[][]): { values: number[]; vectors: number[][] } {
  const n = 4;
  const a = A.map((r) => r.slice());
  const v = [
    [1, 0, 0, 0],
    [0, 1, 0, 0],
    [0, 0, 1, 0],
    [0, 0, 0, 1],
  ];
  for (let sweep = 0; sweep < 60; sweep++) {
    let off = 0;
    for (let p = 0; p < n; p++) for (let q = p + 1; q < n; q++) off += a[p][q] * a[p][q];
    if (off < 1e-18) break;
    for (let p = 0; p < n; p++) {
      for (let q = p + 1; q < n; q++) {
        if (Math.abs(a[p][q]) < 1e-15) continue;
        const theta = (a[q][q] - a[p][p]) / (2 * a[p][q]);
        const t = Math.sign(theta || 1) / (Math.abs(theta) + Math.sqrt(theta * theta + 1));
        const c = 1 / Math.sqrt(t * t + 1);
        const s = t * c;
        for (let k = 0; k < n; k++) {
          const akp = a[k][p];
          const akq = a[k][q];
          a[k][p] = c * akp - s * akq;
          a[k][q] = s * akp + c * akq;
        }
        for (let k = 0; k < n; k++) {
          const apk = a[p][k];
          const aqk = a[q][k];
          a[p][k] = c * apk - s * aqk;
          a[q][k] = s * apk + c * aqk;
        }
        for (let k = 0; k < n; k++) {
          const vkp = v[k][p];
          const vkq = v[k][q];
          v[k][p] = c * vkp - s * vkq;
          v[k][q] = s * vkp + c * vkq;
        }
      }
    }
  }
  return { values: [a[0][0], a[1][1], a[2][2], a[3][3]], vectors: v };
}

/**
 * Best similarity transform dst ≈ s·R·src + t (weighted least squares),
 * via Horn's closed-form unit-quaternion solution. Needs ≥ 3 non-collinear points.
 */
export function fitSimilarity(src: readonly P3[], dst: readonly P3[], weights?: readonly number[]): Similarity | null {
  const n = Math.min(src.length, dst.length);
  if (n < 3) return null;
  let W = 0;
  const cs: P3 = [0, 0, 0];
  const cd: P3 = [0, 0, 0];
  for (let i = 0; i < n; i++) {
    const w = weights?.[i] ?? 1;
    W += w;
    for (let k = 0; k < 3; k++) {
      cs[k] += w * src[i][k];
      cd[k] += w * dst[i][k];
    }
  }
  if (W <= 0) return null;
  for (let k = 0; k < 3; k++) {
    cs[k] /= W;
    cd[k] /= W;
  }
  const S = [0, 0, 0, 0, 0, 0, 0, 0, 0];
  let ss = 0;
  let sd = 0;
  for (let i = 0; i < n; i++) {
    const w = weights?.[i] ?? 1;
    const a = [src[i][0] - cs[0], src[i][1] - cs[1], src[i][2] - cs[2]];
    const b = [dst[i][0] - cd[0], dst[i][1] - cd[1], dst[i][2] - cd[2]];
    ss += w * (a[0] * a[0] + a[1] * a[1] + a[2] * a[2]);
    sd += w * (b[0] * b[0] + b[1] * b[1] + b[2] * b[2]);
    for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) S[r * 3 + c] += w * a[r] * b[c];
  }
  if (ss < 1e-12) return null;
  const [Sxx, Sxy, Sxz, Syx, Syy, Syz, Szx, Szy, Szz] = S;
  const N = [
    [Sxx + Syy + Szz, Syz - Szy, Szx - Sxz, Sxy - Syx],
    [Syz - Szy, Sxx - Syy - Szz, Sxy + Syx, Szx + Sxz],
    [Szx - Sxz, Sxy + Syx, -Sxx + Syy - Szz, Syz + Szy],
    [Sxy - Syx, Szx + Sxz, Syz + Szy, -Sxx - Syy + Szz],
  ];
  const { values, vectors } = jacobiEigen4(N);
  let best = 0;
  for (let i = 1; i < 4; i++) if (values[i] > values[best]) best = i;
  const [qw, qx, qy, qz] = [vectors[0][best], vectors[1][best], vectors[2][best], vectors[3][best]];
  const R = [
    1 - 2 * (qy * qy + qz * qz), 2 * (qx * qy - qz * qw), 2 * (qx * qz + qy * qw),
    2 * (qx * qy + qz * qw), 1 - 2 * (qx * qx + qz * qz), 2 * (qy * qz - qx * qw),
    2 * (qx * qz - qy * qw), 2 * (qy * qz + qx * qw), 1 - 2 * (qx * qx + qy * qy),
  ];
  const scale = Math.sqrt(sd / ss); // symmetric scale estimate (Horn §2.C), robust to which side is noisier
  const t: P3 = [0, 0, 0];
  for (let r = 0; r < 3; r++) {
    t[r] = cd[r] - scale * (R[r * 3] * cs[0] + R[r * 3 + 1] * cs[1] + R[r * 3 + 2] * cs[2]);
  }
  let err = 0;
  for (let i = 0; i < n; i++) {
    const w = weights?.[i] ?? 1;
    for (let r = 0; r < 3; r++) {
      const p = scale * (R[r * 3] * src[i][0] + R[r * 3 + 1] * src[i][1] + R[r * 3 + 2] * src[i][2]) + t[r];
      err += w * (p - dst[i][r]) ** 2;
    }
  }
  return { scale, R, t, rms: Math.sqrt(err / W) };
}

/**
 * Head-local positions (cm, +x = subject's left, +y up, +z out of the face) of
 * the pose face points, matched to the face-mesh canonical points in meta.fit.
 */
export const HEAD_POSE_POINTS: readonly (readonly [number, P3])[] = [
  [POSE.nose, [0, -1.127, 7.476]],
  [POSE.leftEyeInner, [1.856, 2.585, 3.758]],
  [POSE.rightEyeInner, [-1.856, 2.585, 3.758]],
  [POSE.leftEyeOuter, [4.446, 2.664, 3.173]],
  [POSE.rightEyeOuter, [-4.446, 2.664, 3.173]],
  [POSE.mouthLeft, [2.456, -4.343, 4.284]],
  [POSE.mouthRight, [-2.456, -4.343, 4.284]],
  [POSE.leftEar, [7.4, 0.6, -3.6]],
  [POSE.rightEar, [-7.4, 0.6, -3.6]],
];

// ------------------------------ posture ------------------------------

export function angleDeg(a: P3, b: P3, c: P3): number {
  const u = [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
  const v = [c[0] - b[0], c[1] - b[1], c[2] - b[2]];
  const nu = Math.hypot(u[0], u[1], u[2]);
  const nv = Math.hypot(v[0], v[1], v[2]);
  if (nu < 1e-9 || nv < 1e-9) return 180;
  const cos = (u[0] * v[0] + u[1] * v[1] + u[2] * v[2]) / (nu * nv);
  return (Math.acos(Math.max(-1, Math.min(1, cos))) * 180) / Math.PI;
}

export type Coverage = "none" | "head" | "upper" | "torso" | "full";

export function bodyCoverage(visible: readonly boolean[]): Coverage {
  const both = (a: number, b: number) => visible[a] && visible[b];
  if (!both(POSE.leftShoulder, POSE.rightShoulder)) {
    return visible[POSE.nose] ? "head" : "none";
  }
  if (!both(POSE.leftHip, POSE.rightHip)) return "upper";
  if (visible[POSE.leftAnkle] || visible[POSE.rightAnkle]) return "full";
  return "torso";
}
