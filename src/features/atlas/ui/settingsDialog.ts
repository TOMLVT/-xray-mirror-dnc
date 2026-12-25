/** Settings: one dialog, a grouped list of sections on the left and the open section on the right. */

import { $, $$ } from "../app/dom";
import { saveImage } from "../viewer/saveImage";
import {
  type FontPref,
  markFontButtons,
  markThemeButtons,
  setAccentPref,
  setFontPref,
  setThemePref,
  type ThemePref,
  warmFonts,
} from "./appearance";
import { currentSex } from "./sexSwitch";
import { renderAtlasList } from "./status";

type SettingsSection = "general" | "image" | "data" | "orient" | "keys" | "about";

/** Opens or shuts one body's group in the About page's data sources. */
export function toggleSources(section: HTMLElement, open: boolean): void {
  section.classList.toggle("open", open);
  section.querySelector(".src-toggle")!.setAttribute("aria-expanded", String(open));
}

export function showSettingsSection(sec: SettingsSection): void {
  for (const b of $$("#settingsDialog [data-set]")) {
    const on = b.dataset.set === sec;
    b.classList.toggle("on", on);
    if (on) b.setAttribute("aria-current", "page");
    else b.removeAttribute("aria-current");
  }
  for (const p of $$("#settingsDialog [data-panel]")) p.hidden = p.dataset.panel !== sec;
  movePill();
  if (sec === "data") {
    $("#dlError").textContent = "";
    renderAtlasList();
  } else if (sec === "about") {
    // Start with the sources of the body on screen.
    for (const s of $$("[data-src-sex]")) toggleSources(s, s.dataset.srcSex === currentSex);
  }
  $(".set-main").scrollTop = 0;
}

export function openSettings(sec: SettingsSection = "general"): void {
  showSettingsSection(sec);
  const dlg = $<HTMLDialogElement>("#settingsDialog");
  settingsClosing?.(); // reopened during the close animation: stay open
  if (!dlg.open) {
    dlg.showModal();
    // Focus the content pane (no ring) rather than the first menu item; Tab still walks the controls.
    $(".set-main").focus({ preventScroll: true });
  }
  movePill(true);
}

/** Slide the shared highlight under the selected section; jump without animating when the dialog first opens. */
export function movePill(instant = false): void {
  const pill = $(".set-nav-pill");
  const on = $("#settingsDialog [data-set].on");
  if (!on || !on.offsetParent) return;
  pill.classList.toggle("instant", instant);
  pill.style.transform = `translate(${on.offsetLeft}px, ${on.offsetTop}px)`;
  pill.style.width = `${on.offsetWidth}px`;
  pill.style.height = `${on.offsetHeight}px`;
  if (instant) void pill.offsetWidth; // apply the jump before transitions come back
  pill.classList.remove("instant");
}

/** Pending animated close, so reopening mid-close can call it off. */
let settingsClosing: (() => void) | null = null;

/** Close with the exit animation (sheet sinks and fades, backdrop clears), then really close the dialog. */
export function closeSettings(): void {
  const dlg = $<HTMLDialogElement>("#settingsDialog");
  if (!dlg.open || settingsClosing) return;
  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
    dlg.close();
    return;
  }
  const cancel = (): void => {
    clearTimeout(timer);
    dlg.removeEventListener("animationend", onEnd);
    dlg.classList.remove("closing");
    settingsClosing = null;
  };
  const onEnd = (e: AnimationEvent): void => {
    if (e.target !== dlg) return; // ignore the panels' own animations bubbling up
    cancel();
    dlg.close();
  };
  dlg.addEventListener("animationend", onEnd);
  // Safety net: close anyway if the animation never reports back (tab hidden, styles missing).
  const timer = setTimeout(() => {
    cancel();
    dlg.close();
  }, 400);
  settingsClosing = cancel;
  dlg.classList.add("closing");
}

export function bindSettings(): void {
  warmFonts();
  const dlg = $<HTMLDialogElement>("#settingsDialog");
  $("#btnSettings").addEventListener("click", () => openSettings());
  $("#setClose").addEventListener("click", closeSettings);
  window.addEventListener("resize", () => {
    if (dlg.open) movePill(true);
  });
  // However it closed (even a second quick Esc the browser forces through), leave no half-closed state behind.
  dlg.addEventListener("close", () => settingsClosing?.());
  // Esc goes through the same animated close instead of vanishing at once.
  dlg.addEventListener("cancel", (e) => {
    e.preventDefault();
    closeSettings();
  });
  // A click on the dimmed backdrop (outside the box) closes it too.
  dlg.addEventListener("click", (e) => {
    if (e.target === dlg) closeSettings();
  });
  for (const s of $$("[data-src-sex]")) {
    s.querySelector(".src-toggle")!.addEventListener("click", () => toggleSources(s, !s.classList.contains("open")));
  }
  for (const b of $$("#settingsDialog [data-set]")) b.addEventListener("click", () => showSettingsSection(b.dataset.set as SettingsSection));
  for (const b of $$("[data-theme-set]")) b.addEventListener("click", () => setThemePref(b.dataset.themeSet as ThemePref));
  for (const b of $$("[data-font-set]")) b.addEventListener("click", () => setFontPref(b.dataset.fontSet as FontPref));
  for (const b of $$("button[data-accent]")) b.addEventListener("click", () => setAccentPref(b.dataset.accent!));
  // The rainbow swatch wraps a native colour picker: the accent follows it live.
  const pick = $<HTMLInputElement>("#accentCustom");
  pick.addEventListener("input", () => setAccentPref(pick.value));
  markFontButtons();
  $("#btnShot").addEventListener("click", () => {
    closeSettings();
    saveImage();
  });
  markThemeButtons();
}
