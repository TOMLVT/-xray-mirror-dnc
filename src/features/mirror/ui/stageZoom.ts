/** Zoom, pan and free rotation of the stage view. */

import { stage, viewport, viewResetBtn } from "../app/dom";
import { state } from "../app/state";
import { clampView, IDENTITY_VIEW, isIdentityView, panView, type ViewTransform, zoomViewAt } from "../engine/viewZoom";

export let view: ViewTransform = IDENTITY_VIEW;
/** Free 3D rotation of the anatomy, in radians (wrapped to ±π). */
export let orbit = { yaw: 0, pitch: 0 };

function syncViewResetButton(): void {
  viewResetBtn.hidden = isIdentityView(view) && orbit.yaw === 0 && orbit.pitch === 0;
}

export function setView(next: ViewTransform): void {
  const w = stage.clientWidth || 1;
  const clamped = clampView(next, w, stage.clientHeight || 1);
  // Always keep the picture horizontally centred: zoom and drag only move it up or down.
  view = { ...clamped, x: (w - w * clamped.scale) / 2 };
  viewport.style.transform = isIdentityView(view)
    ? ""
    : `translate(${view.x}px, ${view.y}px) scale(${view.scale})`;
  syncViewResetButton();
  state.engine?.setViewTransform(view);
}

function wrapAngle(a: number): number {
  return a - 2 * Math.PI * Math.round(a / (2 * Math.PI));
}

function setOrbit(yaw: number, pitch: number): void {
  orbit = { yaw: wrapAngle(yaw), pitch: wrapAngle(pitch) };
  syncViewResetButton();
  state.engine?.setOrbit(orbit.yaw, orbit.pitch);
}

export function resetView(): void {
  setOrbit(0, 0);
  setView(IDENTITY_VIEW);
}

function stagePoint(event: { clientX: number; clientY: number }): { x: number; y: number } {
  const rect = stage.getBoundingClientRect();
  return { x: event.clientX - rect.left, y: event.clientY - rect.top };
}

/**
 * Mouse wheel zooms toward the cursor's height while the picture stays horizontally
 * centred. Dragging (mouse or one finger) is locked to one axis per gesture: sideways
 * spins the anatomy 360° around its vertical axis, up/down moves the view up or down.
 * Two fingers pinch-zoom and move up/down. Double-click resets the view.
 */
export function initStageZoom(): void {
  const pointers = new Map<number, { x: number; y: number }>();
  let pinchDist = 0;
  let panDrag = false;
  /** Axis chosen for the current one-pointer drag: null until it has moved a few pixels. */
  let dragAxis: "x" | "y" | null = null;
  let dragStart = { x: 0, y: 0 };
  // A full drag across the stage width turns the model one full revolution.
  const radPerPx = () => (2 * Math.PI) / Math.max(320, stage.clientWidth);
  const ignore = (target: EventTarget | null) =>
    state.mode === "idle" || (target instanceof Element && !!target.closest("button, a, input, select, label, #intro"));

  stage.addEventListener(
    "wheel",
    (event) => {
      if (ignore(event.target)) return;
      event.preventDefault();
      const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? stage.clientHeight : 1;
      const p = stagePoint(event);
      setView(zoomViewAt(view, Math.exp(-event.deltaY * unit * 0.0015), p.x, p.y, stage.clientWidth, stage.clientHeight));
    },
    { passive: false },
  );

  stage.addEventListener("pointerdown", (event) => {
    if (ignore(event.target) || (event.pointerType === "mouse" && event.button !== 0 && event.button !== 2)) return;
    if (pointers.size === 0) {
      panDrag = event.button === 2 || event.shiftKey;
      dragAxis = null;
      dragStart = stagePoint(event);
    }
    pointers.set(event.pointerId, stagePoint(event));
    stage.setPointerCapture(event.pointerId);
    stage.classList.add("panning");
    if (pointers.size === 2) {
      const [a, b] = [...pointers.values()];
      pinchDist = Math.hypot(a.x - b.x, a.y - b.y);
    }
  });

  stage.addEventListener("pointermove", (event) => {
    const prev = pointers.get(event.pointerId);
    if (!prev) return;
    const p = stagePoint(event);
    pointers.set(event.pointerId, p);
    const w = stage.clientWidth;
    const h = stage.clientHeight;
    if (pointers.size === 1) {
      if (panDrag || event.shiftKey) {
        setView(panView(view, p.x - prev.x, p.y - prev.y, w, h));
      } else {
        if (!dragAxis) {
          const dx = p.x - dragStart.x;
          const dy = p.y - dragStart.y;
          if (Math.hypot(dx, dy) < 6) return;
          dragAxis = Math.abs(dx) >= Math.abs(dy) ? "x" : "y";
        }
        if (dragAxis === "x") setOrbit(orbit.yaw - (p.x - prev.x) * radPerPx(), 0);
        else setView(panView(view, 0, p.y - prev.y, w, h));
      }
    } else if (pointers.size === 2) {
      const [a, b] = [...pointers.values()];
      const dist = Math.hypot(a.x - b.x, a.y - b.y);
      const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
      if (pinchDist > 0) setView(zoomViewAt(view, dist / pinchDist, mid.x, mid.y, w, h));
      // Two-finger drag also pans by half of this finger's movement (the midpoint shift).
      setView(panView(view, (p.x - prev.x) / 2, (p.y - prev.y) / 2, w, h));
      pinchDist = dist;
    }
  });

  const release = (event: PointerEvent) => {
    if (!pointers.delete(event.pointerId)) return;
    if (pointers.size < 2) pinchDist = 0;
    if (pointers.size === 0) stage.classList.remove("panning");
  };
  stage.addEventListener("pointerup", release);
  stage.addEventListener("pointercancel", release);

  stage.addEventListener("contextmenu", (event) => {
    if (!ignore(event.target)) event.preventDefault(); // right-drag pans
  });
  stage.addEventListener("dblclick", (event) => {
    if (ignore(event.target)) return;
    resetView();
  });
  viewResetBtn.addEventListener("click", resetView);
}
