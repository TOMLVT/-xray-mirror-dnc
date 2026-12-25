/** The right panel of an open file while nothing is selected: how the page is shown, its cut, notes, labels, export. */

import { $, el } from "../app/dom";
import { state, tr } from "../app/state";
import { planeKind, type PlaneKind, setPlane } from "../viewer/sections";
import { saveImage } from "../viewer/saveImage";
import { openMenu } from "../ui/menu";
import { setFilm, setXray } from "../viewer/viewStyle";
import type { ViewName } from "../viewer/renderer";
import { board } from "../board/board";
import { showBoardProps } from "../board/props";
import { setBody, sexOf } from "./controller";
import { icon } from "./icons";
import { deleteMark, markPlace, markText, showMark } from "./marks";
import { activePage, type Mark } from "./model";
import { setTool } from "./tools";

export const setLook = (look: "basic" | "xray" | "film"): void => {
  setXray(look === "xray");
  setFilm(look === "film");
};
export const currentLook = (): "basic" | "xray" | "film" => (state.renderer.style === "film" ? "film" : state.renderer.xray ? "xray" : "basic");

const VIEWS: [ViewName, string][] = [["front", "A"], ["back", "P"], ["left", "L"], ["right", "R"]];
const PLANES: PlaneKind[] = ["axial", "coronal", "sagittal"];

export function section(title: string, add: { label: string; run: (at: HTMLElement) => void } | null, body: (Node | null)[]): HTMLElement {
  const plus = add && el("button", { type: "button", class: "mini-btn", title: add.label, "aria-label": add.label, html: icon("plus") });
  plus?.addEventListener("click", () => add!.run(plus));
  return el("section", { class: "prop" }, [el("header", {}, [el("h3", { text: title }), plus]), ...body]);
}

function markRow(m: Mark, n: number): HTMLElement {
  const go = el("button", { type: "button", class: "mark-go", onclick: () => showMark(m) }, [
    m.kind === "note" ? el("i", { class: "mark-num", text: String(n) }) : el("i", { html: icon("label") }),
    el("span", {}, m.kind === "note" ? [el("span", { text: m.text }), el("small", { text: markPlace(m) })] : [el("span", { text: markText(m) })]),
  ]);
  const del = el("button", { type: "button", class: "mini-btn", title: tr("practice.delete"), "aria-label": tr("practice.delete"), html: icon("trash"), onclick: () => deleteMark(m.id) });
  return el("li", {}, [go, del]);
}

/** Whose body the file is on. */
export function bodySection(): HTMLElement {
  const f = state.file!;
  const bodies = el("div", { class: "seg full-seg body-seg", role: "group", "aria-label": tr("sex.title") });
  for (const sex of ["male", "female"] as const) {
    const on = sexOf(f) === sex;
    const b = el("button", { type: "button", class: on ? "on" : "", "data-body": sex, "aria-pressed": String(on), title: tr(`sex.${sex}Title`), onclick: () => setBody(sex) }, el("i", { class: `file-ic ${sex}`, html: icon(sex) }));
    b.append(tr(`practice.${sex}`));
    bodies.appendChild(b);
  }
  return section(tr("sex.title"), null, [bodies]);
}

export function lookSection(): HTMLElement {
  const look = currentLook();
  const seg = el("div", { class: "seg full-seg", role: "group", "aria-label": tr("vm.title") });
  for (const [k, key] of [["basic", "vm.basic"], ["xray", "tool.xray"], ["film", "tool.film"]] as const) {
    seg.appendChild(el("button", { type: "button", class: k === look ? "on" : "", "aria-pressed": String(k === look), text: tr(key), onclick: () => setLook(k) }));
  }
  return section(tr("vm.title"), null, [seg]);
}

/** The notes and labels of the page, or what to do when there are none. */
export function marksSections(noNotes: string, noLabels: string): HTMLElement[] {
  const marks = activePage(state.file!).marks;
  const list = (k: Mark["kind"], empty: string): Node => {
    const of = marks.filter((m) => m.kind === k);
    return of.length ? el("ul", { class: "mark-list" }, of.map((m, i) => markRow(m, i + 1))) : el("p", { class: "note", text: empty });
  };
  return [
    section(tr("practice.notes"), { label: tr("practice.noteAdd"), run: () => setTool("note") }, [list("note", noNotes)]),
    section(tr("practice.labels"), { label: tr("practice.labelAdd"), run: () => setTool("label") }, [list("label", noLabels)]),
  ];
}

export const exportSection = (): HTMLElement =>
  section(tr("practice.export"), { label: tr("tool.shot"), run: saveImage }, [el("button", { type: "button", class: "btn", text: tr("set.shotCard"), onclick: saveImage })]);

export function syncProps(): void {
  const box = $("#fileProps");
  const f = state.file;
  if (!f) {
    box.textContent = "";
    return;
  }
  if (board.on || board.inBody) {
    showBoardProps();
    return;
  }
  if (box.contains(document.activeElement) && (document.activeElement as HTMLInputElement).type === "range") {
    const slide = box.querySelector<HTMLInputElement>("#propPlane");
    if (slide) $("#propPlaneVal").textContent = $("#planePosVal").textContent;
    return; // being dragged
  }
  const views = el("div", { class: "seg full-seg", role: "group", "aria-label": tr("view.group") });
  for (const [v, letter] of VIEWS) {
    views.appendChild(el("button", { type: "button", title: tr(`view.${v}Title`), onclick: () => state.renderer.view(v) }, [el("b", { text: letter }), el("small", { text: tr(`view.${v}`) })]));
  }

  const kind = planeKind();
  let cut: Node | null = null;
  if (kind !== "none") {
    const real = $<HTMLInputElement>("#planePos");
    const slide = el("input", { type: "range", id: "propPlane", min: "0", max: "1000", "aria-label": tr("sections.position") });
    slide.value = real.value;
    slide.addEventListener("input", () => {
      real.value = slide.value;
      real.dispatchEvent(new Event("input"));
    });
    cut = el("div", { class: "cut-prop" }, [
      el("div", { class: "cut-row" }, [
        el("span", { text: tr(`sections.${kind}`) }),
        el("b", { id: "propPlaneVal", text: $("#planePosVal").textContent ?? "" }),
        el("button", { type: "button", class: "mini-btn", title: tr("sections.none"), "aria-label": tr("sections.none"), html: icon("close"), onclick: () => setPlane("none") }),
      ]),
      slide,
    ]);
  }
  box.replaceChildren(
    bodySection(),
    lookSection(),
    section(tr("view.from"), null, [views]),
    section(
      tr("tab.sections"),
      { label: tr("practice.cutAdd"), run: (at) => openMenu(at, PLANES.map((p) => ({ label: tr(`sections.${p as "axial"}`), checked: p === kind, run: () => setPlane(p) })), true) },
      [cut],
    ),
    ...marksSections(tr("practice.notesNone"), tr("practice.labelsNone")),
    exportSection(),
  );
}
