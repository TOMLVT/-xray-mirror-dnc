/** Zoom as a percentage (100% fits the whole body from head to feet), and its menu. */

import { $ } from "../app/dom";
import { state, tr } from "../app/state";
import { type MenuEntry, openMenu } from "../ui/menu";
import { visibleBox } from "./selection";
import { focusSelection } from "./selection";

function fullDist(): number {
  const b = state.atlas!.index.bbox;
  return state.renderer.fitDistance(b, 0);
}

export const zoomPercent = (): number => (state.atlas ? Math.max(1, Math.round((fullDist() / state.renderer.camera.dist) * 100)) : 100);

export function zoomTo(percent: number): void {
  if (!state.atlas) return;
  const g = state.renderer.goal;
  state.renderer.animateTo({ ...g, target: [...g.target], dist: (fullDist() * 100) / percent }, 220);
}

/** Everything shown, filling the view. */
export function zoomToFit(): void {
  if (!state.atlas) return;
  if (state.split.open) state.split.refit();
  else state.renderer.frame(visibleBox(), true, true);
}

/** Keep the button's figure up to date; called with every picture. */
export function syncZoom(): void {
  const text = `${zoomPercent()}%`;
  const n = $("#zoomValue");
  if (n.textContent !== text) n.textContent = text;
}

export function bindZoom(): void {
  $("#zoomMenu").addEventListener("click", () => {
    const at = (p: number): MenuEntry => ({ label: tr("zoom.to", { n: p }), keys: p === 100 ? "Ctrl+0" : undefined, run: () => zoomTo(p) });
    openMenu(
      $("#zoomMenu"),
      [
        { label: tr("zoom.in"), keys: "+", run: () => state.renderer.zoom(0.8) },
        { label: tr("zoom.out"), keys: "−", run: () => state.renderer.zoom(1.25) },
        { label: tr("zoom.fit"), keys: "Shift+1", run: zoomToFit },
        { label: tr("zoom.selection"), keys: "Shift+2", disabled: state.selection < 0, run: focusSelection },
        "-",
        at(50),
        at(100),
        at(200),
        at(400),
      ],
      true,
    );
  });
}
