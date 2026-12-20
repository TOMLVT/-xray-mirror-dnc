import { NUMERIC_RANGES, sanitizeSettings } from "./settings";
import { t, type MessageKey } from "../i18n";
import type { Locale, Settings, TrackingMetrics } from "./types";
import type { PatientStudySummary } from "./patientStudy.js";

export type AiPatchKey =
  | "skull" | "brain" | "muscles" | "eyes" | "outline" | "hands" | "body" | "labels"
  | "respiratory" | "cardiovascular" | "digestive" | "urinary"
  | "style" | "reveal"
  | "bright" | "real" | "feather" | "cut"
  | "fs" | "fw" | "fh" | "fd" | "fx" | "fy" | "fz";

export const AI_PATCH_KEYS: readonly AiPatchKey[] = [
  "skull", "brain", "muscles", "eyes", "outline", "hands", "body", "labels",
  "respiratory", "cardiovascular", "digestive", "urinary",
  "style", "reveal",
  "bright", "real", "feather", "cut",
  "fs", "fw", "fh", "fd", "fx", "fy", "fz",
];

export interface AiSettingsSnapshot {
  skull: boolean;
  brain: boolean;
  muscles: boolean;
  eyes: boolean;
  outline: boolean;
  hands: boolean;
  body: boolean;
  respiratory: boolean;
  cardiovascular: boolean;
  digestive: boolean;
  urinary: boolean;
  organSource: Settings["organSource"];
  labels: boolean;
  style: Settings["style"];
  reveal: Settings["reveal"];
  bright: number;
  real: number;
  feather: number;
  cut: number;
  fs: number;
  fw: number;
  fh: number;
  fd: number;
  fx: number;
  fy: number;
  fz: number;
}

export interface AiAnalyzePayload {
  locale: Locale;
  mode: "live" | "demo";
  metrics: TrackingMetrics | null;
  settings: AiSettingsSnapshot;
  structures: string[];
  frame: { width: number; height: number };
  imageDataUrl?: string;
  /** Summarized loaded patient study; measurements come only from labelmaps, never invented. */
  patientStudy?: PatientStudySummary;
}

export interface AiIssue {
  title: string;
  detail: string;
  fix: string;
}

export interface AiAnalysis {
  summary: string;
  bodyState: string;
  alignmentScore: number;
  issues: AiIssue[];
  /** Raw, still-untrusted settings patch returned by the model. */
  settings: Partial<Record<AiPatchKey, unknown>>;
  structures: string[];
  nextStep: string;
}

export interface AiAnalyzeResponse {
  analysis: AiAnalysis;
  model: string;
}

export function settingsSnapshot(settings: Settings): AiSettingsSnapshot {
  return {
    skull: settings.skull,
    brain: settings.brain,
    muscles: settings.muscles,
    eyes: settings.eyes,
    outline: settings.outline,
    hands: settings.hands,
    body: settings.body,
    respiratory: settings.respiratory,
    cardiovascular: settings.cardiovascular,
    digestive: settings.digestive,
    urinary: settings.urinary,
    organSource: settings.organSource,
    labels: settings.labels,
    style: settings.style,
    reveal: settings.reveal,
    bright: settings.bright,
    real: settings.real,
    feather: settings.feather,
    cut: settings.cut,
    fs: settings.fs,
    fw: settings.fw,
    fh: settings.fh,
    fd: settings.fd,
    fx: settings.fx,
    fy: settings.fy,
    fz: settings.fz,
  };
}

const BOOLEAN_KEYS: readonly AiPatchKey[] = [
  "skull", "brain", "muscles", "eyes", "outline", "hands", "body", "labels",
  "respiratory", "cardiovascular", "digestive", "urinary",
];
const STYLE_VALUES = ["xray", "solid"] as const;
const REVEAL_VALUES = ["whole", "left", "right", "top", "bottom", "lens"] as const;

/** Coerce the model's JSON (string or object) into a validated analysis. */
export function parseAiAnalysis(raw: unknown): AiAnalysis {
  const src = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  const text = (value: unknown) => (typeof value === "string" ? value.trim() : "");
  const issues: AiIssue[] = Array.isArray(src.issues)
    ? src.issues
        .filter((item): item is Record<string, unknown> => Boolean(item) && typeof item === "object")
        .slice(0, 5)
        .map((item) => ({ title: text(item.title), detail: text(item.detail), fix: text(item.fix) }))
        .filter((item) => item.title || item.detail || item.fix)
    : [];
  const scoreRaw = typeof src.alignment_score === "number" ? src.alignment_score : Number(src.alignment_score);
  const score = Number.isFinite(scoreRaw) ? Math.round(Math.min(100, Math.max(0, scoreRaw))) : 0;
  const structures = Array.isArray(src.structures)
    ? src.structures.filter((item): item is string => typeof item === "string").slice(0, 6)
    : [];
  const rawSettings = src.settings && typeof src.settings === "object" ? (src.settings as Record<string, unknown>) : {};
  const settings: Partial<Record<AiPatchKey, unknown>> = {};
  for (const key of AI_PATCH_KEYS) {
    if (key in rawSettings) settings[key] = rawSettings[key];
  }
  return {
    summary: text(src.summary),
    bodyState: text(src.body_state),
    alignmentScore: score,
    issues,
    settings,
    structures,
    nextStep: text(src.next_step),
  };
}

/** Validate the untrusted model settings patch against the current settings; returns only real changes. */
export function buildSettingsPatch(rawPatch: Partial<Record<AiPatchKey, unknown>>, current: Settings): Partial<Settings> {
  const candidate: Settings = { ...current };
  for (const key of BOOLEAN_KEYS) {
    const value = rawPatch[key];
    if (typeof value === "boolean") {
      // Every boolean patch key is also a boolean field on Settings.
      (candidate as unknown as Record<string, unknown>)[key] = value;
    }
  }
  const style = rawPatch.style;
  if (typeof style === "string" && (STYLE_VALUES as readonly string[]).includes(style)) {
    candidate.style = style as Settings["style"];
  }
  const reveal = rawPatch.reveal;
  if (typeof reveal === "string" && (REVEAL_VALUES as readonly string[]).includes(reveal)) {
    candidate.reveal = reveal as Settings["reveal"];
  }
  for (const key of Object.keys(NUMERIC_RANGES) as (keyof typeof NUMERIC_RANGES)[]) {
    const value = rawPatch[key];
    if (typeof value === "number" && Number.isFinite(value)) {
      const [min, max] = NUMERIC_RANGES[key];
      candidate[key] = Math.min(max, Math.max(min, value));
    }
  }
  const clean = sanitizeSettings({ ...candidate, locale: current.locale }, current.locale);
  const changes: Partial<Settings> = {};
  for (const key of AI_PATCH_KEYS) {
    if (clean[key] !== current[key]) {
      // Each key is compared individually, so a structural cast is safe here.
      (changes as Record<string, unknown>)[key] = clean[key];
    }
  }
  return changes;
}

/** Merge a validated patch over the current settings, keeping locale etc. */
export function applySettingsPatch(current: Settings, patch: Partial<Settings>): Settings {
  return sanitizeSettings({ ...current, ...patch, locale: current.locale }, current.locale);
}

/** Human-readable value for an AI-suggested setting change. */
export function formatSettingValue(key: AiPatchKey, value: unknown, locale: Locale): string {
  if (typeof value === "boolean") {
    if (locale === "vi") return value ? "bật" : "tắt";
    return value ? "on" : "off";
  }
  if (key === "style") return t(locale, value === "solid" ? "look.solid" : "look.xray");
  if (key === "reveal" && typeof value === "string") {
    return t(locale, `reveal.${value}` as MessageKey);
  }
  if (typeof value === "number") {
    if (key === "real" || key === "feather" || key === "cut" || key === "fs" || key === "fw" || key === "fh" || key === "fd") {
      return `${Math.round(value * 100)}%`;
    }
    if (key === "fx" || key === "fy" || key === "fz") {
      return `${value > 0 ? "+" : ""}${value.toFixed(1)} cm`;
    }
    return value.toFixed(2);
  }
  return String(value);
}

/** Fetch an AI analysis from the same-origin proxy (`/api/ai/analyze`). */
export async function requestAiAnalysis(payload: AiAnalyzePayload, signal?: AbortSignal): Promise<AiAnalyzeResponse> {
  const url = new URL("api/ai/analyze", document.baseURI);
  const response = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
    signal,
  });
  let data: Record<string, unknown> | null = null;
  try {
    data = (await response.json()) as Record<string, unknown>;
  } catch {
    data = null;
  }
  if (!response.ok) {
    const message =
      typeof data?.message === "string" && data.message
        ? data.message
        : typeof data?.error === "string" && data.error
          ? data.error
          : `HTTP ${response.status}`;
    throw new Error(message);
  }
  if (!data || typeof data !== "object") throw new Error("Empty AI response");
  return {
    analysis: parseAiAnalysis(data.result),
    model: typeof data.model === "string" ? data.model : "",
  };
}
