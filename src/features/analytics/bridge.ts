/** Receives telemetry from X-Ray Mirror. */

import {
  type FrameMetrics,
  RING_BUFFER_FRAMES,
  type StoredTelemetry,
  TELEMETRY_CHANNEL,
  TELEMETRY_STORE_KEY,
  type TelemetryMessage,
} from "@/services/telemetry";
import { $ } from "./dom";
import { t } from "./i18n";
import { state, storage } from "./state";
import { scheduleRender } from "./ui/render";

let source: "live" | "demo" | null = null;
let lastFrameAt = 0;
let hasLiveLink = false;
export let channel: BroadcastChannel | null = null;

function setFrames(next: FrameMetrics[], nextSession: string, nextModel: string, nextSource: "live" | "demo" | null): void {
  state.frames = next.slice(-RING_BUFFER_FRAMES);
  state.sessionId = nextSession || state.sessionId;
  state.modelVersion = nextModel || state.modelVersion;
  source = nextSource;
  scheduleRender();
}

function onTelemetryMessage(message: TelemetryMessage): void {
  if (!message || typeof message !== "object") return;
  if (message.type === "frame") {
    hasLiveLink = true;
    lastFrameAt = Date.now();
    state.frames.push(message.frame);
    if (state.frames.length > RING_BUFFER_FRAMES) state.frames.splice(0, state.frames.length - RING_BUFFER_FRAMES);
    state.sessionId = message.sessionId || state.sessionId;
    state.modelVersion = message.modelVersion || state.modelVersion;
    source = message.source ?? "live";
    if (state.recording) {
      state.recordFrames.push(message.frame);
        }
    scheduleRender();
  } else if (message.type === "snapshot") {
    hasLiveLink = true;
    lastFrameAt = Date.now();
    setFrames(message.frames ?? [], message.sessionId, message.modelVersion, message.source ?? null);
  } else if (message.type === "clear") {
    state.frames = [];
    scheduleRender();
  }
}

function loadStoredTelemetry(): void {
  try {
    const raw = storage?.getItem(TELEMETRY_STORE_KEY);
    if (!raw) return;
    const parsed = JSON.parse(raw) as StoredTelemetry;
    if (Array.isArray(parsed.frames) && parsed.frames.length) {
      state.frames = parsed.frames.slice(-RING_BUFFER_FRAMES);
      state.sessionId = parsed.sessionId || state.sessionId;
      state.modelVersion = parsed.modelVersion || state.modelVersion;
      source = parsed.source ?? null;
    }
  } catch {
    /* ignore corrupt cache */
  }
}

export function setupBridge(): void {
  loadStoredTelemetry();
  if ("BroadcastChannel" in window) {
    channel = new BroadcastChannel(TELEMETRY_CHANNEL);
    channel.onmessage = (event) => onTelemetryMessage(event.data as TelemetryMessage);
    channel.postMessage({ type: "hello" } satisfies TelemetryMessage);
  }
  window.setInterval(updateConnection, 1000);
}

export function updateConnection(): void {
  const pill = $("connectionPill");
  const text = $("connectionText");
  const now = Date.now();
  let link: "live" | "snapshot" | "offline" = "offline";
  let label = t("conn.offline");
  if (hasLiveLink && now - lastFrameAt < 3500) {
    link = "live";
    label = source === "demo" ? t("conn.demo") : t("conn.live");
  } else if (state.frames.length) {
    link = "snapshot";
    label = t("conn.snapshot");
  }
  pill.dataset.state = link;
  text.textContent = label;
  $("sourceHint").textContent = link === "offline" ? t("an.hint") : "";
}
