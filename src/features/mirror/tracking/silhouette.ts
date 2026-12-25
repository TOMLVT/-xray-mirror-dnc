import type { MaskLike } from "@/types/common.types";
import { TORSO_REF_NORM } from "@/constants/organs";

/**
 * Silhouette-based torso width measurement from the live person-segmentation
 * mask (Pose Landmarker or Image Segmenter). Widths come from the central
 * contiguous person span on each scan row, so a full-body reference organ
 * layout can adapt to the person's actual torso instead of relying only on the
 * shoulder landmark distance.
 *
 * All point coordinates are normalized stage coordinates: x 0..1 left→right,
 * y 0..1 top→bottom (the same space as `downsampleMask`).
 */

export interface TorsoNormPoint {
  x: number;
  y: number;
}

export interface TorsoNormLandmarks {
  shoulderLeft: TorsoNormPoint;
  shoulderRight: TorsoNormPoint;
  hipLeft?: TorsoNormPoint | null;
  hipRight?: TorsoNormPoint | null;
}

export interface TorsoWidthMeasure {
  /** Central silhouette width at the chest, as a fraction of stage width; null when unmeasured. */
  chest: number | null;
  /** Central silhouette width at the waist/abdomen, as a fraction of stage width. */
  waist: number | null;
  /** Width of the shoulder-landmark span (fraction of stage width), useful for context. */
  shoulderSpan: number;
}

const CHEST_BAND: readonly [number, number] = [0.16, 0.46];
const WAIST_BAND: readonly [number, number] = [0.56, 0.86];
const MASK_THRESHOLD = 0.25;

function clampIndex(value: number, limit: number): number {
  return Math.min(limit - 1, Math.max(0, Math.round(value)));
}

function median(values: number[]): number | null {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = sorted.length >> 1;
  return sorted.length % 2 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2;
}

/** Width of the contiguous person run that contains the centre column of one mask row. */
function rowCentralSpan(mask: MaskLike, y: number, centreX: number): number | null {
  const row = clampIndex(y, mask.height) * mask.width;
  const cx = clampIndex(centreX, mask.width);
  const occupied = (x: number) => (mask.data[row + x] ?? 0) > MASK_THRESHOLD;
  if (!occupied(cx)) return null;
  let left = cx;
  let right = cx;
  while (left > 0 && occupied(left - 1)) left--;
  while (right < mask.width - 1 && occupied(right + 1)) right++;
  return (right - left + 1) / mask.width;
}

function bandWidth(
  mask: MaskLike,
  centreX: number,
  topY: number,
  bottomY: number,
  band: readonly [number, number],
): number | null {
  const span = bottomY - topY;
  if (!(span > 0)) return null;
  const rows: number[] = [];
  for (let i = 0; i < 12; i++) {
    const t = band[0] + ((band[1] - band[0]) * (i + 0.5)) / 12;
    const width = rowCentralSpan(mask, (topY + span * t) * (mask.height - 1), centreX * (mask.width - 1));
    if (width !== null) rows.push(width);
  }
  return median(rows);
}

/**
 * Measure chest/waist silhouette width between the shoulder and hip lines.
 * `aspect` is stage width / height, used to keep the shoulder-width fallback
 * torso length physically proportional in non-square stages.
 */
export function measureTorsoWidth(
  mask: MaskLike | null | undefined,
  points: TorsoNormLandmarks,
  aspect = 1,
): TorsoWidthMeasure {
  const sl = points.shoulderLeft;
  const sr = points.shoulderRight;
  const shoulderSpan = Math.abs(sl.x - sr.x);
  const shoulderMidY = (sl.y + sr.y) / 2;
  const centreX = (sl.x + sr.x) / 2;
  if (!mask || mask.width <= 1 || mask.height <= 1 || mask.data.length < mask.width * mask.height || !(shoulderSpan > 0.01)) {
    return { chest: null, waist: null, shoulderSpan };
  }
  const validHips =
    points.hipLeft &&
    points.hipRight &&
    Number.isFinite(points.hipLeft.y) &&
    Number.isFinite(points.hipRight.y);
  const fallbackTorsoNorm = shoulderSpan * Math.max(0.5, aspect) * (TORSO_REF_NORM.lengthCm / (TORSO_REF_NORM.halfWidthCm * 2));
  const bottomY = validHips ? (points.hipLeft!.y + points.hipRight!.y) / 2 : shoulderMidY + fallbackTorsoNorm;
  return {
    chest: bandWidth(mask, centreX, shoulderMidY, bottomY, CHEST_BAND),
    waist: bandWidth(mask, centreX, shoulderMidY, bottomY, WAIST_BAND),
    shoulderSpan,
  };
}
