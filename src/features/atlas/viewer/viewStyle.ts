/** X-ray and film looks, and resetting the view. */

import { $ } from "../app/dom";
import { syncProps } from "../practice/props";
import { syncToolbar } from "../practice/workspace";
import { state } from "../app/state";
import { store, VIEW_KEY } from "../app/storage";
import { HIDDEN_BY_DEFAULT } from "../data/model";
import { updateActions } from "../ui/inspector";
import { applyVisibility } from "../ui/layers";
import { quiz } from "../ui/quiz";
import { paintCatalogModel } from "./catalogMode";
import { setPlane } from "./sections";
import { clearSelection } from "./selection";

/** First visit: X-ray on, solid (not film) colours. The user's later choice is remembered. */
const DEFAULT_VIEW = { xray: false, film: false };

export function resetAll(): void {
  if (!state.atlas) return;
  if (state.mode === "catalog") {
    state.renderer.camera.yaw = 0;
    state.renderer.camera.pitch = 0.05;
    paintCatalogModel(true);
    return;
  }
  state.split.close(false);
  state.userHidden.fill(0);
  state.isolateSnap = null;
  state.isolated = -1;
  state.focused = false;
  updateActions();
  for (const k of Object.keys(state.catOn)) state.catOn[k] = !HIDDEN_BY_DEFAULT.has(k);
  setXray(DEFAULT_VIEW.xray);
  setFilm(DEFAULT_VIEW.film);
  setPlane("none");
  if (state.mode === "explore") clearSelection();
  applyVisibility();
  state.renderer.camera.yaw = 0;
  state.renderer.camera.pitch = 0.05;
  state.renderer.frame(state.atlas.index.bbox, true, true);
}

export function setXray(on: boolean): void {
  state.renderer.xray = on;
  quiz.userXray = on;
  $("#btnXray").setAttribute("aria-checked", on ? "true" : "false");
  updateModeSwitches();
  saveView();
  state.renderer.requestRender();
}

function saveView(): void {
  if (state.file) return; // a page of a file has a look of its own
  store.set(VIEW_KEY, JSON.stringify({ xray: quiz.userXray, film: state.renderer.style === "film" }));
}

export function loadView(): { xray: boolean; film: boolean } {
  try {
    const v = JSON.parse(store.get(VIEW_KEY) ?? "null") as { xray?: unknown; film?: unknown } | null;
    if (v && typeof v.xray === "boolean" && typeof v.film === "boolean") return { xray: v.xray, film: v.film };
  } catch {
    /* corrupt value: use defaults */
  }
  return DEFAULT_VIEW;
}

export function setFilm(on: boolean): void {
  state.renderer.style = on ? "film" : "solid";
  $("#btnFilm").setAttribute("aria-checked", on ? "true" : "false");
  updateModeSwitches();
  $("#stage").classList.toggle("film", on);
  state.split?.repaint();
  saveView();
  state.renderer.requestRender();
}

/** The sidebar's display-mode switches show plainly which look is on. */
export function updateModeSwitches(): void {
  const xray = state.renderer.xray;
  const film = state.renderer.style === "film";
  // "Basic" is simply neither look: it is on exactly when X-ray and film are both off.
  for (const [id, on] of [["#btnBasic", !xray && !film], ["#btnXray", xray], ["#btnFilm", film]] as const) {
    $(id).setAttribute("aria-checked", on ? "true" : "false");
  }
  syncToolbar();
  syncProps();
}
