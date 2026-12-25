/** File exports. */

import { type BenchmarkSessionSummary, type FrameMetrics, summarizeFrames } from "@/services/telemetry";
import { showToast } from "../dom";
import { t } from "../i18n";
import { currentMeta, state } from "../state";

export function download(filename: string, content: string, mime: string): void {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.append(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function exportData(): { summary: BenchmarkSessionSummary; frames: FrameMetrics[] } | null {
  const useFrames = state.benchmark?.frames ?? state.frames;
  if (!useFrames.length) {
    showToast(t("toast.exportEmpty"));
    return null;
  }
  const summary =
    state.benchmark?.summary ??
    summarizeFrames(useFrames, currentMeta()) ??
    null;
  if (!summary) {
    showToast(t("toast.exportEmpty"));
    return null;
  }
  return { summary, frames: useFrames };
}
