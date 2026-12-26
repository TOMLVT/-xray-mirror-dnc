/** Everything the atlas can tell about one structure, for the detail popup: the same as the panel on the right. */

import { mirrorEntry } from "@/utils/mirrorLink";
import { $, el } from "../app/dom";
import { catName, fmt, state, tr } from "../app/state";
import { board, itemName, pickedItems, shape } from "../board/board";
import { organsForBody } from "../board/inBody";
import { placePicture } from "../board/inBody";
import type { Part } from "../data/parts";
import type { DetailPanels, InfoActions } from "../split/detailPopup";
import { planOf } from "../viewer/splitMode";
import { aboutNodes, readAbout } from "./about";
import { askAi, showKnownAi } from "./aiExplain";
import { isCommentsOpen, mountCommentsPanel, setCommentsOpen } from "./comments";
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
  const mirror = mirrorEntry(state.atlas!.concepts[ci].name);
  if (mirror) {
    box.append(el("section", { class: "mirror-ref" }, [el("h3", { text: tr("insp.mirrorRef") }), el("p", { text: `${mirror.name[state.locale]}: ${mirror.desc[state.locale]}` })]));
  }
  const about = el("section", { class: "wiki" }, aboutNodes(null));
  void readAbout(ci).then((x) => about.replaceChildren(...aboutNodes(x)));
  box.append(about);
  const layers = el("section", { class: "split-card" });
  state.split.renderPanel(planOf(ci), ci, layers, (layer, row) => {
    const on = !row.classList.contains("on");
    for (const b of layers.querySelectorAll(".split-list button")) b.classList.toggle("on", on && b === row);
    act.light(on ? layer.els : null);
  });
  if (!layers.hidden) box.append(layers);
  const out = el("div", { class: "ai-out", "aria-live": "polite" });
  const ask = el("button", { type: "button", class: "primary small", html: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9L12 3z"/></svg>' }, el("span", { text: tr("ai.button") }));
  ask.addEventListener("click", () => void askAi(ci, ask, out, act.goTo, () => box.isConnected));
  showKnownAi(ci, out, act.goTo);
  box.append(el("section", { class: "ai" }, [el("div", { class: "ai-head" }, [el("h3", { text: tr("ai.title") }), ask]), out]));
  return box;
}

function place(part: Part, name: string): HTMLElement {
  const path = part.ci >= 0 ? state.atlas!.breadcrumb(part.ci, "partof") : [];
  return el("div", { class: "sp-place" }, [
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

let infoOpen = false;

export const isInfoOpen = (): boolean => infoOpen;

function currentInfoTarget(): { part: Part; name: string; key: string } | null {
  if (state.mode !== "explore" || !state.atlas || !state.file) return null;
  if (!(board.on || board.inBody)) return null;
  const organ = board.inBody
    ? (() => {
        const list = organsForBody();
        return list.length === 1 ? list[0] : null;
      })()
    : board.pickedFlow
      ? null
      : (() => {
          const picked = pickedItems();
          return picked.length === 1 && picked[0].kind === "organ" ? picked[0] : null;
        })();
  if (!organ) return null;
  const ci = state.atlas.findById(organ.concept);
  const off = new Set(organ.off);
  const els = shape(organ)?.els.filter((e) => !off.has(state.atlas!.elements[e].k)) ?? [];
  if (ci < 0 && !els.length) return null;
  return {
    part: { ci, cat: null, els },
    name: itemName(organ),
    key: `${organ.id}:${organ.concept}:${els.length}:${state.locale}`,
  };
}

export function setInfoOpen(on: boolean): void {
  const target = currentInfoTarget();
  infoOpen = on && target !== null;
  if (infoOpen && isCommentsOpen()) setCommentsOpen(false);
  if (infoOpen) $("#inspector").scrollTop = 0;
  syncInfoTab();
}

export function syncInfoTab(): void {
  const btn = $("#modeInfo");
  const commentsBtn = $("#modeComments");
  const panel = $("#infoPanel");
  const target = currentInfoTarget();
  const available = target !== null && state.mode === "explore";
  const hasStructure = state.mode === "explore" && (board.on || board.inBody ? target !== null : state.selection >= 0);
  btn.hidden = !available;
  commentsBtn.hidden = !hasStructure;
  if (!available) infoOpen = false;
  if (!hasStructure && isCommentsOpen()) {
    setCommentsOpen(false);
    return;
  }
  const commentsOn = isCommentsOpen();
  const active = infoOpen && available && !commentsOn;
  btn.classList.toggle("on", active);
  btn.setAttribute("aria-selected", String(active));
  if (state.mode === "explore") {
    const exploreBtn = $("#modeExplore");
    exploreBtn.classList.toggle("on", !active && !commentsOn);
    exploreBtn.setAttribute("aria-selected", String(!active && !commentsOn));
  }
  panel.hidden = !active;
  if (active) {
    $("#fileProps").hidden = true;
    if (panel.dataset.key !== target.key) {
      panel.dataset.key = target.key;
      panel.replaceChildren(
        info(target.part, target.name, {
          light: () => {},
          goTo: () => null,
        }),
      );
    }
  } else {
    if (panel.dataset.key && !available) {
      delete panel.dataset.key;
      panel.textContent = "";
    }
    if (state.mode === "explore" && !commentsOn && state.file !== null && state.selection < 0) {
      $("#fileProps").hidden = false;
    }
  }
}

export function bindInfoTabUI(): void {
  $("#modeInfo").addEventListener("click", () => {
    if (state.mode !== "explore") $("#modeExplore").click();
    setInfoOpen(true);
  });
  $("#modeExplore").addEventListener("click", () => {
    if (infoOpen) setInfoOpen(false);
  });
  $("#modeComments").addEventListener("click", () => {
    if (infoOpen) infoOpen = false;
  });
}
