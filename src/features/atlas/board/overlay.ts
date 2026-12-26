/** Drawn over the picture of a board: names, words, frames with their handles, lines to snap to. */

import { $, cssColor, el } from "../app/dom";
import { state, tr } from "../app/state";
import { icon } from "../practice/icons";
import { inlineEdit } from "../ui/inlineEdit";
import { INSPECT_SVG, inspectPlanLayer, inspectStructure } from "../viewer/clones";
import { planOf } from "../viewer/splitMode";
import { board, boxOf, boxOfAll, collapseSplitFrame, commit, itemById, itemName, items, LINE, localBox, lookOnly, pick, pickedItems, renameItem, repaint, shape, splitFrameStats, toStage, wordsFont } from "./board";
import { createFlowHosts, drawBoardFlows, flowDropTarget, hideBoardFlows, paintBoardFlows } from "./flows";
import { showInBody } from "./inBody";
import type { BoardItem, FrameItem, Guide, OrganItem, Rect, TextItem } from "./model";
import { BOARD_TEXT_MAX } from "./model";

const TURN = '<svg viewBox="0 0 24 24" aria-hidden="true"><ellipse cx="12" cy="12" rx="9" ry="3.6"/><path d="M12 3a4 9 0 0 1 0 18a4 9 0 0 1 0-18"/></svg>';
const EMPTY_ICON =
  '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3.5" y="3.5" width="7" height="7" rx="1.6"/><rect x="13.5" y="3.5" width="7" height="7" rx="1.6"/><rect x="3.5" y="13.5" width="7" height="7" rx="1.6"/><path d="M17 13.5v7M13.5 17h7"/></svg>';

interface Parts {
  frames: HTMLElement;
  cards: HTMLElement;
  words: HTMLElement;
  guides: HTMLElement;
  marquee: HTMLElement;
  hover: HTMLElement;
  outs: HTMLElement;
  frame: HTMLElement;
  size: HTMLElement;
  empty: HTMLElement;
}
let parts: Parts | null = null;
/** The name and the words of each item, by its id. */
const nodes = new Map<string, HTMLElement>();
const cards = new Map<string, HTMLElement>();
const frames = new Map<string, HTMLElement>();
let editing: string | null = null;

/** While something is dragged: the box being drawn round things, and the lines they snapped to. */
export const aids = { marquee: null as Rect | null, guides: [] as Guide[], drop: null as string | null };
/** Light up the frame that what is being dragged would go into. */
export function setBoardDrop(id: string | null): void {
  if (aids.drop === id) return;
  aids.drop = id;
  repaint();
}

export function layer(): HTMLElement {
  return $("#boardLayer");
}

function build(): Parts {
  const box = layer();
  const frame = el("div", { class: "bd-frame" });
  for (const c of ["nw", "ne", "se", "sw"]) frame.append(el("i", { class: `bd-spin ${c}`, "data-spin": c }), el("i", { class: `bd-grip ${c}`, "data-grip": c }));
  for (const side of ["n", "s", "w", "e"]) frame.append(el("i", { class: `clone-edge bd-edge ${side}`, "data-edge": side }));
  const orbit = el("i", { class: "bd-orbit", "data-orbit": "", html: TURN });
  frame.append(orbit);
  const flowHosts = createFlowHosts();
  const p: Parts = {
    frames: el("div", { class: "bd-cards" }),
    cards: el("div", { class: "bd-cards" }),
    words: el("div", { class: "bd-words" }),
    guides: el("div", { class: "bd-guides" }),
    marquee: el("div", { class: "bd-marquee" }),
    hover: el("div", { class: "bd-hover" }),
    outs: el("div", { class: "bd-outs" }),
    frame,
    size: el("div", { class: "bd-size" }),
    empty: el("div", { class: "bd-empty" }, [el("span", { class: "bd-empty-ic", html: EMPTY_ICON }), el("p")]),
  };
  box.setAttribute("aria-label", tr("board.page"));
  box.replaceChildren(p.frames, p.cards, p.words, flowHosts.svg, flowHosts.labels, p.guides, p.hover, p.outs, p.frame, flowHosts.ports, p.size, p.marquee, p.empty);
  return p;
}

export function hideOverlay(): void {
  hideBoardFlows();
  editing = null;
  nodes.clear();
  cards.clear();
  frames.clear();
  parts = null;
  layer().replaceChildren();
}

const px = (n: number): string => `${Math.round(n * 100) / 100}px`;
function put(node: HTMLElement, x: number, y: number, w: number, h: number): void {
  Object.assign(node.style, { left: px(x), top: px(y), width: px(w), height: px(h) });
}

/** A frame round one item, turned as it is. */
function around(node: HTMLElement, it: BoardItem): void {
  const b = localBox(it);
  const z = board.data!.view.zoom;
  const [x, y] = toStage([it.x, it.y]);
  put(node, x + b.l * z, y + b.t * z, (b.r - b.l) * z, (b.b - b.t) * z);
  node.style.transformOrigin = `${px(-b.l * z)} ${px(-b.t * z)}`;
  node.style.transform = it.roll ? `rotate(${it.roll}deg)` : "";
}

function wordsNode(it: TextItem): HTMLElement {
  let n = nodes.get(it.id);
  if (!n) {
    n = el("div", { class: "bd-text", "data-item": it.id });
    nodes.set(it.id, n);
    parts!.words.appendChild(n);
  }
  const z = board.data!.view.zoom;
  const [x, y] = toStage([it.x, it.y]);
  if (editing !== it.id && n.textContent !== it.text) n.textContent = it.text;
  Object.assign(n.style, {
    left: px(x), top: px(y), fontSize: px(it.size * z), lineHeight: String(LINE), opacity: String(it.alpha),
    color: it.color ? cssColor(it.color) : "", transform: `translate(-50%, -50%) rotate(${it.roll}deg)`,
  });
  return n;
}

function nameNode(it: OrganItem): HTMLElement {
  let n = nodes.get(it.id);
  if (!n) {
    n = el("div", { class: "bd-name", "data-item": it.id }, el("span"));
    nodes.set(it.id, n);
    parts!.words.appendChild(n);
  }
  const b = boxOf(it);
  const [x, y] = toStage([(b.l + b.r) / 2, b.t]);
  const text = itemName(it);
  const span = n.querySelector("span")!;
  if (span.textContent !== text) span.textContent = text;
  Object.assign(n.style, { left: px(x), top: px(y), maxWidth: px(Math.max(120, (b.r - b.l) * board.data!.view.zoom + 40)) });
  n.classList.toggle("on", board.picked.has(it.id));
  return n;
}

/** Look closer at what is on a card, in 3D. Split-plan cards open with their full layer notes and colours. */
export function inspectItem(it: OrganItem, opts?: { inBody?: boolean }): void {
  const see = (): void => {
    pick([it.id]);
    showInBody();
  };
  if (it.splitSource && it.splitLayer && state.atlas) {
    const plan = planOf(state.atlas.findById(it.splitSource));
    const idx = plan?.layers.findIndex((l) => l.id === it.splitLayer) ?? -1;
    if (plan && idx >= 0) {
      inspectPlanLayer(plan, idx, see, opts);
      return;
    }
  }
  const off = new Set(it.off);
  const els = shape(it)?.els.filter((e) => !off.has(state.atlas!.elements[e].k));
  inspectStructure(it.id, it.concept, els, see, opts);
}

/** The card a structure lies on, the same as those beside the body. */
function cardNode(it: OrganItem, order: number, hovered: boolean): void {
  let n = cards.get(it.id);
  if (!n) {
    const { id } = it;
    const inspect = el("button", {
      type: "button", class: "split-card-inspect", tabindex: "-1", html: INSPECT_SVG,
      onclick: () => {
        const now = itemById(id);
        if (now?.kind === "organ") inspectItem(now);
      },
    });
    n = el("div", { class: "clone-card-box bd-card" }, inspect);
    cards.set(id, n);
    parts!.cards.appendChild(n);
  }
  const b = boxOf(it);
  const z = board.data!.view.zoom;
  const [x, y] = toStage([b.l, b.t]);
  const [w, h] = [(b.r - b.l) * z, (b.b - b.t) * z];
  Object.assign(n.style, { transform: `translate(${px(x)}, ${px(y)})`, width: px(w), height: px(h), zIndex: String(order) });
  n.classList.toggle("on", board.picked.has(it.id));
  n.classList.toggle("hover", hovered);
  n.classList.toggle("flow-drop", flowDropTarget() === it.id);
  n.classList.toggle("small", Math.min(w, h) < 64);
  const button = n.querySelector<HTMLElement>("button")!;
  button.hidden = (state.atlas?.findById(it.concept) ?? -1) < 0; // a whole layer, or the body
  const label = tr("split.popupOpen", { name: itemName(it) });
  if (button.title !== label) {
    button.title = label;
    button.setAttribute("aria-label", label);
  }
}

function frameNode(it: FrameItem, order: number): void {
  let n = frames.get(it.id);
  if (!n) {
    const { id } = it;
    const collapseBtn = el("button", {
      type: "button",
      class: "stage-frame-collapse",
      tabindex: "-1",
      html: icon("collapse"),
    });
    collapseBtn.append(el("span"));
    collapseBtn.addEventListener("pointerdown", (e) => e.stopPropagation());
    collapseBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      collapseSplitFrame(id);
    });
    const head = el("div", { class: "stage-frame-head", "data-item": id }, [
      el("i", { class: "stage-frame-ic", html: icon("apart") }),
      el("span", { class: "stage-frame-name" }),
      el("span", { class: "stage-frame-note" }),
      collapseBtn,
    ]);
    n = el("div", { class: "stage-frame" }, head);
    frames.set(id, n);
    parts!.frames.appendChild(n);
  }
  const b = boxOf(it);
  const z = board.data!.view.zoom;
  const [x, y] = toStage([b.l, b.t]);
  const isSplit = Boolean(it.split);
  Object.assign(n.style, { transform: `translate(${px(x)}, ${px(y)})`, width: px(it.w * z), height: px(it.h * z), zIndex: String(order) });
  n.classList.toggle("on", board.picked.has(it.id));
  n.classList.toggle("hover", board.hover === it.id && !board.busy);
  n.classList.toggle("drop", aids.drop === it.id || flowDropTarget() === it.id);
  n.classList.toggle("split-frame", isSplit);
  const name = n.querySelector<HTMLElement>(".stage-frame-name")!;
  if (name.textContent !== itemName(it)) name.textContent = name.title = itemName(it);
  const ic = n.querySelector<HTMLElement>(".stage-frame-ic")!;
  const note = n.querySelector<HTMLElement>(".stage-frame-note")!;
  const collapseBtn = n.querySelector<HTMLButtonElement>(".stage-frame-collapse")!;
  ic.hidden = !isSplit;
  note.hidden = !isSplit;
  collapseBtn.hidden = !isSplit || it.locked || lookOnly();
  if (isSplit) {
    const stats = splitFrameStats(it);
    const noteText = stats.flows > 0
      ? tr("board.splitFrameNoteFlows", { n: stats.parts, f: stats.flows })
      : tr("board.splitFrameNote", { n: stats.parts });
    if (note.textContent !== noteText) note.textContent = noteText;
    const tipParts = [tr("board.splitOrigin", { name: stats.originName })];
    if (stats.order) tipParts.push(tr(`split.order.${stats.order}` as never));
    const tip = tipParts.join(" · ");
    if (note.title !== tip) note.title = tip;
    const collapseLabel = tr("board.collapse");
    const collapseTip = tr("board.collapseTo", { name: stats.originName });
    const btnSpan = collapseBtn.querySelector("span")!;
    if (btnSpan.textContent !== collapseLabel) btnSpan.textContent = collapseLabel;
    if (collapseBtn.title !== collapseTip) {
      collapseBtn.title = collapseTip;
      collapseBtn.setAttribute("aria-label", collapseTip);
    }
  }
}

export function drawOverlay(): void {
  if (!board.on || !board.data) return;
  const p = (parts ??= build());
  const view = board.data.view;
  const all = items();
  const seen = new Set<string>();
  for (const it of all) {
    if (it.hidden || it.kind === "frame" || (it.kind === "organ" && !board.data.names)) continue;
    seen.add(it.id);
    if (it.kind === "text") wordsNode(it);
    else nameNode(it);
  }
  for (const [id, n] of nodes) {
    if (seen.has(id)) continue;
    n.remove();
    nodes.delete(id);
  }

  const framed = new Set<string>();
  all.forEach((it, n) => {
    if (it.kind !== "frame" || it.hidden) return;
    framed.add(it.id);
    frameNode(it, n);
  });
  for (const [id, n] of frames) {
    if (framed.has(id)) continue;
    n.remove();
    frames.delete(id);
  }
  const onCards = new Set<string>();
  all.forEach((it, n) => {
    if (it.kind !== "organ" || !it.card || it.hidden) return;
    onCards.add(it.id);
    cardNode(it, n, board.hover === it.id && !board.busy);
  });
  for (const [id, n] of cards) {
    if (onCards.has(id)) continue;
    n.remove();
    cards.delete(id);
  }

  const look = lookOnly();
  const picked = look ? [] : pickedItems().filter((i) => !i.hidden);
  const one = picked.length === 1 ? picked[0] : null;
  const over = look || board.busy ? undefined : itemById(board.hover);
  p.hover.hidden = !over || board.picked.has(over.id) || onCards.has(over.id) || framed.has(over.id);
  if (!p.hover.hidden) around(p.hover, over!);

  // Several: a thin line round each, and one frame round all.
  while (p.outs.childElementCount > (one ? 0 : picked.length)) p.outs.lastElementChild!.remove();
  if (!one) {
    picked.forEach((it, n) => around((p.outs.children[n] as HTMLElement) ?? p.outs.appendChild(el("div")), it));
  }
  const typing = one !== null && editing === one.id;
  p.frame.hidden = p.size.hidden = !picked.length || typing;
  if (picked.length && !typing) {
    const box = boxOfAll(picked)!;
    const [x, y] = toStage([box.l, box.t]);
    const w = (box.r - box.l) * view.zoom;
    const h = (box.b - box.t) * view.zoom;
    if (one) around(p.frame, one);
    else {
      put(p.frame, x, y, w, h);
      p.frame.style.transform = "";
    }
    const b = one ? localBox(one) : box;
    p.frame.classList.toggle("locked", picked.every((i) => i.locked));
    p.frame.classList.toggle("turning", one !== null && board.turning === one.id);
    p.frame.classList.toggle("flat", one?.kind !== "organ");
    // Cards are made larger and smaller, and wider or higher, but not turned.
    p.frame.classList.toggle("card", picked.some((i) => onCards.has(i.id) || i.kind === "frame"));
    p.frame.classList.toggle("one-card", one !== null && (onCards.has(one.id) || one.kind === "frame"));
    // Too small to hold: only the outer half of the grips stays out of the way of moving it.
    p.frame.classList.toggle("tiny", Math.min(b.r - b.l, b.b - b.t) * view.zoom < 28);
    const turning = one && board.turning === one.id;
    const text = turning ? tr("board.turning") : `${Math.round(b.r - b.l)} × ${Math.round(b.b - b.t)}`;
    if (p.size.textContent !== text) p.size.textContent = text;
    Object.assign(p.size.style, { left: px(x + w / 2), top: px(y + h + 8) });
  }

  p.marquee.hidden = !aids.marquee;
  if (aids.marquee) {
    const m = aids.marquee;
    const [x, y] = toStage([m.l, m.t]);
    put(p.marquee, x, y, (m.r - m.l) * view.zoom, (m.b - m.t) * view.zoom);
  }
  while (p.guides.childElementCount > aids.guides.length) p.guides.lastElementChild!.remove();
  aids.guides.forEach((g, n) => {
    const line = (p.guides.children[n] as HTMLElement) ?? p.guides.appendChild(el("i"));
    const [x, y] = toStage(g.axis === "x" ? [g.at, g.from] : [g.from, g.at]);
    line.className = g.axis;
    const long = (g.to - g.from) * view.zoom;
    put(line, x, y, g.axis === "x" ? 0 : long, g.axis === "x" ? long : 0);
  });

  p.empty.hidden = all.length > 0 || look;
  if (!p.empty.hidden) {
    p.empty.querySelector("p")!.textContent = tr("board.emptyLead");
  }
  drawBoardFlows();
}

/** Type a name over the one shown. */
export function renameOnBoard(id: string): void {
  drawOverlay();
  const it = itemById(id);
  const span = frames.get(id)?.querySelector<HTMLElement>(".stage-frame-name") ?? nodes.get(id)?.querySelector<HTMLElement>("span");
  if (it && span) inlineEdit(span, itemName(it), (text) => renameItem(it, text), tr("practice.rename"));
}

export const typing = (): boolean => editing !== null;

/** Type words in their place on the board. Empty ones go. */
export function editText(id: string): void {
  const it = itemById(id);
  if (it?.kind !== "text" || it.locked || lookOnly() || editing) return;
  drawOverlay();
  const n = nodes.get(id);
  if (!n) return;
  const before = it.text;
  editing = id;
  board.busy = true;
  n.contentEditable = "plaintext-only";
  n.classList.add("editing");
  n.focus({ preventScroll: true });
  getSelection()?.selectAllChildren(n);
  repaint();
  const end = (): void => {
    if (editing !== id) return;
    editing = null;
    n.contentEditable = "false";
    n.classList.remove("editing");
    getSelection()?.removeAllRanges();
    it.text = n.innerText.replace(/\s+$/, "").slice(0, BOARD_TEXT_MAX);
    n.textContent = it.text;
    if (!it.text.trim() && board.data) {
      board.data.items = board.data.items.filter((i) => i !== it);
      pick([]);
    }
    board.busy = false;
    if (it.text !== before) commit();
    else repaint();
  };
  n.addEventListener("blur", end, { once: true });
  n.oninput = () => {
    it.text = n.innerText.replace(/\n$/, "");
    repaint();
  };
  n.onkeydown = (e) => {
    e.stopPropagation();
    if (e.key === "Escape" || (e.key === "Enter" && (e.ctrlKey || e.metaKey))) {
      e.preventDefault();
      n.blur();
      layer().focus({ preventScroll: true });
    }
  };
}

/** The line round a frame and its name; its ground is in the picture already. */
function paintFrame(ctx: CanvasRenderingContext2D, it: FrameItem, named: boolean): void {
  const ink = getComputedStyle(layer()).getPropertyValue("--bd-ink").trim();
  const z = board.data!.view.zoom;
  const b = boxOf(it);
  const [x, y] = toStage([b.l, b.t]);
  ctx.save();
  ctx.lineWidth = it.split ? 1.25 : 1;
  ctx.strokeStyle = ctx.fillStyle = ink;
  ctx.globalAlpha = it.split ? 0.26 : 0.2;
  ctx.beginPath();
  ctx.roundRect(x, y, it.w * z, it.h * z, 12);
  ctx.stroke();
  ctx.globalAlpha = 0.72;
  ctx.textAlign = "left";
  ctx.font = wordsFont(12);
  if (named) {
    let caption = itemName(it);
    if (it.split) {
      const stats = splitFrameStats(it);
      const summary = stats.flows > 0
        ? tr("board.splitFrameNoteFlows", { n: stats.parts, f: stats.flows })
        : tr("board.splitFrameNote", { n: stats.parts });
      caption = `${caption} · ${summary}`;
    }
    ctx.fillText(caption, x + 2, y - 13);
  }
  ctx.restore();
}

/** The card again, on a picture that is being saved. */
function paintCard(ctx: CanvasRenderingContext2D, it: OrganItem): void {
  const b = boxOf(it);
  const z = board.data!.view.zoom;
  const [x, y] = toStage([b.l, b.t]);
  const [w, h] = [(b.r - b.l) * z, (b.b - b.t) * z];
  const dark = getComputedStyle(layer()).getPropertyValue("--bd-ink").trim() === "#f2f2f2";
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, Math.min(w, h) < 64 ? 10 : 22);
  ctx.fillStyle = dark ? "rgba(36,46,60,0.22)" : "rgba(255,255,255,0.2)";
  ctx.fill();
  ctx.lineWidth = 1.5;
  ctx.strokeStyle = dark ? "rgba(255,255,255,0.2)" : "rgba(15,23,42,0.12)";
  ctx.stroke();
}

/** The names and words again, on a picture that is being saved; `k` pixels of it to one of the page. */
export function paintWords(ctx: CanvasRenderingContext2D, k: number, names = true): void {
  if (!board.on || !board.data) return;
  const dark = getComputedStyle(layer());
  const ink = dark.getPropertyValue("--bd-ink").trim() || "#1e1e1e";
  const z = board.data.view.zoom;
  ctx.save();
  ctx.scale(k, k);
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  for (const it of items()) {
    if (it.hidden) continue;
    if (it.kind === "organ" && it.card) paintCard(ctx, it);
    if (it.kind === "frame") {
      paintFrame(ctx, it, names);
      continue;
    }
    if (it.kind === "text") {
      ctx.save();
      const [x, y] = toStage([it.x, it.y]);
      ctx.translate(x, y);
      ctx.rotate((it.roll * Math.PI) / 180);
      ctx.globalAlpha = it.alpha;
      ctx.fillStyle = it.color ? cssColor(it.color) : ink;
      ctx.font = wordsFont(it.size * z);
      const lines = it.text.split("\n");
      lines.forEach((l, n) => ctx.fillText(l, 0, (n - (lines.length - 1) / 2) * it.size * z * LINE));
      ctx.restore();
    } else if (names && board.data.names) {
      const b = boxOf(it);
      const [x, y] = toStage([(b.l + b.r) / 2, b.t]);
      ctx.fillStyle = ink;
      ctx.font = wordsFont(13);
      ctx.fillText(itemName(it), x, y - 17);
    }
  }
  ctx.restore();
  paintBoardFlows(ctx, k, names);
}

/** Whether a place on the stage belongs to something of the overlay that has a use of its own. */
export const itemAt = (target: EventTarget | null): string | null => (target as HTMLElement | null)?.closest<HTMLElement>("[data-item]")?.dataset.item ?? null;

/** The tip with the name of the part under the pointer. */
export function showTip(text: string | null, x = 0, y = 0): void {
  const tip = $("#hoverTip");
  tip.hidden = !text;
  if (!text) return;
  tip.textContent = text;
  const r = state.renderer.canvas.getBoundingClientRect();
  tip.style.left = `${x - r.left}px`;
  tip.style.top = `${y - r.top}px`;
}
