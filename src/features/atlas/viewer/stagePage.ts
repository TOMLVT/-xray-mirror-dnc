/** The cards and frames that lie beside the body on the page that is open (or while exploring freely), and which are picked. */

import { state } from "../app/state";
import { type FlowConnector, pruneFlows } from "../board/flowModel";
import { activePage } from "../practice/model";
import { type Facing, faced, FRONT, holdStill, seenAs, type StageClone, type StageFrame, unfaced, writeFacing } from "./cloneModel";
import { cameraBasis } from "./renderer";

interface Holder {
  clones?: StageClone[];
  frames?: StageFrame[];
  flows?: FlowConnector[];
  facing?: [number, number, number];
}

/** Free exploring has no page to keep them on: they last until another body is loaded. */
let free: Holder = {};
let freeAtlas: unknown = null;

/** Null on a board, which has things of its own. */
function holder(): Holder | null {
  if (state.file) {
    const p = activePage(state.file);
    return p.board ? null : p;
  }
  if (freeAtlas !== state.atlas) {
    freeAtlas = state.atlas;
    free = {};
  }
  return free;
}

export const stageClones = (): StageClone[] => holder()?.clones ?? [];
export const stageFrames = (): StageFrame[] => holder()?.frames ?? [];
export const stageFlows = (): FlowConnector[] => holder()?.flows ?? [];

/** Put other lists in place of these; an empty one leaves nothing on the page. Automatically prunes dangling flows. */
export function setStage(clones: StageClone[], frames: StageFrame[] = stageFrames(), flows: FlowConnector[] = stageFlows()): void {
  const h = holder();
  if (!h) return;
  if (clones.length) h.clones = clones;
  else delete h.clones;
  if (frames.length) h.frames = frames;
  else delete h.frames;
  const validIds = new Set([...clones.map((c) => c.id), ...frames.map((f) => f.id)]);
  const keptFlows = pruneFlows(flows, validIds);
  if (keptFlows.length) h.flows = keptFlows;
  else delete h.flows;
  if (picked.flow && !keptFlows.some((f) => f.id === picked.flow)) picked.flow = null;
  h.facing ??= [0, 0, 0];
}

export function setStageFlows(flows: FlowConnector[]): void {
  const h = holder();
  if (!h) return;
  const validIds = new Set([...(h.clones ?? []).map((c) => c.id), ...(h.frames ?? []).map((f) => f.id)]);
  const kept = pruneFlows(flows, validIds);
  if (kept.length) h.flows = kept;
  else delete h.flows;
  if (picked.flow && !kept.some((f) => f.id === picked.flow)) picked.flow = null;
}

export const frameById = (id: string | null | undefined): StageFrame | undefined => (id ? stageFrames().find((f) => f.id === id) : undefined);
export const membersOf = (id: string): StageClone[] => stageClones().filter((c) => c.frame === id);

// ---- facing the viewer ----

const bodyMiddle = (): number[] => {
  const b = state.atlas?.index.bbox ?? [0, 0, 0, 0, 0, 0];
  return [(b[0] + b[3]) / 2, (b[1] + b[4]) / 2, (b[2] + b[5]) / 2];
};
export function facing(): Facing {
  const { yaw, pitch } = state.renderer.camera;
  return { mid: bodyMiddle(), off: holder()?.facing ?? [0, 0, 0], axes: cameraBasis(yaw, pitch) };
}
/** From a place as it is written on the page to where that is in the world now, and back. */
export const toWorld = (p: readonly number[]): [number, number, number] => faced(p, facing());
export const toPage = (w: readonly number[]): [number, number, number] => unfaced(w, facing());
/** A way in the world, as it is written on the page. */
export const wayOnPage = (d: readonly number[]): [number, number, number] => seenAs(d, facing().axes);

let lastSeen = { yaw: 0, pitch: 0 };

/** Before each picture: the body has been turned, and the cards and frames stay where they are on the screen. */
export function holdStage(shown: boolean): void {
  const r = state.renderer;
  const { yaw, pitch } = r.camera;
  const was = lastSeen;
  lastSeen = { yaw, pitch };
  const h = shown ? holder() : null;
  if (!h || (!h.clones && !h.frames)) return;
  const off = h.facing ?? [0, 0, 0];
  if (r.pivot === "home") {
    // Back to the start: everything goes where it was put beside the body.
    const k = r.moving ? 0.8 : 0;
    h.facing = [off[0] * k, off[1] * k, off[2] * k];
    if (!r.moving) r.pivot = null;
  } else if (r.pivot && (was.yaw !== yaw || was.pitch !== pitch)) {
    h.facing = holdStill(off, r.pivot, bodyMiddle(), cameraBasis(was.yaw, was.pitch), cameraBasis(yaw, pitch));
  }
}

/** Bring a page from before cards faced the viewer up to date; its atlas is loaded. */
export function faceStage(p: Holder, camera: { yaw: number; pitch: number } | undefined): void {
  if (p.facing || (!p.clones && !p.frames)) return;
  writeFacing(p.clones ?? [], p.frames ?? [], { mid: bodyMiddle(), off: [0, 0, 0], axes: camera ? cameraBasis(camera.yaw, camera.pitch) : FRONT });
  p.facing = [0, 0, 0];
}

/** Either cards (the last one picked comes last), one frame, or one flow connector. */
export const picked = { clones: new Set<string>(), frame: null as string | null, flow: null as string | null };
