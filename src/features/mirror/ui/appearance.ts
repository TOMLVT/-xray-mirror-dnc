/** Light and dark theme, and the interface language. */

import { aiCalibrationEl, aiNoChangesEl, aiResultEl, stageBadge, themeMeta, themeToggle } from "../app/dom";
import { state, storage, type Theme, THEME_KEY } from "../app/state";
import { type MessageKey, t } from "../i18n";
import { describeCalibration } from "./aiCalibration";
import { renderAiResult, renderAiState } from "./aiPanel";
import { renderAtlas } from "./atlasList";
import { renderPointerLabel } from "./organPointer";
import { renderPatientPanel } from "./patientPanel";
import { renderReadout } from "./readout";
import { renderValueLabels } from "./settingsPanel";
import { renderStatus } from "./status";

function renderThemeControl(): void {
  document.documentElement.dataset.theme = state.theme;
  if (themeMeta) themeMeta.content = state.theme === "dark" ? "#090c13" : "#f4f7fb";
  const label = t(state.locale, state.theme === "dark" ? "theme.toLight" : "theme.toDark");
  themeToggle.title = label;
  themeToggle.setAttribute("aria-label", label);
}

export function applyTheme(next: Theme, persist = true): void {
  state.theme = next;
  renderThemeControl();
  if (persist) {
    try {
      storage?.setItem(THEME_KEY, state.theme);
    } catch {
      /* storage unavailable: preference stays in memory */
    }
  }
}

export function applyLanguage(): void {
  document.documentElement.lang = state.locale;
  renderThemeControl();
  for (const el of Array.from(document.querySelectorAll<HTMLElement>("[data-i18n]"))) {
    el.textContent = t(state.locale, el.dataset.i18n as MessageKey);
  }
  for (const el of Array.from(document.querySelectorAll<HTMLElement>("[data-i18n-title]"))) {
    const text = t(state.locale, el.dataset.i18nTitle as MessageKey);
    el.title = text;
    el.setAttribute("aria-label", text);
  }
  for (const el of Array.from(document.querySelectorAll<HTMLElement>("[data-i18n-aria]"))) {
    el.setAttribute("aria-label", t(state.locale, el.dataset.i18nAria as MessageKey));
  }
  for (const button of Array.from(document.querySelectorAll<HTMLButtonElement>("[data-lang]"))) {
    button.classList.toggle("on", button.dataset.lang === state.locale);
    button.setAttribute("aria-pressed", String(button.dataset.lang === state.locale));
  }
  renderStatus();
  renderValueLabels();
  renderAtlas();
  if (state.lastMetrics) renderReadout(state.lastMetrics);
  if (state.mode !== "idle") stageBadge.textContent = t(state.locale, state.mode === "demo" ? "stage.demo" : "stage.live");
  renderAiState();
  if (state.lastAiAnalysis) renderAiResult(state.lastAiAnalysis);
  else if (state.aiApplied && !aiResultEl.hidden) aiNoChangesEl.textContent = t(state.locale, "ai.applied");
  if (state.vlmCalibration) aiCalibrationEl.textContent = describeCalibration(state.vlmCalibration);
  renderPointerLabel();
  renderPatientPanel();
  state.engine?.setLocale(state.locale);
}
