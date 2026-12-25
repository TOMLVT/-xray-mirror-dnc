/** Theme and language. */

import { $ } from "../dom";
import { t, type TextKey } from "../i18n";
import { state, storage } from "../state";
import { renderAll } from "./render";

export function applyTheme(persist = true): void {
  document.documentElement.dataset.theme = state.theme;
  const meta = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
  if (meta) meta.content = state.theme === "dark" ? "#090c13" : "#f4f7fb";
  const btn = $<HTMLButtonElement>("themeToggle");
  const label = t(state.theme === "dark" ? "theme.toLight" : "theme.toDark");
  btn.title = label;
  btn.setAttribute("aria-label", label);
  if (persist) {
    try {
      storage?.setItem("xr_theme", state.theme);
    } catch {
      /* ignore */
    }
  }
}

export function applyLanguage(): void {
  document.documentElement.lang = state.locale;
  for (const el of Array.from(document.querySelectorAll<HTMLElement>("[data-i18n]"))) {
    el.textContent = t(el.dataset.i18n as TextKey);
  }
  for (const btn of Array.from(document.querySelectorAll<HTMLButtonElement>("[data-lang]"))) {
    btn.classList.toggle("on", btn.dataset.lang === state.locale);
    btn.setAttribute("aria-pressed", String(btn.dataset.lang === state.locale));
  }
  $("benchBtn").textContent = state.recording ? t("bench.stop") : t("bench.start");
  applyTheme(false);
  renderAll();
}
