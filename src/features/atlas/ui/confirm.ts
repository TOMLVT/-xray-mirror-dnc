/** Asks before something that cannot be undone. */

import { el } from "../app/dom";
import { tr } from "../app/state";

export function confirmDialog(title: string, text: string, yes: string): Promise<boolean> {
  return new Promise((answer) => {
    const d = el("dialog", { class: "confirm" });
    const no = el("button", { type: "button", class: "btn", text: tr("practice.cancel"), onclick: () => d.close() });
    const ok = el("button", { type: "button", class: "btn danger", text: yes, onclick: () => d.close("yes") });
    d.append(el("h2", { text: title }), el("p", { text }), el("div", { class: "confirm-row" }, [no, ok]));
    d.addEventListener("click", (e) => e.target === d && d.close());
    d.addEventListener("close", () => {
      d.remove();
      answer(d.returnValue === "yes");
    });
    document.body.appendChild(d);
    d.showModal();
    no.focus();
  });
}
