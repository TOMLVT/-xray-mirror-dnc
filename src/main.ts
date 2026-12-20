import "./styles.css";
import {
  applyPreset,
  BODY_RIG_LAYERS,
  bodyRigWanted,
  LAYER_KEYS,
  loadSettings,
  NUMERIC_RANGES,
  resetFit,
  saveSettings,
  type NumericSettingKey,
} from "./core/settings";
import type { Locale, PresetKey, Settings, TrackingMetrics, VlmCalibration } from "./core/types";
import { patientStudySummary } from "./core/patientStudy";
import {
  IDENTITY_VIEW,
  clampView,
  isIdentityView,
  panView,
  zoomViewAt,
  type ViewTransform,
} from "./core/viewZoom";
import { ORGAN_BY_ID } from "./core/organs";
import { atlasHref } from "./atlas/mirrorLink";
import { ATLAS_GROUPS, HAND_STRUCTURE, LAYER_COLORS, STRUCTURES, structureName } from "./core/anatomy";
import {
  applySettingsPatch,
  buildSettingsPatch,
  formatSettingValue,
  requestAiAnalysis,
  settingsSnapshot,
  type AiAnalysis,
  type AiAnalyzePayload,
  type AiPatchKey,
} from "./core/ai";
import { t, type MessageKey } from "./i18n";
import type { MirrorEngine } from "./engine/MirrorEngine";
import type { LoadedPatientStudy } from "./engine/patientLoader";
import { downsampleMask, type BodyInput, type BodyMask } from "./engine/mask";
import { applyCoverToLandmarks, coverCrop } from "./core/cover";
import {
  RING_BUFFER_FRAMES,
  TELEMETRY_CHANNEL,
  TELEMETRY_MODEL_VERSION,
  TELEMETRY_STORE_KEY,
  TelemetryBuffer,
  makeSessionId,
  type FrameMetrics,
  type StoredTelemetry,
  type TelemetryMessage,
} from "./core/telemetry";
import type { FaceLandmarker, HandLandmarker, ImageSegmenter, PoseLandmarker } from "@mediapipe/tasks-vision";

type Mode = "idle" | "live" | "demo";
type StatusClass = "" | "ok" | "bad";
type Theme = "light" | "dark";

interface Trackers {
  face: FaceLandmarker;
  hand: HandLandmarker | null;
  pose: PoseLandmarker | null;
  segmenter: ImageSegmenter | null;
}

const $ = <T extends HTMLElement>(id: string): T => {
  const el = document.getElementById(id);
  if (!el) throw new Error(`Missing #${id}`);
  return el as T;
};

const stage = $<HTMLDivElement>("stage");
const video = $<HTMLVideoElement>("video");
const glCanvas = $<HTMLCanvasElement>("gl");
const shadeCanvas = $<HTMLCanvasElement>("shade");
const hudCanvas = $<HTMLCanvasElement>("hud");
const intro = $<HTMLDivElement>("intro");
const startBtn = $<HTMLButtonElement>("start");
const statusEl = $<HTMLDivElement>("status");
const statusPanel = statusEl.closest(".status-panel") as HTMLElement;
const dataEl = $<HTMLPreElement>("data");
const atlasList = $<HTMLDivElement>("atlasList");
const atlasCount = $<HTMLSpanElement>("atlasCount");
const stageBar = $<HTMLDivElement>("stageBar");
const stageBadge = $<HTMLSpanElement>("stageBadge");
const toastEl = $<HTMLDivElement>("toast");
const sidebarToggle = $<HTMLButtonElement>("sidebarToggle");
const sidebarClose = $<HTMLButtonElement>("sidebarClose");
const sidebarBackdrop = $<HTMLDivElement>("sidebarBackdrop");
const sidebarEl = $<HTMLElement>("controlsSidebar");
const mobileQuery = window.matchMedia("(max-width: 980px)");
const revealSelect = $<HTMLSelectElement>("reveal");
const cutLabel = $<HTMLLabelElement>("cutlabel");
const cutRow = $<HTMLDivElement>("cutrow");
const aiAnalyzeBtn = $<HTMLButtonElement>("aiAnalyze");
const aiApplyBtn = $<HTMLButtonElement>("aiApply");
const aiAutoEl = $<HTMLInputElement>("aiAuto");
const aiCalibrationEl = $<HTMLParagraphElement>("aiCalibration");
const aiPointerEl = $<HTMLParagraphElement>("aiPointer");
const aiModelEl = $<HTMLSpanElement>("aiModel");
const aiStateEl = $<HTMLDivElement>("aiState");
const aiResultEl = $<HTMLDivElement>("aiResult");
const aiScoreEl = $<HTMLElement>("aiScore");
const aiScoreBar = $<HTMLElement>("aiScoreBar");
const aiSummaryEl = $<HTMLParagraphElement>("aiSummary");
const aiBodyWrap = $<HTMLDivElement>("aiBodyWrap");
const aiBodyStateEl = $<HTMLParagraphElement>("aiBodyState");
const aiIssuesWrap = $<HTMLDivElement>("aiIssuesWrap");
const aiIssuesEl = $<HTMLDivElement>("aiIssues");
const aiNextWrap = $<HTMLDivElement>("aiNextWrap");
const aiNextEl = $<HTMLParagraphElement>("aiNext");
const aiStructuresWrap = $<HTMLDivElement>("aiStructuresWrap");
const aiStructuresEl = $<HTMLDivElement>("aiStructures");
const aiChangesWrap = $<HTMLDivElement>("aiChangesWrap");
const aiChangesEl = $<HTMLUListElement>("aiChanges");
const aiNoChangesEl = $<HTMLParagraphElement>("aiNoChanges");
const themeToggle = $<HTMLButtonElement>("themeToggle");
const themeMeta = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
const organSourceButtons = Array.from(document.querySelectorAll<HTMLButtonElement>("[data-organ-source]"));
const patientFilesInput = $<HTMLInputElement>("patientFiles");
const patientStateEl = $<HTMLDivElement>("patientState");
const patientInfoEl = $<HTMLDivElement>("patientInfo");
const patientBadgeEl = $<HTMLParagraphElement>("patientBadge");
const patientStatusEl = $<HTMLParagraphElement>("patientStatus");
const patientBoxEl = $<HTMLDivElement>("patientBox");

const SLIDER_KEYS: readonly NumericSettingKey[] = [
  "bright", "real", "feather", "cut", "fs", "fw", "fh", "fd", "fx", "fy", "fz",
];

function safeStorage(): Storage | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

const AI_AUTO_KEY = "xr_ai_auto";
const THEME_KEY = "xr_theme";
const storage = safeStorage();
let settings: Settings = loadSettings(storage);
// Every visit starts on the reference anatomy; "Patient scan" is chosen per session.
settings.organSource = "reference";
let locale: Locale = settings.locale;
let theme: Theme = storage?.getItem(THEME_KEY) === "dark" ? "dark" : "light";
// The AI panel is hidden, so auto-calibration stays off: no frames leave the device.
let aiAuto = false;
let vlmCalibration: VlmCalibration | null = null;
let autoTimer = 0;
let autoAbort: AbortController | null = null;
let calibrating = false;
let explainingOrgan = false;
let lastPointerOrgan: string | null = null;
let pointerStableSince = 0;
let explainedOrgan: string | null = null;
let explainedAt = 0;
let pointerExplanation = "";
let engine: MirrorEngine | null = null;
let enginePromise: Promise<MirrorEngine> | null = null;
let trackersPromise: Promise<Trackers> | null = null;
let rafId = 0;
let mode: Mode = "idle";
let lastMetrics: TrackingMetrics | null = null;
const telemetryBuffer = new TelemetryBuffer<FrameMetrics>(RING_BUFFER_FRAMES);
const telemetrySessionId = makeSessionId();
const TELEMETRY_VERSION = TELEMETRY_MODEL_VERSION;
let telemetryChannel: BroadcastChannel | null = null;
let telemetryLastStore = 0;
let telemetryLastMetrics: TrackingMetrics | null = null;
let lastInferenceMs = 0;
let lastRenderMs = 0;
let toastTimer = 0;
let aiBusy = false;
let pendingAiPatch: Partial<Settings> | null = null;
let lastAiAnalysis: AiAnalysis | null = null;
let aiStateInfo: { key: MessageKey; msg?: string; error: boolean } | null = null;
let aiApplied = false;
let patientStudy: LoadedPatientStudy | null = null;
let patientLoading = false;
let patientError: string | null = null;
let sidebarOpen = false;
let statusState: { key: MessageKey; cls: StatusClass; vars?: Record<string, string | number> } = {
  key: "status.initial",
  cls: "",
};

// ------------------------------ settings & UI sync ------------------------------

function persist(): void {
  saveSettings(storage, settings);
}

function renderValueLabels(): void {
  for (const key of ["fs", "fw", "fh", "fd"] as const) {
    $(key + "v").textContent = `${Math.round(settings[key] * 100)}%`;
  }
  for (const key of ["fx", "fy", "fz"] as const) {
    $(key + "v").textContent = `${settings[key] > 0 ? "+" : ""}${settings[key].toFixed(1)} cm`;
  }
  $("featherv").textContent = `${Math.round(settings.feather * 100)}%`;
  cutLabel.textContent = t(locale, settings.reveal === "lens" ? "mixed.lensSize" : "mixed.cut");
}

function syncUI(): void {
  for (const key of LAYER_KEYS) {
    $<HTMLInputElement>("L_" + key).checked = settings[key];
  }
  for (const button of Array.from($("style").children)) {
    button.classList.toggle("on", (button as HTMLElement).dataset.style === settings.style);
  }
  for (const key of SLIDER_KEYS) {
    $<HTMLInputElement>(key).value = String(settings[key]);
  }
  $<HTMLInputElement>("labels").checked = settings.labels;
  revealSelect.value = settings.reveal;
  $<HTMLInputElement>("showdata").checked = settings.showdata;
  aiAutoEl.checked = aiAuto;
  dataEl.hidden = !settings.showdata;
  if (!settings.showdata) dataEl.textContent = "";
  cutRow.hidden = settings.reveal === "whole";
  renderValueLabels();
  renderPatientPanel();
}

// ------------------------------ patient study panel ------------------------------

function fmtMm(value: number, digits = 1): string {
  return Number.isFinite(value) ? value.toFixed(digits) : "—";
}

function registrationStatusText(study: LoadedPatientStudy): string {
  const reg = study.registration;
  if (reg.status === "not_registered") return t(locale, "patient.reg.not_registered");
  if (!reg.independentCheck) return t(locale, "patient.reg.no_independent_check");
  if (reg.gatePassed && reg.treMm !== null) {
    return t(locale, "patient.reg.ok", { tre: fmtMm(reg.treMm), limit: fmtMm(reg.thresholdMm) });
  }
  return t(locale, "patient.reg.tre_exceeds_threshold", {
    tre: reg.treMm !== null ? fmtMm(reg.treMm) : "—",
    limit: fmtMm(reg.thresholdMm),
  });
}

function buildPatientInfo(study: LoadedPatientStudy): DocumentFragment {
  const m = study.manifest;
  const reg = study.registration;
  const frag = document.createDocumentFragment();
  const dl = document.createElement("dl");
  dl.className = "patient-dl";
  const addRow = (labelKey: MessageKey, value: string) => {
    const row = document.createElement("div");
    const dt = document.createElement("dt");
    const dd = document.createElement("dd");
    dt.textContent = t(locale, labelKey);
    dd.textContent = value;
    row.append(dt, dd);
    dl.append(row);
  };
  addRow("patient.field.study", m.study_id);
  const sourceKind = m.source.synthetic ? t(locale, "patient.syntheticTag") : t(locale, "patient.realTag");
  addRow(
    "patient.field.source",
    m.source.modality === "synthetic" ? sourceKind : `${m.source.modality} · ${sourceKind}`,
  );
  const segParts = [m.segmentation.model, m.segmentation.task, m.segmentation.version].filter(Boolean);
  addRow("patient.field.model", segParts.join(" · "));
  addRow("patient.field.review", t(locale, `patient.review.${m.segmentation.review_status}` as MessageKey));
  addRow("patient.field.organs", String(m.organs.length));
  addRow("patient.field.registration", registrationStatusText(study));
  const treText =
    reg.treMm !== null && reg.treMaxMm !== null
      ? t(locale, "patient.treValue", { rms: fmtMm(reg.treMm), max: fmtMm(reg.treMaxMm) })
      : t(locale, "patient.treNone");
  addRow("patient.field.tre", treText);
  addRow("patient.field.gate", t(locale, "patient.gateValue", { limit: fmtMm(reg.thresholdMm) }));
  const transformKind: MessageKey =
    reg.transformSource === "provided"
      ? "patient.transform.provided"
      : reg.transformSource === "fitted"
        ? "patient.transform.fitted"
        : "patient.transform.none";
  addRow("patient.field.transform", t(locale, transformKind));
  addRow(
    "patient.field.overlay",
    t(locale, study.overlayAllowed ? "patient.overlayAllowed" : "patient.overlayDisabled"),
  );
  frag.append(dl);
  const details = document.createElement("details");
  details.className = "patient-organs";
  const summary = document.createElement("summary");
  summary.textContent = t(locale, "patient.organList");
  const ul = document.createElement("ul");
  for (const organ of m.organs) {
    const li = document.createElement("li");
    const strong = document.createElement("strong");
    strong.textContent = structureName(organ.label, locale);
    const span = document.createElement("span");
    const volume =
      organ.measurements.volume_ml !== null
        ? t(locale, "patient.volumeValue", { v: organ.measurements.volume_ml.toFixed(1) })
        : t(locale, "patient.notMeasured");
    const bbox = organ.measurements.bbox_size_mm
      ? t(locale, "patient.bboxValue", {
          x: Math.round(organ.measurements.bbox_size_mm[0]),
          y: Math.round(organ.measurements.bbox_size_mm[1]),
          z: Math.round(organ.measurements.bbox_size_mm[2]),
        })
      : t(locale, "patient.notMeasured");
    span.textContent = `${t(locale, "patient.volume")}: ${volume} · ${t(locale, "patient.bbox")}: ${bbox}`;
    li.append(strong, span);
    ul.append(li);
  }
  details.append(summary, ul);
  frag.append(details);
  return frag;
}

function renderPatientPanel(): void {
  for (const button of organSourceButtons) {
    const on = button.dataset.organSource === settings.organSource;
    button.classList.toggle("on", on);
    button.setAttribute("aria-pressed", String(on));
  }
  if (patientLoading) {
    patientStateEl.className = "patient-state small";
    patientStateEl.textContent = t(locale, "patient.loading");
  } else if (patientError) {
    patientStateEl.className = "patient-state small error";
    patientStateEl.textContent = t(locale, "patient.error", { msg: patientError });
  } else if (patientStudy) {
    patientStateEl.className = "patient-state small ok";
    patientStateEl.textContent = t(locale, "patient.loaded", {
      id: patientStudy.manifest.study_id,
      n: patientStudy.organs.length,
    });
  } else {
    patientStateEl.className = "patient-state small";
    patientStateEl.textContent = t(locale, "patient.idle");
  }

  patientInfoEl.textContent = "";
  patientInfoEl.hidden = !patientStudy;
  if (patientStudy) patientInfoEl.append(buildPatientInfo(patientStudy));

  const box = patientBoxEl;
  box.classList.remove("patient-box-pass", "patient-box-warn");
  if (!patientStudy) {
    patientBadgeEl.textContent = t(locale, "patient.badgeIdle");
    patientStatusEl.textContent = t(locale, "patient.statusIdle");
    return;
  }
  const m = patientStudy.manifest;
  box.classList.add(patientStudy.overlayAllowed ? "patient-box-pass" : "patient-box-warn");
  patientBadgeEl.textContent = t(
    locale,
    m.source.synthetic
      ? "patient.badgeSynthetic"
      : patientStudy.overlayAllowed
        ? "patient.badgePatient"
        : "patient.badgeGated",
  );
  const segStatus = t(locale, `patient.seg.${m.segmentation.status}` as MessageKey);
  const review = t(locale, `patient.review.${m.segmentation.review_status}` as MessageKey);
  const model = [m.segmentation.model, m.segmentation.task, m.segmentation.version].filter(Boolean).join(" ");
  const parts = [
    t(locale, "patient.statusLoaded", {
      model,
      segStatus,
      review,
      regStatus: registrationStatusText(patientStudy),
    }),
  ];
  if (m.source.synthetic) parts.push(t(locale, "patient.statusSynthetic"));
  if (settings.organSource === "reference") parts.push(t(locale, "patient.hintSwitch"));
  patientStatusEl.textContent = parts.join(" ");
}

async function loadPatientDemo(): Promise<void> {
  if (patientLoading) return;
  if (!engine) {
    patientError = t(locale, "patient.noEngine");
    renderPatientPanel();
    return;
  }
  patientLoading = true;
  patientError = null;
  renderPatientPanel();
  try {
    const study = await engine.loadPatientStudy({ url: "./patient-studies/demo/manifest.json" });
    patientStudy = study;
    if (study.overlayAllowed) settings.organSource = "patient";
    persist();
    syncUI();
    engine?.refresh();
  } catch (error) {
    patientError = error instanceof Error ? error.message : String(error);
  } finally {
    patientLoading = false;
    renderPatientPanel();
  }
}

async function loadPatientFiles(files: FileList | File[]): Promise<void> {
  const list = Array.from(files);
  if (!list.length || patientLoading) return;
  if (!engine) {
    patientError = t(locale, "patient.noEngine");
    renderPatientPanel();
    return;
  }
  patientLoading = true;
  patientError = null;
  renderPatientPanel();
  try {
    if (!list.some((file) => /\.json$/i.test(file.name))) throw new Error(t(locale, "patient.needManifest"));
    const study = await engine.loadPatientStudy({ files: list });
    patientStudy = study;
    if (study.overlayAllowed) settings.organSource = "patient";
    persist();
    syncUI();
    engine?.refresh();
  } catch (error) {
    patientError = error instanceof Error ? error.message : String(error);
  } finally {
    patientLoading = false;
    renderPatientPanel();
  }
}

function renderStatus(): void {
  statusEl.textContent = t(locale, statusState.key, statusState.vars);
  statusEl.className = statusState.cls;
  statusPanel.classList.toggle("ok", statusState.cls === "ok");
  statusPanel.classList.toggle("bad", statusState.cls === "bad");
}

function setStatus(key: MessageKey, cls: StatusClass = "", vars?: Record<string, string | number>): void {
  if (
    statusState.key === key &&
    statusState.cls === cls &&
    JSON.stringify(statusState.vars ?? null) === JSON.stringify(vars ?? null)
  ) {
    return;
  }
  statusState = { key, cls, vars };
  renderStatus();
}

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

function syncAiControls(): void {
  aiAnalyzeBtn.disabled = mode === "idle" || aiBusy;
  aiApplyBtn.disabled = aiBusy;
}

function renderAiState(): void {
  if (!aiStateInfo) {
    aiStateEl.hidden = true;
    return;
  }
  aiStateEl.hidden = false;
  aiStateEl.className = aiStateInfo.error ? "ai-state error" : "ai-state";
  aiStateEl.textContent = t(locale, aiStateInfo.key, aiStateInfo.msg !== undefined ? { msg: aiStateInfo.msg } : undefined);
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
    aiNoChangesEl.textContent = t(locale, appliedMessage ?? "ai.noChanges");
    return;
  }
  aiNoChangesEl.hidden = true;
  aiApplyBtn.hidden = false;
  for (const [key, next] of entries) {
    const li = document.createElement("li");
    const label = document.createElement("span");
    label.textContent = t(locale, AI_FIELD_LABELS[key]);
    const value = document.createElement("b");
    value.textContent = `${formatSettingValue(key, settings[key], locale)} → ${formatSettingValue(key, next, locale)}`;
    li.append(label, value);
    aiChangesEl.append(li);
  }
}

function renderAiResult(analysis: AiAnalysis): void {
  lastAiAnalysis = analysis;
  aiApplied = false;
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
    chip.textContent = structureName(name, locale);
    aiStructuresEl.append(chip);
  }

  pendingAiPatch = buildSettingsPatch(analysis.settings, settings);
  renderAiChanges();
}

function applyAiSuggestions(): void {
  if (!pendingAiPatch) return;
  settings = applySettingsPatch(settings, pendingAiPatch);
  persist();
  syncUI();
  engine?.refresh();
  pendingAiPatch = null;
  lastAiAnalysis = null;
  aiApplied = true;
  renderAiChanges("ai.applied");
  showToast(t(locale, "ai.applied"));
}

async function buildAiPayload(
  task: "analyze" | "calibrate" | "organ",
  focusOrgan?: string,
): Promise<AiAnalyzePayload> {
  const eng = engine;
  if (!eng) throw new Error("Engine is not ready");
  let imageDataUrl: string | undefined;
  try {
    imageDataUrl = await eng.captureDataUrl(mode === "live" ? video : null);
  } catch {
    imageDataUrl = undefined;
  }
  return {
    locale,
    mode: mode === "demo" ? "demo" : "live",
    task,
    ...(focusOrgan ? { focusOrgan } : {}),
    metrics: lastMetrics,
    settings: settingsSnapshot(settings),
    structures: Object.keys(STRUCTURES),
    frame: { width: eng.width, height: eng.height },
    ...(imageDataUrl ? { imageDataUrl } : {}),
    ...(patientStudy
      ? { patientStudy: patientStudySummary(patientStudy.manifest, patientStudy.registration) }
      : {}),
  };
}

function stopAutoCalibration(): void {
  window.clearTimeout(autoTimer);
  autoTimer = 0;
  autoAbort?.abort();
  autoAbort = null;
}

function scheduleAutoCalibration(delay = 2_000): void {
  window.clearTimeout(autoTimer);
  autoTimer = 0;
  if (!aiAuto || mode === "idle") return;
  autoTimer = window.setTimeout(() => void runAutoCalibration(), delay);
}

/** Layer-2 VLM background loop: async calibration + visual overlay QA, never inside the 60 FPS render. */
async function runAutoCalibration(): Promise<void> {
  if (!aiAuto) return;
  if (mode === "idle" || !engine || aiBusy || calibrating) {
    scheduleAutoCalibration(2_000);
    return;
  }
  calibrating = true;
  const controller = new AbortController();
  autoAbort = controller;
  const timeout = window.setTimeout(() => controller.abort(), 30_000);
  if (!vlmCalibration) {
    aiCalibrationEl.hidden = false;
    aiCalibrationEl.textContent = t(locale, "ai.calibrating");
  }
  try {
    const payload = await buildAiPayload("calibrate");
    if (!aiAuto) return;
    const response = await requestAiAnalysis(payload, controller.signal);
    if (!aiAuto) return;
    applyVlmCalibration(response.analysis.calibration);
  } catch (error) {
    if (aiAuto) {
      aiCalibrationEl.hidden = false;
      aiCalibrationEl.textContent = t(locale, "ai.calibrationError", {
        msg: error instanceof Error ? error.message : String(error),
      });
    }
  } finally {
    window.clearTimeout(timeout);
    if (autoAbort === controller) autoAbort = null;
    calibrating = false;
    if (aiAuto) scheduleAutoCalibration(2_000);
  }
}

async function analyzeWithAi(): Promise<void> {
  if (aiBusy || mode === "idle" || !engine) return;
  aiBusy = true;
  syncAiControls();
  aiResultEl.hidden = true;
  lastAiAnalysis = null;
  aiApplied = false;
  setAiState({ key: "ai.capturing", error: false });

  const controller = new AbortController();
  const timeout = window.setTimeout(() => controller.abort(), 65_000);
  try {
    const payload = await buildAiPayload("analyze", lastMetrics?.pointerOrgan ?? undefined);
    setAiState({ key: "ai.thinking", error: false });
    const response = await requestAiAnalysis(payload, controller.signal);
    aiModelEl.textContent = response.model ? t(locale, "ai.model", { model: response.model }) : "";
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
    aiBusy = false;
    syncAiControls();
  }
}

function setMode(next: Mode): void {
  mode = next;
  stageBar.dataset.mode = next;
  stageBadge.textContent = next === "idle" ? "" : t(locale, next === "demo" ? "stage.demo" : "stage.live");
  stageBadge.classList.toggle("live", next === "live");
  syncAiControls();
  stage.dataset.zoomable = next === "idle" ? "off" : "on";
  if (next === "idle") resetView();
  if (next === "idle") stopAutoCalibration();
  else scheduleAutoCalibration(800);
}

function renderThemeControl(): void {
  document.documentElement.dataset.theme = theme;
  if (themeMeta) themeMeta.content = theme === "dark" ? "#090c13" : "#f4f7fb";
  const label = t(locale, theme === "dark" ? "theme.toLight" : "theme.toDark");
  themeToggle.title = label;
  themeToggle.setAttribute("aria-label", label);
}

function applyTheme(next: Theme, persist = true): void {
  theme = next;
  renderThemeControl();
  if (persist) {
    try {
      storage?.setItem(THEME_KEY, theme);
    } catch {
      /* storage unavailable: preference stays in memory */
    }
  }
}

function applyLanguage(): void {
  document.documentElement.lang = locale;
  renderThemeControl();
  for (const el of Array.from(document.querySelectorAll<HTMLElement>("[data-i18n]"))) {
    el.textContent = t(locale, el.dataset.i18n as MessageKey);
  }
  for (const el of Array.from(document.querySelectorAll<HTMLElement>("[data-i18n-title]"))) {
    const text = t(locale, el.dataset.i18nTitle as MessageKey);
    el.title = text;
    el.setAttribute("aria-label", text);
  }
  for (const el of Array.from(document.querySelectorAll<HTMLElement>("[data-i18n-aria]"))) {
    el.setAttribute("aria-label", t(locale, el.dataset.i18nAria as MessageKey));
  }
  for (const button of Array.from(document.querySelectorAll<HTMLButtonElement>("[data-lang]"))) {
    button.classList.toggle("on", button.dataset.lang === locale);
    button.setAttribute("aria-pressed", String(button.dataset.lang === locale));
  }
  renderStatus();
  renderValueLabels();
  renderAtlas();
  if (lastMetrics) renderReadout(lastMetrics);
  if (mode !== "idle") stageBadge.textContent = t(locale, mode === "demo" ? "stage.demo" : "stage.live");
  renderAiState();
  if (lastAiAnalysis) renderAiResult(lastAiAnalysis);
  else if (aiApplied && !aiResultEl.hidden) aiNoChangesEl.textContent = t(locale, "ai.applied");
  if (vlmCalibration) aiCalibrationEl.textContent = describeCalibration(vlmCalibration);
  renderPointerLabel();
  renderPatientPanel();
  engine?.setLocale(locale);
}

// ------------------------------ anatomy atlas ------------------------------

function renderAtlas(): void {
  atlasList.textContent = "";
  let total = 0;
  for (const group of ATLAS_GROUPS) {
    const section = document.createElement("section");
    section.className = "atlas-group";
    const heading = document.createElement("h4");
    const swatch = document.createElement("i");
    swatch.style.background = LAYER_COLORS[group.layer];
    heading.append(swatch, document.createTextNode(t(locale, `layer.${group.layer}` as MessageKey)));
    section.append(heading);

    const list = document.createElement("ul");
    const entries =
      group.layer === "hands"
        ? [HAND_STRUCTURE]
        : group.labels.map((label) => STRUCTURES[label]).filter((entry): entry is NonNullable<typeof entry> => Boolean(entry));
    for (const entry of entries) {
      total++;
      const item = document.createElement("li");
      const name = document.createElement("strong");
      name.textContent = entry.name[locale];
      const desc = document.createElement("span");
      desc.textContent = entry.desc[locale];
      item.append(name, desc);
      const href = atlasHref(entry.name.en);
      if (href) {
        const view3d = document.createElement("a");
        view3d.className = "atlas3d-mini";
        view3d.href = href;
        view3d.textContent = "3D";
        view3d.title = t(locale, "atlas3d.view");
        view3d.setAttribute("aria-label", `${t(locale, "atlas3d.view")}: ${entry.name[locale]}`);
        item.append(view3d);
      }
      list.append(item);
    }
    section.append(list);
    atlasList.append(section);
  }
  atlasCount.textContent = String(total);
}

// ------------------------------ tracking readout ------------------------------

function organDisplayName(id: string): string {
  const organ = ORGAN_BY_ID[id];
  return organ ? organ.name[locale] : id;
}

function describeCalibration(c: VlmCalibration): string {
  const loose = t(locale, c.looseClothingDetected ? "ai.looseYes" : "ai.looseNo");
  return t(locale, "ai.calibration", {
    type: t(locale, `ai.habitus.${c.bodyType}` as MessageKey),
    loose,
    x: c.torsoScaleAdjustment.scaleX.toFixed(2),
    y: c.torsoScaleAdjustment.scaleY.toFixed(2),
    z: c.torsoScaleAdjustment.scaleZ.toFixed(2),
    score: Math.round(c.overlayAlignmentScore * 100),
    feedback: c.userFeedback ? ` · ${c.userFeedback}` : "",
  });
}

function renderPointerLabel(): void {
  if (!lastPointerOrgan) {
    aiPointerEl.hidden = true;
    return;
  }
  const name = organDisplayName(lastPointerOrgan);
  aiPointerEl.hidden = false;
  aiPointerEl.textContent = pointerExplanation
    ? t(locale, "ai.pointerExplanation", { organ: name, text: pointerExplanation })
    : t(locale, "ai.pointing", { organ: name });
}

/** Layer-2 interactive helper: explain the pointed organ; organ picking itself is local (Layer 1). */
async function explainPointerOrgan(id: string): Promise<void> {
  if (explainingOrgan || calibrating || aiBusy || !engine || mode === "idle") return;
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

function updatePointerState(m: TrackingMetrics): void {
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
    aiAuto &&
    !explainingOrgan &&
    !calibrating &&
    !aiBusy &&
    now - pointerStableSince > 650 &&
    (explainedOrgan !== id || now - explainedAt > 12_000)
  ) {
    void explainPointerOrgan(id);
  }
}

function applyVlmCalibration(calibration: VlmCalibration): void {
  vlmCalibration = calibration;
  engine?.setVlmCalibration(calibration);
  aiCalibrationEl.hidden = false;
  aiCalibrationEl.textContent = describeCalibration(calibration);
  if (settings.showdata && lastMetrics) renderReadout(lastMetrics);
}

function recordTelemetry(m: TrackingMetrics): void {
  if (m === telemetryLastMetrics) return;
  telemetryLastMetrics = m;
  const inference = Math.max(0, lastInferenceMs);
  const render = Math.max(0, lastRenderMs);
  const r2 = (v: number) => Number(v.toFixed(2));
  const frame: FrameMetrics = {
    timestamp: Date.now(),
    fps: m.fps,
    latencyMs: { inference: r2(inference), render: r2(render), total: r2(inference + render) },
    pose: {
      detectionScore: m.body.found ? m.body.detectionScore : 0,
      avgVisibility: m.body.found ? m.body.detection.visibility : 0,
      reprojectionErrorPx: m.reprojectionErrorPx,
      jitterPx: m.body.found ? m.body.jitterPx : 0,
    },
    anatomy: {
      torsoContainmentRate: m.torsoContainmentRate,
      torsoIoU: m.torsoIoU,
      vlmAlignmentScore: vlmCalibration ? vlmCalibration.overlayAlignmentScore : null,
    },
    organScores: Object.fromEntries(
      Object.entries(m.organScores).map(([id, score]) => [
        id,
        {
          confidence: score.confidence,
          isOccluded: score.isOccluded,
          inBounds: score.inBounds,
          containment: score.containment,
          system: score.system,
        },
      ]),
    ),
  };
  telemetryBuffer.push(frame);
  telemetryChannel?.postMessage({
    type: "frame",
    frame,
    sessionId: telemetrySessionId,
    modelVersion: TELEMETRY_VERSION,
    source: mode === "demo" ? "demo" : "live",
  } satisfies TelemetryMessage);
  const nowPerf = performance.now();
  if (nowPerf - telemetryLastStore > 1000) {
    telemetryLastStore = nowPerf;
    persistTelemetry();
  }
}

function persistTelemetry(): void {
  if (!telemetryBuffer.length) return;
  const payload: StoredTelemetry = {
    frames: telemetryBuffer.toArray(),
    sessionId: telemetrySessionId,
    modelVersion: TELEMETRY_VERSION,
    source: mode === "demo" ? "demo" : "live",
    savedAt: Date.now(),
  };
  try {
    storage?.setItem(TELEMETRY_STORE_KEY, JSON.stringify(payload));
  } catch {
    /* storage quota/unavailable: analytics still gets frames via BroadcastChannel */
  }
}

function sendTelemetrySnapshot(): void {
  telemetryChannel?.postMessage({
    type: "snapshot",
    frames: telemetryBuffer.toArray(),
    sessionId: telemetrySessionId,
    modelVersion: TELEMETRY_VERSION,
    source: mode === "demo" ? "demo" : mode === "live" ? "live" : undefined,
  } satisfies TelemetryMessage);
}

function setupTelemetryBridge(): void {
  if (!("BroadcastChannel" in window)) return;
  telemetryChannel = new BroadcastChannel(TELEMETRY_CHANNEL);
  telemetryChannel.onmessage = (event) => {
    const msg = event.data as TelemetryMessage;
    if (msg?.type === "hello") sendTelemetrySnapshot();
  };
  window.addEventListener("pagehide", () => {
    persistTelemetry();
    telemetryChannel?.close();
  });
}

function renderReadout(m: TrackingMetrics): void {
  lastMetrics = m;
  recordTelemetry(m);
  updatePointerState(m);
  if (!settings.showdata) return;
  const pad = (key: string) => (key + "                  ").slice(0, 18);
  const rows: [string, string][] = [];
  if (m.faceFound) {
    rows.push(
      [t(locale, "readout.face"), t(locale, "readout.tracked", { n: m.facePointCount })],
      [t(locale, "readout.distance"), t(locale, "readout.distanceValue", { cm: m.distanceCm })],
      [
        t(locale, "readout.angles"),
        t(locale, "readout.anglesValue", { yaw: `${m.yawDeg}°`, pitch: `${m.pitchDeg}°`, roll: `${m.rollDeg}°` }),
      ],
      [t(locale, "readout.jaw"), m.jawOpen.toFixed(2)],
      [
        t(locale, "readout.screenFit"),
        t(locale, "readout.screenFitValue", {
          s: m.fitScale.toFixed(3),
          x: m.fitX.toFixed(3),
          y: m.fitY.toFixed(3),
        }),
      ],
    );
  } else {
    rows.push([t(locale, "readout.face"), t(locale, "readout.notFound")]);
  }
  rows.push([
    t(locale, "readout.hands"),
    m.hands.length
      ? m.hands.map((side) => t(locale, side === "left" ? "readout.left" : "readout.right")).join(" + ")
      : t(locale, "readout.none"),
  ]);
  const b = m.body;
  rows.push([
    t(locale, "readout.body"),
    b.found
      ? t(locale, "readout.bodyValue", {
          coverage: t(locale, `readout.coverage.${b.coverage}` as MessageKey),
          n: b.visibleJoints,
          vis: b.visibilityMean.toFixed(2),
        })
      : t(locale, "readout.coverage.none"),
  ]);
  if (b.found) {
    const deg = (v: number | null) => (v === null ? "—" : `${v}°`);
    rows.push([t(locale, "readout.posture"), `${deg(b.shoulderTiltDeg)} / ${deg(b.torsoLeanDeg)} / ${deg(b.turnDeg)}`]);
    rows.push([t(locale, "readout.joints"), [...b.elbowDeg, ...b.kneeDeg].map(deg).join("  ")]);
    rows.push([
      t(locale, "readout.detection"),
      t(locale, "readout.detectionValue", {
        score: Math.round(b.detectionScore * 100),
        vis: b.detection.visibility.toFixed(2),
        reproj: b.detection.reprojection === null ? "—" : b.detection.reprojection.toFixed(2),
        anat: b.detection.anatomical.toFixed(2),
      }),
    ]);
    if (b.torsoWidthCm !== null || b.waistWidthCm !== null) {
      rows.push([
        t(locale, "readout.torsoWidth"),
        t(locale, "readout.torsoWidthValue", {
          chest: b.torsoWidthCm === null ? "—" : b.torsoWidthCm.toFixed(1),
          waist: b.waistWidthCm === null ? "—" : b.waistWidthCm.toFixed(1),
          source: b.torsoWidthSource,
        }),
      ]);
    }
  }
  if (vlmCalibration) {
    rows.push([
      t(locale, "readout.vlm"),
      t(locale, "readout.vlmValue", {
        score: Math.round(vlmCalibration.overlayAlignmentScore * 100),
        type: t(locale, `ai.habitus.${vlmCalibration.bodyType}` as MessageKey),
        x: vlmCalibration.torsoScaleAdjustment.scaleX.toFixed(2),
        y: vlmCalibration.torsoScaleAdjustment.scaleY.toFixed(2),
        z: vlmCalibration.torsoScaleAdjustment.scaleZ.toFixed(2),
      }),
    ]);
  }
  if (m.pointerOrgan) rows.push([t(locale, "readout.pointer"), organDisplayName(m.pointerOrgan)]);
  rows.push([t(locale, "readout.skullFrom"), t(locale, `readout.skull.${b.headSource}` as MessageKey)]);
  if (m.indexTip) {
    rows.push([t(locale, "readout.indexTip"), `${m.indexTip[0].toFixed(2)}, ${m.indexTip[1].toFixed(2)}`]);
  }
  rows.push([
    t(locale, "readout.layers"),
    m.layers.map((key) => t(locale, `layer.${key}` as MessageKey)).join(", ") || t(locale, "readout.none"),
  ]);
  rows.push([t(locale, "readout.speed"), t(locale, "readout.fpsValue", { fps: m.fps })]);
  dataEl.textContent = rows.map(([key, value]) => pad(key) + value).join("\n");
}

// ------------------------------ engine & trackers ------------------------------

function assetRoot(): string {
  return new URL(import.meta.env.BASE_URL, document.baseURI).href;
}

async function ensureEngine(): Promise<MirrorEngine> {
  if (!enginePromise) {
    enginePromise = (async () => {
      // Lazy on purpose: Three.js and the anatomy blob are only needed once a
      // camera or demo starts, so the first paint stays small.
      const [{ MirrorEngine: Engine }, { loadAnatomy }] = await Promise.all([
        import("./engine/MirrorEngine"),
        import("./engine/anatomyLoader"),
      ]);
      const { meta, geometries } = await loadAnatomy(assetRoot());
      let created: MirrorEngine;
      try {
        created = new Engine({
          canvases: { stage, gl: glCanvas, shade: shadeCanvas, hud: hudCanvas },
          meta,
          geometries,
          locale,
          getSettings: () => settings,
          onMetrics: renderReadout,
        });
      } catch (error) {
        throw new Error(error instanceof Error ? error.message : String(error));
      }
      engine = created;
      created.setViewTransform(view);
      created.setOrbit(orbit.yaw, orbit.pitch);
      const resize = () => {
        const rect = stage.getBoundingClientRect();
        if (rect.width > 0 && rect.height > 0) created.resize(rect.width, rect.height);
        setView(view);
      };
      new ResizeObserver(resize).observe(stage);
      resize();
      return created;
    })().catch((error) => {
      enginePromise = null;
      throw error;
    });
  }
  return enginePromise;
}

async function ensureTrackers(): Promise<Trackers> {
  if (!trackersPromise) {
    trackersPromise = (async () => {
      // Lazy on purpose: MediaPipe loads a multi-megabyte WASM bundle only when
      // live tracking is requested. Static import would pull it into first paint.
      const vision = await import("@mediapipe/tasks-vision");
      const root = assetRoot();
      const fileset = await vision.FilesetResolver.forVisionTasks(new URL("mediapipe/wasm", root).href);
      const faceModel = new URL("models/face_landmarker.task", root).href;
      const handModel = new URL("models/hand_landmarker.task", root).href;
      const poseModel = new URL("models/pose_landmarker_full.task", root).href;
      const segmenterModel = new URL("models/selfie_segmenter.tflite", root).href;

      const mkFace = (delegate: "GPU" | "CPU") =>
        vision.FaceLandmarker.createFromOptions(fileset, {
          baseOptions: { modelAssetPath: faceModel, delegate },
          runningMode: "VIDEO",
          numFaces: 1,
          outputFacialTransformationMatrixes: true,
          outputFaceBlendshapes: true,
        });
      const mkHand = (delegate: "GPU" | "CPU") =>
        vision.HandLandmarker.createFromOptions(fileset, {
          baseOptions: { modelAssetPath: handModel, delegate },
          runningMode: "VIDEO",
          numHands: 2,
        });

      const mkPose = (delegate: "GPU" | "CPU") =>
        vision.PoseLandmarker.createFromOptions(fileset, {
          baseOptions: { modelAssetPath: poseModel, delegate },
          runningMode: "VIDEO",
          numPoses: 1,
          minPoseDetectionConfidence: 0.5,
          minPosePresenceConfidence: 0.5,
          minTrackingConfidence: 0.5,
          outputSegmentationMasks: true,
        });
      const mkSegmenter = (delegate: "GPU" | "CPU") =>
        vision.ImageSegmenter.createFromOptions(fileset, {
          baseOptions: { modelAssetPath: segmenterModel, delegate },
          runningMode: "VIDEO",
          outputCategoryMask: false,
          outputConfidenceMasks: true,
        });

      let face: FaceLandmarker;
      try {
        face = await mkFace("GPU");
      } catch {
        face = await mkFace("CPU");
      }
      let hand: HandLandmarker | null = null;
      try {
        try {
          hand = await mkHand("GPU");
        } catch {
          hand = await mkHand("CPU");
        }
      } catch {
        hand = null; // the head view still works without hand tracking
      }
      let pose: PoseLandmarker | null = null;
      try {
        try {
          pose = await mkPose("GPU");
        } catch {
          pose = await mkPose("CPU");
        }
      } catch {
        pose = null; // head and hands still work without the body skeleton
      }
      let segmenter: ImageSegmenter | null = null;
      try {
        try {
          segmenter = await mkSegmenter("GPU");
        } catch {
          segmenter = await mkSegmenter("CPU");
        }
      } catch {
        segmenter = null; // pose segmentation remains the fallback torso mask
      }
      return { face, hand, pose, segmenter };
    })().catch((error) => {
      trackersPromise = null;
      throw error;
    });
  }
  return trackersPromise;
}

function stopLoop(): void {
  if (rafId) cancelAnimationFrame(rafId);
  rafId = 0;
}

function stopCameraStream(): void {
  const stream = video.srcObject;
  if (stream instanceof MediaStream) {
    for (const track of stream.getTracks()) track.stop();
  }
  video.srcObject = null;
}

// ------------------------------ mobile viewport & slide-in sidebar ------------------------------

/** Expose the real visible viewport height so 100dvh-like layouts also work with mobile browser bars. */
function syncAppHeight(): void {
  const height = window.visualViewport?.height ?? window.innerHeight;
  if (height > 0) document.documentElement.style.setProperty("--app-h", `${Math.round(height)}px`);
}

function setSidebarOpen(open: boolean, restoreFocus = false): void {
  const mobile = mobileQuery.matches;
  const next = mobile && open;
  const changed = next !== sidebarOpen;
  sidebarOpen = next;
  document.body.classList.toggle("sidebar-open", next);
  sidebarToggle.setAttribute("aria-expanded", String(next));
  sidebarBackdrop.setAttribute("aria-hidden", String(!next));
  if (!mobile) {
    sidebarEl.removeAttribute("inert");
    return;
  }
  if (next) {
    sidebarEl.removeAttribute("inert");
    if (changed) {
      requestAnimationFrame(() => {
        if (sidebarOpen) sidebarClose.focus({ preventScroll: true });
      });
    }
  } else {
    sidebarEl.setAttribute("inert", "");
    if (restoreFocus) sidebarToggle.focus({ preventScroll: true });
  }
}

function bindSidebar(): void {
  sidebarToggle.addEventListener("click", () => {
    setSidebarOpen(!sidebarOpen);
  });
  sidebarClose.addEventListener("click", () => {
    setSidebarOpen(false, true);
  });
  sidebarBackdrop.addEventListener("click", () => {
    setSidebarOpen(false, true);
  });
  document.addEventListener("keydown", (event) => {
    if (!sidebarOpen) return;
    if (event.key === "Escape") {
      event.preventDefault();
      setSidebarOpen(false, true);
      return;
    }
    if (event.key !== "Tab") return;
    const focusable = Array.from(
      sidebarEl.querySelectorAll<HTMLElement>(
        'button:not([disabled]), input:not([disabled]), select:not([disabled]), summary, [href], [tabindex]:not([tabindex="-1"])',
      ),
    ).filter((el) => !el.hidden && el.offsetParent !== null);
    if (!focusable.length) return;
    const first = focusable[0]!;
    const last = focusable[focusable.length - 1]!;
    const active = document.activeElement;
    if (event.shiftKey) {
      if (active === first || !sidebarEl.contains(active)) {
        event.preventDefault();
        last.focus();
      }
    } else if (active === last || !sidebarEl.contains(active)) {
      event.preventDefault();
      first.focus();
    }
  });
  const onLayoutChange = () => {
    syncAppHeight();
    setSidebarOpen(sidebarOpen);
  };
  if (typeof mobileQuery.addEventListener === "function") mobileQuery.addEventListener("change", onLayoutChange);
  else mobileQuery.addListener(onLayoutChange);
  window.addEventListener("resize", onLayoutChange);
  window.addEventListener("orientationchange", () => window.setTimeout(onLayoutChange, 120));
  window.visualViewport?.addEventListener("resize", syncAppHeight);
  syncAppHeight();
  setSidebarOpen(false);
}

// ------------------------------ live camera mode ------------------------------

/** Visible source region for the cover-fitted camera video, in normalized source coordinates. */
function currentVideoCrop(eng: MirrorEngine) {
  return coverCrop(video.videoWidth, video.videoHeight, eng.width, eng.height);
}

function startLiveLoop(eng: MirrorEngine, trackers: Trackers): void {
  stopLoop();
  let lastTime = -1;
  let lostAt = 0;
  let maskBuf: BodyMask | undefined;
  let segBuf: BodyMask | undefined;

  const tick = () => {
    rafId = requestAnimationFrame(tick);
    if (video.readyState < 2 || video.currentTime === lastTime) return;
    lastTime = video.currentTime;
    const now = performance.now();

    let faceLms: readonly { x: number; y: number; z?: number }[] | null = null;
    let hands: readonly { x: number; y: number; z?: number }[][] = [];
    let sides: boolean[] = [];
    let body: BodyInput | null = null;
    const inferenceStart = performance.now();
    // On phones the stage fills the viewport while the camera stays 16:9; map
    // every normalized landmark into the portion CSS object-fit: cover shows.
    const crop = currentVideoCrop(eng);
    try {
      const faceResult = trackers.face.detectForVideo(video, now);
      faceLms = faceResult.faceLandmarks?.[0] ?? null;
      if (faceLms) applyCoverToLandmarks(faceLms, crop);
      const matrix = faceResult.facialTransformationMatrixes?.[0];
      if (faceLms && matrix) {
        let jaw = 0;
        const blendshapes = faceResult.faceBlendshapes?.[0];
        if (blendshapes) {
          for (const category of blendshapes.categories) {
            if (category.categoryName === "jawOpen") jaw = category.score ?? 0;
          }
        }
        eng.updateHead(matrix.data, faceLms, jaw);
        lostAt = 0;
      } else {
        faceLms = null;
        if (!lostAt) lostAt = now;
        if (now - lostAt > 250) eng.clearHead();
      }
      if (trackers.hand && (settings.hands || settings.reveal === "lens" || settings.showdata)) {
        const handResult = trackers.hand.detectForVideo(video, now);
        const detected = handResult.landmarks ?? [];
        const handedness = handResult.handedness ?? handResult.handednesses ?? [];
        // The tracker names hands as if the picture were mirrored; ours is not, so the names are swapped.
        sides = detected.map((_, i) => handedness[i]?.[0]?.categoryName === "Left");
        for (const hand of detected) applyCoverToLandmarks(hand, crop);
        hands = detected;
      }
      let torsoMask: BodyMask | null = null;
      if (trackers.segmenter && bodyRigWanted(settings)) {
        // Image Segmenter runs alongside the pose model and gives a person mask
        // used to measure the actual torso silhouette width (Layer 1 geometry).
        trackers.segmenter.segmentForVideo(video, now, (segResult) => {
          const masks = segResult.confidenceMasks;
          const person = masks && masks.length > 1 ? masks[masks.length - 1] : masks?.[0];
          if (person) {
            segBuf = downsampleMask(person.getAsFloat32Array(), person.width, person.height, 192, segBuf, crop);
            torsoMask = segBuf;
          }
        });
      }
      if (trackers.pose && bodyRigWanted(settings)) {
        // Masks only live inside the callback, so the veil copy is made here (downsampled, reused buffer).
        const wantMask = settings.real < 0.98;
        trackers.pose.detectForVideo(video, now, (poseResult) => {
          const lms = poseResult.landmarks?.[0] ?? null;
          let mask: BodyMask | null = null;
          const m = poseResult.segmentationMasks?.[0];
          if (lms && m && wantMask) {
            maskBuf = downsampleMask(m.getAsFloat32Array(), m.width, m.height, 192, maskBuf, crop);
            mask = maskBuf;
          }
          if (lms) applyCoverToLandmarks(lms, crop);
          body = { lms, mask: mask ?? torsoMask, torsoMask: torsoMask ?? mask };
        });
      }
    } catch (error) {
      setStatus("status.trackerError", "bad", { msg: error instanceof Error ? error.message : String(error) });
      return;
    }

    lastInferenceMs = performance.now() - inferenceStart;
    const renderStart = performance.now();
    eng.renderFrame(now, faceLms, hands, sides, body);
    lastRenderMs = performance.now() - renderStart;
    const coverage = eng.bodyCoverage;
    if (coverage === "full") {
      setStatus(eng.headMode === "pose" ? "status.bodyFar" : "status.bodyFull", "ok");
    } else if (coverage === "torso") {
      setStatus("status.bodyTorso", "ok");
    } else if (coverage === "upper") {
      setStatus("status.bodyUpper", "ok");
    } else if (eng.headFound) {
      setStatus(hands.length ? "status.trackingHeadHands" : "status.trackingHead", "ok");
    } else if (hands.length) {
      setStatus("status.handOnly", "ok");
    } else {
      setStatus("status.noFace", "bad");
    }
  };
  tick();
}

async function startCamera(): Promise<void> {
  startBtn.disabled = true;
  stopLoop();
  let stageKey: "camera" | "engine" | "trackers" = "camera";
  let stream: MediaStream | null = null;
  try {
    if (!navigator.mediaDevices?.getUserMedia) throw new Error(t(locale, "error.noCamera"));
    setStatus("status.asking", "");
    stream = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: "user", width: { ideal: 1280 }, height: { ideal: 720 } },
      audio: false,
    });
    video.srcObject = stream;
    await video.play();
    if (video.videoWidth && video.videoHeight) {
      stage.style.setProperty("--ar", (video.videoWidth / video.videoHeight).toFixed(4));
    }
    intro.hidden = true;
    stageKey = "engine";
    setStatus("status.loadingAnatomy", "");
    const eng = await ensureEngine();
    const rect = stage.getBoundingClientRect();
    eng.resize(rect.width, rect.height);
    stageKey = "trackers";
    setStatus("status.loadingTrackers", "");
    const trackers = await ensureTrackers();
    stage.dataset.segmenter = trackers.segmenter ? "on" : "off";
    if (!trackers.hand) $<HTMLInputElement>("L_hands").disabled = true;
    if (!trackers.pose) {
      for (const key of BODY_RIG_LAYERS) $<HTMLInputElement>("L_" + key).disabled = true;
    }
    setMode("live");
    startLiveLoop(eng, trackers);
    if (settings.organSource === "patient" && !patientStudy) void loadPatientDemo();
  } catch (error) {
    startBtn.disabled = false;
    intro.hidden = false;
    setMode("idle");
    if (stream) {
      for (const track of stream.getTracks()) track.stop();
      video.srcObject = null;
    }
    const name = (error as { name?: string } | null)?.name;
    const denied = name === "NotAllowedError" || name === "SecurityError";
    const msg = error instanceof Error ? error.message : String(error);
    if (denied) {
      setStatus("status.cameraBlocked", "bad");
    } else {
      setStatus("status.loadFailed", "bad", { stage: t(locale, `stage.${stageKey}` as MessageKey), msg });
    }
  }
}

// ------------------------------ zoom & pan of the stage view ------------------------------

// Only the camera picture is zoomed by CSS; the overlay layers are re-rendered at full resolution by the engine.
const viewport = $<HTMLDivElement>("viewport");
const viewResetBtn = $<HTMLButtonElement>("viewResetBtn");
let view: ViewTransform = IDENTITY_VIEW;
/** Free 3D rotation of the anatomy, in radians (wrapped to ±π). */
let orbit = { yaw: 0, pitch: 0 };

function syncViewResetButton(): void {
  viewResetBtn.hidden = isIdentityView(view) && orbit.yaw === 0 && orbit.pitch === 0;
}

function setView(next: ViewTransform): void {
  const w = stage.clientWidth || 1;
  const clamped = clampView(next, w, stage.clientHeight || 1);
  // Always keep the picture horizontally centred: zoom and drag only move it up or down.
  view = { ...clamped, x: (w - w * clamped.scale) / 2 };
  viewport.style.transform = isIdentityView(view)
    ? ""
    : `translate(${view.x}px, ${view.y}px) scale(${view.scale})`;
  syncViewResetButton();
  engine?.setViewTransform(view);
}

function wrapAngle(a: number): number {
  return a - 2 * Math.PI * Math.round(a / (2 * Math.PI));
}

function setOrbit(yaw: number, pitch: number): void {
  orbit = { yaw: wrapAngle(yaw), pitch: wrapAngle(pitch) };
  syncViewResetButton();
  engine?.setOrbit(orbit.yaw, orbit.pitch);
}

function resetView(): void {
  setOrbit(0, 0);
  setView(IDENTITY_VIEW);
}

function stagePoint(event: { clientX: number; clientY: number }): { x: number; y: number } {
  const rect = stage.getBoundingClientRect();
  return { x: event.clientX - rect.left, y: event.clientY - rect.top };
}

/**
 * Mouse wheel zooms toward the cursor's height while the picture stays horizontally
 * centred. Dragging (mouse or one finger) is locked to one axis per gesture: sideways
 * spins the anatomy 360° around its vertical axis, up/down moves the view up or down.
 * Two fingers pinch-zoom and move up/down. Double-click resets the view.
 */
function initStageZoom(): void {
  const pointers = new Map<number, { x: number; y: number }>();
  let pinchDist = 0;
  let panDrag = false;
  /** Axis chosen for the current one-pointer drag: null until it has moved a few pixels. */
  let dragAxis: "x" | "y" | null = null;
  let dragStart = { x: 0, y: 0 };
  // A full drag across the stage width turns the model one full revolution.
  const radPerPx = () => (2 * Math.PI) / Math.max(320, stage.clientWidth);
  const ignore = (target: EventTarget | null) =>
    mode === "idle" || (target instanceof Element && !!target.closest("button, a, input, select, label, #intro"));

  stage.addEventListener(
    "wheel",
    (event) => {
      if (ignore(event.target)) return;
      event.preventDefault();
      const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? stage.clientHeight : 1;
      const p = stagePoint(event);
      setView(zoomViewAt(view, Math.exp(-event.deltaY * unit * 0.0015), p.x, p.y, stage.clientWidth, stage.clientHeight));
    },
    { passive: false },
  );

  stage.addEventListener("pointerdown", (event) => {
    if (ignore(event.target) || (event.pointerType === "mouse" && event.button !== 0 && event.button !== 2)) return;
    if (pointers.size === 0) {
      panDrag = event.button === 2 || event.shiftKey;
      dragAxis = null;
      dragStart = stagePoint(event);
    }
    pointers.set(event.pointerId, stagePoint(event));
    stage.setPointerCapture(event.pointerId);
    stage.classList.add("panning");
    if (pointers.size === 2) {
      const [a, b] = [...pointers.values()];
      pinchDist = Math.hypot(a.x - b.x, a.y - b.y);
    }
  });

  stage.addEventListener("pointermove", (event) => {
    const prev = pointers.get(event.pointerId);
    if (!prev) return;
    const p = stagePoint(event);
    pointers.set(event.pointerId, p);
    const w = stage.clientWidth;
    const h = stage.clientHeight;
    if (pointers.size === 1) {
      if (panDrag || event.shiftKey) {
        setView(panView(view, p.x - prev.x, p.y - prev.y, w, h));
      } else {
        if (!dragAxis) {
          const dx = p.x - dragStart.x;
          const dy = p.y - dragStart.y;
          if (Math.hypot(dx, dy) < 6) return;
          dragAxis = Math.abs(dx) >= Math.abs(dy) ? "x" : "y";
        }
        if (dragAxis === "x") setOrbit(orbit.yaw - (p.x - prev.x) * radPerPx(), 0);
        else setView(panView(view, 0, p.y - prev.y, w, h));
      }
    } else if (pointers.size === 2) {
      const [a, b] = [...pointers.values()];
      const dist = Math.hypot(a.x - b.x, a.y - b.y);
      const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
      if (pinchDist > 0) setView(zoomViewAt(view, dist / pinchDist, mid.x, mid.y, w, h));
      // Two-finger drag also pans by half of this finger's movement (the midpoint shift).
      setView(panView(view, (p.x - prev.x) / 2, (p.y - prev.y) / 2, w, h));
      pinchDist = dist;
    }
  });

  const release = (event: PointerEvent) => {
    if (!pointers.delete(event.pointerId)) return;
    if (pointers.size < 2) pinchDist = 0;
    if (pointers.size === 0) stage.classList.remove("panning");
  };
  stage.addEventListener("pointerup", release);
  stage.addEventListener("pointercancel", release);

  stage.addEventListener("contextmenu", (event) => {
    if (!ignore(event.target)) event.preventDefault(); // right-drag pans
  });
  stage.addEventListener("dblclick", (event) => {
    if (ignore(event.target)) return;
    resetView();
  });
  viewResetBtn.addEventListener("click", resetView);
}

/** Leave demo/camera mode and return to the start screen. */
function stopSession(): void {
  stopLoop();
  stopCameraStream();
  if (document.fullscreenElement) void document.exitFullscreen().catch(() => {});
  intro.hidden = false;
  startBtn.disabled = false;
  setMode("idle");
  setStatus("status.initial", "");
}

// ------------------------------ demo mode ------------------------------

async function startDemo(): Promise<void> {
  stopLoop();
  stopCameraStream();
  intro.hidden = false;
  startBtn.disabled = true;
  try {
    const eng = await ensureEngine();
    intro.hidden = true;
    const rect = stage.getBoundingClientRect();
    eng.resize(rect.width, rect.height);
    setMode("demo");
    setStatus("status.demo", "ok");
    if (settings.organSource === "patient" && !patientStudy) void loadPatientDemo();
    const params = new URLSearchParams(location.search);
    const still = params.has("still");
    const far = params.has("far");
    const tick = () => {
      if (!still) rafId = requestAnimationFrame(tick);
      const t0 = performance.now();
      eng.demoFrame(still ? 1.2 : performance.now() / 1000, far);
      lastInferenceMs = 0;
      lastRenderMs = performance.now() - t0;
    };
    tick();
  } catch (error) {
    startBtn.disabled = false;
    intro.hidden = false;
    setMode("idle");
    setStatus("status.demoFailed", "bad", { msg: error instanceof Error ? error.message : String(error) });
  }
}

// ------------------------------ snapshot & fullscreen ------------------------------

function showToast(message: string): void {
  toastEl.textContent = message;
  toastEl.hidden = false;
  window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => {
    toastEl.hidden = true;
  }, 2200);
}

async function takeSnapshot(): Promise<void> {
  if (!engine) return;
  try {
    const blob = await engine.capture(mode === "live" ? video : null);
    const url = URL.createObjectURL(blob);
    const d = new Date();
    const two = (n: number) => String(n).padStart(2, "0");
    const name = `xray-mirror-${d.getFullYear()}${two(d.getMonth() + 1)}${two(d.getDate())}-${two(d.getHours())}${two(d.getMinutes())}${two(d.getSeconds())}.png`;
    const link = document.createElement("a");
    link.href = url;
    link.download = name;
    document.body.append(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    showToast(t(locale, "toast.snapshotSaved"));
  } catch {
    showToast(t(locale, "toast.snapshotFailed"));
  }
}

async function toggleFullscreen(): Promise<void> {
  try {
    if (document.fullscreenElement) await document.exitFullscreen();
    else await stage.requestFullscreen();
  } catch {
    /* fullscreen may be blocked by the browser */
  }
}

// ------------------------------ event wiring ------------------------------

function bindControls(): void {
  for (const key of LAYER_KEYS) {
    $<HTMLInputElement>("L_" + key).addEventListener("change", (event) => {
      settings[key] = (event.target as HTMLInputElement).checked;
      persist();
      engine?.refresh();
    });
  }
  for (const button of Array.from(document.querySelectorAll<HTMLButtonElement>("[data-preset]"))) {
    button.addEventListener("click", () => {
      settings = applyPreset(settings, button.dataset.preset as PresetKey);
      persist();
      syncUI();
      engine?.refresh();
    });
  }
  for (const button of Array.from($("style").children)) {
    button.addEventListener("click", () => {
      settings.style = (button as HTMLElement).dataset.style === "solid" ? "solid" : "xray";
      persist();
      syncUI();
      engine?.refresh();
    });
  }
  for (const key of SLIDER_KEYS) {
    const input = $<HTMLInputElement>(key);
    input.addEventListener("input", () => {
      const value = Number.parseFloat(input.value);
      if (!Number.isFinite(value)) return;
      const [min, max] = NUMERIC_RANGES[key];
      settings[key] = Math.min(max, Math.max(min, value));
      persist();
      syncUI();
      if (key === "bright") engine?.refresh();
    });
  }
  $<HTMLInputElement>("labels").addEventListener("change", (event) => {
    settings.labels = (event.target as HTMLInputElement).checked;
    persist();
  });
  revealSelect.addEventListener("change", () => {
    settings.reveal = revealSelect.value as Settings["reveal"];
    settings.cut = 0.5;
    persist();
    syncUI();
    engine?.refresh();
  });
  $<HTMLInputElement>("showdata").addEventListener("change", (event) => {
    settings.showdata = (event.target as HTMLInputElement).checked;
    persist();
    syncUI();
  });
  themeToggle.addEventListener("click", () => {
    applyTheme(theme === "dark" ? "light" : "dark");
  });
  aiAutoEl.addEventListener("change", () => {
    aiAuto = aiAutoEl.checked;
    try {
      storage?.setItem(AI_AUTO_KEY, aiAuto ? "1" : "0");
    } catch {
      /* storage unavailable: preference stays in memory */
    }
    if (aiAuto) {
      aiCalibrationEl.hidden = Boolean(vlmCalibration);
      if (vlmCalibration) aiCalibrationEl.textContent = describeCalibration(vlmCalibration);
      scheduleAutoCalibration(500);
    } else {
      stopAutoCalibration();
    }
  });
  $<HTMLButtonElement>("fitreset").addEventListener("click", () => {
    settings = resetFit(settings);
    persist();
    syncUI();
  });
  for (const button of Array.from(document.querySelectorAll<HTMLButtonElement>("[data-lang]"))) {
    button.addEventListener("click", () => {
      locale = button.dataset.lang === "en" ? "en" : "vi";
      settings.locale = locale;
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
      settings.organSource = button.dataset.organSource === "patient" ? "patient" : "reference";
      persist();
      syncUI();
      engine?.refresh();
      if (settings.organSource === "patient" && !patientStudy && !patientLoading) void loadPatientDemo();
    });
  }
  patientFilesInput.addEventListener("change", () => {
    const files = patientFilesInput.files;
    if (files && files.length) void loadPatientFiles(files).finally(() => (patientFilesInput.value = ""));
  });
}

// ------------------------------ boot ------------------------------

applyTheme(theme, false);
applyLanguage();
setupTelemetryBridge();
syncUI();
bindControls();
bindSidebar();
if (location.hash === "#demo") void startDemo();
