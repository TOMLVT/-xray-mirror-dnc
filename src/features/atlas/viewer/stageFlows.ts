/**
 * Figma / FigJam-style flow connectors between detached structure cards (StageClone) and frames (StageFrame)
 * on the 3D model stage. Reuses the pure flow geometry & styling engine from board/flowModel.ts.
 */

import { $, el } from "../app/dom";
import { state, tr } from "../app/state";
import { board } from "../board/board";
import {
  autoFlowPorts, buildFlowPath, computeEdgeSlots, DEFAULT_FLOW, FLOW_ARROWS, FLOW_LABEL_MAX, FLOW_PALETTE, FLOW_PORTS, FLOW_ROUTES, FLOW_STYLES,
  type FlowConnector, type FlowGeometry, type FlowPort, makeFlow, MAX_FLOWS, nearestFlowPort, portAnchor, previewFlow,
} from "../board/flowModel";
import type { Pt, Rect } from "../board/model";
import { presenting } from "../practice/controller";
import { icon } from "../practice/icons";
import { newId } from "../practice/model";
import { connecting, setTool } from "../practice/tools";
import { openMenu } from "../ui/menu";
import { nameOf } from "../ui/names";
import { toast } from "../ui/toast";
import { cardRect, clearCloneSelection, commitClones, ensureCardsLayer, hoveredClone } from "./clones";
import { frameScreenRect, hoveredFrame } from "./frames";
import { frameById, picked, setStageFlows, stageClones, stageFlows, stageFrames } from "./stagePage";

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

interface StageFlowDrag {
  kind: "new" | "reconnect";
  pointerId: number;
  anchorId: string;
  anchorPort: FlowPort;
  movingEnd: "from" | "to";
  flowId?: string;
  targetId: string | null;
  targetPort?: FlowPort;
  cursor: Pt;
  fromTool: boolean;
}

let svg: SVGSVGElement | null = null;
let labelsBox: HTMLElement | null = null;
let portsBox: HTMLElement | null = null;
let previewLine: SVGPathElement | null = null;
let previewHead: SVGPathElement | null = null;
const flowDoms = new Map<string, FlowDom>();
const portBtns = new Map<string, HTMLButtonElement>();
const geometries = new Map<string, FlowGeometry>();
let handleFrom: HTMLButtonElement | null = null;
let handleTo: HTMLButtonElement | null = null;
let quickBar: HTMLElement | null = null;
let quickBarKey: string | null = null;
let inlineEditor: HTMLInputElement | null = null;
let editingFlowId: string | null = null;
let hoverFlowId: string | null = null;
let drag: StageFlowDrag | null = null;
let escBound = false;

export const stageFlowDropTarget = (): string | null => drag?.targetId ?? null;
export const isStageFlowDragging = (): boolean => drag !== null;
export const isEditingStageFlowLabel = (): boolean => editingFlowId !== null;
export const selectedStageFlowId = (): string | null => picked.flow;

function stageFlowById(id: string | null | undefined): FlowConnector | undefined {
  return id ? stageFlows().find((f) => f.id === id) : undefined;
}

function nodeName(id: string): string {
  const f = frameById(id);
  if (f) return f.name;
  const c = stageClones().find((x) => x.id === id);
  if (c && state.atlas) {
    const ci = state.atlas.findById(c.concept);
    if (ci >= 0) return nameOf(ci);
  }
  return "?";
}

function nodeRect(id: string): Rect | null {
  return cardRect(id) ?? frameScreenRect(id);
}

function ensureHosts(): void {
  if (svg && svg.isConnected) return;
  const layer = ensureCardsLayer();
  svg = document.createElementNS(SVG_NS, "svg");
  svg.setAttribute("class", "bd-flows stage-flows");
  svg.setAttribute("aria-hidden", "true");
  previewLine = document.createElementNS(SVG_NS, "path");
  previewLine.setAttribute("class", "bd-flow-preview");
  previewLine.style.display = "none";
  previewHead = document.createElementNS(SVG_NS, "path");
  previewHead.setAttribute("class", "bd-flow-preview-head");
  previewHead.style.display = "none";
  svg.append(previewLine, previewHead);

  labelsBox = el("div", { class: "bd-flow-labels stage-flow-labels" });
  portsBox = el("div", { class: "bd-flow-ports stage-flow-ports" });
  layer.append(svg, labelsBox, portsBox);

  if (!escBound) {
    escBound = true;
    window.addEventListener(
      "keydown",
      (e) => {
        if (e.key !== "Escape" || !drag) return;
        e.stopImmediatePropagation();
        e.preventDefault();
        cancelStageFlowDrag();
        if (connecting()) setTool("select");
      },
      true,
    );
  }
}

// ---- CRUD ----

export function selectStageFlow(id: string | null): void {
  const next = id && stageFlowById(id) ? id : null;
  if (next === picked.flow && !picked.clones.size && !picked.frame) return;
  clearCloneSelection();
  picked.flow = next;
  state.renderer.requestRender();
}

export function addStageFlow(
  from: string,
  to: string,
  opts: Partial<Omit<FlowConnector, "id" | "from" | "to">> = {},
): FlowConnector | null {
  if (from === to) return null;
  const list = stageFlows();
  if (list.length >= MAX_FLOWS) {
    toast(tr("flow.full", { n: MAX_FLOWS }));
    return null;
  }
  const f = makeFlow(newId(), from, to, { ...DEFAULT_FLOW, ...opts });
  setStageFlows([...list, f]);
  selectStageFlow(f.id);
  commitClones();
  return f;
}

export function updateStageFlow(id: string, patch: Partial<Omit<FlowConnector, "id">>, commit = true): void {
  const f = stageFlowById(id);
  if (!f) return;
  Object.assign(f, patch);
  if (commit) commitClones();
  else state.renderer.requestRender();
}

export function flipStageFlow(id: string): void {
  const f = stageFlowById(id);
  if (!f) return;
  [f.from, f.to] = [f.to, f.from];
  const fp = f.fromPort;
  const tp = f.toPort;
  if (tp) f.fromPort = tp;
  else delete f.fromPort;
  if (fp) f.toPort = fp;
  else delete f.toPort;
  commitClones();
}

export function removeStageFlow(id: string | null = picked.flow): void {
  if (!id) return;
  const list = stageFlows();
  const next = list.filter((f) => f.id !== id);
  if (next.length === list.length) return;
  setStageFlows(next);
  if (picked.flow === id) picked.flow = null;
  if (hoverFlowId === id) hoverFlowId = null;
  commitClones();
}

// ---- hit testing ----

interface SnapHit {
  id: string;
  port: FlowPort;
  point: Pt;
}

function findTarget(sx: number, sy: number, excludeId: string): SnapHit | null {
  const clones = [...stageClones()].reverse().filter((c) => c.id !== excludeId);
  const frames = [...stageFrames()].reverse().filter((f) => f.id !== excludeId);

  let bestDirect: { hit: SnapHit; dist: number; isFrame: boolean } | null = null;
  for (const [list, isFrame] of [[clones.map((c) => c.id), false], [frames.map((f) => f.id), true]] as const) {
    for (const id of list) {
      const r = nodeRect(id);
      if (!r) continue;
      const near = nearestFlowPort(r, [sx, sy]);
      if (near.dist <= 20) {
        if (!bestDirect || (!isFrame && bestDirect.isFrame) || (isFrame === bestDirect.isFrame && near.dist < bestDirect.dist)) {
          bestDirect = { hit: { id, port: near.port, point: near.point }, dist: near.dist, isFrame };
        }
      }
    }
  }
  if (bestDirect) return bestDirect.hit;

  for (const c of clones) {
    const r = cardRect(c.id);
    if (r && sx >= r.l - 10 && sx <= r.r + 10 && sy >= r.t - 10 && sy <= r.b + 10) {
      const near = nearestFlowPort(r, [sx, sy]);
      return { id: c.id, port: near.port, point: near.point };
    }
  }
  for (const f of frames) {
    const r = frameScreenRect(f.id);
    if (r && sx >= r.l - 12 && sx <= r.r + 12 && sy >= r.t - 12 && sy <= r.b + 12) {
      const near = nearestFlowPort(r, [sx, sy]);
      return { id: f.id, port: near.port, point: near.point };
    }
  }
  return null;
}

/** Find a card or frame under stage client coords to start drawing a flow when Connector tool is active. */
export function findStageFlowSource(clientX: number, clientY: number): SnapHit | null {
  const b = state.renderer.canvas.getBoundingClientRect();
  return findTarget(clientX - b.left, clientY - b.top, "");
}

// ---- drag to connect ----

function stageCoords(clientX: number, clientY: number): Pt {
  const b = state.renderer.canvas.getBoundingClientRect();
  return [clientX - b.left, clientY - b.top];
}

export function startStageFlowDrag(
  e: PointerEvent,
  opts:
    | { kind: "new"; fromId: string; fromPort: FlowPort; fromTool?: boolean }
    | { kind: "reconnect"; flowId: string; end: "from" | "to" },
): void {
  if (e.button !== 0 || presenting) return;
  ensureHosts();
  closeInlineLabel(true);

  let anchorId: string;
  let anchorPort: FlowPort;
  let movingEnd: "from" | "to";
  let flowId: string | undefined;
  let fromTool = false;

  if (opts.kind === "new") {
    if (!nodeRect(opts.fromId)) return;
    anchorId = opts.fromId;
    anchorPort = opts.fromPort;
    movingEnd = "to";
    fromTool = Boolean(opts.fromTool);
  } else {
    const fl = stageFlowById(opts.flowId);
    const geo = geometries.get(opts.flowId);
    if (!fl || !geo) return;
    flowId = fl.id;
    movingEnd = opts.end;
    anchorId = opts.end === "to" ? fl.from : fl.to;
    anchorPort = opts.end === "to" ? geo.fromPort : geo.toPort;
  }

  e.preventDefault();
  e.stopPropagation();

  drag = {
    kind: opts.kind,
    pointerId: e.pointerId,
    anchorId,
    anchorPort,
    movingEnd,
    flowId,
    targetId: null,
    cursor: stageCoords(e.clientX, e.clientY),
    fromTool,
  };
  $("#stage").classList.add("flow-connecting");

  const update = (ev: PointerEvent): void => {
    if (!drag || ev.pointerId !== drag.pointerId) return;
    const pt = stageCoords(ev.clientX, ev.clientY);
    drag.cursor = pt;
    const hit = findTarget(pt[0], pt[1], drag.anchorId);
    drag.targetId = hit?.id ?? null;
    drag.targetPort = hit?.port;
    state.renderer.requestRender();
  };

  const end = (ev: PointerEvent): void => {
    if (!drag || ev.pointerId !== drag.pointerId) return;
    const finished = drag;
    window.removeEventListener("pointermove", update);
    window.removeEventListener("pointerup", end);
    window.removeEventListener("pointercancel", end);
    finishDrag(finished, ev.type === "pointerup");
  };

  window.addEventListener("pointermove", update);
  window.addEventListener("pointerup", end);
  window.addEventListener("pointercancel", end);
  update(e);
}

function finishDrag(d: StageFlowDrag, committed: boolean): void {
  drag = null;
  $("#stage").classList.remove("flow-connecting");
  if (previewLine && previewHead) previewLine.style.display = previewHead.style.display = "none";

  if (committed && d.targetId && d.targetId !== d.anchorId) {
    if (d.kind === "new") {
      addStageFlow(d.anchorId, d.targetId, { fromPort: d.anchorPort, toPort: d.targetPort });
      if (d.fromTool) setTool("select");
      return;
    }
    if (d.kind === "reconnect" && d.flowId) {
      updateStageFlow(
        d.flowId,
        d.movingEnd === "to" ? { to: d.targetId, toPort: d.targetPort } : { from: d.targetId, fromPort: d.targetPort },
        true,
      );
      return;
    }
  }
  state.renderer.requestRender();
}

export function cancelStageFlowDrag(): void {
  if (!drag) return;
  drag = null;
  $("#stage").classList.remove("flow-connecting");
  if (previewLine && previewHead) previewLine.style.display = previewHead.style.display = "none";
  state.renderer.requestRender();
}

// ---- inline label editor ----

export function editStageFlowLabel(flowId: string): void {
  const fl = stageFlowById(flowId);
  const geo = geometries.get(flowId);
  if (!fl || !geo || !labelsBox || presenting) return;
  closeInlineLabel(true);
  selectStageFlow(flowId);
  editingFlowId = flowId;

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

  labelsBox.appendChild(input);
  inlineEditor = input;
  state.renderer.requestRender();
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
  const fl = stageFlowById(id);
  if (save && fl && next !== fl.label) updateStageFlow(id, { label: next }, true);
  else state.renderer.requestRender();
}

// ---- context menu & floating toolbar ----

function stageFlowMenu(f: FlowConnector, at: { x: number; y: number }): void {
  const { id } = f;
  openMenu(at, [
    { label: tr("flow.editLabel"), keys: "Enter", run: () => editStageFlowLabel(id) },
    { label: tr("flow.flip"), run: () => flipStageFlow(id) },
    "-",
    ...FLOW_ROUTES.map((r) => ({
      label: `${tr("flow.route")}: ${tr(`flow.route.${r}` as never)}`,
      checked: f.route === r,
      run: () => updateStageFlow(id, { route: r }),
    })),
    "-",
    ...FLOW_STYLES.map((s) => ({
      label: `${tr("flow.style")}: ${tr(`flow.style.${s}` as never)}`,
      checked: f.style === s,
      run: () => updateStageFlow(id, { style: s }),
    })),
    "-",
    { label: tr("flow.delete"), keys: "Del", danger: true, run: () => removeStageFlow(id) },
  ]);
}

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
  if (!portsBox) return;
  if (!fl || !geo || presenting || drag || editingFlowId) {
    if (quickBar) quickBar.hidden = true;
    quickBarKey = null;
    return;
  }
  const key = `${fl.id}:${fl.route}:${fl.style}:${fl.arrow}:${fl.color}`;
  if (!quickBar) {
    quickBar = el("div", { class: "bd-flow-bar", role: "toolbar", "aria-label": tr("flow.title") });
    quickBar.addEventListener("pointerdown", (e) => e.stopPropagation());
    portsBox.appendChild(quickBar);
  }
  quickBar.hidden = false;
  if (quickBarKey !== key) {
    quickBarKey = key;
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
        updateStageFlow(id, { color: p.hex });
      });
      swatches.appendChild(sw);
    }
    quickBar.replaceChildren(
      swatches,
      el("span", { class: "bd-fb-sep" }),
      btn(icon(ROUTE_ICON[fl.route]), `${tr("flow.route")}: ${tr(`flow.route.${fl.route}` as never)}`, () =>
        updateStageFlow(id, { route: nextOf(FLOW_ROUTES, fl.route) }),
      ),
      btn(STYLE_SVG[fl.style], `${tr("flow.style")}: ${tr(`flow.style.${fl.style}` as never)}`, () =>
        updateStageFlow(id, { style: nextOf(FLOW_STYLES, fl.style) }),
      ),
      btn(ARROW_SVG[fl.arrow], `${tr("flow.arrow")}: ${tr(`flow.arrow.${fl.arrow}` as never)}`, () =>
        updateStageFlow(id, { arrow: nextOf(FLOW_ARROWS, fl.arrow) }),
      ),
      btn(icon("flowFlip"), tr("flow.flip"), () => flipStageFlow(id)),
      btn(icon("text"), tr("flow.editLabel"), () => editStageFlowLabel(id)),
      el("span", { class: "bd-fb-sep" }),
      btn(icon("trash"), tr("flow.delete"), () => removeStageFlow(id), "danger"),
    );
  }
  const stageW = state.renderer.canvas.clientWidth;
  const stageH = state.renderer.canvas.clientHeight;
  const bw = quickBar.offsetWidth || 310;
  const bh = quickBar.offsetHeight || 36;
  const left = Math.max(12, Math.min(stageW - bw - 12, geo.mid[0] - bw / 2));
  const above = geo.mid[1] - bh - (fl.label ? 24 : 16);
  const top = above >= 68 ? above : Math.min(stageH - bh - 12, geo.mid[1] + (fl.label ? 24 : 16));
  quickBar.style.transform = `translate(${Math.round(left)}px, ${Math.round(top)}px)`;
}

function ensureFlowDom(f: FlowConnector): FlowDom {
  let d = flowDoms.get(f.id);
  if (d) return d;
  const { id } = f;
  const group = document.createElementNS(SVG_NS, "g");
  group.setAttribute("class", "bd-flow-g");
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
  const pill = el("button", { type: "button", class: "bd-flow-pill" }) as HTMLButtonElement;

  const onEnter = (): void => {
    if (drag || hoverFlowId === id) return;
    hoverFlowId = id;
    state.renderer.requestRender();
  };
  const onLeave = (): void => {
    if (hoverFlowId !== id) return;
    hoverFlowId = null;
    state.renderer.requestRender();
  };
  const onDown = (e: PointerEvent): void => {
    if (presenting || drag) return;
    e.stopPropagation();
    if (e.button === 0) selectStageFlow(id);
    else if (e.button === 2) {
      e.preventDefault();
      selectStageFlow(id);
      const cur = stageFlowById(id);
      if (cur) stageFlowMenu(cur, { x: e.clientX, y: e.clientY });
    }
  };
  const onDbl = (e: MouseEvent): void => {
    if (presenting) return;
    e.stopPropagation();
    editStageFlowLabel(id);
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
  svg!.insertBefore(group, previewLine);
  labelsBox!.appendChild(pill);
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
    "data-stage-port-node": nodeId,
    title: tr("flow.connectHint"),
    "aria-label": tr("flow.connectHint"),
  }) as HTMLButtonElement;
  b.addEventListener("pointerdown", (e) => {
    if (e.button !== 0 || presenting) return;
    startStageFlowDrag(e, { kind: "new", fromId: nodeId, fromPort: port, fromTool: connecting() });
  });
  portsBox!.appendChild(b);
  portBtns.set(key, b);
  return b;
}

function syncHandles(fl: FlowConnector | null, geo: FlowGeometry | null): void {
  if (!portsBox) return;
  const show = Boolean(fl && geo && !presenting && !drag);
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
      if (e.button !== 0 || !picked.flow) return;
      startStageFlowDrag(e, { kind: "reconnect", flowId: picked.flow, end });
    });
    portsBox!.appendChild(b);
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

/** Sync all stage flows, labels, ports, and handles; called from syncCloneCards() after every frame. */
export function syncStageFlows(): void {
  const on = Boolean(state.atlas) && state.mode === "explore" && !board.on && !board.inBody && !state.split.open;
  const list = on ? stageFlows() : [];
  const clones = on ? stageClones() : [];
  const frames = on ? stageFrames() : [];
  const hasAny = on && (list.length > 0 || clones.length > 0 || frames.length > 0);
  if (!hasAny) {
    if (svg) {
      for (const d of flowDoms.values()) {
        d.group.remove();
        d.pill.remove();
      }
      flowDoms.clear();
      for (const b of portBtns.values()) b.remove();
      portBtns.clear();
      geometries.clear();
      if (handleFrom) handleFrom.hidden = true;
      if (handleTo) handleTo.hidden = true;
      if (quickBar) quickBar.hidden = true;
      if (previewLine && previewHead) previewLine.style.display = previewHead.style.display = "none";
    }
    return;
  }

  ensureHosts();
  const visible = list
    .map((f) => {
      const fromRect = nodeRect(f.from);
      const toRect = nodeRect(f.to);
      if (!fromRect || !toRect) return null;
      return { f, fromRect, toRect, ...autoFlowPorts(fromRect, toRect, f.fromPort, f.toPort) };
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

  for (const v of visible) {
    const { f } = v;
    seenFlows.add(f.id);
    const d = ensureFlowDom(f);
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
    geometries.set(f.id, geo);

    const reconnectingThis = drag?.kind === "reconnect" && drag.flowId === f.id;
    const selected = !presenting && picked.flow === f.id;
    const hovered = !presenting && !drag && hoverFlowId === f.id;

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
      d.pill.title = `${nodeName(f.from)} → ${nodeName(f.to)}`;
      d.pill.classList.toggle("on", selected);
      d.pill.classList.toggle("hover", hovered);
      d.pill.style.transform = `translate(${geo.mid[0].toFixed(1)}px, ${geo.mid[1].toFixed(1)}px) translate(-50%, -50%)`;
    }
  }

  for (const [id, d] of flowDoms) {
    if (seenFlows.has(id)) continue;
    d.group.remove();
    d.pill.remove();
    flowDoms.delete(id);
  }

  if (inlineEditor && editingFlowId) {
    const geo = geometries.get(editingFlowId);
    if (geo) {
      inlineEditor.style.left = `${geo.mid[0]}px`;
      inlineEditor.style.top = `${geo.mid[1]}px`;
    }
  }

  // Live preview curve
  if (drag && previewLine && previewHead) {
    const anchorRect = nodeRect(drag.anchorId);
    if (anchorRect) {
      const a = portAnchor(anchorRect, drag.anchorPort);
      const targetRect = drag.targetId ? nodeRect(drag.targetId) : null;
      const snapPt = targetRect && drag.targetPort ? portAnchor(targetRect, drag.targetPort) : drag.cursor;
      const existing = drag.kind === "reconnect" && drag.flowId ? stageFlowById(drag.flowId) : undefined;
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

  // Anchor ports on hovered/selected cards & frames (or all when Connector tool or flow drag is active)
  const portNodeIds = new Set<string>();
  const flowTool = connecting();
  if (!presenting) {
    if (flowTool || drag) {
      for (const c of clones) portNodeIds.add(c.id);
      for (const f of frames) portNodeIds.add(f.id);
    } else {
      const hc = hoveredClone();
      if (hc) portNodeIds.add(hc);
      const hf = hoveredFrame();
      if (hf) portNodeIds.add(hf);
      if (picked.clones.size === 1) portNodeIds.add([...picked.clones][0]);
      if (picked.frame) portNodeIds.add(picked.frame);
    }
  }

  const seenPorts = new Set<string>();
  for (const nodeId of portNodeIds) {
    const r = nodeRect(nodeId);
    if (!r || Math.max(r.r - r.l, r.b - r.t) < 20) continue;
    for (const port of FLOW_PORTS) {
      const key = `${nodeId}:${port}`;
      seenPorts.add(key);
      const b = ensurePortButton(nodeId, port);
      const [px, py] = portAnchor(r, port);
      b.style.left = `${px}px`;
      b.style.top = `${py}px`;
      b.classList.toggle("active", drag !== null && drag.anchorId === nodeId && drag.anchorPort === port);
      b.classList.toggle("snap", drag !== null && drag.targetId === nodeId && drag.targetPort === port);
    }
  }
  for (const [key, b] of portBtns) {
    if (seenPorts.has(key)) continue;
    b.remove();
    portBtns.delete(key);
  }

  const pickedFl = picked.flow ? stageFlowById(picked.flow) ?? null : null;
  const pickedGeo = pickedFl ? geometries.get(pickedFl.id) ?? null : null;
  syncHandles(pickedFl, pickedGeo);
  syncQuickBar(pickedFl, pickedGeo);
}

/** Paint visible stage flows onto a Canvas2D context for saveImage() PNG export. */
export function paintStageFlows(ctx: CanvasRenderingContext2D, k: number, dark: boolean, face: string): void {
  if (board.on || board.inBody || state.split.open) return;
  const list = stageFlows();
  if (!list.length) return;
  const visible = list
    .map((f) => {
      const fromRect = nodeRect(f.from);
      const toRect = nodeRect(f.to);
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
  const accent = getComputedStyle(document.documentElement).getPropertyValue("--film").trim() || "#007aff";
  const ink = dark ? "#f2f2f2" : "#1e1e1e";

  ctx.save();
  ctx.scale(k, k);
  ctx.lineCap = "round";
  ctx.lineJoin = "round";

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

    if (f.label.trim()) {
      ctx.save();
      ctx.font = `500 12px ${face}`;
      const tw = ctx.measureText(f.label).width;
      const pw = tw + 18;
      const ph = 24;
      const [mx, my] = geo.mid;
      ctx.beginPath();
      ctx.roundRect(mx - pw / 2, my - ph / 2, pw, ph, 12);
      ctx.fillStyle = dark ? "rgba(28,36,48,0.92)" : "rgba(255,255,255,0.94)";
      ctx.fill();
      ctx.lineWidth = 1.2;
      ctx.strokeStyle = col;
      ctx.stroke();
      ctx.fillStyle = ink;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(f.label, mx, my + 0.5);
      ctx.restore();
    }
  }
  ctx.restore();
}
