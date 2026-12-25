/** The list of anatomical structures. */

import { ATLAS_GROUPS, HAND_STRUCTURE, LAYER_COLORS, STRUCTURES } from "@/constants/anatomy";
import { atlasHref } from "@/utils/mirrorLink";
import { atlasCount, atlasList } from "../app/dom";
import { state } from "../app/state";
import { type MessageKey, t } from "../i18n";

export function renderAtlas(): void {
  atlasList.textContent = "";
  let total = 0;
  for (const group of ATLAS_GROUPS) {
    const section = document.createElement("section");
    section.className = "atlas-group";
    const heading = document.createElement("h4");
    const swatch = document.createElement("i");
    swatch.style.background = LAYER_COLORS[group.layer];
    heading.append(swatch, document.createTextNode(t(state.locale, `layer.${group.layer}` as MessageKey)));
    section.append(heading);

    const list = document.createElement("ul");
    const entries =
      group.layer === "hands"
        ? [HAND_STRUCTURE]
        : group.labels.map((label) => STRUCTURES[label]).filter((entry): entry is NonNullable<typeof entry> => Boolean(entry));
    for (const entry of entries) {
      total++;
      const item = document.createElement("li");
      const name = document.createElement("strong");
      name.textContent = entry.name[state.locale];
      const desc = document.createElement("span");
      desc.textContent = entry.desc[state.locale];
      item.append(name, desc);
      const href = atlasHref(entry.name.en);
      if (href) {
        const view3d = document.createElement("a");
        view3d.className = "atlas3d-mini";
        view3d.href = href;
        view3d.textContent = "3D";
        view3d.title = t(state.locale, "atlas3d.view");
        view3d.setAttribute("aria-label", `${t(state.locale, "atlas3d.view")}: ${entry.name[state.locale]}`);
        item.append(view3d);
      }
      list.append(item);
    }
    section.append(list);
    atlasList.append(section);
  }
  atlasCount.textContent = String(total);
}
