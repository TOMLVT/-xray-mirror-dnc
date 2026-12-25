/** Connects the page's buttons and inputs to the modules that do the work. */

import type { Locale } from "@/types/common.types";
import type { TreeKind } from "../data/model";
import { bindPractice } from "../practice/workspace";
import { explainWithAi } from "../ui/aiExplain";
import { currentTheme, setThemePref } from "../ui/appearance";
import { updateActions } from "../ui/inspector";
import { applyVisibility } from "../ui/layers";
import { quiz, quizFinish, quizNext, quizReset, quizStart } from "../ui/quiz";
import { bindSearch } from "../ui/search";
import { bindSettings, openSettings, showSettingsSection, toggleSources } from "../ui/settingsDialog";
import { currentSex, setSex } from "../ui/sexSwitch";
import { closeDrawers, openDrawer, openSidePage, setSideMini, toggleSideMini } from "../ui/sidebar";
import { revealInTree, setTreeKind, treeKey } from "../ui/tree";
import { isolateSelection } from "../viewer/isolation";
import type { ViewName } from "../viewer/renderer";
import { planeHeight, type PlaneKind, planeKind, setPlane, updatePlane } from "../viewer/sections";
import { paintMark, toggleFocus } from "../viewer/selection";
import { openSplit, toggleSplit, updateSplitHint } from "../viewer/splitMode";
import { resetAll, setFilm, setXray } from "../viewer/viewStyle";
import { bindZoom } from "../viewer/zoom";
import { bindHashChange } from "./address";
import { $, $$ } from "./dom";
import { bindKeyboard } from "./keyboard";
import { setLocale } from "./language";
import { openFilms, setMode } from "./modes";
import { state } from "./state";
import { MINI_KEY, store } from "./storage";

export function bindUI(): void {
  // Exactly one is on; male is the default, so switching female off returns to it.
  $("#sexMale").addEventListener("click", () => setSex("male"));
  $("#sexFemale").addEventListener("click", () => setSex(currentSex === "female" ? "male" : "female"));
  $("#modeExplore").addEventListener("click", () => setMode("explore"));
  $("#modeQuiz").addEventListener("click", () => setMode("quiz"));
  $("#modeFilm").addEventListener("click", () => openFilms());
  for (const b of $$("[data-view]")) b.addEventListener("click", () => state.renderer.view(b.dataset.view as ViewName));
  $("#btnReset").addEventListener("click", resetAll);
  $("#btnBasic").addEventListener("click", () => {
    setXray(false);
    setFilm(false);
  });
  $("#btnXray").addEventListener("click", () => setXray(!state.renderer.xray));
  $("#btnFilm").addEventListener("click", () => setFilm(state.renderer.style !== "film"));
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

  for (const b of $$(".side-item")) b.addEventListener("click", () => openSidePage(b.dataset.tab!));
  $("#sideToggle").addEventListener("click", toggleSideMini);
  window.matchMedia("(max-width: 900px)").addEventListener("change", (e) => setSideMini(!e.matches && store.get(MINI_KEY) === "1", false));
  $("#tree").addEventListener("keydown", treeKey);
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
