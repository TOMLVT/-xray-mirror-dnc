import type { Locale } from "@/types/common.types";
import { EN } from "./locales/en";
import { VI } from "./locales/vi";

export type MessageKey = keyof typeof EN;

const DICTIONARIES: Record<Locale, Record<MessageKey, string>> = { en: EN, vi: VI };

export function t(locale: Locale, key: MessageKey, vars?: Record<string, string | number>): string {
  let text = DICTIONARIES[locale][key] ?? EN[key];
  if (vars) {
    for (const [name, value] of Object.entries(vars)) text = text.replaceAll(`{${name}}`, String(value));
  }
  return text;
}

export type { Locale };
