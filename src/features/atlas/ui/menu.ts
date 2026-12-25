/** Pop-up menus: under a button, or where the right mouse button was pressed. One at a time. */

import { el } from "../app/dom";

export interface MenuItem {
  label: string;
  /** Shortcut shown at the end of the row. */
  keys?: string;
  checked?: boolean;
  disabled?: boolean;
  danger?: boolean;
  run: () => void;
}
/** "-" draws a rule; false and null are left out. */
export type MenuEntry = MenuItem | "-" | false | null;
export type MenuAt = HTMLElement | { x: number; y: number };

let menu: HTMLElement | null = null;
let opener: HTMLElement | null = null;
let backTo: HTMLElement | null = null;

export function closeMenu(refocus = false): void {
  if (!menu) return;
  menu.remove();
  menu = null;
  opener?.setAttribute("aria-expanded", "false");
  opener = null;
  if (refocus) backTo?.focus({ preventScroll: true });
  backTo = null;
}

export function openMenu(at: MenuAt, entries: MenuEntry[], alignEnd = false): void {
  const again = at instanceof HTMLElement && opener === at;
  closeMenu();
  if (again) return; // the button that opened it closes it
  const items = entries.filter((e): e is MenuItem | "-" => Boolean(e));
  // No rule at either end, nor two in a row.
  const rows = items.filter((e, i) => e !== "-" || (i > 0 && i < items.length - 1 && items[i - 1] !== "-"));
  const ticks = rows.some((e) => e !== "-" && e.checked !== undefined);
  const list = el("div", { class: ticks ? "menu ticks" : "menu", role: "menu", tabindex: "-1" });
  for (const e of rows) {
    if (e === "-") {
      list.appendChild(el("hr"));
      continue;
    }
    const b = el("button", { type: "button", class: e.danger ? "danger" : "", role: e.checked === undefined ? "menuitem" : "menuitemradio" }, [
      el("span", { text: e.label }),
      e.keys ? el("kbd", { text: e.keys }) : null,
    ]);
    if (e.checked !== undefined) b.setAttribute("aria-checked", String(e.checked));
    b.disabled = Boolean(e.disabled);
    b.addEventListener("click", () => {
      closeMenu(true);
      e.run();
    });
    b.addEventListener("pointermove", () => b.focus({ preventScroll: true }));
    list.appendChild(b);
  }
  list.addEventListener("contextmenu", (e) => e.preventDefault());
  list.addEventListener("keydown", (e) => {
    e.stopPropagation();
    const all = [...list.querySelectorAll<HTMLButtonElement>("button:enabled")];
    const now = all.indexOf(document.activeElement as HTMLButtonElement);
    if (e.key === "Escape" || e.key === "Tab") closeMenu(true);
    else if (e.key === "ArrowDown") all[(now + 1) % all.length]?.focus();
    else if (e.key === "ArrowUp") all[(now - 1 + all.length) % all.length]?.focus();
    else if (e.key === "Home") all[0]?.focus();
    else if (e.key === "End") all.at(-1)?.focus();
    else return;
    e.preventDefault();
  });
  backTo = document.activeElement as HTMLElement | null;
  document.body.appendChild(list);
  menu = list;
  const w = list.offsetWidth;
  const h = list.offsetHeight;
  let x: number;
  let y: number;
  if (at instanceof HTMLElement) {
    opener = at;
    at.setAttribute("aria-expanded", "true");
    const r = at.getBoundingClientRect();
    x = alignEnd ? r.right - w : r.left;
    y = r.bottom + 6 + h > innerHeight - 8 && r.top - 6 - h > 8 ? r.top - 6 - h : r.bottom + 6;
  } else ({ x, y } = at);
  list.style.left = `${Math.max(8, Math.min(x, innerWidth - w - 8))}px`;
  list.style.top = `${Math.max(8, Math.min(y, innerHeight - h - 8))}px`;
  list.focus({ preventScroll: true });
}

// Pressing anywhere else puts it away; the button that opened it does so itself.
document.addEventListener(
  "pointerdown",
  (e) => {
    const t = e.target as Node;
    if (menu && !menu.contains(t) && !opener?.contains(t)) closeMenu();
  },
  true,
);
window.addEventListener("blur", () => closeMenu());
window.addEventListener("resize", () => closeMenu());
