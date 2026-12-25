import { ORGAN_SYSTEM_KEYS } from "@/constants/organs";
import type { LayerKey, Locale, OrganSource, PresetKey, RevealKey, Settings, StyleKey } from "@/types/common.types";

export const STORAGE_KEY = "xr_settings_v2";

export const DEFAULTS: Readonly<Settings> = Object.freeze({
  skull: true,
  brain: false,
  muscles: false,
  eyes: true,
  outline: true,
  hands: true,
  body: true,
  respiratory: true,
  cardiovascular: true,
  digestive: true,
  urinary: true,
  organSource: "reference",
  style: "xray",
  bright: 1,
  real: 0.12,
  feather: 0.2,
  reveal: "whole",
  cut: 0.5,
  showdata: false,
  fs: 1,
  fw: 1,
  fh: 1,
  fd: 1,
  fx: 0,
  fy: 0,
  fz: 0,
  labels: false,
  locale: detectLocale(),
});

export const LAYER_KEYS: readonly LayerKey[] = [
  "skull", "brain", "muscles", "eyes", "outline", "hands", "body", ...ORGAN_SYSTEM_KEYS,
];

/** Layers driven by the full-body pose rig (skeleton + reference internal organs). */
export const BODY_RIG_LAYERS: readonly LayerKey[] = ["body", ...ORGAN_SYSTEM_KEYS];

/** True when the pose tracker is needed for any selected body-rig layer. */
export function bodyRigWanted(settings: Settings): boolean {
  return BODY_RIG_LAYERS.some((key) => Boolean(settings[key as keyof Settings]));
}

export const NUMERIC_RANGES = {
  bright: [0.3, 2.2],
  real: [0, 1],
  feather: [0, 1],
  cut: [0, 1],
  fs: [0.7, 1.4],
  fw: [0.8, 1.25],
  fh: [0.8, 1.25],
  fd: [0.8, 1.25],
  fx: [-3, 3],
  fy: [-4, 4],
  fz: [-4, 4],
} as const;

export type NumericSettingKey = keyof typeof NUMERIC_RANGES;

const STYLES: readonly StyleKey[] = ["xray", "solid"];
const REVEALS: readonly RevealKey[] = ["whole", "left", "right", "top", "bottom", "lens"];
const LOCALES: readonly Locale[] = ["en", "vi"];
export const ORGAN_SOURCES: readonly OrganSource[] = ["reference", "patient"];

export function detectLocale(): Locale {
  const lang = typeof navigator !== "undefined" ? navigator.language : "en";
  return lang && lang.toLowerCase().startsWith("vi") ? "vi" : "en";
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/** Merge untrusted stored JSON over the defaults, coercing and clamping every field. */
export function sanitizeSettings(raw: unknown, fallbackLocale: Locale = detectLocale()): Settings {
  const out: Settings = { ...DEFAULTS, locale: fallbackLocale };
  if (!raw || typeof raw !== "object") return out;
  const src = raw as Record<string, unknown>;

  for (const key of [...LAYER_KEYS, "showdata", "labels"] as const) {
    if (typeof src[key] === "boolean") out[key] = src[key] as boolean;
  }
  if (typeof src.organSource === "string" && (ORGAN_SOURCES as readonly string[]).includes(src.organSource)) {
    out.organSource = src.organSource as OrganSource;
  }
  if (typeof src.style === "string" && (STYLES as readonly string[]).includes(src.style)) out.style = src.style as StyleKey;
  if (typeof src.reveal === "string" && (REVEALS as readonly string[]).includes(src.reveal)) out.reveal = src.reveal as RevealKey;
  if (typeof src.locale === "string" && (LOCALES as readonly string[]).includes(src.locale)) out.locale = src.locale as Locale;

  for (const key of Object.keys(NUMERIC_RANGES) as NumericSettingKey[]) {
    const v = src[key];
    if (typeof v === "number" && Number.isFinite(v)) {
      const [min, max] = NUMERIC_RANGES[key];
      out[key] = clamp(v, min, max);
    }
  }
  return out;
}

export function loadSettings(storage: Pick<Storage, "getItem"> | null): Settings {
  if (!storage) return sanitizeSettings(null);
  try {
    const text = storage.getItem(STORAGE_KEY);
    return sanitizeSettings(text ? JSON.parse(text) : null);
  } catch {
    return sanitizeSettings(null);
  }
}

export function saveSettings(storage: Pick<Storage, "setItem"> | null, settings: Settings): void {
  if (!storage) return;
  try {
    storage.setItem(STORAGE_KEY, JSON.stringify(settings));
  } catch {
    /* private mode / quota: settings stay in memory */
  }
}

/** Layer selection for a one-click preset. Labels and style are left untouched. */
export function applyPreset(settings: Settings, preset: PresetKey): Settings {
  const all = preset === "all";
  const organs = preset === "organs" || all;
  return {
    ...settings,
    skull: preset === "skull" || preset === "body" || preset === "organs" || all,
    brain: preset === "brain" || all,
    muscles: preset === "muscles" || all,
    eyes: preset !== "brain",
    outline: true,
    hands: preset === "body" || preset === "organs" ? true : settings.hands,
    body: preset === "body" || preset === "organs" || all,
    respiratory: organs,
    cardiovascular: organs,
    digestive: organs,
    urinary: organs,
  };
}

export function resetFit(settings: Settings): Settings {
  return { ...settings, fs: 1, fw: 1, fh: 1, fd: 1, fx: 0, fy: 0, fz: 0 };
}
