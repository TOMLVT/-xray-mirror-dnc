/** The tool in hand while a practice file is open: select, hand, frame, label or note. */

import { $, $$ } from "../app/dom";
import { state } from "../app/state";
import { icon } from "./icons";

export type Tool = "select" | "hand" | "frame" | "flow" | "label" | "note";
export let tool: Tool = "select";
/** The space bar is down: the hand, for as long as it is. */
let space = false;

export function setTool(t: Tool): void {
  tool = state.file ? t : "select";
  show();
}

export function holdHand(on: boolean): void {
  if (space === on) return;
  space = on;
  show();
}

/** Dragging moves the picture instead of turning the model. */
export const panning = (): boolean => space || tool === "hand";
/** A click puts something on the model. */
export const placing = (): "label" | "note" | null => (!space && (tool === "label" || tool === "note") ? tool : null);
/** A drag draws a frame on the model page. */
export const framing = (): boolean => !space && tool === "frame";
/** A drag connects cards or frames with a flow arrow. */
export const connecting = (): boolean => !space && tool === "flow";

function show(): void {
  $("#stage").dataset.tool = space ? "hand" : tool;
  for (const b of $$("[data-tool-set]")) {
    const on = b.dataset.toolSet === tool || (b.id === "toolMove" && tool === "hand");
    b.classList.toggle("on", on);
    b.setAttribute("aria-pressed", String(on));
  }
  // The button shows which of the two it stands for now.
  const move = document.querySelector("#toolMove");
  const ic = tool === "hand" ? "hand" : "select";
  if (move && (move as HTMLElement).dataset.icon !== ic) {
    (move as HTMLElement).dataset.icon = ic;
    move.innerHTML = icon(ic);
  }
  state.renderer?.requestRender();
}
