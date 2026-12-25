/** Snapshot and fullscreen. */

import { stage, video } from "../app/dom";
import { state } from "../app/state";
import { t } from "../i18n";
import { showToast } from "./status";

export async function takeSnapshot(): Promise<void> {
  if (!state.engine) return;
  try {
    const blob = await state.engine.capture(state.mode === "live" ? video : null);
    const url = URL.createObjectURL(blob);
    const d = new Date();
    const two = (n: number) => String(n).padStart(2, "0");
    const name = `xray-mirror-${d.getFullYear()}${two(d.getMonth() + 1)}${two(d.getDate())}-${two(d.getHours())}${two(d.getMinutes())}${two(d.getSeconds())}.png`;
    const link = document.createElement("a");
    link.href = url;
    link.download = name;
    document.body.append(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    showToast(t(state.locale, "toast.snapshotSaved"));
  } catch {
    showToast(t(state.locale, "toast.snapshotFailed"));
  }
}

export async function toggleFullscreen(): Promise<void> {
  try {
    if (document.fullscreenElement) await document.exitFullscreen();
    else await stage.requestFullscreen();
  } catch {
    /* fullscreen may be blocked by the browser */
  }
}
