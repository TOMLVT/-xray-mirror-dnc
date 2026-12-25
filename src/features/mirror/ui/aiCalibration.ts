/** Automatic AI calibration in the background. */

import type { VlmCalibration } from "@/types/common.types";
import { requestAiAnalysis } from "../api/ai";
import { aiCalibrationEl } from "../app/dom";
import { state } from "../app/state";
import { type MessageKey, t } from "../i18n";
import { buildAiPayload } from "./aiPanel";
import { renderReadout } from "./readout";

let autoTimer = 0;
let autoAbort: AbortController | null = null;
export let calibrating = false;

export function stopAutoCalibration(): void {
  window.clearTimeout(autoTimer);
  autoTimer = 0;
  autoAbort?.abort();
  autoAbort = null;
}

export function scheduleAutoCalibration(delay = 2_000): void {
  window.clearTimeout(autoTimer);
  autoTimer = 0;
  if (!state.aiAuto || state.mode === "idle") return;
  autoTimer = window.setTimeout(() => void runAutoCalibration(), delay);
}

/** Layer-2 VLM background loop: async calibration + visual overlay QA, never inside the 60 FPS render. */
async function runAutoCalibration(): Promise<void> {
  if (!state.aiAuto) return;
  if (state.mode === "idle" || !state.engine || state.aiBusy || calibrating) {
    scheduleAutoCalibration(2_000);
    return;
  }
  calibrating = true;
  const controller = new AbortController();
  autoAbort = controller;
  const timeout = window.setTimeout(() => controller.abort(), 30_000);
  if (!state.vlmCalibration) {
    aiCalibrationEl.hidden = false;
    aiCalibrationEl.textContent = t(state.locale, "ai.calibrating");
  }
  try {
    const payload = await buildAiPayload("calibrate");
    if (!state.aiAuto) return;
    const response = await requestAiAnalysis(payload, controller.signal);
    if (!state.aiAuto) return;
    applyVlmCalibration(response.analysis.calibration);
  } catch (error) {
    if (state.aiAuto) {
      aiCalibrationEl.hidden = false;
      aiCalibrationEl.textContent = t(state.locale, "ai.calibrationError", {
        msg: error instanceof Error ? error.message : String(error),
      });
    }
  } finally {
    window.clearTimeout(timeout);
    if (autoAbort === controller) autoAbort = null;
    calibrating = false;
    if (state.aiAuto) scheduleAutoCalibration(2_000);
  }
}

export function describeCalibration(c: VlmCalibration): string {
  const loose = t(state.locale, c.looseClothingDetected ? "ai.looseYes" : "ai.looseNo");
  return t(state.locale, "ai.calibration", {
    type: t(state.locale, `ai.habitus.${c.bodyType}` as MessageKey),
    loose,
    x: c.torsoScaleAdjustment.scaleX.toFixed(2),
    y: c.torsoScaleAdjustment.scaleY.toFixed(2),
    z: c.torsoScaleAdjustment.scaleZ.toFixed(2),
    score: Math.round(c.overlayAlignmentScore * 100),
    feedback: c.userFeedback ? ` · ${c.userFeedback}` : "",
  });
}

export function applyVlmCalibration(calibration: VlmCalibration): void {
  state.vlmCalibration = calibration;
  state.engine?.setVlmCalibration(calibration);
  aiCalibrationEl.hidden = false;
  aiCalibrationEl.textContent = describeCalibration(calibration);
  if (state.settings.showdata && state.lastMetrics) renderReadout(state.lastMetrics);
}
