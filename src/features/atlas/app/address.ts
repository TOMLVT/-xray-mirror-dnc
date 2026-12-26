/**
 * The page address (#file=…&catalog=…&film=…): reading, writing, and browser Back/Forward history navigation.
 * Page-level transitions (Home sections, practice files & pages, Full library, Clinical films, Quiz, Free explore)
 * push entries onto browser history so Back/Forward arrows work naturally; intra-page selections replace in place.
 */

import { DEFAULT_SOURCE, sourceById } from "../data/loader";
import { closeFile, goToPage, openFile } from "../practice/controller";
import { homeSection, openHomeSection } from "../practice/home";
import { activePage } from "../practice/model";
import { openCatalog } from "../viewer/catalogMode";
import { select } from "../viewer/selection";
import { openSplit } from "../viewer/splitMode";
import { loadSource } from "./loading";
import { openFilms, setMode } from "./modes";
import { routeKeyOf, shouldPushRoute } from "./route";
import { state } from "./state";

export { routeKeyOf, shouldPushRoute };

let historyReady = false;
let applyingHistory = false;
let batchDepth = 0;
let batchDirty = false;
let lastRouteKey: string | null = null;
let lastHandledHref = "";

export function hashParams(hash = location.hash): URLSearchParams {
  return new URLSearchParams(hash.replace(/^#/, ""));
}

/** Mark initial page boot complete so subsequent route changes push browser history entries. */
export function markHistoryReady(): void {
  if (historyReady) return;
  historyReady = true;
  lastRouteKey = routeKeyOf(hashParams());
  lastHandledHref = location.href;
}

/** Group multi-step transitions (e.g. closeFile + setMode("home")) into a single browser history update. */
export function batchHash<T>(run: () => T): T {
  batchDepth++;
  try {
    return run();
  } finally {
    batchDepth--;
    if (batchDepth === 0 && batchDirty) {
      batchDirty = false;
      writeHash();
    }
  }
}

export function writeHash(): void {
  if (applyingHistory) return;
  if (batchDepth > 0) {
    batchDirty = true;
    return;
  }
  if (!state.atlas || !state.loaded) return;
  if (state.pendingCatalog !== null) return; // the page the address names is still to be opened

  const p = new URLSearchParams();
  if (state.mode === "home") {
    p.set("files", homeSection());
  } else if (state.file) {
    p.set("file", state.file.id);
    const page = activePage(state.file);
    if (state.file.pages.length > 1 && page.id !== state.file.pages[0].id) {
      p.set("page", page.id);
    }
  } else if (state.loaded.source.id !== DEFAULT_SOURCE) {
    p.set("atlas", state.loaded.source.id);
  }

  if (state.file) {
    /* the page of the file says what is selected */
  } else if (state.mode === "explore" && state.split.open) {
    // A link to a structure taken apart: "all" of its layers, or the number of one.
    p.set("s", state.atlas.concepts[state.split.plan!.ci].id);
    p.set("layers", state.split.active < 0 ? "all" : String(state.split.active + 1));
  } else if (state.selection >= 0 && state.mode === "explore") {
    p.set("s", state.atlas.concepts[state.selection].id);
  }

  if (state.mode === "film") p.set("film", state.films.caseId ?? "");
  else if (state.mode === "catalog") p.set("catalog", state.catalog.address);
  else if (state.mode === "quiz") p.set("quiz", "1");

  const h = p.toString();
  const nextUrl = h ? `#${h}` : location.pathname + location.search;
  const nextKey = routeKeyOf(p);
  const currentHash = location.hash.replace(/^#/, "");

  if (historyReady && shouldPushRoute(lastRouteKey, nextKey) && h !== currentHash) {
    history.pushState({ routeKey: nextKey }, "", nextUrl);
  } else if (h !== currentHash) {
    history.replaceState({ routeKey: nextKey }, "", nextUrl);
  }
  lastRouteKey = nextKey;
  lastHandledHref = location.href;
}

function applyAddress(): void {
  if (!state.atlas) return;
  const href = location.href;
  if (href === lastHandledHref) return;
  lastHandledHref = href;

  const p = hashParams();
  lastRouteKey = routeKeyOf(p);
  applyingHistory = true;
  try {
    if (p.has("files")) {
      openHomeSection(p.get("files"));
      return;
    }

    if (p.has("file")) {
      const fid = p.get("file")!;
      const pageId = p.get("page");
      const hasCatalog = p.has("catalog");
      const hasFilm = p.has("film");
      const hasQuiz = p.has("quiz");

      if (state.file?.id !== fid) {
        state.pendingCatalog = hasCatalog ? p.get("catalog") : null;
        if (state.mode !== "explore") setMode("explore");
        openFile(fid, { pageId: pageId ?? undefined, keepTab: true });
        if (state.file?.id === fid) {
          state.pendingCatalog = null;
          if (hasCatalog) openCatalog(p.get("catalog"));
          else if (hasFilm) openFilms(p.get("film"));
          else if (hasQuiz) setMode("quiz");
          else if (state.mode !== "explore") setMode("explore");
        }
        return;
      }

      if (pageId) goToPage(pageId);
      else if (state.file.pages.length > 0 && state.file.active !== state.file.pages[0].id) {
        goToPage(state.file.pages[0].id);
      }
      if (hasCatalog) openCatalog(p.get("catalog"));
      else if (hasFilm) openFilms(p.get("film"));
      else if (hasQuiz) {
        if (state.mode !== "quiz") setMode("quiz");
      } else if (state.mode !== "explore") {
        setMode("explore");
      }
      return;
    }

    const asked = location.hash;
    if (state.file) closeFile();
    if (location.hash !== asked) history.replaceState(null, "", asked);
    const want = sourceById(p.get("atlas")) ?? sourceById(DEFAULT_SOURCE)!;
    if (state.loaded && want.id !== state.loaded.source.id) {
      state.pendingCatalog = p.has("catalog") ? p.get("catalog") : null;
      if (state.mode !== "explore") setMode("explore");
      void loadSource(want);
      return;
    }
    if (p.has("film")) {
      openFilms(p.get("film"));
      return;
    }
    if (p.has("catalog")) {
      openCatalog(p.get("catalog"));
      return;
    }
    if (p.has("quiz")) {
      if (state.mode !== "quiz") setMode("quiz");
      return;
    }
    if (state.mode !== "explore") setMode("explore");
    const sid = p.get("s");
    const q = p.get("q");
    const target = sid ? state.atlas.findById(sid) : q ? (state.atlas.search(q, 1)[0] ?? -1) : -1;
    if (target < 0) return;
    const layers = p.get("layers");
    if (layers) openSplit(target, Number(layers) - 1);
    else if (target !== state.selection) select(target, { focus: true });
  } finally {
    applyingHistory = false;
    lastHandledHref = location.href;
  }
}

export function bindHashChange(): void {
  // Browser Back/Forward buttons fire popstate; manual URL hash edits fire hashchange.
  window.addEventListener("popstate", applyAddress);
  window.addEventListener("hashchange", applyAddress);
}
