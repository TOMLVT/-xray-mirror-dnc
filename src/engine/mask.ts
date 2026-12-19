import type { RawLandmark } from "./bodyMath";

/** Body segmentation mask, already downsampled (values 0..1, row-major). */
export interface BodyMask {
  data: Float32Array;
  width: number;
  height: number;
}

export interface BodyInput {
  lms: readonly RawLandmark[] | null;
  mask?: BodyMask | null;
}

/** Shrink a full-size mask to at most `maxWidth` columns (nearest sample), reusing `out` when it fits. */
export function downsampleMask(src: ArrayLike<number>, width: number, height: number, maxWidth = 192, out?: BodyMask): BodyMask {
  const step = Math.max(1, Math.ceil(width / maxWidth));
  const w = Math.max(1, Math.floor(width / step));
  const h = Math.max(1, Math.floor(height / step));
  const data = out && out.data.length === w * h ? out.data : new Float32Array(w * h);
  for (let y = 0; y < h; y++) {
    const row = y * step * width;
    for (let x = 0; x < w; x++) data[y * w + x] = src[row + x * step];
  }
  return { data, width: w, height: h };
}
