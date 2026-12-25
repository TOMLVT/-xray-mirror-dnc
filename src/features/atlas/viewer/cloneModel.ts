/** Pure data model and 3D math for detached structure copies on the 3D stage. No DOM. */

export interface StageClone {
  id: string;
  /** Concept ID in the atlas (e.g. "FMA13114"). */
  concept: string;
  /** World-space position of the clone's bounding centre [x, y, z] in metres. */
  pos: [number, number, number];
  /** Independent 3D rotation (radians) around its own centre. */
  yaw: number;
  pitch: number;
  /** Uniform scale multiplier (1 = true anatomical size). */
  scale: number;
  /** Optional custom card frame [width, height] in world metres (set when user resizes card). */
  cardSize?: [number, number];
}

export const MAX_CLONES = 40;
export const MIN_CLONE_SCALE = 0.25;
export const MAX_CLONE_SCALE = 4;

type Obj = Record<string, unknown>;
const isObj = (x: unknown): x is Obj => typeof x === "object" && x !== null && !Array.isArray(x);
const num = (x: unknown): x is number => typeof x === "number" && Number.isFinite(x);

/** Validate a serialised StageClone read from storage or an imported file. */
export const cloneOk = (x: unknown): x is StageClone =>
  isObj(x) &&
  typeof x.id === "string" &&
  x.id.length > 0 &&
  x.id.length <= 64 &&
  typeof x.concept === "string" &&
  x.concept.length > 0 &&
  x.concept.length <= 200 &&
  Array.isArray(x.pos) &&
  x.pos.length === 3 &&
  x.pos.every(num) &&
  num(x.yaw) &&
  num(x.pitch) &&
  num(x.scale) &&
  x.scale >= MIN_CLONE_SCALE &&
  x.scale <= MAX_CLONE_SCALE &&
  (x.cardSize === undefined ||
    (Array.isArray(x.cardSize) && x.cardSize.length === 2 && x.cardSize.every((v) => num(v) && v > 0 && v < 100)));

/**
 * Build the column-major 4x4 model matrix and inverse eye transform for a clone:
 * w = R_y(yaw) * R_x(pitch) * (scale * (p - center)) + pos
 */
export function buildCloneTransform(
  center: readonly [number, number, number],
  pos: readonly [number, number, number],
  yaw: number,
  pitch: number,
  scale: number,
): { model: Float32Array; localEye: (eye: readonly number[]) => [number, number, number] } {
  const cy = Math.cos(yaw);
  const sy = Math.sin(yaw);
  const cp = Math.cos(pitch);
  const sp = Math.sin(pitch);

  // Rotation matrix R = R_y(yaw) * R_x(pitch)
  const r00 = cy;
  const r10 = 0;
  const r20 = -sy;
  const r01 = sy * sp;
  const r11 = cp;
  const r21 = cy * sp;
  const r02 = sy * cp;
  const r12 = -sp;
  const r22 = cy * cp;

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
