/** The page address (#atlas=…&s=…): reading, writing and following it. */

import { DEFAULT_SOURCE, sourceById } from "../data/loader";
import { closeFile, openFile } from "../practice/controller";
import { homeSection, openHomeSection } from "../practice/home";
import { openCatalog } from "../viewer/catalogMode";
import { select } from "../viewer/selection";
import { openSplit } from "../viewer/splitMode";
import { loadSource } from "./loading";
import { openFilms, setMode } from "./modes";
import { state } from "./state";

export function hashParams(): URLSearchParams {
  return new URLSearchParams(location.hash.replace(/^#/, ""));
}

export function writeHash(): void {
  if (!state.atlas || !state.loaded) return;
  if (state.pendingCatalog !== null) return; // the page the address names is still to be opened
  const p = new URLSearchParams();
  if (state.mode === "home") p.set("files", homeSection());
  else if (state.file) p.set("file", state.file.id); // its atlas and view are its own
  else if (state.loaded.source.id !== DEFAULT_SOURCE) p.set("atlas", state.loaded.source.id);
  if (state.file) {
    /* the page of the file says what is selected */
  } else if (state.mode === "explore" && state.split.open) {
    // A link to a structure taken apart: "all" of its layers, or the number of one.
    p.set("s", state.atlas.concepts[state.split.plan!.ci].id);
    p.set("layers", state.split.active < 0 ? "all" : String(state.split.active + 1));
  } else if (state.selection >= 0 && state.mode === "explore") p.set("s", state.atlas.concepts[state.selection].id);
  if (state.mode === "film") p.set("film", state.films.caseId ?? "");
  if (state.mode === "catalog") p.set("catalog", state.catalog.address);
  const h = p.toString();
  history.replaceState(null, "", h ? `#${h}` : location.pathname + location.search);
}

export function bindHashChange(): void {
  // Following a deep link inside the page (e.g. pasted #s=...) re-selects.
  window.addEventListener("hashchange", () => {
    if (!state.atlas) return;
    const p = hashParams();
    if (p.has("file")) {
      openFile(p.get("file")!);
      return;
    }
    if (p.has("files")) {
      openHomeSection(p.get("files"));
      return;
    }
    const asked = location.hash;
    closeFile(); // a link to the atlas itself
    if (location.hash !== asked) history.replaceState(null, "", asked); // still to be followed, perhaps by another atlas
    const want = sourceById(p.get("atlas")) ?? sourceById(DEFAULT_SOURCE)!;
    if (state.loaded && want.id !== state.loaded.source.id) {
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
    const sid = p.get("s");
    const q = p.get("q");
    const target = sid ? state.atlas.findById(sid) : q ? (state.atlas.search(q, 1)[0] ?? -1) : -1;
    if (target < 0) return;
    if (state.mode !== "explore") setMode("explore");
    const layers = p.get("layers");
    if (layers) openSplit(target, Number(layers) - 1);
    else if (target !== state.selection) select(target, { focus: true });
  });
}
