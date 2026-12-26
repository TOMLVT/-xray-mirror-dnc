/** The things on a board as a list, front to back, as the layers of a design file. */

import { $, $$, cssColor, el } from "../app/dom";
import { state, tr } from "../app/state";
import { icon } from "../practice/icons";
import { markText, pageMarks, showMark } from "../practice/marks";
import { inlineEdit } from "../ui/inlineEdit";
import { board, collapseSplitFrame, commit, flows, flowTitle, hideItems, itemColor, itemName, items, lockItems, meshColor, partOn, partsOf, pick, pickFlow, removeFlow, renameItem, repaint, togglePart } from "./board";
import { editBoardFlowLabel } from "./flows";
import { boardMenu, flowMenu } from "./menu";
import type { FlowConnector } from "./flowModel";
import { type BoardItem, membersOf, moveBeside, tops } from "./model";

/** Things whose parts are listed under them. */
const open = new Set<string>();
/** Frames whose contents are not listed. */
const closed = new Set<string>();
/** Where a range picked with Shift starts. */
let anchor: string | null = null;

export function boardLayers(pane: HTMLElement): void {
  const list = [...items()].reverse();
  if (!list.length) {
    pane.appendChild(el("p", { class: "note layers-none", text: tr("board.layersNone") }));
    return;
  }
  const ul = el("ul", { class: "file-layers board-layers", role: "listbox", "aria-multiselectable": "true", "aria-label": tr("tab.layers") });
  const add = (it: BoardItem, inside: string | null): void => {
    const rows = [row(it), ...(open.has(it.id) ? under(it) : [])];
    if (inside) {
      for (const r of rows) r.dataset.in = inside;
      if (closed.has(inside)) for (const r of rows) r.hidden = true;
    }
    ul.append(...rows);
    if (it.kind === "frame") for (const m of list) if (m.frame === it.id) add(m, it.id);
  };
  for (const it of tops(list)) add(it, null);
  pane.appendChild(ul);
  const flowList = flows();
  if (flowList.length) {
    pane.appendChild(el("div", { class: "board-flow-head", text: tr("flow.list", { n: flowList.length }) }));
    const ful = el("ul", { class: "file-layers board-layers board-flows-list", role: "listbox", "aria-label": tr("flow.title") });
    for (const f of [...flowList].reverse()) ful.appendChild(flowRow(f));
    pane.appendChild(ful);
  }
  showPickedRows();
}

function flowRow(f: FlowConnector): HTMLElement {
  const title = flowTitle(f);
  const ic = el("i", { class: "layer-ic", html: icon("flow") });
  if (f.color) ic.style.setProperty("--flow-c", f.color);
  const del = el("button", { type: "button", class: "mini-btn", title: tr("flow.delete"), "aria-label": tr("flow.delete"), html: icon("trash") });
  del.addEventListener("click", (e) => {
    e.stopPropagation();
    removeFlow(f.id);
  });
  const li = el("li", { "data-flow-row": f.id, role: "option", tabindex: "0", title }, [
    el("div", { class: "layer-name" }, [ic, el("span", { text: title })]),
    del,
  ]);
  li.addEventListener("click", () => pickFlow(f.id));
  li.addEventListener("dblclick", (e) => {
    if (!(e.target as HTMLElement).closest("button")) editBoardFlowLabel(f.id);
  });
  li.addEventListener("pointerenter", () => {
    board.hoverFlow = f.id;
    repaint();
  });
  li.addEventListener("pointerleave", () => {
    if (board.hoverFlow === f.id) {
      board.hoverFlow = null;
      repaint();
    }
  });
  li.addEventListener("contextmenu", (e) => {
    e.preventDefault();
    pickFlow(f.id);
    flowMenu(f, { x: e.clientX, y: e.clientY });
  });
  li.addEventListener("keydown", (e) => {
    if (e.target !== li) return;
    if (e.key === "Enter" || e.key === " ") pickFlow(f.id);
    else if (e.key === "Delete" || e.key === "Backspace") removeFlow(f.id);
    else return;
    e.preventDefault();
    e.stopPropagation();
  });
  return li;
}

const small = (ic: "eye" | "eyeOff" | "lock" | "unlock" | "collapse", label: string, on: boolean, run: () => void): HTMLElement => {
  const b = el("button", { type: "button", class: on ? "mini-btn stay" : "mini-btn", title: label, "aria-label": label, html: icon(ic) });
  b.addEventListener("click", (e) => {
    e.stopPropagation();
    run();
  });
  return b;
};

function row(it: BoardItem): HTMLElement {
  const deep = it.kind === "frame" ? membersOf(items(), it.id).length > 0 : it.kind === "organ" && (pageMarks().some((m) => m.item === it.id) || partsOf(it).length > 1);
  const isOpen = (): boolean => (it.kind === "frame" ? !closed.has(it.id) : open.has(it.id));
  const caret = el("button", { type: "button", class: "layer-caret", "aria-expanded": String(isOpen()), "aria-label": tr("board.parts"), html: deep ? icon("next") : "" });
  caret.disabled = !deep;
  caret.addEventListener("click", (e) => {
    e.stopPropagation();
    const old = caret.closest("li")!;
    if (it.kind === "frame") {
      if (!closed.delete(it.id)) closed.add(it.id);
      for (const r of $$(`#practicePane [data-in="${it.id}"]`)) r.hidden = closed.has(it.id);
      caret.setAttribute("aria-expanded", String(isOpen()));
      return;
    }
    if (!open.delete(it.id)) open.add(it.id);
    while (old.nextElementSibling?.classList.contains("sub")) old.nextElementSibling.remove();
    if (open.has(it.id)) {
      const parts = under(it);
      if (old.dataset.in) for (const r of parts) r.dataset.in = old.dataset.in;
      old.after(...parts);
    }
    caret.setAttribute("aria-expanded", String(open.has(it.id)));
  });
  const mark = it.kind !== "organ" ? el("i", { class: "layer-ic", html: icon(it.kind === "frame" && it.split ? "apart" : it.kind) }) : el("i", { class: "swatch" });
  if (it.kind === "organ") mark.style.background = cssColor(itemColor(it));
  const name = el("span", { text: itemName(it) });
  const collapseBtn = it.kind === "frame" && it.split && !it.locked
    ? small("collapse", tr("board.collapseTo", { name: itemName(it.split.organ) }), false, () => collapseSplitFrame(it.id))
    : null;
  const li = el("li", { "data-item-row": it.id, role: "option", tabindex: "0", draggable: "true", class: it.hidden ? "off" : "", title: itemName(it) }, [
    caret,
    el("div", { class: "layer-name" }, [mark, name]),
    collapseBtn,
    small(it.locked ? "lock" : "unlock", tr(it.locked ? "board.unlock" : "board.lock"), it.locked, () => lockItems([it])),
    small(it.hidden ? "eyeOff" : "eye", tr(it.hidden ? "practice.show1" : "insp.hide"), it.hidden, () => hideItems([it])),
  ]);
  const rename = (): void => inlineEdit(name, itemName(it), (text) => queueMicrotask(() => renameItem(it, text)), tr("practice.rename"));
  li.addEventListener("click", (e) => {
    if ((e.target as HTMLElement).closest(".inline-edit")) return;
    pickRow(it.id, e);
  });
  li.addEventListener("dblclick", (e) => !(e.target as HTMLElement).closest("button") && rename());
  li.addEventListener("pointerenter", () => hover(it.id));
  li.addEventListener("pointerleave", () => hover(null));
  li.addEventListener("contextmenu", (e) => {
    e.preventDefault();
    boardMenu(it, -1, { x: e.clientX, y: e.clientY });
  });
  li.addEventListener("keydown", (e) => {
    if (e.target !== li) return;
    if (e.key === "Enter" || e.key === " ") pickRow(it.id, e);
    else if (e.key === "F2") rename();
    else if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      const all = $$("#practicePane [data-item-row]:not([hidden])");
      const to = all[all.indexOf(li) + (e.key === "ArrowDown" ? 1 : -1)];
      to?.focus();
      if (to) pick([to.dataset.itemRow!]);
    } else if (e.key === "ArrowRight" && !isOpen() && deep) caret.click();
    else if (e.key === "ArrowLeft" && isOpen() && deep) caret.click();
    else return;
    e.preventDefault();
    e.stopPropagation();
  });
  bindOrder(li, it.id);
  return li;
}

function hover(id: string | null): void {
  if (board.hover === id) return;
  board.hover = id;
  repaint();
}

function pickRow(id: string, e: { shiftKey: boolean; ctrlKey: boolean; metaKey: boolean }): void {
  const ids = items().map((i) => i.id);
  if (e.shiftKey && anchor && ids.includes(anchor)) {
    const [a, b] = [ids.indexOf(anchor), ids.indexOf(id)].sort((x, y) => x - y);
    pick(ids.slice(a, b + 1));
    return;
  }
  if (e.ctrlKey || e.metaKey) pick(board.picked.has(id) ? [...board.picked].filter((x) => x !== id) : [...board.picked, id]);
  else pick([id]);
  anchor = id;
}

/** Dragged up or down the list, a thing comes to lie over or under the others. */
function bindOrder(li: HTMLElement, id: string): void {
  li.addEventListener("dragstart", (e) => {
    if (!board.picked.has(id)) pick([id]);
    e.dataTransfer!.setData("text/x-board-item", id);
    e.dataTransfer!.effectAllowed = "move";
  });
  const upper = (e: DragEvent): boolean => {
    const r = li.getBoundingClientRect();
    return e.clientY < r.top + r.height / 2;
  };
  const clear = (): void => li.classList.remove("drop-over", "drop-under");
  li.addEventListener("dragover", (e) => {
    if (!e.dataTransfer!.types.includes("text/x-board-item")) return;
    e.preventDefault();
    clear();
    li.classList.add(upper(e) ? "drop-over" : "drop-under");
  });
  li.addEventListener("dragleave", clear);
  li.addEventListener("drop", (e) => {
    e.preventDefault();
    clear();
    if (!board.data || board.picked.has(id)) return;
    board.data.items = moveBeside(board.data.items, board.picked, id, upper(e));
    commit();
  });
}

/** Marks on a thing, then the parts it is made of. */
function under(it: BoardItem): HTMLElement[] {
  if (it.kind !== "organ") return [];
  const marks = pageMarks().filter((m) => m.item === it.id);
  let n = 0;
  const rows = marks.map((m) => {
    const all = pageMarks().filter((x) => x.kind === "note");
    if (m.kind === "note") n = all.indexOf(m) + 1;
    const text = m.kind === "note" ? `${n}. ${m.text}` : markText(m);
    const b = el("button", { type: "button", class: "layer-name", title: text, html: icon(m.kind), onclick: () => showMark(m) });
    b.appendChild(el("span", { text }));
    return el("li", { class: "sub" }, b);
  });
  for (const p of partsOf(it)) {
    const on = partOn(it, p);
    const sw = el("i", { class: "swatch" });
    const { elements } = state.atlas!;
    const big = p.els.reduce((a, e) => (elements[e].n > elements[a].n ? e : a));
    sw.style.background = cssColor(it.color ?? meshColor(big));
    const name = el("button", { type: "button", class: "layer-name", title: p.name, onclick: () => togglePart(it, p) }, [sw, el("span", { text: p.name })]);
    rows.push(el("li", { class: on ? "sub" : "sub off" }, [name, small(on ? "eye" : "eyeOff", tr(on ? "insp.hide" : "practice.show1"), !on, () => togglePart(it, p))]));
  }
  return rows;
}

export function showPickedRows(): void {
  for (const li of $$("#practicePane [data-item-row]")) {
    const on = board.picked.has(li.dataset.itemRow!);
    li.classList.toggle("sel", on);
    li.setAttribute("aria-selected", String(on));
  }
  for (const li of $$("#practicePane [data-flow-row]")) {
    const on = board.pickedFlow === li.dataset.flowRow;
    li.classList.toggle("sel", on);
    li.setAttribute("aria-selected", String(on));
  }
  const first = $("#practicePane").querySelector<HTMLElement>("[data-item-row].sel, [data-flow-row].sel");
  if (first && !document.activeElement?.closest("#practicePane")) first.scrollIntoView({ block: "nearest" });
}
