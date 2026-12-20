/**
 * Normalized source-image region that stays visible under CSS `object-fit: cover`.
 * Coordinates are fractions in [0, 1] of the source image (x right, y down).
 */
export interface CoverCrop {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

export interface NormalizedPoint {
  x: number;
  y: number;
  z?: number;
}

const FULL: CoverCrop = { x0: 0, y0: 0, x1: 1, y1: 1 };

/** Visible source region when a source aspect ratio is cover-fitted into a pane. */
export function coverCrop(sourceWidth: number, sourceHeight: number, paneWidth: number, paneHeight: number): CoverCrop {
  if (!(sourceWidth > 0 && sourceHeight > 0 && paneWidth > 0 && paneHeight > 0)) return FULL;
  const sourceAspect = sourceWidth / sourceHeight;
  const paneAspect = paneWidth / paneHeight;
  if (Math.abs(sourceAspect - paneAspect) < 1e-9) return FULL;
  if (sourceAspect > paneAspect) {
    // Source is wider: the sides are cropped, full height stays visible.
    const visible = paneAspect / sourceAspect;
    const inset = (1 - visible) / 2;
    return { x0: inset, y0: 0, x1: 1 - inset, y1: 1 };
  }
  // Source is taller: the top and bottom are cropped, full width stays visible.
  const visible = sourceAspect / paneAspect;
  const inset = (1 - visible) / 2;
  return { x0: 0, y0: inset, x1: 1, y1: 1 - inset };
}

export function cropWidth(crop: CoverCrop): number {
  return Math.max(1e-6, crop.x1 - crop.x0);
}

export function cropHeight(crop: CoverCrop): number {
  return Math.max(1e-6, crop.y1 - crop.y0);
}

/** Map a normalized source landmark to the visible cover pane. */
export function mapCoverPoint<T extends NormalizedPoint>(point: T, crop: CoverCrop): T {
  const sx = cropWidth(crop);
  const sy = cropHeight(crop);
  const out: T = { ...point, x: (point.x - crop.x0) / sx, y: (point.y - crop.y0) / sy };
  if (point.z !== undefined) out.z = point.z / sx;
  return out;
}

/**
 * Map landmarks in place to the visible cover pane. Tracker results are fresh
 * arrays per frame, so this avoids allocating hundreds of objects per frame.
 */
export function applyCoverToLandmarks<T extends NormalizedPoint>(points: readonly T[] | null | undefined, crop: CoverCrop): void {
  if (!points) return;
  const sx = cropWidth(crop);
  const sy = cropHeight(crop);
  for (const point of points) {
    point.x = (point.x - crop.x0) / sx;
    point.y = (point.y - crop.y0) / sy;
    if (point.z !== undefined) point.z /= sx;
  }
}
