/** Drawn over the picture of a board: names, words, frames with their handles, lines to snap to. */

import { $, cssColor, el } from "../app/dom";
import { state, tr } from "../app/state";
import { inlineEdit } from "../ui/inlineEdit";
import { openLibrary } from "../ui/sidebar";
import { board, boxOf, boxOfAll, commit, itemById, itemName, items, LINE, localBox, lookOnly, pick, pickedItems, renameItem, repaint, toStage, wordsFont } from "./board";
import type { BoardItem, Guide, OrganItem, Rect, TextItem } from "./model";
import { BOARD_TEXT_MAX } from "./model";

const TURN = '<svg viewBox="0 0 24 24" aria-hidden="true"><ellipse cx="12" cy="12" rx="9" ry="3.6"/><path d="M12 3a4 9 0 0 1 0 18a4 9 0 0 1 0-18"/></svg>';

interface Parts {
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
let editing: string | null = null;

/** While something is dragged: the box being drawn round things, and the lines they snapped to. */
export const aids = { marquee: null as Rect | null, guides: [] as Guide[] };

export function layer(): HTMLElement {
  return $("#boardLayer");
}

function build(): Parts {
  const box = layer();
  const frame = el("div", { class: "bd-frame" });
  for (const c of ["nw", "ne", "se", "sw"]) frame.append(el("i", { class: `bd-spin ${c}`, "data-spin": c }), el("i", { class: `bd-grip ${c}`, "data-grip": c }));
  const orbit = el("i", { class: "bd-orbit", "data-orbit": "", html: TURN });
  frame.append(orbit);
  const open = el("button", { type: "button", class: "btn primary", onclick: () => openLibrary() });
  const p: Parts = {
    words: el("div", { class: "bd-words" }),
    guides: el("div", { class: "bd-guides" }),
    marquee: el("div", { class: "bd-marquee" }),
    hover: el("div", { class: "bd-hover" }),
    outs: el("div", { class: "bd-outs" }),
    frame,
    size: el("div", { class: "bd-size" }),
    empty: el("div", { class: "bd-empty" }, [el("b"), el("p"), open]),
  };
  box.setAttribute("aria-label", tr("board.page"));
  box.replaceChildren(p.words, p.guides, p.hover, p.outs, p.frame, p.size, p.marquee, p.empty);
  return p;
}

export function hideOverlay(): void {
  editing = null;
  nodes.clear();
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

export function drawOverlay(): void {
  if (!board.on || !board.data) return;
  const p = (parts ??= build());
  const view = board.data.view;
  const all = items();
  const seen = new Set<string>();
  for (const it of all) {
    if (it.hidden || (it.kind === "organ" && !board.data.names)) continue;
    seen.add(it.id);
    if (it.kind === "text") wordsNode(it);
    else nameNode(it);
  }
  for (const [id, n] of nodes) {
    if (seen.has(id)) continue;
    n.remove();
    nodes.delete(id);
  }

  const look = lookOnly();
  const picked = look ? [] : pickedItems().filter((i) => !i.hidden);
  const one = picked.length === 1 ? picked[0] : null;
  const over = look || board.busy ? undefined : itemById(board.hover);
  p.hover.hidden = !over || board.picked.has(over.id);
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
    p.empty.querySelector("b")!.textContent = tr("board.emptyTitle");
    p.empty.querySelector("p")!.textContent = tr("board.emptyLead");
    p.empty.querySelector("button")!.textContent = tr("board.openLibrary");
  }
}

/** Type a name over the one shown. */
export function renameOnBoard(id: string): void {
  drawOverlay();
  const it = itemById(id);
  const span = nodes.get(id)?.querySelector("span");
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
