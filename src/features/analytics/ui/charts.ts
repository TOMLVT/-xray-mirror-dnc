/** Charts over time. */

import { RING_BUFFER_FRAMES } from "@/services/telemetry";
import { $, cssVar } from "../dom";
import { state } from "../state";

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
    ctx.fillText(state.locale === "vi" ? "Đang chờ dữ liệu trực tiếp…" : "Waiting for live frames…", cssW / 2, cssH / 2);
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
  ctx.fillText(state.locale === "vi" ? "gần nhất" : "latest", pad.left + w * 0.5, cssH - 10);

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

export function renderCharts(): void {
  const colors = chartColors();
  const detection = state.frames.map((f) => f.pose.detectionScore * 100);
  const containment = state.frames.map((f) => f.anatomy.torsoContainmentRate);
  const qualitySeries: { values: (number | null)[]; color: string; dashed?: boolean }[] = [
    { values: detection, color: colors.accent },
    { values: containment, color: colors.ok },
  ];
  const latencySeries: { values: (number | null)[]; color: string; dashed?: boolean }[] = [
    { values: state.frames.map((f) => f.latencyMs.inference), color: colors.accent },
    { values: state.frames.map((f) => f.latencyMs.render), color: colors.warn },
  ];
  if (state.compare?.frames?.length) {
    const cf = state.compare.frames.slice(-RING_BUFFER_FRAMES);
    qualitySeries.push({ values: cf.map((f) => f.pose.detectionScore * 100), color: colors.accent, dashed: true });
    qualitySeries.push({ values: cf.map((f) => f.anatomy.torsoContainmentRate), color: colors.ok, dashed: true });
    latencySeries.push({ values: cf.map((f) => f.latencyMs.inference), color: colors.accent, dashed: true });
    latencySeries.push({ values: cf.map((f) => f.latencyMs.render), color: colors.warn, dashed: true });
  }
  drawChart($<HTMLCanvasElement>("qualityChart"), qualitySeries, {
    min: 0,
    max: 100,
    unit: "%",
    startTime: state.frames[0]?.timestamp,
  });

  const allLatency = latencySeries.flatMap((s) => s.values).filter((v): v is number => v !== null && Number.isFinite(v));
  const latMax = Math.max(33, Math.ceil(Math.max(...allLatency, 0) * 1.15));
  drawChart($<HTMLCanvasElement>("latencyChart"), latencySeries, {
    min: 0,
    max: latMax,
    unit: "ms",
    startTime: state.frames[0]?.timestamp,
  });
}
