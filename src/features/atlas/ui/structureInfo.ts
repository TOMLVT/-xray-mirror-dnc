/** Everything the atlas can tell about one structure, for the detail popup: the same as the panel on the right. */

import { mirrorEntry } from "@/utils/mirrorLink";
import { el } from "../app/dom";
import { catName, fmt, state, tr } from "../app/state";
import { placePicture } from "../board/inBody";
import type { Part } from "../data/parts";
import type { DetailPanels, InfoActions } from "../split/detailPopup";
import { planOf } from "../viewer/splitMode";
import { aboutNodes, readAbout } from "./about";
import { askAi, showKnownAi } from "./aiExplain";
import { mountCommentsPanel } from "./comments";
import { nameOf, otherName } from "./names";

const cm = (n: number): string => (n * 100).toLocaleString(state.locale === "vi" ? "vi-VN" : "en-US", { maximumFractionDigits: n < 0.1 ? 1 : 0 });

/** Names, codes, kind, size and where it belongs. */
function identity(part: Part): HTMLElement {
  const a = state.atlas!;
  const { ci, els } = part;
  const rows: HTMLElement[] = [];
  const row = (label: string, ...value: (Node | string)[]): void => {
    const dd = el("dd");
    dd.append(...value);
    rows.push(el("dt", { text: label }), dd);
  };
  if (ci >= 0) {
    const latin = a.glossaryOf(ci)?.la;
    if (latin) row(tr("detail.latin"), el("i", { lang: "la", text: latin }));
    const fma = a.fmaId(ci);
    const uberon = fma ? null : a.uberonId(ci);
    if (fma || uberon) row(tr("detail.code"), fma ? tr("insp.fma", { id: fma }) : tr("insp.uberon", { id: uberon! }));
  }
  if (els.length > 1) row(tr("detail.count"), tr("tree.parts", { n: fmt(els.length) }));
  const b = a.bbox(els);
  if (b) row(tr("detail.size"), tr("detail.sizeOf", { h: cm(b[4] - b[1]), w: cm(b[3] - b[0]), d: cm(b[5] - b[2]) }));
  const path = ci >= 0 ? a.breadcrumb(ci, "partof") : [];
  if (path.length > 1) row(tr("detail.within"), el("ol", { class: "sp-path" }, path.map((p) => el("li", { text: nameOf(p) }))));
  const note = ci < 0 ? null : a.concepts[ci].from === "male" ? "insp.fromMale" : { copy: "insp.mirrorCopy" as const, source: "insp.mirrorSource" as const, "": null }[a.mirrorNote(ci) ?? ""];
  return el("section", { class: "sp-id" }, [
    el("dl", { class: "sp-facts" }, rows),
    note ? el("p", { class: "note", text: tr(note) }) : null,
  ]);
}

function info(part: Part, _name: string, act: InfoActions): HTMLElement {
  const { ci } = part;
  const box = el("div", { class: "sp-about" }, identity(part));
  if (ci < 0) return box;
  const layers = el("section", { class: "split-card" });
  state.split.renderPanel(planOf(ci), ci, layers, (layer, row) => {
    const on = !row.classList.contains("on");
    for (const b of layers.querySelectorAll(".split-list button")) b.classList.toggle("on", on && b === row);
    act.light(on ? layer.els : null);
  });
  if (!layers.hidden) box.append(layers);
  const mirror = mirrorEntry(state.atlas!.concepts[ci].name);
  if (mirror) {
    box.append(el("section", { class: "mirror-ref" }, [el("h3", { text: tr("insp.mirrorRef") }), el("p", { text: `${mirror.name[state.locale]}: ${mirror.desc[state.locale]}` })]));
  }
  const about = el("section", { class: "wiki" }, aboutNodes(null));
  void readAbout(ci).then((x) => about.replaceChildren(...aboutNodes(x)));
  const out = el("div", { class: "ai-out", "aria-live": "polite" });
  const ask = el("button", { type: "button", class: "primary small", html: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9L12 3z"/></svg>' }, el("span", { text: tr("ai.button") }));
  ask.addEventListener("click", () => void askAi(ci, ask, out, act.goTo, () => box.isConnected));
  showKnownAi(ci, out, act.goTo);
  box.append(about, el("section", { class: "ai" }, [el("div", { class: "ai-head" }, [el("h3", { text: tr("ai.title") }), ask]), out]));
  return box;
}

function place(part: Part, name: string): HTMLElement {
  const path = part.ci >= 0 ? state.atlas!.breadcrumb(part.ci, "partof") : [];
  return el("div", { class: "sp-place" }, [
    el("h3", { class: "sp-name", text: name }),
    path.length > 1 ? el("ol", { class: "sp-path" }, path.map((p) => el("li", { text: nameOf(p) }))) : null,
    el("div", { class: "sp-place-pic", role: "img", "aria-label": `${tr("body.where")}: ${name}` }, placePicture(part.els, { w: 900, h: 860, side: 250 })),
  ]);
}

export const detailPanels: DetailPanels = {
  otherName: (ci) => otherName(ci),
  catName,
  info,
  place,
  comments: mountCommentsPanel,
};
