/** Status line, short messages and the stage's mode. */

import { stage, stageBadge, stageBar, statusEl, statusPanel, toastEl } from "../app/dom";
import { type Mode, state } from "../app/state";
import { type MessageKey, t } from "../i18n";
import { scheduleAutoCalibration, stopAutoCalibration } from "./aiCalibration";
import { syncAiControls } from "./aiPanel";
import { resetView } from "./stageZoom";

type StatusClass = "" | "ok" | "bad";
let toastTimer = 0;
let toastHideTimer = 0;
let statusState: { key: MessageKey; cls: StatusClass; vars?: Record<string, string | number> } = {
  key: "status.initial",
  cls: "",
};

export function renderStatus(): void {
  statusEl.textContent = t(state.locale, statusState.key, statusState.vars);
  statusEl.className = statusState.cls;
  statusPanel.classList.toggle("ok", statusState.cls === "ok");
  statusPanel.classList.toggle("bad", statusState.cls === "bad");
}

export function setStatus(key: MessageKey, cls: StatusClass = "", vars?: Record<string, string | number>): void {
  if (
    statusState.key === key &&
    statusState.cls === cls &&
    JSON.stringify(statusState.vars ?? null) === JSON.stringify(vars ?? null)
  ) {
    return;
  }
  statusState = { key, cls, vars };
  renderStatus();
}

export function setMode(next: Mode): void {
  state.mode = next;
  stageBar.dataset.mode = next;
  stageBadge.textContent = next === "idle" ? "" : t(state.locale, next === "demo" ? "stage.demo" : "stage.live");
  stageBadge.classList.toggle("live", next === "live");
  syncAiControls();
  stage.dataset.zoomable = next === "idle" ? "off" : "on";
  if (next === "idle") resetView();
  if (next === "idle") stopAutoCalibration();
  else scheduleAutoCalibration(800);
}

export function showToast(message: string): void {
  const duration = 2400;
  window.clearTimeout(toastTimer);
  window.clearTimeout(toastHideTimer);
  toastEl.classList.remove("is-leaving");
  toastEl.hidden = true;
  toastEl.textContent = message;
  toastEl.style.setProperty("--toast-ms", `${duration}ms`);
  void toastEl.offsetWidth;
  toastEl.hidden = false;
  toastTimer = window.setTimeout(() => {
    toastEl.classList.add("is-leaving");
    toastHideTimer = window.setTimeout(() => {
      toastEl.hidden = true;
      toastEl.classList.remove("is-leaving");
    }, 240);
  }, duration);
}
