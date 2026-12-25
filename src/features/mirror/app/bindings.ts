/** Connects the page's buttons and inputs to the modules that do the work. */

import { applyPreset, LAYER_KEYS, NUMERIC_RANGES, resetFit } from "@/services/settings";
import type { PresetKey, Settings } from "@/types/common.types";
import { startCamera, stopSession } from "../session/camera";
import { describeCalibration, scheduleAutoCalibration, stopAutoCalibration } from "../ui/aiCalibration";
import { analyzeWithAi, applyAiSuggestions } from "../ui/aiPanel";
import { applyLanguage, applyTheme } from "../ui/appearance";
import { loadPatientDemo, loadPatientFiles } from "../ui/patientPanel";
import { SLIDER_KEYS, syncUI } from "../ui/settingsPanel";
import { takeSnapshot, toggleFullscreen } from "../ui/snapshot";
import { initStageZoom } from "../ui/stageZoom";
import {
  $,
  aiAnalyzeBtn,
  aiApplyBtn,
  aiAutoEl,
  aiCalibrationEl,
  organSourceButtons,
  patientFilesInput,
  revealSelect,
  startBtn,
  themeToggle,
} from "./dom";
import { AI_AUTO_KEY, persist, state, storage } from "./state";

export function bindControls(): void {
  for (const key of LAYER_KEYS) {
    $<HTMLInputElement>("L_" + key).addEventListener("change", (event) => {
      state.settings[key] = (event.target as HTMLInputElement).checked;
      persist();
      state.engine?.refresh();
    });
  }
  for (const button of Array.from(document.querySelectorAll<HTMLButtonElement>("[data-preset]"))) {
    button.addEventListener("click", () => {
      state.settings = applyPreset(state.settings, button.dataset.preset as PresetKey);
      persist();
      syncUI();
      state.engine?.refresh();
    });
  }
  for (const button of Array.from($("style").children)) {
    button.addEventListener("click", () => {
      state.settings.style = (button as HTMLElement).dataset.style === "solid" ? "solid" : "xray";
      persist();
      syncUI();
      state.engine?.refresh();
    });
  }
  for (const key of SLIDER_KEYS) {
    const input = $<HTMLInputElement>(key);
    input.addEventListener("input", () => {
      const value = Number.parseFloat(input.value);
      if (!Number.isFinite(value)) return;
      const [min, max] = NUMERIC_RANGES[key];
      state.settings[key] = Math.min(max, Math.max(min, value));
      persist();
      syncUI();
      if (key === "bright") state.engine?.refresh();
    });
  }
  $<HTMLInputElement>("labels").addEventListener("change", (event) => {
    state.settings.labels = (event.target as HTMLInputElement).checked;
    persist();
  });
  revealSelect.addEventListener("change", () => {
    state.settings.reveal = revealSelect.value as Settings["reveal"];
    state.settings.cut = 0.5;
    persist();
    syncUI();
    state.engine?.refresh();
  });
  $<HTMLInputElement>("showdata").addEventListener("change", (event) => {
    state.settings.showdata = (event.target as HTMLInputElement).checked;
    persist();
    syncUI();
  });
  themeToggle.addEventListener("click", () => {
    applyTheme(state.theme === "dark" ? "light" : "dark");
  });
  aiAutoEl.addEventListener("change", () => {
    state.aiAuto = aiAutoEl.checked;
    try {
      storage?.setItem(AI_AUTO_KEY, state.aiAuto ? "1" : "0");
    } catch {
      /* storage unavailable: preference stays in memory */
    }
    if (state.aiAuto) {
      aiCalibrationEl.hidden = Boolean(state.vlmCalibration);
      if (state.vlmCalibration) aiCalibrationEl.textContent = describeCalibration(state.vlmCalibration);
      scheduleAutoCalibration(500);
    } else {
      stopAutoCalibration();
    }
  });
  $<HTMLButtonElement>("fitreset").addEventListener("click", () => {
    state.settings = resetFit(state.settings);
    persist();
    syncUI();
  });
  for (const button of Array.from(document.querySelectorAll<HTMLButtonElement>("[data-lang]"))) {
    button.addEventListener("click", () => {
      state.locale = button.dataset.lang === "en" ? "en" : "vi";
      state.settings.locale = state.locale;
      persist();
      applyLanguage();
    });
  }
  startBtn.addEventListener("click", () => {
    void startCamera();
  });
  initStageZoom();
  $<HTMLButtonElement>("stopBtn").addEventListener("click", () => {
    stopSession();
  });
  $<HTMLButtonElement>("snapshotBtn").addEventListener("click", () => {
    void takeSnapshot();
  });
  $<HTMLButtonElement>("fullscreenBtn").addEventListener("click", () => {
    void toggleFullscreen();
  });
  aiAnalyzeBtn.addEventListener("click", () => {
    void analyzeWithAi();
  });
   aiApplyBtn.addEventListener("click", () => {
    applyAiSuggestions();
  });
  for (const button of organSourceButtons) {
    button.addEventListener("click", () => {
      state.settings.organSource = button.dataset.organSource === "patient" ? "patient" : "reference";
      persist();
      syncUI();
      state.engine?.refresh();
      if (state.settings.organSource === "patient" && !state.patientStudy && !state.patientLoading) void loadPatientDemo();
    });
  }
  patientFilesInput.addEventListener("change", () => {
    const files = patientFilesInput.files;
    if (files && files.length) void loadPatientFiles(files).finally(() => (patientFilesInput.value = ""));
  });
}
