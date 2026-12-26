/** Connects the page's buttons and inputs to the modules that do the work. */

import type { Locale } from "@/types/common.types";
import type { TreeKind } from "../data/model";
import { goHome } from "../practice/controller";
import { bindPractice } from "../practice/workspace";
import { explainWithAi } from "../ui/aiExplain";
import { currentTheme, setThemePref } from "../ui/appearance";
import { updateActions } from "../ui/inspector";
import { applyVisibility } from "../ui/layers";
import { quiz, quizFinish, quizNext, quizReset, quizStart } from "../ui/quiz";
import { bindSearch } from "../ui/search";
import { bindSettings, openSettings, showSettingsSection, toggleSources } from "../ui/settingsDialog";
import { closeDrawers, openDrawer, openSidePage, setInspMini, setSideMini, sideTab, toggleInspMini, toggleSideMini } from "../ui/sidebar";
import { bindTreeDrag, revealInTree, setTreeKind, treeKey } from "../ui/tree";
import { openCatalog } from "../viewer/catalogMode";
import { isolateSelection } from "../viewer/isolation";
import type { ViewName } from "../viewer/renderer";
import { planeHeight, type PlaneKind, planeKind, setPlane, updatePlane } from "../viewer/sections";
import { paintMark, toggleFocus } from "../viewer/selection";
import { openSplit, toggleSplit, updateSplitHint } from "../viewer/splitMode";
import { resetAll } from "../viewer/viewStyle";
import { bindZoom } from "../viewer/zoom";
import { bindHashChange } from "./address";
import { $, $$ } from "./dom";
import { bindKeyboard } from "./keyboard";
import { setLocale } from "./language";
import { openFilms, setMode } from "./modes";
import { isNarrow, state } from "./state";
import { INSP_MINI_KEY, MINI_KEY, store } from "./storage";

export function bindUI(): void {
  $("#modeExplore").addEventListener("click", () => setMode("explore"));
  $("#modeQuiz").addEventListener("click", () => setMode("quiz"));
  $("#modeFilm").addEventListener("click", () => openFilms());
  for (const b of $$("[data-view]")) b.addEventListener("click", () => state.renderer.view(b.dataset.view as ViewName));
  $("#btnReset").addEventListener("click", resetAll);
  bindSettings();
  $("#statusLab").addEventListener("click", () => openSettings("about"));
  $("#orientSources").addEventListener("click", () => {
    showSettingsSection("about");
    for (const s of $$("[data-src-sex]")) toggleSources(s, s.dataset.srcSex === "orient");
    $('[data-src-sex="orient"]').scrollIntoView({ block: "start" });
    $("#srcBtnOrient").focus({ preventScroll: true });
  });
  $("#splitHint").addEventListener("click", () => openSplit(state.isolated));
  $("#btnShowHidden").addEventListener("click", () => {
    state.split.close(false);
    state.userHidden.fill(0);
    state.isolateSnap = null;
    state.isolated = -1;
    paintMark();
    updateActions();
    applyVisibility();
    updateSplitHint();
  });
  for (const b of $$("[data-lang]")) b.addEventListener("click", () => setLocale(b.dataset.lang as Locale));
  $("#themeToggle").addEventListener("click", () => setThemePref(currentTheme() === "dark" ? "light" : "dark"));
  $("#btnPanels").addEventListener("click", () => ($("#app").dataset.left === "open" ? closeDrawers() : openDrawer("left")));
  $("#btnInfo").addEventListener("click", () => ($("#app").dataset.right === "open" ? closeDrawers() : openDrawer("right")));
  $("#scrim").addEventListener("click", closeDrawers);

  for (const b of $$(".side-item")) {
    b.addEventListener("click", () => {
      const tab = b.dataset.tab!;
      if (tab === "practice" && state.file && sideTab === "practice") goHome();
      else openSidePage(tab);
    });
  }
  $("#btnFullCatalog").addEventListener("click", () => {
    if (isNarrow()) closeDrawers();
    openCatalog();
  });
  $("#sideToggle").addEventListener("click", toggleSideMini);
  $("#inspToggle").addEventListener("click", toggleInspMini);
  $("#inspReopen").addEventListener("click", toggleInspMini);
  window.matchMedia("(max-width: 900px)").addEventListener("change", (e) => {
    setSideMini(!e.matches && store.get(MINI_KEY) === "1", false);
    setInspMini(!e.matches && store.get(INSP_MINI_KEY) === "1", false);
  });
  $("#tree").addEventListener("keydown", treeKey);
  bindTreeDrag();
  for (const b of $$("[data-tree]")) {
    b.addEventListener("click", () => {
      setTreeKind(b.dataset.tree as TreeKind);
      if (state.selection >= 0) revealInTree(state.selection);
    });
  }

  for (const r of $$<HTMLInputElement>('input[name="plane"]')) r.addEventListener("change", () => setPlane(r.value as PlaneKind));
  $("#planePos").addEventListener("input", () => {
    updatePlane();
    // Seen end-on, the view goes along with the cut, so slices keep their size as they do on CT.
    if (state.atlas && planeKind() === "axial" && Math.abs(state.renderer.camera.pitch) > 1) {
      state.renderer.slideRange = null;
      state.renderer.setHeight(planeHeight(state.atlas.index.bbox));
    }
  });
  $("#planeFlip").addEventListener("change", updatePlane);

  $("#actFocus").addEventListener("click", toggleFocus);
  $("#actIsolate").addEventListener("click", isolateSelection);
  $("#actSplit").addEventListener("click", toggleSplit);
  $("#aiBtn").addEventListener("click", () => void explainWithAi());

  bindSearch();
  bindZoom();
  bindPractice();

  $("#quizStart").addEventListener("click", quizStart);
  $("#quizNext").addEventListener("click", quizNext);
  $("#quizSkip").addEventListener("click", () => {
    quiz.missed.push(quiz.cur);
    quizNext();
  });
  $("#quizStop").addEventListener("click", () => (quiz.i > 0 || quiz.answered ? quizFinish() : quizReset()));
  $("#quizAgain").addEventListener("click", quizReset);
  $("#mirrorToggle").addEventListener("change", applyVisibility);

  bindKeyboard();
  bindHashChange();
}
