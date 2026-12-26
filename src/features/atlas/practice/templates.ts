/** Ready-made starting points for a practice file, on the male body that ships with the app. */

import { state } from "../app/state";
import { DEFAULT_SOURCE } from "../data/loader";
import type { AtlasKey } from "../i18n";
import { ensureVisible, applyVisibility } from "../ui/layers";
import { isolate } from "../viewer/isolation";
import { planeHeight, setPlane, updatePlane } from "../viewer/sections";
import { frameOpening } from "../viewer/openingView";
import { select } from "../viewer/selection";
import { $ } from "../app/dom";

export interface Template {
  id: string;
  /** Leave only this structure. */
  only?: string;
  /** Leave only these layers. */
  layers?: string[];
  /** Structures shown as well, whatever their layer: the source files most of the liver and the right heart under veins. */
  plus?: string[];
  /** Of these structures, only the vessels. */
  vesselsOf?: string[];
  /** Cut across, this far up the body (0 to 1000). */
  axial?: number;
  yaw?: number;
}

export const TEMPLATE_SOURCE = DEFAULT_SOURCE;

export const TEMPLATES: readonly Template[] = [
  { id: "skeleton", layers: ["bone", "cartilage", "ligament"] },
  { id: "muscles", layers: ["muscle", "bone", "cartilage"] },
  { id: "vessels", layers: ["artery", "vein"], vesselsOf: ["FMA7197", "FMA7088"] },
  { id: "heart", only: "FMA7088" },
  { id: "brain", only: "FMA50801", yaw: Math.PI / 2 },
  { id: "chest", axial: 742 },
  { id: "nerves", layers: ["nervous"] },
  { id: "skull", only: "FMA46565", layers: ["bone"], yaw: 0.6 },
  { id: "viscera", layers: ["organ"], plus: ["FMA7197", "FMA7088"] },
];

/** By whole words: the source calls the pieces of the liver "hepatovenous segment". */
const VESSEL = /\b(veins?|venous|vena|arter\w*|aorta|tributar\w*|branch\w*|trunk|sinus)\b/i;

export const templateName = (t: Template): AtlasKey => `tpl.${t.id}.t` as AtlasKey;
export const templateNote = (t: Template): AtlasKey => `tpl.${t.id}.d` as AtlasKey;
export const templateThumb = (t: Template): string => `./assets/practice/${t.id}.webp`;

/** Lay a starting point out on the whole body, which must be on screen as the atlas opens. */
export function layOutTemplate(id: string): void {
  const t = TEMPLATES.find((x) => x.id === id);
  const a = state.atlas;
  if (!t || !a) return;
  const r = state.renderer;
  if (t.yaw !== undefined) r.camera.yaw = t.yaw;
  const meshes = (ids: string[] = []): Set<number> => new Set(ids.flatMap((x) => a.concepts[a.findById(x)]?.el ?? []));
  if (t.only) {
    const ci = a.findById(t.only);
    if (ci < 0) return;
    ensureVisible(a.concepts[ci].el);
    select(ci);
    isolate(ci);
    r.frame(a.bbox(a.concepts[ci].el), false);
  }
  if (t.layers) {
    const { layers } = t;
    const plus = meshes(t.plus);
    const part = meshes(t.vesselsOf);
    for (const k of Object.keys(state.catOn)) state.catOn[k] = layers.includes(k);
    for (const i of plus) state.catOn[a.elements[i].t] = true;
    a.elements.forEach((e, i) => {
      if (part.has(i) ? !VESSEL.test(a.concepts[e.c].name) : !layers.includes(e.t) && !plus.has(i) && state.catOn[e.t]) state.userHidden[i] = 1;
    });
    applyVisibility();
    if (!t.only) frameOpening(false);
  }
  if (t.axial !== undefined) {
    setPlane("axial");
    $<HTMLInputElement>("#planePos").value = String(t.axial);
    updatePlane();
    const [x, , z] = r.goal.target;
    r.jump({ ...r.goal, target: [x, planeHeight(a.index.bbox), z] }); // seen from the feet, as a CT slice is read
  }
}
