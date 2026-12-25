/** Notes and labels pinned to the model: drawn over the 3D view, following it as it turns. */

import { $, $$, el } from "../app/dom";
import { board, fitPicked, markOnBoard, pick, sight } from "../board/board";
import type { OrganItem } from "../board/model";
import { state, tr } from "../app/state";
import { openMenu } from "../ui/menu";
import { nameOf } from "../ui/names";
import { surfacePoint } from "../viewer/surfacePoint";
import type { SplitMark } from "../split/view";
import { marksChanged, presenting } from "./controller";
import { icon } from "./icons";
import { activePage, type Mark, newId, TEXT_MAX } from "./model";
import { setTool } from "./tools";

interface Shown {
  mark: Mark;
  node: HTMLElement;
  /** Index of the mesh it sits on, -1 when this atlas has none such. */
  mesh: number;
  line: SVGLineElement | null;
}

const SVG = "http://www.w3.org/2000/svg";
const LABEL_OFF: [number, number] = [56, -44];
let shown: Shown[] = [];
let selected: string | null = null;
/** The note being read or written, and whether it is new. */
let open: { mark: Mark; fresh: boolean; pop: HTMLElement } | null = null;
let meshes: { atlas: unknown; of: Map<string, number> } | null = null;

export const pageMarks = (): Mark[] => (state.file ? activePage(state.file).marks : []);
export const selectedMark = (): string | null => selected;

function meshOf(key: string): number {
  if (meshes?.atlas !== state.atlas) meshes = { atlas: state.atlas, of: new Map(state.atlas?.elements.map((e, i) => [e.k, i])) };
  return meshes.of.get(key) ?? -1;
}

/** The words of a mark: its own, or the name of the structure in the interface language. */
export function markText(m: Mark): string {
  if (m.text) return m.text;
  const ci = state.atlas?.findById(m.concept) ?? -1;
  return ci >= 0 ? nameOf(ci) : m.concept;
}

export const markPlace = (m: Mark): string => {
  const ci = state.atlas?.findById(m.concept) ?? -1;
  return ci >= 0 ? nameOf(ci) : "";
};

// ---- drawing ----

export function renderMarks(): void {
  const box = $("#marks");
  box.textContent = "";
  shown = [];
  const list = pageMarks();
  if (open && !open.fresh && !list.includes(open.mark)) {
    const again = list.find((m) => m.id === open!.mark.id);
    closeNote();
    if (again) openNote(again);
  }
  const svg = document.createElementNS(SVG, "svg");
  box.appendChild(svg);
  let n = 0;
  for (const mark of open?.fresh ? [...list, open.mark] : list) {
    const mesh = meshOf(mark.mesh);
    let node: HTMLElement;
    let line: SVGLineElement | null = null;
    if (mark.kind === "note") {
      n++;
      node = el("button", { type: "button", class: "mark-note", "data-mark": mark.id, title: mark.text, "aria-label": tr("practice.noteN", { n }) }, el("span", { text: String(n) }));
      node.addEventListener("click", () => (open?.mark === mark ? closeNote() : openNote(mark)));
    } else {
      node = el("div", { class: "mark-label", "data-mark": mark.id, text: markText(mark), tabindex: "0", role: "button" });
      line = document.createElementNS(SVG, "line");
      const dot = document.createElementNS(SVG, "circle");
      dot.setAttribute("r", "3");
      const g = document.createElementNS(SVG, "g");
      g.append(line, dot);
      svg.appendChild(g);
      bindLabel(node, mark);
    }
    node.classList.toggle("sel", mark.id === selected);
    node.addEventListener("contextmenu", (e) => {
      e.preventDefault();
      if (presenting) return;
      selectMark(mark.id);
      markMenu(mark, { x: e.clientX, y: e.clientY });
    });
    box.appendChild(node);
    shown.push({ mark, node, mesh, line });
  }
  if (open) box.appendChild(open.pop);
  placeMarks();
}

/** Where a mark is on screen: null when what it sits on is not shown. `away`: it faces away from the viewer. */
function spot(m: Mark, mesh: number): { x: number; y: number; away: boolean } | null {
  if (board.on) return markOnBoard(m, mesh);
  if (board.inBody) return null; // the names of the structures are there
  const r = state.renderer;
  if (mesh < 0 || !r.visible[mesh]) return null;
  const off = state.split.offsetOf(mesh);
  const p = [m.at[0] + off[0], m.at[1] + off[1], m.at[2] + off[2]];
  const c = r.clip.plane;
  if (r.clip.on && c[0] * p[0] + c[1] * p[1] + c[2] * p[2] + c[3] > 1e-4) return null;
  const s = r.project(p);
  if (!s) return null;
  const eye = r.viewer;
  const away = m.normal[0] * (eye[0] - p[0]) + m.normal[1] * (eye[1] - p[1]) + m.normal[2] * (eye[2] - p[2]) < 0;
  return { x: s[0], y: s[1], away };
}

/** A label on a board stands closer to its place as one zooms out, so that the picture stays the same. */
const offScale = (): number => (board.on ? board.data!.view.zoom : 1);

/** Bring the marks in line with the camera; called with every picture. */
export function placeMarks(): void {
  if (!shown.length) return;
  const on = state.mode === "explore"; // in a quiz they would give the answers away
  $("#marks").hidden = !on;
  if (!on) return;
  const k = offScale();
  for (const { mark, node, mesh, line } of shown) {
    const s = spot(mark, mesh);
    const g = line?.parentNode as SVGGElement | null;
    node.hidden = !s;
    g?.toggleAttribute("hidden", !s);
    if (open?.mark === mark) open.pop.hidden = !s;
    if (!s) continue;
    node.classList.toggle("away", s.away);
    g?.classList.toggle("away", s.away);
    const [ox, oy] = mark.kind === "label" ? [mark.off[0] * k, mark.off[1] * k] : [0, 0];
    node.style.transform = `translate(${s.x + ox}px, ${s.y + oy}px)`;
    if (line) {
      const dot = line.nextSibling as SVGCircleElement;
      for (const [k, v] of [["x1", s.x], ["y1", s.y], ["x2", s.x + ox], ["y2", s.y + oy]] as const) line.setAttribute(k, String(v));
      dot.setAttribute("cx", String(s.x));
      dot.setAttribute("cy", String(s.y));
    }
    if (open?.mark === mark) {
      const stage = $("#stage");
      const w = open.pop.offsetWidth;
      const right = s.x + 26 + w < stage.clientWidth - 8;
      const x = right ? s.x + 26 : Math.max(8, s.x - 26 - w);
      const y = Math.max(8, Math.min(s.y - 28, stage.clientHeight - open.pop.offsetHeight - 8));
      open.pop.style.transform = `translate(${x}px, ${y}px)`;
    }
  }
}

/** The labels as they stand, for a saved picture. */
export function labelMarks(): SplitMark[] {
  if (!state.file || state.mode !== "explore") return [];
  const k = offScale();
  return shown.flatMap(({ mark, mesh }): SplitMark[] => {
    const s = mark.kind === "label" ? spot(mark, mesh) : null;
    if (!s || s.away) return [];
    const [x, y] = [s.x + mark.off[0] * k, s.y + mark.off[1] * k];
    const align = Math.abs(mark.off[0]) < 24 ? "center" : mark.off[0] > 0 ? "left" : "right";
    return [{ text: markText(mark), x, y, align, line: [s.x, s.y, x, y] }];
  });
}

// ---- putting them on ----

/** Pin a label or start a note where the model was clicked. */
export function placeMark(kind: Mark["kind"], mesh: number, clientX: number, clientY: number): void {
  const a = state.atlas;
  if (!state.file || !a || !state.loaded || mesh < 0) return;
  const r = state.renderer;
  const e = a.elements[mesh];
  const off = state.split.offsetOf(mesh);
  const ray = r.ray(clientX, clientY);
  ray.from = [ray.from[0] - off[0], ray.from[1] - off[1], ray.from[2] - off[2]];
  // A thin mesh can be missed by a hair: then its middle will do.
  const hit = surfacePoint(ray, e, state.loaded.geometry, r.clip.on ? r.clip.plane : null) ?? {
    at: [(e.b[0] + e.b[3]) / 2, (e.b[1] + e.b[4]) / 2, (e.b[2] + e.b[5]) / 2] as Mark["at"],
    normal: [-ray.dir[0], -ray.dir[1], -ray.dir[2]] as Mark["normal"],
  };
  pin({ id: newId(), kind, mesh: e.k, concept: a.concepts[a.conceptOf(mesh)].id, at: hit.at, normal: hit.normal, text: "", off: [0, 0], made: Date.now() }, clientX);
}

/** The same on a thing that lies on a board. */
export function placeOnBoard(kind: Mark["kind"], it: OrganItem, mesh: number, clientX: number, clientY: number): void {
  const a = state.atlas;
  const ray = sight(it, clientX, clientY);
  if (!a || !state.loaded || !ray || mesh < 0) return;
  const e = a.elements[mesh];
  const hit = surfacePoint(ray, e, state.loaded.geometry) ?? {
    at: [(e.b[0] + e.b[3]) / 2, (e.b[1] + e.b[4]) / 2, (e.b[2] + e.b[5]) / 2] as Mark["at"],
    normal: [-ray.dir[0], -ray.dir[1], -ray.dir[2]] as Mark["normal"],
  };
  pin({ id: newId(), kind, item: it.id, mesh: e.k, concept: a.concepts[a.conceptOf(mesh)].id, at: hit.at, normal: hit.normal, text: "", off: [0, 0], made: Date.now() }, clientX);
}

/** Put a mark on the page: a label at once, a note once it is written. */
function pin(mark: Mark, clientX: number): void {
  setTool("select");
  if (mark.kind === "note") {
    openNote(mark, true);
    return;
  }
  // Away from the middle of the view, so the line does not cross the structure.
  const { canvas } = state.renderer;
  const k = offScale();
  const left = board.on && mark.item ? leftOf(mark) : clientX - canvas.getBoundingClientRect().left < canvas.clientWidth / 2;
  mark.off = [(left ? -LABEL_OFF[0] : LABEL_OFF[0]) / k, LABEL_OFF[1] / k];
  pageMarks().push(mark);
  selected = mark.id;
  marksChanged();
}

export const labelMenuName = (mesh: number): string => nameOf(state.atlas!.conceptOf(mesh));

/** On a board the label stands on the nearer side of the thing itself. */
function leftOf(mark: Mark): boolean {
  const s = markOnBoard({ ...mark, kind: "note" }, meshOf(mark.mesh));
  const mid = board.data!.items.find((i) => i.id === mark.item)!;
  return s !== null && s.x < (mid.x - board.data!.view.x) * offScale() + state.renderer.canvas.clientWidth / 2;
}

/** Label a structure without pointing at it: at the top of its largest part on screen. */
export function labelStructure(ci: number): void {
  const a = state.atlas;
  if (!a || !state.file) return;
  const size = (i: number): number => a.elements[i].n;
  const mesh = a.concepts[ci].el.filter((i) => state.renderer.visible[i]).sort((x, y) => size(y) - size(x))[0];
  if (mesh === undefined) return;
  const e = a.elements[mesh];
  const mid: Mark["at"] = [(e.b[0] + e.b[3]) / 2, (e.b[1] + e.b[4]) / 2, (e.b[2] + e.b[5]) / 2];
  const eye = state.renderer.viewer;
  const d = [mid[0] - eye[0], mid[1] - eye[1], mid[2] - eye[2]];
  const k = 1 / Math.hypot(...d);
  const hit = surfacePoint({ from: eye, dir: [d[0] * k, d[1] * k, d[2] * k] }, e, state.loaded!.geometry);
  const mark: Mark = {
    id: newId(), kind: "label", mesh: e.k, concept: a.concepts[ci].id, at: hit?.at ?? mid, normal: hit?.normal ?? [-d[0] * k, -d[1] * k, -d[2] * k],
    text: "", off: [...LABEL_OFF], made: Date.now(),
  };
  pageMarks().push(mark);
  selected = mark.id;
  marksChanged();
}

export function deleteMark(id: string): void {
  const list = pageMarks();
  const i = list.findIndex((m) => m.id === id);
  if (i < 0) return;
  if (open?.mark.id === id) closeNote();
  list.splice(i, 1);
  if (selected === id) selected = null;
  marksChanged();
}

export function selectMark(id: string | null): void {
  selected = id;
  if (id === null) closeNote();
  for (const n of $$("#marks [data-mark]")) n.classList.toggle("sel", n.dataset.mark === id);
}

/** Turn the model so that a mark faces the viewer, and open it. */
export function showMark(m: Mark): void {
  const g = state.renderer.goal;
  if (board.on) {
    if (m.item) pick([m.item]);
    fitPicked();
  } else if (!state.split.open) {
    const yaw = Math.hypot(m.normal[0], m.normal[2]) > 0.2 ? Math.atan2(m.normal[0], m.normal[2]) : g.yaw;
    state.renderer.animateTo({ ...g, yaw, pitch: Math.max(-1.2, Math.min(1.2, Math.asin(Math.max(-1, Math.min(1, m.normal[1]))))) * 0.6, target: [...m.at], dist: Math.min(g.dist, 1.1) });
  }
  selectMark(m.id);
  if (m.kind === "note") openNote(m);
}

function markMenu(m: Mark, at: { x: number; y: number }): void {
  openMenu(at, [
    { label: tr("practice.edit"), run: () => (m.kind === "note" ? openNote(m, false, true) : editLabel(m)) },
    m.kind === "label" && m.text !== "" && { label: tr("practice.labelReset"), run: () => setLabel(m, "") },
    { label: tr("practice.show"), run: () => showMark(m) },
    "-",
    { label: tr("practice.delete"), keys: "Del", danger: true, run: () => deleteMark(m.id) },
  ]);
}

// ---- labels ----

function setLabel(m: Mark, text: string): void {
  m.text = text.replace(/\s+/g, " ").trim().slice(0, 200);
  if (m.text === markPlace(m)) m.text = ""; // the structure's own name goes on following the language
  marksChanged();
}

export function editLabel(m: Mark): void {
  const node = shown.find((s) => s.mark.id === m.id)?.node;
  if (!node) return;
  node.contentEditable = "plaintext-only";
  node.classList.add("editing");
  node.focus();
  getSelection()?.selectAllChildren(node);
  const end = (keep: boolean): void => {
    node.removeEventListener("blur", blur);
    if (keep) setLabel(m, node.textContent ?? "");
    else renderMarks();
  };
  const blur = (): void => end(true);
  node.addEventListener("blur", blur);
  node.addEventListener("keydown", (e) => {
    e.stopPropagation();
    if (e.key === "Enter") e.preventDefault();
    if (e.key === "Enter" || e.key === "Escape") end(e.key === "Enter");
  });
}

/** A label is dragged about its place; double click edits it. */
function bindLabel(node: HTMLElement, m: Mark): void {
  let from: { x: number; y: number; off: [number, number]; moved: boolean } | null = null;
  node.addEventListener("pointerdown", (e) => {
    if (e.button !== 0 || presenting || node.isContentEditable) return;
    e.preventDefault();
    node.focus({ preventScroll: true });
    node.setPointerCapture(e.pointerId);
    from = { x: e.clientX, y: e.clientY, off: [...m.off], moved: false };
    selectMark(m.id);
  });
  node.addEventListener("pointermove", (e) => {
    if (!from) return;
    const [dx, dy] = [e.clientX - from.x, e.clientY - from.y];
    if (!from.moved && Math.hypot(dx, dy) < 3) return;
    from.moved = true;
    m.off = [Math.round(from.off[0] + dx / offScale()), Math.round(from.off[1] + dy / offScale())];
    placeMarks();
  });
  const end = (): void => {
    const moved = from?.moved;
    from = null;
    if (moved) marksChanged();
  };
  node.addEventListener("pointerup", end);
  node.addEventListener("pointercancel", end);
  node.addEventListener("dblclick", () => !presenting && editLabel(m));
  node.addEventListener("keydown", (e) => {
    if (e.key !== "Enter" || node.isContentEditable || presenting) return;
    e.preventDefault();
    e.stopPropagation();
    editLabel(m);
  });
}

// ---- notes ----

export function closeNote(): void {
  if (!open) return;
  const { fresh, pop } = open;
  open = null;
  pop.remove();
  if (fresh) renderMarks(); // a note never written leaves no pin
}

/** Read a note, or write one: `fresh` for a new one, `edit` to change an old one. */
export function openNote(mark: Mark, fresh = false, edit = fresh): void {
  closeNote();
  selected = mark.id;
  const place = markPlace(mark);
  const pop = el("div", { class: "note-pop", role: "dialog", "aria-label": tr("practice.note") });
  const close = el("button", { type: "button", class: "mini-btn", title: tr("practice.close"), "aria-label": tr("practice.close"), html: icon("close"), onclick: closeNote });
  const more = el("button", { type: "button", class: "mini-btn", title: tr("practice.more"), "aria-label": tr("practice.more"), text: "⋯" });
  more.addEventListener("click", () =>
    openMenu(more, [
      { label: tr("practice.edit"), run: () => openNote(mark, false, true) },
      { label: tr("practice.delete"), danger: true, run: () => deleteMark(mark.id) },
    ]),
  );
  pop.appendChild(el("header", {}, [el("b", { text: place || tr("practice.note") }), fresh || presenting ? null : more, close]));
  if (edit) {
    const text = el("textarea", { rows: "3", maxlength: String(TEXT_MAX), placeholder: tr("practice.notePh"), "aria-label": tr("practice.note") });
    text.value = mark.text;
    const send = el("button", { type: "button", class: "send", title: tr("practice.noteSend"), "aria-label": tr("practice.noteSend"), html: icon("send") });
    const sync = (): void => {
      send.disabled = !text.value.trim();
      text.style.height = "auto";
      text.style.height = `${Math.min(180, text.scrollHeight)}px`;
    };
    const commit = (): void => {
      const words = text.value.trim();
      if (!words) return;
      mark.text = words;
      if (fresh) pageMarks().push(mark);
      open!.fresh = false;
      closeNote();
      marksChanged();
      openNote(mark);
    };
    send.addEventListener("click", commit);
    text.addEventListener("input", sync);
    text.addEventListener("keydown", (e) => {
      e.stopPropagation();
      if (e.key === "Enter" && !e.shiftKey && !e.isComposing) {
        e.preventDefault();
        commit();
      } else if (e.key === "Escape") closeNote();
    });
    pop.appendChild(el("div", { class: "note-write" }, [text, send]));
    requestAnimationFrame(() => {
      text.focus({ preventScroll: true });
      sync();
    });
  } else {
    const p = el("p", { text: mark.text });
    p.addEventListener("dblclick", () => !presenting && openNote(mark, false, true));
    pop.appendChild(p);
  }
  open = { mark, fresh, pop };
  if (fresh) renderMarks();
  else {
    $("#marks").appendChild(pop);
    for (const n of $$("#marks [data-mark]")) n.classList.toggle("sel", n.dataset.mark === selected);
    placeMarks();
  }
}
export const noteOpen = (): boolean => open !== null;
