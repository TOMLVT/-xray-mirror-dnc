/**
 * Frames on the model page: panels that gather cards of structures, as frames do in Figma. One is drawn with the
 * frame tool or put round what is picked (Ctrl+G); cards are dragged in and out of it, and go along with it.
 */

import { $, el } from "../app/dom";
import { state, tr } from "../app/state";
import { board } from "../board/board";
import { type FlowConnector, makeFlow, MAX_FLOWS } from "../board/flowModel";
import type { Rect, SplitOrder } from "../board/model";
import { union } from "../board/model";
import { layoutSplitDiagram, retargetFlowsForCollapse, retargetFlowsForSplit, type SplitLayoutLink } from "../board/splitLayout";
import { presenting } from "../practice/controller";
import { icon } from "../practice/icons";
import { freeName, newId } from "../practice/model";
import { stageMenu } from "../practice/workspace";
import { LINK_COLOR } from "../split/links";
import { inlineEdit } from "../ui/inlineEdit";
import { showInspector } from "../ui/inspector";
import { applyVisibility, ensureVisible } from "../ui/layers";
import { toast, toastDone } from "../ui/toast";
import { markTree } from "../ui/tree";
import {
  cardMetres, cardRect, clearCloneSelection, cloneEls, cloneName, clonePos, commitClones, ensureCardsLayer, focusClone, moveCloneBy, pagePos, removeClones, type ResizeDir, resizeFrame,
  roomFor, selectClone, selectClones, selectedClone, selectedCloneId, selectedClones,
} from "./clones";
import { FRONT, frameRect, hugRect, MAX_CLONE_SCALE, MAX_CLONES, memberRect, MIN_CLONE_SCALE, onPlane, reframe, rotation, type StageClone, type StageFrame, tidyMembers, withNewIds } from "./cloneModel";
import { cameraBasis } from "./renderer";
import { clearSelection, paintMark, unmark, visibleBox } from "./selection";
import { planOf } from "./splitMode";
import { stageFlowDropTarget } from "./stageFlows";
import { frameById, membersOf, picked, setStage, stageClones, stageFlows, stageFrames, toPage, toWorld, wayOnPage } from "./stagePage";

/** Room between a frame and its cards, and between the cards, in pixels as seen when it is made. */
const PAD = 20;
const GAP = 16;
/** The least a frame can be pulled to, and what a mere click with the tool makes. */
const MIN_PX = 60;
const CLICK_SIZE = [360, 260] as const;

const scaleAt = (f: StageFrame): number => state.renderer.worldPerPixel(toWorld(f.pos));

// ---- on the screen ----

interface FrameDom {
  root: HTMLDivElement;
  title: HTMLElement;
  ic: HTMLElement;
  note: HTMLElement;
  collapseBtn: HTMLButtonElement;
  dim: HTMLElement;
  rect: Rect | null;
}
const doms = new Map<string, FrameDom>();
let hoveredFrameId: string | null = null;
let dropFrameId: string | null = null;

export const frameScreenRect = (id: string): Rect | null => doms.get(id)?.rect ?? null;
export const hoveredFrame = (): string | null => hoveredFrameId;
export function setHoverFrame(id: string | null): void {
  if (hoveredFrameId === id) return;
  hoveredFrameId = id;
  for (const [fid, d] of doms) d.root.classList.toggle("hover", fid === id);
  state.renderer?.requestRender();
}

/** Light up the frame that what is being dragged would go into. */
export function setDropFrame(id: string | null): void {
  dropFrameId = id;
  const flowTarget = stageFlowDropTarget();
  for (const [fid, d] of doms) d.root.classList.toggle("drop", fid === id || fid === flowTarget);
}

function makeDom(id: string): FrameDom {
  const root = el("div", { class: "stage-frame" });
  const ic = el("i", { class: "stage-frame-ic", html: icon("apart") });
  const title = el("span", { class: "stage-frame-name" });
  const note = el("span", { class: "stage-frame-note" });
  const collapseBtn = el("button", {
    type: "button",
    class: "stage-frame-collapse",
    tabindex: "-1",
    html: icon("collapse"),
  }) as HTMLButtonElement;
  collapseBtn.append(el("span"));
  collapseBtn.addEventListener("pointerdown", (e) => e.stopPropagation());
  collapseBtn.addEventListener("dblclick", (e) => e.stopPropagation());
  collapseBtn.addEventListener("click", (e) => {
    e.stopPropagation();
    collapseStageSplitFrame(id);
  });
  const head = el("div", { class: "stage-frame-head" }, [ic, title, note, collapseBtn]);
  bindHead(head, title, id);
  const { frame, dim } = resizeFrame((h, dir) => bindResize(h, id, dir));
  root.append(head, frame);
  ensureCardsLayer().prepend(root); // under the cards
  return { root, title, ic, note, collapseBtn, dim, rect: null };
}

/** Where a frame is on the stage, in CSS pixels; null behind the camera. */
function screenRect(f: StageFrame): Rect | null {
  const mid = state.renderer.project(toWorld(f.pos));
  if (!mid) return null;
  const s = scaleAt(f);
  const [w, h] = [f.size[0] / s / 2, f.size[1] / s / 2];
  return { l: mid[0] - w, t: mid[1] - h, r: mid[0] + w, b: mid[1] + h };
}
export const framePanels = (): { x: number; y: number; w: number; h: number }[] =>
  stageFrames().map(screenRect).filter((r): r is Rect => r !== null).map((r) => ({ x: r.l, y: r.t, w: r.r - r.l, h: r.b - r.t }));

/** The frames follow the picture; called after every one, before the cards. */
export function syncFrames(): void {
  const on = state.atlas && state.mode === "explore" && !board.on && !board.inBody && !state.split.open;
  const list = on ? stageFrames() : [];
  const live = new Set(list.map((f) => f.id));
  for (const [id, d] of doms) {
    if (live.has(id)) continue;
    d.root.remove();
    doms.delete(id);
  }
  if (on && picked.frame && !live.has(picked.frame)) picked.frame = null;
  if (on) for (const id of picked.clones) if (!stageClones().some((c) => c.id === id)) picked.clones.delete(id);
  list.forEach((f, n) => {
    let d = doms.get(f.id);
    if (!d) doms.set(f.id, (d = makeDom(f.id)));
    d.rect = screenRect(f);
    d.root.hidden = !d.rect;
    if (!d.rect) return;
    const [w, h] = [d.rect.r - d.rect.l, d.rect.b - d.rect.t];
    d.root.style.transform = `translate(${d.rect.l.toFixed(1)}px, ${d.rect.t.toFixed(1)}px)`;
    d.root.style.width = `${w.toFixed(1)}px`;
    d.root.style.height = `${h.toFixed(1)}px`;
    d.root.style.zIndex = String(n - list.length); // the later over the earlier, all under the cards
    const isSplit = Boolean(f.split);
    d.root.classList.toggle("on", picked.frame === f.id);
    d.root.classList.toggle("hover", hoveredFrameId === f.id);
    d.root.classList.toggle("drop", dropFrameId === f.id || stageFlowDropTarget() === f.id);
    d.root.classList.toggle("split-frame", isSplit);
    if (d.title.textContent !== f.name) d.title.textContent = d.title.title = f.name;
    d.ic.hidden = !isSplit;
    d.note.hidden = !isSplit;
    d.collapseBtn.hidden = !isSplit || presenting;
    if (isSplit) {
      const stats = stageSplitFrameStats(f);
      const noteText =
        stats.flows > 0
          ? tr("board.splitFrameNoteFlows", { n: stats.parts, f: stats.flows })
          : tr("board.splitFrameNote", { n: stats.parts });
      if (d.note.textContent !== noteText) d.note.textContent = noteText;
      const tipParts = [tr("board.splitOrigin", { name: stats.originName })];
      if (stats.order) tipParts.push(tr(`split.order.${stats.order}` as never));
      const tip = tipParts.join(" · ");
      if (d.note.title !== tip) d.note.title = tip;
      const collapseLabel = tr("board.collapse");
      const collapseTip = tr("board.collapseTo", { name: stats.originName });
      const btnSpan = d.collapseBtn.querySelector("span")!;
      if (btnSpan.textContent !== collapseLabel) btnSpan.textContent = collapseLabel;
      if (d.collapseBtn.title !== collapseTip) {
        d.collapseBtn.title = collapseTip;
        d.collapseBtn.setAttribute("aria-label", collapseTip);
      }
    }
    const size = `${Math.round(w)} × ${Math.round(h)}`;
    if (d.dim.textContent !== size) d.dim.textContent = size;
  });
}

/** The topmost frame at a place on the page. */
export function frameAtScreen(clientX: number, clientY: number): StageFrame | null {
  const b = state.renderer.canvas.getBoundingClientRect();
  const [x, y] = [clientX - b.left, clientY - b.top];
  return stageFrames().findLast((f) => {
    const r = doms.get(f.id)?.rect;
    return r && x >= r.l && x <= r.r && y >= r.t && y <= r.b;
  }) ?? null;
}

// ---- picking and moving ----

export const selectedFrame = (): StageFrame | undefined => frameById(picked.frame);

export function selectFrame(id: string): void {
  if (picked.frame === id) return;
  const f = frameById(id);
  if (f?.split && state.atlas) {
    clearCloneSelection();
    picked.frame = id;
    const ci = state.atlas.findById(f.split.clone.concept);
    if (ci >= 0) {
      state.selection = ci;
      state.focused = false;
      const els = cloneEls(f.split.clone);
      if (els.some((e) => !state.renderer.visible[e])) {
        ensureVisible(els);
        applyVisibility();
      }
      paintMark(true);
      markTree();
      showInspector();
      return;
    }
  }
  // What is marked in the body is let go, as when a non-split frame is picked.
  if (state.isolateSnap) unmark();
  else if (state.selection >= 0) clearSelection();
  clearCloneSelection();
  picked.frame = id;
  state.renderer.requestRender();
}

export function moveFrameBy(id: string, dx: number, dy: number): void {
  const f = frameById(id);
  if (!f) return;
  const d = wayOnPage(state.renderer.screenDeltaToWorld(dx, dy, toWorld(f.pos)));
  f.pos = [f.pos[0] + d[0], f.pos[1] + d[1], f.pos[2] + d[2]];
  state.renderer.requestRender();
}

/** Drag from here until the button is let go. `end` is told whether it moved at all. */
function track(e: PointerEvent, on: HTMLElement, move: (dx: number, dy: number, ev: PointerEvent) => void, end: (moved: boolean) => void): void {
  let moved = false;
  on.setPointerCapture(e.pointerId);
  const go = (ev: PointerEvent): void => {
    if (ev.pointerId !== e.pointerId) return;
    const [dx, dy] = [ev.clientX - e.clientX, ev.clientY - e.clientY];
    if (!moved && Math.hypot(dx, dy) < 3) return;
    moved = true;
    move(dx, dy, ev);
  };
  const stop = (ev: PointerEvent): void => {
    if (ev.pointerId !== e.pointerId) return;
    on.removeEventListener("pointermove", go);
    on.removeEventListener("pointerup", stop);
    on.removeEventListener("pointercancel", stop);
    end(moved);
  };
  on.addEventListener("pointermove", go);
  on.addEventListener("pointerup", stop);
  on.addEventListener("pointercancel", stop);
}

/** The name over a frame: a handle to move it by; twice pressed, it is renamed. */
function bindHead(head: HTMLElement, title: HTMLElement, id: string): void {
  head.addEventListener("pointerdown", (e) => {
    if (e.button !== 0 || presenting) return;
    e.stopPropagation();
    selectFrame(id);
    let [px, py] = [0, 0];
    track(
      e,
      head,
      (dx, dy) => {
        moveFrameBy(id, dx - px, dy - py);
        [px, py] = [dx, dy];
      },
      (moved) => moved && commitClones(),
    );
  });
  head.addEventListener("dblclick", () => !presenting && editName(id, title));
  head.addEventListener("contextmenu", (e) => {
    e.preventDefault();
    stageMenu({ kind: "frame", id }, { x: e.clientX, y: e.clientY });
  });
}

function editName(id: string, title: HTMLElement): void {
  const f = frameById(id);
  if (!f) return;
  inlineEdit(title, f.name, (text) => {
    const name = text.replace(/\s+/g, " ").trim().slice(0, 200);
    if (!name || name === f.name) return;
    f.name = name;
    commitClones();
  }, tr("frame.rename"));
}
export function renameFrame(id: string): void {
  const d = doms.get(id);
  if (d) editName(id, d.title);
}

/** Pull an edge or a corner; the cards stay where they are. Alt pulls the opposite side along. */
function bindResize(handle: HTMLElement, id: string, dir: ResizeDir): void {
  handle.addEventListener("pointerdown", (e) => {
    const f = frameById(id);
    if (e.button !== 0 || !f || presenting) return;
    e.preventDefault();
    e.stopPropagation();
    const s = scaleAt(f);
    const from = frameRect(f);
    const least = Math.min(MIN_PX * s, ...f.size);
    // How far the middle has gone since the start: `reframe` measures from the middle as it is.
    let [mx, my] = [0, 0];
    track(
      e,
      handle,
      (dx, dy, ev) => {
        const r = { ...from };
        const [x, y] = [dx * s, dy * s];
        const both = ev.altKey;
        if (dir.includes("w")) r.l = Math.min(r.l + x, both ? -least / 2 : r.r - least);
        if (dir.includes("e")) r.r = Math.max(r.r + x, both ? least / 2 : r.l + least);
        if (dir.includes("n")) r.t = Math.min(r.t + y, both ? -least / 2 : r.b - least);
        if (dir.includes("s")) r.b = Math.max(r.b + y, both ? least / 2 : r.t + least);
        if (both) {
          if (dir.includes("w")) r.r = -r.l;
          else if (dir.includes("e")) r.l = -r.r;
          if (dir.includes("n")) r.b = -r.t;
          else if (dir.includes("s")) r.t = -r.b;
        }
        reframe(f, membersOf(id), { l: r.l - mx, t: r.t - my, r: r.r - mx, b: r.b - my }, FRONT);
        [mx, my] = [(r.l + r.r) / 2, (r.t + r.b) / 2];
        state.renderer.requestRender();
      },
      (moved) => moved && commitClones(),
    );
  });
}

// ---- gathering and letting go ----

function join(c: StageClone, f: StageFrame): void {
  c.cardSize ??= cardMetres(c); // from now on in proportion to the frame
  const pos = clonePos(c);
  const s = scaleAt(f);
  const p = state.renderer.project(pos);
  const q = state.renderer.project(toWorld(f.pos));
  c.pos = [...pagePos(c)];
  c.frame = f.id;
  c.at = p && q ? [(p[0] - q[0]) * s, (p[1] - q[1]) * s] : [0, 0];
}

function leave(c: StageClone): void {
  c.pos = [...pagePos(c)];
  delete c.frame;
  delete c.at;
}

/** Make a frame larger, if it must be, to go round all of its cards. */
function growRound(f: StageFrame): void {
  const members = membersOf(f.id);
  const hug = hugRect(members, (PAD / 2) * scaleAt(f));
  if (hug) reframe(f, members, union([frameRect(f), hug])!, FRONT);
}

/** Cards have been let go of at a place: they go into the frame there, or out of the one they were in. */
export function dropInFrame(cards: readonly StageClone[], clientX: number, clientY: number): void {
  const f = frameAtScreen(clientX, clientY);
  setDropFrame(null);
  for (const c of cards) {
    if (f && c.frame !== f.id) join(c, f);
    else if (!f && c.frame) leave(c);
  }
  if (f) growRound(f);
}

const nextName = (): string => freeName(tr("frame.nameN", { n: stageFrames().length + 1 }), stageFrames().map((f) => f.name));

/** A frame over a part of the stage, with these cards in it. It lies as deep in the picture as they do. */
function frameOver(r: Rect, cards: readonly StageClone[], name = nextName()): StageFrame {
  const [x, y] = [(r.l + r.r) / 2, (r.t + r.b) / 2];
  const ref = cards.length ? clonePos(cards[0]) : null;
  const p = ref && state.renderer.project(ref);
  const b = state.renderer.canvas.getBoundingClientRect();
  let pos = state.renderer.screenToFocalWorld(b.left + x, b.top + y);
  if (ref && p) {
    const d = state.renderer.screenDeltaToWorld(x - p[0], y - p[1], ref);
    pos = [ref[0] + d[0], ref[1] + d[1], ref[2] + d[2]];
  }
  const s = state.renderer.worldPerPixel(pos);
  const f: StageFrame = { id: newId(), name, pos: toPage(pos), size: [(r.r - r.l) * s, (r.b - r.t) * s] };
  setStage(stageClones(), [...stageFrames(), f]);
  for (const c of cards) join(c, f);
  return f;
}

/** A frame has been drawn, between two places on the page: the cards whose middle it covers are gathered in it. */
export function drawFrame(from: { x: number; y: number }, to: { x: number; y: number }): void {
  const b = state.renderer.canvas.getBoundingClientRect();
  let r: Rect = {
    l: Math.min(from.x, to.x) - b.left, t: Math.min(from.y, to.y) - b.top, r: Math.max(from.x, to.x) - b.left, b: Math.max(from.y, to.y) - b.top,
  };
  if (r.r - r.l < 12 || r.b - r.t < 12) {
    const [w, h] = CLICK_SIZE;
    r = { l: r.l - w / 2, t: r.t - h / 2, r: r.l + w / 2, b: r.t + h / 2 };
  }
  const inside = stageClones().filter((c) => {
    const k = cardRect(c.id);
    if (!k) return false;
    const [x, y] = [(k.l + k.r) / 2, (k.t + k.b) / 2];
    return x > r.l && x < r.r && y > r.t && y < r.b;
  });
  const f = frameOver(r, inside);
  growRound(f);
  selectFrame(f.id);
  commitClones();
}

/** Put a frame round the cards that are picked. */
export function groupPicked(): void {
  const cards = selectedClones();
  const all = union(cards.map((c) => cardRect(c.id)).filter((r): r is Rect => r !== null));
  if (!all) {
    toast(tr("frame.pickFirst"));
    return;
  }
  const left = new Set(cards.map((c) => c.frame));
  const f = frameOver({ l: all.l - PAD, t: all.t - PAD, r: all.r + PAD, b: all.b + PAD }, cards);
  // A frame that has given all of its cards to the new one has done its work.
  setStage(stageClones(), stageFrames().filter((x) => !left.has(x.id) || membersOf(x.id).length > 0));
  selectFrame(f.id);
  commitClones();
}

/** Take a frame away; its cards stay where they are, and are picked. */
export function ungroupFrame(id: string): void {
  const cards = membersOf(id);
  cards.forEach(leave);
  setStage(stageClones(), stageFrames().filter((f) => f.id !== id));
  clearCloneSelection();
  if (cards.length) selectClones(cards.map((c) => c.id));
  commitClones();
}
/** The frame that is picked, or those of the cards that are. */
export function ungroupPicked(): void {
  const ids = picked.frame ? [picked.frame] : [...new Set(selectedClones().map((c) => c.frame))].filter((x): x is string => Boolean(x));
  ids.forEach(ungroupFrame);
}
/** Take cards out of their frame, to beside it. */
export function takeOut(cards: readonly StageClone[]): void {
  for (const c of cards) {
    const f = frameById(c.frame);
    if (!f) continue;
    const s = scaleAt(f);
    const r = memberRect(c);
    c.at = [f.size[0] / 2 + GAP * s + (r.r - r.l) / 2, c.at![1]];
    leave(c);
  }
  commitClones();
}

export function tidyFrame(id: string): void {
  const f = frameById(id);
  if (!f) return;
  const members = membersOf(f.id);
  if (!members.length) return;
  const idxById = new Map(members.map((c, i) => [c.id, i]));
  const internal = stageFlows().filter((fl) => idxById.has(fl.from) && idxById.has(fl.to));
  if (f.split || internal.length > 0) {
    const s = scaleAt(f);
    const rects = members.map((c) => {
      c.cardSize ??= cardMetres(c);
      return memberRect(c);
    });
    const maxWpx = Math.max(80, ...rects.map((r) => (r.r - r.l) / s));
    const maxHpx = Math.max(80, ...rects.map((r) => (r.b - r.t) / s));
    const specs: SplitLayoutLink[] = internal.map((fl) => ({
      from: idxById.get(fl.from)!,
      to: idxById.get(fl.to)!,
      label: fl.label,
    }));
    const layout = layoutSplitDiagram(members.length, specs, maxWpx, maxHpx);
    members.forEach((c, i) => {
      c.at = [layout.centers[i][0] * s, layout.centers[i][1] * s];
    });
    internal.forEach((fl, i) => {
      const ports = layout.ports[i] ?? {};
      if (ports.fromPort) fl.fromPort = ports.fromPort;
      else delete fl.fromPort;
      if (ports.toPort) fl.toPort = ports.toPort;
      else delete fl.toPort;
    });
    f.size = [(layout.frame.r - layout.frame.l) * s, (layout.frame.b - layout.frame.t) * s];
    commitClones();
    return;
  }
  layRows(f);
  commitClones();
}
function layRows(f: StageFrame): void {
  const members = membersOf(f.id);
  const s = scaleAt(f);
  tidyMembers(members, GAP * s);
  const r = hugRect(members, PAD * s);
  if (r) reframe(f, members, r, FRONT);
}

/** The enclosing split frame if `c` is a member of one. */
export function stageSplitFrameOf(c: StageClone): StageFrame | null {
  const f = frameById(c.frame);
  return f?.split ? f : null;
}

/** Part & internal-flow counts for a split frame on the 3D stage. */
export function stageSplitFrameStats(f: StageFrame): { parts: number; flows: number; originName: string; order?: SplitOrder } {
  const members = membersOf(f.id);
  const memberIds = new Set(members.map((m) => m.id));
  const internalFlows = stageFlows().filter((fl) => memberIds.has(fl.from) && memberIds.has(fl.to)).length;
  return {
    parts: members.length,
    flows: internalFlows,
    originName: f.split ? cloneName(f.split.clone) : f.name,
    order: f.split?.order,
  };
}

export interface StageSplitPart {
  name: string;
  concept: string;
  els: number[];
  layerId?: string;
}

/** The structures one is made of; one that is made of a single other is looked into further. */
export function splitParts(concept: string): number[] {
  const a = state.atlas;
  let ci = a?.findById(concept) ?? -1;
  if (!a || ci < 0) return [];
  for (let depth = 0; depth < 8; depth++) {
    const kids = [...new Set(a.children(ci, "partof"))].filter((k) => a.concepts[k].el.length);
    if (kids.length !== 1) return kids;
    [ci] = kids;
  }
  return [];
}

/** Anatomical parts a stage card can split into: curated split-plan layers first, falling back to part-of children or grouped meshes. */
export function stageSplitParts(c: StageClone): StageSplitPart[] {
  const a = state.atlas;
  if (!a) return [];
  const els = cloneEls(c);
  if (els.length < 2) return [];
  const on = new Set(els);
  const ci = a.findById(c.concept);
  const plan = !c.meshes && ci >= 0 ? planOf(ci) : null;
  let parts: StageSplitPart[];
  if (plan) {
    parts = plan.layers.map((l) => ({
      name: state.split.nameOfLayer(l),
      concept: "concept" in l.label ? a.concepts[l.label.concept].id : c.concept,
      els: l.els.filter((e) => on.has(e)),
      layerId: l.id,
    }));
  } else {
    const kids = !c.meshes ? splitParts(c.concept) : [];
    if (kids.length >= 2) {
      parts = kids.map((k) => ({
        name: cloneName({ ...c, concept: a.concepts[k].id, meshes: undefined, label: undefined, splitSource: undefined, splitLayer: undefined }),
        concept: a.concepts[k].id,
        els: a.concepts[k].el.filter((e) => on.has(e)),
      }));
    } else {
      parts = [...Map.groupBy(els, (e) => a.conceptOf(e))].map(([k, list]) => ({
        name: cloneName({ ...c, concept: a.concepts[k].id, meshes: undefined, label: undefined, splitSource: undefined, splitLayer: undefined }),
        concept: a.concepts[k].id,
        els: list,
      }));
    }
  }
  const nonEmpty = parts.filter((p) => p.els.length > 0);
  return nonEmpty.length >= 2 && nonEmpty.length <= MAX_CLONES ? nonEmpty : [];
}

/** Screen-plane [width, height] in metres of a raw bounding box rotated by (yaw, pitch, roll) at scale 1. */
function rotatedExtents(rawBox: readonly number[], yaw: number, pitch: number, roll = 0): [number, number] {
  const [r00, r01, r02, r10, r11, r12] = rotation(yaw, pitch, roll);
  const cx = (rawBox[0] + rawBox[3]) / 2;
  const cy = (rawBox[1] + rawBox[4]) / 2;
  const cz = (rawBox[2] + rawBox[5]) / 2;
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (let i = 0; i < 8; i++) {
    const dx = rawBox[i & 1 ? 3 : 0] - cx;
    const dy = rawBox[i & 2 ? 4 : 1] - cy;
    const dz = rawBox[i & 4 ? 5 : 2] - cz;
    const x = r00 * dx + r01 * dy + r02 * dz;
    const y = r10 * dx + r11 * dy + r12 * dz;
    minX = Math.min(minX, x);
    maxX = Math.max(maxX, x);
    minY = Math.min(minY, y);
    maxY = Math.max(maxY, y);
  }
  return [Math.max(1e-4, maxX - minX), Math.max(1e-4, maxY - minY)];
}

/** Screen-space horizontal bounds of the 3D body so a new split frame can open cleanly beside it. */
function bodyScreenSpan(): { l: number; r: number } {
  const b = visibleBox();
  const w = state.renderer.canvas.clientWidth;
  if (!b) return { l: w * 0.35, r: w * 0.65 };
  let minX = Infinity;
  let maxX = -Infinity;
  for (let i = 0; i < 8; i++) {
    const p = state.renderer.project([b[i & 1 ? 3 : 0], b[i & 2 ? 4 : 1], b[i & 4 ? 5 : 2]]);
    if (!p) continue;
    minX = Math.min(minX, p[0]);
    maxX = Math.max(maxX, p[0]);
  }
  if (minX > maxX) return { l: w * 0.35, r: w * 0.65 };
  return { l: Math.max(0, minX), r: Math.min(w, maxX) };
}

/**
 * Shared implementation for splitting either an existing stage card or a body-selected structure
 * into uniform frosted-glass cards inside a named split frame with anatomical data flows.
 */
function buildStageSplitFrame(
  c: StageClone,
  opts: { replacingExisting: boolean; origWpx: number; origHpx: number; sideHint?: -1 | 1; framePosOverride?: (frameWpx: number, s: number) => [number, number, number] },
): boolean {
  const a = state.atlas;
  if (!a) return false;
  const parts = stageSplitParts(c);
  const netNeeded = opts.replacingExisting ? parts.length - 1 : parts.length;
  if (parts.length < 2 || !roomFor(netNeeded)) return false;

  const ci = a.findById(c.concept);
  const plan = !c.meshes && ci >= 0 ? planOf(ci) : null;
  const origin: StageClone = structuredClone(c);
  origin.pos = [...pagePos(c)];
  delete origin.frame;
  delete origin.at;

  const organLabel = cloneName(c);
  const pos = pagePos(c);
  const s = state.renderer.worldPerPixel(clonePos(c));
  const origSpan = Math.max(opts.origWpx, opts.origHpx);
  const k = Math.max(0.75, Math.min(1.2, origSpan / 220));
  const cardWpx = Math.round(172 * k);
  const cardHpx = Math.round(156 * k);
  const innerPadPx = Math.round(20 * k);
  const cardWm = cardWpx * s;
  const cardHm = cardHpx * s;
  const innerPadM = innerPadPx * s;

  const made: StageClone[] = parts.map((p) => {
    const rawBox = a.bbox(p.els);
    let fitScale = c.scale;
    if (rawBox) {
      const [pw, ph] = rotatedExtents(rawBox, c.yaw, c.pitch, c.roll ?? 0);
      const fit = Math.min((cardWm - 2 * innerPadM) / pw, (cardHm - 2 * innerPadM) / ph);
      fitScale = Math.max(MIN_CLONE_SCALE, Math.min(MAX_CLONE_SCALE, Math.round(fit * 1000) / 1000));
    }
    const meshes = p.els.map((e) => a.elements[e].k);
    return {
      id: newId(),
      concept: p.concept,
      meshes,
      ...(!p.layerId && p.concept === c.concept ? { label: p.name } : {}),
      ...(plan ? { splitSource: c.concept } : {}),
      ...(p.layerId ? { splitLayer: p.layerId } : {}),
      pos: [...pos],
      yaw: c.yaw,
      pitch: c.pitch,
      ...(c.roll ? { roll: c.roll } : {}),
      scale: fitScale,
      cardSize: [cardWm, cardHm],
    };
  });

  // Collect anatomical data flows between visible split layers (identical to Split mode & blank board).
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

  const layout = layoutSplitDiagram(made.length, pendingFlows, cardWpx, cardHpx);
  const frameWpx = layout.frame.r - layout.frame.l;
  const frameHpx = layout.frame.b - layout.frame.t;
  const frameWm = frameWpx * s;
  const frameHm = frameHpx * s;

  const side = opts.sideHint ?? 1;
  const shiftX = (side * Math.max(0, frameWm - opts.origWpx * s)) / 2;
  const framePos = opts.framePosOverride ? opts.framePosOverride(frameWpx, s) : onPlane(pos, [shiftX, 0], FRONT);
  const frameName = freeName(tr("board.splitFrame", { name: organLabel }), stageFrames().map((x) => x.name));
  const f: StageFrame = {
    id: newId(),
    name: frameName,
    pos: framePos,
    size: [frameWm, frameHm],
    split: {
      clone: origin,
      ...(plan ? { order: plan.order } : {}),
    },
  };

  made.forEach((m, i) => {
    m.frame = f.id;
    m.at = [layout.centers[i][0] * s, layout.centers[i][1] * s];
  });

  // Retarget any external flows from the original card onto the split frame, then append internal anatomical flows.
  const existingFlows = opts.replacingExisting ? retargetFlowsForSplit(stageFlows(), c.id, f.id) : stageFlows();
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

  const baseClones = opts.replacingExisting ? stageClones().filter((x) => x.id !== c.id) : stageClones();
  const baseFrames = opts.replacingExisting
    ? stageFrames().filter((x) => x.id !== c.frame || membersOf(x.id).some((m) => m.id !== c.id))
    : stageFrames();
  setStage([...baseClones, ...made], [...baseFrames, f], [...existingFlows, ...newFlows]);
  selectFrame(f.id);
  commitClones();
  showWhole(f);

  const msg = newFlows.length
    ? tr("board.apartFlows", { name: organLabel, n: made.length, f: newFlows.length })
    : tr("board.apartFrame", { name: organLabel, n: made.length });
  toastDone(msg, { label: tr("board.collapse"), run: () => collapseStageSplitFrame(f.id) });
  return true;
}

/**
 * Take a detached 3D card apart professionally: each part becomes a uniform frosted-glass card
 * inside a clearly named split frame, with anatomical data flows and textbook colours from the
 * split plan, plus one-click collapse back to the original structure card.
 */
export function splitCard(c: StageClone): boolean {
  const r = cardRect(c.id);
  const origWpx = r ? r.r - r.l : 180;
  const origHpx = r ? r.b - r.t : 164;
  const sideHint: -1 | 1 = r && (r.l + r.r) / 2 < state.renderer.canvas.clientWidth / 2 ? -1 : 1;
  return buildStageSplitFrame(c, { replacingExisting: true, origWpx, origHpx, sideHint });
}

/** Split a structure selected on the 3D body directly into a named split frame beside the body. */
export function splitConceptIntoFrame(ci: number): boolean {
  const a = state.atlas;
  if (!a || ci < 0) return false;
  const concept = a.concepts[ci].id;
  const els = a.concepts[ci].el;
  const rawBox = els.length ? a.bbox(els) : null;
  if (!rawBox) return false;

  const canvasRect = state.renderer.canvas.getBoundingClientRect();
  const stageW = canvasRect.width;
  const stageH = canvasRect.height;
  const bodySpan = bodyScreenSpan();
  const leftSpace = bodySpan.l;
  const rightSpace = stageW - bodySpan.r;
  const side: -1 | 1 = leftSpace >= rightSpace ? -1 : 1;

  const organMid = [(rawBox[0] + rawBox[3]) / 2, (rawBox[1] + rawBox[4]) / 2, (rawBox[2] + rawBox[5]) / 2];
  const organPt = state.renderer.project(organMid);
  const anchorY = organPt ? Math.max(stageH * 0.24, Math.min(stageH * 0.72, organPt[1])) : stageH * 0.48;
  const initX = side < 0 ? Math.max(96, bodySpan.l - 120) : Math.min(stageW - 96, bodySpan.r + 120);
  const initWorld = state.renderer.screenToFocalWorld(canvasRect.left + initX, canvasRect.top + anchorY);
  const s = state.renderer.worldPerPixel(initWorld);
  const [pw, ph] = rotatedExtents(rawBox, 0, 0, 0);
  const longPx = Math.max(pw, ph) / Math.max(1e-6, s);
  const scale = Math.max(MIN_CLONE_SCALE, Math.min(MAX_CLONE_SCALE, Math.round((Math.max(110, Math.min(180, longPx)) / Math.max(1, longPx)) * 1000) / 1000));

  const virtualClone: StageClone = {
    id: newId(),
    concept,
    pos: toPage(initWorld),
    yaw: 0,
    pitch: 0,
    scale,
  };

  return buildStageSplitFrame(virtualClone, {
    replacingExisting: false,
    origWpx: 180,
    origHpx: 164,
    sideHint: side,
    framePosOverride: (frameWpx) => {
      const margin = 36;
      const cx = side < 0 ? bodySpan.l - margin - frameWpx / 2 : bodySpan.r + margin + frameWpx / 2;
      return toPage(state.renderer.screenToFocalWorld(canvasRect.left + cx, canvasRect.top + anchorY));
    },
  });
}

/**
 * Invoked by the Inspector "Tách lớp" button / L key on a 3D model practice page:
 * collapses an active split frame, splits the selected detached card in place, or splits the
 * body-selected organ into a split frame beside the body.
 */
export function splitActiveOnStage(): boolean {
  const activeFrame = frameById(picked.frame);
  if (activeFrame?.split) return collapseStageSplitFrame(activeFrame.id);
  const c = selectedClone();
  if (c && stageSplitParts(c).length > 1) return splitCard(c);
  if (state.selection >= 0) return splitConceptIntoFrame(state.selection);
  return false;
}

/** Collapse a split frame and its subpart cards back into the original 3D structure card, preserving external flows. */
export function collapseStageSplitFrame(frameId: string): boolean {
  const f = frameById(frameId);
  if (!f?.split) return false;
  const members = membersOf(f.id);
  const removedIds = new Set<string>([f.id, ...members.map((m) => m.id)]);

  const keptClones = stageClones().filter((c) => !removedIds.has(c.id));
  const keptFrames = stageFrames().filter((x) => x.id !== f.id);

  const restored: StageClone = structuredClone(f.split.clone);
  if (keptClones.some((c) => c.id === restored.id)) restored.id = newId();
  restored.pos = [...f.pos];
  delete restored.frame;
  delete restored.at;

  const keptFlows = retargetFlowsForCollapse(stageFlows(), removedIds, restored.id);
  setStage([...keptClones, restored], keptFrames, keptFlows);
  selectClone(restored.id);
  commitClones();

  // Bring the restored card cleanly into view if it is off-screen.
  const mid = state.renderer.project(toWorld(restored.pos));
  const { clientWidth: w, clientHeight: h } = state.renderer.canvas;
  if (!mid || mid[0] < 36 || mid[1] < 56 || mid[0] > w - 36 || mid[1] > h - 36) focusClone(restored.id);

  toastDone(tr("board.collapsed", { name: cloneName(restored) }));
  return true;
}

/** Bring a frame into view if it reaches beyond the edge. */
function showWhole(f: StageFrame): void {
  const r = screenRect(f);
  const { clientWidth: w, clientHeight: h } = state.renderer.canvas;
  if (!r || r.l < 0 || r.t < 0 || r.r > w || r.b > h) focusFrame(f.id);
}

// ---- what is picked, whatever it is ----

export const anyPicked = (): boolean => picked.clones.size > 0 || picked.frame !== null || picked.flow !== null;

/** Move the frame or all the cards that are picked. */
export function movePicked(dx: number, dy: number): void {
  if (picked.frame) moveFrameBy(picked.frame, dx, dy);
  for (const id of picked.clones) moveCloneBy(id, dx, dy);
}

/** A frame goes with everything in it. */
export function removeFrame(id: string): void {
  setStage(stageClones().filter((c) => c.frame !== id), stageFrames().filter((f) => f.id !== id));
  if (picked.frame === id) picked.frame = null;
  commitClones();
}
export function removePicked(): void {
  if (picked.flow) {
    setStage(stageClones(), stageFrames(), stageFlows().filter((f) => f.id !== picked.flow));
    picked.flow = null;
    commitClones();
    return;
  }
  if (picked.frame) removeFrame(picked.frame);
  else removeClones(new Set(picked.clones));
}

export function focusFrame(id: string): void {
  const f = frameById(id);
  if (!f) return;
  // It is flat and faces the viewer, so it can fill the view, below the toolbar.
  const { canvas, camera } = state.renderer;
  const [w, h] = [Math.max(1, canvas.clientWidth), Math.max(1, canvas.clientHeight)];
  const top = Math.min(h * 0.4, state.renderer.headroom() + 24); // its name is over it
  const s = Math.max(f.size[0] / Math.max(1, w - 64), f.size[1] / Math.max(1, h - top - 48)); // metres to a pixel
  state.renderer.animateTo({ ...camera, dist: (s * h) / (2 * Math.tan(camera.fov / 2)), target: onPlane(toWorld(f.pos), [0, (-(top - 48 / 2) / 2) * s], cameraBasis(camera.yaw, camera.pitch)) });
}
export function focusPicked(): void {
  if (picked.frame) focusFrame(picked.frame);
  else if (selectedCloneId()) focusClone(selectedCloneId()!);
}

/** A copied frame with its cards, or several cards. A single card has a clipboard of its own (see clones.ts). */
let copied: { source: string; clones: StageClone[]; frames: StageFrame[]; flows: FlowConnector[] } | null = null;
let copies = 0;
export const forgetCopied = (): void => void (copied = null);
export const canPasteSet = (): boolean => copied !== null && copied.source === state.loaded?.source.id;

/** The frame or the several cards that are picked, on their own; null when it is a single card or nothing. */
function takePicked(): { clones: StageClone[]; frames: StageFrame[]; flows: FlowConnector[] } | null {
  const f = selectedFrame();
  if (f) {
    const members = membersOf(f.id);
    const ids = new Set([f.id, ...members.map((c) => c.id)]);
    return structuredClone({ clones: members, frames: [f], flows: stageFlows().filter((fl) => ids.has(fl.from) && ids.has(fl.to)) });
  }
  const cards = selectedClones();
  if (cards.length < 2) return null;
  const ids = new Set(cards.map((c) => c.id));
  return {
    clones: cards.map((c) => {
      const { frame: _frame, at: _at, ...rest } = structuredClone(c);
      return { ...rest, pos: [...pagePos(c)] };
    }),
    frames: [],
    flows: structuredClone(stageFlows().filter((fl) => ids.has(fl.from) && ids.has(fl.to))),
  };
}

export function copySet(): boolean {
  const set = takePicked();
  if (!set || !state.loaded) return false;
  copied = { ...set, source: state.loaded.source.id };
  copies = 0;
  toastDone(tr("frame.copied", { name: set.frames[0]?.name ?? tr("frame.cards", { n: set.clones.length }) }));
  return true;
}

function putSet(set: { clones: StageClone[]; frames: StageFrame[]; flows: FlowConnector[] }, by: readonly number[]): void {
  if (!roomFor(set.clones.length)) return;
  const { clones, frames, flows } = withNewIds(set.clones, set.frames, newId, set.flows);
  for (const x of [...clones, ...frames]) x.pos = [x.pos[0] + by[0], x.pos[1] + by[1], x.pos[2] + by[2]];
  const names = stageFrames().map((f) => f.name);
  for (const f of frames) f.name = freeName(f.name, names);
  setStage([...stageClones(), ...clones], [...stageFrames(), ...frames], [...stageFlows(), ...flows]);
  if (frames.length) selectFrame(frames[0].id);
  else selectClones(clones.map((c) => c.id));
  commitClones();
}

export function pasteSet(at?: { x: number; y: number }): void {
  if (!copied || !canPasteSet()) return;
  const mid = copied.frames[0]?.pos ?? copied.clones[0].pos;
  copies++;
  if (at) {
    const to = state.renderer.screenToFocalWorld(at.x, at.y);
    const p = toPage(to);
    putSet(copied, [p[0] - mid[0], p[1] - mid[1], p[2] - mid[2]]);
  } else putSet(copied, wayOnPage(state.renderer.screenDeltaToWorld(28 * copies, 28 * copies, toWorld(mid))));
}

/** Copies to the right of what is picked. False when that is a single card or nothing. */
export function duplicateSet(): boolean {
  const set = takePicked();
  if (!set) return false;
  const all = union([doms.get(picked.frame ?? "")?.rect, ...[...picked.clones].map(cardRect)].filter((r): r is Rect => Boolean(r)));
  putSet(set, wayOnPage(state.renderer.screenDeltaToWorld(all ? all.r - all.l + PAD : 28, all ? 0 : 28, toWorld(set.frames[0]?.pos ?? set.clones[0].pos))));
  return true;
}

// ---- drawing one ----

let band: HTMLElement | null = null;
/** The outline that follows the pointer while a frame is being drawn; null puts it away. */
export function showBand(from: { x: number; y: number } | null, to = from): void {
  if (!from || !to) {
    band?.remove();
    band = null;
    return;
  }
  band ??= $("#stage").appendChild(el("div", { class: "stage-band" }));
  const b = $("#stage").getBoundingClientRect();
  band.style.left = `${Math.min(from.x, to.x) - b.left}px`;
  band.style.top = `${Math.min(from.y, to.y) - b.top}px`;
  band.style.width = `${Math.abs(to.x - from.x)}px`;
  band.style.height = `${Math.abs(to.y - from.y)}px`;
}
