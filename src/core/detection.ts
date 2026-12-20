/**
 * Heuristic structure detection confidence for the body skeleton, following the
 * X-ray Cam training blueprint:
 *
 *   S = w_vis * S_vis + w_reproj * S_reproj + w_anat * S_anat
 *
 * - S_vis:     landmark visibility (how confidently the pose tracker sees the anchors).
 * - S_reproj:  silhouette consistency — projected joints must fall inside the live
 *              person-segmentation mask; null when no mask is available.
 * - S_anat:    anatomical plausibility of the tracked joints (angle ranges).
 *
 * Missing terms are dropped and the remaining weights are renormalised. This is a
 * display/quality heuristic, not a clinical accuracy or detection guarantee.
 */

export interface MaskLike {
  data: ArrayLike<number>;
  width: number;
  height: number;
}

export interface DetectionWeights {
  visibility: number;
  reprojection: number;
  anatomical: number;
}

export interface DetectionParts {
  visibility: number;
  reprojection: number | null;
  anatomical: number;
}

export interface DetectionResult extends DetectionParts {
  score: number;
}

export const DEFAULT_DETECTION_WEIGHTS: Readonly<DetectionWeights> = Object.freeze({
  visibility: 0.45,
  reprojection: 0.35,
  anatomical: 0.2,
});

const clamp01 = (value: number): number => Math.min(1, Math.max(0, Number.isFinite(value) ? value : 0));

export function detectionScore(parts: DetectionParts, weights: DetectionWeights = DEFAULT_DETECTION_WEIGHTS): number {
  const visibility = clamp01(parts.visibility);
  const anatomical = clamp01(parts.anatomical);
  const reprojection = parts.reprojection === null ? null : clamp01(parts.reprojection);
  let sum = 0;
  let used = 0;
  if (weights.visibility > 0) {
    sum += weights.visibility * visibility;
    used += weights.visibility;
  }
  if (reprojection !== null && weights.reprojection > 0) {
    sum += weights.reprojection * reprojection;
    used += weights.reprojection;
  }
  if (weights.anatomical > 0) {
    sum += weights.anatomical * anatomical;
    used += weights.anatomical;
  }
  return used > 0 ? clamp01(sum / used) : 0;
}

/**
 * Fraction of normalized stage points (x right, y DOWN, 0..1 of the cropped stage)
 * that land inside the person segmentation mask. Returns null for an empty mask.
 */
export function silhouetteFit(points: readonly { x: number; y: number }[], mask: MaskLike | null | undefined): number | null {
  if (!mask || mask.width <= 1 || mask.height <= 1 || mask.data.length < mask.width * mask.height || !points.length) {
    return null;
  }
  let inside = 0;
  let total = 0;
  for (const p of points) {
    if (!Number.isFinite(p.x) || !Number.isFinite(p.y)) continue;
    if (p.x < -0.05 || p.x > 1.05 || p.y < -0.05 || p.y > 1.05) continue;
    const x = Math.min(mask.width - 1, Math.max(0, Math.round(p.x * (mask.width - 1))));
    const y = Math.min(mask.height - 1, Math.max(0, Math.round(p.y * (mask.height - 1))));
    const alpha = mask.data[y * mask.width + x] ?? 0;
    total++;
    if (alpha > 0.25) inside++;
  }
  return total ? inside / total : null;
}

/**
 * Joint-angle plausibility in [0, 1]. Normal daily ranges (elbows/knees roughly
 * 10..180°) score 1; extreme hyperextension or fully collapsed joints lower it.
 */
export function jointPlausibility(angles: readonly (number | null | undefined)[]): number {
  const valid = angles.filter((a): a is number => typeof a === "number" && Number.isFinite(a));
  if (!valid.length) return 0.5;
  let total = 0;
  for (const raw of valid) {
    const a = Math.max(0, Math.min(190, raw));
    const low = Math.min(1, Math.max(0, (a - 2) / 8));
    const high = Math.min(1, Math.max(0, (190 - a) / 10));
    total += Math.min(low, high);
  }
  return total / valid.length;
}

/** Complete score for the body skeleton from its visibility, landmarks and optional mask. */
export function bodyDetection(params: {
  visibility: number;
  points: readonly { x: number; y: number }[];
  mask?: MaskLike | null;
  angles: readonly (number | null | undefined)[];
}): DetectionResult {
  const visibility = clamp01(params.visibility);
  const reprojection = silhouetteFit(params.points, params.mask);
  const anatomical = jointPlausibility(params.angles);
  return {
    visibility,
    reprojection,
    anatomical,
    score: detectionScore({ visibility, reprojection, anatomical }),
  };
}
