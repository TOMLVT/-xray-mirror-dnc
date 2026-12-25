/** Small DOM helpers. */

import type { Grade } from "@/services/telemetry";
import { t, type TextKey } from "./i18n";
import { state } from "./state";

export const $ = <T extends HTMLElement>(id: string): T => document.getElementById(id) as T;
let toastTimer = 0;

export function fmtTime(ms: number): string {
  try {
    return new Date(ms).toLocaleTimeString(state.locale === "vi" ? "vi-VN" : "en-US", { hour12: false });
  } catch {
    return "—";
  }
}

export function badge(grade: Grade): HTMLElement {
  const el = document.createElement("span");
  el.className = `badge ${grade}`;
  el.textContent = t(`grade.${grade}` as TextKey);
  return el;
}

export function showToast(message: string): void {
  const el = $("toast");
  el.textContent = message;
  el.hidden = false;
  window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => (el.hidden = true), 2400);
}

export function cssVar(name: string, fallback: string): string {
  const value = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  return value || fallback;
}
