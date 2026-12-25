/** The bar along the stage's bottom edge: height, zoom and viewpoints. */

import { $ } from "../app/dom";
import { state } from "../app/state";
import { visibleBox } from "./selection";

/** The slide gesture keeps the view centre between the lowest and highest visible structure. */
export function updateSlideRange(): void {
  if (state.split.open) {
    state.renderer.slideRange = state.split.slideRange();
    return;
  }
  const b = visibleBox();
  state.renderer.slideRange = b ? [b[1], b[4]] : null;
}

const NAV_STEPS = 1000;

/** The bar along the stage's bottom edge: a feet-to-head height slider, zoom buttons and viewpoints. */
export function bindStageNav(): void {
  const rail = $<HTMLInputElement>("#navHeight");
  rail.addEventListener("pointerdown", updateSlideRange);
  rail.addEventListener("focus", updateSlideRange);
  rail.addEventListener("input", () => {
    if (state.split.open) {
      state.split.moveToFraction(Number(rail.value) / NAV_STEPS);
      return;
    }
    const [lo, hi] = state.renderer.slideRange ?? [0, 1];
    state.renderer.setHeight(lo + ((hi - lo) * Number(rail.value)) / NAV_STEPS);
  });
  const stage = $("#stage");
  for (const ev of ["pointermove", "pointerdown", "wheel", "touchstart"]) stage.addEventListener(ev, wakeStageNav, { passive: true });
  $(".stage-nav").addEventListener("focusin", wakeStageNav);
  $(".stage-nav").addEventListener("focusout", wakeStageNav);
  stage.addEventListener("pointerleave", (e) => {
    if (e.pointerType === "mouse") {
      clearTimeout(navTimer);
      navTimer = window.setTimeout(sleepStageNav, 500);
    }
  });
  wakeStageNav(); // show it briefly on load so people learn it is there
  $("#navZoomIn").addEventListener("click", () => state.renderer.zoom(0.8));
  $("#navZoomOut").addEventListener("click", () => state.renderer.zoom(1.25));
  $("#navFit").addEventListener("click", () => {
    if (!state.atlas) return;
    if (state.split.open) {
      state.split.refit();
      return;
    }
    state.renderer.camera.pitch = 0.02;
    state.renderer.frame(visibleBox(), true, true);
  });
}

// The rail slides in while the model is being handled and slides away after a short idle spell.
const NAV_IDLE_MS = 2200;
let navTimer = 0;

export function wakeStageNav(): void {
  const nav = $(".stage-nav");
  nav.classList.add("awake");
  clearTimeout(navTimer);
  navTimer = window.setTimeout(sleepStageNav, NAV_IDLE_MS);
}

function sleepStageNav(): void {
  const nav = $(".stage-nav");
  // Stay out while the pointer is on the rail or it has keyboard focus.
  if (nav.matches(":hover") || nav.contains(document.activeElement)) {
    navTimer = window.setTimeout(sleepStageNav, NAV_IDLE_MS);
    return;
  }
  nav.classList.remove("awake");
}

/** Keep the rail's thumb where the view centre is. */
export function syncStageNav(): void {
  const rail = $<HTMLInputElement>("#navHeight");
  if (document.activeElement === rail && rail.matches(":active")) return;
  const v = String(Math.round(state.renderer.heightFraction() * NAV_STEPS));
  if (rail.value !== v) rail.value = v;
}
