/** Carrying on after a reload: saves and restores what was being looked at. */

import { type AtlasSession, packBits, parseSession, unpackBits } from "../data/session";
import { showInspector, updateActions } from "../ui/inspector";
import { applyVisibility } from "../ui/layers";
import { quizState, restoreQuiz } from "../ui/quiz";
import { showTab, sideTab } from "../ui/sidebar";
import { openNodes, reopenNodes, setTreeKind, treeKind } from "../ui/tree";
import { planeKind, setPlane, updatePlane } from "../viewer/sections";
import { paintMark, select } from "../viewer/selection";
import { openSplit, splitCamera, splitLook, updateSplitHint } from "../viewer/splitMode";
import { $ } from "./dom";
import { setMode } from "./modes";
import { state } from "./state";
import { SESSION_KEY, store, tabStore } from "./storage";

const sessionStamp = (): string => `${state.atlas!.elements.length}/${state.atlas!.concepts.length}/${state.atlas!.index.version}`;
let sessionTimer = 0;

export function settleScroll(): void {
  if (state.pendingScroll !== null) $("#inspector").scrollTop = state.pendingScroll;
}

export function readSession(): AtlasSession | null {
  const key = SESSION_KEY + state.loaded!.source.id;
  const read = (raw: string | null): AtlasSession | null => parseSession(raw, sessionStamp(), state.atlas!.elements.length, state.atlas!.concepts.length);
  return read(tabStore.get(key)) ?? read(store.get(key));
}

/** Save soon; many small changes (turning the body) become one write. */
export function touchSession(): void {
  clearTimeout(sessionTimer);
  sessionTimer = window.setTimeout(saveSession, 400);
}

export function saveSession(): void {
  clearTimeout(sessionTimer);
  // A film moves the camera and hides layers for its own ends: keep what was saved before it.
  if (!state.atlas || !state.loaded || state.mode === "film" || state.mode === "catalog") return;
  // With the layers laid out the camera is theirs: keep the way of looking, and frame them anew.
  const { yaw, pitch, dist, target } = state.split.open ? { ...splitCamera, ...splitLook() } : state.renderer.goal;
  const scroll: Record<string, number> = { inspector: state.pendingScroll ?? $("#inspector").scrollTop };
  const tab = sideTab;
  // Only the open pane has a scroll position; hidden ones read as 0.
  scroll[tab] = $(`.pane[data-pane="${tab}"]`).scrollTop;
  const s: AtlasSession = {
    v: 1,
    stamp: sessionStamp(),
    sel: state.selection >= 0 ? state.atlas.concepts[state.selection].id : null,
    focused: state.focused,
    cat: state.catOn,
    hidden: packBits(state.userHidden),
    before: state.isolateSnap && { cat: state.isolateSnap.cat, hidden: packBits(state.isolateSnap.hidden) },
    isolated: state.isolateSnap && state.isolated >= 0 ? state.atlas.concepts[state.isolated].id : null,
    layers: state.split.open ? state.split.active : null,
    mirrored: $<HTMLInputElement>("#mirrorToggle").checked,
    camera: { yaw, pitch, dist, target },
    plane: { kind: planeKind(), pos: Number($<HTMLInputElement>("#planePos").value), flip: $<HTMLInputElement>("#planeFlip").checked },
    tab,
    tree: treeKind,
    open: openNodes(),
    scroll,
    mode: state.mode,
    quiz: state.mode === "quiz" ? quizState() : null,
  };
  const raw = JSON.stringify(s);
  tabStore.set(SESSION_KEY + state.loaded.source.id, raw);
  store.set(SESSION_KEY + state.loaded.source.id, raw);
}

export function restoreSession(s: AtlasSession): void {
  const a = state.atlas!;
  // Switching atlas in the middle of a quiz stays in the quiz, starting over.
  const inQuiz = state.mode === "quiz";
  if (!inQuiz) {
    // A page that is open stays, also when the other body is loaded from it.
    if (!$("#sidebar").classList.contains("in-page")) showTab(s.tab);
    if (treeKind !== s.tree) setTreeKind(s.tree);
    const ci = s.sel ? a.findById(s.sel) : -1;
    if (ci >= 0) select(ci);
    else showInspector();
    reopenNodes(new Set(s.open));
  } else showInspector();
  for (const k of Object.keys(state.catOn)) state.catOn[k] = s.cat[k] ?? state.catOn[k];
  state.userHidden = unpackBits(s.hidden, a.elements.length);
  if (s.before) state.isolateSnap = { cat: { ...state.catOn, ...s.before.cat }, hidden: unpackBits(s.before.hidden, a.elements.length) };
  state.isolated = state.isolateSnap && s.isolated ? a.findById(s.isolated) : -1;
  if (!inQuiz) paintMark();
  $<HTMLInputElement>("#mirrorToggle").checked = s.mirrored;
  applyVisibility();
  setPlane(s.plane.kind);
  if (s.plane.kind !== "none") {
    $<HTMLInputElement>("#planePos").value = String(s.plane.pos);
    $<HTMLInputElement>("#planeFlip").checked = s.plane.flip;
    updatePlane();
  }
  if (!inQuiz && s.mode === "quiz") {
    setMode("quiz");
    if (s.quiz) restoreQuiz(s.quiz);
  }
  state.focused = s.focused && state.selection >= 0;
  if (state.selection >= 0) updateActions();
  // Last: the steps above may have started camera moves of their own.
  state.renderer.jump(s.camera);
  state.splitDismissed = s.layers == null; // it was together when the page was left
  if (!inQuiz && s.mode === "explore" && s.layers != null && state.isolated >= 0) openSplit(state.isolated, s.layers);
  updateSplitHint();
  const pane = $(".pane:not([hidden])");
  pane.scrollTop = s.scroll[pane.dataset.pane!] ?? 0;
  state.pendingScroll = s.scroll.inspector ?? 0;
  settleScroll();
  window.setTimeout(() => (state.pendingScroll = null), 8000);
}

export function bindSession(): void {
  // Leaving, reloading, or a phone putting the page away: save now rather than soon.
  window.addEventListener("pagehide", saveSession);
  document.addEventListener("visibilitychange", () => document.visibilityState === "hidden" && saveSession());
  for (const ev of ["click", "change", "scroll", "keyup"]) document.addEventListener(ev, touchSession, { capture: true, passive: true });
  // Once the user scrolls the panel themselves, leave it where they put it.
  for (const ev of ["wheel", "pointerdown", "keydown", "touchstart"]) {
    $("#inspector").addEventListener(ev, () => (state.pendingScroll = null), { capture: true, passive: true });
  }
}
