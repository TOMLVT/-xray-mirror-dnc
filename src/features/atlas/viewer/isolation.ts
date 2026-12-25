/** Showing one structure alone, hiding one, and undoing that. */

import { state } from "../app/state";
import { showInspector, updateActions } from "../ui/inspector";
import { applyVisibility, ensureVisible } from "../ui/layers";
import { clearSelection, focusSelection, paintMark, visibleBox } from "./selection";
import { updateSplitHint } from "./splitMode";

export function isolateSelection(): void {
  if (!state.atlas) return;
  if (state.isolateSnap) {
    restoreIsolation();
    return;
  }
  if (state.selection < 0) return;
  isolate(state.selection);
  focusSelection();
}

/** Leave only this structure on screen, remembering what was shown before the first "Isolate". */
export function isolate(ci: number): void {
  state.isolateSnap ??= { hidden: state.userHidden.slice(), cat: { ...state.catOn } };
  state.isolated = ci;
  state.splitDismissed = false;
  const keep = new Set(state.atlas!.concepts[ci].el);
  state.atlas!.elements.forEach((_, i) => {
    state.userHidden[i] = keep.has(i) ? 0 : 1;
  });
  ensureVisible(keep);
  applyVisibility();
  paintMark();
  updateActions();
  updateSplitHint();
}

/** Show again what "Isolate" hid, leaving the camera and the selection alone. */
export function endIsolation(): void {
  if (!state.isolateSnap) return;
  state.userHidden.set(state.isolateSnap.hidden);
  Object.assign(state.catOn, state.isolateSnap.cat);
  state.isolateSnap = null;
  state.isolated = -1;
  if (state.selection >= 0) ensureVisible(state.atlas!.concepts[state.selection].el);
  applyVisibility();
  paintMark();
}

/** Undo "Isolate": show what was visible before it and step back out to that view. */
export function restoreIsolation(): void {
  if (!state.atlas || !state.isolateSnap) return;
  state.split.close(false);
  endIsolation();
  state.focused = false;
  state.renderer.frame(visibleBox(), true, true);
  updateActions();
  showInspector();
}

export function hideSelection(): void {
  if (!state.atlas || state.selection < 0) return;
  state.split.close(false);
  for (const e of state.atlas.concepts[state.selection].el) state.userHidden[e] = 1;
  applyVisibility();
  clearSelection();
}
