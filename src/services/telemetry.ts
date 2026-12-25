/**
 * Telemetry & accuracy metrics for the X-Ray Cam Analytics Dashboard.
 * Pure TypeScript (no DOM/Three imports) so it can run in the browser, tests
 * and the benchmark exporter.
 */

import type { MaskLike } from "@/types/common.types";
import { ORGAN_BY_ID, type OrganSystemKey } from "@/constants/organs";

export const TELEMETRY_CHANNEL = "xray-telemetry";
export const TELEMETRY_STORE_KEY = "xr_telemetry_latest";
export const TELEMETRY_MODEL_VERSION = "v2.2-normalized-torso";
export const BENCHMARK_SECONDS = 30;
export const RING_BUFFER_FRAMES = 300;

export interface OrganScore {
  confidence: number;
  isOccluded: boolean;
  inBounds: boolean;
  /** Percentage of projected organ samples inside the person mask, null without a mask. */
  containment?: number | null;
  system?: OrganSystemKey;
}

export interface FrameMetrics {
  timestamp: number;
  fps: number;
  latencyMs: { inference: number; render: number; total: number };
  pose: {
    detectionScore: number;
    avgVisibility: number;
    reprojectionErrorPx: number | null;
    jitterPx: number;
  };
  anatomy: {
    torsoContainmentRate: number | null;
    torsoIoU: number | null;
    vlmAlignmentScore?: number | null;
  };
  organScores: Record<string, OrganScore>;
}

export interface BenchmarkAverages {
  detectionScore: number;
  containmentRate: number;
  torsoIoU: number;
  jitterPx: number;
  latencyTotalMs: number;
  fps: number;
}

export interface OrganAverage {
  confidence: number;
  occludedFraction: number;
  inBoundsFraction: number;
}

export interface BenchmarkSessionSummary {
  sessionId: string;
  modelVersion: string;
  durationSec: number;
  totalFrames: number;
  averages: BenchmarkAverages;
  p95LatencyMs: number;
  occlusionEventsCount: number;
  /** Heuristic 0..100 composite score used by the dashboard KPI card. */
  overallAccuracyScore?: number;
  organAverages?: Record<string, OrganAverage>;
}

export type TelemetryMessage =
  | { type: "hello" }
  | { type: "frame"; frame: FrameMetrics; sessionId: string; modelVersion: string; source?: "live" | "demo" }
  | {
      type: "snapshot";
      frames: FrameMetrics[];
      sessionId: string;
      modelVersion: string;
      source?: "live" | "demo";
    }
  | { type: "clear" };

export type StoredTelemetry = {
  frames: FrameMetrics[];
  sessionId: string;
  modelVersion: string;
  source?: "live" | "demo";
  savedAt: number;
};

export function makeSessionId(now = Date.now()): string {
  return `xr-${new Date(now).toISOString().replace(/[-:.TZ]/g, "").slice(0, 14)}-${Math.floor(Math.random() * 1e4)
    .toString(16)
    .padStart(4, "0")}`;
}

/** Fixed-size ring buffer holding the latest N frames. */
export class TelemetryBuffer<T> {
  private readonly items: (T | undefined)[];
  private head = 0;
  private count = 0;

  constructor(readonly capacity: number) {
    this.items = new Array<T | undefined>(Math.max(1, capacity));
  }

  push(item: T): void {
    this.items[this.head] = item;
    this.head = (this.head + 1) % this.items.length;
    if (this.count < this.items.length) this.count++;
  }

  clear(): void {
    this.items.fill(undefined);
    this.head = 0;
    this.count = 0;
  }

  get length(): number {
    return this.count;
  }

  toArray(): T[] {
    const out: T[] = [];
    const n = this.items.length;
    const start = this.count < n ? 0 : this.head;
    for (let i = 0; i < this.count; i++) {
      const item = this.items[(start + i) % n];
      if (item !== undefined) out.push(item);
    }
    return out;
  }

  latest(): T | undefined {
    if (!this.count) return undefined;
    return this.items[(this.head - 1 + this.items.length) % this.items.length];
  }
}

export type MetricKey =
  | "detectionScore"
  | "containmentRate"
  | "torsoIoU"
  | "reprojectionErrorPx"
  | "jitterPx"
  | "latencyTotalMs"
  | "fps";

export type Grade = "pass" | "warn" | "fail" | "none";

interface ThresholdRule {
  direction: "higher" | "lower";
  pass: number;
  warn: number;
}

export const METRIC_THRESHOLDS: Record<MetricKey, ThresholdRule> = {
  detectionScore: { direction: "higher", pass: 90, warn: 75 },
  containmentRate: { direction: "higher", pass: 98, warn: 92 },
  torsoIoU: { direction: "higher", pass: 0.85, warn: 0.7 },
  reprojectionErrorPx: { direction: "lower", pass: 8, warn: 18 },
  jitterPx: { direction: "lower", pass: 1.5, warn: 3.5 },
  latencyTotalMs: { direction: "lower", pass: 33, warn: 55 },
  fps: { direction: "higher", pass: 30, warn: 20 },
};

/** Grade a metric using the dashboard threshold table. Invalid/null values grade as "none". */
export function gradeMetric(key: MetricKey, value: number | null | undefined): Grade {
  if (value === null || value === undefined || !Number.isFinite(value)) return "none";
  const rule = METRIC_THRESHOLDS[key];
  if (rule.direction === "higher") {
    if (value >= rule.pass) return "pass";
    if (value >= rule.warn) return "warn";
    return "fail";
  }
  if (value <= rule.pass) return "pass";
  if (value <= rule.warn) return "warn";
  return "fail";
}

/** Map a value to a 0..1 quality score using the pass/warn thresholds. */
export function normalizedQuality(key: MetricKey, value: number | null | undefined): number {
  if (value === null || value === undefined || !Number.isFinite(value)) return 0;
  const rule = METRIC_THRESHOLDS[key];
  if (rule.direction === "higher") {
    return clamp01(value / rule.pass);
  }
  return clamp01(rule.pass / Math.max(value, 1e-6));
}

/** Heuristic composite score (0..100) from the 5 metric groups. */
export function overallAccuracy(averages: Partial<BenchmarkAverages>, reprojectionErrorPx?: number | null): number {
  const parts: { value: number; weight: number }[] = [];
  const add = (value: number | null | undefined, weight: number) => {
    if (value === null || value === undefined || !Number.isFinite(value)) return;
    parts.push({ value: clamp01(value), weight });
  };
  add(averages.detectionScore === undefined ? undefined : averages.detectionScore, 0.3);
  add(averages.containmentRate === undefined ? undefined : averages.containmentRate / 100, 0.2);
  add(averages.torsoIoU, 0.15);
  add(averages.jitterPx === undefined ? undefined : 1 - clamp01(averages.jitterPx / METRIC_THRESHOLDS.jitterPx.warn), 0.1);
  add(
    averages.latencyTotalMs === undefined
      ? undefined
      : 1 - clamp01(averages.latencyTotalMs / METRIC_THRESHOLDS.latencyTotalMs.warn),
    0.1,
  );
  add(averages.fps === undefined ? undefined : clamp01(averages.fps / METRIC_THRESHOLDS.fps.pass), 0.1);
  if (reprojectionErrorPx !== undefined) {
    add(
      reprojectionErrorPx === null ? undefined : 1 - clamp01(reprojectionErrorPx / METRIC_THRESHOLDS.reprojectionErrorPx.warn),
      0.05,
    );
  }
  if (!parts.length) return 0;
  const totalW = parts.reduce((sum, p) => sum + p.weight, 0);
  const sum = parts.reduce((acc, p) => acc + p.value * p.weight, 0);
  return Math.round((sum / totalW) * 1000) / 10;
}

/** Composite organ confidence using S_organ = w1·S_vis + w2·S_reproj + w3·S_contain. */
export function organConfidence(
  visibility: number,
  reprojection: number | null,
  containment: number | null,
  weights: { visibility: number; reprojection: number; containment: number } = {
    visibility: 0.4,
    reprojection: 0.3,
    containment: 0.3,
  },
): number {
  const parts: { value: number; weight: number }[] = [
    { value: clamp01(visibility), weight: weights.visibility },
  ];
  if (reprojection !== null && Number.isFinite(reprojection)) parts.push({ value: clamp01(reprojection), weight: weights.reprojection });
  if (containment !== null && Number.isFinite(containment)) parts.push({ value: clamp01(containment), weight: weights.containment });
  const totalW = parts.reduce((sum, p) => sum + p.weight, 0);
  if (totalW <= 0) return 0;
  return clamp01(parts.reduce((sum, p) => sum + p.value * p.weight, 0) / totalW);
}

// ------------------------------ mask geometry helpers ------------------------------

export interface NormPoint {
  x: number;
  y: number;
}

/** Read a segmentation mask value at normalized stage coordinates (x right, y down). */
export function maskAlphaAt(mask: MaskLike | null | undefined, x: number, y: number): number {
  if (!mask || mask.width <= 1 || mask.height <= 1 || mask.data.length < mask.width * mask.height) return 0;
  if (!Number.isFinite(x) || !Number.isFinite(y)) return 0;
  const ix = Math.min(mask.width - 1, Math.max(0, Math.round(x * (mask.width - 1))));
  const iy = Math.min(mask.height - 1, Math.max(0, Math.round(y * (mask.height - 1))));
  return mask.data[iy * mask.width + ix] ?? 0;
}

/** Percentage of organ sample points falling inside the live person mask. */
export function containmentRate(samples: readonly NormPoint[], mask: MaskLike | null | undefined): number | null {
  if (!mask || mask.width <= 1 || mask.height <= 1 || !samples.length) return null;
  let inside = 0;
  let total = 0;
  for (const p of samples) {
    if (!Number.isFinite(p.x) || !Number.isFinite(p.y)) continue;
    total++;
    if (maskAlphaAt(mask, p.x, p.y) > 0.25) inside++;
  }
  return total ? (inside / total) * 100 : null;
}

/** Even-odd point-in-polygon test for normalized points. */
export function pointInPolygon(p: NormPoint, poly: readonly NormPoint[]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i];
    const b = poly[j];
    const crosses = a.y > p.y !== b.y > p.y;
    if (crosses && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) inside = !inside;
  }
  return inside;
}

/**
 * IoU between the projected torso polygon and the person mask, evaluated on a
 * uniform grid inside the polygon's bounding box.
 */
export function torsoMaskIoU(
  polygon: readonly NormPoint[],
  mask: MaskLike | null | undefined,
  grid = 28,
): number | null {
  if (!mask || mask.width <= 1 || mask.height <= 1 || polygon.length < 3) return null;
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const p of polygon) {
    if (!Number.isFinite(p.x) || !Number.isFinite(p.y)) continue;
    minX = Math.min(minX, p.x);
    maxX = Math.max(maxX, p.x);
    minY = Math.min(minY, p.y);
    maxY = Math.max(maxY, p.y);
  }
  if (!Number.isFinite(minX) || maxX - minX < 1e-4 || maxY - minY < 1e-4) return null;
  let inter = 0;
  let union = 0;
  for (let iy = 0; iy < grid; iy++) {
    const y = minY + ((iy + 0.5) / grid) * (maxY - minY);
    for (let ix = 0; ix < grid; ix++) {
      const x = minX + ((ix + 0.5) / grid) * (maxX - minX);
      const pred = pointInPolygon({ x, y }, polygon);
      const gt = maskAlphaAt(mask, x, y) > 0.25;
      if (pred || gt) union++;
      if (pred && gt) inter++;
    }
  }
  return union ? inter / union : null;
}

// ------------------------------ summaries & exports ------------------------------

function mean(values: readonly number[]): number | null {
  const valid = values.filter((v) => Number.isFinite(v));
  if (!valid.length) return null;
  return valid.reduce((a, b) => a + b, 0) / valid.length;
}

function averageOr0(values: readonly number[]): number {
  return mean(values) ?? 0;
}

export function percentile(values: readonly number[], p: number): number {
  if (!values.length) return 0;
  const sorted = [...values].filter(Number.isFinite).sort((a, b) => a - b);
  if (!sorted.length) return 0;
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
  return sorted[idx];
}

export function summarizeFrames(
  frames: readonly FrameMetrics[],
  meta: { sessionId: string; modelVersion: string; durationSec?: number },
): BenchmarkSessionSummary | null {
  if (!frames.length) return null;
  const first = frames[0];
  const last = frames[frames.length - 1];
  const durationSec = meta.durationSec ?? Math.max(0, (last.timestamp - first.timestamp) / 1000);
  const detection = frames.map((f) => f.pose.detectionScore);
  const containment = frames.map((f) => f.anatomy.torsoContainmentRate).filter((v): v is number => v !== null);
  const iou = frames.map((f) => f.anatomy.torsoIoU).filter((v): v is number => v !== null);
  const jitter = frames.map((f) => f.pose.jitterPx);
  const latency = frames.map((f) => f.latencyMs.total);
  const fps = frames.map((f) => f.fps);

  const organIds = new Set<string>();
  for (const f of frames) for (const id of Object.keys(f.organScores)) organIds.add(id);
  const organAverages: Record<string, OrganAverage> = {};
  let occlusionEventsCount = 0;
  for (const id of organIds) {
    const entries = frames.map((f) => f.organScores[id]).filter((v): v is OrganScore => Boolean(v));
    let occluded = 0;
    let inBounds = 0;
    let previous: boolean | null = null;
    for (const s of entries) {
      if (s.isOccluded) occluded++;
      if (s.inBounds) inBounds++;
      if (previous === false && s.isOccluded) occlusionEventsCount++;
      previous = s.isOccluded;
    }
    organAverages[id] = {
      confidence: averageOr0(entries.map((s) => s.confidence)),
      occludedFraction: entries.length ? occluded / entries.length : 0,
      inBoundsFraction: entries.length ? inBounds / entries.length : 0,
    };
  }

  const averages: BenchmarkAverages = {
    detectionScore: averageOr0(detection),
    containmentRate: averageOr0(containment),
    torsoIoU: averageOr0(iou),
    jitterPx: averageOr0(jitter),
    latencyTotalMs: averageOr0(latency),
    fps: averageOr0(fps),
  };
  const reproj = mean(frames.map((f) => f.pose.reprojectionErrorPx).filter((v): v is number => v !== null));
  return {
    sessionId: meta.sessionId,
    modelVersion: meta.modelVersion,
    durationSec: Math.round(durationSec * 10) / 10,
    totalFrames: frames.length,
    averages,
    p95LatencyMs: percentile(latency, 95),
    occlusionEventsCount,
    overallAccuracyScore: overallAccuracy(
      {
        ...averages,
        containmentRate: containment.length ? averages.containmentRate : undefined,
        torsoIoU: iou.length ? averages.torsoIoU : undefined,
      },
      reproj,
    ),
    organAverages,
  };
}

export function organDisplayName(id: string, locale: "en" | "vi" = "vi"): string {
  const def = ORGAN_BY_ID[id];
  if (!def) return id;
  return def.name[locale] ?? def.name.en;
}

export function exportFramesCsv(frames: readonly FrameMetrics[]): string {
  const organIds = new Set<string>();
  for (const f of frames) for (const id of Object.keys(f.organScores)) organIds.add(id);
  const organs = [...organIds].sort();
  const header = [
    "timestamp_ms",
    "fps",
    "latency_inference_ms",
    "latency_render_ms",
    "latency_total_ms",
    "detection_score",
    "avg_visibility",
    "reprojection_error_px",
    "jitter_px",
    "torso_containment_pct",
    "torso_iou",
    "vlm_alignment_score",
    ...organs.flatMap((id) => [`organ.${id}.confidence`, `organ.${id}.occluded`, `organ.${id}.in_bounds`]),
  ];
  const esc = (v: unknown) => {
    const s = v === null || v === undefined ? "" : String(v);
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const rows = frames.map((f) => {
    const base = [
      Math.round(f.timestamp),
      f.fps.toFixed(1),
      f.latencyMs.inference.toFixed(2),
      f.latencyMs.render.toFixed(2),
      f.latencyMs.total.toFixed(2),
      (f.pose.detectionScore * 100).toFixed(1),
      f.pose.avgVisibility.toFixed(3),
      f.pose.reprojectionErrorPx === null ? "" : f.pose.reprojectionErrorPx.toFixed(2),
      f.pose.jitterPx.toFixed(2),
      f.anatomy.torsoContainmentRate === null ? "" : f.anatomy.torsoContainmentRate.toFixed(1),
      f.anatomy.torsoIoU === null ? "" : f.anatomy.torsoIoU.toFixed(3),
      f.anatomy.vlmAlignmentScore === null || f.anatomy.vlmAlignmentScore === undefined ? "" : f.anatomy.vlmAlignmentScore.toFixed(1),
      ...organs.flatMap((id) => {
        const s = f.organScores[id];
        return s ? [s.confidence.toFixed(3), s.isOccluded ? "1" : "0", s.inBounds ? "1" : "0"] : ["", "", ""];
      }),
    ];
    return base.map(esc).join(",");
  });
  return [header.join(","), ...rows].join("\n");
}

export function exportSessionJson(summary: BenchmarkSessionSummary, frames: readonly FrameMetrics[]): string {
  return JSON.stringify(
    {
      generatedAt: new Date().toISOString(),
      summary,
      frames,
    },
    null,
    2,
  );
}

export function exportSummaryMarkdown(
  summary: BenchmarkSessionSummary,
  frames: readonly FrameMetrics[],
  locale: "en" | "vi" = "vi",
): string {
  const vi = locale === "vi";
  const reprojValues = frames.map((f) => f.pose.reprojectionErrorPx).filter((v): v is number => v !== null);
  const reproj = mean(reprojValues);
  const rows: [string, string, string][] = [
    [vi ? "Detection Score" : "Detection Score", `${(summary.averages.detectionScore * 100).toFixed(1)}%`, gradeMetric("detectionScore", summary.averages.detectionScore * 100)],
    [vi ? "Torso Containment" : "Torso Containment", `${summary.averages.containmentRate.toFixed(1)}%`, gradeMetric("containmentRate", summary.averages.containmentRate)],
    [vi ? "Torso IoU" : "Torso IoU", summary.averages.torsoIoU.toFixed(3), gradeMetric("torsoIoU", summary.averages.torsoIoU)],
    [vi ? "Reprojection Error" : "Reprojection Error", reproj === null ? "—" : `${reproj.toFixed(1)} px`, gradeMetric("reprojectionErrorPx", reproj)],
    [vi ? "Static Jitter" : "Static Jitter", `${summary.averages.jitterPx.toFixed(2)} px/frame`, gradeMetric("jitterPx", summary.averages.jitterPx)],
    [vi ? "End-to-End Latency" : "End-to-End Latency", `${summary.averages.latencyTotalMs.toFixed(1)} ms (p95 ${summary.p95LatencyMs.toFixed(1)} ms)`, gradeMetric("latencyTotalMs", summary.averages.latencyTotalMs)],
    [vi ? "FPS" : "FPS", summary.averages.fps.toFixed(1), gradeMetric("fps", summary.averages.fps)],
  ];
  const lines: string[] = [];
  lines.push(`# X-Ray Cam Analytics (${summary.sessionId})`);
  lines.push("");
  lines.push(`- Model: ${summary.modelVersion}`);
  lines.push(`- Duration: ${summary.durationSec.toFixed(1)} s · Frames: ${summary.totalFrames}`);
  lines.push(`- Overall accuracy score: ${summary.overallAccuracyScore ?? "—"}%`);
  lines.push(`- Occlusion events: ${summary.occlusionEventsCount}`);
  lines.push("");
  lines.push(`| ${vi ? "Chỉ số" : "Metric"} | ${vi ? "Giá trị" : "Value"} | ${vi ? "Đánh giá" : "Grade"} |`);
  lines.push("| :--- | ---: | :---: |");
  for (const [name, value, grade] of rows) lines.push(`| ${name} | ${value} | ${grade} |`);
  if (summary.organAverages && Object.keys(summary.organAverages).length) {
    lines.push("");
    lines.push(`| ${vi ? "Cơ quan" : "Organ"} | ${vi ? "Hệ" : "System"} | Confidence | ${vi ? "Bị che" : "Occluded"} | ${vi ? "Trong khung" : "In bounds"} |`);
    lines.push("| :--- | :--- | ---: | ---: | ---: |");
    for (const [id, avg] of Object.entries(summary.organAverages)) {
      const def = ORGAN_BY_ID[id];
      const system = def ? (vi ? def.system : def.system) : "—";
      lines.push(
        `| ${organDisplayName(id, locale)} | ${system} | ${(avg.confidence * 100).toFixed(0)}% | ${(avg.occludedFraction * 100).toFixed(0)}% | ${(avg.inBoundsFraction * 100).toFixed(0)}% |`,
      );
    }
  }
  return lines.join("\n");
}

function clamp01(value: number): number {
  return Math.min(1, Math.max(0, Number.isFinite(value) ? value : 0));
}
