/** AI analysis panel: asking for an analysis, showing it and applying its suggestions. */

import { structureName, STRUCTURES } from "@/constants/anatomy";
import type { Settings } from "@/types/common.types";
import {
  type AiAnalysis,
  type AiAnalyzePayload,
  type AiPatchKey,
  applySettingsPatch,
  buildSettingsPatch,
  formatSettingValue,
  requestAiAnalysis,
  settingsSnapshot,
} from "../api/ai";
import {
  aiAnalyzeBtn,
  aiApplyBtn,
  aiBodyStateEl,
  aiBodyWrap,
  aiChangesEl,
  aiChangesWrap,
  aiIssuesEl,
  aiIssuesWrap,
  aiModelEl,
  aiNextEl,
  aiNextWrap,
  aiNoChangesEl,
  aiResultEl,
  aiScoreBar,
  aiScoreEl,
  aiStateEl,
  aiStructuresEl,
  aiStructuresWrap,
  aiSummaryEl,
  video,
} from "../app/dom";
import { persist, state } from "../app/state";
import { type MessageKey, t } from "../i18n";
import { patientStudySummary } from "../patient/patientStudy";
import { applyVlmCalibration } from "./aiCalibration";
import { syncUI } from "./settingsPanel";
import { showToast } from "./status";

let pendingAiPatch: Partial<Settings> | null = null;
let aiStateInfo: { key: MessageKey; msg?: string; error: boolean } | null = null;

const AI_FIELD_LABELS: Record<AiPatchKey, MessageKey> = {
  skull: "layer.skull",
  brain: "layer.brain",
  muscles: "layer.muscles",
  eyes: "layer.eyes",
  outline: "layer.outline",
  hands: "layer.hands",
  body: "layer.body",
  respiratory: "layer.respiratory",
  cardiovascular: "layer.cardiovascular",
  digestive: "layer.digestive",
  urinary: "layer.urinary",
  labels: "layer.labels",
  style: "panels.look",
  reveal: "mixed.reveal",
  bright: "look.brightness",
  real: "mixed.real",
  feather: "mixed.feather",
  cut: "mixed.cut",
  fs: "fit.fs",
  fw: "fit.fw",
  fh: "fit.fh",
  fd: "fit.fd",
  fx: "fit.fx",
  fy: "fit.fy",
  fz: "fit.fz",
};

export function syncAiControls(): void {
  aiAnalyzeBtn.disabled = state.mode === "idle" || state.aiBusy;
  aiApplyBtn.disabled = state.aiBusy;
}

export function renderAiState(): void {
  if (!aiStateInfo) {
    aiStateEl.hidden = true;
    return;
  }
  aiStateEl.hidden = false;
  aiStateEl.className = aiStateInfo.error ? "ai-state error" : "ai-state";
  aiStateEl.textContent = t(state.locale, aiStateInfo.key, aiStateInfo.msg !== undefined ? { msg: aiStateInfo.msg } : undefined);
}

function setAiState(info: { key: MessageKey; msg?: string; error: boolean } | null): void {
  aiStateInfo = info;
  renderAiState();
}

function renderAiChanges(appliedMessage?: MessageKey): void {
  aiChangesEl.textContent = "";
  aiChangesWrap.hidden = false;
  const entries = Object.entries(pendingAiPatch ?? {}) as [AiPatchKey, unknown][];
  if (entries.length === 0) {
    aiApplyBtn.hidden = true;
    aiNoChangesEl.hidden = false;
    aiNoChangesEl.textContent = t(state.locale, appliedMessage ?? "ai.noChanges");
    return;
  }
  aiNoChangesEl.hidden = true;
  aiApplyBtn.hidden = false;
  for (const [key, next] of entries) {
    const li = document.createElement("li");
    const label = document.createElement("span");
    label.textContent = t(state.locale, AI_FIELD_LABELS[key]);
    const value = document.createElement("b");
    value.textContent = `${formatSettingValue(key, state.settings[key], state.locale)} → ${formatSettingValue(key, next, state.locale)}`;
    li.append(label, value);
    aiChangesEl.append(li);
  }
}

export function renderAiResult(analysis: AiAnalysis): void {
  state.lastAiAnalysis = analysis;
  state.aiApplied = false;
  aiResultEl.hidden = false;
  aiScoreEl.textContent = String(analysis.alignmentScore);
  aiScoreBar.style.width = `${analysis.alignmentScore}%`;

  aiSummaryEl.textContent = analysis.summary;
  aiSummaryEl.hidden = !analysis.summary;

  aiBodyWrap.hidden = !analysis.bodyState;
  aiBodyStateEl.textContent = analysis.bodyState;

  aiIssuesWrap.hidden = analysis.issues.length === 0;
  aiIssuesEl.textContent = "";
  for (const issue of analysis.issues) {
    const card = document.createElement("div");
    card.className = "ai-issue";
    const title = document.createElement("strong");
    title.textContent = issue.title;
    card.append(title);
    if (issue.detail) {
      const detail = document.createElement("p");
      detail.textContent = issue.detail;
      card.append(detail);
    }
    if (issue.fix) {
      const fix = document.createElement("p");
      fix.className = "fix";
      fix.textContent = `→ ${issue.fix}`;
      card.append(fix);
    }
    aiIssuesEl.append(card);
  }

  aiNextWrap.hidden = !analysis.nextStep;
  aiNextEl.textContent = analysis.nextStep;

  const knownStructures = analysis.structures.filter((name) => name in STRUCTURES);
  aiStructuresWrap.hidden = knownStructures.length === 0;
  aiStructuresEl.textContent = "";
  for (const name of knownStructures) {
    const chip = document.createElement("span");
    chip.textContent = structureName(name, state.locale);
    aiStructuresEl.append(chip);
  }

  pendingAiPatch = buildSettingsPatch(analysis.settings, state.settings);
  renderAiChanges();
}

export function applyAiSuggestions(): void {
  if (!pendingAiPatch) return;
  state.settings = applySettingsPatch(state.settings, pendingAiPatch);
  persist();
  syncUI();
  state.engine?.refresh();
  pendingAiPatch = null;
  state.lastAiAnalysis = null;
  state.aiApplied = true;
  renderAiChanges("ai.applied");
  showToast(t(state.locale, "ai.applied"));
}

export async function buildAiPayload(
  task: "analyze" | "calibrate" | "organ",
  focusOrgan?: string,
): Promise<AiAnalyzePayload> {
  const eng = state.engine;
  if (!eng) throw new Error("Engine is not ready");
  let imageDataUrl: string | undefined;
  try {
    imageDataUrl = await eng.captureDataUrl(state.mode === "live" ? video : null);
  } catch {
    imageDataUrl = undefined;
  }
  return {
    locale: state.locale,
    mode: state.mode === "demo" ? "demo" : "live",
    task,
    ...(focusOrgan ? { focusOrgan } : {}),
    metrics: state.lastMetrics,
    settings: settingsSnapshot(state.settings),
    structures: Object.keys(STRUCTURES),
    frame: { width: eng.width, height: eng.height },
    ...(imageDataUrl ? { imageDataUrl } : {}),
    ...(state.patientStudy
      ? { patientStudy: patientStudySummary(state.patientStudy.manifest, state.patientStudy.registration) }
      : {}),
  };
}

export async function analyzeWithAi(): Promise<void> {
  if (state.aiBusy || state.mode === "idle" || !state.engine) return;
  state.aiBusy = true;
  syncAiControls();
  aiResultEl.hidden = true;
  state.lastAiAnalysis = null;
  state.aiApplied = false;
  setAiState({ key: "ai.capturing", error: false });

  const controller = new AbortController();
  const timeout = window.setTimeout(() => controller.abort(), 65_000);
  try {
    const payload = await buildAiPayload("analyze", state.lastMetrics?.pointerOrgan ?? undefined);
    setAiState({ key: "ai.thinking", error: false });
    const response = await requestAiAnalysis(payload, controller.signal);
    aiModelEl.textContent = response.model ? t(state.locale, "ai.model", { model: response.model }) : "";
    applyVlmCalibration(response.analysis.calibration);
    setAiState(null);
    renderAiResult(response.analysis);
  } catch (error) {
    if (controller.signal.aborted) {
      setAiState({ key: "ai.timeout", error: true });
    } else {
      setAiState({
        key: "ai.error",
        error: true,
        msg: error instanceof Error ? error.message : String(error),
      });
    }
  } finally {
    window.clearTimeout(timeout);
    state.aiBusy = false;
    syncAiControls();
  }
}
