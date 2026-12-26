/** Mouse, touch and pen on a board: picking, moving, scaling and turning things, as on a design canvas. */

import { noMenu } from "../app/dom";
import { state } from "../app/state";
import { noteOpen, placeOnBoard, selectedMark, selectMark } from "../practice/marks";
import { connecting, framing, panning, placing, setTool } from "../practice/tools";
import { bothNames } from "../ui/names";
import {
  addText, board, boxOf, boxOfAll, commit, duplicatePicked, fitBoard, grow, itemById, items, localBox, lookOnly, panBy, pick, pickedItems, repaint, setTurning, shape,
  stopGlide, toBoard, under, zoomBoard,
} from "./board";
import { findFlowSource, isEditingFlowLabel, isFlowDragging, startBoardFlowDrag } from "./flows";
import { drawBoardFrame, fitFrame, frameAt, settle } from "./frames";
import { boardMenu } from "./menu";
import { type BoardItem, fitOnCard, type FrameItem, frameBox, meets, normalDegrees, type OrganItem, type Pt, pullBox, pullFactor, type Rect, setFrameBox, snap, spin, tops, withMembers } from "./model";
import { aids, editText, inspectItem, itemAt, layer, renameOnBoard, showTip, typing } from "./overlay";
import { refreshBoardProps } from "./props";
import { boxFrom } from "./shape";

type Act =
  | { do: "pan" }
  | { do: "wait"; item: BoardItem | null; mesh: number; add: boolean } // pressed, not yet moved
  | { do: "move"; list: BoardItem[]; from: Map<string, Pt>; box: Rect; others: Rect[] }
  | { do: "draw"; at: Pt; tool: boolean }
  | { do: "reframe"; it: FrameItem; from: Rect; dir: string }
  | { do: "marquee"; at: Pt; before: Set<string> }
  | { do: "grow"; list: { it: BoardItem; from: BoardItem }[]; anchor: Pt; middle: Pt; corner: Pt }
  | { do: "stretch"; it: OrganItem; from: OrganItem; side: string }
  | { do: "spin"; list: { it: BoardItem; from: BoardItem }[]; middle: Pt; start: number }
  | { do: "orbit"; it: OrganItem };

/** The least a card is pulled down to. */
const LEAST_CARD = 40;
/** The least a frame is pulled down to, and drawn at without its tool, in pixels: less was a click. */
const LEAST_FRAME = 60;
const LEAST_DRAWN = 12;
const SLOP = 3;
const SNAP_REACH = 6;
const REST = 420;

let act: Act | null = null;
let start = { x: 0, y: 0, button: 0, touch: false, moved: false, named: false };
let last = { x: 0, y: 0 };
const pointers = new Map<number, { x: number; y: number }>();
let pinch: { dist: number; x: number; y: number } | null = null;
let lastTap = { t: 0, x: 0, y: 0, id: "" };

const pinchNow = (): NonNullable<typeof pinch> => {
  const [a, b] = [...pointers.values()];
  return { dist: Math.hypot(a.x - b.x, a.y - b.y), x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
};
const movable = (): BoardItem[] => pickedItems().filter((i) => !i.locked && !i.hidden);
const kept = (): { it: BoardItem; from: BoardItem }[] => withMembers(items(), movable()).map((it) => ({ it, from: structuredClone(it) }));

/** A handle of the frame was pressed. */
function handleAct(t: HTMLElement, at: Pt): Act | null {
  const list = kept();
  if (!list.length) return null;
  const one = movable().length === 1 ? movable()[0] : null;
  const pulled = t.closest<HTMLElement>("[data-edge], [data-grip]");
  if (one?.kind === "frame" && pulled) return { do: "reframe", it: one, from: frameBox(one), dir: pulled.dataset.edge ?? pulled.dataset.grip! };
  const all = boxOfAll(movable())!;
  const side = t.closest<HTMLElement>("[data-edge]")?.dataset.edge;
  if (side) return one?.kind === "organ" && one.card ? { do: "stretch", it: one, from: structuredClone(one), side } : null;
  if (t.closest("[data-orbit]") && one?.kind === "organ") return { do: "orbit", it: one };
  // Corners of the frame, on the board: that of one thing is turned as it is.
  const b = one ? localBox(one) : all;
  const place = (x: number, y: number): Pt => {
    if (!one) return [x, y];
    const [u, v] = spin([x, y], one.roll);
    return [one.x + u, one.y + v];
  };
  const middle = place((b.l + b.r) / 2, (b.t + b.b) / 2);
  const grip = t.closest<HTMLElement>("[data-grip]")?.dataset.grip;
  if (grip) {
    const [west, north] = [grip.includes("w"), grip.includes("n")];
    return { do: "grow", list, middle, corner: place(west ? b.l : b.r, north ? b.t : b.b), anchor: place(west ? b.r : b.l, north ? b.b : b.t) };
  }
  if (t.closest("[data-spin]")) return { do: "spin", list, middle, start: Math.atan2(at[1] - middle[1], at[0] - middle[0]) };
  return null;
}

function beginMove(alt: boolean): Act | null {
  if (alt) duplicatePicked(0, 0, false); // the copies are the ones that move
  const list = movable();
  const box = boxOfAll(list);
  if (!box) return null;
  const on = new Set(withMembers(items(), list));
  return { do: "move", list, from: new Map([...on].map((i) => [i.id, [i.x, i.y]])), box, others: items().filter((i) => !on.has(i) && !i.hidden).map(boxOf) };
}

/** Pressed and now moving: what it becomes. */
function firstMove(e: PointerEvent, w: Extract<Act, { do: "wait" }>): Act | null {
  const organ = w.item?.kind === "organ" && !w.item.locked && !w.item.card ? w.item : null; // cards are not turned
  if (lookOnly()) return organ ? { do: "orbit", it: organ } : { do: "pan" };
  if (start.button === 2) {
    if (!w.item) return { do: "draw", at: toBoard(start.x, start.y), tool: false };
    if (!organ) return { do: "pan" };
    if (!board.picked.has(organ.id)) pick([organ.id]);
    return { do: "orbit", it: organ };
  }
  if (!w.item || w.item.locked) {
    // As beside the body: empty space moves the picture. With Shift a frame is drawn, with Ctrl things are picked.
    if (e.ctrlKey || e.metaKey) return { do: "marquee", at: toBoard(start.x, start.y), before: e.shiftKey ? new Set(board.picked) : new Set() };
    return !w.item && e.shiftKey ? { do: "draw", at: toBoard(start.x, start.y), tool: false } : { do: "pan" };
  }
  if (organ && board.turning === organ.id) return { do: "orbit", it: organ };
  if (!board.picked.has(w.item.id)) pick(w.add ? [...board.picked, w.item.id] : [w.item.id]);
  return beginMove(e.altKey);
}

/** One edge of a card is pulled; the other one stays, or with Alt goes the other way. */
function stretch(a: Extract<Act, { do: "stretch" }>, at: Pt, both: boolean): void {
  const s = shape(a.from);
  if (!s) return;
  const b = localBox(a.from);
  const [w0, h0] = [b.r - b.l, b.b - b.t];
  const begun = toBoard(start.x, start.y);
  const lying = a.side === "w" || a.side === "e";
  const out = (lying ? at[0] - begun[0] : at[1] - begun[1]) * (a.side === "w" || a.side === "n" ? -1 : 1);
  const long = lying ? w0 : h0;
  const now = Math.max(Math.min(LEAST_CARD, long), long + out * (both ? 2 : 1));
  const [w, h] = lying ? [now, h0] : [w0, now];
  a.it.card = [w, h];
  a.it.scale = a.from.scale * fitOnCard(boxFrom(s, a.from), w, h);
  const go = both ? 0 : ((now - long) / 2) * (a.side === "w" || a.side === "n" ? -1 : 1);
  [a.it.x, a.it.y] = lying ? [a.from.x + go, a.from.y] : [a.from.x, a.from.y + go];
}

function carryOn(e: PointerEvent, a: Act): void {
  const [dx, dy] = [e.clientX - last.x, e.clientY - last.y];
  const at = toBoard(e.clientX, e.clientY);
  if (a.do === "pan") {
    panBy(dx, dy);
    return;
  }
  if (a.do === "draw") {
    aids.marquee = { l: Math.min(a.at[0], at[0]), t: Math.min(a.at[1], at[1]), r: Math.max(a.at[0], at[0]), b: Math.max(a.at[1], at[1]) };
    repaint();
    return;
  }
  if (a.do === "marquee") {
    const m = { l: Math.min(a.at[0], at[0]), t: Math.min(a.at[1], at[1]), r: Math.max(a.at[0], at[0]), b: Math.max(a.at[1], at[1]) };
    aids.marquee = m;
    // A frame only when the whole of it is covered: things in it can be picked too.
    const hit = items().filter((i) => {
      const b = boxOf(i);
      return !i.hidden && !i.locked && (i.kind === "frame" ? b.l >= m.l && b.r <= m.r && b.t >= m.t && b.b <= m.b : meets(b, m));
    });
    pick([...a.before, ...tops(hit).map((i) => i.id)]);
    repaint();
    return;
  }
  if (a.do === "move") {
    const from = toBoard(start.x, start.y);
    let [mx, my] = [at[0] - from[0], at[1] - from[1]];
    if (e.shiftKey) {
      if (Math.abs(mx) > Math.abs(my)) my = 0;
      else mx = 0;
    }
    aids.guides = [];
    if (!e.ctrlKey && !e.metaKey) {
      const { dx: sx, dy: sy, guides } = snap({ l: a.box.l + mx, r: a.box.r + mx, t: a.box.t + my, b: a.box.b + my }, a.others, SNAP_REACH / board.data!.view.zoom);
      if (!e.shiftKey) [mx, my] = [mx + sx, my + sy];
      if (!e.shiftKey) aids.guides = guides;
    }
    for (const it of items()) {
      const p = a.from.get(it.id);
      if (p) [it.x, it.y] = [p[0] + mx, p[1] + my];
    }
    aids.drop = a.list.some((i) => i.kind !== "frame") ? (frameAt(at)?.id ?? null) : null;
  } else if (a.do === "reframe") {
    const from = toBoard(start.x, start.y);
    const least = Math.min(LEAST_FRAME / board.data!.view.zoom, a.from.r - a.from.l, a.from.b - a.from.t);
    setFrameBox(a.it, pullBox(a.from, a.dir, at[0] - from[0], at[1] - from[1], e.altKey, least));
  } else if (a.do === "grow") {
    const about = e.altKey ? a.middle : a.anchor;
    const span = Math.hypot(a.corner[0] - about[0], a.corner[1] - about[1]);
    const k = Math.max(4 / span, pullFactor(about, a.corner, at));
    grow(a.list, about, k);
  } else if (a.do === "stretch") stretch(a, at, e.altKey);
  else if (a.do === "spin") {
    let turn = ((Math.atan2(at[1] - a.middle[1], at[0] - a.middle[0]) - a.start) * 180) / Math.PI;
    if (e.shiftKey) turn = Math.round(turn / 15) * 15;
    for (const { it, from } of a.list) {
      const [x, y] = spin([from.x - a.middle[0], from.y - a.middle[1]], turn);
      [it.x, it.y, it.roll] = [a.middle[0] + x, a.middle[1] + y, Math.round(normalDegrees(from.roll + turn) * 10) / 10];
    }
  } else if (a.do === "orbit") {
    // As the body turns under the pointer, also when the thing lies slanted.
    const [u, v] = spin([dx, dy], -a.it.roll);
    a.it.yaw = Math.atan2(Math.sin(a.it.yaw - u * 0.008), Math.cos(a.it.yaw - u * 0.008));
    a.it.pitch = Math.max(-Math.PI / 2, Math.min(Math.PI / 2, a.it.pitch + v * 0.008));
  }
  refreshBoardProps();
  repaint();
}

function finish(): void {
  const a = act;
  act = null;
  aids.marquee = null;
  aids.guides = [];
  aids.drop = null;
  layer().classList.remove("dragging");
  if (a?.do === "move" && start.moved && !lookOnly()) settle(tops(a.list), toBoard(last.x, last.y));
  if (a?.do === "draw") {
    board.busy = false;
    repaint();
    return;
  }
  if (!a || a.do === "pan" || a.do === "marquee" || a.do === "wait") {
    board.busy = false;
    repaint();
  } else if (lookOnly()) {
    board.busy = false;
    repaint();
  } else commit();
}

function click(e: PointerEvent, w: Extract<Act, { do: "wait" }>): void {
  const put = placing();
  if (put && !lookOnly()) {
    if (w.item?.kind === "organ") placeOnBoard(put, w.item, w.mesh, e.clientX, e.clientY);
    else if (put === "label" && (!w.item || w.item.kind === "frame")) {
      setTool("select");
      const t = addText(toBoard(e.clientX, e.clientY));
      if (t) editText(t.id);
    }
    return;
  }
  if (lookOnly()) return;
  const twice = performance.now() - lastTap.t < 360 && Math.hypot(e.clientX - lastTap.x, e.clientY - lastTap.y) < 12 && lastTap.id === (w.item?.id ?? "");
  lastTap = { t: twice ? 0 : performance.now(), x: e.clientX, y: e.clientY, id: w.item?.id ?? "" };
  if (noteOpen() || selectedMark()) selectMark(null);
  const it = w.item && !w.item.locked ? w.item : null;
  if (!it) {
    if (!w.add) pick([]);
  } else if (w.add) {
    if (board.picked.has(it.id)) pick([...board.picked].filter((id) => id !== it.id));
    else pick([...board.picked, it.id]);
  } else pick([it.id]);
  if (!twice) return;
  if (!it) fitBoard();
  else if (it.kind === "frame" && !start.named) fitFrame(it);
  else if (it.kind === "text") editText(it.id);
  else if (start.named) renameOnBoard(it.id);
  else if (it.kind === "organ" && it.card) inspectItem(it);
  else if (it.kind === "organ") setTurning(board.turning === it.id ? null : it.id);
}

// ---- hovering ----

let hoverTimer = 0;
let tipTimer = 0;
function hover(e: PointerEvent): void {
  clearTimeout(tipTimer);
  showTip(null);
  if (hoverTimer || e.pointerType === "touch") return;
  hoverTimer = window.setTimeout(() => {
    hoverTimer = 0;
    if (!board.on || act || isFlowDragging() || panning() || framing()) return;
    const { x, y } = last;
    const underEl = document.elementFromPoint(x, y) as HTMLElement | null;
    const portNode = underEl?.closest<HTMLElement>("[data-port-node]")?.dataset.portNode ?? null;
    const named = portNode ? null : itemAt(underEl);
    const hit = portNode || named ? null : under(x, y);
    const id = portNode ?? named ?? (hit && !hit.item.locked ? hit.item.id : null);
    if (id !== board.hover) {
      board.hover = id;
      repaint();
    }
    layer().classList.toggle("over", id !== null);
    layer().classList.toggle("over-frame", itemById(id)?.kind === "frame");
    if (!hit || hit.mesh < 0 || !state.atlas || !board.data?.names) return;
    const name = bothNames(state.atlas.conceptOf(hit.mesh));
    tipTimer = window.setTimeout(() => board.on && !act && showTip(name, x, y), REST);
  }, 40);
}
function unhover(): void {
  clearTimeout(hoverTimer);
  clearTimeout(tipTimer);
  hoverTimer = 0;
  showTip(null);
  if (board.hover === null) return;
  board.hover = null;
  repaint();
}

export function bindBoard(): void {
  const box = layer();
  box.addEventListener("contextmenu", (e) => e.preventDefault());
  box.addEventListener("pointerdown", (e) => {
    const t = e.target as HTMLElement;
    if (!board.on || t.closest(".bd-card button, .stage-frame-collapse, .inline-edit, .editing, .bd-port, .bd-flow-handle, .bd-flow-pill, .bd-flow-bar, .bd-flow-edit, .bd-flow-hit")) return;
    if (typing() || isEditingFlowLabel()) (document.activeElement as HTMLElement | null)?.blur();
    e.preventDefault(); // no text is marked, and no autoscroll
    box.focus({ preventScroll: true });
    if (e.button === 0 && connecting() && !lookOnly()) {
      const r = box.getBoundingClientRect();
      const src = findFlowSource(e.clientX - r.left, e.clientY - r.top);
      if (src) {
        startBoardFlowDrag(e, { kind: "new", fromId: src.item.id, fromPort: src.port, fromTool: true });
        return;
      }
    }
    box.setPointerCapture(e.pointerId);
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    stopGlide();
    unhover();
    last = { x: e.clientX, y: e.clientY };
    if (pointers.size === 2) {
      // A second finger: what the first one began is over, and both move the board.
      if (act) finish();
      pinch = pinchNow();
      return;
    }
    if (pointers.size > 2 || act) return;
    start = { ...last, button: e.button, touch: e.pointerType === "touch", moved: false, named: false };
    board.busy = true;
    if (e.button === 1 || (e.button === 0 && panning())) act = { do: "pan" };
    else if (e.button === 0 && framing() && !lookOnly()) act = { do: "draw", at: toBoard(e.clientX, e.clientY), tool: true };
    else if (e.button === 0 && !lookOnly() && !placing() && (act = handleAct(t, toBoard(e.clientX, e.clientY)))) {
      if (act.do === "orbit") start.moved = true;
    } else {
      const named = itemById(itemAt(t));
      start.named = named !== undefined && named.kind !== "text";
      let hit = named ? { item: named, mesh: -1 } : under(e.clientX, e.clientY, start.touch ? 12 : 4);
      if (hit?.item.locked && !lookOnly() && !placing() && e.button !== 2) hit = null;
      // Inside the frame of what is picked, but beside it: still that.
      if ((!hit || hit.item.kind === "frame") && !e.shiftKey && !placing() && e.button === 0) {
        const at = toBoard(e.clientX, e.clientY);
        const in_ = movable().find((i) => i.kind !== "frame" && meets(boxOf(i), { l: at[0], r: at[0] + 0.001, t: at[1], b: at[1] + 0.001 }));
        if (in_) hit = { item: in_, mesh: -1 };
      }
      act = { do: "wait", item: hit?.item ?? null, mesh: hit?.mesh ?? -1, add: e.shiftKey || e.ctrlKey || e.metaKey };
    }
  });
  box.addEventListener("pointermove", (e) => {
    if (!board.on) return;
    if (!pointers.has(e.pointerId)) {
      last = { x: e.clientX, y: e.clientY };
      hover(e);
      return;
    }
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pinch) {
      if (pointers.size < 2) return;
      const n = pinchNow();
      panBy(n.x - pinch.x, n.y - pinch.y);
      if (n.dist > 0 && pinch.dist > 0) zoomBoard(n.dist / pinch.dist, n.x, n.y);
      pinch = n;
      return;
    }
    if (!act) return;
    if (!start.moved) {
      if (Math.hypot(e.clientX - start.x, e.clientY - start.y) < (start.touch ? 8 : SLOP)) return;
      start.moved = true;
      if (act.do === "wait") act = placing() ? null : firstMove(e, act);
      if (!act) {
        board.busy = false;
        return;
      }
      box.classList.add("dragging");
    }
    carryOn(e, act);
    last = { x: e.clientX, y: e.clientY };
  });
  const end = (e: PointerEvent): void => {
    if (!pointers.delete(e.pointerId)) return;
    if (pinch) {
      if (!pointers.size) pinch = null;
      return;
    }
    const a = act;
    if (a?.do === "wait" && !start.moved) {
      finish();
      if (e.type !== "pointerup" || !board.on) return;
      if (start.button === 0) click(e, a);
      else if (start.button === 2 && !lookOnly()) boardMenu(a.item, a.mesh, { x: e.clientX, y: e.clientY });
      return;
    }
    if (a?.do === "draw") {
      const to = toBoard(e.clientX, e.clientY);
      const large = Math.min(Math.abs(e.clientX - start.x), Math.abs(e.clientY - start.y)) >= LEAST_DRAWN;
      finish();
      if (e.type !== "pointerup" || !board.on) return;
      if (start.button === 2) noMenu();
      if (large) drawBoardFrame(a.at, to);
      else if (a.tool) drawBoardFrame(a.at, null);
      if (a.tool) setTool("select");
      return;
    }
    if (a && a.do !== "wait" && !start.moved) act = { do: "pan" }; // a handle pressed and let go: nothing was done
    finish();
  };
  box.addEventListener("pointerup", end);
  box.addEventListener("pointercancel", end);
  box.addEventListener("pointerleave", () => !act && unhover());
  box.addEventListener(
    "wheel",
    (e) => {
      if (!board.on) return;
      e.preventDefault();
      showTip(null);
      const line = e.deltaMode === 1 ? 30 : 1;
      // As beside the body: the wheel zooms at the pointer. A pinch comes with Ctrl; Shift goes sideways.
      if (e.ctrlKey || e.metaKey) zoomBoard(Math.exp(-Math.max(-60, Math.min(60, e.deltaY * line)) * (Math.abs(e.deltaY) < 40 ? 0.01 : 0.0042)), e.clientX, e.clientY);
      else if (e.shiftKey) panBy(-(e.deltaX || e.deltaY) * line, 0);
      else zoomBoard(Math.exp(-e.deltaY * line * 0.0012), e.clientX, e.clientY);
    },
    { passive: false },
  );
  // Escape gives up the frame being drawn, and does nothing else.
  window.addEventListener("keydown", (e) => {
    if (e.key !== "Escape" || act?.do !== "draw") return;
    e.stopImmediatePropagation();
    e.preventDefault();
    finish();
    if (framing()) setTool("select");
  }, true);
  void document.fonts?.ready.then(repaint);
}

