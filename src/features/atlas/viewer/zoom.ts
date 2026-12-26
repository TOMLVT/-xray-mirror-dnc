/** Zoom as a percentage (at 100% the whole body is as tall as the view), and its menu. */

import { $ } from "../app/dom";
import { state, tr } from "../app/state";
import { type MenuEntry, openMenu } from "../ui/menu";
import { board, fitBoard, fitPicked, zoomBoard, zoomBoardTo } from "../board/board";
import { frameInBody } from "../board/inBody";
import { anyPicked, focusPicked } from "./frames";
import { focusSelection, visibleBox } from "./selection";

function fullDist(): number {
  const b = state.atlas!.index.bbox;
  return state.renderer.fitDistance(b, 0);
}

/** On a board, 100% is its own measure. */
export const zoomPercent = (): number => (board.on ? Math.max(1, Math.round(board.data!.view.zoom * 100)) : state.atlas ? Math.max(1, Math.round((fullDist() / state.renderer.camera.dist) * 100)) : 100);

export function zoomTo(percent: number): void {
  if (!state.atlas) return;
  if (board.on) {
    zoomBoardTo(percent / 100);
    return;
  }
  const g = state.renderer.goal;
  state.renderer.animateTo({ ...g, target: [...g.target], dist: (fullDist() * 100) / percent }, 220);
}

/** One step nearer (above 1) or further off. */
export function zoomStep(factor: number): void {
  if (board.on) zoomBoard(factor);
  else state.renderer.zoom(1 / factor);
}

/** Everything shown, filling the view. */
export function zoomToFit(): void {
  if (!state.atlas) return;
  if (board.on) fitBoard();
  else if (state.split.open) state.split.refit();
  else state.renderer.frame(visibleBox(), true, true);
}

/** Keep the button's figure up to date; called with every picture. */
export function syncZoom(): void {
  const text = `${zoomPercent()}%`;
  const n = $("#zoomValue");
  if (n.textContent !== text) n.textContent = text;
}

/** Return the zoom menu button to the inspector tab bar when no section hosts it. */
export function restoreZoomMenu(): void {
  const menu = $("#zoomMenu");
  const tabs = $(".insp-tabs");
  if (menu.parentElement !== tabs) tabs.append(menu);
}

export function bindZoom(): void {
  $("#zoomMenu").addEventListener("click", () => {
    const at = (p: number): MenuEntry => ({ label: tr("zoom.to", { n: p }), keys: p === 100 ? "Ctrl+0" : undefined, run: () => zoomTo(p) });
    openMenu(
      $("#zoomMenu"),
      [
        { label: tr("zoom.in"), keys: "+", run: () => zoomStep(1.25) },
        { label: tr("zoom.out"), keys: "−", run: () => zoomStep(0.8) },
        { label: tr("zoom.fit"), keys: "Shift+1", run: zoomToFit },
        {
          label: tr("zoom.selection"),
          keys: "Shift+2",
          disabled: board.on ? !board.picked.size : !board.inBody && state.selection < 0 && !anyPicked(),
          run: board.on ? fitPicked : board.inBody ? frameInBody : () => (anyPicked() ? focusPicked() : focusSelection()),
        },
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
