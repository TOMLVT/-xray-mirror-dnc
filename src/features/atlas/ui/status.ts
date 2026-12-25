/** The status line, and the list of atlases in Settings. */

import { $, el } from "../app/dom";
import { loadSource } from "../app/loading";
import { fmt, state, tr } from "../app/state";
import { ATLAS_SOURCES, DEFAULT_SOURCE } from "../data/loader";
import type { AtlasKey } from "../i18n";
import { closeSettings } from "./settingsDialog";

export function updateStatus(): void {
  if (!state.atlas || !state.loaded) return;
  const i = state.atlas.index;
  const attr = $("#statusAttr");
  attr.textContent = "";
  attr.appendChild(
    el("a", {
      href: i.licenseUrl ?? i.sourceUrl ?? "#",
      target: "_blank",
      rel: "noopener",
      text: `${i.attribution ?? ""}${i.license && /NC/.test(i.license) ? tr("status.nc") : ""}`,
    }),
  );
}

export function renderAtlasList(): void {
  const ul = $("#atlasList");
  ul.textContent = "";
  for (const s of ATLAS_SOURCES) {
    const isActive = state.loaded?.source.id === s.id;
    const li = el("li", { class: isActive ? "active" : "" });
    li.appendChild(
      el("div", { class: "head" }, [
        el("span", { class: "title", text: tr(`src.${s.id}.title` as AtlasKey) }),
        el("span", { class: "state", text: isActive ? tr("data.showing") : tr(s.local ? "data.bundled" : "data.online", { size: s.size }) }),
      ]),
    );
    li.appendChild(el("p", { text: tr(`src.${s.id}.summary` as AtlasKey) }));
    if (isActive && state.atlas) {
      const c = state.atlas.index.counts;
      li.appendChild(el("p", { text: tr("data.stats", { meshes: fmt(c.elements), concepts: fmt(c.concepts), tris: fmt(c.triangles), licence: s.licence }) }));
    } else if (!s.local) li.appendChild(el("p", { class: "warn-soft", text: tr("data.heavy") }));
    const actions = el("div", { class: "row-actions" });
    if (!isActive) {
      actions.appendChild(
        el("button", {
          type: "button",
          class: "primary",
          text: tr("data.show"),
          onclick: () => {
            closeSettings();
            history.replaceState(null, "", s.id === DEFAULT_SOURCE ? location.pathname : `#atlas=${s.id}`);
            void loadSource(s);
          },
        }),
      );
    }
    li.appendChild(actions);
    ul.appendChild(li);
  }
}
