/**
 * Rigid landmark registration and target-registration error (TRE) for
 * patient-specific anatomy (Level C of the X-MIRRO blueprint).
 *
 * All coordinates are millimetres: scan landmarks are in DICOM LPS, target
 * landmarks are in the X-Ray Mirror body chest frame (+x subject's left,
 * +y up, +z anterior). Matrices are 4x4 row-major arrays mapping a scan point
 * to the body frame. All functions here are pure and unit-testable.
 */

export type Vec3Mm = [number, number, number];

export interface LandmarkPair {
  name: string;
  scan_mm: Vec3Mm;
  body_mm: Vec3Mm;
  role?: "fit" | "check";
}

export interface RigidFit {
  /** Row-major 4x4 matrix mapping scan mm → body mm. */
  matrix: number[];
  fitRmsMm: number;
}

export interface TreResult {
  rmsMm: number;
  maxMm: number;
  errorsMm: number[];
}

export type RegistrationStatus = "not_registered" | "registered_unverified" | "registered";

export type RegistrationReason =
  | "ok"
  | "not_registered"
  | "no_independent_check"
  | "tre_exceeds_threshold";

export interface RegistrationInput {
  status: RegistrationStatus;
  threshold_mm: number;
  transform: { patient_to_body_mm: number[] } | null;
  fit_landmarks: LandmarkPair[];
  check_landmarks: LandmarkPair[];
  fit_rms_mm: number | null;
  tre_mm: number | null;
  tre_max_mm: number | null;
  independent_check: boolean;
  quality_gate: { passed: boolean; threshold_mm: number; reason?: string };
}

export interface RegistrationResolution {
  transform: number[] | null;
  fitRmsMm: number | null;
  treMm: number | null;
  treMaxMm: number | null;
  independentCheck: boolean;
  status: RegistrationStatus;
  gatePassed: boolean;
  thresholdMm: number;
  reason: RegistrationReason;
  /** Where the effective transform came from: manifest matrix or landmarks fitted in the viewer. */
  transformSource: "provided" | "fitted" | "none";
}

const FIT_MIN_POINTS = 3;
const EPS = 1e-9;

export function isFiniteVec3(value: unknown): value is Vec3Mm {
  return (
    Array.isArray(value) &&
    value.length === 3 &&
    value.every((item) => typeof item === "number" && Number.isFinite(item))
  );
}

export function isFiniteMatrix16(value: unknown): value is number[] {
  return (
    Array.isArray(value) &&
    value.length === 16 &&
    value.every((item) => typeof item === "number" && Number.isFinite(item))
  );
}

export function transformPoint(matrix: readonly number[], p: Vec3Mm): Vec3Mm {
  const [x, y, z] = p;
  const w = matrix[12]! * x + matrix[13]! * y + matrix[14]! * z + matrix[15]!;
  const s = Math.abs(w) > EPS ? w : 1;
  return [
    (matrix[0]! * x + matrix[1]! * y + matrix[2]! * z + matrix[3]!) / s,
    (matrix[4]! * x + matrix[5]! * y + matrix[6]! * z + matrix[7]!) / s,
    (matrix[8]! * x + matrix[9]! * y + matrix[10]! * z + matrix[11]!) / s,
  ];
}

export function distanceMm(a: Vec3Mm, b: Vec3Mm): number {
  return Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
}

/**
 * Horn's closed-form absolute orientation (quaternion method) for a proper
 * rigid transform (rotation + translation, no reflection or scaling).
 * Returns null when fewer than 3 finite pairs are supplied.
 */
export function fitRigidTransform(pairs: readonly LandmarkPair[]): RigidFit | null {
  const pts = pairs.filter((p) => isFiniteVec3(p.scan_mm) && isFiniteVec3(p.body_mm));
  if (pts.length < FIT_MIN_POINTS) return null;

  const n = pts.length;
  const xc: Vec3Mm = [0, 0, 0];
  const yc: Vec3Mm = [0, 0, 0];
  for (const p of pts) {
    xc[0] += p.scan_mm[0];
    xc[1] += p.scan_mm[1];
    xc[2] += p.scan_mm[2];
    yc[0] += p.body_mm[0];
    yc[1] += p.body_mm[1];
    yc[2] += p.body_mm[2];
  }
  for (let i = 0; i < 3; i++) {
    xc[i]! /= n;
    yc[i]! /= n;
  }

  // S[a][b] = sum (scan - scanMean)[a] * (body - bodyMean)[b]
  const S = [
    [0, 0, 0],
    [0, 0, 0],
    [0, 0, 0],
  ];
  for (const p of pts) {
    const x = [p.scan_mm[0] - xc[0], p.scan_mm[1] - xc[1], p.scan_mm[2] - xc[2]];
    const y = [p.body_mm[0] - yc[0], p.body_mm[1] - yc[1], p.body_mm[2] - yc[2]];
    for (let a = 0; a < 3; a++) {
      for (let b = 0; b < 3; b++) S[a]![b]! += x[a]! * y[b]!;
    }
  }
  const [Sxx, Sxy, Sxz] = S[0]!;
  const [Syx, Syy, Syz] = S[1]!;
  const [Szx, Szy, Szz] = S[2]!;

  // Symmetric 4x4 Horn matrix whose largest-eigenvalue eigenvector is the quaternion (w, x, y, z).
  const N = [
    [Sxx + Syy + Szz, Syz - Szy, Szx - Sxz, Sxy - Syx],
    [Syz - Szy, Sxx - Syy - Szz, Sxy + Syx, Szx + Sxz],
    [Szx - Sxz, Sxy + Syx, -Sxx + Syy - Szz, Syz + Szy],
    [Sxy - Syx, Szx + Sxz, Syz + Szy, -Sxx - Syy + Szz],
  ];
  const { values, vectors } = symmetricEigen4(N);
  let best = 0;
  for (let i = 1; i < 4; i++) if (values[i]! > values[best]!) best = i;
  let w = vectors[0]![best]!;
  let x = vectors[1]![best]!;
  let y = vectors[2]![best]!;
  let z = vectors[3]![best]!;
  const qn = Math.hypot(w, x, y, z);
  if (!Number.isFinite(qn) || qn < EPS) return null;
  w /= qn;
  x /= qn;
  y /= qn;
  z /= qn;

  const R = [
    [1 - 2 * (y * y + z * z), 2 * (x * y - w * z), 2 * (x * z + w * y)],
    [2 * (x * y + w * z), 1 - 2 * (x * x + z * z), 2 * (y * z - w * x)],
    [2 * (x * z - w * y), 2 * (y * z + w * x), 1 - 2 * (x * x + y * y)],
  ];
  const t: Vec3Mm = [
    yc[0] - (R[0]![0]! * xc[0] + R[0]![1]! * xc[1] + R[0]![2]! * xc[2]),
    yc[1] - (R[1]![0]! * xc[0] + R[1]![1]! * xc[1] + R[1]![2]! * xc[2]),
    yc[2] - (R[2]![0]! * xc[0] + R[2]![1]! * xc[1] + R[2]![2]! * xc[2]),
  ];
  const matrix = [
    R[0]![0]!, R[0]![1]!, R[0]![2]!, t[0]!,
    R[1]![0]!, R[1]![1]!, R[1]![2]!, t[1]!,
    R[2]![0]!, R[2]![1]!, R[2]![2]!, t[2]!,
    0, 0, 0, 1,
  ];
  if (!isFiniteMatrix16(matrix)) return null;

  let sumSq = 0;
  for (const p of pts) {
    sumSq += distanceMm(transformPoint(matrix, p.scan_mm), p.body_mm) ** 2;
  }
  const fitRmsMm = Math.sqrt(sumSq / n);
  return { matrix, fitRmsMm };
}

/** Cyclic Jacobi eigen-decomposition of a real 4x4 symmetric matrix. */
function symmetricEigen4(input: number[][]): { values: number[]; vectors: number[][] } {
  const a = input.map((row) => row.slice());
  const v = [
    [1, 0, 0, 0],
    [0, 1, 0, 0],
    [0, 0, 1, 0],
    [0, 0, 0, 1],
  ];
  for (let sweep = 0; sweep < 60; sweep++) {
    let p = 0;
    let q = 1;
    let maxOff = 0;
    for (let i = 0; i < 4; i++) {
      for (let j = i + 1; j < 4; j++) {
        const off = Math.abs(a[i]![j]!);
        if (off > maxOff) {
          maxOff = off;
          p = i;
          q = j;
        }
      }
    }
    if (maxOff < 1e-12) break;
    const app = a[p]![p]!;
    const aqq = a[q]![q]!;
    const apq = a[p]![q]!;
    const phi = 0.5 * Math.atan2(2 * apq, aqq - app);
    const c = Math.cos(phi);
    const s = Math.sin(phi);
    for (let k = 0; k < 4; k++) {
      const akp = a[k]![p]!;
      const akq = a[k]![q]!;
      a[k]![p] = c * akp - s * akq;
      a[k]![q] = s * akp + c * akq;
    }
    for (let k = 0; k < 4; k++) {
      const apk = a[p]![k]!;
      const aqk = a[q]![k]!;
      a[p]![k] = c * apk - s * aqk;
      a[q]![k] = s * apk + c * aqk;
    }
    for (let k = 0; k < 4; k++) {
      const vkp = v[k]![p]!;
      const vkq = v[k]![q]!;
      v[k]![p] = c * vkp - s * vkq;
      v[k]![q] = s * vkp + c * vkq;
    }
  }
  return { values: [a[0]![0]!, a[1]![1]!, a[2]![2]!, a[3]![3]!], vectors: v };
}

/** Target registration error on independent check landmarks (RMS and max, in mm). */
export function computeTre(matrix: readonly number[], checkPairs: readonly LandmarkPair[]): TreResult | null {
  const pts = checkPairs.filter((p) => isFiniteVec3(p.scan_mm) && isFiniteVec3(p.body_mm));
  if (pts.length === 0) return null;
  const errorsMm = pts.map((p) => distanceMm(transformPoint(matrix, p.scan_mm), p.body_mm));
  const rmsMm = Math.sqrt(errorsMm.reduce((sum, e) => sum + e * e, 0) / errorsMm.length);
  return { rmsMm, maxMm: Math.max(...errorsMm), errorsMm };
}

export function pairKey(p: LandmarkPair): string {
  return `${p.name}|${p.scan_mm.join(",")}|${p.body_mm.join(",")}`;
}

/**
 * A check landmark is independent only if its name is not used for fitting
 * and it does not repeat the same scan/target point pair under another name.
 */
export function independentChecks(
  fit: readonly LandmarkPair[],
  check: readonly LandmarkPair[],
): LandmarkPair[] {
  const fitNames = new Set(fit.map((p) => p.name));
  const fitScan = new Set(fit.map((p) => p.scan_mm.join(",")));
  const fitBody = new Set(fit.map((p) => p.body_mm.join(",")));
  const seen = new Set<string>();
  return check.filter((p) => {
    if (fitNames.has(p.name)) return false;
    if (fitScan.has(p.scan_mm.join(",")) && fitBody.has(p.body_mm.join(","))) return false;
    const key = pairKey(p);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

/** Resolve effective transform, independent TRE and quality gate from a manifest registration block. */
export function resolveRegistration(input: RegistrationInput): RegistrationResolution {
  const thresholdMm =
    Number.isFinite(input.threshold_mm) && input.threshold_mm > 0 ? input.threshold_mm : 15;
  const fit = input.fit_landmarks ?? [];
  const checks = input.check_landmarks ?? [];
  const indep = independentChecks(fit, checks);
  const independentCheck = indep.length > 0;

  let transform: number[] | null = null;
  let transformSource: RegistrationResolution["transformSource"] = "none";
  if (input.transform && isFiniteMatrix16(input.transform.patient_to_body_mm)) {
    transform = input.transform.patient_to_body_mm.slice();
    transformSource = "provided";
  } else {
    const fitted = fitRigidTransform(fit);
    if (fitted) {
      transform = fitted.matrix;
      transformSource = "fitted";
    }
  }

  if (!transform) {
    return {
      transform: null,
      fitRmsMm: null,
      treMm: null,
      treMaxMm: null,
      independentCheck,
      status: "not_registered",
      gatePassed: false,
      thresholdMm,
      reason: "not_registered",
      transformSource: "none",
    };
  }

  let fitSq = 0;
  let fitCount = 0;
  for (const p of fit) {
    if (!isFiniteVec3(p.scan_mm) || !isFiniteVec3(p.body_mm)) continue;
    fitSq += distanceMm(transformPoint(transform, p.scan_mm), p.body_mm) ** 2;
    fitCount++;
  }
  const fitRmsMm = fitCount ? Math.sqrt(fitSq / fitCount) : null;
  const tre = independentCheck ? computeTre(transform, indep) : null;
  const status: RegistrationStatus = independentCheck ? "registered" : "registered_unverified";
  const gatePassed = Boolean(tre && status === "registered" && tre.rmsMm <= thresholdMm);
  const reason: RegistrationReason = !independentCheck
    ? "no_independent_check"
    : gatePassed
      ? "ok"
      : "tre_exceeds_threshold";

  return {
    transform,
    fitRmsMm,
    treMm: tre ? tre.rmsMm : null,
    treMaxMm: tre ? tre.maxMm : null,
    independentCheck,
    status,
    gatePassed,
    thresholdMm,
    reason,
    transformSource,
  };
}
