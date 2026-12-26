/**
 * Figma / FigJam-style interactive flow connectors on a board:
 * - Hover/selected anchor ports on every card, organ, frame, and text item
 * - Direct drag-from-port OR Connector tool (L / Shift+L) drag-to-connect with magnetic port snapping
 * - Draggable start/end endpoint handles on selected flows to re-attach to any port or item
 * - Inline frosted-glass label editing on the canvas + floating quick-action bar
 * - High-DPI Canvas2D rendering for PNG exports and thumbnails
 */

import { el } from "../app/dom";
import { tr } from "../app/state";
import { icon } from "../practice/icons";
import { connecting, setTool } from "../practice/tools";
import {
  addFlow, board, boxOf, flipFlow, flowById, flows, flowTitle, itemById, itemName, items, lookOnly, pickFlow, removeFlow, repaint, toStage, updateFlow, wordsFont,
} from "./board";
import {
  autoFlowPorts, buildFlowPath, computeEdgeSlots, DEFAULT_FLOW, FLOW_ARROWS, FLOW_LABEL_MAX, FLOW_PALETTE, FLOW_PORTS, FLOW_ROUTES, FLOW_STYLES, type FlowConnector,
  type FlowGeometry, type FlowPort, nearestFlowPort, portAnchor, previewFlow,
} from "./flowModel";
import { flowMenu } from "./menu";
import type { BoardItem, Pt, Rect } from "./model";
import { layer } from "./overlay";

const SVG_NS = "http://www.w3.org/2000/svg";

interface FlowDom {
  group: SVGGElement;
  halo: SVGPathElement;
  line: SVGPathElement;
  headEnd: SVGPathElement;
  headStart: SVGPathElement;
  hit: SVGPathElement;
  pill: HTMLButtonElement;
}

interface FlowDrag {
  kind: "new" | "reconnect";
  pointerId: number;
  /** Fixed anchor item ID and port (for "new", the source; for "reconnect", the opposite kept end). */
  anchorId: string;
  anchorPort: FlowPort;
  /** Which end is moving: "to" when drawing new or moving target; "from" when moving source. */
  movingEnd: "from" | "to";
  /** Existing flow ID when reconnecting. */
  flowId?: string;
  /** Current snapped target item ID and port, if any. */
  targetId: string | null;
  targetPort?: FlowPort;
  /** Current pointer coordinates in stage CSS pixels. */
  cursor: Pt;
  /** Whether the drag originated from the dedicated Connector tool. */
  fromTool: boolean;
}

export interface FlowHosts {
  svg: SVGSVGElement;
  labels: HTMLElement;
  ports: HTMLElement;
}

let hosts: FlowHosts | null = null;
let previewLine: SVGPathElement | null = null;
let previewHead: SVGPathElement | null = null;
const flowDoms = new Map<string, FlowDom>();
const portBtns = new Map<string, HTMLButtonElement>();
let handleFrom: HTMLButtonElement | null = null;
let handleTo: HTMLButtonElement | null = null;
let quickBar: HTMLElement | null = null;
let quickBarFlowId: string | null = null;
let inlineEditor: HTMLInputElement | null = null;
let editingFlowId: string | null = null;
let drag: FlowDrag | null = null;
let escBound = false;

/** Latest computed geometry per visible flow (in stage CSS pixels). */
const geometries = new Map<string, FlowGeometry>();

/** ID of the item currently highlighted as a flow drop target during drag. */
export const flowDropTarget = (): string | null => drag?.targetId ?? null;
export const isFlowDragging = (): boolean => drag !== null;
export const isEditingFlowLabel = (): boolean => editingFlowId !== null;

/** Stage-pixel rectangle of an item on the board. */
export function stageRectOf(it: BoardItem): Rect {
  const b = boxOf(it);
  const [l, t] = toStage([b.l, b.t]);
  const [r, bot] = toStage([b.r, b.b]);
  return { l, t, r, b: bot };
}

/** Whether an item can participate in flow connections right now. */
const connectable = (it: BoardItem): boolean => !it.hidden && !it.locked;

/** Create the SVG, labels, and ports containers mounted inside #boardLayer. */
export function createFlowHosts(): FlowHosts {
  const svg = document.createElementNS(SVG_NS, "svg");
  svg.setAttribute("class", "bd-flows");
  svg.setAttribute("aria-hidden", "true");

  previewLine = document.createElementNS(SVG_NS, "path");
  previewLine.setAttribute("class", "bd-flow-preview");
  previewLine.style.display = "none";
  previewHead = document.createElementNS(SVG_NS, "path");
  previewHead.setAttribute("class", "bd-flow-preview-head");
  previewHead.style.display = "none";
  svg.append(previewLine, previewHead);

  const labels = el("div", { class: "bd-flow-labels" });
  const ports = el("div", { class: "bd-flow-ports" });

  hosts = { svg, labels, ports };
  bindEscapeOnce();
  return hosts;
}

function bindEscapeOnce(): void {
  if (escBound) return;
  escBound = true;
  window.addEventListener(
    "keydown",
    (e) => {
      if (e.key !== "Escape" || !drag) return;
      e.stopImmediatePropagation();
      e.preventDefault();
      cancelFlowDrag();
      if (connecting()) setTool("select");
    },
    true,
  );
}

export function hideBoardFlows(): void {
  cancelFlowDrag();
  closeInlineLabel(false);
  flowDoms.clear();
  portBtns.clear();
  geometries.clear();
  handleFrom = handleTo = null;
  quickBar = null;
  quickBarFlowId = null;
  previewLine = previewHead = null;
  hosts = null;
}

// ---- hit testing for magnetic target snapping ----

interface SnapHit {
  item: BoardItem;
  port: FlowPort;
  point: Pt;
}

/**
 * Find the best connectable card/organ/text/frame near stage pixel `(sx, sy)`, excluding `excludeId`.
 * Priority:
 *  1. Direct hit near a specific anchor port (inner non-frame cards beat enclosing frames).
 *  2. Inside a non-frame item's bounding box (expanded slightly) -> nearest port.
 *  3. Inside a frame's bounding box (expanded slightly) -> nearest port.
 */
export function findFlowTarget(sx: number, sy: number, excludeId: string): SnapHit | null {
  const all = items().filter((i) => !i.hidden && i.id !== excludeId);
  const nonFrames = all.filter((i) => i.kind !== "frame").reverse();
  const frameList = all.filter((i) => i.kind === "frame").reverse();

  // 1. Direct port proximity hit (20px radius), non-frames first so cards inside a frame stay easy to snap to.
  let bestDirect: { hit: SnapHit; dist: number; isFrame: boolean } | null = null;
  for (const list of [nonFrames, frameList]) {
    const isFrame = list === frameList;
    for (const it of list) {
      const r = stageRectOf(it);
      const near = nearestFlowPort(r, [sx, sy]);
      if (near.dist <= 20) {
        if (!bestDirect || (!isFrame && bestDirect.isFrame) || (isFrame === bestDirect.isFrame && near.dist < bestDirect.dist)) {
          bestDirect = { hit: { item: it, port: near.port, point: near.point }, dist: near.dist, isFrame };
        }
      }
    }
  }
  if (bestDirect) return bestDirect.hit;

  // 2. Inside a non-frame item's bounding box (with gentle 10px margin).
  for (const it of nonFrames) {
    const r = stageRectOf(it);
    if (sx >= r.l - 10 && sx <= r.r + 10 && sy >= r.t - 10 && sy <= r.b + 10) {
      const near = nearestFlowPort(r, [sx, sy]);
      return { item: it, port: near.port, point: near.point };
    }
  }

  // 3. Inside a frame's bounding box (with gentle 12px margin).
  for (const it of frameList) {
    const r = stageRectOf(it);
    if (sx >= r.l - 12 && sx <= r.r + 12 && sy >= r.t - 12 && sy <= r.b + 12) {
      const near = nearestFlowPort(r, [sx, sy]);
      return { item: it, port: near.port, point: near.point };
    }
  }

  return null;
}

/** Find a connectable item under `(sx, sy)` to start a flow from when the Connector tool is active. */
export function findFlowSource(sx: number, sy: number): SnapHit | null {
  const hit = findFlowTarget(sx, sy, "");
  return hit && connectable(hit.item) ? hit : null;
}

// ---- drag to connect & endpoint re-attachment ----

function stageCoords(clientX: number, clientY: number): Pt {
  const b = layer().getBoundingClientRect();
  return [clientX - b.left, clientY - b.top];
}

export function startBoardFlowDrag(
  e: PointerEvent,
  opts:
    | { kind: "new"; fromId: string; fromPort: FlowPort; fromTool?: boolean }
    | { kind: "reconnect"; flowId: string; end: "from" | "to" },
): void {
  if (e.button !== 0 || lookOnly() || !hosts) return;
  closeInlineLabel(true);

  let anchorId: string;
  let anchorPort: FlowPort;
  let movingEnd: "from" | "to";
  let flowId: string | undefined;
  let fromTool = false;

  if (opts.kind === "new") {
    const src = itemById(opts.fromId);
    if (!src || src.hidden) return;
    anchorId = opts.fromId;
    anchorPort = opts.fromPort;
    movingEnd = "to";
    fromTool = Boolean(opts.fromTool);
  } else {
    const fl = flowById(opts.flowId);
    const geo = geometries.get(opts.flowId);
    if (!fl || !geo) return;
    flowId = fl.id;
    movingEnd = opts.end;
    if (opts.end === "to") {
      anchorId = fl.from;
      anchorPort = geo.fromPort;
    } else {
      anchorId = fl.to;
      anchorPort = geo.toPort;
    }
  }

  e.preventDefault();
  e.stopPropagation();

  const cursor = stageCoords(e.clientX, e.clientY);
  drag = {
    kind: opts.kind,
    pointerId: e.pointerId,
    anchorId,
    anchorPort,
    movingEnd,
    flowId,
    targetId: null,
    cursor,
    fromTool,
  };
  board.busy = true;
  layer().classList.add("flow-connecting");

  const captureEl = (e.currentTarget as HTMLElement | null) ?? layer();
  try {
    captureEl.setPointerCapture(e.pointerId);
  } catch {
    /* ignore if synthetic event */
  }

  const update = (ev: PointerEvent): void => {
    if (!drag || ev.pointerId !== drag.pointerId) return;
    const pt = stageCoords(ev.clientX, ev.clientY);
    drag.cursor = pt;
    const hit = findFlowTarget(pt[0], pt[1], drag.anchorId);
    drag.targetId = hit?.item.id ?? null;
    drag.targetPort = hit?.port;
    repaint();
  };

  const end = (ev: PointerEvent): void => {
    if (!drag || ev.pointerId !== drag.pointerId) return;
    const finished = drag;
    cleanupListeners();
    finishFlowDrag(finished, ev.type === "pointerup");
  };

  const cleanupListeners = (): void => {
    window.removeEventListener("pointermove", update);
    window.removeEventListener("pointerup", end);
    window.removeEventListener("pointercancel", end);
  };

  window.addEventListener("pointermove", update);
  window.addEventListener("pointerup", end);
  window.addEventListener("pointercancel", end);
  update(e);
}

function finishFlowDrag(d: FlowDrag, committed: boolean): void {
  drag = null;
  board.busy = false;
  layer().classList.remove("flow-connecting");
  if (previewLine && previewHead) previewLine.style.display = previewHead.style.display = "none";

  if (committed && d.targetId && d.targetId !== d.anchorId) {
    if (d.kind === "new") {
      addFlow(d.anchorId, d.targetId, { fromPort: d.anchorPort, toPort: d.targetPort });
      if (d.fromTool) setTool("select");
      return;
    }
    if (d.kind === "reconnect" && d.flowId) {
      const patch =
        d.movingEnd === "to"
          ? { to: d.targetId, toPort: d.targetPort }
          : { from: d.targetId, fromPort: d.targetPort };
      updateFlow(d.flowId, patch, true);
      return;
    }
  }
  repaint();
}

export function cancelFlowDrag(): void {
  if (!drag) return;
  drag = null;
  board.busy = false;
  layer().classList.remove("flow-connecting");
  if (previewLine && previewHead) previewLine.style.display = previewHead.style.display = "none";
  repaint();
}

// ---- inline label editor ----

export function editBoardFlowLabel(flowId: string): void {
  const fl = flowById(flowId);
  const geo = geometries.get(flowId);
  if (!fl || !geo || !hosts || lookOnly()) return;
  closeInlineLabel(true);
  pickFlow(flowId);
  editingFlowId = flowId;
  board.busy = true;

  const input = el("input", {
    type: "text",
    class: "bd-flow-edit",
    maxlength: String(FLOW_LABEL_MAX),
    placeholder: tr("flow.labelPh"),
    "aria-label": tr("flow.label"),
  }) as HTMLInputElement;
  input.value = fl.label;
  input.style.left = `${geo.mid[0]}px`;
  input.style.top = `${geo.mid[1]}px`;
  if (fl.color) input.style.setProperty("--flow-c", fl.color);

  input.addEventListener("pointerdown", (e) => e.stopPropagation());
  input.addEventListener("keydown", (e) => {
    e.stopPropagation();
    if (e.key === "Enter") {
      e.preventDefault();
      closeInlineLabel(true);
    } else if (e.key === "Escape") {
      e.preventDefault();
      closeInlineLabel(false);
    }
  });
  input.addEventListener("blur", () => closeInlineLabel(true), { once: true });

  hosts.labels.appendChild(input);
  inlineEditor = input;
  repaint();
  requestAnimationFrame(() => {
    input.focus({ preventScroll: true });
    input.select();
  });
}

function closeInlineLabel(save: boolean): void {
  if (!inlineEditor || !editingFlowId) return;
  const input = inlineEditor;
  const id = editingFlowId;
  inlineEditor = null;
  editingFlowId = null;
  const next = input.value.replace(/\s+/g, " ").trim().slice(0, FLOW_LABEL_MAX);
  input.remove();
  board.busy = false;
  const fl = flowById(id);
  if (save && fl && next !== fl.label) {
    updateFlow(id, { label: next }, true);
  } else {
    repaint();
  }
}

// ---- floating Figma-style quick-action bar ----

const STYLE_SVG: Record<FlowConnector["style"], string> = {
  solid: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 12h16"/></svg>',
  dashed: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 12h4M10 12h4M16 12h4"/></svg>',
  animated: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 12h3M10 12h3M16 12h4M17.5 9.2L20.5 12l-3 2.8"/></svg>',
};

const ARROW_SVG: Record<FlowConnector["arrow"], string> = {
  end: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 12h15M14.5 7.5L19 12l-4.5 4.5"/></svg>',
  both: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12h14M9.5 7.5L5 12l4.5 4.5M14.5 7.5L19 12l-4.5 4.5"/></svg>',
  none: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12h14"/><circle cx="5" cy="12" r="1.5" fill="currentColor"/><circle cx="19" cy="12" r="1.5" fill="currentColor"/></svg>',
};

const ROUTE_ICON: Record<FlowConnector["route"], "flowCurved" | "flowElbow" | "flowStraight"> = {
  curved: "flowCurved",
  elbow: "flowElbow",
  straight: "flowStraight",
};

function syncQuickBar(fl: FlowConnector | null, geo: FlowGeometry | null): void {
  if (!hosts) return;
  if (!fl || !geo || lookOnly() || drag || editingFlowId) {
    if (quickBar) quickBar.hidden = true;
    quickBarFlowId = null;
    return;
  }

  const key = `${fl.id}:${fl.route}:${fl.style}:${fl.arrow}:${fl.color}`;
  if (!quickBar) {
    quickBar = el("div", { class: "bd-flow-bar", role: "toolbar", "aria-label": tr("flow.title") });
    quickBar.addEventListener("pointerdown", (e) => e.stopPropagation());
    hosts.ports.appendChild(quickBar);
  }
  quickBar.hidden = false;

  if (quickBarFlowId !== key) {
    quickBarFlowId = key;
    const { id } = fl;
    const nextOf = <T,>(arr: readonly T[], cur: T): T => arr[(arr.indexOf(cur) + 1) % arr.length];
    const btn = (html: string, title: string, run: () => void, cls = ""): HTMLElement => {
      const b = el("button", { type: "button", class: cls, title, "aria-label": title, html });
      b.addEventListener("click", (e) => {
        e.stopPropagation();
        run();
      });
      return b;
    };

    const swatches = el("div", { class: "bd-fb-swatches" });
    for (const p of FLOW_PALETTE.slice(0, 6)) {
      const sw = el("button", {
        type: "button",
        class: `bd-fb-dot${fl.color === p.hex ? " on" : ""}`,
        title: tr(`flow.color.${p.key}` as never),
        "aria-label": tr(`flow.color.${p.key}` as never),
      });
      if (p.hex) sw.style.setProperty("--dot", p.hex);
      sw.addEventListener("click", (e) => {
        e.stopPropagation();
        updateFlow(id, { color: p.hex });
      });
      swatches.appendChild(sw);
    }

    quickBar.replaceChildren(
      swatches,
      el("span", { class: "bd-fb-sep" }),
      btn(icon(ROUTE_ICON[fl.route]), `${tr("flow.route")}: ${tr(`flow.route.${fl.route}` as never)}`, () =>
        updateFlow(id, { route: nextOf(FLOW_ROUTES, fl.route) }),
      ),
      btn(STYLE_SVG[fl.style], `${tr("flow.style")}: ${tr(`flow.style.${fl.style}` as never)}`, () =>
        updateFlow(id, { style: nextOf(FLOW_STYLES, fl.style) }),
      ),
      btn(ARROW_SVG[fl.arrow], `${tr("flow.arrow")}: ${tr(`flow.arrow.${fl.arrow}` as never)}`, () =>
        updateFlow(id, { arrow: nextOf(FLOW_ARROWS, fl.arrow) }),
      ),
      btn(icon("flowFlip"), tr("flow.flip"), () => flipFlow(id)),
      btn(icon("text"), tr("flow.editLabel"), () => editBoardFlowLabel(id)),
      el("span", { class: "bd-fb-sep" }),
      btn(icon("trash"), tr("flow.delete"), () => removeFlow(id), "danger"),
    );
  }

  // Position smartly above (or below) midpoint, clamped inside the board stage.
  const stageW = layer().clientWidth;
  const stageH = layer().clientHeight;
  const bw = quickBar.offsetWidth || 310;
  const bh = quickBar.offsetHeight || 36;
  const left = Math.max(12, Math.min(stageW - bw - 12, geo.mid[0] - bw / 2));
  const above = geo.mid[1] - bh - (fl.label ? 24 : 16);
  const top = above >= 68 ? above : Math.min(stageH - bh - 12, geo.mid[1] + (fl.label ? 24 : 16));
  quickBar.style.transform = `translate(${Math.round(left)}px, ${Math.round(top)}px)`;
}

// ---- DOM creation & per-frame sync ----

function ensureFlowDom(f: FlowConnector): FlowDom {
  let d = flowDoms.get(f.id);
  if (d) return d;
  const { id } = f;
  const group = document.createElementNS(SVG_NS, "g");
  group.setAttribute("class", "bd-flow-g");
  group.dataset.flow = id;

  const halo = document.createElementNS(SVG_NS, "path");
  halo.setAttribute("class", "bd-flow-halo");
  const line = document.createElementNS(SVG_NS, "path");
  line.setAttribute("class", "bd-flow-line");
  const headEnd = document.createElementNS(SVG_NS, "path");
  headEnd.setAttribute("class", "bd-flow-head");
  const headStart = document.createElementNS(SVG_NS, "path");
  headStart.setAttribute("class", "bd-flow-head");
  const hit = document.createElementNS(SVG_NS, "path");
  hit.setAttribute("class", "bd-flow-hit");

  const pill = el("button", { type: "button", class: "bd-flow-pill", "data-flow": id }) as HTMLButtonElement;

  const onEnter = (): void => {
    if (drag || board.hoverFlow === id) return;
    board.hoverFlow = id;
    repaint();
  };
  const onLeave = (): void => {
    if (board.hoverFlow !== id) return;
    board.hoverFlow = null;
    repaint();
  };
  const onDown = (e: PointerEvent): void => {
    if (lookOnly() || drag) return;
    e.stopPropagation();
    if (e.button === 0) pickFlow(id);
    else if (e.button === 2) {
      e.preventDefault();
      pickFlow(id);
      const cur = flowById(id);
      if (cur) flowMenu(cur, { x: e.clientX, y: e.clientY });
    }
  };
  const onDbl = (e: MouseEvent): void => {
    if (lookOnly()) return;
    e.stopPropagation();
    editBoardFlowLabel(id);
  };
  const onCtx = (e: MouseEvent): void => {
    e.preventDefault();
    e.stopPropagation();
  };

  for (const target of [hit, pill] as EventTarget[]) {
    target.addEventListener("pointerenter", onEnter);
    target.addEventListener("pointerleave", onLeave);
    target.addEventListener("pointerdown", onDown as EventListener);
    target.addEventListener("dblclick", onDbl as EventListener);
    target.addEventListener("contextmenu", onCtx as EventListener);
  }

  group.append(halo, line, headEnd, headStart, hit);
  hosts!.svg.insertBefore(group, previewLine);
  hosts!.labels.appendChild(pill);
  d = { group, halo, line, headEnd, headStart, hit, pill };
  flowDoms.set(id, d);
  return d;
}

function ensurePortButton(nodeId: string, port: FlowPort): HTMLButtonElement {
  const key = `${nodeId}:${port}`;
  let b = portBtns.get(key);
  if (b) return b;
  b = el("button", {
    type: "button",
    class: `bd-port ${port}`,
    tabindex: "-1",
    "data-port-node": nodeId,
    "data-port": port,
    title: tr("flow.connectHint"),
    "aria-label": tr("flow.connectHint"),
  }) as HTMLButtonElement;
  b.addEventListener("pointerdown", (e) => {
    if (e.button !== 0 || lookOnly()) return;
    startBoardFlowDrag(e, { kind: "new", fromId: nodeId, fromPort: port, fromTool: connecting() });
  });
  hosts!.ports.appendChild(b);
  portBtns.set(key, b);
  return b;
}

function syncHandles(fl: FlowConnector | null, geo: FlowGeometry | null): void {
  if (!hosts) return;
  const show = Boolean(fl && geo && !lookOnly() && !drag);
  if (!show) {
    if (handleFrom) handleFrom.hidden = true;
    if (handleTo) handleTo.hidden = true;
    return;
  }
  const makeHandle = (end: "from" | "to"): HTMLButtonElement => {
    const b = el("button", {
      type: "button",
      class: `bd-flow-handle ${end}`,
      tabindex: "-1",
      title: tr("flow.reattachHint"),
      "aria-label": tr("flow.reattachHint"),
    }) as HTMLButtonElement;
    b.addEventListener("pointerdown", (e) => {
      if (e.button !== 0 || !board.pickedFlow) return;
      startBoardFlowDrag(e, { kind: "reconnect", flowId: board.pickedFlow, end });
    });
    hosts!.ports.appendChild(b);
    return b;
  };
  handleFrom ??= makeHandle("from");
  handleTo ??= makeHandle("to");
  const col = fl!.color || "";
  for (const [btn, pt] of [[handleFrom, geo!.a], [handleTo, geo!.b]] as const) {
    btn.hidden = false;
    btn.style.left = `${pt[0]}px`;
    btn.style.top = `${pt[1]}px`;
    if (col) btn.style.setProperty("--flow-c", col);
    else btn.style.removeProperty("--flow-c");
  }
}

/** Slightly nudge overlapping flow pills vertically so adjacent labels remain readable. */
function spreadPillCenters(entries: readonly { id: string; pt: Pt; w: number; h: number }[]): Map<string, Pt> {
  const pts: Pt[] = entries.map((e) => [e.pt[0], e.pt[1]]);
  const pad = 6;
  for (let pass = 0; pass < 4; pass++) {
    for (let i = 0; i < entries.length; i++) {
      for (let j = i + 1; j < entries.length; j++) {
        const dx = pts[j][0] - pts[i][0];
        const dy = pts[j][1] - pts[i][1];
        const minX = (entries[i].w + entries[j].w) / 2 + pad;
        const minY = (entries[i].h + entries[j].h) / 2 + pad;
        if (Math.abs(dx) < minX && Math.abs(dy) < minY) {
          const push = (minY - Math.abs(dy)) / 2 + 1;
          const dir = dy >= 0 ? 1 : -1;
          pts[i][1] -= dir * push;
          pts[j][1] += dir * push;
        }
      }
    }
  }
  const out = new Map<string, Pt>();
  entries.forEach((e, i) => out.set(e.id, pts[i]));
  return out;
}

/** Sync all flow SVGs, labels, anchor ports, endpoint handles, and preview curve. Called every frame by drawOverlay(). */
export function drawBoardFlows(): void {
  if (!board.on || !board.data || !hosts) return;
  const look = lookOnly();
  const list = flows();

  // Compute stage rects for all visible items.
  const rects = new Map<string, Rect>();
  for (const it of items()) {
    if (!it.hidden) rects.set(it.id, stageRectOf(it));
  }

  // Filter visible flows and compute smart auto ports & non-crossing edge slots.
  const visible = list
    .map((f) => {
      const fromRect = rects.get(f.from);
      const toRect = rects.get(f.to);
      if (!fromRect || !toRect) return null;
      const ports = autoFlowPorts(fromRect, toRect, f.fromPort, f.toPort);
      return { f, fromRect, toRect, ...ports };
    })
    .filter((x): x is NonNullable<typeof x> => x !== null);

  const slots = computeEdgeSlots(
    visible.map((v) => ({
      id: v.f.id,
      from: v.f.from,
      to: v.f.to,
      fromPort: v.fromPort,
      toPort: v.toPort,
      fromRect: v.fromRect,
      toRect: v.toRect,
    })),
  );

  const seenFlows = new Set<string>();
  geometries.clear();
  const pillEntries: { id: string; pt: Pt; w: number; h: number; pill: HTMLButtonElement }[] = [];

  for (const v of visible) {
    const { f } = v;
    seenFlows.add(f.id);
    const d = ensureFlowDom(f);
    const slot = slots.get(f.id) ?? { from: 0, to: 0 };
    const a = portAnchor(v.fromRect, v.fromPort, slot.from);
    const b = portAnchor(v.toRect, v.toPort, slot.to);
    const geo = buildFlowPath(a, v.fromPort, b, v.toPort, f.route, f.arrow, f.width);
    geometries.set(f.id, geo);

    const reconnectingThis = drag?.kind === "reconnect" && drag.flowId === f.id;
    const selected = !look && board.pickedFlow === f.id;
    const hovered = !look && !drag && board.hoverFlow === f.id;

    d.group.classList.toggle("on", selected);
    d.group.classList.toggle("hover", hovered);
    d.group.classList.toggle("reconnecting", reconnectingThis);
    if (f.color) {
      d.group.style.setProperty("--flow-c", f.color);
      d.pill.style.setProperty("--flow-c", f.color);
    } else {
      d.group.style.removeProperty("--flow-c");
      d.pill.style.removeProperty("--flow-c");
    }

    d.halo.setAttribute("d", geo.line);
    d.halo.style.strokeWidth = `${f.width + 6}px`;
    d.line.setAttribute("d", geo.line);
    d.line.style.strokeWidth = `${f.width}px`;
    d.line.classList.toggle("dashed", f.style === "dashed");
    d.line.classList.toggle("animated", f.style === "animated");
    d.hit.setAttribute("d", geo.line);

    d.headEnd.style.display = geo.headEnd ? "" : "none";
    if (geo.headEnd) d.headEnd.setAttribute("d", geo.headEnd);
    d.headStart.style.display = geo.headStart ? "" : "none";
    if (geo.headStart) d.headStart.setAttribute("d", geo.headStart);

    const hasLabel = f.label.trim().length > 0 && editingFlowId !== f.id && !reconnectingThis;
    d.pill.hidden = !hasLabel;
    if (hasLabel) {
      if (d.pill.textContent !== f.label) d.pill.textContent = f.label;
      d.pill.title = flowTitle(f);
      d.pill.classList.toggle("on", selected);
      d.pill.classList.toggle("hover", hovered);
      const estW = d.pill.offsetWidth || Math.min(220, f.label.length * 7.2 + 24);
      const estH = d.pill.offsetHeight || 24;
      pillEntries.push({ id: f.id, pt: geo.mid, w: estW, h: estH, pill: d.pill });
    }
  }

  if (pillEntries.length) {
    const placed = spreadPillCenters(pillEntries);
    for (const entry of pillEntries) {
      const pt = placed.get(entry.id) ?? entry.pt;
      entry.pill.style.transform = `translate(${pt[0].toFixed(1)}px, ${pt[1].toFixed(1)}px) translate(-50%, -50%)`;
    }
  }

  for (const [id, d] of flowDoms) {
    if (seenFlows.has(id)) continue;
    d.group.remove();
    d.pill.remove();
    flowDoms.delete(id);
  }

  // Keep inline label editor anchored if user zooms/pans while typing.
  if (inlineEditor && editingFlowId) {
    const geo = geometries.get(editingFlowId);
    if (geo) {
      inlineEditor.style.left = `${geo.mid[0]}px`;
      inlineEditor.style.top = `${geo.mid[1]}px`;
    }
  }

  // Render live drag preview path.
  if (drag && previewLine && previewHead) {
    const anchorRect = rects.get(drag.anchorId);
    if (anchorRect) {
      const a = portAnchor(anchorRect, drag.anchorPort);
      const targetRect = drag.targetId ? rects.get(drag.targetId) : undefined;
      const snapPt = targetRect && drag.targetPort ? portAnchor(targetRect, drag.targetPort) : drag.cursor;
      const existing = drag.kind === "reconnect" && drag.flowId ? flowById(drag.flowId) : undefined;
      const route = existing?.route ?? DEFAULT_FLOW.route;
      const arrow = existing?.arrow ?? DEFAULT_FLOW.arrow;
      const width = existing?.width ?? DEFAULT_FLOW.width;
      const prev =
        drag.movingEnd === "to"
          ? previewFlow(a, drag.anchorPort, snapPt, drag.targetPort, route, arrow, width)
          : previewFlow(
              snapPt,
              drag.targetPort ?? (Math.abs(a[0] - snapPt[0]) >= Math.abs(a[1] - snapPt[1]) ? (a[0] >= snapPt[0] ? "right" : "left") : a[1] >= snapPt[1] ? "bottom" : "top"),
              a,
              drag.anchorPort,
              route,
              arrow,
              width,
            );
      previewLine.style.display = "";
      previewLine.style.strokeWidth = `${width}px`;
      previewLine.setAttribute("d", prev.line);
      previewHead.style.display = prev.head ? "" : "none";
      if (prev.head) previewHead.setAttribute("d", prev.head);
    }
  } else if (previewLine && previewHead) {
    previewLine.style.display = previewHead.style.display = "none";
  }

  // Determine which items should display their 4 Figma-style anchor ports.
  const portNodeIds = new Set<string>();
  const flowTool = connecting();
  const busyOther = board.busy && !drag;
  if (!look && !busyOther) {
    if (flowTool || drag) {
      for (const it of items()) {
        if (!it.hidden && (drag ? it.id !== drag.anchorId || it.id === drag.anchorId : connectable(it))) portNodeIds.add(it.id);
      }
    } else {
      if (board.hover) {
        const hv = itemById(board.hover);
        if (hv && connectable(hv)) portNodeIds.add(hv.id);
      }
      if (board.picked.size === 1) {
        const [onlyId] = board.picked;
        const only = itemById(onlyId);
        if (only && connectable(only) && board.turning !== only.id) portNodeIds.add(only.id);
      }
    }
  }

  const seenPorts = new Set<string>();
  for (const nodeId of portNodeIds) {
    const r = rects.get(nodeId);
    if (!r || Math.max(r.r - r.l, r.b - r.t) < 20) continue;
    for (const port of FLOW_PORTS) {
      const key = `${nodeId}:${port}`;
      seenPorts.add(key);
      const b = ensurePortButton(nodeId, port);
      const [px, py] = portAnchor(r, port);
      b.style.left = `${px}px`;
      b.style.top = `${py}px`;
      const isSource = drag !== null && drag.anchorId === nodeId && drag.anchorPort === port;
      const isSnap = drag !== null && drag.targetId === nodeId && drag.targetPort === port;
      b.classList.toggle("active", isSource);
      b.classList.toggle("snap", isSnap);
      b.classList.toggle("tool", flowTool || drag !== null);
    }
  }
  for (const [key, b] of portBtns) {
    if (seenPorts.has(key)) continue;
    b.remove();
    portBtns.delete(key);
  }

  // Selected flow endpoint handles + floating quick-action bar.
  const pickedFl = board.pickedFlow ? flowById(board.pickedFlow) ?? null : null;
  const pickedGeo = pickedFl ? geometries.get(pickedFl.id) ?? null : null;
  syncHandles(pickedFl, pickedGeo);
  syncQuickBar(pickedFl, pickedGeo);
}

// ---- Canvas2D export (PNG & thumbnails) ----

/** Paint all visible board flow connectors and their labels onto a Canvas2D context (for saveImage & thumbnails). */
export function paintBoardFlows(ctx: CanvasRenderingContext2D, k: number, drawLabels = true): void {
  if (!board.on || !board.data) return;
  const list = flows();
  if (!list.length) return;

  const rects = new Map<string, Rect>();
  for (const it of items()) if (!it.hidden) rects.set(it.id, stageRectOf(it));

  const visible = list
    .map((f) => {
      const fromRect = rects.get(f.from);
      const toRect = rects.get(f.to);
      if (!fromRect || !toRect) return null;
      return { f, fromRect, toRect, ...autoFlowPorts(fromRect, toRect, f.fromPort, f.toPort) };
    })
    .filter((x): x is NonNullable<typeof x> => x !== null);
  if (!visible.length) return;

  const slots = computeEdgeSlots(
    visible.map((v) => ({
      id: v.f.id,
      from: v.f.from,
      to: v.f.to,
      fromPort: v.fromPort,
      toPort: v.toPort,
      fromRect: v.fromRect,
      toRect: v.toRect,
    })),
  );

  const cs = getComputedStyle(layer());
  const accent = cs.getPropertyValue("--film").trim() || "#007aff";
  const ink = cs.getPropertyValue("--bd-ink").trim() || "#1e1e1e";
  const dark = ink === "#f2f2f2";

  ctx.save();
  ctx.scale(k, k);
  ctx.lineCap = "round";
  ctx.lineJoin = "round";

  const labelQueue: { id: string; label: string; col: string; pt: Pt; w: number; h: number }[] = [];

  for (const v of visible) {
    const { f } = v;
    const slot = slots.get(f.id) ?? { from: 0, to: 0 };
    const geo = buildFlowPath(
      portAnchor(v.fromRect, v.fromPort, slot.from),
      v.fromPort,
      portAnchor(v.toRect, v.toPort, slot.to),
      v.toPort,
      f.route,
      f.arrow,
      f.width,
    );
    const col = f.color || accent;
    ctx.save();
    ctx.strokeStyle = col;
    ctx.fillStyle = col;
    ctx.lineWidth = f.width;
    if (f.style === "dashed" || f.style === "animated") ctx.setLineDash([7, 5]);
    ctx.stroke(new Path2D(geo.line));
    ctx.setLineDash([]);
    if (geo.headEnd) ctx.fill(new Path2D(geo.headEnd));
    if (geo.headStart) ctx.fill(new Path2D(geo.headStart));
    ctx.restore();

    if (drawLabels && f.label.trim()) {
      ctx.font = wordsFont(12);
      const tw = ctx.measureText(f.label).width;
      labelQueue.push({ id: f.id, label: f.label, col, pt: geo.mid, w: tw + 18, h: 24 });
    }
  }

  if (labelQueue.length) {
    const placed = spreadPillCenters(labelQueue);
    for (const item of labelQueue) {
      const [mx, my] = placed.get(item.id) ?? item.pt;
      ctx.save();
      ctx.font = wordsFont(12);
      ctx.beginPath();
      ctx.roundRect(mx - item.w / 2, my - item.h / 2, item.w, item.h, 12);
      ctx.fillStyle = dark ? "rgba(28,36,48,0.92)" : "rgba(255,255,255,0.94)";
      ctx.fill();
      ctx.lineWidth = 1.2;
      ctx.strokeStyle = item.col;
      ctx.stroke();
      ctx.fillStyle = ink;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(item.label, mx, my + 0.5);
      ctx.restore();
    }
  }
  ctx.restore();
}

/** Label of an endpoint item for menus & inspectors. */
export const flowEndpointName = (id: string): string => {
  const it = itemById(id);
  return it ? itemName(it) : "?";
};
