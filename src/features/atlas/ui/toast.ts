/** A short notification at the top-right of the window, with an optional action. */

import { el } from "../app/dom";

export type ToastAction = {
  label: string;
  run: () => void;
  icon?: "undo";
};

const ICON_CHECK =
  '<svg viewBox="0 0 20 20" width="16" height="16" fill="none" aria-hidden="true"><circle cx="10" cy="10" r="7.5" stroke="currentColor" stroke-width="1.6"/><path d="M6.8 10.2l2.1 2.1 4.4-4.5" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/></svg>';
const ICON_INFO =
  '<svg viewBox="0 0 20 20" width="16" height="16" fill="none" aria-hidden="true"><circle cx="10" cy="10" r="7.5" stroke="currentColor" stroke-width="1.6"/><path d="M10 9.2v4.3M10 6.6h.01" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/></svg>';
const ICON_UNDO =
  '<svg viewBox="0 0 20 20" width="16" height="16" fill="none" aria-hidden="true"><path d="M5.5 7.5h6.75a4.25 4.25 0 1 1 0 8.5H9.5" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round"/><path d="M8 4.75 5.25 7.5 8 10.25" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round"/></svg>';
const ICON_CLOSE =
  '<svg viewBox="0 0 16 16" width="13" height="13" fill="none" aria-hidden="true"><path d="M4.25 4.25l7.5 7.5M11.75 4.25l-7.5 7.5" stroke="currentColor" stroke-width="1.65" stroke-linecap="round"/></svg>';

let shown: HTMLElement | null = null;
let timer = 0;

function isUndoAction(action: ToastAction): boolean {
  return action.icon === "undo" || /^(hoàn tác|undo)$/i.test(action.label.trim());
}

/** Something has been done: in green, with a tick. */
export const toastDone = (text: string, action?: ToastAction): void => toast(text, action, true);

/** A hint, or word that something could not be done. */
export function toast(text: string, action?: ToastAction, done = false): void {
  hideToast();
  const duration = action ? 8000 : 3500;
  let remaining = duration;
  let startedAt = Date.now();

  const dismiss = (): void => {
    const node = shown;
    if (!node) return;
    clearTimeout(timer);
    shown = null;
    node.classList.add("is-leaving");
    window.setTimeout(() => node.remove(), 240);
  };

  const schedule = (ms: number): void => {
    clearTimeout(timer);
    startedAt = Date.now();
    timer = window.setTimeout(dismiss, ms);
  };

  const icon = el("span", { class: "toast-icon", "aria-hidden": "true" });
  icon.innerHTML = done ? ICON_CHECK : ICON_INFO;

  let actionBtn: HTMLElement | null = null;
  if (action) {
    if (isUndoAction(action)) {
      actionBtn = el("button", {
        type: "button",
        class: "toast-action is-icon",
        title: action.label,
        "aria-label": action.label,
        onclick: () => {
          dismiss();
          action.run();
        },
      });
      actionBtn.innerHTML = ICON_UNDO;
    } else {
      actionBtn = el("button", {
        type: "button",
        class: "toast-action",
        text: action.label,
        onclick: () => {
          dismiss();
          action.run();
        },
      });
    }
  }

  const closeBtn = el("button", {
    type: "button",
    class: "toast-close",
    title: "Đóng",
    "aria-label": "Đóng",
    onclick: dismiss,
  });
  closeBtn.innerHTML = ICON_CLOSE;

  const node = el("div", { class: done ? "toast done" : "toast", role: "status", "aria-live": "polite" }, [
    icon,
    el("span", { class: "toast-text", text }),
    actionBtn,
    closeBtn,
    el("span", { class: "toast-bar", "aria-hidden": "true" }),
  ]);
  node.style.setProperty("--toast-ms", `${duration}ms`);

  node.addEventListener("mouseenter", () => {
    clearTimeout(timer);
    remaining = Math.max(600, remaining - (Date.now() - startedAt));
  });
  node.addEventListener("mouseleave", () => {
    if (shown === node) schedule(remaining);
  });

  shown = node;
  document.body.appendChild(node);
  schedule(duration);
}

export function hideToast(): void {
  clearTimeout(timer);
  shown?.remove();
  shown = null;
}
