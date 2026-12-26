/** Taking a structure apart into its layers (see split/). */

import { logAtlasAction } from "../app/actionLog";
import { $ } from "../app/dom";
import { state, tr } from "../app/state";
import { board } from "../board/board";
import { Atlas } from "../data/model";
import type { SessionCamera } from "../data/session";
import { type Plan, planFor } from "../split/plan";
import { updateActions } from "../ui/inspector";
import { splitActiveOnStage } from "./frames";
import { isolate } from "./isolation";
import { planeKind, setPlane } from "./sections";
import { focusSelection, select } from "./selection";
import { updateModeSwitches } from "./viewStyle";

/** Where the camera was before the layers were laid out. */
export let splitCamera: SessionCamera = { yaw: 0, pitch: 0, dist: 1, target: [0, 0, 0] };
let planCache: { atlas: Atlas; plans: Map<number, Plan | null> } | null = null;

export function planOf(ci: number): Plan | null {
  if (!state.atlas || ci < 0) return null;
  if (planCache?.atlas !== state.atlas) planCache = { atlas: state.atlas, plans: new Map() };
  const known = planCache.plans.get(ci);
  if (known !== undefined) return known;
  const plan = planFor(state.atlas, ci);
  planCache.plans.set(ci, plan);
  return plan;
}

/** An isolated structure whole on screen, which resting the pointer on it will take apart. */
export const splitReady = (): boolean => state.mode === "explore" && state.isolateSnap !== null && !state.split.plan && !state.splitDismissed && planOf(state.isolated) !== null;

export function openSplit(ci: number, layer = -1): void {
  const plan = planOf(ci);
  if (!plan) return;
  if (planeKind() !== "none") setPlane("none");
  if (state.selection !== ci) select(ci);
  if (!state.isolateSnap || state.isolated !== ci) {
    isolate(ci);
    focusSelection();
  }
  const { yaw, pitch, dist, target } = state.renderer.goal;
  splitCamera = { yaw, pitch, dist, target: [...target] };
  $("#hoverTip").hidden = true;
  // Solid colours tell the layers apart; the X-ray look comes back with the whole structure.
  state.renderer.xray = false;
  updateModeSwitches();
  state.split.start(plan, Number.isFinite(layer) ? layer : -1);
  logAtlasAction("split_layers", "structure", state.atlas?.concepts[ci]?.id, {
    name: state.atlas?.concepts[ci]?.name,
    layers: plan.layers.length,
  });
  state.renderer.selected.fill(0);
  state.focused = true;
  updateActions();
}

/** The way of looking to keep when the layers go: the user's own, not the slant the stack took. */
export function splitLook(): { yaw: number; pitch: number } {
  const { yaw, pitch } = state.split.leaning() ? splitCamera : state.renderer.goal;
  return { yaw, pitch };
}

export function closeSplit(): void {
  state.splitDismissed = true;
  const look = splitLook();
  state.split.close(true);
  state.renderer.animateTo({ ...state.renderer.goal, ...look, dist: state.renderer.distAt(splitCamera.dist), target: [...splitCamera.target] }, 620);
}

/** With the layers apart, let go of the part picked, else of the layer looked at. False if there is neither. */
export function splitBack(): boolean {
  if (state.selection >= 0 && state.selection !== state.split.plan!.ci) select(state.split.plan!.ci);
  else if (state.split.active >= 0) state.split.show(-1);
  else return false;
  return true;
}

/** The card's button, the bar's button and the L key. */
export function toggleSplit(): void {
  if (state.split.open) {
    closeSplit();
    return;
  }
  if (state.mode !== "explore") return;
  if (state.file && !board.on && !board.inBody && splitActiveOnStage()) return;
  openSplit(cardSubject());
}

/** What the card describes: the structure on screen in layers, or else the one selected. */
export const cardSubject = (): number => (state.split.open ? state.split.plan!.ci : state.selection);

export function renderSplitCard(): void {
  const ci = cardSubject();
  state.split.renderPanel(planOf(ci), ci);
}

/** The line over an isolated structure that says it comes apart. */
export function updateSplitHint(): void {
  const hint = $("#splitHint");
  const plan = state.mode === "explore" && state.isolateSnap && !state.split.open ? planOf(state.isolated) : null;
  hint.hidden = !plan;
  if (!plan) return;
  const touch = window.matchMedia("(hover: none)").matches;
  hint.textContent = tr(state.splitDismissed ? "split.hintAgain" : touch ? "split.hintTouch" : "split.hint", { n: plan.layers.length });
}
