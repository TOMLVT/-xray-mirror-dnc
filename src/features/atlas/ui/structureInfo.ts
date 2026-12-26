/** Everything the atlas can tell about one structure, for the detail popup: the same as the panel on the right. */

import { mirrorEntry } from "@/utils/mirrorLink";
import { $, el } from "../app/dom";
import { catName, fmt, state, tr } from "../app/state";
import { board, itemName, pickedItems, shape } from "../board/board";
import { organsForBody, preparePlaceShape, renderPlaceFrame } from "../board/inBody";
import { nearestPlaceSide, normalizeYaw, PLACE_SIDES, placeYaw, type PlaceSide, type Shape } from "../board/shape";
import type { Part } from "../data/parts";
import type { DetailPanels, InfoActions } from "../split/detailPopup";
import { planOf } from "../viewer/splitMode";
import { aboutNodes, readAbout } from "./about";
import { askAi, showKnownAi } from "./aiExplain";
import { isCommentsOpen, mountCommentsPanel, setCommentsOpen } from "./comments";
import { nameOf, otherName } from "./names";

const cm = (n: number): string => (n * 100).toLocaleString(state.locale === "vi" ? "vi-VN" : "en-US", { maximumFractionDigits: n < 0.1 ? 1 : 0 });

/** Names, codes, kind, size and where it belongs. */
function identity(part: Part, name: string, contextCi = -1): HTMLElement {
  const a = state.atlas!;
  const ci = part.ci >= 0 ? part.ci : contextCi;
  const { els } = part;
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
  const crumbs = path.map((p) => nameOf(p));
  if (part.ci < 0 && ci >= 0 && name && name !== nameOf(ci)) crumbs.push(name);
  if (crumbs.length > 1) row(tr("detail.within"), el("ol", { class: "sp-path" }, crumbs.map((text) => el("li", { text }))));
  const note = ci < 0 ? null : a.concepts[ci].from === "male" ? "insp.fromMale" : { copy: "insp.mirrorCopy" as const, source: "insp.mirrorSource" as const, "": null }[a.mirrorNote(ci) ?? ""];
  return el("section", { class: "sp-id" }, [
    el("dl", { class: "sp-facts" }, rows),
    note ? el("p", { class: "note", text: tr(note) }) : null,
  ]);
}

function info(part: Part, name: string, act: InfoActions, contextCi = -1): HTMLElement {
  const ci = part.ci >= 0 ? part.ci : contextCi;
  const box = el("div", { class: "sp-about" }, identity(part, name, contextCi));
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

type PlaceMode = PlaceSide | "spin";

const PLACE_HI = { w: 900, h: 860, side: 250 };
const PLACE_SPIN = { w: 600, h: 574, side: 166 };
const SPIN_STEPS = 24;
const SPIN_MS = 85;

const PLACE_ICON: Record<PlaceMode, string> = {
  front: '<path d="M4 8l5-4h11v11l-5 4M15 8l5-4" opacity=".42"/><rect x="4" y="8" width="11" height="11" rx="1.2" fill="currentColor" fill-opacity=".22"/>',
  back: '<path d="M9 4L4 8v11h11l5-4M4 8h11v11" opacity=".42"/><rect x="9" y="4" width="11" height="11" rx="1.2" fill="currentColor" fill-opacity=".22"/>',
  left: '<path d="M9 4h11v11l-5 4H4M4 8h11v11M15 8l5-4" opacity=".42"/><path d="M4 8l5-4v11l-5 4z" fill="currentColor" fill-opacity=".26"/>',
  right: '<path d="M20 4H9L4 8v11h11M4 8h11M9 4v11" opacity=".42"/><path d="M15 8l5-4v11l-5 4z" fill="currentColor" fill-opacity=".26"/>',
  spin: '<path d="M21 12a9 9 0 1 1-2.64-6.36"/><path d="M21 3v6h-6"/>',
};

const SIDE_CODE: Record<PlaceSide, string> = { front: "A", back: "P", left: "L", right: "R" };
const SIDE_KEY = { front: "view.front", back: "view.back", left: "view.left", right: "view.right" } as const;

let lastPlaceSide: PlaceSide = "front";

function copyCanvas(src: HTMLCanvasElement): HTMLCanvasElement {
  const c = document.createElement("canvas");
  c.width = src.width;
  c.height = src.height;
  c.getContext("2d")?.drawImage(src, 0, 0);
  return c;
}

function place(part: Part, name: string, contextCi = -1): HTMLElement {
  const ci = part.ci >= 0 ? part.ci : contextCi;
  const path = ci >= 0 ? state.atlas!.breadcrumb(ci, "partof") : [];
  const crumbs = path.map((p) => nameOf(p));
  if (part.ci < 0 && ci >= 0 && name && name !== nameOf(ci)) crumbs.push(name);
  const canvas = el("canvas", { width: String(PLACE_HI.w), height: String(PLACE_HI.h), "aria-hidden": "true" });
  const badge = el("span", { class: "sp-place-badge", "aria-hidden": "true" });
  const pic = el("div", { class: "sp-place-pic", role: "img", "aria-label": `${tr("body.where")}: ${name}` }, [canvas, badge]);

  let mode: PlaceMode | null = lastPlaceSide;
  let yaw = placeYaw(lastPlaceSide);
  let own: Shape | null = null;
  let cacheBg = "";
  const hiCache = new Map<PlaceSide, HTMLCanvasElement>();
  const spinCache = new Map<number, HTMLCanvasElement>();
  let spinCanvas: HTMLCanvasElement | null = null;
  let spinTimer = 0;
  let spinStep = 0;
  let dragRaf = 0;

  const bgKey = (): string => state.renderer.background.join(",");
  const ensureCaches = (): void => {
    const bg = bgKey();
    if (bg !== cacheBg) {
      cacheBg = bg;
      hiCache.clear();
      spinCache.clear();
    }
  };
  const ensureShape = (): Shape | null => (own ??= preparePlaceShape(part.els));
  const blit = (src: HTMLCanvasElement): void => {
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(src, 0, 0, canvas.width, canvas.height);
  };

  const updateBadge = (): void => {
    const side = mode && mode !== "spin" ? mode : nearestPlaceSide(yaw);
    const code = SIDE_CODE[side];
    if (mode === "spin") {
      badge.textContent = `${code} · 360°`;
      pic.setAttribute("aria-label", `${tr("body.where")}: ${name} (${tr("bp.spin")})`);
    } else if (mode) {
      const label = tr(SIDE_KEY[mode]);
      badge.textContent = `${code} · ${label}`;
      pic.setAttribute("aria-label", `${tr("body.where")}: ${name} (${label})`);
    } else {
      const deg = Math.round((((yaw * 180) / Math.PI) % 360 + 360) % 360);
      badge.textContent = `${code} · ${deg}°`;
      pic.setAttribute("aria-label", `${tr("body.where")}: ${name} (${deg}°)`);
    }
  };

  const drawSide = (side: PlaceSide): void => {
    ensureCaches();
    const cached = hiCache.get(side);
    if (cached) {
      blit(cached);
      return;
    }
    const shape = ensureShape();
    if (!shape) return;
    if (renderPlaceFrame(shape, canvas, PLACE_HI.side, placeYaw(side))) {
      hiCache.set(side, copyCanvas(canvas));
    }
  };

  const drawFree = (angle: number, hi: boolean): void => {
    const shape = ensureShape();
    if (!shape) return;
    if (hi) {
      renderPlaceFrame(shape, canvas, PLACE_HI.side, angle);
      return;
    }
    if (!spinCanvas) {
      spinCanvas = document.createElement("canvas");
      spinCanvas.width = PLACE_SPIN.w;
      spinCanvas.height = PLACE_SPIN.h;
    }
    if (renderPlaceFrame(shape, spinCanvas, PLACE_SPIN.side, angle)) blit(spinCanvas);
  };

  const stopSpin = (): void => {
    clearTimeout(spinTimer);
    spinTimer = 0;
  };

  const buttons = new Map<PlaceMode, HTMLButtonElement>();
  const syncButtons = (): void => {
    for (const [id, b] of buttons) {
      const on = mode === id;
      b.classList.toggle("on", on);
      b.setAttribute("aria-pressed", String(on));
    }
    pic.classList.toggle("spinning", mode === "spin");
    updateBadge();
  };

  const selectSide = (side: PlaceSide): void => {
    stopSpin();
    mode = side;
    lastPlaceSide = side;
    yaw = placeYaw(side);
    syncButtons();
    drawSide(side);
  };

  const stepSpin = (): void => {
    if (mode !== "spin" || !wrap.isConnected) {
      stopSpin();
      return;
    }
    if (!document.hidden && !wrap.closest("[hidden]")) {
      ensureCaches();
      yaw = normalizeYaw((spinStep * 2 * Math.PI) / SPIN_STEPS);
      const cached = spinCache.get(spinStep);
      if (cached) blit(cached);
      else {
        const shape = ensureShape();
        if (shape) {
          if (!spinCanvas) {
            spinCanvas = document.createElement("canvas");
            spinCanvas.width = PLACE_SPIN.w;
            spinCanvas.height = PLACE_SPIN.h;
          }
          if (renderPlaceFrame(shape, spinCanvas, PLACE_SPIN.side, yaw)) {
            spinCache.set(spinStep, copyCanvas(spinCanvas));
            blit(spinCanvas);
          }
        }
      }
      updateBadge();
      spinStep = (spinStep + 1) % SPIN_STEPS;
    }
    spinTimer = window.setTimeout(stepSpin, SPIN_MS);
  };

  const toggleSpin = (): void => {
    if (mode === "spin") {
      selectSide(nearestPlaceSide(yaw));
      return;
    }
    stopSpin();
    mode = "spin";
    const positive = ((normalizeYaw(yaw) % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI);
    spinStep = (Math.round((positive / (2 * Math.PI)) * SPIN_STEPS) + 1) % SPIN_STEPS;
    syncButtons();
    stepSpin();
  };

  // Interactive horizontal drag directly on the body-position preview
  let drag: { x: number; yaw0: number; moved: boolean } | null = null;
  pic.addEventListener("pointerdown", (e) => {
    if (e.button !== 0 || (e.target as HTMLElement).closest(".sp-place-tools")) return;
    pic.setPointerCapture(e.pointerId);
    drag = { x: e.clientX, yaw0: yaw, moved: false };
    pic.classList.add("dragging");
  });
  pic.addEventListener("pointermove", (e) => {
    if (!drag) return;
    const dx = e.clientX - drag.x;
    if (!drag.moved && Math.abs(dx) < 3) return;
    if (!drag.moved) {
      drag.moved = true;
      stopSpin();
      mode = null;
      syncButtons();
    }
    yaw = normalizeYaw(drag.yaw0 - dx * 0.012);
    updateBadge();
    if (!dragRaf) {
      dragRaf = requestAnimationFrame(() => {
        dragRaf = 0;
        if (wrap.isConnected) drawFree(yaw, false);
      });
    }
  });
  const endDrag = (): void => {
    if (!drag) return;
    const wasMoved = drag.moved;
    drag = null;
    pic.classList.remove("dragging");
    if (!wasMoved) return;
    cancelAnimationFrame(dragRaf);
    dragRaf = 0;
    const near = nearestPlaceSide(yaw);
    const diff = Math.abs(normalizeYaw(yaw - placeYaw(near)));
    if (diff < 0.1) selectSide(near);
    else drawFree(yaw, true);
  };
  pic.addEventListener("pointerup", endDrag);
  pic.addEventListener("pointercancel", endDrag);

  const bar = el("div", { class: "split-popup-tools sp-place-tools", role: "group", "aria-label": tr("bp.side") });
  const sideSeg = el("div", { class: "sp-tool-seg", role: "group", "aria-label": tr("bp.side") });
  const sep = el("span", { class: "sp-tool-sep", "aria-hidden": "true" });
  const btnList: HTMLButtonElement[] = [];
  const mkToolBtn = (id: PlaceMode): HTMLButtonElement => {
    const label = id === "spin" ? tr("bp.spin") : tr(SIDE_KEY[id]);
    const tip = id === "spin" ? `${label} · ${tr("split.popupAutoRotate")}` : `${label} (${SIDE_CODE[id]})`;
    const b = el("button", {
      type: "button",
      class: `sp-tool-btn${id === "spin" ? " spin" : ""}`,
      title: tip,
      "aria-label": tip,
      "aria-pressed": "false",
      onclick: () => (id === "spin" ? toggleSpin() : selectSide(id)),
    });
    b.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true">${PLACE_ICON[id]}</svg>`;
    buttons.set(id, b);
    btnList.push(b);
    return b;
  };
  for (const side of PLACE_SIDES) sideSeg.append(mkToolBtn(side));
  bar.append(sideSeg, sep, mkToolBtn("spin"));
  bar.addEventListener("keydown", (e) => {
    if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
    const idx = btnList.indexOf(document.activeElement as HTMLButtonElement);
    if (idx < 0) return;
    e.preventDefault();
    const next = btnList[(idx + (e.key === "ArrowRight" ? 1 : -1) + btnList.length) % btnList.length];
    next.focus();
    next.click();
  });
  pic.append(bar);

  const wrap = el("div", { class: "sp-place" }, [
    crumbs.length > 1 ? el("ol", { class: "sp-path" }, crumbs.map((text) => el("li", { text }))) : null,
    pic,
  ]);
  syncButtons();
  requestAnimationFrame(() => {
    if (wrap.isConnected && mode && mode !== "spin") drawSide(mode);
  });
  return wrap;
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
