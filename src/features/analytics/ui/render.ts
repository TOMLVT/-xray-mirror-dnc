/** Redraws the dashboard. */

import { updateConnection } from "../bridge";
import { $ } from "../dom";
import { state } from "../state";
import { renderCharts } from "./charts";
import { renderOrganTable } from "./organTable";

let renderTimer = 0;

export function scheduleRender(): void {
  if (renderTimer) return;
  renderTimer = window.setTimeout(() => {
    renderTimer = 0;
    renderAll();
  }, 100);
}

function renderMeta(): void {
  $("sessionId").textContent = state.sessionId;
  $("modelVersion").textContent = state.modelVersion;
  $("frameCount").textContent = String(state.frames.length);
  const duration = state.frames.length > 1 ? (state.frames[state.frames.length - 1].timestamp - state.frames[0].timestamp) / 1000 : 0;
  $("sessionDuration").textContent = `${duration.toFixed(1)} s`;
  updateConnection();
}

export function renderAll(): void {
  renderMeta();
  renderOrganTable();
  renderCharts();
}
