/** The tree of what a structure is made of, in the detail popup. It looks, searches, and moves like the structure tree. */

import { cssColor, el } from "../app/dom";
import { foundIn } from "../data/match";
import { DEFAULT_CATEGORIES, type Atlas } from "../data/model";
import { indexParts, partsIn, searchParts, type Part, type PartSearchIndex, type PartSearchNode } from "../data/parts";

interface Names {
  /** How it is called, and in the other language ("" when there is nothing to add). */
  nameOf(p: Part): string;
  otherOf(p: Part): string;
  countTitle(n: number): string;
  foundText?(total: number, shown: number, max: number): string;
  label: string;
}

interface Row {
  part: Part;
  li: HTMLLIElement;
  row: HTMLElement;
  up: Row | null;
  kids: Part[];
  /** Search index node when rendered in filtered search mode. */
  searchNode?: PartSearchNode;
  /** Made when it is opened for the first time. */
  below: Row[] | null;
}

const CHEVRON = '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M6 4l4 4-4 4"/></svg>';
/** Mirror sidebar tree limits: cap top results, expand all matched branches when few. */
const MOST = 200;
const FEW = 20;

const samePart = (a: Part, b: Part): boolean =>
  a === b || (a.ci === b.ci && a.cat === b.cat && a.els.length === b.els.length && a.els[0] === b.els[0] && a.els.at(-1) === b.els.at(-1));

export class PartTree {
  readonly node: HTMLUListElement;
  readonly foundNote: HTMLParagraphElement;
  private readonly root: Row;
  private at: Row;
  private selectedPart: Part;
  private query = "";
  private searchIndex: PartSearchIndex | null = null;
  private matchedIds = new Set<number>();
  private searchRoots: Row[] = [];
  private bestHit: Part | null = null;
  private beforeSearch: { scroll: number } | null = null;

  /** `onPick`: a part was chosen here; the first row is the whole structure. */
  constructor(
    private readonly atlas: Atlas,
    whole: Part,
    private readonly names: Names,
    private readonly onPick: (part: Part, whole: boolean) => void,
  ) {
    this.foundNote = el("p", { class: "tree-found sp-tree-found", role: "status" }) as HTMLParagraphElement;
    this.foundNote.hidden = true;
    this.node = el("ul", { class: "tree sp-tree", role: "tree", "aria-label": names.label }) as HTMLUListElement;
    this.root = this.at = this.make(whole, null, 0);
    this.selectedPart = whole;
    this.node.append(this.root.li);
    this.node.addEventListener("keydown", (e) => this.key(e));
    this.fold(this.root, true);
    this.root.row.tabIndex = 0;
    this.mark();
  }

  /** Whether there is anything below the whole. */
  get empty(): boolean {
    return !this.root.kids.length;
  }

  /** Whether a search filter is currently active. */
  get hasQuery(): boolean {
    return this.query !== "";
  }

  private lightUp(row: HTMLElement, name: string, other: string): void {
    row.classList.add("hit");
    const paint = (at: HTMLElement | null, text: string): boolean => {
      const parts = at ? foundIn(text, this.query) : [];
      if (!at || !parts.length) return false;
      at.textContent = "";
      let from = 0;
      for (const [a, b] of parts) {
        at.append(text.slice(from, a), el("mark", { text: text.slice(a, b) }));
        from = b;
      }
      at.append(text.slice(from));
      return true;
    };
    if (!paint(row.querySelector(".nm"), name.normalize("NFC")) && other && paint(row.querySelector(".alt"), other.normalize("NFC"))) {
      row.classList.add("other");
    }
  }

  private make(part: Part, up: Row | null, depth: number, searchNode?: PartSearchNode): Row {
    const way = new Set<number>();
    for (let r = up; r; r = r.up) if (r.part.ci >= 0) way.add(r.part.ci);
    const kids = searchNode ? searchNode.children.map((c) => c.part) : partsIn(this.atlas, part, way);
    const name = searchNode ? searchNode.name : this.names.nameOf(part);
    const other = searchNode ? searchNode.other : this.names.otherOf(part);
    const count = new Map<string, number>();
    for (const e of part.els) count.set(this.atlas.elements[e].t, (count.get(this.atlas.elements[e].t) ?? 0) + 1);
    const cat = [...count].sort((a, b) => b[1] - a[1])[0]?.[0] ?? "organ";
    const dot = el("span", { class: `dot${kids.length ? " group" : ""}`, "aria-hidden": "true" });
    dot.style.setProperty("--c", cssColor((this.atlas.categories[cat] ?? DEFAULT_CATEGORIES.organ).color));
    const n = part.els.length;
    const caret = el("span", { class: `caret${kids.length ? "" : " leaf"}`, html: kids.length ? CHEVRON : "", "aria-hidden": "true" });
    let title = other ? `${name} · ${other}` : name;
    if (searchNode && depth === 0 && searchNode.pathNames.length > 1) {
      title += `\n${searchNode.pathNames.join(" › ")}`;
    }
    const row = el(
      "div",
      { class: "row", role: "treeitem", tabindex: "-1", "aria-level": String(depth + 1), "aria-label": name, title },
      [
        caret,
        dot,
        el("span", { class: "label" }, [el("span", { class: "nm", text: name }), other ? el("span", { class: "alt", text: other }) : null]),
        el("span", { class: "cnt", text: n > 1 ? String(n) : "", title: n > 1 ? this.names.countTitle(n) : "" }),
      ],
    );
    row.style.setProperty("--d", String(depth));
    if (this.query && searchNode && this.matchedIds.has(searchNode.id)) this.lightUp(row, name, other);
    const it: Row = { part, li: el("li", { "aria-expanded": "false" }, row), row, up, kids, searchNode, below: null };
    if (kids.length) row.setAttribute("aria-expanded", "false");
    caret.addEventListener("click", (e) => {
      if (!kids.length) return;
      e.stopPropagation();
      this.fold(it, !this.isOpen(it));
    });
    row.addEventListener("click", () => {
      const isRootPart = samePart(it.part, this.root.part);
      // Pressed again, a part is let go of: the whole is shown.
      if (samePart(this.selectedPart, it.part) && !isRootPart) this.choosePart(this.root.part, this.query ? null : this.root);
      else {
        if (!this.isOpen(it)) this.fold(it, true);
        this.choosePart(it.part, it);
      }
    });
    return it;
  }

  private isOpen(r: Row): boolean {
    return r.li.getAttribute("aria-expanded") === "true";
  }

  private fold(r: Row, open: boolean): void {
    if (!r.kids.length) return;
    if (open && !r.below) {
      const depth = Number(r.row.getAttribute("aria-level"));
      r.below = r.searchNode
        ? r.searchNode.children.map((child) => this.make(child.part, r, depth, child))
        : r.kids.map((k) => this.make(k, r, depth));
      const ul = el("ul", { role: "group" }, r.below.map((k) => k.li));
      ul.style.setProperty("--d", String(depth));
      r.li.append(ul);
      this.mark();
    }
    const ul = r.li.querySelector<HTMLElement>(":scope > ul");
    if (ul) ul.hidden = !open;
    r.li.setAttribute("aria-expanded", String(open));
    r.row.setAttribute("aria-expanded", String(open));
    if (!open && ul?.contains(document.activeElement)) this.focus(r);
  }

  private choosePart(part: Part, row: Row | null): void {
    this.selectedPart = part;
    if (!this.query && row) this.at = row;
    else if (samePart(part, this.root.part)) this.at = this.root;
    this.mark();
    this.onPick(part, samePart(part, this.root.part));
  }

  private choose(r: Row): void {
    this.choosePart(r.part, r);
  }

  private allRowsIn(roots: readonly Row[]): Row[] {
    const out: Row[] = [];
    const visit = (r: Row): void => {
      out.push(r);
      if (r.below) for (const k of r.below) visit(k);
    };
    for (const r of roots) visit(r);
    return out;
  }

  private mark(): void {
    for (const n of this.node.querySelectorAll(".row.sel")) {
      n.classList.remove("sel");
      n.removeAttribute("aria-selected");
    }
    for (const n of this.node.querySelectorAll("li.trail")) n.classList.remove("trail");
    const activeRoots = this.query ? this.searchRoots : [this.root];
    const rows = this.allRowsIn(activeRoots);
    const matched = rows.filter((r) => samePart(r.part, this.selectedPart));
    for (const r of matched) {
      r.row.classList.add("sel");
      r.row.setAttribute("aria-selected", "true");
      for (let p = r.up; p; p = p.up) p.li.classList.add("trail");
    }
    for (const n of this.node.querySelectorAll<HTMLElement>('.row[tabindex="0"]')) n.tabIndex = -1;
    const tabRow = matched[0]?.row ?? this.node.querySelector<HTMLElement>(".row");
    if (tabRow) tabRow.tabIndex = 0;
  }

  private scroller(): HTMLElement {
    return this.node.closest<HTMLElement>(".sp-parts-scroll, .sp-pane") ?? this.node;
  }

  /** Filter the constituent-part tree just like the main sidebar structure tree; "" restores the full tree. */
  filter(raw: string): void {
    const q = raw.trim();
    if (q === this.query) return;
    const scroller = this.scroller();
    if (!this.query && q) this.beforeSearch = { scroll: scroller.scrollTop };
    this.query = q;

    if (!q) {
      this.matchedIds.clear();
      this.searchRoots = [];
      this.bestHit = null;
      this.foundNote.hidden = true;
      this.node.classList.remove("finding");
      this.node.replaceChildren(this.root.li);
      const was = this.beforeSearch;
      this.beforeSearch = null;
      if (!samePart(this.selectedPart, this.root.part)) {
        this.revealCanonical(this.selectedPart);
      } else {
        this.at = this.root;
        this.mark();
        if (was) scroller.scrollTop = was.scroll;
      }
      return;
    }

    this.searchIndex ??= indexParts(this.atlas, this.root.part, this.names.nameOf, this.names.otherOf);
    const res = searchParts(this.atlas, this.searchIndex, q);
    this.matchedIds = res.matched;
    this.bestHit = res.best?.part ?? null;
    this.node.classList.add("finding");
    this.foundNote.hidden = false;
    this.foundNote.textContent = this.names.foundText ? this.names.foundText(res.total, res.tops.length, MOST) : String(res.total);

    this.searchRoots = [];
    const frag = document.createDocumentFragment();
    const few = res.total <= FEW;
    const open = (r: Row): void => {
      this.fold(r, true);
      if (few && r.below) {
        for (const kid of r.below) {
          if (kid.searchNode && res.ways.has(kid.searchNode.id)) open(kid);
        }
      }
    };
    res.tops.slice(0, MOST).forEach((sn, i) => {
      const r = this.make(sn.part, null, 0, sn);
      this.searchRoots.push(r);
      frag.append(r.li);
      if (i === 0 || (few && res.ways.has(sn.id))) open(r);
    });
    this.node.replaceChildren(frag);
    this.mark();
    scroller.scrollTop = 0;
  }

  /** Select the top search match in 3D + tree (called on Enter in the search input). */
  selectBest(): boolean {
    if (!this.query || !this.bestHit) return false;
    const target = this.allRowsIn(this.searchRoots).find((r) => samePart(r.part, this.bestHit!)) ?? null;
    if (target && !this.isOpen(target)) this.fold(target, true);
    this.choosePart(this.bestHit, target);
    if (target) this.scrollIntoView(target.row);
    return true;
  }

  /** Move keyboard focus from the search input into the first matched row. */
  enterFromSearch(): void {
    const row = (this.query && this.node.querySelector<HTMLElement>(".row.hit")) || this.node.querySelector<HTMLElement>(".row");
    if (!row) return;
    for (const n of this.node.querySelectorAll<HTMLElement>('.row[tabindex="0"]')) n.tabIndex = -1;
    row.tabIndex = 0;
    row.focus({ preventScroll: true });
    row.scrollIntoView({ block: "nearest" });
  }

  /** Back to the whole. */
  reset(): void {
    this.choosePart(this.root.part, this.query ? null : this.root);
  }

  private scrollIntoView(rowEl: HTMLElement): void {
    const scroller = this.scroller();
    const box = scroller.getBoundingClientRect();
    const at = rowEl.getBoundingClientRect();
    if (at.top < box.top || at.bottom > box.bottom) {
      scroller.scrollTop += at.top - box.top - (box.height - at.height) / 2;
    }
  }

  /** Open branches of the canonical tree down to `target` without firing `onPick`. */
  private revealCanonical(target: Part): void {
    let r = this.root;
    while (!samePart(r.part, target)) {
      if (!r.below) this.fold(r, true);
      const exact = r.below?.find((k) => samePart(k.part, target));
      if (exact) {
        this.fold(r, true);
        r = exact;
        break;
      }
      const next = r.below
        ?.filter((k) => k.part.els.length >= target.els.length && target.els.every((e) => k.part.els.includes(e)))
        .sort((a, b) => a.part.els.length - b.part.els.length)[0];
      if (!next) break;
      this.fold(r, true);
      r = next;
    }
    this.at = r;
    this.mark();
    this.scrollIntoView(r.row);
  }

  /** Go down to the smallest part that fits, opening the branches on the way. */
  private find(fits: (p: Part) => boolean, done: (p: Part) => boolean): boolean {
    let r = this.root;
    while (!done(r.part)) {
      if (!r.below) this.fold(r, true);
      const next = r.below?.filter((k) => fits(k.part)).sort((a, b) => a.part.els.length - b.part.els.length)[0];
      if (!next) break;
      this.fold(r, true);
      r = next;
    }
    if (r === this.root) return false;
    this.choosePart(r.part, r);
    if (!this.query) this.scrollIntoView(r.row);
    else {
      const hit = this.allRowsIn(this.searchRoots).find((x) => samePart(x.part, r.part));
      if (hit) this.scrollIntoView(hit.row);
    }
    return true;
  }

  /** The part a mesh is, as when it is pressed in the picture; pressed again, the whole. */
  pickMesh(e: number): void {
    if (!samePart(this.selectedPart, this.root.part) && this.selectedPart.els.length === 1 && this.selectedPart.els[0] === e) {
      this.reset();
    } else if (this.at !== this.root && !this.at.kids.length && this.at.part.els.includes(e) && samePart(this.selectedPart, this.at.part)) {
      this.reset();
    } else {
      this.find((p) => p.els.includes(e), () => false);
    }
  }

  /** Whether a structure lies wholly in this one, and so can be gone to. */
  holds(ci: number): boolean {
    const inside = new Set(this.root.part.els);
    const { el: els } = this.atlas.concepts[ci];
    return els.length > 0 && els.length < inside.size && els.every((e) => inside.has(e));
  }

  goTo(ci: number): void {
    const { el: els } = this.atlas.concepts[ci];
    this.find((p) => p.ci === ci || (p.els.length >= els.length && els.every((e) => p.els.includes(e))), (p) => p.ci === ci);
  }

  private focus(r: Row): void {
    for (const n of this.node.querySelectorAll<HTMLElement>('.row[tabindex="0"]')) n.tabIndex = -1;
    r.row.tabIndex = 0;
    r.row.focus({ preventScroll: true });
    r.row.scrollIntoView({ block: "nearest" });
  }

  private shownFrom(r: Row): Row[] {
    return [r, ...(this.isOpen(r) ? (r.below ?? []).flatMap((k) => this.shownFrom(k)) : [])];
  }

  private shown(): Row[] {
    const roots = this.query ? this.searchRoots : [this.root];
    return roots.flatMap((r) => this.shownFrom(r));
  }

  private key(e: KeyboardEvent): void {
    const rows = this.shown();
    const i = rows.findIndex((r) => r.row === e.target);
    if (i < 0) return;
    const r = rows[i];
    const go = (to: Row | null | undefined): void => {
      if (to) this.focus(to);
    };
    switch (e.key) {
      case "ArrowDown": go(rows[i + 1]); break;
      case "ArrowUp": go(rows[i - 1]); break;
      case "Home": go(rows[0]); break;
      case "End": go(rows[rows.length - 1]); break;
      case "ArrowRight":
        if (r.kids.length && !this.isOpen(r)) this.fold(r, true);
        else go(r.below?.[0]);
        break;
      case "ArrowLeft":
        if (this.isOpen(r)) this.fold(r, false);
        else go(r.up);
        break;
      case "Enter":
      case " ": this.choose(r); break;
      default: return;
    }
    e.preventDefault();
  }
}
