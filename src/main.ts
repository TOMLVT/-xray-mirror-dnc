import "./styles.css";
import {
  applyPreset,
  LAYER_KEYS,
  loadSettings,
  NUMERIC_RANGES,
  resetFit,
  saveSettings,
  type NumericSettingKey,
} from "./core/settings";
import type { Locale, PresetKey, Settings, TrackingMetrics } from "./core/types";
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
import { downsampleMask, type BodyInput, type BodyMask } from "./engine/mask";
import type { FaceLandmarker, HandLandmarker, PoseLandmarker } from "@mediapipe/tasks-vision";

type Mode = "idle" | "live" | "demo";
type StatusClass = "" | "ok" | "bad";

interface Trackers {
  face: FaceLandmarker;
  hand: HandLandmarker | null;
  pose: PoseLandmarker | null;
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
const demoBtn = $<HTMLButtonElement>("demoBtn");
const statusEl = $<HTMLDivElement>("status");
const statusPanel = statusEl.closest(".status-panel") as HTMLElement;
const dataEl = $<HTMLPreElement>("data");
const atlasList = $<HTMLDivElement>("atlasList");
const atlasCount = $<HTMLSpanElement>("atlasCount");
const stageBar = $<HTMLDivElement>("stageBar");
const stageBadge = $<HTMLSpanElement>("stageBadge");
const toastEl = $<HTMLDivElement>("toast");
const revealSelect = $<HTMLSelectElement>("reveal");
const cutLabel = $<HTMLLabelElement>("cutlabel");
const cutRow = $<HTMLDivElement>("cutrow");
const aiAnalyzeBtn = $<HTMLButtonElement>("aiAnalyze");
const aiApplyBtn = $<HTMLButtonElement>("aiApply");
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

const storage = safeStorage();
let settings: Settings = loadSettings(storage);
let locale: Locale = settings.locale;
let engine: MirrorEngine | null = null;
let enginePromise: Promise<MirrorEngine> | null = null;
let trackersPromise: Promise<Trackers> | null = null;
let rafId = 0;
let mode: Mode = "idle";
let lastMetrics: TrackingMetrics | null = null;
let toastTimer = 0;
let aiBusy = false;
let pendingAiPatch: Partial<Settings> | null = null;
let lastAiAnalysis: AiAnalysis | null = null;
let aiStateInfo: { key: MessageKey; msg?: string; error: boolean } | null = null;
let aiApplied = false;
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
  dataEl.hidden = !settings.showdata;
  if (!settings.showdata) dataEl.textContent = "";
  cutRow.hidden = settings.reveal === "whole";
  renderValueLabels();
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

async function analyzeWithAi(): Promise<void> {
  if (aiBusy || mode === "idle" || !engine) return;
  const eng = engine;
  aiBusy = true;
  syncAiControls();
  aiResultEl.hidden = true;
  lastAiAnalysis = null;
  aiApplied = false;
  setAiState({ key: "ai.capturing", error: false });

  const controller = new AbortController();
  const timeout = window.setTimeout(() => controller.abort(), 65_000);
  try {
    let imageDataUrl: string | undefined;
    try {
      imageDataUrl = await eng.captureDataUrl(mode === "live" ? video : null);
    } catch {
      imageDataUrl = undefined;
    }
    setAiState({ key: "ai.thinking", error: false });
    const payload: AiAnalyzePayload = {
      locale,
      mode: mode === "demo" ? "demo" : "live",
      metrics: lastMetrics,
      settings: settingsSnapshot(settings),
      structures: Object.keys(STRUCTURES),
      frame: { width: eng.width, height: eng.height },
      ...(imageDataUrl ? { imageDataUrl } : {}),
    };
    const response = await requestAiAnalysis(payload, controller.signal);
    aiModelEl.textContent = response.model ? t(locale, "ai.model", { model: response.model }) : "";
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
  stageBar.hidden = next === "idle";
  stageBadge.textContent = t(locale, next === "demo" ? "stage.demo" : "stage.live");
  stageBadge.classList.toggle("live", next === "live");
  syncAiControls();
}

function applyLanguage(): void {
  document.documentElement.lang = locale;
  for (const el of Array.from(document.querySelectorAll<HTMLElement>("[data-i18n]"))) {
    el.textContent = t(locale, el.dataset.i18n as MessageKey);
  }
  for (const el of Array.from(document.querySelectorAll<HTMLElement>("[data-i18n-title]"))) {
    const text = t(locale, el.dataset.i18nTitle as MessageKey);
    el.title = text;
    el.setAttribute("aria-label", text);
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
      list.append(item);
    }
    section.append(list);
    atlasList.append(section);
  }
  atlasCount.textContent = String(total);
}

// ------------------------------ tracking readout ------------------------------

function renderReadout(m: TrackingMetrics): void {
  lastMetrics = m;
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
  }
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
      const resize = () => {
        const rect = stage.getBoundingClientRect();
        if (rect.width > 0 && rect.height > 0) created.resize(rect.width, rect.height);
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
      return { face, hand, pose };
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

// ------------------------------ live camera mode ------------------------------

function startLiveLoop(eng: MirrorEngine, trackers: Trackers): void {
  stopLoop();
  let lastTime = -1;
  let lostAt = 0;
  let maskBuf: BodyMask | undefined;

  const tick = () => {
    rafId = requestAnimationFrame(tick);
    if (video.readyState < 2 || video.currentTime === lastTime) return;
    lastTime = video.currentTime;
    const now = performance.now();

    let faceLms: readonly { x: number; y: number; z?: number }[] | null = null;
    let hands: readonly { x: number; y: number; z?: number }[][] = [];
    let sides: boolean[] = [];
    let body: BodyInput | null = null;
    try {
      const faceResult = trackers.face.detectForVideo(video, now);
      faceLms = faceResult.faceLandmarks?.[0] ?? null;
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
        hands = detected;
      }
      if (trackers.pose && settings.body) {
        // Masks only live inside the callback, so the veil copy is made here (downsampled, reused buffer).
        const wantMask = settings.real < 0.98;
        trackers.pose.detectForVideo(video, now, (poseResult) => {
          const lms = poseResult.landmarks?.[0] ?? null;
          let mask: BodyMask | null = null;
          const m = poseResult.segmentationMasks?.[0];
          if (lms && m && wantMask) {
            maskBuf = downsampleMask(m.getAsFloat32Array(), m.width, m.height, 192, maskBuf);
            mask = maskBuf;
          }
          body = { lms, mask };
        });
      }
    } catch (error) {
      setStatus("status.trackerError", "bad", { msg: error instanceof Error ? error.message : String(error) });
      return;
    }

    eng.renderFrame(now, faceLms, hands, sides, body);
    const coverage = eng.bodyCoverage;
    if (coverage === "full" || coverage === "torso") {
      setStatus(eng.headMode === "pose" ? "status.bodyFar" : "status.bodyFull", "ok");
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
    if (!trackers.hand) $<HTMLInputElement>("L_hands").disabled = true;
    if (!trackers.pose) $<HTMLInputElement>("L_body").disabled = true;
    setMode("live");
    startLiveLoop(eng, trackers);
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
    const params = new URLSearchParams(location.search);
    const still = params.has("still");
    const far = params.has("far");
    const tick = () => {
      if (!still) rafId = requestAnimationFrame(tick);
      eng.demoFrame(still ? 1.2 : performance.now() / 1000, far);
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
  demoBtn.addEventListener("click", () => {
    void startDemo();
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
}

// ------------------------------ boot ------------------------------

applyLanguage();
syncUI();
bindControls();
if (location.hash === "#demo") void startDemo();
