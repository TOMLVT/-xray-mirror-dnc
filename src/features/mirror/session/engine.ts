/** Loads the 3D engine once. */

import { glCanvas, hudCanvas, shadeCanvas, stage } from "../app/dom";
import { state } from "../app/state";
import type { MirrorEngine } from "../engine/MirrorEngine";
import { renderReadout } from "../ui/readout";
import { orbit, setView, view } from "../ui/stageZoom";

let enginePromise: Promise<MirrorEngine> | null = null;

export function assetRoot(): string {
  return new URL(import.meta.env.BASE_URL, document.baseURI).href;
}

export async function ensureEngine(): Promise<MirrorEngine> {
  if (!enginePromise) {
    enginePromise = (async () => {
      // Lazy on purpose: Three.js and the anatomy blob are only needed once a
      // camera or demo starts, so the first paint stays small.
      const [{ MirrorEngine: Engine }, { loadAnatomy }] = await Promise.all([
        import("../engine/MirrorEngine"),
        import("../engine/anatomyLoader"),
      ]);
      const { meta, geometries } = await loadAnatomy(assetRoot());
      let created: MirrorEngine;
      try {
        created = new Engine({
          canvases: { stage, gl: glCanvas, shade: shadeCanvas, hud: hudCanvas },
          meta,
          geometries,
          locale: state.locale,
          getSettings: () => state.settings,
          onMetrics: renderReadout,
        });
      } catch (error) {
        throw new Error(error instanceof Error ? error.message : String(error));
      }
      state.engine = created;
      created.setViewTransform(view);
      created.setOrbit(orbit.yaw, orbit.pitch);
      const resize = () => {
        const rect = stage.getBoundingClientRect();
        if (rect.width > 0 && rect.height > 0) created.resize(rect.width, rect.height);
        setView(view);
      };
      new ResizeObserver(resize).observe(stage);
      resize();
      return created;
    })().catch((error) => {
      enginePromise = null;
      throw error;
    });
  }
  return enginePromise;
}
