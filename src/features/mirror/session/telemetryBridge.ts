/** Records telemetry and hands it to the analytics page. */

import {
  type FrameMetrics,
  makeSessionId,
  RING_BUFFER_FRAMES,
  type StoredTelemetry,
  TELEMETRY_CHANNEL,
  TELEMETRY_MODEL_VERSION,
  TELEMETRY_STORE_KEY,
  TelemetryBuffer,
  type TelemetryMessage,
} from "@/services/telemetry";
import type { TrackingMetrics } from "@/types/common.types";
import { state, storage } from "../app/state";

const telemetryBuffer = new TelemetryBuffer<FrameMetrics>(RING_BUFFER_FRAMES);
const telemetrySessionId = makeSessionId();
const TELEMETRY_VERSION = TELEMETRY_MODEL_VERSION;
let telemetryChannel: BroadcastChannel | null = null;
let telemetryLastStore = 0;
let telemetryLastMetrics: TrackingMetrics | null = null;

export function recordTelemetry(m: TrackingMetrics): void {
  if (m === telemetryLastMetrics) return;
  telemetryLastMetrics = m;
  const inference = Math.max(0, state.lastInferenceMs);
  const render = Math.max(0, state.lastRenderMs);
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
      vlmAlignmentScore: state.vlmCalibration ? state.vlmCalibration.overlayAlignmentScore : null,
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
    source: state.mode === "demo" ? "demo" : "live",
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
    source: state.mode === "demo" ? "demo" : "live",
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
    source: state.mode === "demo" ? "demo" : state.mode === "live" ? "live" : undefined,
  } satisfies TelemetryMessage);
}

export function setupTelemetryBridge(): void {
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
