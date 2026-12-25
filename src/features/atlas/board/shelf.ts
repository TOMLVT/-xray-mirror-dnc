/**
 * The library beside an open file: small cards of structures to drag onto the page. On a board a structure comes to
 * lie where it is dropped; on the model it is shown in its own place in the body.
 */

import { $, el } from "../app/dom";
import { catName, fmt, isNarrow, state, tr } from "../app/state";
import type { AtlasKey } from "../i18n";
import { goToBoard, presenting } from "../practice/controller";
import { icon } from "../practice/icons";
import { applyVisibility, ensureVisible } from "../ui/layers";
import { openMenu } from "../ui/menu";
import { otherName } from "../ui/names";
import { closeDrawers } from "../ui/sidebar";
import { toast } from "../ui/toast";
import { openCatalog } from "../viewer/catalogMode";
import { select } from "../viewer/selection";
import { addOrgan, board, conceptName, makeOrgan, putSize, shape, tints, toBoard } from "./board";

import { boxFrom, conceptEls, drawnAt } from "./shape";

/** English names, as in the atlases: the first of "a|b" that the one open has. */
const GROUPS: [AtlasKey, string[]][] = [
  ["shelf.organs", ["heart", "brain", "right lung", "left lung", "tracheobronchial tree", "liver", "gallbladder", "stomach", "pancreas", "spleen", "small intestine", "large intestine", "esophagus", "thymus"]],
  ["shelf.head", ["skull", "mandible", "tooth", "left eyeball", "tongue", "larynx", "cerebellum", "brainstem", "spinal cord"]],
  ["shelf.bones", ["vertebral column", "rib cage|thoracic cage", "sternum", "left clavicle", "left scapula", "left humerus", "left hand", "bony pelvis", "sacrum", "left femur", "left patella", "left tibia", "left foot", "left lower limb"]],
  ["shelf.muscles", ["diaphragm", "left sternocleidomastoid", "left serratus anterior", "left external oblique", "left brachialis", "left psoas major", "left gluteus maximus", "left sartorius", "left rectus femoris", "left vastus lateralis", "left tibialis anterior", "left soleus"]],
  ["shelf.vessels", ["aorta", "coronary artery", "pulmonary artery", "common carotid artery", "superior vena cava", "inferior vena cava", "hepatic portal vein", "great saphenous vein"]],
  ["shelf.uro", ["kidney", "left ureter", "urinary bladder", "adrenal gland", "prostate", "testis", "uterus", "left ovary", "vagina", "left mammary gland", "placenta"]],
];
const WHOLE = ["body", "layer:bone", "layer:muscle", "layer:artery", "layer:vein", "layer:nervous", "layer:organ"];

const PIC = 176; // twice the size it is shown at
const FILL = 1.1; // room round the structure
const PAGE = 48;

let query = "";
/** What the list was made for: the body and the kind of page. */
let madeFor = "";
/** A layer to list, or "" for the usual ones. */
let layer = "";
let shown = PAGE;

const pictures = new Map<string, string>();
const pictureKey = (concept: string): string => `${state.loaded!.source.id}/${concept}`;

/** A picture of a structure on clear ground, drawn from the model itself. */
function picture(concept: string): string {
  const key = pictureKey(concept);
  let url = pictures.get(key);
  if (url !== undefined) return url;
  url = "";
  const it = makeOrgan(concept, PIC / FILL);
  const s = it && shape(it);
  if (it && s) {
    const b = boxFrom(s, it);
    const data = state.renderer.snapshot([{ els: s.els, ...drawnAt(s, it, { x: (b.l + b.r) / 2, y: (b.t + b.b) / 2, zoom: 1 }, PIC, PIC), alpha: 1, color: null, tints: tints() }], PIC);
    if (data) {
      const c = document.createElement("canvas");
      c.width = c.height = PIC;
      c.getContext("2d")!.putImageData(data, 0, 0);
      url = c.toDataURL("image/webp", 0.85);
    }
  }
  if (!state.renderer.gl.isContextLost()) pictures.set(key, url);
  return url;
}

/** Pictures are drawn as their cards come into view, a few with each frame. */
const waiting = new Map<HTMLImageElement, string>();
let drawing = 0;
const watcher = new IntersectionObserver((seen) => {
  for (const { target, isIntersecting } of seen) {
    const img = target as HTMLImageElement;
    if (isIntersecting) waiting.set(img, img.dataset.concept!);
    else waiting.delete(img);
  }
  if (waiting.size && !drawing) drawing = requestAnimationFrame(drawSome);
}, { rootMargin: "120px" });

function drawSome(): void {
  const until = performance.now() + 10;
  for (const [img, concept] of waiting) {
    waiting.delete(img);
    watcher.unobserve(img);
    if (!img.isConnected || !state.loaded) continue;
    img.src = picture(concept);
    if (performance.now() > until) break;
  }
  drawing = waiting.size ? requestAnimationFrame(drawSome) : 0;
}

// ---- the page of the sidebar ----

let found: { atlas: unknown; of: Map<string, string[]> } | null = null;
/** Structures of a layer: those with most parts first. */
function ofLayer(cat: string): string[] {
  const a = state.atlas!;
  if (found?.atlas !== a) {
    const of = new Map<string, number[]>();
    a.concepts.forEach((c, ci) => {
      if (c.synthetic || c.orphan || !c.el.length) return;
      const t = a.categoryOf(ci);
      of.set(t, [...(of.get(t) ?? []), ci]);
    });
    found = {
      atlas: a,
      of: new Map([...of].map(([k, list]) => [k, list.sort((x, y) => a.concepts[y].el.length - a.concepts[x].el.length || a.concepts[x].name.localeCompare(a.concepts[y].name)).map((ci) => a.concepts[ci].id)])),
    };
  }
  return found.of.get(cat) ?? [];
}

function usual(names: string[]): string[] {
  const a = state.atlas!;
  const by = (name: string): string | undefined => a.concepts.find((c) => c.name.toLowerCase() === name && c.el.length > 0)?.id;
  return names.map((n) => n.split("|").map(by).find(Boolean)).filter((id): id is string => Boolean(id));
}

const kindOfPage = (): string => `${state.loaded?.source.id} ${Boolean(board.data)}`;
/** Another page or body is open: the list may be about something else. */
export function syncShelf(): void {
  if (madeFor && madeFor !== kindOfPage() && !$("#shelfPane").hidden) list();
}

export function renderShelf(): void {
  const pane = $("#shelfPane");
  if (!pane.childElementCount) {
    const input = el("input", { id: "shelfSearch", type: "search", autocomplete: "off", spellcheck: "false" });
    input.addEventListener("input", () => {
      query = input.value;
      shown = PAGE;
      list();
    });
    input.addEventListener("keydown", (e) => {
      if (e.key === "Escape") {
        input.value = query = "";
        list();
        input.blur();
      } else if (e.key === "Enter") pane.querySelector<HTMLElement>(".shelf-card")?.click();
      else if (e.key === "ArrowDown") pane.querySelector<HTMLElement>(".shelf-card")?.focus();
      else return;
      e.preventDefault();
    });
    const filter = el("button", { type: "button", class: "drop-btn shelf-filter", "aria-haspopup": "menu" });
    filter.addEventListener("click", () => chooseLayer(filter));
    const full = el("button", { type: "button", class: "text-btn shelf-full", onclick: () => openCatalog() });
    pane.append(
      el("div", { class: "field-search" }, [el("span", { html: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="6.5"/><path d="M16 16l4.5 4.5"/></svg>' }), input]),
      el("div", { class: "shelf-bar" }, [filter, full]),
      el("div", { class: "shelf-list" }),
    );
  }
  const input = $<HTMLInputElement>("#shelfSearch");
  input.placeholder = tr("shelf.search");
  input.setAttribute("aria-label", tr("shelf.search"));
  $(".shelf-full").textContent = tr("shelf.full");
  list();
}

function chooseLayer(at: HTMLElement): void {
  if (!state.atlas) return;
  const to = (k: string): void => {
    layer = k;
    shown = PAGE;
    list();
    $("#shelfPane").scrollTop = 0;
  };
  openMenu(at, [
    { label: tr("shelf.usual"), checked: layer === "", run: () => to("") },
    "-",
    ...Object.keys(state.atlas.categories).filter((k) => ofLayer(k).length).map((k) => ({ label: catName(k), keys: fmt(ofLayer(k).length), checked: layer === k, run: () => to(k) })),
  ]);
}

function list(): void {
  const box = $(".shelf-list");
  const a = state.atlas;
  watcher.disconnect();
  waiting.clear();
  box.textContent = "";
  if (!a) return;
  madeFor = kindOfPage();
  if (layer && !ofLayer(layer).length) layer = ""; // the other body has no such layer
  const filter = $(".shelf-filter");
  filter.innerHTML = icon("caret");
  filter.prepend(layer ? catName(layer) : tr("shelf.usual"));
  const q = query.trim();
  if (!q && !layer) {
    box.appendChild(el("p", { class: "note shelf-tip", text: tr(board.data ? "shelf.tipBoard" : "shelf.tipModel") }));
    for (const [title, names] of GROUPS) {
      const ids = usual(names);
      if (ids.length) box.append(el("h3", { class: "shelf-h", text: tr(title) }), grid(ids));
    }
    if (board.data) box.append(el("h3", { class: "shelf-h", text: tr("shelf.whole") }), grid(WHOLE.filter((w) => conceptEls(a, w).length)));
    return;
  }
  const ids = q ? a.search(q, 200).filter((ci) => a.concepts[ci].el.length && (!layer || a.categoryOf(ci) === layer)).map((ci) => a.concepts[ci].id) : ofLayer(layer);
  if (!ids.length) {
    box.appendChild(el("p", { class: "note shelf-tip", text: tr("search.none") }));
    return;
  }
  box.appendChild(grid(ids.slice(0, shown)));
  if (ids.length > shown) {
    box.appendChild(
      el("button", {
        type: "button", class: "btn shelf-more", text: tr("shelf.more", { n: fmt(ids.length - shown) }),
        onclick: () => {
          shown += PAGE;
          list();
        },
      }),
    );
  }
}

const grid = (ids: string[]): HTMLElement => el("div", { class: "shelf-grid" }, ids.map(card));

function card(concept: string): HTMLElement {
  const name = conceptName(concept);
  const ci = state.atlas!.findById(concept);
  const alt = ci >= 0 ? otherName(ci) : "";
  const known = pictures.get(pictureKey(concept));
  const img = el("img", { alt: "", draggable: "false", "data-concept": concept, ...(known && { src: known }) });
  if (known === undefined) watcher.observe(img);
  const b = el("button", { type: "button", class: "shelf-card", "data-concept": concept, title: alt ? `${name} · ${alt}` : name }, [el("span", { class: "shelf-pic" }, img), el("span", { class: "shelf-name", text: name })]);
  bindDrag(b, concept, name);
  return b;
}

// ---- dragging out ----

/** Pressed and moved, a card gives off a picture that goes along with the pointer; just pressed, it is put down at once. */
function bindDrag(b: HTMLElement, concept: string, name: string): void {
  let from: { x: number; y: number; id: number } | null = null;
  let ghost: HTMLElement | null = null;
  let dragged = false;
  let hold = 0;
  const over = (e: PointerEvent): boolean => {
    const r = $("#stage").getBoundingClientRect();
    const side = $("#sidebar").getBoundingClientRect();
    const drawer = isNarrow() && $("#app").dataset.left === "open" && e.clientX < side.right;
    return !drawer && e.clientX > r.left && e.clientX < r.right && e.clientY > r.top && e.clientY < r.bottom;
  };
  const lift = (id: number): void => {
    clearTimeout(hold);
    dragged = true;
    if (!b.hasPointerCapture(id)) b.setPointerCapture(id);
    ghost = el("div", { class: "shelf-ghost" }, [el("img", { src: picture(concept), alt: "" }), el("span", { text: name })]);
    document.body.appendChild(ghost);
    document.addEventListener("keydown", cancel, true);
    $("#stage").classList.add("taking");
    if (isNarrow()) closeDrawers(); // the page lies under the drawer
  };
  const follow = (e: PointerEvent): void => {
    if (!ghost) return;
    const on = over(e);
    // Over a board it is as large as it will lie there.
    const size = on && board.on ? putSize() * board.data!.view.zoom * FILL : 96;
    ghost.classList.toggle("on", on);
    ghost.style.width = ghost.style.height = `${size}px`;
    ghost.style.left = `${e.clientX}px`;
    ghost.style.top = `${e.clientY}px`;
  };
  const stop = (): void => {
    clearTimeout(hold);
    ghost?.remove();
    ghost = null;
    from = null;
    document.removeEventListener("keydown", cancel, true);
    $("#stage").classList.remove("taking");
  };
  const cancel = (e: KeyboardEvent): void => {
    if (e.key !== "Escape") return;
    e.preventDefault();
    e.stopPropagation();
    stop();
  };
  b.addEventListener("pointerdown", (e) => {
    if (e.button !== 0 || presenting) return;
    dragged = false;
    from = { x: e.clientX, y: e.clientY, id: e.pointerId };
    if (e.pointerType === "mouse") b.setPointerCapture(e.pointerId); // a quick hand is off the card at the first move
    else {
      // A finger that stays a moment takes the card along in any direction; one that moves at once scrolls the list.
      hold = window.setTimeout(() => {
        if (!from) return;
        lift(e.pointerId);
        follow(e);
      }, 260);
    }
  });
  b.addEventListener("pointermove", (e) => {
    if (!from || e.pointerId !== from.id) return;
    if (!ghost) {
      if (Math.hypot(e.clientX - from.x, e.clientY - from.y) < (e.pointerType === "touch" ? 10 : 4)) return;
      lift(e.pointerId);
    }
    follow(e);
  });
  b.addEventListener("pointerup", (e) => {
    const down = ghost !== null && over(e);
    stop();
    if (!down) return;
    if (board.on) {
      addOrgan(concept, toBoard(e.clientX, e.clientY));
      $("#boardLayer").focus({ preventScroll: true });
    } else if (board.inBody) addOrgan(concept);
    else showOnModel(concept);
  });
  b.addEventListener("pointercancel", stop);
  b.addEventListener("touchmove", (e) => ghost && e.preventDefault(), { passive: false });
  b.addEventListener("contextmenu", (e) => e.preventDefault()); // a long press is a drag here
  b.addEventListener("click", (e) => {
    if (dragged) {
      dragged = false;
      e.preventDefault();
      return;
    }
    if (board.on || board.inBody) addOrgan(concept);
    else showOnModel(concept);
    if (isNarrow()) closeDrawers();
  });
}

/** On a page with the model, a structure is shown where it belongs. */
function showOnModel(concept: string): void {
  const a = state.atlas;
  if (!a) return;
  const ci = a.findById(concept);
  if (ci < 0) {
    ensureVisible(conceptEls(a, concept));
    applyVisibility();
    return;
  }
  select(ci, { focus: true });
  toast(tr("shelf.shown", { name: conceptName(concept) }), { label: tr("board.send"), run: () => addOrganHere(concept) });
}

/** From the model to a board of the same file. */
export function addOrganHere(concept: string): void {
  if (!state.file) return;
  goToBoard();
  addOrgan(concept);
}
