/** Keyboard shortcuts. */

import { practiceKey } from "../practice/workspace";
import { quizNext } from "../ui/quiz";
import { openSettings } from "../ui/settingsDialog";
import { closeDrawers, isSideMini, toggleSideMini } from "../ui/sidebar";
import { hideSelection, isolateSelection, restoreIsolation } from "../viewer/isolation";
import { clearSelection, toggleFocus } from "../viewer/selection";
import { closeSplit, splitBack, toggleSplit } from "../viewer/splitMode";
import { updateSlideRange, wakeStageNav } from "../viewer/stageNav";
import { backToStart } from "../viewer/startView";
import { resetAll, setFilm, setXray } from "../viewer/viewStyle";
import { $ } from "./dom";
import { state } from "./state";

export function bindKeyboard(): void {
  document.addEventListener("keydown", (e) => {
    const t = e.target as HTMLElement;
    if (t.matches?.("input, select, textarea") && (t as HTMLInputElement).type !== "radio" && (t as HTMLInputElement).type !== "checkbox") return;
    if (document.querySelector("dialog[open]")) return;
    if (practiceKey(e)) {
      e.preventDefault();
      return;
    }
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const k = e.key;
    if (state.mode === "home") {
      if (k === "?") openSettings("keys");
      return;
    }
    if (state.mode === "catalog") {
      if (state.catalog.key(e)) e.preventDefault();
      else if (k === "?") openSettings("keys");
      return;
    }
    if (state.mode === "film") {
      // Keys that change layers or the look would fight with the film.
      if (state.films.key(e)) e.preventDefault();
      else if (k === "?") openSettings("keys");
      return;
    }
    if (k === "/") {
      e.preventDefault();
      if (isSideMini()) toggleSideMini(); // the field is in the part that is folded away
      $("#search").focus();
    } else if (k === "?") openSettings("keys");
    else if (k === "Escape") {
      if ($("#scrim").hidden === false) closeDrawers();
      else if (state.split.open) {
        // One step back at a time: the part, the layer, all layers, the whole structure.
        if (!splitBack()) closeSplit();
      }
      else if (state.mode === "explore" && state.isolateSnap) restoreIsolation();
      else if (state.mode === "explore") clearSelection();
    } else if (k === "f" || k === "F") toggleFocus();
    else if ((k === "i" || k === "I") && state.mode === "explore") isolateSelection();
    else if (k === "l" || k === "L") toggleSplit();
    else if ((k === "[" || k === "]") && state.split.open) state.split.step(k === "[" ? -1 : 1);
    else if ((k === "h" || k === "H") && state.mode === "explore") hideSelection();
    else if (k === "a" || k === "A") resetAll();
    else if (k === "x" || k === "X") setXray(!state.renderer.xray);
    else if (k === "r" || k === "R") setFilm(state.renderer.style !== "film");
    else if (k === "0") backToStart();
    else if (k >= "1" && k <= "4") state.renderer.view((["front", "back", "left", "right"] as const)[Number(k) - 1]);
    else if (k === "Enter" && state.mode === "quiz" && !$("#quizNext").hidden) quizNext();
    else if (k === "+" || k === "=") {
      state.renderer.zoom(0.8);
      wakeStageNav();
    } else if (k === "-" || k === "_") {
      state.renderer.zoom(1.25);
      wakeStageNav();
    }
    else if (k.startsWith("Arrow") && !e.defaultPrevented && (t === document.body || t.id === "viewport")) {
      // Arrows on the model: left/right spin, up/down move the view up or down the body.
      e.preventDefault();
      wakeStageNav();
      if (k === "ArrowLeft" || k === "ArrowRight") state.renderer.orbit(k === "ArrowLeft" ? -40 : 40);
      else if (state.split.open) state.split.scrollBy(k === "ArrowUp" ? 60 : -60);
      else {
        updateSlideRange();
        state.renderer.slide(k === "ArrowUp" ? 40 : -40);
      }
    }
  });
}
