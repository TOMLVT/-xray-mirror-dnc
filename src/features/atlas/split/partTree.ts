/** The tree of what a structure is made of, in the detail popup. It looks and moves like the structure tree. */

import { cssColor, el } from "../app/dom";
import { DEFAULT_CATEGORIES, type Atlas } from "../data/model";
import { partsIn, type Part } from "../data/parts";

interface Names {
  /** How it is called, and in the other language ("" when there is nothing to add). */
  nameOf(p: Part): string;
  otherOf(p: Part): string;
  countTitle(n: number): string;
  label: string;
}
interface Row {
  part: Part;
  li: HTMLLIElement;
  row: HTMLElement;
  up: Row | null;
  kids: Part[];
  /** Made when it is opened for the first time. */
  below: Row[] | null;
}

const CHEVRON = '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M6 4l4 4-4 4"/></svg>';

export class PartTree {
  readonly node: HTMLUListElement;
  private readonly root: Row;
  private at: Row;

  /** `onPick`: a part was chosen here; the first row is the whole structure. */
  constructor(
    private readonly atlas: Atlas,
    whole: Part,
    private readonly names: Names,
    private readonly onPick: (part: Part, whole: boolean) => void,
  ) {
    this.node = el("ul", { class: "tree sp-tree", role: "tree", "aria-label": names.label });
    this.root = this.at = this.make(whole, null, 0);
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

  private make(part: Part, up: Row | null, depth: number): Row {
    const way = new Set<number>();
    for (let r = up; r; r = r.up) way.add(r.part.ci);
    const kids = partsIn(this.atlas, part, way);
    const name = this.names.nameOf(part);
    const other = this.names.otherOf(part);
    const count = new Map<string, number>();
    for (const e of part.els) count.set(this.atlas.elements[e].t, (count.get(this.atlas.elements[e].t) ?? 0) + 1);
    const cat = [...count].sort((a, b) => b[1] - a[1])[0]?.[0] ?? "organ";
    const dot = el("span", { class: `dot${kids.length ? " group" : ""}`, "aria-hidden": "true" });
    dot.style.setProperty("--c", cssColor((this.atlas.categories[cat] ?? DEFAULT_CATEGORIES.organ).color));
    const n = part.els.length;
    const caret = el("span", { class: `caret${kids.length ? "" : " leaf"}`, html: kids.length ? CHEVRON : "", "aria-hidden": "true" });
    const row = el(
      "div",
      { class: "row", role: "treeitem", tabindex: "-1", "aria-level": String(depth + 1), "aria-label": name, title: other ? `${name} · ${other}` : name },
      [
        caret,
        dot,
        el("span", { class: "label" }, [el("span", { class: "nm", text: name }), other ? el("span", { class: "alt", text: other }) : null]),
        el("span", { class: "cnt", text: n > 1 ? String(n) : "", title: n > 1 ? this.names.countTitle(n) : "" }),
      ],
    );
    row.style.setProperty("--d", String(depth));
    const it: Row = { part, li: el("li", { "aria-expanded": "false" }, row), row, up, kids, below: null };
    if (kids.length) row.setAttribute("aria-expanded", "false");
    caret.addEventListener("click", (e) => {
      if (!kids.length) return;
      e.stopPropagation();
      this.fold(it, !this.isOpen(it));
    });
    row.addEventListener("click", () => {
      // Pressed again, a part is let go of: the whole is shown.
      if (this.at === it && up) this.choose(this.root);
      else {
        if (!this.isOpen(it)) this.fold(it, true);
        this.choose(it);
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
      r.below = r.kids.map((k) => this.make(k, r, depth));
      const ul = el("ul", { role: "group" }, r.below.map((k) => k.li));
      ul.style.setProperty("--d", String(depth));
      r.li.append(ul);
    }
    const ul = r.li.querySelector<HTMLElement>(":scope > ul");
    if (ul) ul.hidden = !open;
    r.li.setAttribute("aria-expanded", String(open));
    r.row.setAttribute("aria-expanded", String(open));
    if (!open && ul?.contains(document.activeElement)) this.focus(r);
  }

  private choose(r: Row): void {
    this.at = r;
    this.mark();
    this.onPick(r.part, r === this.root);
  }

  private mark(): void {
    for (const n of this.node.querySelectorAll(".row.sel")) {
      n.classList.remove("sel");
      n.removeAttribute("aria-selected");
    }
    for (const n of this.node.querySelectorAll("li.trail")) n.classList.remove("trail");
    this.at.row.classList.add("sel");
    this.at.row.setAttribute("aria-selected", "true");
    for (let r = this.at.up; r; r = r.up) r.li.classList.add("trail");
    for (const n of this.node.querySelectorAll<HTMLElement>('.row[tabindex="0"]')) n.tabIndex = -1;
    this.at.row.tabIndex = 0;
  }

  /** Back to the whole. */
  reset(): void {
    this.choose(this.root);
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
    this.choose(r);
    // Scroll the selected row into view inside its scroll container.
    const scroller = this.node.closest<HTMLElement>(".sp-pane") ?? this.node;
    const box = scroller.getBoundingClientRect();
    const at = r.row.getBoundingClientRect();
    if (at.top < box.top || at.bottom > box.bottom) scroller.scrollTop += at.top - box.top - (box.height - at.height) / 2;
    return true;
  }

  /** The part a mesh is, as when it is pressed in the picture; pressed again, the whole. */
  pickMesh(e: number): void {
    if (this.at !== this.root && !this.at.kids.length && this.at.part.els.includes(e)) this.reset();
    else this.find((p) => p.els.includes(e), () => false);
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

  private shown(from = this.root): Row[] {
    return [from, ...(this.isOpen(from) ? (from.below ?? []).flatMap((k) => this.shown(k)) : [])];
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
