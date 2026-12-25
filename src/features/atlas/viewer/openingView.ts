/** How a page of a practice file opens: near enough to work on, from the head down to the hips. */

import { state } from "../app/state";
import { openingBox } from "../practice/model";
import { visibleBox } from "./selection";

/** Frame what is shown as a page opens. Anything much shorter than the body (the viscera alone) is shown whole. */
export function frameOpening(animate: boolean, from?: { yaw: number; pitch: number }): void {
  const all = state.atlas!.index.bbox;
  const b = visibleBox() ?? all;
  const standing = b[4] - b[1] > 0.85 * (all[4] - all[1]);
  state.renderer.frame(standing ? openingBox(all) : b, animate, true, from);
}
