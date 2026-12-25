import type { Locale } from "@/types/common.types";
import { EN } from "./locales/en";
import { VI } from "./locales/vi";

export type AtlasKey = keyof typeof EN;

const DICTS: Record<Locale, Record<AtlasKey, string>> = { en: EN, vi: VI };

export function at(locale: Locale, key: AtlasKey, vars?: Record<string, string | number>): string {
  let text = DICTS[locale]?.[key] ?? EN[key];
  if (vars) for (const [k, v] of Object.entries(vars)) text = text.replaceAll(`{${k}}`, String(v));
  return text;
}

export function categoryLabel(locale: Locale, key: string, fallback: string): string {
  const k = `cat.${key}` as AtlasKey;
  return k in EN ? at(locale, k) : fallback;
}

export function hasKey(key: string): key is AtlasKey {
  return key in EN;
}
