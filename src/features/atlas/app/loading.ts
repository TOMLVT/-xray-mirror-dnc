/** Choosing an atlas, fetching it and showing it. */

import { mirrorEntry } from "@/utils/mirrorLink";
import { type AtlasSource, DEFAULT_SOURCE, fetchAtlas, type LoadedAtlas, sourceById } from "../data/loader";
import { Atlas, elementColor, HIDDEN_BY_DEFAULT } from "../data/model";
import type { AtlasKey } from "../i18n";
import { fileFor, leaveFileFor, showFile } from "../practice/controller";
import { resumeComments } from "../ui/comments";
import { showInspector } from "../ui/inspector";
import { applyVisibility, buildLayers } from "../ui/layers";
import { quizReset } from "../ui/quiz";
import { updateSexSwitch } from "../ui/sexSwitch";
import { updateStatus } from "../ui/status";
import { buildTree, restoreTreeState } from "../ui/tree";
import { leaveCatalog, openCatalog } from "../viewer/catalogMode";
import { setPlane } from "../viewer/sections";
import { select } from "../viewer/selection";
import { openSplit } from "../viewer/splitMode";
import { batchHash, hashParams, markHistoryReady, writeHash } from "./address";
import { $ } from "./dom";
import { openFilms, setMode } from "./modes";
import { readSession, restoreSession, saveSession } from "./sessionStore";
import { state, tr } from "./state";
import { SEX_SOURCE_KEY, SOURCE_KEY, store, tabStore } from "./storage";

let loadToken = 0;

export function showLoading(text: string, frac: number | null): void {
  $("#loading").hidden = false;
  $("#loadingText").textContent = text;
  $("#loadingBar").style.width = frac == null ? "0%" : `${Math.round(frac * 100)}%`;
}

export function pickSource(): AtlasSource {
  const p = hashParams();
  // Links leave the default atlas out, so a structure without an atlas belongs to that one.
  const linked = p.get("atlas") ?? (p.get("s") ? DEFAULT_SOURCE : null);
  return sourceById(linked) ?? sourceById(tabStore.get(SOURCE_KEY)) ?? sourceById(store.get(SOURCE_KEY)) ?? sourceById(DEFAULT_SOURCE)!;
}

export async function loadSource(source: AtlasSource): Promise<void> {
  saveSession(); // the atlas being left keeps its latest view
  leaveFileFor(source.id);
  const token = ++loadToken;
  const title = tr(`src.${source.id}.title` as AtlasKey);
  updateSexSwitch(source.sex);
  showLoading(tr("stage.loading"), null);
  try {
    const data = await fetchAtlas(source, (got, total) => {
      if (token !== loadToken) return;
      const mb = (n: number): string => (n / 1048576).toFixed(0);
      showLoading(tr("stage.loadingMb", { name: title, got: mb(got), total: mb(total) }), total ? got / total : null);
      if (got >= total && total) showLoading(tr("stage.decoding"), 1);
    });
    if (token !== loadToken) return;
    store.set(SOURCE_KEY, source.id);
    tabStore.set(SOURCE_KEY, source.id);
    store.set(SEX_SOURCE_KEY + source.sex, source.id);
    useAtlas(data);
  } catch (e) {
    if (token !== loadToken) return;
    console.error(e);
    showLoading(tr("stage.failed", { msg: e instanceof Error ? e.message : String(e) }), null);
    // A failed online atlas falls back to the bundled one.
    if (!source.local) {
      const fallback = sourceById(DEFAULT_SOURCE)!;
      setTimeout(() => void loadSource(fallback), 2500);
    }
  }
}

function useAtlas(data: LoadedAtlas): void {
  const p = hashParams(); // first: closing the layers writes the address of the atlas being left
  batchHash(() => {
    state.split.close(false);
    state.isolated = -1;
    if (state.mode === "quiz") quizReset();
    const film = p.get("film") ?? (state.mode === "film" ? state.films.caseId : null);
    const inFilm = film !== null || state.mode === "film";
    const file = fileFor(data.source.id); // the practice file waiting for this atlas
    const atHome = state.mode === "home" && !file;
    // The catalogue does not depend on the atlas: it steps aside while the new one is put in place.
    const inCatalog = !inFilm && (state.mode === "catalog" || state.pendingCatalog !== null);
    const catalogAt = state.pendingCatalog;
    if (state.mode === "film" || state.mode === "home") setMode("explore");
    else if (state.mode === "catalog") leaveCatalog(true);
    state.loaded = data;
    state.atlas = new Atlas(data.index);
    state.atlas.glossary = data.glossary;
    // The mirror's hand-written Vietnamese names are better than built ones: search by them too.
    state.atlas.concepts.forEach((c, ci) => {
      const m = mirrorEntry(c.name);
      if (m) state.atlas!.addAliases(ci, [m.name.vi]);
    });
    state.renderer.setAtlas(state.atlas.elements, state.atlas.index.bbox, data.geometry);
    state.userHidden = new Uint8Array(state.atlas.elements.length);
    state.isolateSnap = null;
    state.focused = false;
    state.catOn = {};
    for (const k of Object.keys(state.atlas.categories)) state.catOn[k] = !HIDDEN_BY_DEFAULT.has(k);
    for (let i = 0; i < state.atlas.elements.length; i++) state.renderer.setColor(i, elementColor(state.atlas, i));
    state.selection = -1;
    state.renderer.selected.fill(0);
    $("#mirrorToggleRow").hidden = !state.atlas.elements.some((e) => e.m);
    $<HTMLInputElement>("#mirrorToggle").checked = true;
    buildLayers();
    buildTree();
    restoreTreeState();
    applyVisibility();
    setPlane("none");
    updateStatus();
    $("#loading").hidden = true;

    // Deep links: #s=FMA12345 selects a structure, #q=femur searches for one.
    const sid = p.get("s");
    const q = p.get("q");
    let target = sid ? state.atlas.findById(sid) : -1;
    if (target < 0 && q) target = state.atlas.search(q, 1)[0] ?? -1;
    // After a reload the address names the structure that was selected: carry on from there. A link to
    // another structure opens that one instead.
    const last = readSession();
    const layers = p.get("layers");
    const pageId = p.get("page");
    if (file) {
      if (pageId && file.pages.some((pg) => pg.id === pageId)) file.active = pageId;
      showFile(file);
    }
    else if (last && (target < 0 || state.atlas!.concepts[target].id === (last.layers != null ? last.isolated : last.sel))) restoreSession(last);
    else if (target >= 0) select(target, { focus: true });
    else showInspector();
    if (layers && target >= 0 && !inFilm && state.mode === "explore" && !state.split.open) openSplit(target, Number(layers) - 1);
    else if (layers && target >= 0 && state.split.open && state.split.plan!.ci === target) state.split.show((Number(layers) || 0) - 1); // the address knows better which layer
    state.pendingCatalog = null;
    if (inFilm) openFilms(film);
    else if (inCatalog) openCatalog(catalogAt || null);
    else if (p.has("quiz")) setMode("quiz");
    else if (atHome) setMode("home");
    resumeComments();
    writeHash();
  });
  markHistoryReady();
}
