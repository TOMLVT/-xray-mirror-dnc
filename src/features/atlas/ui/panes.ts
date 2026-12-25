/** Resizable side panels: drag the edge line next to the 3D view. */

import { $ } from "../app/dom";
import { INSP_KEY, SIDE_KEY, store } from "../app/storage";

interface Pane {
  cssVar: string;
  handle: string;
  panel: string;
  key: string;
  min: number;
  max: number;
  /** +1 when dragging right widens the panel (left sidebar), -1 for the right panel. */
  dir: 1 | -1;
}

export const PANES: Pane[] = [
  { cssVar: "--side-w", handle: "#sideResizer", panel: "#sidebar", key: SIDE_KEY, min: 220, max: 600, dir: 1 },
  { cssVar: "--insp-w", handle: "#inspResizer", panel: "#inspector", key: INSP_KEY, min: 280, max: 820, dir: -1 },
];

function paneMax(p: Pane): number {
  return Math.max(p.min, Math.min(p.max, Math.round(window.innerWidth * (p.dir > 0 ? 0.4 : 0.55))));
}

function setPaneWidth(p: Pane, w: number | null, save = true): void {
  const app = $("#app");
  const handle = $(p.handle);
  if (w === null) {
    app.style.removeProperty(p.cssVar);
    if (save) store.set(p.key, "");
    handle.removeAttribute("aria-valuenow");
    return;
  }
  const v = Math.round(Math.max(p.min, Math.min(paneMax(p), w)));
  app.style.setProperty(p.cssVar, `${v}px`);
  handle.setAttribute("aria-valuenow", String(v));
  handle.setAttribute("aria-valuemin", String(p.min));
  handle.setAttribute("aria-valuemax", String(paneMax(p)));
  if (save) store.set(p.key, String(v));
}

export function bindPaneResizer(p: Pane): void {
  const handle = $(p.handle);
  const panel = $(p.panel);
  const saved = Number(store.get(p.key));
  if (saved > 0) setPaneWidth(p, saved, false);
  let drag: { x: number; w: number } | null = null;
  handle.addEventListener("pointerdown", (e) => {
    if (e.button !== 0) return;
    e.preventDefault();
    handle.setPointerCapture(e.pointerId);
    drag = { x: e.clientX, w: panel.getBoundingClientRect().width };
    handle.classList.add("active");
    document.body.classList.add("resizing-insp");
  });
  handle.addEventListener("pointermove", (e) => {
    if (drag) setPaneWidth(p, drag.w + (e.clientX - drag.x) * p.dir, false);
  });
  const end = (): void => {
    if (!drag) return;
    drag = null;
    handle.classList.remove("active");
    document.body.classList.remove("resizing-insp");
    setPaneWidth(p, panel.getBoundingClientRect().width);
  };
  handle.addEventListener("pointerup", end);
  handle.addEventListener("pointercancel", end);
  handle.addEventListener("dblclick", () => setPaneWidth(p, null));
  handle.addEventListener("keydown", (e) => {
    const step = e.shiftKey ? 60 : 20;
    const w = panel.getBoundingClientRect().width;
    if (e.key === "ArrowRight") setPaneWidth(p, w + step * p.dir);
    else if (e.key === "ArrowLeft") setPaneWidth(p, w - step * p.dir);
    else if (e.key === "Home") setPaneWidth(p, p.min);
    else if (e.key === "End") setPaneWidth(p, paneMax(p));
    else return;
    e.preventDefault();
    e.stopPropagation();
  });
  // Keep a saved width valid when the window shrinks.
  window.addEventListener("resize", () => {
    const cur = parseFloat($("#app").style.getPropertyValue(p.cssVar));
    if (cur > paneMax(p)) setPaneWidth(p, paneMax(p), false);
  });
}
