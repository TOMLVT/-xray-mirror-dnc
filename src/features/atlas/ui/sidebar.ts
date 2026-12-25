/** The sidebar: a list of tools, each sliding its page in; drawers on narrow screens. */

import { $, $$ } from "../app/dom";
import { openFilms, setMode } from "../app/modes";
import { state, tr } from "../app/state";
import { MINI_KEY, PAGE_KEY, store, tabStore } from "../app/storage";
import { openCatalog } from "../viewer/catalogMode";
import { revealInTree } from "./tree";

export function openDrawer(side: "left" | "right"): void {
  const app = $("#app");
  app.dataset.left = side === "left" ? "open" : "closed";
  app.dataset.right = side === "right" ? "open" : "closed";
  $("#btnPanels").setAttribute("aria-expanded", String(side === "left"));
  $("#btnInfo").setAttribute("aria-expanded", String(side === "right"));
  $("#scrim").hidden = false;
}

export function closeDrawers(): void {
  const app = $("#app");
  app.dataset.left = "closed";
  app.dataset.right = "closed";
  $("#btnPanels").setAttribute("aria-expanded", "false");
  $("#btnInfo").setAttribute("aria-expanded", "false");
  $("#scrim").hidden = true;
}

export let sideTab = "layers";

export const sideItem = (tab: string): HTMLElement | undefined => $$(".side-item").find((b) => b.dataset.tab === tab);

/** Put a tool's controls on the page, whether or not the page is in view. */
export function showTab(tab: string): void {
  if (!sideItem(tab)) return;
  sideTab = tab;
  for (const p of $$(".pane")) p.hidden = p.dataset.pane !== tab;
  nameSidePage();
  if (tab === "tree" && state.selection >= 0) revealInTree(state.selection);
}

/** The page's title, and the film list, which is written in the current language. */
export function nameSidePage(): void {
  $("#sideTitle").textContent = sideItem(sideTab)!.textContent!.trim();
  if (sideTab === "films") {
    state.films.renderMenu($("#filmMenu"), (id) => openFilms(id));
  }
}

/** The sidebar is folded down to its icons (never in the drawer of a narrow screen). */
let sideMini = false;
/** Counts the moves, so one that was overtaken by the next does not settle the layout. */
let sideMove = 0;

export function nameSideToggle(): void {
  const btn = $("#sideToggle");
  btn.title = tr(sideMini ? "side.expand" : "side.collapse");
  btn.setAttribute("aria-label", btn.title);
  btn.setAttribute("aria-expanded", String(!sideMini));
  // With only the icons left, their names come up on hover.
  for (const b of $$(".side-item")) b.title = sideMini ? b.textContent!.trim() : "";
}

/**
 * Fold the sidebar down to its icons, or unfold it. While it moves, the 3D view has its larger size and only shifts
 * along; the layout (and the canvas) changes size once: before folding, or after unfolding.
 */
export function setSideMini(mini: boolean, animate = true): void {
  if (mini === sideMini) return;
  sideMini = mini;
  const move = ++sideMove;
  const app = $("#app");
  const settle = (roomy: boolean, moving: boolean): void => {
    app.classList.add("side-still");
    app.classList.toggle("side-roomy", roomy);
    app.classList.toggle("side-moving", moving);
    state.renderer.renderNow();
    void getComputedStyle($("#stage")).getPropertyValue("--shift"); // take this as the start of the move
    app.classList.remove("side-still");
  };
  if (!animate) {
    app.classList.toggle("side-mini", mini);
    settle(mini, false);
  } else {
    if (mini && !app.classList.contains("side-roomy")) settle(true, true);
    app.classList.add("side-moving");
    app.classList.toggle("side-mini", mini);
    const moves = [...$("#sidebar").getAnimations(), ...$("#stage").getAnimations()];
    void Promise.allSettled(moves.map((a) => a.finished)).then(() => {
      if (move === sideMove) settle(sideMini, false);
    });
  }
  nameSideToggle();
}

export function toggleSideMini(): void {
  setSideMini(!sideMini);
  store.set(MINI_KEY, sideMini ? "1" : "");
}

export function openSidePage(tab: string): void {
  if (state.mode === "catalog" && tab !== "catalog") setMode("explore");
  $("#sidebar").classList.add("in-page");
  showTab(tab);
  tabStore.set(PAGE_KEY, tab);
  if (sideMini) toggleSideMini();
  $("#sideBack").focus({ preventScroll: true });
  if (tab === "catalog") openCatalog();
}

export function closeSidePage(): void {
  if (state.mode === "catalog") setMode("explore");
  $("#sidebar").classList.remove("in-page");
  tabStore.set(PAGE_KEY, "");
  sideItem(sideTab)!.focus({ preventScroll: true });
}
