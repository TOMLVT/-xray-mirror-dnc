/** 30-second benchmark and comparison. */

import {
  BENCHMARK_SECONDS,
  type BenchmarkSessionSummary,
  type FrameMetrics,
  type Grade,
  gradeMetric,
  makeSessionId,
  summarizeFrames,
} from "@/services/telemetry";
import { $, badge, showToast } from "../dom";
import { t, type TextKey } from "../i18n";
import { currentSummary, state } from "../state";
import { meanOf } from "./organTable";

let recordStart = 0;
let recordTimer = 0;

export function updateBenchUi(): void {
  const progress = $("benchProgress");
  const btn = $<HTMLButtonElement>("benchBtn");
  if (!state.recording) {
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

export function toggleBenchmark(): void {
  if (state.recording) {
    stopBenchmark(false);
    return;
  }
  state.recordFrames = [];
  recordStart = performance.now();
  state.recording = true;
  state.benchmark = null;
  $("benchmarkResult").hidden = true;
  updateBenchUi();
  recordTimer = window.setInterval(() => {
    const elapsed = (performance.now() - recordStart) / 1000;
    updateBenchUi();
    if (elapsed >= BENCHMARK_SECONDS) stopBenchmark(true);
  }, 120);
}

function stopBenchmark(auto: boolean): void {
  if (!state.recording) return;
  state.recording = false;
  window.clearInterval(recordTimer);
  recordTimer = 0;
  const elapsed = (performance.now() - recordStart) / 1000;
  updateBenchUi();
  $("benchProgress").hidden = true;
  if (!state.recordFrames.length) {
    showToast(t("toast.benchEmpty"));
    return;
  }
  const session = `bench-${makeSessionId().slice(3)}`;
  const summary = summarizeFrames(state.recordFrames, {
    sessionId: session,
    modelVersion: state.modelVersion,
    durationSec: auto ? BENCHMARK_SECONDS : Math.min(elapsed, BENCHMARK_SECONDS),
  });
  if (!summary) return;
  state.benchmark = { summary, frames: state.recordFrames };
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
  if (!state.benchmark) {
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
    session: state.benchmark.summary.sessionId,
    model: state.benchmark.summary.modelVersion,
    dur: state.benchmark.summary.durationSec.toFixed(1),
    frames: state.benchmark.summary.totalFrames,
  });
  box.append(h4, meta);
  const grid = document.createElement("div");
  grid.className = "an-result-grid";
  for (const [name, value, grade] of metricRows(state.benchmark.summary, state.benchmark.frames)) {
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

export function renderCompareResult(): void {
  const box = $("compareResult");
  if (!state.compare) {
    box.hidden = true;
    return;
  }
  const current = state.benchmark?.summary ?? currentSummary();
  const currentFrames = state.benchmark?.frames ?? state.frames;
  box.hidden = false;
  box.textContent = "";
  const h4 = document.createElement("h4");
  h4.textContent = t("compare.title", {
    session: state.compare.summary.sessionId ?? "—",
    model: state.compare.summary.modelVersion ?? "—",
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
  const oldRows = metricRows(state.compare.summary, state.compare.frames);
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
