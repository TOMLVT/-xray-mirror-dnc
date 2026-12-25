/** What the whole analytics page shares. Anything only one module needs stays in that module. */

import {
  TELEMETRY_MODEL_VERSION,
  makeSessionId,
  summarizeFrames,
  type BenchmarkSessionSummary,
  type FrameMetrics,
} from "@/services/telemetry";
import type { Locale } from "@/types/common.types";

export const storage = (() => {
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

export interface BenchmarkState {
  summary: BenchmarkSessionSummary;
  frames: FrameMetrics[];
}

export interface CompareState {
  summary: BenchmarkSessionSummary;
  frames?: FrameMetrics[];
}

interface AnalyticsState {
  locale: Locale;
  theme: "light" | "dark";
  frames: FrameMetrics[];
  sessionId: string;
  modelVersion: string;
  benchmark: BenchmarkState | null;
  compare: CompareState | null;
  recording: boolean;
  recordFrames: FrameMetrics[];
}

export const state: AnalyticsState = {
  locale: readStoredLocale(),
  theme: storage?.getItem("xr_theme") === "dark" ? "dark" : "light",
  frames: [],
  sessionId: makeSessionId(),
  modelVersion: TELEMETRY_MODEL_VERSION,
  benchmark: null,
  compare: null,
  recording: false,
  recordFrames: [],
};

export function currentMeta() {
  return { sessionId: state.sessionId, modelVersion: state.modelVersion };
}

export function currentSummary(): BenchmarkSessionSummary | null {
  return summarizeFrames(state.frames, currentMeta());
}

export function latestFrame(): FrameMetrics | undefined {
  return state.frames[state.frames.length - 1];
}
