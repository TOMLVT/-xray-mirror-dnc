import type { RawLandmark } from "./bodyMath";

/** Body segmentation mask, already downsampled (values 0..1, row-major). */
import type { CoverCrop } from "../tracking/cover";

export interface BodyMask {
  data: Float32Array;
  width: number;
  height: number;
}

export interface BodyInput {
  lms: readonly RawLandmark[] | null;
  mask?: BodyMask | null;
  /** Preferred silhouette for torso-width measurement (Image Segmenter, else pose mask). */
  torsoMask?: BodyMask | null;
}

/**
 * Shrink a full-size mask to at most `maxWidth` columns (nearest sample),
 * optionally restricted to the normalized `crop` visible under object-fit: cover.
 * Reuses `out` when its dimensions match.
 */
export function downsampleMask(
  src: ArrayLike<number>,
  width: number,
  height: number,
  maxWidth = 192,
  out?: BodyMask,
  crop: CoverCrop | null = null,
): BodyMask {
  const x0 = crop ? Math.max(0, Math.min(width - 1, Math.floor(crop.x0 * width))) : 0;
  const x1 = crop ? Math.max(x0 + 1, Math.min(width, Math.ceil(crop.x1 * width))) : width;
  const y0 = crop ? Math.max(0, Math.min(height - 1, Math.floor(crop.y0 * height))) : 0;
  const y1 = crop ? Math.max(y0 + 1, Math.min(height, Math.ceil(crop.y1 * height))) : height;
  const cw = x1 - x0;
  const ch = y1 - y0;
  const step = Math.max(1, Math.ceil(cw / maxWidth));
  const w = Math.max(1, Math.floor(cw / step));
  const h = Math.max(1, Math.floor(ch / step));
  const data = out && out.data.length === w * h ? out.data : new Float32Array(w * h);
  for (let y = 0; y < h; y++) {
    const row = (y0 + y * step) * width + x0;
    for (let x = 0; x < w; x++) data[y * w + x] = src[row + x * step];
  }
  return { data, width: w, height: h };
}
