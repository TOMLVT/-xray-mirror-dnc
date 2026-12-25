/** Axial, coronal and sagittal sections. */

import { $, $$ } from "../app/dom";
import { state, tr } from "../app/state";
import { sectionPlane } from "../data/model";
import { syncProps } from "../practice/props";

export type PlaneKind = "none" | "axial" | "coronal" | "sagittal";
export const planeKind = (): PlaneKind => ($$<HTMLInputElement>('input[name="plane"]').find((r) => r.checked)?.value as PlaneKind) ?? "none";

/** The plane the camera was last turned to face. */
let facedPlane: PlaneKind = "none";

/** Say how the chosen section is viewed, in the words of the convention. */
export function showPlaneView(): void {
  const kind = planeKind();
  $("#planeView").hidden = kind === "none";
  $("#planeView").textContent = kind === "none" ? "" : tr(`orient.${kind}`);
}

export const planeHeight = (b: number[]): number => b[1] + ((b[4] - b[1]) * Number($<HTMLInputElement>("#planePos").value)) / 1000;

/** Turn to the usual side for reading a section: from the feet, the front, or the patient's left. */
function facePlane(kind: PlaneKind): void {
  const before = facedPlane;
  facedPlane = kind;
  if (!state.atlas) return;
  const b = state.atlas.index.bbox;
  if (kind === "axial") {
    const tanV = Math.tan(state.renderer.camera.fov / 2);
    const aspect = state.renderer.canvas.clientWidth / Math.max(1, state.renderer.canvas.clientHeight);
    const dist = Math.max((b[5] - b[2]) / 2 / tanV, (b[3] - b[0]) / 2 / (tanV * aspect)) * 1.15;
    state.renderer.animateTo({ ...state.renderer.camera, yaw: 0, pitch: -1.45, dist, target: [(b[0] + b[3]) / 2, planeHeight(b), (b[2] + b[5]) / 2] });
  } else if (before === "axial") {
    // Back from under the body: stand it up and fit it again.
    state.renderer.frame(b, true, true);
    state.renderer.animateTo({ ...state.renderer.goal, yaw: kind === "sagittal" ? Math.PI / 2 : 0, pitch: 0.02 });
  } else if (kind !== "none") state.renderer.view(kind === "sagittal" ? "left" : "front");
}

/** Turn back to the usual side of the section on screen, with all of it in view. */
export function refacePlane(): void {
  const kind = planeKind();
  if (!state.atlas || kind === "none") return;
  if (kind === "axial") facePlane(kind);
  else state.renderer.frame(state.atlas.index.bbox, true, true, { yaw: kind === "sagittal" ? Math.PI / 2 : 0, pitch: 0.02 });
}

export function setPlane(kind: PlaneKind): void {
  if (kind !== "none") state.split.close(false); // a cut goes through the body as it is, not through loose layers
  for (const r of $$<HTMLInputElement>('input[name="plane"]')) r.checked = r.value === kind;
  const off = kind === "none";
  $<HTMLInputElement>("#planePos").disabled = off;
  $<HTMLInputElement>("#planeFlip").disabled = off;
  if (!off) {
    $<HTMLInputElement>("#planePos").value = "500";
  }
  facePlane(kind);
  showPlaneView();
  updatePlane();
}

export function updatePlane(): void {
  const kind = planeKind();
  const val = $("#planePosVal");
  if (kind === "none" || !state.atlas) {
    state.renderer.clip.on = false;
    val.textContent = "";
    syncProps();
    state.renderer.requestRender();
    return;
  }
  const t = Number($<HTMLInputElement>("#planePos").value) / 1000;
  const b = state.atlas.index.bbox;
  state.renderer.clip.plane = sectionPlane(kind, b, t, $<HTMLInputElement>("#planeFlip").checked);
  state.renderer.clip.on = true;
  // Height above the soles for axial cuts, otherwise distance from the midline/front, in cm.
  const axis = { axial: 1, coronal: 2, sagittal: 0 }[kind];
  const pos = b[axis] + (b[axis + 3] - b[axis]) * t;
  val.textContent = `${(pos * 100).toFixed(1)} cm`;
  syncProps();
  state.renderer.requestRender();
}
