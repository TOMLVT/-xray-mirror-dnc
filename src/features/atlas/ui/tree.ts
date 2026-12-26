/** The structure tree. */

import { $, $$, cssColor, el } from "../app/dom";
import { catName, fmt, isNarrow, state, tr } from "../app/state";
import { store, tabStore, TREE_STATE_KEY } from "../app/storage";
import { addOrgan, board } from "../board/board";
import { bindDragOut } from "../board/dragOut";
import { overBoard, putOnBoard, sizeOnBoard } from "../board/shelf";
import { foundIn } from "../data/match";
import type { TreeKind } from "../data/model";
import { cardPreview, dropStructure, takesCards } from "../viewer/clones";
import { frameAtScreen, setDropFrame } from "../viewer/frames";
import { select } from "../viewer/selection";
import { applyVisibility, ensureVisible } from "./layers";
import { nameOf, otherName } from "./names";
import { closeDrawers } from "./sidebar";
import { toast } from "./toast";

export let treeKind: TreeKind = "partof";
const treeRows = new Map<number, HTMLElement[]>();
let restoringTree = false;
let treeScrollTimer = 0;
let treeScrollBound = false;

interface SavedTreeState {
  kind: TreeKind;
  open: Partial<Record<TreeKind, string[]>>;
  scroll: Partial<Record<TreeKind, number>>;
}

function treeStorageKey(): string | null {
  const id = state.loaded?.source.id;
  return id ? TREE_STATE_KEY + id : null;
}

function readSavedTree(): SavedTreeState | null {
  const key = treeStorageKey();
  if (!key) return null;
  const raw = tabStore.get(key) ?? store.get(key);
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<SavedTreeState>;
    const kind: TreeKind = parsed.kind === "isa" ? "isa" : "partof";
    return {
      kind,
      open: parsed.open && typeof parsed.open === "object" ? parsed.open : {},
      scroll: parsed.scroll && typeof parsed.scroll === "object" ? parsed.scroll : {},
    };
  } catch {
    return null;
  }
}

function saveTreeState(): void {
  if (restoringTree || query || !state.atlas) return;
  const key = treeStorageKey();
  if (!key) return;
  const prev = readSavedTree() ?? { kind: treeKind, open: {}, scroll: {} };
  const ids = openNodes()
    .map((ci) => state.atlas!.concepts[ci]?.id)
    .filter((id): id is string => Boolean(id));
  prev.kind = treeKind;
  prev.open[treeKind] = ids;
  const p = pane();
  if (!p.hidden) prev.scroll[treeKind] = Math.round(p.scrollTop);
  const raw = JSON.stringify(prev);
  tabStore.set(key, raw);
  store.set(key, raw);
}

/** Restore the saved tree kind, expanded branches, and scroll position after loading an atlas. */
export function restoreTreeState(): void {
  if (!state.atlas) return;
  if (!treeScrollBound) {
    treeScrollBound = true;
    pane().addEventListener(
      "scroll",
      () => {
        if (restoringTree || query || pane().hidden) return;
        clearTimeout(treeScrollTimer);
        treeScrollTimer = window.setTimeout(saveTreeState, 150);
      },
      { passive: true },
    );
  }
  const saved = readSavedTree();
  if (!saved) return;
  restoringTree = true;
  try {
    if (saved.kind !== treeKind) {
      treeKind = saved.kind;
      for (const b of $$("[data-tree]")) {
        const on = b.dataset.tree === treeKind;
        b.classList.toggle("on", on);
        b.setAttribute("aria-selected", String(on));
      }
      buildTree();
    }
    const ids = saved.open[treeKind];
    if (Array.isArray(ids)) {
      const open = new Set<number>();
      for (const id of ids) {
        const ci = state.atlas.findById(id);
        if (ci >= 0) open.add(ci);
      }
      // Collapse any default-expanded roots that the user had closed.
      for (const li of $$("#tree > li[aria-expanded=true]")) {
        if (!open.has(Number(li.dataset.ci))) collapseNode(li);
      }
      reopenNodes(open);
    }
    const y = saved.scroll[treeKind];
    if (typeof y === "number" && y > 0) {
      requestAnimationFrame(() => {
        pane().scrollTop = y;
      });
    }
  } finally {
    restoringTree = false;
  }
}

const CHEVRON = '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M6 4l4 4-4 4"/></svg>';

// ---- searching in it ----

/** What the tree is cut down to: the structures found, and their parts. "" for the whole tree. */
let query = "";
let found = new Set<number>();
let best = -1;
/** As it was before the search, to go back to. */
let before: { open: Set<number>; scroll: number } | null = null;
/** More than this are not listed; the nearest ones are. */
const MOST = 200;
/** Up to so many are all laid open; of more, only the nearest one is, down to its parts. */
const FEW = 20;

const pane = (): HTMLElement => $('.pane[data-pane="tree"]');

/** Show only what a query finds, with what belongs to it; "" brings the whole tree back. */
export function filterTree(q: string): void {
  if (q === query) return;
  if (!query) before = { open: new Set(openNodes()), scroll: pane().scrollTop };
  query = q;
  if (q) {
    buildTree();
    pane().scrollTop = 0;
    return;
  }
  const was = before;
  before = null;
  buildTree();
  if (was) reopenNodes(was.open);
  pane().scrollTop = was?.scroll ?? 0;
  if (state.selection >= 0) revealInTree(state.selection);
}
/** The structure that fits the query best, or -1. */
export const bestInTree = (): number => (query ? best : -1);
/** Move the keyboard from the search field to what was found. */
export function enterTree(): void {
  const row = (query && $("#tree").querySelector<HTMLElement>(".row.hit")) || $("#tree").querySelector<HTMLElement>(".row");
  if (row) focusRow(row);
}

/**
 * What was found, each with its own parts below it. The groups above are left out: the row says in its tooltip
 * where it belongs, and the whole tree shows it once the search is cleared.
 */
function buildFound(): void {
  const a = state.atlas!;
  const all = a.filter(query);
  found = new Set(all);
  best = all[0] ?? -1;
  const { tops, ways } = a.outline(all, query, treeKind);
  const note = $("#treeFound");
  note.hidden = false;
  note.textContent = !all.length ? tr("search.none") : tops.length > MOST ? tr("search.foundMost", { n: fmt(all.length), m: fmt(MOST) }) : tr("search.found", { n: fmt(all.length) });
  const ul = $("#tree");
  const few = all.length <= FEW;
  const open = (li: HTMLElement): void => {
    expandNode(li);
    if (few) for (const kid of li.querySelectorAll<HTMLElement>(":scope > ul > li")) if (ways.has(Number(kid.dataset.ci))) open(kid);
  };
  tops.slice(0, MOST).forEach((ci, i) => {
    const li = treeNode(ci, 0);
    const path = a.treePath(ci, treeKind);
    if (path.length > 1) li.querySelector<HTMLElement>(":scope > .row")!.title += `\n${path.map(nameOf).join(" › ")}`;
    ul.appendChild(li);
    if (i === 0 || (few && ways.has(ci))) open(li);
  });
}

/** Mark the words that were found; the other name is shown when they are only in that one. */
function lightUp(row: HTMLElement, ci: number): void {
  row.classList.add("hit");
  const paint = (at: HTMLElement | null, name: string): boolean => {
    const parts = at ? foundIn(name, query) : [];
    if (!at || !parts.length) return false;
    at.textContent = "";
    let from = 0;
    for (const [a, b] of parts) {
      at.append(name.slice(from, a), el("mark", { text: name.slice(a, b) }));
      from = b;
    }
    at.append(name.slice(from));
    return true;
  };
  if (!paint(row.querySelector(".nm"), nameOf(ci).normalize("NFC")) && paint(row.querySelector(".alt"), otherName(ci).normalize("NFC"))) row.classList.add("other");
}

export function buildTree(): void {
  if (!state.atlas) return;
  const ul = $("#tree");
  ul.textContent = "";
  treeRows.clear();
  $("#treeFound").hidden = true;
  ul.classList.toggle("finding", query !== "");
  if (query) buildFound();
  else {
    const roots = state.atlas.roots(treeKind);
    for (const r of roots) ul.appendChild(treeNode(r, 0));
    if (roots.length <= 2) for (const li of ul.querySelectorAll<HTMLElement>(":scope > li")) expandNode(li);
  }
  markTree();
  const first = ul.querySelector<HTMLElement>(".row");
  if (first && !ul.querySelector('.row[tabindex="0"]')) first.tabIndex = 0;
}

/** Rebuild the tree in the new language, keeping the branches that were open. */
export function rebuildTree(): void {
  const open = new Set(openNodes());
  const scroll = pane().scrollTop;
  buildTree();
  reopenNodes(open);
  pane().scrollTop = scroll;
}

/** The branches that are open; while searching, those that were before. */
export const openNodes = (): number[] => (query && before ? [...before.open] : $$("#tree li[aria-expanded=true]").map((li) => Number(li.dataset.ci)));

export function reopenNodes(open: Set<number>): void {
  if (query) {
    before = { open, scroll: before?.scroll ?? 0 };
    markTree();
    return;
  }
  const reopen = (scope: HTMLElement): void => {
    for (const li of scope.querySelectorAll<HTMLElement>(":scope > li")) {
      if (!open.has(Number(li.dataset.ci))) continue;
      expandNode(li);
      reopen(li.querySelector<HTMLElement>(":scope > ul")!);
    }
  };
  reopen($("#tree"));
  markTree();
}

function treeNode(ci: number, depth: number): HTMLElement {
  const a = state.atlas!;
  const c = a.concepts[ci];
  const kids = a.children(ci, treeKind);
  const name = nameOf(ci);
  const other = otherName(ci);
  const li = el("li", { "data-ci": String(ci), "data-d": String(depth) });
  const caret = el("span", { class: `caret${kids.length ? "" : " leaf"}`, html: kids.length ? CHEVRON : "", "aria-hidden": "true" });
  const cat = a.categoryOf(ci);
  const dot = el("span", { class: `dot${kids.length ? " group" : ""}`, title: catName(cat), "aria-hidden": "true" });
  dot.style.setProperty("--c", cssColor(a.categories[cat]?.color ?? [0.8, 0.5, 0.52]));
  const label = el("span", { class: "label" }, [
    el("span", { class: "nm", text: name }),
    other ? el("span", { class: "alt", text: other }) : null,
  ]);
  const n = c.el.length;
  const cnt = el("span", { class: "cnt", text: n > 1 ? fmt(n) : "", title: n > 1 ? tr("tree.parts", { n: fmt(n) }) : "" });
  // The row is the tree item: one tab stop, arrows move between rows, "h" shows or hides.
  const row = el("div", { class: "row", role: "treeitem", tabindex: "-1", "aria-level": String(depth + 1), "aria-label": name, title: other ? `${name} · ${other}` : name },
    [caret, dot, label, cnt]);
  row.style.setProperty("--d", String(depth));
  li.appendChild(row);
  if (kids.length) row.setAttribute("aria-expanded", "false");
  li.setAttribute("aria-expanded", "false");
  caret.addEventListener("click", (ev) => {
    ev.stopPropagation();
    toggleNode(li);
  });
  row.addEventListener("click", () => {
    focusRow(row);
    if (onBoard()) {
      // There is no body to show it in: a press looks further into the tree, a drag or a double click takes it out.
      if (kids.length) toggleNode(li);
      return;
    }
    select(ci, { focus: true, reveal: false });
    if (isNarrow()) closeDrawers();
  });
  row.addEventListener("dblclick", () => {
    if (onBoard()) toBoard(ci);
    else if (kids.length) toggleNode(li);
  });
  if (!treeRows.has(ci)) treeRows.set(ci, []);
  treeRows.get(ci)!.push(row);
  if (query && found.has(ci)) lightUp(row, ci);
  updateRowVisibility(ci, row);
  return li;
}

/** A board is open, or its organs are being shown in the body. */
const onBoard = (): boolean => board.on || board.inBody;
/** Put a structure in a free place on the board. */
function toBoard(ci: number): void {
  const c = state.atlas!.concepts[ci];
  if (!c.el.length) return;
  addOrgan(c.id);
  if (isNarrow()) closeDrawers();
}

/** A row dragged onto the page puts its structure there: on a board as it is, beside the body on a card. */
export function bindTreeDrag(): void {
  bindDragOut($("#tree"), {
    what: (target) => {
      const from = target.closest<HTMLElement>(".row");
      const ci = Number(from?.parentElement?.dataset.ci ?? -1);
      if (!from || !state.atlas?.concepts[ci]?.el.length || target.closest(".caret:not(.leaf)")) return null;
      return { from, concept: state.atlas.concepts[ci].id, name: nameOf(ci) };
    },
    look: (concept, x, y) => {
      if (onBoard()) return sizeOnBoard(concept);
      const size = takesCards() ? cardPreview(concept, x, y) : null;
      return size && { ...size, card: true };
    },
    over: (at) => {
      if (onBoard()) overBoard(at);
      else setDropFrame(at && takesCards() ? (frameAtScreen(at.x, at.y)?.id ?? null) : null);
    },
    drop: (concept, x, y) => {
      if (onBoard()) putOnBoard(concept, x, y);
      else if (state.split.open) toast(tr("frame.closeLayers"));
      else if (dropStructure(concept, x, y)) $("#viewport").focus({ preventScroll: true });
    },
  });
}

function toggleNode(li: HTMLElement): void {
  if (li.getAttribute("aria-expanded") === "true") collapseNode(li);
  else expandNode(li);
  saveTreeState();
}

function expandNode(li: HTMLElement): void {
  const ci = Number(li.dataset.ci);
  const kids = state.atlas!.children(ci, treeKind);
  if (!kids.length) return;
  if (!li.querySelector(":scope > ul")) {
    const depth = Number(li.dataset.d) + 1;
    const ul = el("ul", { role: "group" });
    ul.style.setProperty("--d", String(depth));
    for (const k of kids) ul.appendChild(treeNode(k, depth));
    li.appendChild(ul);
    markTree();
  }
  li.querySelector<HTMLElement>(":scope > ul")!.hidden = false;
  li.setAttribute("aria-expanded", "true");
  li.querySelector(":scope > .row")!.setAttribute("aria-expanded", "true");
}

function collapseNode(li: HTMLElement): void {
  const ul = li.querySelector<HTMLElement>(":scope > ul");
  if (!ul) return;
  ul.hidden = true;
  li.setAttribute("aria-expanded", "false");
  li.querySelector(":scope > .row")!.setAttribute("aria-expanded", "false");
  // Keep the keyboard focus visible when it was inside the branch just closed.
  if (ul.contains(document.activeElement)) focusRow(li.querySelector<HTMLElement>(":scope > .row")!);
}

function focusRow(row: HTMLElement): void {
  for (const r of $$('#tree .row[tabindex="0"]')) r.tabIndex = -1;
  row.tabIndex = 0;
  row.focus({ preventScroll: true });
  row.scrollIntoView({ block: "nearest" });
}

/** Rows the user can see now, top to bottom (rows inside closed branches left out). */
function visibleRows(): HTMLElement[] {
  return $$("#tree .row").filter((r) => !r.closest("ul[hidden]"));
}

export function treeKey(ev: KeyboardEvent): void {
  const row = (ev.target as HTMLElement).closest<HTMLElement>(".row");
  if (!row || !state.atlas) return;
  const li = row.parentElement!;
  const ci = Number(li.dataset.ci);
  const rows = visibleRows();
  const i = rows.indexOf(row);
  const open = li.getAttribute("aria-expanded") === "true";
  const hasKids = row.hasAttribute("aria-expanded");
  const go = (r: HTMLElement | undefined): void => {
    if (r) focusRow(r);
  };
  switch (ev.key) {
    case "ArrowDown": go(rows[i + 1]); break;
    case "ArrowUp": go(rows[i - 1]); break;
    case "Home": go(rows[0]); break;
    case "End": go(rows[rows.length - 1]); break;
    case "ArrowRight":
      if (hasKids && !open) { expandNode(li); saveTreeState(); }
      else if (hasKids) go(li.querySelector<HTMLElement>(":scope > ul > li > .row") ?? undefined);
      break;
    case "ArrowLeft":
      if (open) { collapseNode(li); saveTreeState(); }
      else go(li.parentElement?.closest("li")?.querySelector<HTMLElement>(":scope > .row") ?? undefined);
      break;
    case "Enter":
    case " ":
      if (onBoard()) toBoard(ci);
      else select(ci, { focus: true, reveal: false });
      break;
    case "h":
    case "H":
      if (!onBoard()) toggleConcept(ci);
      break;
    default:
      return;
  }
  ev.preventDefault();
}

/** Rows of hidden structures are drawn faded. */
function updateRowVisibility(ci: number, row: HTMLElement): void {
  const els = state.atlas!.concepts[ci].el;
  row.classList.toggle("dim", els.length > 0 && !els.some((e) => state.renderer.visible[e]));
}

export function refreshEyes(): void {
  for (const [ci, rows] of treeRows) for (const r of rows) updateRowVisibility(ci, r);
}

function toggleConcept(ci: number): void {
  const els = state.atlas!.concepts[ci].el;
  if (els.some((e) => state.renderer.visible[e])) for (const e of els) state.userHidden[e] = 1;
  else ensureVisible(els);
  applyVisibility();
}

/** Highlight the selected row, and the guide lines of the branches that lead to it. */
export function markTree(): void {
  for (const r of $$("#tree .row.sel")) {
    r.classList.remove("sel");
    r.removeAttribute("aria-selected");
  }
  for (const li of $$("#tree li.trail")) li.classList.remove("trail");
  for (const r of treeRows.get(state.selection) ?? []) {
    r.classList.add("sel");
    r.setAttribute("aria-selected", "true");
    for (let li = r.parentElement?.parentElement?.closest("li"); li; li = li.parentElement?.closest("li")) li.classList.add("trail");
  }
}

export function revealInTree(ci: number): void {
  if (query) {
    markTree();
    treeRows.get(ci)?.[0]?.scrollIntoView({ block: "nearest" });
    return;
  }
  const path = state.atlas!.breadcrumb(ci, treeKind);
  let scope: HTMLElement = $("#tree");
  let last: HTMLElement | null = null;
  for (const p of path) {
    const li = scope.querySelector<HTMLElement>(`:scope > li[data-ci="${p}"]`);
    if (!li) break;
    last = li;
    if (p !== ci && state.atlas!.children(p, treeKind).length) {
      expandNode(li);
      scope = li.querySelector<HTMLElement>(":scope > ul")!;
    }
  }
  markTree();
  if (last && !$('[data-pane="tree"]').hidden) {
    const row = last.querySelector<HTMLElement>(":scope > .row")!;
    for (const r of $$('#tree .row[tabindex="0"]')) r.tabIndex = -1;
    row.tabIndex = 0;
    row.scrollIntoView({ block: "nearest" });
  }
}

export function setTreeKind(kind: TreeKind): void {
  treeKind = kind;
  for (const b of $$("[data-tree]")) {
    const on = b.dataset.tree === kind;
    b.classList.toggle("on", on);
    b.setAttribute("aria-selected", String(on));
  }
  if (before) before = { open: new Set(), scroll: 0 }; // they were of the other tree
  buildTree();
  if (!restoringTree && state.atlas) {
    const saved = readSavedTree();
    const ids = saved?.open[kind];
    if (Array.isArray(ids)) {
      restoringTree = true;
      try {
        const open = new Set<number>();
        for (const id of ids) {
          const ci = state.atlas.findById(id);
          if (ci >= 0) open.add(ci);
        }
        for (const li of $$("#tree > li[aria-expanded=true]")) {
          if (!open.has(Number(li.dataset.ci))) collapseNode(li);
        }
        reopenNodes(open);
        const y = saved?.scroll[kind];
        if (typeof y === "number") pane().scrollTop = y;
      } finally {
        restoringTree = false;
      }
    }
    saveTreeState();
  }
}
