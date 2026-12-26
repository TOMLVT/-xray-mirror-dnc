/** "New file": with the model on it, or a blank board to lay structures out on. */

import { el } from "../app/dom";
import { state, tr } from "../app/state";
import type { AtlasKey } from "../i18n";
import { currentSex } from "../ui/sexSwitch";
import { createFile } from "./controller";
import { icon } from "./icons";
import { TEMPLATES, templateThumb } from "./templates";

const pic = (id: string, cls = ""): HTMLElement => el("img", { src: templateThumb(TEMPLATES.find((t) => t.id === id)!), alt: "", draggable: "false", class: cls });

export function chooseNew(): void {
  const d = el("dialog", { class: "new-file", tabindex: "-1", "aria-labelledby": "newFileTitle" });
  let closing = false;
  const closeAnimated = (after?: () => void): void => {
    if (closing || !d.open) return;
    closing = true;
    after?.();
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      d.close();
      return;
    }
    let done = false;
    const finish = (): void => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      d.removeEventListener("animationend", onEnd);
      if (d.open) d.close();
    };
    const onEnd = (e: AnimationEvent): void => {
      if (e.target === d) finish();
    };
    d.addEventListener("animationend", onEnd);
    const timer = setTimeout(finish, 340);
    d.classList.add("closing");
  };

  const make = (blank: boolean): void => {
    closeAnimated(() => createFile(state.mode === "home" ? "male" : currentSex, blank));
  };
  const way = (blank: boolean, title: AtlasKey, text: AtlasKey, art: HTMLElement): HTMLElement =>
    el("button", { type: "button", class: "new-way", "data-new": blank ? "board" : "model", onclick: () => make(blank) }, [
      art,
      el("b", { text: tr(title) }),
      el("small", { text: tr(text) }),
    ]);
  const close = el("button", {
    type: "button",
    class: "new-close",
    title: tr("practice.close"),
    "aria-label": tr("practice.close"),
    html: icon("close"),
    onclick: () => closeAnimated(),
  });
  // What each one opens with: the body, or a few things on a board with the frame of one that is picked.
  const model = el("span", { class: "new-art model" }, pic("muscles"));
  const board = el("span", { class: "new-art board" }, [pic("heart", "a"), pic("brain", "b"), pic("skull", "c"), el("i")]);
  d.append(
    el("header", {}, [el("h2", { id: "newFileTitle", text: tr("practice.new") }), close]),
    el("div", { class: "new-ways" }, [way(false, "create.model", "create.modelNote", model), way(true, "create.board", "create.boardNote", board)]),
  );
  d.addEventListener("cancel", (e) => {
    e.preventDefault();
    closeAnimated();
  });
  d.addEventListener("click", (e) => {
    if (e.target === d) closeAnimated();
  });
  d.addEventListener("close", () => d.remove());
  document.body.appendChild(d);
  d.showModal();
  d.focus({ preventScroll: true });
}
