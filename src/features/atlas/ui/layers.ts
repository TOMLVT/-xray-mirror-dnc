/** The list of layers, and which structures are visible. */

import { $, $$, cssColor, el } from "../app/dom";
import { catName, fmt, state, tr } from "../app/state";
import { syncFileLayers } from "../practice/panel";
import { syncToolbar } from "../practice/workspace";
import { paintCatalogModel } from "../viewer/catalogMode";
import { updateSlideRange } from "../viewer/stageNav";
import { refreshEyes } from "./tree";

export function applyVisibility(): void {
  if (!state.atlas) return;
  if (state.mode === "catalog") {
    paintCatalogModel(false);
    return;
  }
  const v = state.renderer.visible;
  let hidden = 0;
  const mirrorsOn = $<HTMLInputElement>("#mirrorToggle").checked;
  state.atlas.elements.forEach((e, i) => {
    const on = state.catOn[e.t] !== false && (mirrorsOn || !e.m);
    v[i] = on && !state.userHidden[i] && !state.split.hides(i) ? 1 : 0;
    if (on && state.userHidden[i]) hidden++;
  });
  updateSlideRange();
  state.renderer.requestRender();
  // The layers footer only appears when it has something to say: hidden structures or the mirrored-copies switch.
  $("#hiddenNote").textContent = hidden ? tr("layers.hidden", { n: fmt(hidden) }) : "";
  $("#hiddenNote").hidden = !hidden;
  $("#btnShowHidden").hidden = !hidden;
  $(".pane-foot").hidden = !hidden && $("#mirrorToggleRow").hidden;
  refreshEyes();
  syncFileLayers();
  syncToolbar();
  for (const cb of $$<HTMLInputElement>("#layerList input")) cb.checked = state.catOn[cb.dataset.cat!] !== false;
}

export function ensureVisible(els: Iterable<number>): void {
  if (!state.atlas) return;
  for (const e of els) {
    state.userHidden[e] = 0;
    state.catOn[state.atlas.elements[e].t] = true;
  }
}

export function buildLayers(): void {
  if (!state.atlas) return;
  const list = $("#layerList");
  list.textContent = "";
  for (const [k, cat] of Object.entries(state.atlas.categories)) {
    const n = state.atlas.catCount[k] ?? 0;
    if (!n) continue;
    const id = `layer-${k}`;
    const cb = el("input", { type: "checkbox", class: "toggle", id, "data-cat": k });
    cb.checked = state.catOn[k] !== false;
    cb.addEventListener("change", () => {
      state.catOn[k] = cb.checked;
      applyVisibility();
    });
    const solo = el("button", {
      type: "button",
      class: "solo",
      text: tr("layers.only"),
      title: tr("layers.onlyTitle", { name: catName(k).toLowerCase() }),
      onclick: () => {
        for (const c of Object.keys(state.catOn)) state.catOn[c] = c === k;
        applyVisibility();
      },
    });
    const sw = el("span", { class: "swatch" });
    sw.style.background = cssColor(cat.color);
    list.appendChild(
      el("li", {}, [cb, el("label", { for: id, class: "name" }, [sw, document.createTextNode(catName(k))]), el("span", { class: "count", text: fmt(n) }), solo]),
    );
  }
}
