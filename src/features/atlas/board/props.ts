/** The right panel of a board: the page itself while nothing is picked, else what is picked. */

import { $, el } from "../app/dom";
import { state, tr } from "../app/state";
import type { Rgb } from "../data/model";
import { findReference, loadReference, referenceText } from "../data/reference";
import { icon, type IconName } from "../practice/icons";
import { bodySection, lookSection, section } from "../practice/props";
import { otherName } from "../ui/names";
import {
  alignPicked, board, boxOfAll, cardPicked, commit, distributePicked, duplicatePicked, faceTo, grow, hideItems, itemColor, itemCss, itemName, items, localBox, lockItems, orderPicked, pick, partsOf,
  pickedItems, pickedOrgans, removeItems, sameScale, setTurning, shape, takeApart, tidyPicked,
} from "./board";
import { tidyBoardFrame, unframePicked } from "./frames";
import { backToBoard, bodyPicture, organsForBody } from "./inBody";
import { showNames } from "./menu";
import type { AlignTo, BoardItem, OrganItem, TextItem } from "./model";
import { BOARD_TEXT_MAX, membersOf, normalDegrees, tops, withMembers } from "./model";
import { boxFrom } from "./shape";

/** Brings the figures of the panel in line while something is dragged. */
let updaters: (() => void)[] = [];
export function refreshBoardProps(): void {
  for (const u of updaters) u();
}

const movable = (): BoardItem[] => pickedItems().filter((i) => !i.locked);
const deg = (rad: number): number => (rad * 180) / Math.PI;

interface FieldOf {
  label: string;
  title: string;
  /** Null when the things picked differ. */
  get: () => number | null;
  set: (v: number) => void;
  unit?: string;
  min?: number;
  max?: number;
  off?: boolean;
}

/** A figure to type in, to step with the arrows, or to change by dragging its letter sideways. */
function field(f: FieldOf): HTMLElement {
  const input = el("input", { type: "text", inputmode: "decimal", "aria-label": f.title, autocomplete: "off" });
  const letter = el("span", { text: f.label, "aria-hidden": "true" });
  const box = el("label", { class: "fld", title: f.title }, [letter, input]);
  input.disabled = Boolean(f.off);
  const show = (): void => {
    if (document.activeElement === input && input.dataset.typed) return;
    const v = f.get();
    input.value = v === null ? "–" : `${Math.round(v * 10) / 10}${f.unit ?? ""}`;
  };
  const clamp = (v: number): number => Math.max(f.min ?? -1e6, Math.min(f.max ?? 1e6, v));
  const step = (by: number): void => {
    f.set(clamp((f.get() ?? 0) + by));
    commit();
  };
  const read = (): void => {
    if (!input.dataset.typed) return;
    delete input.dataset.typed;
    const v = parseFloat(input.value.replace(",", "."));
    if (Number.isFinite(v) && v !== f.get()) {
      f.set(clamp(v));
      commit();
    } else show();
  };
  input.addEventListener("input", () => (input.dataset.typed = "1"));
  input.addEventListener("focus", () => input.select());
  input.addEventListener("blur", read);
  input.addEventListener("keydown", (e) => {
    if (e.key === "Enter") input.blur();
    else if (e.key === "Escape") {
      delete input.dataset.typed;
      show();
      input.blur();
    } else if (e.key === "ArrowUp" || e.key === "ArrowDown") {
      e.preventDefault();
      delete input.dataset.typed;
      step((e.key === "ArrowUp" ? 1 : -1) * (e.shiftKey ? 10 : 1));
      show();
    }
  });
  letter.addEventListener("pointerdown", (e) => {
    if (f.off) return;
    e.preventDefault();
    letter.setPointerCapture(e.pointerId);
    let x = e.clientX;
    board.busy = true;
    const go = (m: PointerEvent): void => {
      const v = f.get();
      if (v !== null) f.set(clamp(v + (m.clientX - x) * (m.shiftKey ? 5 : 1)));
      x = m.clientX;
      state.renderer.requestRender();
      refreshBoardProps();
    };
    const end = (): void => {
      letter.removeEventListener("pointermove", go);
      letter.removeEventListener("pointerup", end);
      letter.removeEventListener("pointercancel", end);
      commit();
    };
    letter.addEventListener("pointermove", go);
    letter.addEventListener("pointerup", end);
    letter.addEventListener("pointercancel", end);
  });
  updaters.push(show);
  show();
  return box;
}

const same = <T,>(list: readonly T[], get: (i: T) => number): number | null => (list.length && list.every((i) => Math.abs(get(i) - get(list[0])) < 0.05) ? get(list[0]) : null);

function tools(list: [IconName, string, () => void, boolean?][], cls = "tool-row"): HTMLElement {
  return el("div", { class: cls }, list.map(([ic, title, run, off]) => {
    const b = el("button", { type: "button", title, "aria-label": title, html: icon(ic), onclick: run });
    b.disabled = Boolean(off);
    return b;
  }));
}
const button = (ic: IconName, text: string, run: () => void): HTMLElement => {
  const b = el("button", { type: "button", class: "btn", html: icon(ic), onclick: run });
  b.append(text);
  return b;
};

export function showBoardProps(): void {
  const box = $("#fileProps");
  if (!(board.on || board.inBody) || !state.file) return;
  // A figure being typed or slid keeps its place; the others follow it.
  const at = document.activeElement as HTMLInputElement | null;
  if (at && box.contains(at) && (at.dataset.typed || at.type === "range" || at.type === "color" || at.tagName === "TEXTAREA") && box.dataset.of === [...board.picked].join()) {
    refreshBoardProps();
    return;
  }
  const again = at && box.contains(at) ? at.getAttribute("aria-label") : null;
  box.dataset.of = [...board.picked].join();
  updaters = [];
  const picked = pickedItems();
  box.replaceChildren(...(board.inBody ? bodySections() : picked.length ? pickedSections(picked) : pageSections()));
  if (again) box.querySelector<HTMLElement>(`[aria-label="${CSS.escape(again)}"]`)?.focus({ preventScroll: true });
}

function pageSections(): HTMLElement[] {
  const names = el("input", { type: "checkbox", class: "toggle" });
  names.checked = board.data!.names;
  names.addEventListener("change", () => showNames(names.checked));
  const organs = items().filter((i) => i.kind === "organ").length;
  return [
    el("section", { class: "prop" }, [
      el("label", { class: "check names-check" }, [names, el("span", { text: tr("board.names") })]),
      organs > 1 ? el("div", { class: "btn-pair" }, [button("tidy", tr("board.tidy"), () => tidyPicked(items().filter((i) => !i.locked && !i.hidden)))]) : null,
    ]),
    lookSection(),
    bodySection(),
  ];
}

/** While they are shown in the body: what they are, and where one goes back. */
function bodySections(): HTMLElement[] {
  const list = organsForBody();
  if (!list.length) return [];
  const [one] = list;
  const back = button("board", tr("body.back"), backToBoard);
  if (list.length > 1) {
    const rows = list.map((i) => el("li", {}, el("button", { type: "button", class: "mark-go", onclick: () => pick([i.id]) }, [el("i", { class: "swatch", style: `background:${itemCss(i)};margin-top:2px` }), el("span", { text: itemName(i) })])));
    return [headOf(list), section(tr("body.shown"), null, [el("ul", { class: "mark-list body-list" }, rows), back])];
  }
  return [headOf(list), section(tr("board.about"), null, [measured(one), describe(one), back])];
}

function headOf(picked: readonly BoardItem[]): HTMLElement {
  const one = picked.length === 1 ? picked[0] : null;
  const hidden = picked.every((i) => i.hidden);
  const locked = picked.every((i) => i.locked);
  const ci = one?.kind === "organ" ? (state.atlas?.findById(one.concept) ?? -1) : -1;
  const alt = ci >= 0 && one?.name === "" ? otherName(ci) : "";
  return el("header", { class: "picked-head" }, [
    el("div", {}, [el("h2", { text: one ? itemName(one) : tr("board.picked", { n: picked.length }) }), alt ? el("small", { text: alt }) : null]),
    board.inBody ? null : tools([
      [locked ? "lock" : "unlock", tr(locked ? "board.unlock" : "board.lock"), () => lockItems(picked)],
      [hidden ? "eyeOff" : "eye", tr(hidden ? "practice.show1" : "insp.hide"), () => hideItems(picked)],
      ["trash", tr("practice.delete"), () => removeItems(), locked],
    ], "head-tools"),
  ]);
}

function pickedSections(picked: BoardItem[]): HTMLElement[] {
  const off = !movable().length;
  const organs = pickedOrgans();
  const one = picked.length === 1 ? picked[0] : null;
  const organ = one?.kind === "organ" ? one : null;
  const text = one?.kind === "text" ? one : null;
  const frame = one?.kind === "frame" ? one : null;
  const frames = picked.some((i) => i.kind === "frame");
  const along = (): BoardItem[] => withMembers(items(), movable());
  const box = (): NonNullable<ReturnType<typeof boxOfAll>> => boxOfAll(movable().length ? movable() : picked) ?? { l: 0, t: 0, r: 1, b: 1 };
  const size = (): { w: number; h: number } => {
    const b = one ? localBox(one) : box();
    return { w: b.r - b.l, h: b.b - b.t };
  };
  /** Larger or smaller, with the upper left corner where it is. */
  const scaleTo = (k: number): void => {
    if (!(k > 0) || !Number.isFinite(k)) return;
    const { l, t } = box();
    grow(along().map((it) => ({ it, from: structuredClone(it) })), [l, t], k);
    const now = box();
    for (const i of along()) [i.x, i.y] = [i.x + l - now.l, i.y + t - now.t];
  };
  /** A frame is made wider or higher on its own, from its upper left corner. */
  const setSize = (w: number, h: number): void => {
    if (!frame) return;
    const { l, t } = box();
    [frame.w, frame.h, frame.x, frame.y] = [w, h, l + w / 2, t + h / 2];
  };
  const move = (dx: number, dy: number): void => along().forEach((i) => ([i.x, i.y] = [i.x + dx, i.y + dy]));
  const many = tops(movable()).length > 1;
  const lines: [IconName, AlignTo][] = [["alLeft", "left"], ["alCenter", "center"], ["alRight", "right"], ["alTop", "top"], ["alMiddle", "middle"], ["alBottom", "bottom"]];

  const out = [headOf(picked)];
  if (text) out.push(textSection(text));
  const where = organs.length ? bodyPicture() : null;
  if (where) out.push(section(tr("body.where"), null, [where]));
  out.push(
    section(tr("board.place"), null, [
      tools(lines.map(([ic, to]) => [ic, tr(`board.align.${to}`), () => alignPicked(to), !many])),
      many
        ? tools([
            ["gapX", tr("board.gapX"), () => distributePicked("x"), movable().length < 3],
            ["gapY", tr("board.gapY"), () => distributePicked("y"), movable().length < 3],
            ["tidy", tr("board.tidy"), () => tidyPicked()],
            ["scale", tr("board.sameScale"), () => sameScale(), organs.length < 2],
          ])
        : null,
      el("div", { class: "fld-row" }, [
        field({ label: "X", title: tr("board.x"), get: () => box().l, set: (v) => move(v - box().l, 0), off }),
        field({ label: "Y", title: tr("board.y"), get: () => box().t, set: (v) => move(0, v - box().t), off }),
      ]),
      el("div", { class: "fld-row" }, [
        field({ label: "W", title: tr("board.w"), get: () => size().w, set: (v) => (frame ? setSize(v, frame.h) : scaleTo(v / size().w)), min: 4, max: 50_000, off }),
        field({ label: "H", title: tr("board.h"), get: () => size().h, set: (v) => (frame ? setSize(frame.w, v) : scaleTo(v / size().h)), min: 4, max: 50_000, off }),
      ]),
      el("div", { class: "fld-row" }, [
        field({ label: "⟳", title: tr("board.roll"), unit: "°", get: () => same(picked, (i) => i.roll), set: (v) => movable().forEach((i) => (i.roll = normalDegrees(v))), off: off || frames || organs.some((o) => o.card) }),
        tools([
          ["front", tr("board.front"), () => orderPicked("front")],
          ["behind", tr("board.back"), () => orderPicked("back")],
          ["copy", tr("practice.duplicate"), () => duplicatePicked()],
        ], "tool-row plain"),
      ]),
    ]),
  );
  if (organs.length) {
    const card = el("input", { type: "checkbox", class: "toggle" });
    card.checked = organs.every((o) => o.card);
    card.disabled = off;
    card.addEventListener("change", () => {
      cardPicked(card.checked);
      showBoardProps();
    });
    out.at(-1)!.append(el("label", { class: "check names-check" }, [card, el("span", { text: tr("board.card") })]));
    out.push(turnSection(organs, off));
  }
  if (frame) {
    const inside = membersOf(items(), frame.id).length;
    out.push(section(tr("frame.tool"), null, [
      el("p", { class: "note", text: tr("frame.holds", { n: inside }) }),
      el("div", { class: "btn-pair" }, [button("tidy", tr("frame.tidy"), () => tidyBoardFrame(frame)), button("frame", tr("frame.remove"), unframePicked)]),
    ]));
  }
  if (!frames) out.push(lookOf(picked, off));
  if (organ) {
    const parts = partsOf(organ).length;
    out.push(section(tr("board.about"), null, [measured(organ), describe(organ), parts > 1 && !organ.locked ? button("apart", tr("board.takeApart"), () => takeApart(organ)) : null]));
  }
  return out;
}

function turnSection(organs: OrganItem[], off: boolean): HTMLElement {
  const sides = el("div", { class: "seg full-seg", role: "group", "aria-label": tr("view.group") });
  for (const [v, letter] of [["front", "A"], ["back", "P"], ["left", "L"], ["right", "R"]] as const) {
    const b = el("button", { type: "button", title: tr(`view.${v}Title`), onclick: () => faceTo(v) }, [el("b", { text: letter }), el("small", { text: tr(`view.${v}`) })]);
    b.disabled = off;
    sides.appendChild(b);
  }
  const set = (f: (o: OrganItem) => void): void => organs.filter((o) => !o.locked).forEach(f);
  const one = organs.length === 1 && !off ? organs[0] : null;
  const turning = one && el("button", { type: "button", class: "btn", html: icon("view"), "aria-pressed": String(board.turning === one.id), onclick: () => setTurning(board.turning === one.id ? null : one.id) });
  turning?.append(tr("board.turn"));
  if (organs.some((o) => o.card)) return section(tr("view.from"), null, [sides]); // a card shows one side, and is not turned
  return section(tr("view.from"), null, [
    sides,
    el("div", { class: "fld-row" }, [
      field({ label: "↔", title: tr("board.yaw"), unit: "°", get: () => same(organs, (o) => deg(o.yaw)), set: (v) => set((o) => (o.yaw = (normalDegrees(v) * Math.PI) / 180)), off }),
      field({ label: "↕", title: tr("board.pitch"), unit: "°", min: -90, max: 90, get: () => same(organs, (o) => deg(o.pitch)), set: (v) => set((o) => (o.pitch = (v * Math.PI) / 180)), off }),
    ]),
    turning,
  ]);
}

const hex = (c: Rgb): string => `#${c.map((v) => Math.round(v * 255).toString(16).padStart(2, "0")).join("")}`;
const unhex = (s: string): Rgb => [1, 3, 5].map((i) => parseInt(s.slice(i, i + 2), 16) / 255) as Rgb;

/** How solid it is, and its colour. */
function lookOf(picked: BoardItem[], off: boolean): HTMLElement {
  const slide = el("input", { type: "range", min: "0", max: "100", "aria-label": tr("board.alpha") });
  slide.disabled = off;
  const alpha = (v: number): void => movable().forEach((i) => (i.alpha = v / 100));
  const get = (): number | null => same(picked, (i) => i.alpha * 100);
  slide.addEventListener("input", () => {
    board.busy = true;
    alpha(Number(slide.value));
    state.renderer.requestRender();
    refreshBoardProps();
  });
  slide.addEventListener("change", commit);
  const follow = (): void => {
    const v = String(Math.round(get() ?? 100));
    if (slide.value !== v) slide.value = v;
  };
  const figure = field({ label: "%", title: tr("board.alpha"), min: 0, max: 100, get, set: alpha, off });
  updaters.push(follow);
  follow();
  const first = picked[0];
  const ink = (): Rgb => first.color ?? (first.kind === "organ" ? itemColor(first) : unhex(getComputedStyle($("#boardLayer")).getPropertyValue("--bd-ink").trim()));
  const color = el("input", { type: "color", "aria-label": tr("board.color") });
  color.value = hex(ink());
  color.disabled = off;
  color.addEventListener("input", () => {
    board.busy = true;
    for (const i of movable()) i.color = unhex(color.value);
    state.renderer.requestRender();
  });
  color.addEventListener("change", commit);
  const own = picked.some((i) => i.color);
  const back = own
    ? el("button", {
        type: "button", class: "mini-btn", title: tr("board.colorReset"), "aria-label": tr("board.colorReset"), html: icon("reset"),
        onclick: () => {
          for (const i of movable()) i.color = null;
          commit();
        },
      })
    : null;
  return section(tr("board.look"), null, [
    el("div", { class: "alpha-row" }, [slide, figure]),
    el("div", { class: "color-row" }, [color, el("span", { text: own ? color.value.toUpperCase() : tr("board.colorOwn") }), back]),
  ]);
}

function textSection(it: TextItem): HTMLElement {
  const area = el("textarea", { rows: "2", maxlength: String(BOARD_TEXT_MAX), "aria-label": tr("board.text") });
  area.value = it.text;
  area.disabled = it.locked;
  area.addEventListener("input", () => {
    board.busy = true;
    it.text = area.value;
    state.renderer.requestRender();
  });
  area.addEventListener("change", () => {
    if (!it.text.trim()) it.text = tr("board.text");
    commit();
  });
  updaters.push(() => document.activeElement !== area && (area.value = it.text));
  return section(tr("board.text"), null, [area, el("div", { class: "fld-row" }, field({ label: "T", title: tr("board.textSize"), min: 4, max: 2000, get: () => it.size, set: (v) => (it.size = v), off: it.locked }))]);
}

/** Its real size, seen from the front. */
function measured(it: OrganItem): HTMLElement | null {
  const s = shape(it);
  if (!s) return null;
  const b = boxFrom(s, { yaw: 0, pitch: 0, scale: 100 });
  const cm = (n: number): string => n.toLocaleString(state.locale === "vi" ? "vi-VN" : "en-US", { maximumFractionDigits: n < 10 ? 1 : 0 });
  return el("p", { class: "note", text: tr("board.real", { h: cm(b.b - b.t), w: cm(b.r - b.l) }) });
}

/** What the reference says about it: the beginning, the rest on a press. */
function describe(it: OrganItem): HTMLElement {
  const p = el("p", { class: "about-text", tabindex: "0" });
  p.addEventListener("click", () => p.classList.toggle("all"));
  const a = state.atlas;
  const ci = a?.findById(it.concept) ?? -1;
  p.hidden = true;
  if (a && ci >= 0) {
    void loadReference().then((data) => {
      const hit = findReference(data, a.concepts[ci].name);
      if (!hit?.exact) return;
      const { text, lang } = referenceText(hit.article, state.locale);
      p.textContent = text;
      p.lang = lang;
      p.hidden = !text;
    }, () => undefined);
  }
  return p;
}
