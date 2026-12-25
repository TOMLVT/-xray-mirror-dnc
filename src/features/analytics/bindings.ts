/** Connects the page's buttons to the modules that do the work. */

import {
  type BenchmarkSessionSummary,
  exportFramesCsv,
  exportSessionJson,
  exportSummaryMarkdown,
  type FrameMetrics,
} from "@/services/telemetry";
import { channel } from "./bridge";
import { $, showToast } from "./dom";
import { t } from "./i18n";
import { state, storage } from "./state";
import { applyLanguage, applyTheme } from "./ui/appearance";
import { renderCompareResult, toggleBenchmark } from "./ui/benchmark";
import { renderCharts } from "./ui/charts";
import { download, exportData } from "./ui/exports";

export function bindEvents(): void {
  $("themeToggle").addEventListener("click", () => {
    state.theme = state.theme === "dark" ? "light" : "dark";
    applyTheme();
    renderCharts();
  });
  for (const btn of Array.from(document.querySelectorAll<HTMLButtonElement>("[data-lang]"))) {
    btn.addEventListener("click", () => {
      state.locale = btn.dataset.lang === "en" ? "en" : "vi";
      try {
        storage?.setItem("xr_analytics_locale", state.locale);
      } catch {
        /* ignore */
      }
      applyLanguage();
    });
  }
  $("benchBtn").addEventListener("click", toggleBenchmark);
  $<HTMLInputElement>("compareFile").addEventListener("change", (event) => {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = "";
    if (!file) return;
    void file
      .text()
      .then((text) => {
        const parsed = JSON.parse(text) as { summary?: BenchmarkSessionSummary; frames?: FrameMetrics[] } | BenchmarkSessionSummary;
        const summary =
          parsed && typeof parsed === "object" && "summary" in parsed && parsed.summary
            ? parsed.summary
            : (parsed as BenchmarkSessionSummary);
        if (!summary || typeof summary !== "object" || !summary.averages || typeof summary.averages.detectionScore !== "number") {
          throw new Error("bad summary");
        }
        const rawFrames =
          parsed && typeof parsed === "object" && "frames" in parsed && Array.isArray(parsed.frames) ? parsed.frames : undefined;
        state.compare = { summary, frames: rawFrames };
        renderCompareResult();
        renderCharts();
        showToast(t("toast.compareOk"));
      })
      .catch(() => showToast(t("toast.compareBad")));
  });
  $("exportCsv").addEventListener("click", () => {
    const data = exportData();
    if (!data) return;
    download(`xray-analytics-${data.summary.sessionId}.csv`, exportFramesCsv(data.frames), "text/csv;charset=utf-8");
  });
  $("exportJson").addEventListener("click", () => {
    const data = exportData();
    if (!data) return;
    download(
      `xray-analytics-${data.summary.sessionId}.json`,
      exportSessionJson(data.summary, data.frames),
      "application/json",
    );
  });
  $("exportMd").addEventListener("click", () => {
    const data = exportData();
    if (!data) return;
    download(
      `xray-analytics-${data.summary.sessionId}.md`,
      exportSummaryMarkdown(data.summary, data.frames, state.locale),
      "text/markdown;charset=utf-8",
    );
  });
  const observer = new ResizeObserver(() => renderCharts());
  observer.observe(document.querySelector(".an-charts") as Element);
  window.addEventListener("pagehide", () => channel?.close());
}
