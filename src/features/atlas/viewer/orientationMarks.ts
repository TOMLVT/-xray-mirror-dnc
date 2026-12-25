/** Letters at the picture's edges: which side of the patient is where. */

import { $, $$ } from "../app/dom";
import { state } from "../app/state";
import { type Edges, edgeSides, type Side } from "./orientation";

/** The edges to letter. Head and feet go without saying in an upright view. */
export function shownEdges(): [keyof Edges, Side][] {
  const { yaw, pitch } = state.renderer.camera;
  const e = edgeSides(yaw, pitch);
  return (e.top === "H" ? (["left", "right"] as const) : (["left", "right", "top", "bottom"] as const)).map((k) => [k, e[k]]);
}

let orientKey = "";

export function syncOrientation(): void {
  const shown = new Map(shownEdges());
  const key = `${state.atlas !== null}|${[...shown.values()].join("")}`;
  if (key === orientKey) return;
  orientKey = key;
  $("#orient").hidden = !state.atlas;
  for (const mark of $$("#orient [data-edge]")) mark.textContent = shown.get(mark.dataset.edge as keyof Edges) ?? "";
}
