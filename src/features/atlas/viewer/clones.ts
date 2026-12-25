/**
 * Detached 3D structure copies placed in empty space beside the main body on a 3D model page.
 * Supports copy/paste (Ctrl+C / Ctrl+V / right-click), duplicate (Ctrl+D), 3D dragging,
 * independent 3D rotation, scaling, focusing, and undo/redo persistence in practice files.
 */

import { $ } from "../app/dom";
import { state, tr } from "../app/state";
import { board, copyConceptToBoard } from "../board/board";
import { elementColor } from "../data/model";
import { marksChanged } from "../practice/controller";
import { activePage, newId } from "../practice/model";
import { SplitDetailPopup } from "../split/detailPopup";
import type { Plan } from "../split/plan";
import { setCommentsOpen } from "../ui/comments";
import { showInspector } from "../ui/inspector";
import { nameOf } from "../ui/names";
import { toast } from "../ui/toast";
import { cameraBasis, type ExtraItem } from "./renderer";
import { buildCloneTransform, cloneWorldBox, MAX_CLONE_SCALE, MAX_CLONES, MIN_CLONE_SCALE, type StageClone } from "./cloneModel";
export { buildCloneTransform, cloneOk, cloneWorldBox, MAX_CLONES, type StageClone } from "./cloneModel";

// ---- runtime state ----

interface CloneClipboard {
  source: string;
  concept: string;
  yaw: number;
  pitch: number;
  scale: number;
  cardSize?: [number, number];
}

let freeClones: StageClone[] = [];
let freeAtlas: unknown = null;
let clipboard: CloneClipboard | null = null;
let pasteCount = 0;
let pickedCloneId: string | null = null;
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
  inspect: HTMLButtonElement;
  dim: HTMLSpanElement;
  rect: CardRect | null;
  meshSize: { w: number; h: number } | null;
}

type ResizeDir = "nw" | "ne" | "sw" | "se" | "n" | "s" | "e" | "w";
const CORNERS: ResizeDir[] = ["nw", "ne", "sw", "se"];
const EDGES: ResizeDir[] = ["n", "s", "e", "w"];
const MIN_CARD_PX = 88;
const MAX_CARD_PX = 960;

const INSPECT_SVG =
  '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15 3h6v6M9 21H3v-6M21 3l-7 7M3 21l7-7"/></svg>';
let cardsLayer: HTMLDivElement | null = null;
const cardDoms = new Map<string, CloneCardDom>();
let detailPopup: SplitDetailPopup | null = null;

function ensureCardsLayer(): HTMLDivElement {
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
      nameOfLayer: (layer) => ("concept" in layer.label ? nameOf(layer.label.concept) : ""),
      linkColor: () => "#4a72d6",
      onOpenFull: () => {
        detailPopup?.close();
      },
      onSelectConcept: () => undefined,
      onComment: (_idx, layerName) => {
        detailPopup?.close();
        setCommentsOpen(true, layerName);
      },
    });
  }
  return detailPopup;
}

/** Open the interactive 3D detail popup for a pasted clone card. */
export function inspectClone(id: string): void {
  const a = state.atlas;
  const g = state.loaded?.geometry;
  const c = stageClones().find((x) => x.id === id);
  if (!a || !g || !c) return;
  const ci = a.findById(c.concept);
  if (ci < 0 || !a.concepts[ci].el.length) return;
  const els = a.concepts[ci].el;
  const plan: Plan = {
    ci,
    order: "depth",
    layers: [{ id: c.id, label: { concept: ci }, note: null, els, color: elementColor(a, els[0]) }],
    links: [],
    sources: [],
    strays: [],
    colors: new Map(),
  };
  getDetailPopup().open(plan, 0, a, g, []);
}

/** Clones belonging to the active 3D model page (or free-explore session). */
export function stageClones(): StageClone[] {
  if (state.file) {
    const p = activePage(state.file);
    if (p.board) return [];
    return p.clones ?? [];
  }
  if (freeAtlas !== state.atlas) {
    freeAtlas = state.atlas;
    freeClones = [];
    pickedCloneId = null;
  }
  return freeClones;
}

function ensureList(): StageClone[] {
  if (state.file) {
    const p = activePage(state.file);
    if (p.board) return [];
    return (p.clones ??= []);
  }
  if (freeAtlas !== state.atlas) {
    freeAtlas = state.atlas;
    freeClones = [];
  }
  return freeClones;
}

export const selectedCloneId = (): string | null => pickedCloneId;
export const selectedClone = (): StageClone | null => (pickedCloneId ? stageClones().find((c) => c.id === pickedCloneId) ?? null : null);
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

export function setHoverClone(id: string | null): void {
  if (hoveredCloneId === id) return;
  hoveredCloneId = id;
  for (const [cid, dom] of cardDoms) dom.root.classList.toggle("hover", cid === id);
}

export function clearCloneSelection(): void {
  if (!pickedCloneId) return;
  pickedCloneId = null;
  state.renderer?.requestRender();
}

export function selectClone(id: string | null): void {
  const c = id ? stageClones().find((x) => x.id === id) ?? null : null;
  pickedCloneId = c?.id ?? null;
  if (c && state.atlas) {
    const ci = state.atlas.findById(c.concept);
    if (ci >= 0) {
      state.selection = ci;
      state.focused = false;
      state.renderer.selected.fill(0); // highlight the clone, not the original in the body
      showInspector();
    }
  }
  state.renderer.requestRender();
}

/** Sync `state.renderer.extras` before each WebGL draw call. */
export function syncClones(): void {
  const a = state.atlas;
  if (!a || state.mode !== "explore" || board.on || board.inBody || state.split.open) {
    renderedClones = [];
    state.renderer.extras = null;
    return;
  }
  const list = stageClones();
  if (!list.length) {
    renderedClones = [];
    state.renderer.extras = null;
    return;
  }
  if (pickedCloneId && !list.some((c) => c.id === pickedCloneId)) pickedCloneId = null;
  const extras: ExtraItem[] = [];
  const drawn: { clone: StageClone; rawBox: number[]; model: Float32Array }[] = [];
  for (const c of list) {
    const ci = a.findById(c.concept);
    if (ci < 0) continue;
    const els = a.concepts[ci].el;
    if (!els.length) continue;
    const b = a.bbox(els);
    if (!b) continue;
    const center: [number, number, number] = [(b[0] + b[3]) / 2, (b[1] + b[4]) / 2, (b[2] + b[5]) / 2];
    const { model, localEye } = buildCloneTransform(center, c.pos, c.yaw, c.pitch, c.scale);
    extras.push({ els, model, localEye, selected: false });
    drawn.push({ clone: c, rawBox: b, model });
  }
  renderedClones = drawn;
  state.renderer.extras = extras.length ? extras : null;
}

/** Position the frosted-glass card frames around each pasted 3D clone; called after every frame. */
export function syncCloneCards(): void {
  if (!renderedClones.length) {
    for (const dom of cardDoms.values()) {
      dom.root.hidden = true;
      dom.rect = null;
    }
    return;
  }
  const layer = ensureCardsLayer();
  const activeIds = new Set<string>();
  const stageW = state.renderer.canvas.clientWidth;
  const stageH = state.renderer.canvas.clientHeight;
  const padX = 18;
  const padY = 18;
  const minSize = 116;

  for (const { clone, rawBox, model } of renderedClones) {
    activeIds.add(clone.id);
    let dom = cardDoms.get(clone.id);
    if (!dom) {
      const root = document.createElement("div");
      root.className = "clone-card-box";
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

      // Figma-style selection frame: 4 edge resize strips, 4 corner grips, and W × H pill
      const frame = document.createElement("div");
      frame.className = "clone-frame";
      for (const dir of EDGES) {
        const edge = document.createElement("div");
        edge.className = `clone-edge ${dir}`;
        bindResizeHandle(edge, clone.id, dir);
        frame.appendChild(edge);
      }
      for (const dir of CORNERS) {
        const grip = document.createElement("button");
        grip.type = "button";
        grip.className = `clone-grip ${dir}`;
        grip.tabIndex = -1;
        bindResizeHandle(grip, clone.id, dir);
        frame.appendChild(grip);
      }
      const dim = document.createElement("span");
      dim.className = "clone-dim";
      frame.appendChild(dim);

      root.append(inspect, frame);
      layer.appendChild(root);
      dom = { root, inspect, dim, rect: null, meshSize: null };
      cardDoms.set(clone.id, dom);
    }
    const ci = state.atlas?.findById(clone.concept) ?? -1;
    const label = ci >= 0 ? tr("split.popupOpen", { name: nameOf(ci) }) : "";
    if (dom.inspect.title !== label) {
      dom.inspect.title = label;
      dom.inspect.setAttribute("aria-label", label);
    }

    // Project all 8 corners of the transformed bounding box to screen CSS pixels.
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    let visible = false;
    for (let xi = 0; xi < 2; xi++) {
      const x = rawBox[xi ? 3 : 0];
      for (let yi = 0; yi < 2; yi++) {
        const y = rawBox[yi ? 4 : 1];
        for (let zi = 0; zi < 2; zi++) {
          const z = rawBox[zi ? 5 : 2];
          const wx = model[0] * x + model[4] * y + model[8] * z + model[12];
          const wy = model[1] * x + model[5] * y + model[9] * z + model[13];
          const wz = model[2] * x + model[6] * y + model[10] * z + model[14];
          const p = state.renderer.project([wx, wy, wz]);
          if (!p) continue;
          visible = true;
          if (p[0] < minX) minX = p[0];
          if (p[0] > maxX) maxX = p[0];
          if (p[1] < minY) minY = p[1];
          if (p[1] > maxY) maxY = p[1];
        }
      }
    }

    const gone = !visible || maxX < 4 || minX > stageW - 4 || maxY < 4 || minY > stageH - 4;
    if (gone) {
      dom.root.hidden = true;
      dom.rect = null;
      continue;
    }
    const meshW = maxX - minX;
    const meshH = maxY - minY;
    dom.meshSize = { w: meshW, h: meshH };
    const cx = (minX + maxX) / 2;
    const cy = (minY + maxY) / 2;
    let w = Math.max(meshW + padX * 2, minSize);
    let h = Math.max(meshH + padY * 2, minSize);
    if (clone.cardSize) {
      const s = state.renderer.worldPerPixel(clone.pos);
      if (s > 0) {
        w = Math.max(MIN_CARD_PX, clone.cardSize[0] / s);
        h = Math.max(MIN_CARD_PX, clone.cardSize[1] / s);
      }
    }
    const l = cx - w / 2;
    const t = cy - h / 2;
    dom.rect = { l, t, r: l + w, b: t + h };
    dom.root.hidden = false;
    dom.root.classList.toggle("on", clone.id === pickedCloneId);
    dom.root.classList.toggle("hover", clone.id === hoveredCloneId);
    dom.root.style.transform = `translate(${l.toFixed(1)}px, ${t.toFixed(1)}px)`;
    dom.root.style.width = `${w.toFixed(1)}px`;
    dom.root.style.height = `${h.toFixed(1)}px`;
    const dimText = `${Math.round(w)} × ${Math.round(h)}`;
    if (dom.dim.textContent !== dimText) dom.dim.textContent = dimText;
  }

  for (const [id, dom] of cardDoms) {
    if (!activeIds.has(id)) {
      dom.root.remove();
      cardDoms.delete(id);
    }
  }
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
    const startPos: [number, number, number] = [clone.pos[0], clone.pos[1], clone.pos[2]];
    const startScale = clone.scale;
    const w0 = Math.max(MIN_CARD_PX, dom.rect.r - dom.rect.l);
    const h0 = Math.max(MIN_CARD_PX, dom.rect.b - dom.rect.t);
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
        const minK = Math.max(MIN_CARD_PX / Math.min(w0, h0), MIN_CLONE_SCALE / startScale);
        const maxK = Math.min(MAX_CARD_PX / Math.max(w0, h0), MAX_CLONE_SCALE / startScale);
        const k = Math.max(minK, Math.min(maxK, rawK));
        newW = w0 * k;
        newH = h0 * k;
        newScale = Math.max(MIN_CLONE_SCALE, Math.min(MAX_CLONE_SCALE, startScale * k));
      } else {
        if (west || east) newW = Math.max(MIN_CARD_PX, Math.min(MAX_CARD_PX, w0 + (west ? -dx : dx) * mult));
        if (north || south) newH = Math.max(MIN_CARD_PX, Math.min(MAX_CARD_PX, h0 + (north ? -dy : dy) * mult));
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
      const shiftW = state.renderer.screenDeltaToWorld(shiftPxX, shiftPxY, startPos);
      clone.pos[0] = startPos[0] + shiftW[0];
      clone.pos[1] = startPos[1] + shiftW[1];
      clone.pos[2] = startPos[2] + shiftW[2];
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
    yaw: clone ? clone.yaw : 0,
    pitch: clone ? clone.pitch : 0,
    scale: clone ? clone.scale : 1,
    ...(clone?.cardSize && { cardSize: [clone.cardSize[0], clone.cardSize[1]] }),
  };
  pasteCount = 0;
  // Also populate the blank-board clipboard so Ctrl+V works across model and board pages.
  copyConceptToBoard(concept);
  toast(tr("clone.copied", { name: nameOf(ci) }));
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
    existing.some((c) => Math.hypot(c.pos[0] - cand[0], c.pos[1] - cand[1], c.pos[2] - cand[2]) < minGap);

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

/** Paste the copied structure at a screen coordinate (right-click) or into an empty spot beside the body (Ctrl+V). */
export function pasteStructure(atClient?: { x: number; y: number }): StageClone | null {
  if (!canPasteClone() || !clipboard || !state.atlas) return null;
  const list = ensureList();
  if (list.length >= MAX_CLONES) {
    toast(tr("clone.full", { n: MAX_CLONES }));
    return null;
  }
  const pos = atClient ? state.renderer.screenToFocalWorld(atClient.x, atClient.y) : defaultPastePosition(clipboard.concept);
  const clone: StageClone = {
    id: newId(),
    concept: clipboard.concept,
    pos,
    yaw: clipboard.yaw,
    pitch: clipboard.pitch,
    scale: clipboard.scale,
    ...(clipboard.cardSize && { cardSize: [clipboard.cardSize[0], clipboard.cardSize[1]] }),
  };
  list.push(clone);
  selectClone(clone.id);
  commitClones();
  const ci = state.atlas.findById(clone.concept);
  if (ci >= 0) toast(tr("clone.pasted", { name: nameOf(ci) }));
  return clone;
}

/** Duplicate a structure directly into empty space in one step (Ctrl+D). */
export function duplicateStructure(conceptId?: string, fromClone?: StageClone | null): StageClone | null {
  const a = state.atlas;
  if (!a || !state.loaded) return null;
  const list = ensureList();
  if (list.length >= MAX_CLONES) {
    toast(tr("clone.full", { n: MAX_CLONES }));
    return null;
  }
  const srcClone = fromClone ?? selectedClone();
  const concept = conceptId ?? srcClone?.concept ?? (state.selection >= 0 ? a.concepts[state.selection].id : "");
  if (!concept) return null;
  const ci = a.findById(concept);
  if (ci < 0 || !a.concepts[ci].el.length) return null;
  const pos = defaultPastePosition(concept, srcClone?.pos);
  const clone: StageClone = {
    id: newId(),
    concept,
    pos,
    yaw: srcClone ? srcClone.yaw : 0,
    pitch: srcClone ? srcClone.pitch : 0,
    scale: srcClone ? srcClone.scale : 1,
    ...(srcClone?.cardSize && { cardSize: [srcClone.cardSize[0], srcClone.cardSize[1]] }),
  };
  list.push(clone);
  selectClone(clone.id);
  commitClones();
  toast(tr("clone.pasted", { name: nameOf(ci) }));
  return clone;
}

export function moveCloneBy(id: string, dx: number, dy: number): void {
  const c = stageClones().find((x) => x.id === id);
  if (!c) return;
  const d = state.renderer.screenDeltaToWorld(dx, dy, c.pos);
  c.pos[0] += d[0];
  c.pos[1] += d[1];
  c.pos[2] += d[2];
  state.renderer.requestRender();
}

export function rotateCloneBy(id: string, dx: number, dy: number): void {
  const c = stageClones().find((x) => x.id === id);
  if (!c) return;
  c.yaw = Math.atan2(Math.sin(c.yaw + dx * 0.008), Math.cos(c.yaw + dx * 0.008));
  c.pitch = Math.max(-Math.PI / 2, Math.min(Math.PI / 2, c.pitch + dy * 0.008));
  state.renderer.requestRender();
}

export function resetCloneRotation(id: string): void {
  const c = stageClones().find((x) => x.id === id);
  if (!c) return;
  c.yaw = 0;
  c.pitch = 0;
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
  commitClones();
}

export function focusClone(id: string): void {
  const a = state.atlas;
  const c = stageClones().find((x) => x.id === id);
  if (!a || !c) return;
  const ci = a.findById(c.concept);
  if (ci < 0) return;
  const raw = a.bbox(a.concepts[ci].el);
  if (!raw) return;
  const b = cloneWorldBox(raw, c.pos, c.scale);
  const sb = a.index.bbox;
  const minR = Math.max(sb[4] - sb[1], 0.1) * 0.07;
  const r = Math.max(minR, ((b[3] - b[0]) / 2) * 1.4);
  state.renderer.frame([c.pos[0] - r, c.pos[1] - r, c.pos[2] - r, c.pos[0] + r, c.pos[1] + r, c.pos[2] + r]);
}

export function removeClone(id: string): void {
  const list = ensureList();
  const i = list.findIndex((c) => c.id === id);
  if (i < 0) return;
  list.splice(i, 1);
  if (pickedCloneId === id) pickedCloneId = null;
  if (state.file && !list.length) delete activePage(state.file).clones;
  commitClones();
}

export function clearAllClones(): void {
  const list = stageClones();
  if (!list.length) return;
  if (state.file) delete activePage(state.file).clones;
  else freeClones = [];
  pickedCloneId = null;
  commitClones();
}
