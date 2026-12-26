/** Selecting a structure and framing the camera on it. */

import { writeHash } from "../app/address";
import { $ } from "../app/dom";
import { state } from "../app/state";
import { showInspector, updateActions } from "../ui/inspector";
import { applyVisibility, ensureVisible } from "../ui/layers";
import { markTree, revealInTree } from "../ui/tree";
import { clearCloneSelection, cloneEls, selectedClones } from "./clones";
import { frameById, picked } from "./stagePage";
import { endIsolation, restoreIsolation } from "./isolation";

export function select(ci: number, { focus = false, reveal = true }: { focus?: boolean; reveal?: boolean } = {}): void {
  if (!state.atlas) return;
  if (ci == null || ci < 0) {
    clearSelection();
    return;
  }
  clearCloneSelection();
  state.selection = ci;
  unmarked = false;
  state.focused = false;
  state.pendingScroll = null;
  $("#hoverTip").hidden = true;
  const els = state.atlas.concepts[ci].el;
  if (els.some((e) => !state.renderer.visible[e])) {
    ensureVisible(els);
    applyVisibility();
  }
  // A structure from outside the layers on screen: put them back together to show it.
  if (state.split.open && !els.every((e) => state.split.holds(e))) {
    state.split.close(false);
    endIsolation();
  } else if (!state.split.open && state.isolated >= 0 && !els.every((e) => state.atlas!.concepts[state.isolated].el.includes(e))) state.isolated = -1;
  paintMark();
  showInspector();
  if (reveal) revealInTree(ci);
  else markTree();
  if (focus) focusSelection();
  writeHash();
}

/** The user has taken the blue mark off by pressing beside it; it stays off until something is picked. */
let unmarked = false;

/**
 * Mark the selected structure (or selected stage card / split frame) in blue, so it stands out among the others.
 * On its own (isolated, or laid out in layers) there is nothing to tell it from, and it shows its own colours;
 * a part picked from it is marked again.
 */
export function paintMark(force = false): void {
  if (force) unmarked = false;
  const alone = (state.isolated >= 0 && state.selection === state.isolated) || (state.split.open && state.split.plan!.ci === state.selection);
  state.renderer.selected.fill(0);
  if (state.mode === "explore" && !unmarked) {
    const clones = selectedClones();
    const splitFrame = picked.frame ? frameById(picked.frame)?.split : undefined;
    if (clones.length) {
      for (const c of clones) for (const e of cloneEls(c)) state.renderer.selected[e] = 1;
    } else if (splitFrame) {
      for (const e of cloneEls(splitFrame.clone)) state.renderer.selected[e] = 1;
    } else if (state.selection >= 0 && !alone) {
      for (const e of state.atlas!.concepts[state.selection].el) state.renderer.selected[e] = 1;
    }
  }
  state.renderer.requestRender();
}

/** Back to the isolated structure as a whole, in its own colours. */
export function unmark(): void {
  if (state.isolated >= 0) {
    if (state.selection !== state.isolated) select(state.isolated);
    return;
  }
  unmarked = true;
  paintMark();
}

export function clearSelection(): void {
  clearCloneSelection();
  state.split.close(false);
  state.selection = -1;
  state.renderer.selected.fill(0);
  state.renderer.requestRender();
  markTree();
  showInspector();
  writeHash();
}

export function frameWithContext(els: number[], k = 1): void {
  const a = state.atlas!;
  const b = a.bbox(els);
  if (!b) return;
  const c = [(b[0] + b[3]) / 2, (b[1] + b[4]) / 2, (b[2] + b[5]) / 2];
  const sb = a.index.bbox;
  const minR = Math.max(sb[4] - sb[1], 0.1) * 0.07;
  const r = Math.max(minR, (Math.hypot(b[3] - b[0], b[4] - b[1], b[5] - b[2]) / 2) * k);
  state.renderer.frame([c[0] - r, c[1] - r, c[2] - r, c[0] + r, c[1] + r, c[2] + r]);
}

/** Box around what is currently shown (the whole body when nothing is hidden). */
export function visibleBox(): number[] | null {
  if (!state.atlas) return null;
  const shown: number[] = [];
  for (let i = 0; i < state.atlas.elements.length; i++) if (state.renderer.visible[i]) shown.push(i);
  return shown.length && shown.length < state.atlas.elements.length ? state.atlas.bbox(shown) : state.atlas.index.bbox;
}

export function focusSelection(): void {
  if (!state.atlas) return;
  if (state.split.open) {
    state.split.reframe();
    return;
  }
  const els = state.selection >= 0 ? state.atlas.concepts[state.selection].el.filter((e) => state.renderer.visible[e]) : [];
  if (!els.length) {
    state.renderer.frame(visibleBox(), true, true);
    return;
  }
  frameWithContext(els, 1.4);
  state.focused = true;
  updateActions();
}

/** "Focus" toggles: zoom to the selection, then back out to the whole body. */
export function toggleFocus(): void {
  if (!state.atlas) return;
  if (!state.focused || state.selection < 0) {
    focusSelection();
    return;
  }
  // "Whole body" means everything again: if Isolate hid the rest, bring it back as "Show all" does.
  if (state.isolateSnap) {
    restoreIsolation();
    return;
  }
  state.focused = false;
  state.renderer.frame(visibleBox(), true, true);
  updateActions();
}
