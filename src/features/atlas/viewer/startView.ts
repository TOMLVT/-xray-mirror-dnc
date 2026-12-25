/** Back to where the camera stood when the view opened. What is shown, the look and the marks stay as they are. */

import { state } from "../app/state";
import { TEMPLATES } from "../practice/templates";
import { updateActions } from "../ui/inspector";
import { frameOpening } from "./openingView";
import { planeKind, refacePlane } from "./sections";
import { visibleBox } from "./selection";

/** A structure on its own opens from the side its template shows it from, everything else from the front. */
function startYaw(): number {
  if (state.isolated < 0) return 0;
  const { id } = state.atlas!.concepts[state.isolated];
  return TEMPLATES.find((t) => t.only === id)?.yaw ?? 0;
}

export function backToStart(): void {
  if (!state.atlas) return;
  state.focused = false;
  updateActions();
  const yaw = startYaw();
  if (state.split.open) state.split.refit(yaw);
  else if (planeKind() !== "none") refacePlane();
  else if (state.file && state.isolated < 0) frameOpening(true, { yaw, pitch: 0.05 });
  else state.renderer.frame(visibleBox(), true, state.isolated < 0, { yaw, pitch: 0.05 });
}
