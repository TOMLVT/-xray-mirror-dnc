/** Texts of the analytics page in the interface language. */

import { EN } from "./locales/en";
import { VI } from "./locales/vi";
import { state } from "./state";

const TEXT = { vi: VI, en: EN };

export type TextKey = keyof typeof VI;
export const t = (key: TextKey, vars?: Record<string, string | number>): string => {
  let text: string = TEXT[state.locale][key] ?? TEXT.vi[key] ?? key;
  if (vars) for (const [k, v] of Object.entries(vars)) text = text.replaceAll(`{${k}}`, String(v));
  return text;
};
