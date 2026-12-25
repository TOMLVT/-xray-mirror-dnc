/** Mouse, touch and pen on a board: picking, moving, scaling and turning things, as on a design canvas. */

import { state } from "../app/state";
import { noteOpen, placeOnBoard, selectedMark, selectMark } from "../practice/marks";
import { panning, placing, setTool } from "../practice/tools";
import { bothNames } from "../ui/names";
import {
  addText, board, boxOf, boxOfAll, commit, duplicatePicked, fitBoard, grow, itemById, items, localBox, lookOnly, panBy, pick, pickedItems, repaint, setTurning,
  stopGlide, toBoard, under, zoomBoard,
} from "./board";
import { boardMenu } from "./menu";
import { type BoardItem, meets, normalDegrees, type OrganItem, type Pt, pullFactor, type Rect, snap, spin } from "./model";
import { aids, editText, itemAt, layer, renameOnBoard, showTip, typing } from "./overlay";
import { refreshBoardProps } from "./props";

type Act =
  | { do: "pan" }
  | { do: "wait"; item: BoardItem | null; mesh: number; add: boolean } // pressed, not yet moved
  | { do: "move"; from: Map<string, Pt>; box: Rect; others: Rect[] }
  | { do: "marquee"; at: Pt; before: Set<string> }
  | { do: "grow"; list: { it: BoardItem; from: BoardItem }[]; anchor: Pt; middle: Pt; corner: Pt }
  | { do: "spin"; list: { it: BoardItem; from: BoardItem }[]; middle: Pt; start: number }
  | { do: "orbit"; it: OrganItem };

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
const kept = (): { it: BoardItem; from: BoardItem }[] => movable().map((it) => ({ it, from: structuredClone(it) }));

/** A handle of the frame was pressed. */
function handleAct(t: HTMLElement, at: Pt): Act | null {
  const list = kept();
  if (!list.length) return null;
  const one = list.length === 1 ? list[0].it : null;
  const all = boxOfAll(movable())!;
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
  const on = new Set(list);
  return { do: "move", from: new Map(list.map((i) => [i.id, [i.x, i.y]])), box, others: items().filter((i) => !on.has(i) && !i.hidden).map(boxOf) };
}

/** Pressed and now moving: what it becomes. */
function firstMove(e: PointerEvent, w: Extract<Act, { do: "wait" }>): Act | null {
  const organ = w.item?.kind === "organ" && !w.item.locked ? w.item : null;
  if (lookOnly()) return organ ? { do: "orbit", it: organ } : { do: "pan" };
  if (start.button === 2) {
    if (!organ) return { do: "pan" };
    if (!board.picked.has(organ.id)) pick([organ.id]);
    return { do: "orbit", it: organ };
  }
  if (!w.item || w.item.locked) {
    if (start.touch) return { do: "pan" };
    return { do: "marquee", at: toBoard(start.x, start.y), before: w.add ? new Set(board.picked) : new Set() };
  }
  if (organ && board.turning === organ.id) return { do: "orbit", it: organ };
  if (!board.picked.has(w.item.id)) pick(w.add ? [...board.picked, w.item.id] : [w.item.id]);
  return beginMove(e.altKey);
}

function carryOn(e: PointerEvent, a: Act): void {
  const [dx, dy] = [e.clientX - last.x, e.clientY - last.y];
  const at = toBoard(e.clientX, e.clientY);
  if (a.do === "pan") {
    panBy(dx, dy);
    return;
  }
  if (a.do === "marquee") {
    const m = { l: Math.min(a.at[0], at[0]), t: Math.min(a.at[1], at[1]), r: Math.max(a.at[0], at[0]), b: Math.max(a.at[1], at[1]) };
    aids.marquee = m;
    const hit = items().filter((i) => !i.hidden && !i.locked && meets(boxOf(i), m)).map((i) => i.id);
    pick([...a.before, ...hit]);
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
  } else if (a.do === "grow") {
    const about = e.altKey ? a.middle : a.anchor;
    const span = Math.hypot(a.corner[0] - about[0], a.corner[1] - about[1]);
    const k = Math.max(4 / span, pullFactor(about, a.corner, at));
    grow(a.list, about, k);
  } else if (a.do === "spin") {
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
  layer().classList.remove("dragging");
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
    else if (put === "label" && !w.item) {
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
  else if (it.kind === "text") editText(it.id);
  else if (start.named) renameOnBoard(it.id);
  else setTurning(board.turning === it.id ? null : it.id);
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
    if (!board.on || act || panning()) return;
    const { x, y } = last;
    const named = itemAt(document.elementFromPoint(x, y));
    const hit = named ? null : under(x, y);
    const id = named ?? (hit && !hit.item.locked ? hit.item.id : null);
    if (id !== board.hover) {
      board.hover = id;
      repaint();
    }
    layer().classList.toggle("over", id !== null);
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
    if (!board.on || t.closest(".bd-empty button, .inline-edit, .editing")) return;
    if (typing()) (document.activeElement as HTMLElement | null)?.blur();
    e.preventDefault(); // no text is marked, and no autoscroll
    box.focus({ preventScroll: true });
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
    else if (e.button === 0 && !lookOnly() && !placing() && (act = handleAct(t, toBoard(e.clientX, e.clientY)))) {
      if (act.do === "orbit") start.moved = true;
    } else {
      const named = itemById(itemAt(t));
      start.named = named?.kind === "organ";
      let hit = named ? { item: named, mesh: -1 } : under(e.clientX, e.clientY, start.touch ? 12 : 4);
      if (hit?.item.locked && !lookOnly() && !placing() && e.button !== 2) hit = null;
      // Inside the frame of what is picked, but beside it: still that.
      if (!hit && !e.shiftKey && !placing() && e.button === 0) {
        const at = toBoard(e.clientX, e.clientY);
        const in_ = movable().find((i) => meets(boxOf(i), { l: at[0], r: at[0] + 0.001, t: at[1], b: at[1] + 0.001 }));
        if (in_) hit = { item: in_, mesh: -1 };
      }
      act = { do: "wait", item: hit?.item ?? null, mesh: hit?.mesh ?? -1, add: e.shiftKey };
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
      // As in design tools: the wheel moves over the board, with Ctrl (or a pinch) it zooms.
      if (e.ctrlKey || e.metaKey) zoomBoard(Math.exp(-Math.max(-60, Math.min(60, e.deltaY * line)) * (Math.abs(e.deltaY) < 40 ? 0.01 : 0.0042)), e.clientX, e.clientY);
      else if (e.shiftKey && !e.deltaX) panBy(-e.deltaY * line, 0);
      else panBy(-e.deltaX * line, -e.deltaY * line);
    },
    { passive: false },
  );
  void document.fonts?.ready.then(repaint);
}

