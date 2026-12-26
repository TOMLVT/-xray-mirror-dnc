/** The sidebar: a rail of icons, and beside it the page of the one chosen; a drawer on narrow screens. */

import { $, $$ } from "../app/dom";
import { openFilms, setMode } from "../app/modes";
import { isNarrow, state, tr } from "../app/state";
import { INSP_MINI_KEY, MINI_KEY, PAGE_KEY, store, tabStore } from "../app/storage";
import type { AtlasKey } from "../i18n";
import { goHome } from "../practice/controller";
import { renderShelf } from "../board/shelf";
import { renderPracticePane } from "../practice/panel";
import { openCatalog } from "../viewer/catalogMode";
import { syncSearch } from "./search";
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

/** The button of a page. The library has two pages: a small one beside an open file, and a full one.
 *  When a practice file is open, its pages and layers live together under the single Layers rail item. */
const buttonOf = (tab: string): string =>
  tab === "shelf" ? "catalog" : tab === "practice" && state.file ? "layers" : tab;
export const sideItem = (tab: string): HTMLElement | undefined => $$(".side-item").find((b) => b.dataset.tab === buttonOf(tab));

/** Put a tool's controls on the page, whether or not the page is in view. */
export function showTab(tab: string): void {
  if (!sideItem(tab)) return;
  sideTab = tab;
  for (const p of $$(".pane")) p.hidden = p.dataset.pane !== tab;
  for (const b of $$(".side-item")) {
    const on = b.dataset.tab === buttonOf(tab);
    b.classList.toggle("on", on);
    if (on) b.setAttribute("aria-current", "page");
    else b.removeAttribute("aria-current");
  }
  $("#sidebar").dataset.page = tab;
  const fullBtn = document.querySelector<HTMLButtonElement>("#btnFullCatalog");
  if (fullBtn) fullBtn.hidden = tab !== "shelf";
  nameSidePage();
  if (tab === "practice") renderPracticePane();
  if (tab === "shelf") renderShelf();
  syncSearch();
  if (tab === "tree" && state.selection >= 0) revealInTree(state.selection);
}

const TITLES: Record<string, AtlasKey> = { practice: "practice.title", layers: "tab.layers", tree: "tab.tree", catalog: "tab.catalog", shelf: "tab.catalog", sections: "tab.sections", films: "mode.film" };

/** The page's title, and the film list, which is written in the current language. */
export function nameSidePage(): void {
  $("#sideTitle").textContent = tr(TITLES[sideTab]);
  if (sideTab === "films") {
    state.films.renderMenu($("#filmMenu"), (id) => openFilms(id));
  }
}

/** The sidebar is folded down to its icons (never in the drawer of a narrow screen). */
let sideMini = false;
export const isSideMini = (): boolean => sideMini;
/** Counts the moves, so one that was overtaken by the next does not settle the layout. */
let sideMove = 0;

/** The right inspector panel is slid shut (desktop only). */
let inspMini = false;
export const isInspMini = (): boolean => inspMini;
let inspMove = 0;

export function nameSideToggle(): void {
  const btn = $("#sideToggle");
  btn.title = tr(sideMini ? "side.expand" : "side.collapse");
  btn.setAttribute("aria-label", btn.title);
  btn.setAttribute("aria-expanded", String(!sideMini));
  for (const b of $$(".side-item")) b.title = tr(TITLES[b.dataset.tab!]);
  nameInspToggle();
}

export function nameInspToggle(): void {
  const toggle = document.querySelector<HTMLButtonElement>("#inspToggle");
  const reopen = document.querySelector<HTMLButtonElement>("#inspReopen");
  if (toggle) {
    toggle.title = tr(inspMini ? "insp.expand" : "insp.collapse");
    toggle.setAttribute("aria-label", toggle.title);
    toggle.setAttribute("aria-expanded", String(!inspMini));
  }
  if (reopen) {
    reopen.title = tr("insp.expand");
    reopen.setAttribute("aria-label", reopen.title);
    reopen.setAttribute("aria-expanded", String(!inspMini));
  }
}

/**
 * Slide the right inspector panel closed or open. Uses the same zero-lag pattern as `setSideMini`:
 * the WebGL canvas resizes once (before closing, or after opening), while the panel itself slides
 * on the GPU with `transform: translateX`.
 */
export function setInspMini(mini: boolean, animate = true): void {
  if (mini === inspMini) return;
  inspMini = mini;
  const move = ++inspMove;
  const app = $("#app");
  const reduced = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
  const settle = (roomy: boolean, moving: boolean): void => {
    app.classList.add("insp-still");
    app.classList.toggle("insp-roomy", roomy);
    app.classList.toggle("insp-moving", moving);
    state.renderer.renderNow();
    void getComputedStyle($("#stage")).getPropertyValue("--shift-r");
    void getComputedStyle($("#inspector")).transform;
    app.classList.remove("insp-still");
  };
  if (!animate || reduced) {
    app.classList.toggle("insp-mini", mini);
    settle(mini, false);
  } else {
    if (mini && !app.classList.contains("insp-roomy")) settle(true, true);
    app.classList.add("insp-moving");
    app.classList.toggle("insp-mini", mini);
    const moves = [...$("#inspector").getAnimations(), ...$("#stage").getAnimations()];
    void Promise.allSettled(moves.map((a) => a.finished)).then(() => {
      if (move === inspMove) settle(inspMini, false);
    });
  }
  nameInspToggle();
}

export function toggleInspMini(): void {
  setInspMini(!inspMini);
  store.set(INSP_MINI_KEY, inspMini ? "1" : "");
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

/** Show the page of a tool; `focus` moves the keyboard there too. */
export function openSidePage(tab: string, focus = true): void {
  if (tab === "practice" && !state.file) {
    goHome();
    return;
  }
  if (tab === "layers" && state.file) tab = "practice"; // open file merges pages + layers into the single Layers rail item
  if (tab === "catalog" && state.file) tab = "shelf"; // beside the page, so that things can be dragged onto it
  if ((state.mode === "catalog" && tab !== "catalog") || state.mode === "film" || state.mode === "home") setMode("explore");
  showSidePage(tab);
  if (focus) sideItem(tab)!.focus({ preventScroll: true });
  if (tab === "catalog") openCatalog();
}

/** The small library, wherever one is. */
export function openLibrary(): void {
  openSidePage("shelf", false);
  if (isNarrow()) openDrawer("left");
}

/** The page itself, unfolding the sidebar for it. */
export function showSidePage(tab: string): void {
  showTab(tab);
  tabStore.set(PAGE_KEY, tab);
  if (sideMini && !isNarrow()) toggleSideMini();
}
