/** A short message at the bottom of the window, with at most one thing to do about it. */

import { el } from "../app/dom";

let shown: HTMLElement | null = null;
let timer = 0;

export function toast(text: string, action?: { label: string; run: () => void }): void {
  hideToast();
  shown = el("div", { class: "toast", role: "status" }, [
    el("span", { text }),
    action
      ? el("button", {
          type: "button",
          text: action.label,
          onclick: () => {
            hideToast();
            action.run();
          },
        })
      : null,
  ]);
  document.body.appendChild(shown);
  timer = window.setTimeout(hideToast, action ? 8000 : 3500);
}

export function hideToast(): void {
  clearTimeout(timer);
  shown?.remove();
  shown = null;
}
