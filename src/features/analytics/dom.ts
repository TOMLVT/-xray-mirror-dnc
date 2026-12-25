/** Small DOM helpers. */

import type { Grade } from "@/services/telemetry";
import { t, type TextKey } from "./i18n";
import { state } from "./state";

export const $ = <T extends HTMLElement>(id: string): T => document.getElementById(id) as T;
let toastTimer = 0;
let toastHideTimer = 0;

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
  const duration = 2600;
  const el = $("toast");
  window.clearTimeout(toastTimer);
  window.clearTimeout(toastHideTimer);
  el.classList.remove("is-leaving");
  el.hidden = true;
  el.textContent = message;
  el.style.setProperty("--toast-ms", `${duration}ms`);
  void el.offsetWidth;
  el.hidden = false;
  toastTimer = window.setTimeout(() => {
    el.classList.add("is-leaving");
    toastHideTimer = window.setTimeout(() => {
      el.hidden = true;
      el.classList.remove("is-leaving");
    }, 240);
  }, duration);
}

export function cssVar(name: string, fallback: string): string {
  const value = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  return value || fallback;
}
