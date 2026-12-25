/** Shows the current settings in the control panel. */

import { LAYER_KEYS, type NumericSettingKey } from "@/services/settings";
import { $, aiAutoEl, cutLabel, cutRow, dataEl, revealSelect } from "../app/dom";
import { state } from "../app/state";
import { t } from "../i18n";
import { renderPatientPanel } from "./patientPanel";

export const SLIDER_KEYS: readonly NumericSettingKey[] = [
  "bright", "real", "feather", "cut", "fs", "fw", "fh", "fd", "fx", "fy", "fz",
];

export function renderValueLabels(): void {
  for (const key of ["fs", "fw", "fh", "fd"] as const) {
    $(key + "v").textContent = `${Math.round(state.settings[key] * 100)}%`;
  }
  for (const key of ["fx", "fy", "fz"] as const) {
    $(key + "v").textContent = `${state.settings[key] > 0 ? "+" : ""}${state.settings[key].toFixed(1)} cm`;
  }
  $("featherv").textContent = `${Math.round(state.settings.feather * 100)}%`;
  cutLabel.textContent = t(state.locale, state.settings.reveal === "lens" ? "mixed.lensSize" : "mixed.cut");
}

export function syncUI(): void {
  for (const key of LAYER_KEYS) {
    $<HTMLInputElement>("L_" + key).checked = state.settings[key];
  }
  for (const button of Array.from($("style").children)) {
    button.classList.toggle("on", (button as HTMLElement).dataset.style === state.settings.style);
  }
  for (const key of SLIDER_KEYS) {
    $<HTMLInputElement>(key).value = String(state.settings[key]);
  }
  $<HTMLInputElement>("labels").checked = state.settings.labels;
  revealSelect.value = state.settings.reveal;
  $<HTMLInputElement>("showdata").checked = state.settings.showdata;
  aiAutoEl.checked = state.aiAuto;
  dataEl.hidden = !state.settings.showdata;
  if (!state.settings.showdata) dataEl.textContent = "";
  cutRow.hidden = state.settings.reveal === "whole";
  renderValueLabels();
  renderPatientPanel();
}
