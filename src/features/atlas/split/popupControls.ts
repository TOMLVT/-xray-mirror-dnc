/** Pure camera, gesture, and 2D apart-board math for the 3D detail popup, mirroring the main stage & board. */

import { cameraBasis, zoomCameraAt, type Camera } from "../viewer/renderer";

export type DragAxis = "h" | "v" | "both" | null;

/** How far a plain left-drag must deviate off-axis before unlocking 2-axis orbit (matches stageInput.ts). */
export const POPUP_LEAVE_AXIS = 36;
export const POPUP_MIN_PITCH = -1.45;
export const POPUP_MAX_PITCH = 1.45;
export const POPUP_ORBIT_SENSITIVITY = 0.006;

export interface PopupWheelInput {
  deltaX: number;
  deltaY: number;
  deltaMode: number;
  ctrlKey: boolean;
  metaKey: boolean;
  shiftKey: boolean;
}

export type PopupWheelAction =
  | { kind: "zoom"; factor: number }
  | { kind: "pan"; dx: number; dy: number };

/**
 * Translate a wheel / trackpad gesture into either a distance zoom factor (<1 zooms in, >1 zooms out)
 * or a screen-pixel pan delta, matching board/input.ts and stageInput.ts.
 */
export function resolvePopupWheel(e: PopupWheelInput): PopupWheelAction {
  const line = e.deltaMode === 1 ? 30 : 1;
  if (e.ctrlKey || e.metaKey) {
    const clamped = Math.max(-60, Math.min(60, e.deltaY * line));
    const scale = Math.abs(e.deltaY) < 40 ? 0.01 : 0.0042;
    return { kind: "zoom", factor: Math.exp(clamped * scale) };
  }
  if (e.shiftKey) {
    return { kind: "pan", dx: -(e.deltaX || e.deltaY) * line, dy: 0 };
  }
  if (e.deltaY === 0 && e.deltaX !== 0) {
    return { kind: "pan", dx: -e.deltaX * line, dy: 0 };
  }
  return { kind: "zoom", factor: Math.exp(e.deltaY * line * 0.0012) };
}

/** Express a camera's look target relative to world point `about` in the camera's local (right, up, forward) basis. */
function targetInLocalBasis(cam: Pick<Camera, "yaw" | "pitch" | "target">, about: readonly [number, number, number]): [number, number, number] {
  const { right, up, forward } = cameraBasis(cam.yaw, cam.pitch);
  const dx = cam.target[0] - about[0];
  const dy = cam.target[1] - about[1];
  const dz = cam.target[2] - about[2];
  return [
    dx * right[0] + dy * right[1] + dz * right[2],
    dx * up[0] + dy * up[1] + dz * up[2],
    dx * forward[0] + dy * forward[1] + dz * forward[2],
  ];
}

/** Reconstruct a world-space look target from a camera-local offset relative to `about`. */
function targetFromLocalBasis(
  yaw: number,
  pitch: number,
  about: readonly [number, number, number],
  local: readonly [number, number, number],
): [number, number, number] {
  const { right, up, forward } = cameraBasis(yaw, pitch);
  return [
    about[0] + right[0] * local[0] + up[0] * local[1] + forward[0] * local[2],
    about[1] + right[1] * local[0] + up[1] * local[1] + forward[1] * local[2],
    about[2] + right[2] * local[0] + up[2] * local[1] + forward[2] * local[2],
  ];
}

/**
 * Orbit a 3D camera by screen delta `(dx, dy)`. When `about` is given, that world point stays stationary
 * on screen (just like `AtlasRenderer.tilt`), so dragging a panned or zoomed-in model spins it in place.
 */
export function orbitPopupCamera(
  cam: Pick<Camera, "yaw" | "pitch" | "target">,
  dx: number,
  dy: number,
  about: readonly [number, number, number] | null = null,
  sensitivity = POPUP_ORBIT_SENSITIVITY,
): { yaw: number; pitch: number; target: [number, number, number] } {
  const local = about ? targetInLocalBasis(cam, about) : null;
  const yaw = cam.yaw - dx * sensitivity;
  const pitch = Math.max(POPUP_MIN_PITCH, Math.min(POPUP_MAX_PITCH, cam.pitch + dy * sensitivity));
  const target: [number, number, number] =
    about && local ? targetFromLocalBasis(yaw, pitch, about, local) : [cam.target[0], cam.target[1], cam.target[2]];
  return { yaw, pitch, target };
}

/** Pan a 3D camera target by screen CSS pixel delta `(dx, dy)`. */
export function panPopupCamera(
  cam: Camera,
  dx: number,
  dy: number,
  viewHeight: number,
): [number, number, number] {
  const s = (2 * cam.dist * Math.tan(cam.fov / 2)) / Math.max(1, viewHeight);
  const { right, up } = cameraBasis(cam.yaw, cam.pitch);
  return [
    cam.target[0] + (-right[0] * dx + up[0] * dy) * s,
    cam.target[1] + (-right[1] * dx + up[1] * dy) * s,
    cam.target[2] + (-right[2] * dx + up[2] * dy) * s,
  ];
}

/** Zoom a 3D camera toward screen offset `(offsetX, offsetY)` from viewport centre. */
export function zoomPopupCameraAt(
  cam: Camera,
  factor: number,
  offsetX: number,
  offsetY: number,
  viewHeight: number,
  minDist: number,
  maxDist: number,
): { dist: number; target: [number, number, number] } {
  return zoomCameraAt(cam, factor, offsetX, offsetY, viewHeight, minDist, maxDist);
}

/**
 * Axis-locking filter for plain left-drag orbit (matching `stageInput.ts`): keeps horizontal spins level
 * until vertical excursion exceeds `POPUP_LEAVE_AXIS`, then unlocks 2-axis orbit.
 */
export function filterAxisDrag(
  state: { axis: DragAxis; sumX: number; sumY: number },
  dx: number,
  dy: number,
): { dx: number; dy: number } {
  if (!state.axis) {
    const ax = Math.abs(dx);
    const ay = Math.abs(dy);
    state.axis = ax > ay * 1.6 ? "h" : ay > ax * 1.6 ? "v" : "both";
  }
  state.sumX += dx;
  state.sumY += dy;
  if (
    (state.axis === "h" && Math.abs(state.sumY) > POPUP_LEAVE_AXIS) ||
    (state.axis === "v" && Math.abs(state.sumX) > POPUP_LEAVE_AXIS)
  ) {
    state.axis = "both";
  }
  return {
    dx: state.axis === "v" ? 0 : dx,
    dy: state.axis === "h" ? 0 : dy,
  };
}

/** Target yaw equivalent to `desired` along the shortest angular path from `current`. */
export function shortestYaw(current: number, desired: number): number {
  const delta = Math.atan2(Math.sin(desired - current), Math.cos(desired - current));
  return current + delta;
}

export interface ApartView {
  tx: number;
  ty: number;
  zoom: number;
}

export const APART_MIN_ZOOM = 0.35;
export const APART_MAX_ZOOM = 5;

/** Zoom the 2D exploded-cards canvas by `scaleFactor` (>1 zooms in) about offset `(ox, oy)` from stage centre. */
export function zoomApartViewAt(
  view: ApartView,
  scaleFactor: number,
  ox: number,
  oy: number,
  minZoom = APART_MIN_ZOOM,
  maxZoom = APART_MAX_ZOOM,
): ApartView {
  const zoom = Math.max(minZoom, Math.min(maxZoom, view.zoom * scaleFactor));
  if (zoom === view.zoom) return { ...view };
  const ratio = zoom / view.zoom;
  return {
    tx: ox - (ox - view.tx) * ratio,
    ty: oy - (oy - view.ty) * ratio,
    zoom,
  };
}
