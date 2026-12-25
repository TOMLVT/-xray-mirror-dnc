/**
 * Dragging a structure out of a list onto the page. Pressed and moved, a row or card gives off a picture that goes
 * along with the pointer; just pressed, it does what it always does.
 */

import { $, el } from "../app/dom";
import { isNarrow } from "../app/state";
import { presenting } from "../practice/controller";
import { closeDrawers } from "../ui/sidebar";
import { picture } from "./shelf";

export interface Outgoing {
  /** The row or card. */
  from: HTMLElement;
  concept: string;
  name: string;
}
export interface DragOut {
  /** What is dragged from here, if anything. */
  what: (target: HTMLElement) => Outgoing | null;
  /** How the picture looks over the page: its size, and whether it is on a card. */
  look: (concept: string, x: number, y: number) => { w: number; h: number; card?: boolean } | null;
  drop: (concept: string, x: number, y: number) => void;
  /** It is over the page now, at this place; null when it has left it or been let go. */
  over?: (at: { x: number; y: number } | null) => void;
}

const SMALL = 96;

function overPage(e: PointerEvent): boolean {
  const r = $("#stage").getBoundingClientRect();
  const drawer = isNarrow() && $("#app").dataset.left === "open" && e.clientX < $("#sidebar").getBoundingClientRect().right;
  return !drawer && e.clientX > r.left && e.clientX < r.right && e.clientY > r.top && e.clientY < r.bottom;
}

/** `host` is the thing itself, or the list it is in: rows may come and go. */
export function bindDragOut(host: HTMLElement, opt: DragOut): void {
  let from: { x: number; y: number; id: number; out: Outgoing } | null = null;
  let ghost: HTMLElement | null = null;
  let hold = 0;

  const lift = (): void => {
    if (!from) return;
    clearTimeout(hold);
    const { out, id } = from;
    if (out.from.isConnected) out.from.setPointerCapture(id);
    ghost = el("div", { class: "shelf-ghost" }, [el("img", { src: picture(out.concept), alt: "" }), el("span", { text: out.name })]);
    document.body.appendChild(ghost);
    $("#stage").classList.add("taking");
    if (isNarrow()) closeDrawers(); // the page lies under the drawer
  };
  const follow = (e: PointerEvent): void => {
    if (!ghost || !from) return;
    const look = overPage(e) ? opt.look(from.out.concept, e.clientX, e.clientY) : null;
    ghost.classList.toggle("on", look !== null);
    ghost.classList.toggle("card", look?.card === true);
    ghost.style.width = `${look?.w ?? SMALL}px`;
    ghost.style.height = `${look?.h ?? SMALL}px`;
    ghost.style.left = `${e.clientX}px`;
    ghost.style.top = `${e.clientY}px`;
    opt.over?.(look && { x: e.clientX, y: e.clientY });
  };
  const stop = (): void => {
    clearTimeout(hold);
    if (ghost) {
      ghost.remove();
      ghost = null;
      opt.over?.(null);
      $("#stage").classList.remove("taking");
      // The click that ends a drag is not one on the row.
      const eat = (e: Event): void => {
        e.preventDefault();
        e.stopPropagation();
      };
      window.addEventListener("click", eat, true);
      setTimeout(() => window.removeEventListener("click", eat, true));
    }
    from = null;
    window.removeEventListener("pointermove", move);
    window.removeEventListener("pointerup", up);
    window.removeEventListener("pointercancel", stop);
    document.removeEventListener("keydown", cancel, true);
  };
  const cancel = (e: KeyboardEvent): void => {
    if (e.key !== "Escape" || !ghost) return;
    e.preventDefault();
    e.stopPropagation();
    stop();
  };
  const move = (e: PointerEvent): void => {
    if (!from || e.pointerId !== from.id) return;
    if (!ghost) {
      if (Math.hypot(e.clientX - from.x, e.clientY - from.y) < (e.pointerType === "touch" ? 10 : 4)) return;
      lift();
    }
    follow(e);
  };
  const up = (e: PointerEvent): void => {
    if (!from || e.pointerId !== from.id) return;
    const { concept } = from.out;
    const down = ghost !== null && overPage(e);
    stop();
    if (down) opt.drop(concept, e.clientX, e.clientY);
  };

  host.addEventListener("pointerdown", (e) => {
    if (e.button !== 0 || presenting || from) return;
    const out = opt.what(e.target as HTMLElement);
    if (!out) return;
    from = { x: e.clientX, y: e.clientY, id: e.pointerId, out };
    // On the window: a quick hand is off the row at the first move.
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", stop);
    document.addEventListener("keydown", cancel, true);
    if (e.pointerType === "mouse") return;
    // A finger that stays a moment takes the row along in any direction; one that moves up or down at once scrolls the list.
    hold = window.setTimeout(() => {
      lift();
      follow(e);
    }, 260);
  });
  host.addEventListener("touchmove", (e) => ghost && e.preventDefault(), { passive: false });
  host.addEventListener("contextmenu", (e) => (from || ghost) && e.preventDefault()); // a long press is a drag here
}
