/** Screen-space zoom and pan of the stage view: content point p is drawn at p * scale + (x, y). */
export interface ViewTransform {
  scale: number;
  x: number;
  y: number;
}

export const VIEW_MIN_SCALE = 1;
export const VIEW_MAX_SCALE = 6;
export const IDENTITY_VIEW: ViewTransform = { scale: 1, x: 0, y: 0 };

/**
 * Keep the content reachable: its edges may move at most to the stage centre,
 * so a little panning is possible even at 1x but the body never leaves the view.
 */
export function clampView(view: ViewTransform, width: number, height: number): ViewTransform {
  const scale = Math.min(VIEW_MAX_SCALE, Math.max(VIEW_MIN_SCALE, view.scale));
  const clampAxis = (v: number, size: number) => Math.min(size / 2, Math.max(size / 2 - size * scale, v));
  return { scale, x: clampAxis(view.x, width), y: clampAxis(view.y, height) };
}

/** Zoom by `factor` keeping the stage point (px, py) fixed under the cursor. */
export function zoomViewAt(
  view: ViewTransform,
  factor: number,
  px: number,
  py: number,
  width: number,
  height: number,
): ViewTransform {
  const scale = Math.min(VIEW_MAX_SCALE, Math.max(VIEW_MIN_SCALE, view.scale * factor));
  const k = scale / view.scale;
  return clampView({ scale, x: px - (px - view.x) * k, y: py - (py - view.y) * k }, width, height);
}

export function panView(view: ViewTransform, dx: number, dy: number, width: number, height: number): ViewTransform {
  return clampView({ scale: view.scale, x: view.x + dx, y: view.y + dy }, width, height);
}

/** Map a stage point back to content (un-zoomed) coordinates. */
export function stageToContent(view: ViewTransform, px: number, py: number): { x: number; y: number } {
  return { x: (px - view.x) / view.scale, y: (py - view.y) / view.scale };
}

export function isIdentityView(view: ViewTransform): boolean {
  return Math.abs(view.scale - 1) < 1e-3 && Math.abs(view.x) < 0.5 && Math.abs(view.y) < 0.5;
}
