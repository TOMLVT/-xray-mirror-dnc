/**
 * Detached 3D structure copies placed in empty space beside the main body on a 3D model page.
 * Supports copy/paste (Ctrl+C / Ctrl+V / right-click), duplicate (Ctrl+D), 3D dragging,
 * independent 3D rotation, scaling, focusing, and undo/redo persistence in practice files.
 * The frames that gather them are in frames.ts.
 */

import { $ } from "../app/dom";
import { catName, state, tr } from "../app/state";
import { board, copyConceptToBoard, tints } from "../board/board";
import { elementColor, type Rgb } from "../data/model";
import { at } from "../i18n";
import { marksChanged, presenting } from "../practice/controller";
import { newId } from "../practice/model";
import { SplitDetailPopup } from "../split/detailPopup";
import { defaultFlowLinks } from "../split/flows";
import { LINK_COLOR } from "../split/links";
import type { Plan } from "../split/plan";
import { setCommentsOpen } from "../ui/comments";
import { showInspector } from "../ui/inspector";
import { applyVisibility, ensureVisible } from "../ui/layers";
import { nameOf } from "../ui/names";
import { detailPanels } from "../ui/structureInfo";
import { toast, toastDone } from "../ui/toast";
import { markTree } from "../ui/tree";
import { dropInFrame, forgetCopied, framePanels, syncFrames } from "./frames";
import { stageFlowDropTarget, syncStageFlows } from "./stageFlows";
import { cameraBasis, type ExtraItem } from "./renderer";
import { paintMark, select } from "./selection";
import { planOf } from "./splitMode";
import { buildCloneTransform, cloneWorldBox, facedModel, FRONT, MAX_CLONE_SCALE, MAX_CLONES, MIN_CLONE_SCALE, onPlane, type StageClone } from "./cloneModel";
import { facing, frameById, holdStage, picked, setStage, stageClones, toPage, toWorld, wayOnPage } from "./stagePage";
export { stageClones } from "./stagePage";
export { buildCloneTransform, cloneOk, cloneWorldBox, MAX_CLONES, type StageClone } from "./cloneModel";

// ---- runtime state ----

interface CloneClipboard {
  source: string;
  concept: string;
  meshes?: string[];
  label?: string;
  splitSource?: string;
  splitLayer?: string;
  yaw: number;
  pitch: number;
  roll?: number;
  scale: number;
  cardSize?: [number, number];
}

let clipboard: CloneClipboard | null = null;
let pasteCount = 0;
let hoveredCloneId: string | null = null;
/** Last pointer position inside the 3D canvas (for Figma-style Ctrl+V at cursor / current view). */
let lastStagePointer: { x: number; y: number } | null = null;

export function setStagePointer(pt: { x: number; y: number } | null): void {
  lastStagePointer = pt;
}
/** Rendered clone list matching `state.renderer.extras` indices. */
let renderedClones: { clone: StageClone; rawBox: number[]; model: Float32Array }[] = [];

interface CardRect {
  l: number;
  t: number;
  r: number;
  b: number;
}
interface CloneCardDom {
  root: HTMLDivElement;
  name: HTMLDivElement;
  inspect: HTMLButtonElement;
  dim: HTMLSpanElement;
  rect: CardRect | null;
  meshSize: { w: number; h: number } | null;
}

export type ResizeDir = "nw" | "ne" | "sw" | "se" | "n" | "s" | "e" | "w";
const CORNERS: ResizeDir[] = ["nw", "ne", "sw", "se"];
const EDGES: ResizeDir[] = ["n", "s", "e", "w"];
const MIN_CARD_PX = 88;
/** Room round the structure in its card, and the least a card takes up on its own. */
const PAD_PX = 18;
const CARD_PX = 116;
const MAX_CARD_PX = 960;

export const INSPECT_SVG =
  '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15 3h6v6M9 21H3v-6M21 3l-7 7M3 21l7-7"/></svg>';
let cardsLayer: HTMLDivElement | null = null;
const cardDoms = new Map<string, CloneCardDom>();
let detailPopup: SplitDetailPopup | null = null;
/** How what the popup shows is found in the body; -1 is the whole. */
let seeInBody: ((ci: number) => void) | null = null;

export function ensureCardsLayer(): HTMLDivElement {
  if (!cardsLayer) {
    cardsLayer = document.createElement("div");
    cardsLayer.className = "clone-cards-layer";
    $("#stage").appendChild(cardsLayer);
  }
  return cardsLayer;
}

function getDetailPopup(): SplitDetailPopup {
  if (!detailPopup) {
    detailPopup = new SplitDetailPopup({
      locale: () => state.locale,
      nameOf,
      nameOfLayer: (layer) => ("concept" in layer.label ? nameOf(layer.label.concept) : "cat" in layer.label ? catName(layer.label.cat) : layer.label.text[state.locale]),
      linkColor: (k) => LINK_COLOR[k],
      panels: detailPanels,
      onSeeInBody: (ci) => seeInBody?.(ci),
      onSelectConcept: () => undefined,
      onComment: (_idx, layerName) => {
        setCommentsOpen(true, layerName);
      },
    });
  }
  return detailPopup;
}

let meshKeyCache: { atlas: unknown; keys: Map<string, number> } | null = null;
let stageSplitTints: { atlas: unknown; bySource: Map<string, Map<number, Rgb>> } | null = null;

/** Resolve the atlas mesh indices rendered for a StageClone (custom split-layer subset or whole concept). */
export function cloneEls(c: StageClone): number[] {
  const a = state.atlas;
  if (!a) return [];
  if (c.meshes?.length) {
    if (meshKeyCache?.atlas !== a) meshKeyCache = { atlas: a, keys: new Map(a.elements.map((e, i) => [e.k, i])) };
    const els: number[] = [];
    for (const k of c.meshes) {
      const idx = meshKeyCache.keys.get(k);
      if (idx !== undefined) els.push(idx);
    }
    if (els.length) return els;
  }
  const ci = a.findById(c.concept);
  return ci >= 0 ? a.concepts[ci].el : [];
}

/** Localized display name of a StageClone (following split-plan layer names when split from an organ). */
export function cloneName(c: StageClone): string {
  const a = state.atlas;
  if (a && c.splitSource && c.splitLayer) {
    const plan = planOf(a.findById(c.splitSource));
    const layer = plan?.layers.find((l) => l.id === c.splitLayer);
    if (layer) return state.split.nameOfLayer(layer);
  }
  if (c.label) return c.label;
  if (a) {
    const ci = a.findById(c.concept);
    if (ci >= 0) return nameOf(ci);
  }
  return c.concept;
}

/** Per-mesh textbook colour overrides for a StageClone created from an anatomical split plan. */
function cloneTints(c: StageClone): ReadonlyMap<number, Rgb> | undefined {
  const a = state.atlas;
  if (!a || !c.splitSource) return undefined;
  if (stageSplitTints?.atlas !== a) stageSplitTints = { atlas: a, bySource: new Map() };
  let map = stageSplitTints.bySource.get(c.splitSource);
  if (!map) {
    const plan = planOf(a.findById(c.splitSource));
    if (!plan?.colors.size) return undefined;
    map = new Map(tints());
    for (const [elIdx, rgb] of plan.colors) map.set(elIdx, rgb);
    stageSplitTints.bySource.set(c.splitSource, map);
  }
  return map;
}

/** Open the interactive 3D detail popup for a pasted clone card (with full split-plan notes & flows when split). */
export function inspectClone(id: string): void {
  const c = stageClones().find((x) => x.id === id);
  if (!c) return;
  const see = (ci: number): void => select(ci >= 0 ? ci : (state.atlas?.findById(c.concept) ?? -1), { focus: true });
  if (c.splitSource && c.splitLayer && state.atlas) {
    const plan = planOf(state.atlas.findById(c.splitSource));
    const idx = plan?.layers.findIndex((l) => l.id === c.splitLayer) ?? -1;
    if (plan && idx >= 0) {
      inspectPlanLayer(plan, idx, see);
      return;
    }
  }
  inspectStructure(id, c.concept, c.meshes?.length ? cloneEls(c) : undefined, see);
}
/** The same for a card on a board, which may show only some of the meshes. */
export function inspectStructure(id: string, concept: string, some: number[] | undefined, see: (ci: number) => void, opts?: { inBody?: boolean }): void {
  const a = state.atlas;
  const g = state.loaded?.geometry;
  if (!a || !g) return;
  const ci = a.findById(concept);
  const els = some ?? a.concepts[ci]?.el ?? [];
  if (!els.length) return;
  seeInBody = see;
  const plan: Plan = {
    ci,
    order: "depth",
    layers: [{ id, label: ci >= 0 ? { concept: ci } : concept === "body" ? { text: { vi: at("vi", "board.body"), en: at("en", "board.body") } } : { cat: concept.replace("layer:", "") }, note: null, els, color: elementColor(a, els[0]) }],
    links: [],
    sources: [],
    strays: [],
    colors: new Map(tints()),
  };
  getDetailPopup().open(plan, 0, a, g, [], opts);
}

/** Open the interactive 3D detail popup on a specific layer of a split plan (with notes, colours, and flows). */
export function inspectPlanLayer(plan: Plan, layerIndex: number, see: (ci: number) => void, opts?: { inBody?: boolean }): void {
  const a = state.atlas;
  const g = state.loaded?.geometry;
  if (!a || !g || layerIndex < 0 || layerIndex >= plan.layers.length) return;
  seeInBody = see;
  getDetailPopup().open(plan, layerIndex, a, g, defaultFlowLinks(plan.links), opts);
}

/** Where a card is written to be on the page, as seen from the front. One in a frame goes with the frame. */
export function pagePos(c: StageClone): [number, number, number] {
  const f = c.at && frameById(c.frame);
  return f ? onPlane(f.pos, c.at!, FRONT) : c.pos;
}
/** Where it is in the world now: cards face the viewer, and stay in place while the body turns. */
export const clonePos = (c: StageClone): [number, number, number] => toWorld(pagePos(c));

/** The last one picked. */
export const selectedCloneId = (): string | null => [...picked.clones].at(-1) ?? null;
export const selectedClone = (): StageClone | null => stageClones().find((c) => c.id === selectedCloneId()) ?? null;
export const selectedClones = (): StageClone[] => stageClones().filter((c) => picked.clones.has(c.id));
export const cloneAt = (extraIndex: number): StageClone | null => renderedClones[extraIndex]?.clone ?? null;

/** Find the topmost pasted clone card covering a client coordinate. */
export function cloneAtScreen(clientX: number, clientY: number): StageClone | null {
  if (!renderedClones.length) return null;
  const r = state.renderer.canvas.getBoundingClientRect();
  const x = clientX - r.left;
  const y = clientY - r.top;
  for (let i = renderedClones.length - 1; i >= 0; i--) {
    const { clone } = renderedClones[i];
    const rect = cardDoms.get(clone.id)?.rect;
    if (rect && x >= rect.l && x <= rect.r && y >= rect.t && y <= rect.b) return clone;
  }
  return null;
}

export const hoveredClone = (): string | null => hoveredCloneId;

export function setHoverClone(id: string | null): void {
  if (hoveredCloneId === id) return;
  hoveredCloneId = id;
  for (const [cid, dom] of cardDoms) dom.root.classList.toggle("hover", cid === id);
  state.renderer?.requestRender();
}

/** Nothing beside the body is picked any more, neither cards, frame, nor flow. */
export function clearCloneSelection(): void {
  if (!picked.clones.size && !picked.frame && !picked.flow) return;
  picked.clones.clear();
  picked.frame = null;
  picked.flow = null;
  state.renderer?.requestRender();
}

/** Pick a card; `add` puts it with those picked already, or takes it out again. */
export function selectClone(id: string | null, add = false): void {
  const had = id !== null && picked.clones.has(id);
  if (!add) picked.clones.clear();
  picked.frame = null;
  picked.flow = null;
  if (add && had) picked.clones.delete(id);
  else if (id && stageClones().some((c) => c.id === id)) picked.clones.add(id);
  const c = selectedClone();
  if (c && state.atlas) {
    const ci = state.atlas.findById(c.concept);
    if (ci >= 0) {
      state.selection = ci;
      state.focused = false;
      const els = selectedClones().flatMap((item) => cloneEls(item));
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
  paintMark();
}

export function selectClones(ids: Iterable<string>): void {
  const all = [...ids];
  selectClone(all.pop() ?? null);
  const last = selectedCloneId();
  picked.clones = new Set(last ? [...all, last] : all);
}

/** The meshes of a card, their box in the body, and the way from there to where the card is. */
function solid(c: StageClone): { els: number[]; rawBox: number[]; model: Float32Array; localEye: ExtraItem["localEye"]; tints?: ReadonlyMap<number, Rgb> } | null {
  const a = state.atlas;
  if (!a) return null;
  const els = cloneEls(c);
  const b = els.length ? a.bbox(els) : null;
  if (!b) return null;
  const { model, localEye } = buildCloneTransform([(b[0] + b[3]) / 2, (b[1] + b[4]) / 2, (b[2] + b[5]) / 2], pagePos(c), c.yaw, c.pitch, c.scale, c.roll);
  return { els, rawBox: b, model: facedModel(model, facing()), localEye: (eye) => localEye(toPage(eye)), tints: cloneTints(c) };
}

/** Where a structure and its card are on the stage, in CSS pixels; null behind the camera. */
function cardBox(c: StageClone, rawBox: readonly number[], model: Float32Array): { cx: number; cy: number; w: number; h: number; meshW: number; meshH: number } | null {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  // Project all 8 corners of the transformed bounding box to screen CSS pixels.
  for (let i = 0; i < 8; i++) {
    const x = rawBox[i & 1 ? 3 : 0];
    const y = rawBox[i & 2 ? 4 : 1];
    const z = rawBox[i & 4 ? 5 : 2];
    const p = state.renderer.project([
      model[0] * x + model[4] * y + model[8] * z + model[12],
      model[1] * x + model[5] * y + model[9] * z + model[13],
      model[2] * x + model[6] * y + model[10] * z + model[14],
    ]);
    if (!p) continue;
    minX = Math.min(minX, p[0]);
    maxX = Math.max(maxX, p[0]);
    minY = Math.min(minY, p[1]);
    maxY = Math.max(maxY, p[1]);
  }
  if (minX > maxX) return null;
  const meshW = maxX - minX;
  const meshH = maxY - minY;
  let w = Math.max(meshW + PAD_PX * 2, CARD_PX);
  let h = Math.max(meshH + PAD_PX * 2, CARD_PX);
  let cx = (minX + maxX) / 2;
  let cy = (minY + maxY) / 2;
  if (c.cardSize) {
    const pos = clonePos(c);
    const s = state.renderer.worldPerPixel(pos);
    const least = c.frame ? 1 : MIN_CARD_PX; // in a frame everything keeps its proportions
    // Turned to a longer side, the structure still fits.
    w = Math.max(least, c.cardSize[0] / s, meshW * 1.06);
    h = Math.max(least, c.cardSize[1] / s, meshH * 1.06);
    const mid = c.frame && state.renderer.project(pos);
    if (mid) [cx, cy] = mid;
  }
  return { cx, cy, w, h, meshW, meshH };
}

/** The size a card has on the screen now, in world metres. */
export function cardMetres(c: StageClone): [number, number] {
  const s = solid(c);
  const b = s && cardBox(c, s.rawBox, s.model);
  const k = state.renderer.worldPerPixel(clonePos(c));
  return b ? [b.w * k, b.h * k] : [CARD_PX * k, CARD_PX * k];
}
export const cardRect = (id: string): CardRect | null => cardDoms.get(id)?.rect ?? null;

/** Sync `state.renderer.extras` before each WebGL draw call. */
export function syncClones(): void {
  const a = state.atlas;
  if (!board.on) state.renderer.panels = []; // those of a board are laid with it
  const shown = Boolean(a) && state.mode === "explore" && !board.on && !board.inBody && !state.split.open;
  holdStage(shown);
  if (!shown) {
    renderedClones = [];
    state.renderer.extras = null;
    return;
  }
  state.renderer.panels = framePanels();
  const extras: ExtraItem[] = [];
  renderedClones = [];
  for (const clone of stageClones()) {
    const s = solid(clone);
    if (!s) continue;
    extras.push({ els: s.els, model: s.model, localEye: s.localEye, selected: false, ...(s.tints && { tints: s.tints }) });
    renderedClones.push({ clone, rawBox: s.rawBox, model: s.model });
  }
  state.renderer.extras = extras.length ? extras : null;
}

/** Position the frosted-glass card frames around each pasted 3D clone; called after every frame. */
export function syncCloneCards(): void {
  syncFrames();
  if (!renderedClones.length) {
    for (const dom of cardDoms.values()) {
      dom.root.hidden = true;
      dom.rect = null;
    }
    syncStageFlows();
    return;
  }
  const layer = ensureCardsLayer();
  const activeIds = new Set<string>();
  const stageW = state.renderer.canvas.clientWidth;
  const stageH = state.renderer.canvas.clientHeight;

  for (const { clone, rawBox, model } of renderedClones) {
    activeIds.add(clone.id);
    let dom = cardDoms.get(clone.id);
    if (!dom) {
      const root = document.createElement("div");
      root.className = "clone-card-box";
      const name = document.createElement("div");
      name.className = "clone-card-name";
      const nameSpan = document.createElement("span");
      name.appendChild(nameSpan);
      const inspect = document.createElement("button");
      inspect.type = "button";
      inspect.className = "split-card-inspect";
      inspect.innerHTML = INSPECT_SVG;
      inspect.addEventListener("pointerdown", (e) => e.stopPropagation());
      inspect.addEventListener("click", (e) => {
        e.stopPropagation();
        inspectClone(clone.id);
      });
      inspect.addEventListener("pointerenter", () => setHoverClone(clone.id));
      inspect.addEventListener("pointerleave", () => setHoverClone(null));

      const { frame, dim } = resizeFrame((h, dir) => bindResizeHandle(h, clone.id, dir));
      root.append(name, inspect, frame);
      layer.appendChild(root);
      dom = { root, name, inspect, dim, rect: null, meshSize: null };
      cardDoms.set(clone.id, dom);
    }
    const cardTitle = cloneName(clone);
    const label = cardTitle ? tr("split.popupOpen", { name: cardTitle }) : "";
    if (dom.inspect.title !== label) {
      dom.inspect.title = label;
      dom.inspect.setAttribute("aria-label", label);
    }
    const showName = Boolean(clone.splitLayer || clone.label || frameById(clone.frame)?.split);
    dom.name.hidden = !showName;
    if (showName) {
      const span = dom.name.firstElementChild as HTMLElement;
      if (span.textContent !== cardTitle) {
        span.textContent = cardTitle;
        span.title = cardTitle;
      }
    }

    const box = cardBox(clone, rawBox, model);
    const gone =
      !box || box.cx + box.w / 2 < 4 || box.cx - box.w / 2 > stageW - 4 || box.cy + box.h / 2 < 4 || box.cy - box.h / 2 > stageH - 4;
    if (gone) {
      dom.root.hidden = true;
      dom.rect = null;
      continue;
    }
    const { w, h } = box;
    dom.meshSize = { w: box.meshW, h: box.meshH };
    const l = box.cx - w / 2;
    const t = box.cy - h / 2;
    dom.rect = { l, t, r: l + w, b: t + h };
    dom.root.hidden = false;
    dom.root.classList.toggle("on", picked.clones.has(clone.id));
    dom.root.classList.toggle("many", picked.clones.size > 1); // sizes are changed one at a time
    dom.root.classList.toggle("small", Math.min(w, h) < 64); // no room for the button
    dom.root.classList.toggle("hover", clone.id === hoveredCloneId);
    dom.root.classList.toggle("flow-drop", clone.id === stageFlowDropTarget());
    dom.root.style.transform = `translate(${l.toFixed(1)}px, ${t.toFixed(1)}px)`;
    dom.root.style.width = `${w.toFixed(1)}px`;
    dom.root.style.height = `${h.toFixed(1)}px`;
    if (showName) dom.name.style.maxWidth = `${Math.max(120, Math.round(w + 40))}px`;
    const dimText = `${Math.round(w)} × ${Math.round(h)}`;
    if (dom.dim.textContent !== dimText) dom.dim.textContent = dimText;
  }

  for (const [id, dom] of cardDoms) {
    if (!activeIds.has(id)) {
      dom.root.remove();
      cardDoms.delete(id);
    }
  }
  syncStageFlows();
}

/** Figma-style selection frame: 4 edge resize strips, 4 corner grips, and W × H pill. */
export function resizeFrame(bind: (handle: HTMLElement, dir: ResizeDir) => void): { frame: HTMLDivElement; dim: HTMLSpanElement } {
  const frame = document.createElement("div");
  frame.className = "clone-frame";
  for (const dir of [...EDGES, ...CORNERS]) {
    const grip = dir.length === 2;
    const handle = document.createElement(grip ? "button" : "div");
    handle.className = `${grip ? "clone-grip" : "clone-edge"} ${dir}`;
    if (handle instanceof HTMLButtonElement) {
      handle.type = "button";
      handle.tabIndex = -1;
    }
    bind(handle, dir);
    frame.appendChild(handle);
  }
  const dim = document.createElement("span");
  dim.className = "clone-dim";
  frame.appendChild(dim);
  return { frame, dim };
}

/** Figma-style interactive resize on a clone card's corner or edge handle. */
function bindResizeHandle(handle: HTMLElement, cloneId: string, dir: ResizeDir): void {
  const isCorner = dir.length === 2;
  const west = dir.includes("w");
  const east = dir.includes("e");
  const north = dir.includes("n");
  const south = dir.includes("s");

  handle.addEventListener("pointerdown", (e) => {
    if (e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    const clone = stageClones().find((c) => c.id === cloneId);
    const dom = cardDoms.get(cloneId);
    if (!clone || !dom?.rect) return;
    selectClone(cloneId);

    const startX = e.clientX;
    const startY = e.clientY;
    const startPos: [number, number, number] = [...clonePos(clone)];
    const startAt = clone.frame && clone.at ? ([...clone.at] as [number, number]) : null;
    const startScale = clone.scale;
    const w0 = dom.rect.r - dom.rect.l;
    const h0 = dom.rect.b - dom.rect.t;
    const least = Math.min(MIN_CARD_PX, w0, h0);
    const most = Math.max(MAX_CARD_PX, w0, h0);
    const meshW0 = dom.meshSize?.w ?? w0 - 36;
    const meshH0 = dom.meshSize?.h ?? h0 - 36;
    const s0 = state.renderer.worldPerPixel(startPos);
    const pointerId = e.pointerId;
    handle.setPointerCapture(pointerId);

    const onMove = (ev: PointerEvent): void => {
      if (ev.pointerId !== pointerId) return;
      const dx = ev.clientX - startX;
      const dy = ev.clientY - startY;
      const centered = ev.altKey;
      const mult = centered ? 2 : 1;

      let newW = w0;
      let newH = h0;
      let newScale = startScale;

      if (isCorner) {
        const rawW = w0 + (west ? -dx : dx) * mult;
        const rawH = h0 + (north ? -dy : dy) * mult;
        const kx = rawW / w0;
        const ky = rawH / h0;
        const rawK = Math.abs(kx - 1) >= Math.abs(ky - 1) ? kx : ky;
        const minK = Math.max(least / Math.min(w0, h0), MIN_CLONE_SCALE / startScale);
        const maxK = Math.min(most / Math.max(w0, h0), MAX_CLONE_SCALE / startScale);
        const k = Math.max(minK, Math.min(maxK, rawK));
        newW = w0 * k;
        newH = h0 * k;
        newScale = Math.max(MIN_CLONE_SCALE, Math.min(MAX_CLONE_SCALE, startScale * k));
      } else {
        if (west || east) newW = Math.max(least, Math.min(most, w0 + (west ? -dx : dx) * mult));
        if (north || south) newH = Math.max(least, Math.min(most, h0 + (north ? -dy : dy) * mult));
        // Keep the 3D structure neatly inside when the card is narrowed or shortened.
        const maxFitX = meshW0 > 1 ? (newW - 24) / meshW0 : 1;
        const maxFitY = meshH0 > 1 ? (newH - 24) / meshH0 : 1;
        const fitK = Math.min(1, maxFitX, maxFitY);
        newScale = Math.max(MIN_CLONE_SCALE, Math.min(MAX_CLONE_SCALE, startScale * fitK));
      }

      clone.scale = Math.round(newScale * 1000) / 1000;
      clone.cardSize = [newW * s0, newH * s0];

      // Keep the opposite edge/corner pinned in place (unless Alt scales from centre).
      let shiftPxX = 0;
      let shiftPxY = 0;
      if (!centered) {
        if (east) shiftPxX = (newW - w0) / 2;
        else if (west) shiftPxX = -(newW - w0) / 2;
        if (south) shiftPxY = (newH - h0) / 2;
        else if (north) shiftPxY = -(newH - h0) / 2;
      }
      if (startAt) clone.at = [startAt[0] + shiftPxX * s0, startAt[1] + shiftPxY * s0];
      else {
        const shiftW = state.renderer.screenDeltaToWorld(shiftPxX, shiftPxY, startPos);
        clone.pos = toPage([startPos[0] + shiftW[0], startPos[1] + shiftW[1], startPos[2] + shiftW[2]]);
      }
      state.renderer.requestRender();
    };

    const onEnd = (ev: PointerEvent): void => {
      if (ev.pointerId !== pointerId) return;
      handle.removeEventListener("pointermove", onMove);
      handle.removeEventListener("pointerup", onEnd);
      handle.removeEventListener("pointercancel", onEnd);
      commitClones();
    };

    handle.addEventListener("pointermove", onMove);
    handle.addEventListener("pointerup", onEnd);
    handle.addEventListener("pointercancel", onEnd);
  });
}

export function commitClones(): void {
  if (state.file) marksChanged();
  else state.renderer.requestRender();
}

export const canPasteClone = (): boolean => Boolean(clipboard && state.loaded && clipboard.source === state.loaded.source.id);

export function copiedStructureName(): string {
  if (!clipboard || !state.atlas) return "";
  const ci = state.atlas.findById(clipboard.concept);
  return ci >= 0 ? nameOf(ci) : "";
}

/** Copy a structure from the body or from an existing clone into the clipboard. */
export function copyStructure(conceptId?: string, fromClone?: StageClone | null): boolean {
  const a = state.atlas;
  if (!a || !state.loaded) return false;
  const clone = fromClone ?? selectedClone();
  const concept = conceptId ?? clone?.concept ?? (state.selection >= 0 ? a.concepts[state.selection].id : "");
  if (!concept) return false;
  const ci = a.findById(concept);
  if (ci < 0 || !a.concepts[ci].el.length) return false;
  clipboard = {
    source: state.loaded.source.id,
    concept,
    ...(clone?.meshes && { meshes: [...clone.meshes] }),
    ...(clone?.label && { label: clone.label }),
    ...(clone?.splitSource && { splitSource: clone.splitSource }),
    ...(clone?.splitLayer && { splitLayer: clone.splitLayer }),
    yaw: clone ? clone.yaw : 0,
    pitch: clone ? clone.pitch : 0,
    ...(clone?.roll && { roll: clone.roll }),
    scale: clone ? clone.scale : 1,
    ...(clone?.cardSize && { cardSize: [clone.cardSize[0], clone.cardSize[1]] }),
  };
  pasteCount = 0;
  forgetCopied();
  // Also populate the blank-board clipboard so Ctrl+V works across model and board pages.
  copyConceptToBoard(concept);
  toastDone(tr("clone.copied", { name: clone ? cloneName(clone) : nameOf(ci) }));
  return true;
}

/** Choose a clean non-overlapping world position inside the user's current view (or under cursor if empty). */
function defaultPastePosition(concept: string, origin?: readonly [number, number, number]): [number, number, number] {
  const a = state.atlas!;
  const ci = a.findById(concept);
  const b = ci >= 0 ? a.bbox(a.concepts[ci].el) : null;
  const partW = b ? Math.max(0.06, Math.hypot(b[3] - b[0], b[5] - b[2])) : 0.12;
  const { right, up } = cameraBasis(state.renderer.camera.yaw, state.renderer.camera.pitch);
  const existing = stageClones();
  const minGap = Math.max(partW * 0.85, state.renderer.worldPerPixel() * 110);

  const isCrowded = (cand: readonly [number, number, number]): boolean =>
    existing.some((c) => {
      const p = clonePos(c);
      return Math.hypot(p[0] - cand[0], p[1] - cand[1], p[2] - cand[2]) < minGap;
    });

  // 1. If duplicating an existing clone, place cleanly beside that clone in screen space.
  if (origin) {
    const step = Math.max(partW * 1.15, state.renderer.worldPerPixel() * 140);
    for (let i = 0; i < 16; i++) {
      const side = i % 2 === 0 ? 1 : -1;
      const ring = Math.floor(i / 2) + 1;
      const dist = ring * step;
      const cand: [number, number, number] = [
        origin[0] + right[0] * dist * side,
        origin[1] + right[1] * dist * side,
        origin[2] + right[2] * dist * side,
      ];
      if (!isCrowded(cand)) return cand;
    }
    return [origin[0] + right[0] * step, origin[1] + right[1] * step, origin[2] + right[2] * step];
  }

  // 2. If the pointer is currently over empty space on the canvas, paste right at the pointer (Figma-style).
  if (lastStagePointer) {
    const hit = state.renderer.pickHit(lastStagePointer.x, lastStagePointer.y);
    const onCard = cloneAtScreen(lastStagePointer.x, lastStagePointer.y);
    if (!hit && !onCard) {
      const atCursor = state.renderer.screenToFocalWorld(lastStagePointer.x, lastStagePointer.y);
      if (!isCrowded(atCursor)) return atCursor;
    }
  }

  // 3. Otherwise search around the current viewport centre (camera.target) on the screen plane,
  //    picking the first open spot that does not overlap the body or existing clones.
  const canvas = state.renderer.canvas;
  const rect = canvas.getBoundingClientRect();
  const cx = rect.left + rect.width / 2;
  const cy = rect.top + rect.height / 2;
  const stepPx = Math.min(Math.max(130, rect.width * 0.16), 220);
  const offsetsPx: [number, number][] = [
    [0, 0],
    [stepPx, 0],
    [-stepPx, 0],
    [0, -stepPx * 0.75],
    [0, stepPx * 0.75],
    [stepPx, -stepPx * 0.75],
    [-stepPx, -stepPx * 0.75],
    [stepPx, stepPx * 0.75],
    [-stepPx, stepPx * 0.75],
    [stepPx * 1.8, 0],
    [-stepPx * 1.8, 0],
  ];

  for (const [ox, oy] of offsetsPx) {
    const sx = cx + ox;
    const sy = cy + oy;
    if (sx < rect.left + 64 || sx > rect.right - 64 || sy < rect.top + 64 || sy > rect.bottom - 64) continue;
    const hit = state.renderer.pickHit(sx, sy);
    if (hit || cloneAtScreen(sx, sy)) continue;
    const cand = state.renderer.screenToFocalWorld(sx, sy);
    if (!isCrowded(cand)) return cand;
  }

  // Fallback: directly at the current viewport centre with a small stagger so repeated pastes stay visible.
  pasteCount++;
  const s = state.renderer.worldPerPixel();
  const shift = ((pasteCount - 1) % 5) * 28 * s;
  const t = state.renderer.camera.target;
  return [
    t[0] + (right[0] - up[0]) * shift,
    t[1] + (right[1] - up[1]) * shift,
    t[2] + (right[2] - up[2]) * shift,
  ];
}

/** Whether so many more cards may be put on the page; says so when not. */
export function roomFor(n = 1): boolean {
  if (stageClones().length + n <= MAX_CLONES) return true;
  toast(tr("clone.full", { n: MAX_CLONES }));
  return false;
}

/** Put a new card on the page and pick it. One that lands on a frame at the pointer goes into it. */
function putClone(clone: StageClone, at?: { x: number; y: number }): StageClone {
  setStage([...stageClones(), clone]);
  if (at) dropInFrame([clone], at.x, at.y);
  selectClone(clone.id);
  commitClones();
  const label = cloneName(clone);
  if (label) toastDone(tr("clone.pasted", { name: label }));
  return clone;
}

/** Paste the copied structure at a screen coordinate (right-click) or into an empty spot beside the body (Ctrl+V). */
export function pasteStructure(atClient?: { x: number; y: number }): StageClone | null {
  if (!canPasteClone() || !clipboard || !state.atlas || !roomFor()) return null;
  const pos = toPage(atClient ? state.renderer.screenToFocalWorld(atClient.x, atClient.y) : defaultPastePosition(clipboard.concept));
  return putClone(
    {
      id: newId(),
      concept: clipboard.concept,
      ...(clipboard.meshes && { meshes: [...clipboard.meshes] }),
      ...(clipboard.label && { label: clipboard.label }),
      ...(clipboard.splitSource && { splitSource: clipboard.splitSource }),
      ...(clipboard.splitLayer && { splitLayer: clipboard.splitLayer }),
      pos,
      yaw: clipboard.yaw,
      pitch: clipboard.pitch,
      ...(clipboard.roll && { roll: clipboard.roll }),
      scale: clipboard.scale,
      ...(clipboard.cardSize && { cardSize: [clipboard.cardSize[0], clipboard.cardSize[1]] }),
    },
    atClient,
  );
}

/** Duplicate a structure directly into empty space in one step (Ctrl+D). */
export function duplicateStructure(conceptId?: string, fromClone?: StageClone | null): StageClone | null {
  const a = state.atlas;
  if (!a || !state.loaded) return null;
  const srcClone = fromClone ?? selectedClone();
  const concept = conceptId ?? srcClone?.concept ?? (state.selection >= 0 ? a.concepts[state.selection].id : "");
  if (!concept) return null;
  const ci = a.findById(concept);
  if (ci < 0 || !a.concepts[ci].el.length || !roomFor()) return null;
  return putClone({
    id: newId(),
    concept,
    ...(srcClone?.meshes && { meshes: [...srcClone.meshes] }),
    ...(srcClone?.label && { label: srcClone.label }),
    ...(srcClone?.splitSource && { splitSource: srcClone.splitSource }),
    ...(srcClone?.splitLayer && { splitLayer: srcClone.splitLayer }),
    pos: toPage(defaultPastePosition(concept, srcClone ? clonePos(srcClone) : undefined)),
    yaw: srcClone ? srcClone.yaw : 0,
    pitch: srcClone ? srcClone.pitch : 0,
    ...(srcClone?.roll && { roll: srcClone.roll }),
    scale: srcClone ? srcClone.scale : 1,
    ...(srcClone?.cardSize && { cardSize: [srcClone.cardSize[0], srcClone.cardSize[1]] }),
  });
}

// ---- dragged in from the lists ----

/** The longer side of a structure just dragged in stays within these, in pixels; in between it keeps its true size. */
const DROP_MIN_PX = 80;
const DROP_MAX_PX = 240;

/** Cards can be put beside the body now. */
export const takesCards = (): boolean =>
  Boolean(state.atlas) && state.mode === "explore" && !board.on && !board.inBody && !state.split.open && !presenting;

/** A card as it will be when dropped there, and how large it will look. */
function cardFor(concept: string, clientX: number, clientY: number): { clone: StageClone; w: number; h: number } | null {
  const clone: StageClone = { id: newId(), concept, pos: toPage(state.renderer.screenToFocalWorld(clientX, clientY)), yaw: 0, pitch: 0, scale: 1 };
  const s = solid(clone);
  const box = s && cardBox(clone, s.rawBox, s.model);
  if (!box) return null;
  const long = Math.max(box.meshW, box.meshH, 1);
  const k = Math.max(MIN_CLONE_SCALE, Math.min(MAX_CLONE_SCALE, Math.max(DROP_MIN_PX, Math.min(DROP_MAX_PX, long)) / long));
  clone.scale = Math.round(k * 1000) / 1000;
  return { clone, w: Math.max(box.meshW * k + PAD_PX * 2, CARD_PX), h: Math.max(box.meshH * k + PAD_PX * 2, CARD_PX) };
}

export function cardPreview(concept: string, clientX: number, clientY: number): { w: number; h: number } | null {
  return cardFor(concept, clientX, clientY);
}

/** A structure dragged out of a list becomes a card where it is let go. */
export function dropStructure(concept: string, clientX: number, clientY: number): StageClone | null {
  if (!takesCards() || !roomFor()) return null;
  const made = cardFor(concept, clientX, clientY);
  return made && putClone(made.clone, { x: clientX, y: clientY });
}

export function moveCloneBy(id: string, dx: number, dy: number): void {
  const c = stageClones().find((x) => x.id === id);
  if (!c) return;
  const f = c.at && frameById(c.frame);
  if (f) {
    const s = state.renderer.worldPerPixel(toWorld(f.pos));
    c.at = [c.at![0] + dx * s, c.at![1] + dy * s];
  } else {
    const d = wayOnPage(state.renderer.screenDeltaToWorld(dx, dy, clonePos(c)));
    c.pos = [c.pos[0] + d[0], c.pos[1] + d[1], c.pos[2] + d[2]];
  }
  state.renderer.requestRender();
}

/** Undo a turn from when structures could still be turned on their cards. */
export function resetCloneRotation(id: string): void {
  const c = stageClones().find((x) => x.id === id);
  if (!c) return;
  c.yaw = 0;
  c.pitch = 0;
  delete c.roll;
  commitClones();
}

export function scaleClone(id: string, factor: number): void {
  const c = stageClones().find((x) => x.id === id);
  if (!c) return;
  const next = Math.max(MIN_CLONE_SCALE, Math.min(MAX_CLONE_SCALE, Math.round(c.scale * factor * 100) / 100));
  if (c.cardSize) {
    const k = next / Math.max(1e-4, c.scale);
    c.cardSize = [c.cardSize[0] * k, c.cardSize[1] * k];
  }
  c.scale = next;
  commitClones();
}

export function resetCloneScale(id: string): void {
  const c = stageClones().find((x) => x.id === id);
  if (!c) return;
  c.scale = 1;
  delete c.cardSize;
  if (c.frame) c.cardSize = cardMetres(c);
  commitClones();
}

export function focusClone(id: string): void {
  const a = state.atlas;
  const c = stageClones().find((x) => x.id === id);
  if (!a || !c) return;
  const els = cloneEls(c);
  const raw = els.length ? a.bbox(els) : null;
  if (!raw) return;
  const pos = clonePos(c);
  const b = cloneWorldBox(raw, pos, c.scale);
  const sb = a.index.bbox;
  const minR = Math.max(sb[4] - sb[1], 0.1) * 0.07;
  const r = Math.max(minR, ((b[3] - b[0]) / 2) * 1.4);
  state.renderer.frame([pos[0] - r, pos[1] - r, pos[2] - r, pos[0] + r, pos[1] + r, pos[2] + r]);
}

export function removeClones(ids: ReadonlySet<string>): void {
  const left = stageClones().filter((c) => !ids.has(c.id));
  if (left.length === stageClones().length) return;
  setStage(left);
  for (const id of ids) picked.clones.delete(id);
  commitClones();
}

/** Every card, and the frames and flows with them. */
export function clearAllClones(): void {
  setStage([], [], []);
  clearCloneSelection();
  commitClones();
}
