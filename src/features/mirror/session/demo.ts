/** Demo mode. */

import { intro, stage, startBtn } from "../app/dom";
import { state } from "../app/state";
import { loadPatientDemo } from "../ui/patientPanel";
import { setMode, setStatus } from "../ui/status";
import { stopCameraStream, stopLoop } from "./camera";
import { ensureEngine } from "./engine";

export async function startDemo(): Promise<void> {
  stopLoop();
  stopCameraStream();
  intro.hidden = false;
  startBtn.disabled = true;
  try {
    const eng = await ensureEngine();
    intro.hidden = true;
    const rect = stage.getBoundingClientRect();
    eng.resize(rect.width, rect.height);
    setMode("demo");
    setStatus("status.demo", "ok");
    if (state.settings.organSource === "patient" && !state.patientStudy) void loadPatientDemo();
    const params = new URLSearchParams(location.search);
    const still = params.has("still");
    const far = params.has("far");
    const tick = () => {
      if (!still) state.rafId = requestAnimationFrame(tick);
      const t0 = performance.now();
      eng.demoFrame(still ? 1.2 : performance.now() / 1000, far);
      state.lastInferenceMs = 0;
      state.lastRenderMs = performance.now() - t0;
    };
    tick();
  } catch (error) {
    startBtn.disabled = false;
    intro.hidden = false;
    setMode("idle");
    setStatus("status.demoFailed", "bad", { msg: error instanceof Error ? error.message : String(error) });
  }
}
