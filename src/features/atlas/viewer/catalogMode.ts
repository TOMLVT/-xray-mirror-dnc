/** The BodyParts3D catalogue: a page of its own over the 3D view (see catalog/). */

import { batchHash } from "../app/address";
import { $ } from "../app/dom";
import { loadSource } from "../app/loading";
import { setMode } from "../app/modes";
import { saveSession } from "../app/sessionStore";
import { state } from "../app/state";
import { PAGE_KEY, tabStore } from "../app/storage";
import { DEFAULT_BY_SEX, sourceById } from "../data/loader";
import { HIDDEN_BY_DEFAULT } from "../data/model";
import type { SessionCamera } from "../data/session";
import { activePage } from "../practice/model";
import { showInspector } from "../ui/inspector";
import { applyVisibility } from "../ui/layers";
import { quiz, quizXray } from "../ui/quiz";
import { showTab, sideTab } from "../ui/sidebar";
import { markTree } from "../ui/tree";
import { updatePlane } from "./sections";
import { frameWithContext, paintMark } from "./selection";
import { updateSlideRange } from "./stageNav";
import { setXray } from "./viewStyle";

/** What Explore showed before the catalogue opened. */
let beforeCatalog: { selection: number; camera: SessionCamera; tab: string } | null = null;
/** The model from the catalogue in the 3D view: mesh names, and whether the body stays around it. */
let catalogModel: { elements: string[]; inBody: boolean } | null = null;
/** Its meshes are those of BodyParts3D 4.3, so only that atlas can show them. */
const CATALOG_ATLASES: ReadonlySet<string> = new Set(["bp3d43-lite", "bp3d43"]);

export function openCatalog(address: string | null = null): void {
  if (!state.atlas) {
    state.pendingCatalog = address ?? "";
    return;
  }
  batchHash(() => {
    if (state.mode !== "catalog") {
      const prevTab = sideTab;
      if (state.mode === "film" || state.mode === "home") setMode("explore");
      saveSession();
      if (state.mode === "quiz") quizXray(false);
      state.split.close(false);
      const { yaw, pitch, dist, target } = state.renderer.goal;
      beforeCatalog = { selection: state.mode === "explore" ? state.selection : -1, camera: { yaw, pitch, dist, target }, tab: prevTab };
      setMode("catalog");
    }
    if (sideTab !== "catalog") {
      showTab("catalog");
      tabStore.set(PAGE_KEY, "catalog");
    }
    state.catalog.open(address);
  });
}

/** Put Explore back as it was; setMode calls this on the way out. `resume`: it opens again in a moment. */
export function leaveCatalog(resume = false): void {
  state.mode = "explore";
  state.catalog.close(resume);
  delete $("#app").dataset.catalog;
  if (sideTab === "catalog" && !resume) {
    const prev = beforeCatalog?.tab;
    const fallback = state.file ? (activePage(state.file).board ? "shelf" : "practice") : "layers";
    const tab = prev && prev !== "catalog" && prev !== "films" ? prev : fallback;
    showTab(tab);
    tabStore.set(PAGE_KEY, tab);
  }
  $("#hoverTip").hidden = true;
  state.renderer.selected.fill(0);
  setXray(quiz.userXray);
  updatePlane();
  applyVisibility();
  if (beforeCatalog) {
    state.renderer.jump(beforeCatalog.camera);
    state.selection = beforeCatalog.selection;
    markTree();
  }
  beforeCatalog = null;
  showInspector();
  paintMark();
}

export function showCatalogModel(model: typeof catalogModel): void {
  catalogModel = model;
  if (!model || !state.loaded) return;
  if (!CATALOG_ATLASES.has(state.loaded.source.id)) {
    // useAtlas opens the catalogue again when the male body is there, and that comes back here.
    void loadSource(sourceById(DEFAULT_BY_SEX.male)!);
    return;
  }
  paintCatalogModel(true);
}

export function paintCatalogModel(frame: boolean): void {
  if (!state.atlas || !catalogModel || !state.loaded || !CATALOG_ATLASES.has(state.loaded.source.id)) return;
  const wanted = new Set(catalogModel.elements);
  const { inBody } = catalogModel;
  const els: number[] = [];
  state.atlas.elements.forEach((e, i) => {
    const on = wanted.has(e.k);
    if (on) els.push(i);
    state.renderer.visible[i] = on || (inBody && !HIDDEN_BY_DEFAULT.has(e.t)) ? 1 : 0;
    state.renderer.selected[i] = on && inBody ? 1 : 0;
  });
  state.renderer.xray = inBody;
  state.renderer.clip.on = false;
  updateSlideRange();
  if (frame && els.length) {
    if (inBody) frameWithContext(els, 2.2);
    else state.renderer.frame(state.atlas.bbox(els), true);
  }
  state.renderer.requestRender();
}
