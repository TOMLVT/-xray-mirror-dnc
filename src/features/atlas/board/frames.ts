/**
 * Frames on a board: panels that gather what lies on it, as those beside the body do (see viewer/frames.ts). One is
 * drawn with the tool or at once with the right button, or put round what is picked (Ctrl+G).
 */

import { tr } from "../app/state";
import { freeName, newId } from "../practice/model";
import { toast } from "../ui/toast";
import { board, boxOf, boxOfAll, commit, fitBoard, flows, itemById, items, pick, pickedItems, room, shiftItems } from "./board";
import { pruneFlows } from "./flowModel";
import { type BoardItem, type FrameItem, frameBox, hugBox, membersOf, middleOf, type Pt, type Rect, setFrameBox, tidy, union } from "./model";
import { layoutSplitDiagram } from "./splitLayout";

/** What a mere click with the tool makes, in pixels. */
const CLICK_SIZE = [360, 260] as const;

export const boardFrames = (): FrameItem[] => items().filter((i): i is FrameItem => i.kind === "frame");
/** The topmost frame at a place on the board that takes things in. */
export const frameAt = ([x, y]: Pt): FrameItem | undefined =>
  boardFrames().findLast((f) => {
    const r = frameBox(f);
    return !f.hidden && !f.locked && x >= r.l && x <= r.r && y >= r.t && y <= r.b;
  });

const nextName = (): string => freeName(tr("frame.nameN", { n: boardFrames().length + 1 }), boardFrames().map((f) => f.name));

/** Make a frame larger, if it must be, to go round all that is in it. */
export function growRound(f: FrameItem): void {
  const all = boxOfAll(membersOf(items(), f.id));
  if (all) setFrameBox(f, union([frameBox(f), hugBox(all, 0.5)])!);
}

/** Put things into the frame at a place, or out of the one they were in. */
export function settle(list: readonly BoardItem[], at?: Pt): void {
  for (const it of list) {
    if (it.kind === "frame") continue;
    const f = frameAt(at ?? middleOf(boxOf(it)));
    if (f) it.frame = f.id;
    else delete it.frame;
    if (f) growRound(f);
  }
}

/** A new frame lies over the other frames, but under everything else. */
function frameOver(r: Rect, list: readonly BoardItem[]): FrameItem {
  const f: FrameItem = { id: newId(), kind: "frame", name: nextName(), x: 0, y: 0, w: 1, h: 1, roll: 0, alpha: 1, color: null, hidden: false, locked: false };
  setFrameBox(f, r);
  const all = board.data!.items;
  all.splice(all.findLastIndex((i) => i.kind === "frame") + 1, 0, f);
  for (const it of list) it.frame = f.id;
  growRound(f);
  return f;
}

/** A frame has been drawn: what has its middle in it is gathered. Without a size, one is made about the place. */
export function drawBoardFrame(from: Pt, to: Pt | null): void {
  if (!board.data || !room()) return;
  const [w, h] = CLICK_SIZE.map((n) => n / board.data!.view.zoom);
  const r = to
    ? { l: Math.min(from[0], to[0]), t: Math.min(from[1], to[1]), r: Math.max(from[0], to[0]), b: Math.max(from[1], to[1]) }
    : { l: from[0] - w / 2, t: from[1] - h / 2, r: from[0] + w / 2, b: from[1] + h / 2 };
  const inside = items().filter((i) => {
    if (i.kind === "frame" || i.hidden || i.locked) return false;
    const [x, y] = middleOf(boxOf(i));
    return x > r.l && x < r.r && y > r.t && y < r.b;
  });
  pick([frameOver(r, inside).id]);
  commit();
}

/** Put a frame round what is picked. */
export function frameThePicked(): void {
  const list = pickedItems().filter((i) => i.kind !== "frame" && !i.locked && !i.hidden);
  const all = boxOfAll(list);
  if (!board.data || !all) {
    toast(tr("frame.pickFirst"));
    return;
  }
  if (!room()) return;
  const left = new Set(list.map((i) => i.frame));
  const f = frameOver(hugBox(all), list);
  // A frame that has given everything to the new one has done its work.
  board.data.items = items().filter((i) => !left.has(i.id) || membersOf(items(), i.id).length > 0);
  pruneDanglingFlows();
  pick([f.id]);
  commit();
}

function pruneDanglingFlows(): void {
  if (!board.data?.flows?.length) return;
  const kept = pruneFlows(board.data.flows, new Set(board.data.items.map((i) => i.id)));
  if (kept.length) board.data.flows = kept;
  else delete board.data.flows;
  if (board.pickedFlow && !kept.some((fl) => fl.id === board.pickedFlow)) board.pickedFlow = null;
}

/** The frames that are picked, or those that what is picked lies in. */
const framesOfPicked = (): FrameItem[] => {
  const ids = new Set(pickedItems().map((i) => (i.kind === "frame" ? i.id : i.frame)));
  return boardFrames().filter((f) => ids.has(f.id) && !f.locked);
};
export const canUnframe = (): boolean => framesOfPicked().length > 0;

/** Take frames away; what was in them stays where it is, and is picked. */
export function unframePicked(): void {
  const gone = new Set(framesOfPicked().map((f) => f.id));
  if (!board.data || !gone.size) return;
  const free = items().filter((i) => i.frame !== undefined && gone.has(i.frame));
  for (const i of free) delete i.frame;
  board.data.items = items().filter((i) => !gone.has(i.id));
  pruneDanglingFlows();
  pick(free.map((i) => i.id));
  commit();
}

/** Take things out of their frame, to beside it. */
export function takeOutOfFrame(list: readonly BoardItem[]): void {
  for (const it of list) {
    const f = itemById(it.frame);
    delete it.frame;
    if (f?.kind !== "frame") continue;
    const b = boxOf(it);
    it.x += frameBox(f).r + 24 - b.l;
  }
  commit();
}

/** Rows and columns in a frame, and the frame close round them (flow-aware when flows or split parts are inside). */
export function tidyBoardFrame(f: FrameItem): void {
  const list = membersOf(items(), f.id);
  if (!list.length) return;
  const { l, t } = frameBox(f);
  const idxById = new Map(list.map((it, i) => [it.id, i]));
  const internal = flows().filter((fl) => idxById.has(fl.from) && idxById.has(fl.to));
  if (f.split || internal.length > 0) {
    const boxes = list.map(boxOf);
    const maxW = Math.max(...boxes.map((b) => b.r - b.l));
    const maxH = Math.max(...boxes.map((b) => b.b - b.t));
    const specs = internal.map((fl) => ({ from: idxById.get(fl.from)!, to: idxById.get(fl.to)!, label: fl.label }));
    const layout = layoutSplitDiagram(list.length, specs, maxW, maxH);
    const fw = layout.frame.r - layout.frame.l;
    const fh = layout.frame.b - layout.frame.t;
    const fx = l + fw / 2;
    const fy = t + fh / 2;
    list.forEach((it, i) => {
      const b = boxes[i];
      const cx = (b.l + b.r) / 2;
      const cy = (b.t + b.b) / 2;
      it.x += fx + layout.centers[i][0] - cx;
      it.y += fy + layout.centers[i][1] - cy;
    });
    internal.forEach((fl, i) => {
      const ports = layout.ports[i] ?? {};
      if (ports.fromPort) fl.fromPort = ports.fromPort;
      else delete fl.fromPort;
      if (ports.toPort) fl.toPort = ports.toPort;
      else delete fl.toPort;
    });
    setFrameBox(f, { l, t, r: l + fw, b: t + fh });
    commit();
    return;
  }
  const by = tidy(list.map(boxOf));
  list.forEach((i, n) => {
    i.x += by[n][0];
    i.y += by[n][1];
  });
  const hug = hugBox(boxOfAll(list)!);
  setFrameBox(f, hug);
  shiftItems([f], l - hug.l, t - hug.t); // its corner stays where it was
  commit();
}

export const fitFrame = (f: FrameItem): void => fitBoard([f]);
