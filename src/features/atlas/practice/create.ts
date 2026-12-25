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
  const d = el("dialog", { class: "new-file", "aria-labelledby": "newFileTitle" });
  const make = (blank: boolean): void => {
    d.close();
    createFile(state.mode === "home" ? "male" : currentSex, blank);
  };
  const way = (blank: boolean, title: AtlasKey, text: AtlasKey, art: HTMLElement): HTMLElement =>
    el("button", { type: "button", class: "new-way", "data-new": blank ? "board" : "model", onclick: () => make(blank) }, [
      art,
      el("b", { text: tr(title) }),
      el("small", { text: tr(text) }),
    ]);
  const close = el("button", { type: "button", class: "mini-btn", title: tr("practice.close"), "aria-label": tr("practice.close"), html: icon("close"), onclick: () => d.close() });
  // What each one opens with: the body, or a few things on a board with the frame of one that is picked.
  const model = el("span", { class: "new-art model" }, pic("muscles"));
  const board = el("span", { class: "new-art board" }, [pic("heart", "a"), pic("brain", "b"), pic("skull", "c"), el("i")]);
  d.append(
    el("header", {}, [el("h2", { id: "newFileTitle", text: tr("practice.new") }), close]),
    el("div", { class: "new-ways" }, [way(false, "create.model", "create.modelNote", model), way(true, "create.board", "create.boardNote", board)]),
  );
  d.addEventListener("click", (e) => e.target === d && d.close());
  d.addEventListener("close", () => d.remove());
  document.body.appendChild(d);
  d.showModal();
  d.querySelector<HTMLElement>(".new-way")!.focus();
}
