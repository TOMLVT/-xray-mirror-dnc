import "./styles.css";
import "./analytics.css";
import { ORGAN_BY_ID, ORGAN_SYSTEMS } from "./core/organs";
import {
  BENCHMARK_SECONDS,
  RING_BUFFER_FRAMES,
  TELEMETRY_CHANNEL,
  TELEMETRY_MODEL_VERSION,
  TELEMETRY_STORE_KEY,
  exportFramesCsv,
  exportSessionJson,
  exportSummaryMarkdown,
  gradeMetric,
  makeSessionId,
  organDisplayName,
  summarizeFrames,
  type BenchmarkSessionSummary,
  type FrameMetrics,
  type Grade,
  type StoredTelemetry,
  type TelemetryMessage,
} from "./core/telemetry";
import type { Locale } from "./core/types";

// ------------------------------ i18n ------------------------------

const TEXT = {
  vi: {
    "an.title": "X-Ray Cam Analytics",
    "an.subtitle": "Thống kê & đánh giá độ chính xác theo thời gian thực",
    "an.back": "← X-Ray Mirror",
    "an.session": "Phiên:",
    "an.model": "Mô hình:",
    "an.frames": "Số khung:",
    "an.duration": "Thời lượng:",
    "an.hint": "Mở X-Ray Mirror ở tab khác rồi bấm Demo hoặc Start camera để truyền số liệu trực tiếp về trang này.",
    "an.footer": "Analytics đo bằng dữ liệu theo dõi thực tế trên trình duyệt; là chỉ số chất lượng hiển thị, không phải chẩn đoán lâm sàng.",
    "kpi.overall": "Độ chính xác tổng hợp",
    "kpi.containment": "Nội tạng trong cơ thể",
    "kpi.jitter": "Độ ổn định theo dõi",
    "chart.quality": "Detection Score & Containment theo thời gian",
    "chart.detection": "Detection score",
    "chart.containment": "Containment",
    "chart.latency": "Phân tách độ trễ",
    "chart.inference": "Suy luận (Inference)",
    "chart.render": "Kết xuất (Render)",
    "table.title": "Chi tiết theo từng cơ quan",
    "table.organ": "Cơ quan",
    "table.system": "Hệ cơ quan",
    "table.confidence": "Confidence",
    "table.occluded": "Bị che khuất",
    "table.inbounds": "Trong khung",
    "table.note": "Ghi chú hiệu chỉnh",
    "bench.title": "Benchmark & xuất báo cáo",
    "bench.plan": "Quy trình 30 s: 10 s đứng yên · 10 s xoay nghiêng · 10 s giơ tay che ngực",
    "bench.start": "Bắt đầu ghi Benchmark (30 giây)",
    "bench.stop": "Dừng ghi Benchmark",
    "bench.compare": "So sánh phiên bản",
    "bench.csv": "Xuất CSV",
    "bench.json": "Xuất JSON",
    "bench.md": "Xuất Markdown",
    "conn.live": "Đang nhận trực tiếp",
    "conn.demo": "Demo trực tiếp",
    "conn.snapshot": "Phiên đã lưu",
    "conn.offline": "Chưa có dữ liệu",
    "grade.pass": "TỐT",
    "grade.warn": "CẢNH BÁO",
    "grade.fail": "KÉM",
    "grade.none": "—",
    "theme.toDark": "Chuyển sang chế độ tối",
    "theme.toLight": "Chuyển sang chế độ sáng",
    "table.empty": "Chưa có dữ liệu theo dõi. Hãy mở X-Ray Mirror và bật camera hoặc demo.",
    "table.noteMask": "Nằm trong mask: {v}%",
    "table.noteNoMask": "Chưa có mặt nạ phân đoạn",
    "table.meta": "{n} cơ quan · cập nhật {t}",
    "yes": "Có",
    "no": "Không",
    "bench.progress": "Đang ghi… {s}/{total}s · giai đoạn: {phase}",
    "phase.still": "đứng yên",
    "phase.turn": "xoay nghiêng",
    "phase.hand": "giơ tay che ngực",
    "bench.done": "Benchmark hoàn tất",
    "bench.resultMeta": "{session} · {model} · {dur}s · {frames} khung",
    "bench.metric": "Chỉ số",
    "bench.value": "Giá trị",
    "compare.title": "So sánh phiên bản: {session} ({model})",
    "compare.current": "Hiện tại",
    "compare.old": "Phiên bản cũ",
    "toast.benchEmpty": "Chưa nhận được khung dữ liệu nào để ghi benchmark.",
    "toast.exportEmpty": "Chưa có dữ liệu để xuất.",
    "toast.compareOk": "Đã tải tệp so sánh.",
    "toast.compareBad": "Tệp JSON không hợp lệ cho so sánh phiên bản.",
  },
  en: {
    "an.title": "X-Ray Cam Analytics",
    "an.subtitle": "Real-time tracking & accuracy dashboard",
    "an.back": "← X-Ray Mirror",
    "an.session": "Session:",
    "an.model": "Model:",
    "an.frames": "Frames:",
    "an.duration": "Duration:",
    "an.hint": "Open X-Ray Mirror in another tab, then start a demo or the camera to stream live telemetry here.",
    "an.footer": "Metrics are measured from browser tracking; they describe display quality, not a clinical diagnosis.",
    "kpi.overall": "Overall Accuracy",
    "kpi.containment": "Anatomical Containment",
    "kpi.jitter": "Tracking Stability",
    "chart.quality": "Detection Score & Containment over time",
    "chart.detection": "Detection score",
    "chart.containment": "Containment",
    "chart.latency": "Latency breakdown",
    "chart.inference": "Inference",
    "chart.render": "Render",
    "table.title": "Organ-by-organ breakdown",
    "table.organ": "Organ",
    "table.system": "System",
    "table.confidence": "Confidence",
    "table.occluded": "Occluded",
    "table.inbounds": "In bounds",
    "table.note": "Calibration note",
    "bench.title": "Benchmark & report export",
    "bench.plan": "30 s protocol: 10 s still · 10 s turn sideways · 10 s hand over chest",
    "bench.start": "Start Recording Benchmark (30s)",
    "bench.stop": "Stop Recording Benchmark",
    "bench.compare": "Compare versions",
    "bench.csv": "Export CSV",
    "bench.json": "Export JSON",
    "bench.md": "Export Markdown",
    "conn.live": "Live stream",
    "conn.demo": "Live demo",
    "conn.snapshot": "Saved session",
    "conn.offline": "Waiting for data",
    "grade.pass": "PASS",
    "grade.warn": "WARN",
    "grade.fail": "FAIL",
    "grade.none": "—",
    "theme.toDark": "Switch to dark mode",
    "theme.toLight": "Switch to light mode",
    "table.empty": "No tracking frames yet. Open X-Ray Mirror and start the camera or demo.",
    "table.noteMask": "Inside mask: {v}%",
    "table.noteNoMask": "No segmentation mask yet",
    "table.meta": "{n} organs · updated {t}",
    "yes": "Yes",
    "no": "No",
    "bench.progress": "Recording… {s}/{total}s · phase: {phase}",
    "phase.still": "still",
    "phase.turn": "turn sideways",
    "phase.hand": "hand over chest",
    "bench.done": "Benchmark complete",
    "bench.resultMeta": "{session} · {model} · {dur}s · {frames} frames",
    "bench.metric": "Metric",
    "bench.value": "Value",
    "compare.title": "Compare versions: {session} ({model})",
    "compare.current": "Current",
    "compare.old": "Old version",
    "toast.benchEmpty": "No frames received to record a benchmark yet.",
    "toast.exportEmpty": "No data to export yet.",
    "toast.compareOk": "Comparison file loaded.",
    "toast.compareBad": "Invalid JSON file for version comparison.",
  },
} as const;

type TextKey = keyof (typeof TEXT)["vi"];

const $ = <T extends HTMLElement>(id: string): T => document.getElementById(id) as T;
const storage = (() => {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
})();

function readStoredLocale(): Locale {
  try {
    const direct = storage?.getItem("xr_analytics_locale");
    if (direct === "en" || direct === "vi") return direct;
    const settings = storage?.getItem("xr_settings_v2");
    if (settings) {
      const parsed = JSON.parse(settings) as { locale?: string };
      if (parsed.locale === "en" || parsed.locale === "vi") return parsed.locale;
    }
  } catch {
    /* ignore */
  }
  return "vi";
}

let locale: Locale = readStoredLocale();
const t = (key: TextKey, vars?: Record<string, string | number>): string => {
  let text: string = TEXT[locale][key] ?? TEXT.vi[key] ?? key;
  if (vars) for (const [k, v] of Object.entries(vars)) text = text.replaceAll(`{${k}}`, String(v));
  return text;
};

// ------------------------------ state ------------------------------

let frames: FrameMetrics[] = [];
let sessionId = makeSessionId();
let modelVersion = TELEMETRY_MODEL_VERSION;
let source: "live" | "demo" | null = null;
let lastFrameAt = 0;
let hasLiveLink = false;

interface BenchmarkState {
  summary: BenchmarkSessionSummary;
  frames: FrameMetrics[];
}
let benchmark: BenchmarkState | null = null;
let recording = false;
let recordFrames: FrameMetrics[] = [];
let recordStart = 0;
let recordTimer = 0;

interface CompareState {
  summary: BenchmarkSessionSummary;
  frames?: FrameMetrics[];
}
let compare: CompareState | null = null;

let theme: "light" | "dark" = storage?.getItem("xr_theme") === "dark" ? "dark" : "light";
let renderTimer = 0;
let channel: BroadcastChannel | null = null;
let toastTimer = 0;

// ------------------------------ helpers ------------------------------

function fmtTime(ms: number): string {
  try {
    return new Date(ms).toLocaleTimeString(locale === "vi" ? "vi-VN" : "en-US", { hour12: false });
  } catch {
    return "—";
  }
}

function badge(grade: Grade): HTMLElement {
  const el = document.createElement("span");
  el.className = `badge ${grade}`;
  el.textContent = t(`grade.${grade}` as TextKey);
  return el;
}

function showToast(message: string): void {
  const el = $("toast");
  el.textContent = message;
  el.hidden = false;
  window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => (el.hidden = true), 2400);
}

function cssVar(name: string, fallback: string): string {
  const value = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  return value || fallback;
}

function currentMeta() {
  return { sessionId, modelVersion };
}

function currentSummary(): BenchmarkSessionSummary | null {
  return summarizeFrames(frames, currentMeta());
}

function latestFrame(): FrameMetrics | undefined {
  return frames[frames.length - 1];
}

// ------------------------------ theme & language ------------------------------

function applyTheme(persist = true): void {
  document.documentElement.dataset.theme = theme;
  const meta = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
  if (meta) meta.content = theme === "dark" ? "#090c13" : "#f4f7fb";
  const btn = $<HTMLButtonElement>("themeToggle");
  const label = t(theme === "dark" ? "theme.toLight" : "theme.toDark");
  btn.title = label;
  btn.setAttribute("aria-label", label);
  if (persist) {
    try {
      storage?.setItem("xr_theme", theme);
    } catch {
      /* ignore */
    }
  }
}

function applyLanguage(): void {
  document.documentElement.lang = locale;
  for (const el of Array.from(document.querySelectorAll<HTMLElement>("[data-i18n]"))) {
    el.textContent = t(el.dataset.i18n as TextKey);
  }
  for (const btn of Array.from(document.querySelectorAll<HTMLButtonElement>("[data-lang]"))) {
    btn.classList.toggle("on", btn.dataset.lang === locale);
    btn.setAttribute("aria-pressed", String(btn.dataset.lang === locale));
  }
  $("benchBtn").textContent = recording ? t("bench.stop") : t("bench.start");
  applyTheme(false);
  renderAll();
}

// ------------------------------ data bridge ------------------------------

function setFrames(next: FrameMetrics[], nextSession: string, nextModel: string, nextSource: "live" | "demo" | null): void {
  frames = next.slice(-RING_BUFFER_FRAMES);
  sessionId = nextSession || sessionId;
  modelVersion = nextModel || modelVersion;
  source = nextSource;
  scheduleRender();
}

function onTelemetryMessage(message: TelemetryMessage): void {
  if (!message || typeof message !== "object") return;
  if (message.type === "frame") {
    hasLiveLink = true;
    lastFrameAt = Date.now();
    frames.push(message.frame);
    if (frames.length > RING_BUFFER_FRAMES) frames.splice(0, frames.length - RING_BUFFER_FRAMES);
    sessionId = message.sessionId || sessionId;
    modelVersion = message.modelVersion || modelVersion;
    source = message.source ?? "live";
    if (recording) {
      recordFrames.push(message.frame);
        }
    scheduleRender();
  } else if (message.type === "snapshot") {
    hasLiveLink = true;
    lastFrameAt = Date.now();
    setFrames(message.frames ?? [], message.sessionId, message.modelVersion, message.source ?? null);
  } else if (message.type === "clear") {
    frames = [];
    scheduleRender();
  }
}

function loadStoredTelemetry(): void {
  try {
    const raw = storage?.getItem(TELEMETRY_STORE_KEY);
    if (!raw) return;
    const parsed = JSON.parse(raw) as StoredTelemetry;
    if (Array.isArray(parsed.frames) && parsed.frames.length) {
      frames = parsed.frames.slice(-RING_BUFFER_FRAMES);
      sessionId = parsed.sessionId || sessionId;
      modelVersion = parsed.modelVersion || modelVersion;
      source = parsed.source ?? null;
    }
  } catch {
    /* ignore corrupt cache */
  }
}

function setupBridge(): void {
  loadStoredTelemetry();
  if ("BroadcastChannel" in window) {
    channel = new BroadcastChannel(TELEMETRY_CHANNEL);
    channel.onmessage = (event) => onTelemetryMessage(event.data as TelemetryMessage);
    channel.postMessage({ type: "hello" } satisfies TelemetryMessage);
  }
  window.setInterval(updateConnection, 1000);
}

function updateConnection(): void {
  const pill = $("connectionPill");
  const text = $("connectionText");
  const now = Date.now();
  let state: "live" | "snapshot" | "offline" = "offline";
  let label = t("conn.offline");
  if (hasLiveLink && now - lastFrameAt < 3500) {
    state = "live";
    label = source === "demo" ? t("conn.demo") : t("conn.live");
  } else if (frames.length) {
    state = "snapshot";
    label = t("conn.snapshot");
  }
  pill.dataset.state = state;
  text.textContent = label;
  $("sourceHint").textContent = state === "offline" ? t("an.hint") : "";
}

// ------------------------------ rendering ------------------------------

function scheduleRender(): void {
  if (renderTimer) return;
  renderTimer = window.setTimeout(() => {
    renderTimer = 0;
    renderAll();
  }, 100);
}

function renderMeta(): void {
  $("sessionId").textContent = sessionId;
  $("modelVersion").textContent = modelVersion;
  $("frameCount").textContent = String(frames.length);
  const duration = frames.length > 1 ? (frames[frames.length - 1].timestamp - frames[0].timestamp) / 1000 : 0;
  $("sessionDuration").textContent = `${duration.toFixed(1)} s`;
  updateConnection();
}

function meanOf(values: readonly (number | null)[]): number | null {
  const valid = values.filter((v): v is number => v !== null && Number.isFinite(v));
  return valid.length ? valid.reduce((a, b) => a + b, 0) / valid.length : null;
}

function renderOrganTable(): void {
  const body = $("organBody");
  body.textContent = "";
  const latest = latestFrame();
  const scores = latest?.organScores ?? {};
  const ids = Object.keys(scores);
  const metaEl = $("tableMeta");
  metaEl.textContent = latest ? t("table.meta", { n: ids.length, t: fmtTime(latest.timestamp) }) : "";
  if (!ids.length) {
    const tr = document.createElement("tr");
    const td = document.createElement("td");
    td.colSpan = 6;
    td.className = "small";
    td.textContent = t("table.empty");
    tr.append(td);
    body.append(tr);
    return;
  }
  ids.sort((a, b) => {
    const order = (id: string) => {
      const key = ORGAN_BY_ID[id]?.system ?? "";
      return key;
    };
    return order(a).localeCompare(order(b)) || organDisplayName(a, locale).localeCompare(organDisplayName(b, locale));
  });
  for (const id of ids) {
    const score = scores[id];
    const def = ORGAN_BY_ID[id];
    const tr = document.createElement("tr");

    const organTd = document.createElement("td");
    organTd.className = "organ";
    organTd.textContent = organDisplayName(id, locale);
    tr.append(organTd);

    const systemTd = document.createElement("td");
    const sys = document.createElement("span");
    sys.className = "an-system";
    const dot = document.createElement("i");
    const systemKey = def?.system ?? score.system;
    const info = systemKey ? ORGAN_SYSTEMS[systemKey] : undefined;
    dot.style.background = info?.color ?? "var(--dim)";
    sys.append(dot, document.createTextNode(info ? info.name[locale] : "—"));
    systemTd.append(sys);
    tr.append(systemTd);

    const confTd = document.createElement("td");
    const conf = document.createElement("div");
    conf.className = "an-conf";
    const bar = document.createElement("span");
    bar.className = "an-conf-bar";
    const fill = document.createElement("i");
    fill.style.width = `${Math.round(Math.max(0, Math.min(1, score.confidence)) * 100)}%`;
    fill.style.background =
      score.confidence >= 0.85 ? "var(--ok)" : score.confidence >= 0.65 ? "var(--warn-ink)" : "var(--bad)";
    bar.append(fill);
    const val = document.createElement("b");
    val.textContent = `${Math.round(score.confidence * 100)}%`;
    conf.append(bar, val);
    confTd.append(conf);
    tr.append(confTd);

    const occTd = document.createElement("td");
    occTd.append(badge(score.isOccluded ? "warn" : "pass"));
    occTd.lastElementChild!.textContent = score.isOccluded ? t("yes") : t("no");
    occTd.firstElementChild!.className = `badge ${score.isOccluded ? "warn" : "pass"}`;
    // Use explicit label instead of PASS/WARN text for yes/no columns.
    const occBadge = occTd.firstElementChild as HTMLElement;
    occBadge.textContent = score.isOccluded ? t("yes") : t("no");
    tr.append(occTd);

    const boundsTd = document.createElement("td");
    const boundsBadge = badge(score.inBounds ? "pass" : "fail");
    boundsBadge.textContent = score.inBounds ? t("yes") : t("no");
    boundsTd.append(boundsBadge);
    tr.append(boundsTd);

    const noteTd = document.createElement("td");
    noteTd.className = "small";
    noteTd.textContent =
      score.containment === null || score.containment === undefined
        ? t("table.noteNoMask")
        : t("table.noteMask", { v: score.containment.toFixed(0) });
    tr.append(noteTd);

    body.append(tr);
  }
}

// ------------------------------ charts ------------------------------

function chartColors() {
  return {
    fg: cssVar("--fg", "#122033"),
    dim: cssVar("--dim", "#56667d"),
    line: cssVar("--line", "#d5e0ee"),
    panel: cssVar("--panel", "#ffffff"),
    accent: cssVar("--accent", "#0f78c8"),
    ok: cssVar("--ok", "#15803d"),
    warn: cssVar("--warn-ink", "#945600"),
  };
}

function drawChart(
  canvas: HTMLCanvasElement,
  series: { values: (number | null)[]; color: string; dashed?: boolean }[],
  opts: { min: number; max: number; unit: string; startTime?: number },
): void {
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  const rect = canvas.getBoundingClientRect();
  const cssW = Math.max(240, rect.width || canvas.parentElement?.clientWidth || 480);
  const cssH = 230;
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  canvas.width = Math.round(cssW * dpr);
  canvas.height = Math.round(cssH * dpr);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  const colors = chartColors();
  ctx.clearRect(0, 0, cssW, cssH);

  const pad = { left: 42, right: 12, top: 14, bottom: 24 };
  const w = cssW - pad.left - pad.right;
  const h = cssH - pad.top - pad.bottom;
  const count = Math.max(...series.map((s) => s.values.length), 0);
  ctx.font = '11px system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';
  ctx.textBaseline = "middle";

  if (count < 2) {
    ctx.fillStyle = colors.dim;
    ctx.textAlign = "center";
    ctx.fillText(locale === "vi" ? "Đang chờ dữ liệu trực tiếp…" : "Waiting for live frames…", cssW / 2, cssH / 2);
    return;
  }

  // Horizontal grid + y labels.
  const ticks = 4;
  ctx.lineWidth = 1;
  for (let i = 0; i <= ticks; i++) {
    const tval = opts.min + ((opts.max - opts.min) * i) / ticks;
    const y = pad.top + h - (i / ticks) * h;
    ctx.strokeStyle = colors.line;
    ctx.globalAlpha = 0.65;
    ctx.beginPath();
    ctx.moveTo(pad.left, y + 0.5);
    ctx.lineTo(pad.left + w, y + 0.5);
    ctx.stroke();
    ctx.globalAlpha = 1;
    ctx.fillStyle = colors.dim;
    ctx.textAlign = "right";
    ctx.fillText(`${formatTick(tval, opts.unit)}`, pad.left - 7, y);
  }

  // X labels (relative seconds).
  const first = opts.startTime ?? 0;
  const last = opts.startTime ?? 0;
  void first;
  void last;
  ctx.textAlign = "center";
  ctx.fillStyle = colors.dim;
  ctx.fillText(locale === "vi" ? "gần nhất" : "latest", pad.left + w * 0.5, cssH - 10);

  const plot = (values: (number | null)[], color: string, dashed = false) => {
    ctx.save();
    ctx.strokeStyle = color;
    ctx.lineWidth = dashed ? 1.6 : 2;
    ctx.setLineDash(dashed ? [5, 4] : []);
    ctx.globalAlpha = dashed ? 0.65 : 1;
    ctx.beginPath();
    let started = false;
    values.forEach((value, i) => {
      if (value === null || !Number.isFinite(value)) {
        started = false;
        return;
      }
      const x = pad.left + (i / Math.max(1, count - 1)) * w;
      const y = pad.top + h - ((value - opts.min) / (opts.max - opts.min)) * h;
      if (!started) {
        ctx.moveTo(x, y);
        started = true;
      } else ctx.lineTo(x, y);
    });
    ctx.stroke();
    ctx.restore();
  };
  for (const s of series) plot(s.values, s.color, s.dashed);

  // Draw soft glow for the primary line (subtle, no fill to keep chart readable).
  if (series.length) {
    ctx.globalAlpha = 0.14;
    ctx.fillStyle = series[0].color;
    ctx.beginPath();
    const vals = series[0].values;
    const yOf = (v: number) => pad.top + h - ((v - opts.min) / (opts.max - opts.min)) * h;
    const firstIdx = vals.findIndex((v) => v !== null && Number.isFinite(v));
    if (firstIdx >= 0) {
      ctx.moveTo(pad.left + (firstIdx / Math.max(1, count - 1)) * w, pad.top + h);
      let lastIdx = firstIdx;
      vals.forEach((v, i) => {
        if (v === null || !Number.isFinite(v)) return;
        ctx.lineTo(pad.left + (i / Math.max(1, count - 1)) * w, yOf(v));
        lastIdx = i;
      });
      ctx.lineTo(pad.left + (lastIdx / Math.max(1, count - 1)) * w, pad.top + h);
      ctx.closePath();
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  }
}

function formatTick(value: number, unit: string): string {
  if (unit === "%") return `${Math.round(value)}%`;
  if (unit === "ms") return `${value.toFixed(0)}`;
  if (unit === "px") return value.toFixed(1);
  return value.toFixed(2);
}

function renderCharts(): void {
  const colors = chartColors();
  const detection = frames.map((f) => f.pose.detectionScore * 100);
  const containment = frames.map((f) => f.anatomy.torsoContainmentRate);
  const qualitySeries: { values: (number | null)[]; color: string; dashed?: boolean }[] = [
    { values: detection, color: colors.accent },
    { values: containment, color: colors.ok },
  ];
  const latencySeries: { values: (number | null)[]; color: string; dashed?: boolean }[] = [
    { values: frames.map((f) => f.latencyMs.inference), color: colors.accent },
    { values: frames.map((f) => f.latencyMs.render), color: colors.warn },
  ];
  if (compare?.frames?.length) {
    const cf = compare.frames.slice(-RING_BUFFER_FRAMES);
    qualitySeries.push({ values: cf.map((f) => f.pose.detectionScore * 100), color: colors.accent, dashed: true });
    qualitySeries.push({ values: cf.map((f) => f.anatomy.torsoContainmentRate), color: colors.ok, dashed: true });
    latencySeries.push({ values: cf.map((f) => f.latencyMs.inference), color: colors.accent, dashed: true });
    latencySeries.push({ values: cf.map((f) => f.latencyMs.render), color: colors.warn, dashed: true });
  }
  drawChart($<HTMLCanvasElement>("qualityChart"), qualitySeries, {
    min: 0,
    max: 100,
    unit: "%",
    startTime: frames[0]?.timestamp,
  });

  const allLatency = latencySeries.flatMap((s) => s.values).filter((v): v is number => v !== null && Number.isFinite(v));
  const latMax = Math.max(33, Math.ceil(Math.max(...allLatency, 0) * 1.15));
  drawChart($<HTMLCanvasElement>("latencyChart"), latencySeries, {
    min: 0,
    max: latMax,
    unit: "ms",
    startTime: frames[0]?.timestamp,
  });
}

function renderAll(): void {
  renderMeta();
  renderOrganTable();
  renderCharts();
}

// ------------------------------ benchmark ------------------------------

function updateBenchUi(): void {
  const progress = $("benchProgress");
  const btn = $<HTMLButtonElement>("benchBtn");
  if (!recording) {
    progress.hidden = true;
    btn.textContent = t("bench.start");
    return;
  }
  progress.hidden = false;
  btn.textContent = t("bench.stop");
  const elapsed = Math.min(BENCHMARK_SECONDS, (performance.now() - recordStart) / 1000);
  $("benchBar").style.width = `${Math.min(100, (elapsed / BENCHMARK_SECONDS) * 100)}%`;
  const phase = elapsed < 10 ? "phase.still" : elapsed < 20 ? "phase.turn" : "phase.hand";
  $("benchPhase").textContent = t("bench.progress", {
    s: Math.floor(elapsed),
    total: BENCHMARK_SECONDS,
    phase: t(phase as TextKey),
  });
}

function toggleBenchmark(): void {
  if (recording) {
    stopBenchmark(false);
    return;
  }
  recordFrames = [];
  recordStart = performance.now();
  recording = true;
  benchmark = null;
  $("benchmarkResult").hidden = true;
  updateBenchUi();
  recordTimer = window.setInterval(() => {
    const elapsed = (performance.now() - recordStart) / 1000;
    updateBenchUi();
    if (elapsed >= BENCHMARK_SECONDS) stopBenchmark(true);
  }, 120);
}

function stopBenchmark(auto: boolean): void {
  if (!recording) return;
  recording = false;
  window.clearInterval(recordTimer);
  recordTimer = 0;
  const elapsed = (performance.now() - recordStart) / 1000;
  updateBenchUi();
  $("benchProgress").hidden = true;
  if (!recordFrames.length) {
    showToast(t("toast.benchEmpty"));
    return;
  }
  const session = `bench-${makeSessionId().slice(3)}`;
  const summary = summarizeFrames(recordFrames, {
    sessionId: session,
    modelVersion,
    durationSec: auto ? BENCHMARK_SECONDS : Math.min(elapsed, BENCHMARK_SECONDS),
  });
  if (!summary) return;
  benchmark = { summary, frames: recordFrames };
  renderBenchmarkResult();
  renderCompareResult();
}

function metricRows(summary: BenchmarkSessionSummary, framesForReproj?: readonly FrameMetrics[]): [string, string, Grade][] {
  const reproj = meanOf((framesForReproj ?? []).map((f) => f.pose.reprojectionErrorPx));
  const hasContainment = Boolean(framesForReproj?.some((f) => f.anatomy.torsoContainmentRate !== null));
  const hasIoU = Boolean(framesForReproj?.some((f) => f.anatomy.torsoIoU !== null));
  return [
    [t("kpi.overall"), `${(summary.overallAccuracyScore ?? 0).toFixed(1)}%`, gradeOverall(summary.overallAccuracyScore ?? 0)],
    ["Detection Score", `${(summary.averages.detectionScore * 100).toFixed(1)}%`, gradeMetric("detectionScore", summary.averages.detectionScore * 100)],
    [
      t("kpi.containment"),
      hasContainment ? `${summary.averages.containmentRate.toFixed(1)}%` : "—",
      hasContainment ? gradeMetric("containmentRate", summary.averages.containmentRate) : "none",
    ],
    ["Torso IoU", hasIoU ? summary.averages.torsoIoU.toFixed(3) : "—", hasIoU ? gradeMetric("torsoIoU", summary.averages.torsoIoU) : "none"],
    ["Reprojection", reproj === null ? "—" : `${reproj.toFixed(1)} px`, gradeMetric("reprojectionErrorPx", reproj)],
    [t("kpi.jitter"), `${summary.averages.jitterPx.toFixed(2)} px/frame`, gradeMetric("jitterPx", summary.averages.jitterPx)],
    [t("chart.latency"), `${summary.averages.latencyTotalMs.toFixed(1)} ms (p95 ${summary.p95LatencyMs.toFixed(1)} ms)`, gradeMetric("latencyTotalMs", summary.averages.latencyTotalMs)],
    ["FPS", summary.averages.fps.toFixed(1), gradeMetric("fps", summary.averages.fps)],
    ["Occlusion events", String(summary.occlusionEventsCount), "none"],
  ];
}

function gradeOverall(score: number): Grade {
  return score >= 85 ? "pass" : score >= 70 ? "warn" : "fail";
}

function renderBenchmarkResult(): void {
  const box = $("benchmarkResult");
  if (!benchmark) {
    box.hidden = true;
    return;
  }
  box.hidden = false;
  box.textContent = "";
  const h4 = document.createElement("h4");
  h4.textContent = t("bench.done");
  const meta = document.createElement("p");
  meta.className = "small";
  meta.textContent = t("bench.resultMeta", {
    session: benchmark.summary.sessionId,
    model: benchmark.summary.modelVersion,
    dur: benchmark.summary.durationSec.toFixed(1),
    frames: benchmark.summary.totalFrames,
  });
  box.append(h4, meta);
  const grid = document.createElement("div");
  grid.className = "an-result-grid";
  for (const [name, value, grade] of metricRows(benchmark.summary, benchmark.frames)) {
    const cell = document.createElement("div");
    const label = document.createElement("b");
    label.textContent = name;
    const valueEl = document.createElement("span");
    valueEl.textContent = value;
    cell.append(label, valueEl);
    if (grade !== "none") cell.append(" ", badge(grade));
    grid.append(cell);
  }
  box.append(grid);
}

function renderCompareResult(): void {
  const box = $("compareResult");
  if (!compare) {
    box.hidden = true;
    return;
  }
  const current = benchmark?.summary ?? currentSummary();
  const currentFrames = benchmark?.frames ?? frames;
  box.hidden = false;
  box.textContent = "";
  const h4 = document.createElement("h4");
  h4.textContent = t("compare.title", {
    session: compare.summary.sessionId ?? "—",
    model: compare.summary.modelVersion ?? "—",
  });
  box.append(h4);
  if (!current) {
    const p = document.createElement("p");
    p.className = "small";
    p.textContent = t("table.empty");
    box.append(p);
    return;
  }
  const table = document.createElement("table");
  table.className = "an-compare-table";
  const thead = document.createElement("thead");
  const hr = document.createElement("tr");
  for (const heading of [t("bench.metric"), t("compare.current"), t("compare.old"), t("bench.value")]) {
    const th = document.createElement("th");
    th.textContent = heading;
    hr.append(th);
  }
  thead.append(hr);
  table.append(thead);
  const tbody = document.createElement("tbody");
  const currentRows = metricRows(current, currentFrames);
  const oldRows = metricRows(compare.summary, compare.frames);
  currentRows.forEach(([name, curValue], idx) => {
    const tr = document.createElement("tr");
    const nameTd = document.createElement("td");
    nameTd.textContent = name;
    const curTd = document.createElement("td");
    curTd.className = "num";
    curTd.textContent = curValue;
    const oldTd = document.createElement("td");
    oldTd.className = "num";
    oldTd.textContent = oldRows[idx]?.[1] ?? "—";
    const gradeTd = document.createElement("td");
    const oldGrade = oldRows[idx]?.[2] ?? "none";
    if (oldGrade !== "none") gradeTd.append(badge(oldGrade));
    tr.append(nameTd, curTd, oldTd, gradeTd);
    tbody.append(tr);
  });
  table.append(tbody);
  box.append(table);
}

// ------------------------------ exports ------------------------------

function download(filename: string, content: string, mime: string): void {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.append(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function exportData(): { summary: BenchmarkSessionSummary; frames: FrameMetrics[] } | null {
  const useFrames = benchmark?.frames ?? frames;
  if (!useFrames.length) {
    showToast(t("toast.exportEmpty"));
    return null;
  }
  const summary =
    benchmark?.summary ??
    summarizeFrames(useFrames, currentMeta()) ??
    null;
  if (!summary) {
    showToast(t("toast.exportEmpty"));
    return null;
  }
  return { summary, frames: useFrames };
}

function bindEvents(): void {
  $("themeToggle").addEventListener("click", () => {
    theme = theme === "dark" ? "light" : "dark";
    applyTheme();
    renderCharts();
  });
  for (const btn of Array.from(document.querySelectorAll<HTMLButtonElement>("[data-lang]"))) {
    btn.addEventListener("click", () => {
      locale = btn.dataset.lang === "en" ? "en" : "vi";
      try {
        storage?.setItem("xr_analytics_locale", locale);
      } catch {
        /* ignore */
      }
      applyLanguage();
    });
  }
  $("benchBtn").addEventListener("click", toggleBenchmark);
  $<HTMLInputElement>("compareFile").addEventListener("change", (event) => {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = "";
    if (!file) return;
    void file
      .text()
      .then((text) => {
        const parsed = JSON.parse(text) as { summary?: BenchmarkSessionSummary; frames?: FrameMetrics[] } | BenchmarkSessionSummary;
        const summary =
          parsed && typeof parsed === "object" && "summary" in parsed && parsed.summary
            ? parsed.summary
            : (parsed as BenchmarkSessionSummary);
        if (!summary || typeof summary !== "object" || !summary.averages || typeof summary.averages.detectionScore !== "number") {
          throw new Error("bad summary");
        }
        const rawFrames =
          parsed && typeof parsed === "object" && "frames" in parsed && Array.isArray(parsed.frames) ? parsed.frames : undefined;
        compare = { summary, frames: rawFrames };
        renderCompareResult();
        renderCharts();
        showToast(t("toast.compareOk"));
      })
      .catch(() => showToast(t("toast.compareBad")));
  });
  $("exportCsv").addEventListener("click", () => {
    const data = exportData();
    if (!data) return;
    download(`xray-analytics-${data.summary.sessionId}.csv`, exportFramesCsv(data.frames), "text/csv;charset=utf-8");
  });
  $("exportJson").addEventListener("click", () => {
    const data = exportData();
    if (!data) return;
    download(
      `xray-analytics-${data.summary.sessionId}.json`,
      exportSessionJson(data.summary, data.frames),
      "application/json",
    );
  });
  $("exportMd").addEventListener("click", () => {
    const data = exportData();
    if (!data) return;
    download(
      `xray-analytics-${data.summary.sessionId}.md`,
      exportSummaryMarkdown(data.summary, data.frames, locale),
      "text/markdown;charset=utf-8",
    );
  });
  const observer = new ResizeObserver(() => renderCharts());
  observer.observe(document.querySelector(".an-charts") as Element);
  window.addEventListener("pagehide", () => channel?.close());
}

// ------------------------------ boot ------------------------------

setupBridge();
bindEvents();
applyTheme(false);
applyLanguage();
updateBenchUi();
window.setInterval(updateConnection, 1000);
