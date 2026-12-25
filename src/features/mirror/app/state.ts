/** What the whole mirror page shares. Anything only one module needs stays in that module. */

import { loadSettings, saveSettings } from "@/services/settings";
import type { Locale, Settings, TrackingMetrics, VlmCalibration } from "@/types/common.types";
import type { AiAnalysis } from "../api/ai";
import type { MirrorEngine } from "../engine/MirrorEngine";
import type { LoadedPatientStudy } from "../patient/patientLoader";

export type Mode = "idle" | "live" | "demo";
export type Theme = "light" | "dark";

export const AI_AUTO_KEY = "xr_ai_auto";
export const THEME_KEY = "xr_theme";

function safeStorage(): Storage | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

export const storage = safeStorage();

interface MirrorState {
  settings: Settings;
  locale: Locale;
  theme: Theme;
  mode: Mode;
  engine: MirrorEngine | null;
  /** The running animation frame of the camera or the demo loop. */
  rafId: number;
  lastMetrics: TrackingMetrics | null;
  lastInferenceMs: number;
  lastRenderMs: number;
  patientStudy: LoadedPatientStudy | null;
  patientLoading: boolean;
  aiAuto: boolean;
  aiBusy: boolean;
  aiApplied: boolean;
  lastAiAnalysis: AiAnalysis | null;
  vlmCalibration: VlmCalibration | null;
}

const settings = loadSettings(storage);
// Every visit starts on the reference anatomy; "Patient scan" is chosen per session.
settings.organSource = "reference";

export const state: MirrorState = {
  settings,
  locale: settings.locale,
  theme: storage?.getItem(THEME_KEY) === "dark" ? "dark" : "light",
  mode: "idle",
  engine: null,
  rafId: 0,
  lastMetrics: null,
  lastInferenceMs: 0,
  lastRenderMs: 0,
  patientStudy: null,
  patientLoading: false,
  // The AI panel is hidden, so auto-calibration stays off: no frames leave the device.
  aiAuto: false,
  aiBusy: false,
  aiApplied: false,
  lastAiAnalysis: null,
  vlmCalibration: null,
};

export function persist(): void {
  saveSettings(storage, state.settings);
}
