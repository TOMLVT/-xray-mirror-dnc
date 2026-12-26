/**
 * The board that is open: what lies on it, what is picked, how it is looked at, and everything that can be done to
 * it. Drawing over the picture is in overlay.ts, the pointer in input.ts.
 */

import { $, cssColor } from "../app/dom";
import { catName, state, tr } from "../app/state";
import { elementColor, type Rgb } from "../data/model";
import { marksChanged, presenting } from "../practice/controller";
import { freeName, newId, type Mark } from "../practice/model";
import { pageMarks } from "../practice/marks";
import { syncToolbar } from "../practice/workspace";
import { toast, toastDone } from "../ui/toast";
import { nameOf } from "../ui/names";
import { LINK_COLOR } from "../split/links";
import { planOf } from "../viewer/splitMode";
import { clearInBody, paintInBody, syncBodyBar, syncInBody } from "./inBody";
import { showPickedRows } from "./layers";
import {
  align, type AlignTo, type Board, type BoardItem, type BoardView, cardFor, cardRect, clampZoom, type FrameItem, frameBox, distribute, fitView, freePlace, MAX_ITEMS, membersOf, moved, type OrderTo,
  type OrganItem, type Pt, type Rect, reorder, spin, type SplitOrder, type TextItem, tidy, tops, turnedBox, union, withMembers, zoomAt,
} from "./model";
import { cloneFlowsForIds, DEFAULT_FLOW, type FlowConnector, makeFlow, MAX_FLOWS, pruneFlows } from "./flowModel";
import { boardFrames, settle } from "./frames";
import { drawOverlay, hideOverlay } from "./overlay";
import { refreshBoardProps, showBoardProps } from "./props";
import { boxFrom, drawnAt, facing, placeOn, type Shape, shapeOf, sightThrough } from "./shape";
import { layoutSplitDiagram, retargetFlowsForCollapse, retargetFlowsForSplit, type SplitLayoutLink } from "./splitLayout";

/** Height of the letters of new words, and the longer side of a structure just put down. */
const TEXT_SIZE = 32;
const PUT_SIZE = 240;
export const LINE = 1.25;

export const board = {
  /** The board of the page that is open; null on a page with the body. */
  data: null as Board | null,
  /** It is on screen: not while a film or the full library lies over it. */
  on: false,
  /** What lies on it is being shown in its place in the body instead (see inBody.ts). */
  inBody: false,
  /** Something is half done (a drag, words being typed): not yet for keeping. */
  busy: false,
  picked: new Set<string>(),
  hover: null as string | null,
  /** Selected and hovered flow connector IDs on the board. */
  pickedFlow: null as string | null,
  hoverFlow: null as string | null,
  /** The structure that any drag on it turns, after a double click. */
  turning: null as string | null,
};

/** The things now drawn, in the order of the renderer's scene. */
let drawn: OrganItem[] = [];

export const items = (): BoardItem[] => board.data?.items ?? [];
export const flows = (): FlowConnector[] => board.data?.flows ?? [];
export const itemById = (id: string | null | undefined): BoardItem | undefined => (id ? items().find((i) => i.id === id) : undefined);
export const flowById = (id: string | null | undefined): FlowConnector | undefined => (id ? flows().find((f) => f.id === id) : undefined);
export const pickedItems = (): BoardItem[] => items().filter((i) => board.picked.has(i.id));
/** Those of the picked ones that may be moved and changed. */
const free = (): BoardItem[] => pickedItems().filter((i) => !i.locked);
export const pickedOrgans = (): OrganItem[] => pickedItems().filter((i): i is OrganItem => i.kind === "organ");

// ---- opening and closing ----

/** Lay a board out in place of the body. The same one again (after undo) keeps what was picked. */
export function openBoard(data: Board): void {
  board.data = data;
  board.picked = new Set([...board.picked].filter((id) => data.items.some((i) => i.id === id)));
  if (board.pickedFlow && !(data.flows ?? []).some((f) => f.id === board.pickedFlow)) board.pickedFlow = null;
  board.hoverFlow = null;
  board.turning = null;
  $("#app").dataset.paper = "";
  resumeBoard();
}

export function closeBoard(): void {
  suspendBoard();
  delete $("#app").dataset.paper;
  board.data = null;
  board.picked.clear();
  board.pickedFlow = null;
  board.hoverFlow = null;
  syncToolbar();
}

/** Something else takes the stage for a while. */
export function suspendBoard(): void {
  clearInBody();
  if (!board.on) return;
  stopGlide();
  board.on = board.busy = false;
  board.hover = board.turning = board.hoverFlow = null;
  delete $("#app").dataset.board;
  state.renderer.scene = null;
  state.renderer.panels = [];
  hideOverlay();
  state.renderer.requestRender();
}

export function resumeBoard(): void {
  if (!board.data) return;
  clearInBody();
  board.on = true;
  $("#app").dataset.board = "";
  $("#hoverTip").hidden = true;
  layScene();
  syncToolbar();
  state.renderer.requestRender();
}

let tinted: { atlas: unknown; of: Map<number, Rgb> } | null = null;
let splitTinted: { atlas: unknown; bySource: Map<string, Map<number, Rgb>> } | null = null;
/** The source files the tissue of the liver ("hepatovenous segment") under veins; on its own it is not shown in blue. */
export function tints(): ReadonlyMap<number, Rgb> {
  const a = state.atlas!;
  if (tinted?.atlas !== a) {
    const of = new Map<number, Rgb>();
    a.elements.forEach((e, i) => {
      if (/^hepatovenous segment/i.test(a.concepts[e.c].name)) of.set(i, elementColor(a, i, "organ"));
    });
    tinted = { atlas: a, of };
  }
  return tinted.of;
}
/** Per-mesh textbook colours for a board organ, merging split-plan colours when it came from splitting an organ. */
export function itemTints(it: OrganItem): ReadonlyMap<number, Rgb> {
  const base = tints();
  const a = state.atlas;
  if (!a || !it.splitSource) return base;
  if (splitTinted?.atlas !== a) splitTinted = { atlas: a, bySource: new Map() };
  let merged = splitTinted.bySource.get(it.splitSource);
  if (!merged) {
    const plan = planOf(a.findById(it.splitSource));
    if (!plan?.colors.size) return base;
    merged = new Map(base);
    for (const [elIdx, rgb] of plan.colors) merged.set(elIdx, rgb);
    splitTinted.bySource.set(it.splitSource, merged);
  }
  return merged;
}
export const meshColor = (i: number): Rgb => tints().get(i) ?? elementColor(state.atlas!, i);

/** Bring the renderer's scene in line with the board; called before every picture. */
export function layScene(): void {
  if (!board.on || !board.data || !state.atlas) return;
  const c = state.renderer.canvas;
  const w = Math.max(1, c.clientWidth);
  const h = Math.max(1, c.clientHeight);
  const { elements } = state.atlas;
  drawn = [];
  const scene = [];
  for (const it of board.data.items) {
    if (it.kind !== "organ" || it.hidden) continue;
    const s = shape(it);
    if (!s) continue;
    const off = it.off?.length ? new Set(it.off) : null;
    drawn.push(it);
    scene.push({ els: off ? s.els.filter((e) => !off.has(elements[e].k)) : s.els, ...drawnAt(s, it, board.data.view, w, h), alpha: it.alpha, color: it.color, tints: itemTints(it) });
  }
  state.renderer.scene = scene;
  // The ground of the frames is part of the picture, under everything.
  state.renderer.panels = board.data.items.flatMap((f) => {
    if (f.kind !== "frame" || f.hidden) return [];
    const r = frameBox(f);
    const [x, y] = toStage([r.l, r.t]);
    return [{ x, y, w: f.w * board.data!.view.zoom, h: f.h * board.data!.view.zoom }];
  });
}

/** Something looks different: draw it. */
export function repaint(): void {
  state.renderer.requestRender();
}

/** Something was done: keep it on the page, as one step of undo. */
export function commit(): void {
  board.busy = false;
  if (board.inBody) paintInBody(false);
  marksChanged();
  syncToolbar();
  repaint();
}

// ---- sizes and places ----

export const shape = (it: Pick<OrganItem, "concept" | "meshes">): Shape | null => (state.atlas && state.loaded ? shapeOf(state.atlas, state.loaded.geometry, it) : null);

const pen = document.createElement("canvas").getContext("2d")!;
export const wordsFont = (px: number): string => `500 ${px}px ${getComputedStyle(document.body).fontFamily}`;

/** Its box before it is turned, measured from its own place. */
export function localBox(it: BoardItem): Rect {
  if (it.kind === "frame") return { l: -it.w / 2, t: -it.h / 2, r: it.w / 2, b: it.h / 2 };
  if (it.kind === "organ") {
    const s = shape(it);
    const b = s ? boxFrom(s, it) : { l: -20, t: -20, r: 20, b: 20 };
    return it.card ? cardRect(b, it.card) : b;
  }
  pen.font = wordsFont(100);
  const lines = (it.text || " ").split("\n");
  const w = (Math.max(...lines.map((l) => pen.measureText(l).width)) * it.size) / 100;
  const h = lines.length * it.size * LINE;
  return { l: -w / 2, t: -h / 2, r: w / 2, b: h / 2 };
}

/** The upright box round it, on the board. */
export const boxOf = (it: BoardItem): Rect => moved(turnedBox(localBox(it), it.roll), it.x, it.y);
export const boxOfAll = (list: readonly BoardItem[]): Rect | null => union(list.map(boxOf));

const stageSize = (): [number, number] => [state.renderer.canvas.clientWidth, state.renderer.canvas.clientHeight];

/** From the board to the stage, in CSS pixels. */
export function toStage([x, y]: Pt): Pt {
  const v = board.data!.view;
  const [w, h] = stageSize();
  return [(x - v.x) * v.zoom + w / 2, (y - v.y) * v.zoom + h / 2];
}
export function toBoard(clientX: number, clientY: number): Pt {
  const r = state.renderer.canvas.getBoundingClientRect();
  const v = board.data!.view;
  return [(clientX - r.left - r.width / 2) / v.zoom + v.x, (clientY - r.top - r.height / 2) / v.zoom + v.y];
}

/** Where a mark on a structure is on the stage, and whether it lies on the far side. */
export function markOnBoard(m: Mark, mesh: number): { x: number; y: number; away: boolean } | null {
  const it = itemById(m.item);
  if (!board.on || it?.kind !== "organ" || it.hidden || it.off?.includes(m.mesh)) return null;
  if (m.kind === "label" && !board.data!.names) return null; // the names are put away to ask for them
  const s = shape(it);
  if (!s || !s.els.includes(mesh)) return null;
  const [x, y] = toStage(placeOn(s, it, m.at));
  const { back } = facing(it.yaw, it.pitch);
  return { x, y, away: m.normal[0] * back[0] + m.normal[1] * back[1] + m.normal[2] * back[2] < 0 };
}

/** What lies under the pointer. Words lie over everything. */
export function under(clientX: number, clientY: number, slack = 4): { item: BoardItem; mesh: number } | null {
  if (!board.on) return null;
  const at = toBoard(clientX, clientY);
  for (const it of [...items()].reverse()) {
    if (it.kind !== "text" || it.hidden) continue;
    const [x, y] = spin([at[0] - it.x, at[1] - it.y], -it.roll);
    const b = localBox(it);
    if (x >= b.l && x <= b.r && y >= b.t && y <= b.b) return { item: it, mesh: -1 };
  }
  const hit = state.renderer.pickScene(clientX, clientY, slack);
  // A card is there as a whole, also beside the structure on it, and over what lies under it.
  const card = drawn.findLastIndex((it) => {
    const b = it.card && boxOf(it);
    return b && at[0] >= b.l && at[0] <= b.r && at[1] >= b.t && at[1] <= b.b;
  });
  if (card >= 0 && card > (hit?.item ?? -1)) return { item: drawn[card], mesh: -1 };
  if (hit) return { item: drawn[hit.item], mesh: hit.mesh };
  const frame = boardFrames().findLast((f) => {
    const r = frameBox(f);
    return !f.hidden && at[0] >= r.l && at[0] <= r.r && at[1] >= r.t && at[1] <= r.b;
  });
  return frame ? { item: frame, mesh: -1 } : null;
}

export function sight(it: OrganItem, clientX: number, clientY: number): ReturnType<typeof sightThrough> | null {
  const s = shape(it);
  return s && sightThrough(s, it, toBoard(clientX, clientY));
}

/** Its own name, or that of the structure (or split plan layer in the current interface language). */
export function itemName(it: BoardItem): string {
  if (it.name) return it.name;
  if (it.kind === "text") return it.text.replace(/\s+/g, " ").trim() || tr("board.text");
  if (it.kind === "frame") return tr("frame.tool");
  if (it.splitSource && it.splitLayer && state.atlas) {
    const plan = planOf(state.atlas.findById(it.splitSource));
    const layer = plan?.layers.find((l) => l.id === it.splitLayer);
    if (layer) return state.split.nameOfLayer(layer);
  }
  return conceptName(it.concept);
}
export function conceptName(concept: string): string {
  if (concept === "body") return tr("board.body");
  if (concept.startsWith("layer:")) return catName(concept.slice(6));
  const ci = state.atlas?.findById(concept) ?? -1;
  return ci >= 0 ? nameOf(ci) : concept;
}

/** The colour that stands for it in lists: its own, its split layer colour, or that of its largest mesh. */
export function itemColor(it: OrganItem): Rgb {
  if (it.color) return it.color;
  const a = state.atlas;
  if (a && it.splitSource && it.splitLayer) {
    const layer = planOf(a.findById(it.splitSource))?.layers.find((l) => l.id === it.splitLayer);
    if (layer) return layer.color;
  }
  const s = shape(it);
  if (!a || !s) return [0.6, 0.6, 0.6];
  const elIdx = s.els.reduce((x, e) => (a.elements[e].n > a.elements[x].n ? e : x));
  return itemTints(it).get(elIdx) ?? elementColor(a, elIdx);
}
export const itemCss = (it: OrganItem): string => cssColor(itemColor(it));

/** The split frame for an item: the frame itself if it was created by splitting, or its enclosing split frame. */
export function splitFrameOf(it: BoardItem | null | undefined): FrameItem | null {
  if (!it) return null;
  if (it.kind === "frame") return it.split ? it : null;
  const parent = itemById(it.frame);
  return parent?.kind === "frame" && parent.split ? parent : null;
}

/** Summary stats for a split frame: member count, internal flow count, origin organ name, and plan order. */
export function splitFrameStats(f: FrameItem): { parts: number; flows: number; originName: string; order?: SplitOrder } {
  const members = membersOf(items(), f.id);
  const memberIds = new Set(members.map((m) => m.id));
  const internalFlows = flows().filter((fl) => memberIds.has(fl.from) && memberIds.has(fl.to)).length;
  return {
    parts: members.length,
    flows: internalFlows,
    originName: f.split ? itemName(f.split.organ) : "",
    order: f.split?.order,
  };
}

// ---- picking ----

export function pick(ids: Iterable<string>): void {
  const next = new Set(ids);
  if (board.turning && !next.has(board.turning)) board.turning = null;
  const flowCleared = board.pickedFlow !== null;
  board.pickedFlow = null;
  const same = !flowCleared && next.size === board.picked.size && [...next].every((id) => board.picked.has(id));
  board.picked = next;
  if (same) return;
  showPickedRows();
  showBoardProps();
  if (board.inBody) paintInBody();
  repaint();
}

/** Pick a single flow connector (or null to clear). Clears any item selection. */
export function pickFlow(id: string | null): void {
  const next = id && flowById(id) ? id : null;
  const hadItems = board.picked.size > 0;
  if (next === board.pickedFlow && !hadItems) return;
  board.picked.clear();
  board.turning = null;
  board.pickedFlow = next;
  showPickedRows();
  showBoardProps();
  repaint();
}

/** Display title for a flow connector (its label, or "From → To"). */
export function flowTitle(f: FlowConnector): string {
  if (f.label.trim()) return f.label.trim();
  const a = itemById(f.from);
  const b = itemById(f.to);
  return `${a ? itemName(a) : "?"} → ${b ? itemName(b) : "?"}`;
}

/** Create and select a new flow connector between two items on the board. */
export function addFlow(
  from: string,
  to: string,
  opts: Partial<Omit<FlowConnector, "id" | "from" | "to">> = {},
): FlowConnector | null {
  if (!board.data || from === to || !itemById(from) || !itemById(to)) return null;
  const list = board.data.flows ?? [];
  if (list.length >= MAX_FLOWS) {
    toast(tr("flow.full", { n: MAX_FLOWS }));
    return null;
  }
  const f = makeFlow(newId(), from, to, { ...DEFAULT_FLOW, ...opts });
  board.data.flows = [...list, f];
  pickFlow(f.id);
  commit();
  return f;
}

/** Update properties on a flow connector. */
export function updateFlow(id: string, patch: Partial<Omit<FlowConnector, "id">>, keep = true): void {
  const f = flowById(id);
  if (!f) return;
  Object.assign(f, patch);
  if (keep) {
    commit();
    showBoardProps();
  } else {
    board.busy = true;
    repaint();
  }
}

/** Reverse a flow connector's direction and swap its pinned ports. */
export function flipFlow(id: string): void {
  const f = flowById(id);
  if (!f) return;
  [f.from, f.to] = [f.to, f.from];
  const fp = f.fromPort;
  const tp = f.toPort;
  if (tp) f.fromPort = tp;
  else delete f.fromPort;
  if (fp) f.toPort = fp;
  else delete f.toPort;
  commit();
  showBoardProps();
}

/** Delete a flow connector by ID. */
export function removeFlow(id: string | null = board.pickedFlow): void {
  if (!board.data || !id || !board.data.flows?.length) return;
  const next = board.data.flows.filter((f) => f.id !== id);
  if (next.length === board.data.flows.length) return;
  if (next.length) board.data.flows = next;
  else delete board.data.flows;
  if (board.pickedFlow === id) board.pickedFlow = null;
  if (board.hoverFlow === id) board.hoverFlow = null;
  showPickedRows();
  showBoardProps();
  commit();
}
/** Everything that is neither hidden nor locked; what is in a frame goes with it. */
export const pickAll = (): void => pick(tops(items().filter((i) => !i.hidden && !i.locked)).map((i) => i.id));

export function pickNext(by: 1 | -1): void {
  const list = items().filter((i) => !i.hidden && !i.locked);
  if (!list.length) return;
  const at = list.findIndex((i) => board.picked.has(i.id));
  pick([list[at < 0 ? 0 : (at + by + list.length) % list.length].id]);
}

export function setTurning(id: string | null): void {
  board.turning = id;
  repaint();
}

// ---- looking ----

let glide = 0;
export const stopGlide = (): void => cancelAnimationFrame(glide);

export function setView(v: BoardView): void {
  stopGlide();
  Object.assign(board.data!.view, v);
  repaint();
}

function glideTo(to: BoardView, ms = 260): void {
  stopGlide();
  const from = { ...board.data!.view };
  const { data } = board;
  if (matchMedia("(prefers-reduced-motion: reduce)").matches || document.hidden) {
    setView(to);
    return;
  }
  const t0 = performance.now();
  const go = (): void => {
    if (board.data !== data || !board.on) return;
    const k = Math.min(1, (performance.now() - t0) / ms);
    const e = 1 - Math.pow(1 - k, 3);
    // In step with the zoom, so that the picture closes in on one place instead of swaying.
    const zoom = from.zoom * Math.pow(to.zoom / from.zoom, e);
    const s = Math.abs(to.zoom - from.zoom) < 1e-6 ? e : (1 / from.zoom - 1 / zoom) / (1 / from.zoom - 1 / to.zoom);
    Object.assign(data!.view, { x: from.x + (to.x - from.x) * s, y: from.y + (to.y - from.y) * s, zoom });
    repaint();
    if (k < 1) glide = requestAnimationFrame(go);
  };
  go();
}

export const panBy = (dx: number, dy: number): void => {
  const v = board.data!.view;
  setView({ ...v, x: v.x - dx / v.zoom, y: v.y - dy / v.zoom });
};
/** Zoom about a place on the page, or the middle of the picture. */
export function zoomBoard(factor: number, clientX?: number, clientY?: number): void {
  const r = state.renderer.canvas.getBoundingClientRect();
  const at = clientX === undefined ? [0, 0] : [clientX - r.left - r.width / 2, clientY! - r.top - r.height / 2];
  setView(zoomAt(board.data!.view, factor, at[0], at[1]));
}
export const zoomBoardTo = (zoom: number): void => glideTo({ ...board.data!.view, zoom: clampZoom(zoom) });

export function fitBoard(list: readonly BoardItem[] = items().filter((i) => !i.hidden), jump = false): void {
  const b = boxOfAll(list);
  const [w, h] = stageSize();
  const v = b ? fitView(b, w, h) : { x: 0, y: 0, zoom: 1 };
  if (jump) setView(v);
  else glideTo(v);
}
/** Draw the whole board, `take` a picture of it, and put the view back before anyone sees. */
export function withAll<T>(take: () => T): T {
  const d = board.data!;
  const was = d.view;
  const b = boxOfAll(items().filter((i) => !i.hidden));
  if (b) d.view = fitView(b, ...stageSize(), 24);
  layScene();
  state.renderer.draw();
  try {
    return take();
  } finally {
    d.view = was;
    layScene();
    state.renderer.draw();
  }
}
export const fitPicked = (): void => fitBoard(board.picked.size ? pickedItems() : undefined);

// ---- putting things down ----

export const room = (n = 1): boolean => {
  if (items().length + n <= MAX_ITEMS) return true;
  toast(tr("board.full", { n: MAX_ITEMS }));
  return false;
};

const base = (x: number, y: number): Omit<TextItem, "kind" | "text" | "size"> => ({ id: newId(), name: "", x, y, roll: 0, alpha: 1, color: null, hidden: false, locked: false });

/** A new structure, not yet on the board, seen from the side that shows it best. */
export function makeOrgan(concept: string, size: number): OrganItem | null {
  const it: OrganItem = { ...base(0, 0), kind: "organ", concept, scale: 1, yaw: 0, pitch: 0 };
  const ci = state.atlas?.findById(concept) ?? -1;
  if (ci >= 0 && /^brain$/i.test(state.atlas!.concepts[ci].name)) it.yaw = Math.PI / 2;
  const s = shape(it);
  if (!s) return null;
  const b = boxFrom(s, it);
  it.scale = size / Math.max(b.r - b.l, b.b - b.t, 1e-6);
  return it;
}

/** On a card, or off it. A card is not turned. */
export function setCard(it: OrganItem, on: boolean, k = 1): void {
  const s = shape(it);
  if (!on || !s) {
    delete it.card;
    return;
  }
  it.roll = 0;
  it.card = cardFor(boxFrom(s, it), k);
}
export const cardPicked = (on: boolean): void => {
  if (on) board.turning = null;
  change(free().filter((i) => i.kind === "organ" && Boolean(i.card) !== on), (i) => setCard(i as OrganItem, on));
};

/** How large something put down is, in board units: easy to see at any zoom. */
export const putSize = (): number => {
  const z = board.data?.view.zoom ?? 1;
  return z < 0.5 || z > 2 ? PUT_SIZE / z : PUT_SIZE;
};

/** A structure as it is put down on the board: on a card, as beside the body. */
function organOnCard(concept: string, size: number): OrganItem | null {
  const it = makeOrgan(concept, size);
  if (it) setCard(it, true, size / PUT_SIZE);
  return it;
}
/** How large its card will be on the screen. */
export function cardLook(concept: string): { w: number; h: number } | null {
  const it = board.on ? organOnCard(concept, putSize()) : null;
  const z = board.data?.view.zoom ?? 1;
  return it?.card ? { w: it.card[0] * z, h: it.card[1] * z } : null;
}

/** Put a structure on the board: with its box about a place, or where there is room near the middle of the picture. */
export function addOrgan(concept: string, at: Pt | null = null): boolean {
  if (!board.data || !room()) return false;
  const it = organOnCard(concept, putSize());
  if (!it) return false;
  const b = localBox(it);
  const v = board.data.view;
  const taken = items().filter((i) => !i.hidden).map(boxOf);
  const [x, y] = at ?? freePlace([v.x, v.y], b.r - b.l, b.b - b.t, taken);
  it.x = x - (b.l + b.r) / 2;
  it.y = y - (b.t + b.b) / 2;
  board.data.items.push(it);
  settle([it]);
  pick([it.id]);
  commit();
  if (!at) {
    // In sight, if the free place was beyond the edge.
    const [w, h] = stageSize();
    const box = boxOf(it);
    if (Math.abs(x - v.x) + (box.r - box.l) / 2 > w / 2 / v.zoom || Math.abs(y - v.y) + (box.b - box.t) / 2 > h / 2 / v.zoom) fitBoard();
  }
  return true;
}

/** Words to be typed in at a place; the overlay takes care of the typing. */
export function addText(at: Pt): TextItem | null {
  if (!board.data || !room()) return null;
  const z = board.data.view.zoom;
  const it: TextItem = { ...base(...at), kind: "text", text: "", size: Math.round(z < 0.5 || z > 2 ? TEXT_SIZE / z : TEXT_SIZE) };
  board.busy = true;
  board.data.items.push(it);
  settle([it]);
  pick([it.id]);
  return it;
}

// ---- changing what is picked ----

const change = (list: readonly BoardItem[], f: (it: BoardItem, n: number) => void): void => {
  if (!list.length) return;
  list.forEach(f);
  commit();
};

export function removeItems(ids: ReadonlySet<string> = new Set(free().map((i) => i.id))): void {
  if (!board.data || !ids.size) return;
  ids = new Set(withMembers(items(), items().filter((i) => ids.has(i.id))).map((i) => i.id)); // a frame goes with what is in it
  board.data.items = board.data.items.filter((i) => !ids.has(i.id));
  if (board.data.flows?.length) {
    const keptIds = new Set(board.data.items.map((i) => i.id));
    const keptFlows = pruneFlows(board.data.flows, keptIds);
    if (keptFlows.length) board.data.flows = keptFlows;
    else delete board.data.flows;
    if (board.pickedFlow && !keptFlows.some((f) => f.id === board.pickedFlow)) board.pickedFlow = null;
  }
  const marks = pageMarks();
  for (let i = marks.length - 1; i >= 0; i--) if (marks[i].item && ids.has(marks[i].item!)) marks.splice(i, 1);
  pick([...board.picked].filter((id) => !ids.has(id)));
  commit();
}

interface Copied {
  source: string;
  items: BoardItem[];
  flows: FlowConnector[];
  marks: Mark[];
}
let clipboard: Copied | null = null;
let pasted = 0;
export const canPaste = (): boolean => clipboard !== null && clipboard.source === state.file?.source;

const take = (list: readonly BoardItem[]): Copied => {
  const all = withMembers(items(), list);
  const idSet = new Set(all.map((i) => i.id));
  return {
    source: state.file!.source,
    items: structuredClone(all),
    flows: structuredClone(flows().filter((f) => idSet.has(f.from) && idSet.has(f.to))),
    marks: structuredClone(pageMarks().filter((m) => idSet.has(m.item ?? ""))),
  };
};

/** Put copies down, this far from what they are copies of; they are picked. */
function putCopies(from: Copied, dx: number, dy: number): boolean {
  if (!board.data || !from.items.length || !room(from.items.length)) return false;
  const ids = new Map(from.items.map((i) => [i.id, newId()]));
  const made = from.items.map((i): BoardItem => ({ ...structuredClone(i), id: ids.get(i.id)!, x: i.x + dx, y: i.y + dy, locked: false }));
  const loose = made.filter((i) => i.frame === undefined || !ids.has(i.frame));
  const names = boardFrames().map((f) => f.name);
  for (const i of made) {
    if (i.frame !== undefined && ids.has(i.frame)) i.frame = ids.get(i.frame);
    if (i.kind === "frame") i.name = freeName(i.name, names);
  }
  const under = board.data.items.findLastIndex((i) => i.kind === "frame") + 1;
  board.data.items.splice(under, 0, ...made.filter((i) => i.kind === "frame"));
  board.data.items.push(...made.filter((i) => i.kind !== "frame"));
  const clonedFlows = cloneFlowsForIds(from.flows, ids, newId);
  if (clonedFlows.length) {
    const existing = board.data.flows ?? [];
    const roomFlows = Math.max(0, MAX_FLOWS - existing.length);
    if (roomFlows > 0) board.data.flows = [...existing, ...clonedFlows.slice(0, roomFlows)];
  }
  settle(loose);
  for (const m of from.marks) pageMarks().push({ ...structuredClone(m), id: newId(), item: ids.get(m.item!) });
  pick(loose.map((i) => i.id));
  return true;
}

export function copyPicked(cut = false): void {
  if (!board.picked.size) return;
  clipboard = take(pickedItems());
  pasted = 0;
  if (cut) removeItems();
}
/** Put a single structure from the 3D model view onto the board clipboard so Ctrl+V works on a blank board too. */
export function copyConceptToBoard(concept: string): void {
  if (!state.file) return;
  const it = organOnCard(concept, PUT_SIZE);
  if (!it) return;
  clipboard = { source: state.file.source, items: [it], flows: [], marks: [] };
  pasted = 0;
}
export function paste(at?: Pt): void {
  if (!clipboard || !canPaste()) return;
  const b = boxOfAll(clipboard.items);
  if (!b) return;
  pasted++;
  const [dx, dy] = at ? [at[0] - (b.l + b.r) / 2, at[1] - (b.t + b.b) / 2] : [24 * pasted, 24 * pasted];
  if (putCopies(clipboard, dx, dy)) commit();
}
export function duplicatePicked(dx = 24, dy = 24, keep = true): void {
  if (board.picked.size && putCopies(take(pickedItems()), dx, dy) && keep) commit();
}

export function orderPicked(to: OrderTo): void {
  if (!board.data || !board.picked.size) return;
  board.data.items = reorder(board.data.items, board.picked, to);
  commit();
}

export const hideItems = (list: readonly BoardItem[], on = list.some((i) => !i.hidden)): void => change(withMembers(items(), list), (i) => (i.hidden = on));
export const lockItems = (list: readonly BoardItem[], on = list.some((i) => !i.locked)): void => change(withMembers(items(), list), (i) => (i.locked = on));
export const renameItem = (it: BoardItem, name: string): void => {
  const clean = name.replace(/\s+/g, " ").trim().slice(0, 200);
  change([it], (i) => (i.name = clean === itemName({ ...it, name: "" }) ? "" : clean));
};

/** Move things; a frame takes along what is in it. */
export function shiftItems(list: readonly BoardItem[], dx: number, dy: number): void {
  for (const i of withMembers(items(), list)) {
    i.x += dx;
    i.y += dy;
  }
}
/** What is moved on its own: not what goes along with its frame. */
const freeTops = (): BoardItem[] => tops(free());
export const nudge = (dx: number, dy: number): void => {
  if (!freeTops().length) return;
  shiftItems(freeTops(), dx, dy);
  commit();
};

function shift(by: Pt[], list: readonly BoardItem[]): void {
  change(list, (i, n) => shiftItems([i], ...by[n]));
}
export const alignPicked = (to: AlignTo): void => shift(align(freeTops().map(boxOf), to), freeTops());
export const distributePicked = (axis: "x" | "y"): void => shift(distribute(freeTops().map(boxOf), axis), freeTops());
/** In rows and columns: from left to right, then down, as they lie now. */
export function tidyPicked(some: readonly BoardItem[] = free()): void {
  const list = tops(some);
  const b = new Map(list.map((i) => [i, boxOf(i)]));
  const row = Math.max(1, ...[...b.values()].map((r) => r.b - r.t)) / 2;
  const mid = (i: BoardItem): number => Math.round((b.get(i)!.t + b.get(i)!.b) / 2 / row);
  const order = [...list].sort((p, q) => mid(p) - mid(q) || b.get(p)!.l - b.get(q)!.l);
  shift(tidy(order.map((i) => b.get(i)!)), order);
}

/** Turn structures to a side; the way they are turned in the plane goes. */
export const faceTo = (side: "front" | "back" | "left" | "right"): void =>
  change(free().filter((i) => i.kind === "organ"), (i) => {
    const o = i as OrganItem;
    o.yaw = { front: 0, back: Math.PI, left: Math.PI / 2, right: -Math.PI / 2 }[side];
    o.pitch = 0;
  });

/** Draw structures to one scale, as they are in the body: the largest keeps its size. */
export function sameScale(list: readonly BoardItem[] = free()): void {
  const organs = list.filter((i): i is OrganItem => i.kind === "organ" && !i.locked);
  if (organs.length < 2) return;
  const metres = (o: OrganItem): number => shape(o)?.reach ?? 0;
  const { scale } = organs.reduce((a, o) => (metres(o) > metres(a) ? o : a));
  change(organs, (i) => {
    const o = i as OrganItem;
    if (o.card) o.card = [(o.card[0] * scale) / o.scale, (o.card[1] * scale) / o.scale];
    o.scale = scale;
  });
}

/** Scale things about a place. */
export function grow(list: readonly { it: BoardItem; from: BoardItem }[], about: Pt, k: number): void {
  for (const { it, from } of list) {
    it.x = about[0] + (from.x - about[0]) * k;
    it.y = about[1] + (from.y - about[1]) * k;
    if (it.kind === "organ" && from.kind === "organ") {
      it.scale = from.scale * k;
      if (from.card) it.card = [from.card[0] * k, from.card[1] * k];
    }
    else if (it.kind === "text" && from.kind === "text") it.size = from.size * k;
    else if (it.kind === "frame" && from.kind === "frame") [it.w, it.h] = [from.w * k, from.h * k];
  }
}

// ---- parts ----

export interface Part {
  name: string;
  /** Structure it is, when it is just one. */
  concept: string | null;
  els: number[];
  /** Split-plan layer ID (e.g. "coronary", "wall") when derived from an anatomical split plan. */
  layerId?: string;
}

const MOST_PARTS = 80;

/** What a structure comes apart into: its layers, or the structures it is made of. */
export function partsOf(it: OrganItem): Part[] {
  const a = state.atlas;
  const s = shape(it);
  if (!a || !s || s.els.length < 2 || it.concept === "body" || it.concept.startsWith("layer:")) return [];
  const on = new Set(s.els);
  const plan = it.meshes ? null : planOf(a.findById(it.concept));
  const parts: Part[] = plan
    ? plan.layers.map((l) => ({
        name: state.split.nameOfLayer(l),
        concept: "concept" in l.label ? a.concepts[l.label.concept].id : null,
        els: l.els.filter((e) => on.has(e)),
        layerId: l.id,
      }))
    : [...Map.groupBy(s.els, (e) => a.conceptOf(e))].map(([ci, els]) => ({ name: nameOf(ci), concept: a.concepts[ci].id, els }));
  const some = parts.filter((p) => p.els.length);
  return some.length > 1 && some.length <= MOST_PARTS ? some : [];
}

/** Whether a part of a structure is shown, and switching it. */
export const partOn = (it: OrganItem, p: Part): boolean => p.els.some((e) => !it.off?.includes(state.atlas!.elements[e].k));
export function togglePart(it: OrganItem, p: Part): void {
  const keys = p.els.map((e) => state.atlas!.elements[e].k);
  const off = new Set(it.off);
  const hide = partOn(it, p);
  for (const k of keys) {
    if (hide) off.add(k);
    else off.delete(k);
  }
  if (off.size) it.off = [...off];
  else delete it.off;
  commit();
}

/**
 * Take a structure apart professionally: each visible part becomes a uniform frosted-glass card
 * inside a clearly named split frame, with anatomical data flows and textbook layer colours from
 * the split plan, plus full one-click collapse back to the original organ.
 */
export function takeApart(it: OrganItem): void {
  const s = shape(it);
  const a = state.atlas;
  const parts = partsOf(it).filter((p) => partOn(it, p));
  // Replacing 1 organ with `parts.length` cards + 1 split frame adds `parts.length` items net.
  if (!board.data || !s || !a || parts.length < 2 || !room(parts.length)) return;

  const plan = it.meshes ? null : planOf(a.findById(it.concept));
  const origin = structuredClone(it);
  const organLabel = itemName(it);

  // Uniform, readable card size scaled gently with the source organ.
  const origBox = boxOf(it);
  const origSpan = Math.max(origBox.r - origBox.l, origBox.b - origBox.t);
  const k = Math.max(0.75, Math.min(1.25, origSpan / 220));
  const cardW = Math.round(176 * k);
  const cardH = Math.round(160 * k);
  const innerPad = Math.round(20 * k);

  const made: OrganItem[] = parts.map((p) => {
    const meshes = p.els.map((e) => a.elements[e].k).filter((key) => !it.off?.includes(key));
    const o: OrganItem = {
      ...structuredClone(it),
      id: newId(),
      name: p.layerId || p.concept ? "" : p.name,
      concept: p.concept ?? it.concept,
      meshes,
      roll: 0,
      hidden: false,
      locked: false,
      card: [cardW, cardH],
      ...(plan ? { splitSource: it.concept } : {}),
      ...(p.layerId ? { splitLayer: p.layerId } : {}),
    };
    delete o.off;
    delete o.frame;
    const ps = shape(o);
    if (ps) {
      const pb = boxFrom(ps, { scale: 1, yaw: o.yaw, pitch: o.pitch });
      const pw = Math.max(1e-6, 2 * Math.max(-pb.l, pb.r, 0));
      const ph = Math.max(1e-6, 2 * Math.max(-pb.t, pb.b, 0));
      o.scale = Math.min((cardW - 2 * innerPad) / pw, (cardH - 2 * innerPad) / ph);
    }
    return o;
  });

  // Collect anatomical data flows between the visible split layers (matching Split mode).
  interface PendingFlow extends SplitLayoutLink {
    color: string;
  }
  const pendingFlows: PendingFlow[] = [];
  if (plan?.links.length) {
    const idxByLayerId = new Map<string, number>();
    parts.forEach((p, idx) => {
      if (p.layerId) idxByLayerId.set(p.layerId, idx);
    });
    for (const link of plan.links) {
      const fromLayer = plan.layers[link.from];
      const toLayer = plan.layers[link.to];
      if (!fromLayer || !toLayer) continue;
      const fromIdx = idxByLayerId.get(fromLayer.id);
      const toIdx = idxByLayerId.get(toLayer.id);
      if (fromIdx === undefined || toIdx === undefined || fromIdx === toIdx) continue;
      pendingFlows.push({
        from: fromIdx,
        to: toIdx,
        label: link.text[state.locale],
        color: LINK_COLOR[link.kind],
      });
    }
  }

  const layout = layoutSplitDiagram(made.length, pendingFlows, cardW, cardH);
  const fw = layout.frame.r - layout.frame.l;
  const fh = layout.frame.b - layout.frame.t;

  // Place the split frame at the organ's centre if clear, otherwise in the nearest non-overlapping open spot.
  const otherBoxes = board.data.items.filter((x) => !x.hidden && x.id !== it.id && x.id !== it.frame).map(boxOf);
  const [fx, fy] = freePlace([it.x, it.y], fw, fh, otherBoxes, 40);

  const frameName = freeName(tr("board.splitFrame", { name: organLabel }), boardFrames().map((f) => f.name));
  const frame: FrameItem = {
    id: newId(),
    kind: "frame",
    name: frameName,
    x: fx,
    y: fy,
    w: fw,
    h: fh,
    roll: 0,
    alpha: 1,
    color: null,
    hidden: false,
    locked: false,
    split: {
      organ: origin,
      ...(plan ? { order: plan.order } : {}),
    },
  };

  made.forEach((o, i) => {
    o.x = fx + layout.centers[i][0];
    o.y = fy + layout.centers[i][1];
    o.frame = frame.id;
  });

  // Move any labels/notes from the original organ onto the matching subpart card.
  for (const m of pageMarks()) {
    if (m.item === it.id) m.item = made.find((o) => o.meshes?.includes(m.mesh))?.id ?? made[0].id;
  }

  // Replace the original organ with the split frame (layered under cards) + all subpart cards.
  const at = board.data.items.indexOf(it);
  if (at >= 0) board.data.items.splice(at, 1);
  const frameSlot = board.data.items.findLastIndex((i) => i.kind === "frame") + 1;
  board.data.items.splice(frameSlot, 0, frame);
  board.data.items.push(...made);

  // Preserve external flows attached to the organ by retargeting them to the split frame,
  // then add the anatomical data flows between the split cards.
  const existingFlows = retargetFlowsForSplit(board.data.flows ?? [], it.id, frame.id);
  const flowBudget = Math.max(0, MAX_FLOWS - existingFlows.length);
  const newFlows: FlowConnector[] = [];
  pendingFlows.slice(0, flowBudget).forEach((spec, idx) => {
    const ports = layout.ports[idx] ?? {};
    newFlows.push(
      makeFlow(newId(), made[spec.from].id, made[spec.to].id, {
        ...(ports.fromPort ? { fromPort: ports.fromPort } : {}),
        ...(ports.toPort ? { toPort: ports.toPort } : {}),
        label: spec.label,
        color: spec.color,
        route: "curved",
        style: "animated",
        arrow: "end",
        width: 2,
      }),
    );
  });
  const allFlows = [...existingFlows, ...newFlows];
  if (allFlows.length) board.data.flows = allFlows;
  else delete board.data.flows;

  pick([frame.id]);
  commit();

  // Smoothly frame the newly expanded breakdown if it reaches beyond the current viewport.
  const [sw, sh] = stageSize();
  const [l, t] = toStage([fx - fw / 2, fy - fh / 2]);
  const [r, b] = toStage([fx + fw / 2, fy + fh / 2]);
  if (l < 24 || t < 56 || r > sw - 24 || b > sh - 24) fitBoard([frame]);

  const msg = newFlows.length
    ? tr("board.apartFlows", { name: organLabel, n: made.length, f: newFlows.length })
    : tr("board.apartFrame", { name: organLabel, n: made.length });
  toastDone(msg, { label: tr("board.collapse"), run: () => collapseSplitFrame(frame.id) });
}

/** Collapse a split frame and its subpart cards back into the original organ, keeping external flows & marks. */
export function collapseSplitFrame(frameId: string): boolean {
  if (!board.data) return false;
  const frame = itemById(frameId);
  if (frame?.kind !== "frame" || !frame.split || frame.locked) return false;

  const members = membersOf(items(), frame.id);
  const removedIds = new Set<string>([frame.id, ...members.map((m) => m.id)]);

  const restored = structuredClone(frame.split.organ);
  if (itemById(restored.id) && !removedIds.has(restored.id)) restored.id = newId();
  restored.x = frame.x;
  restored.y = frame.y;
  restored.hidden = frame.hidden;
  restored.locked = false;
  delete restored.frame;

  for (const m of pageMarks()) {
    if (m.item && removedIds.has(m.item)) m.item = restored.id;
  }

  board.data.items = board.data.items.filter((i) => !removedIds.has(i.id));
  board.data.items.push(restored);
  settle([restored]);

  if (board.data.flows?.length) {
    const kept = retargetFlowsForCollapse(board.data.flows, removedIds, restored.id);
    if (kept.length) board.data.flows = kept;
    else delete board.data.flows;
    if (board.pickedFlow && !kept.some((fl) => fl.id === board.pickedFlow)) board.pickedFlow = null;
  }

  pick([restored.id]);
  commit();

  // Bring the restored organ comfortably into sight if the user had zoomed far out for the split frame.
  const [sw, sh] = stageSize();
  const rb = boxOf(restored);
  const [l, t] = toStage([rb.l, rb.t]);
  const [r, b] = toStage([rb.r, rb.b]);
  if (l < 12 || t < 12 || r > sw - 12 || b > sh - 12 || Math.max(r - l, b - t) < 48) {
    fitBoard([restored]);
  }

  toastDone(tr("board.collapsed", { name: itemName(restored) }));
  return true;
}

// ---- drawing over the picture ----

/** After every picture: the names, words and frames follow. */
export function syncBoard(): void {
  syncBodyBar();
  syncInBody();
  if (!board.on) return;
  drawOverlay();
  if (board.busy) refreshBoardProps();
}

/** The pages are being presented: turning and moving things is only for the audience. */
export const lookOnly = (): boolean => presenting;
