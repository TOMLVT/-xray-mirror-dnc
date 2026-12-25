/** The organ a fingertip points at, and its explanation. */

import { ORGAN_BY_ID } from "@/constants/organs";
import type { TrackingMetrics } from "@/types/common.types";
import { requestAiAnalysis } from "../api/ai";
import { aiPointerEl } from "../app/dom";
import { state } from "../app/state";
import { t } from "../i18n";
import { calibrating } from "./aiCalibration";
import { buildAiPayload } from "./aiPanel";

let explainingOrgan = false;
let lastPointerOrgan: string | null = null;
let pointerStableSince = 0;
let explainedOrgan: string | null = null;
let explainedAt = 0;
let pointerExplanation = "";

export function organDisplayName(id: string): string {
  const organ = ORGAN_BY_ID[id];
  return organ ? organ.name[state.locale] : id;
}

export function renderPointerLabel(): void {
  if (!lastPointerOrgan) {
    aiPointerEl.hidden = true;
    return;
  }
  const name = organDisplayName(lastPointerOrgan);
  aiPointerEl.hidden = false;
  aiPointerEl.textContent = pointerExplanation
    ? t(state.locale, "ai.pointerExplanation", { organ: name, text: pointerExplanation })
    : t(state.locale, "ai.pointing", { organ: name });
}

/** Layer-2 interactive helper: explain the pointed organ; organ picking itself is local (Layer 1). */
async function explainPointerOrgan(id: string): Promise<void> {
  if (explainingOrgan || calibrating || state.aiBusy || !state.engine || state.mode === "idle") return;
  explainingOrgan = true;
  explainedOrgan = id;
  explainedAt = performance.now();
  try {
    const payload = await buildAiPayload("organ", id);
    const response = await requestAiAnalysis(payload);
    if (lastPointerOrgan === id) {
      const text = response.analysis.summary || response.analysis.bodyState || response.analysis.calibration.userFeedback;
      pointerExplanation = text;
      renderPointerLabel();
    }
  } catch {
    /* pointer explanation is best-effort; leave the local organ pick visible */
  } finally {
    explainingOrgan = false;
  }
}

export function updatePointerState(m: TrackingMetrics): void {
  const id = m.pointerOrgan;
  if (id !== lastPointerOrgan) {
    lastPointerOrgan = id;
    pointerStableSince = performance.now();
    pointerExplanation = "";
  }
  renderPointerLabel();
  const now = performance.now();
  if (
    id &&
    state.aiAuto &&
    !explainingOrgan &&
    !calibrating &&
    !state.aiBusy &&
    now - pointerStableSince > 650 &&
    (explainedOrgan !== id || now - explainedAt > 12_000)
  ) {
    void explainPointerOrgan(id);
  }
}
