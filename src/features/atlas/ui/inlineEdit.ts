/** Renaming in place: the text turns into a field; Enter or leaving keeps it, Escape does not. */

import { el } from "../app/dom";

export function inlineEdit(target: HTMLElement, value: string, commit: (text: string) => void, label = ""): void {
  if (target.hidden) return;
  const input = el("input", { class: "inline-edit", type: "text", maxlength: "200", "aria-label": label || value });
  input.value = value;
  let over = false;
  const end = (keep: boolean): void => {
    if (over) return;
    over = true;
    input.remove();
    target.hidden = false;
    if (keep) commit(input.value);
  };
  input.addEventListener("keydown", (e) => {
    e.stopPropagation();
    if (e.key === "Enter") end(true);
    else if (e.key === "Escape") end(false);
  });
  for (const ev of ["click", "dblclick", "pointerdown"]) input.addEventListener(ev, (e) => e.stopPropagation());
  input.addEventListener("blur", () => end(true));
  target.hidden = true;
  target.after(input);
  input.focus();
  input.select();
}
