/** Switching between Explore, Quiz, Clinical films and the model library. */

import { resumeBoard, suspendBoard } from "../board/board";
import { nameDocument } from "../practice/panel";
import { renderHome } from "../practice/home";
import { setTool } from "../practice/tools";
import { setCommentsOpen } from "../ui/comments";
import { showInspector } from "../ui/inspector";
import { setInfoOpen } from "../ui/structureInfo";
import { quiz, quizReset, quizXray } from "../ui/quiz";
import { closeDrawers, openDrawer, showTab, sideTab } from "../ui/sidebar";
import { markTree } from "../ui/tree";
import { leaveCatalog } from "../viewer/catalogMode";
import { paintMark } from "../viewer/selection";
import { setXray } from "../viewer/viewStyle";
import { batchHash, writeHash } from "./address";
import { $ } from "./dom";
import { saveSession } from "./sessionStore";
import { isNarrow, type Mode, state } from "./state";

/** The page of the sidebar to go back to after the films. */
let tabBefore = "layers";

export function setMode(m: Mode): void {
  if (state.mode === "film" && m !== "film") {
    state.films.close();
    delete $("#app").dataset.film;
    if (sideTab === "films" && m !== "home") showTab(tabBefore);
  }
  if (state.mode === "home" && m !== "home") delete $("#app").dataset.home;
  if (state.mode === "catalog" && m !== "catalog") leaveCatalog();
  // The list of files only lies over the model; the other pages use it.
  if (m !== "explore" && m !== "home") state.split.close(false);
  if (m !== "explore") {
    setCommentsOpen(false);
    setInfoOpen(false);
    setTool("select");
    suspendBoard();
  }
  state.mode = m;
  for (const [id, own] of [["#modeExplore", "explore"], ["#modeQuiz", "quiz"], ["#modeFilm", "film"]] as const) {
    $(id).classList.toggle("on", m === own);
    $(id).setAttribute("aria-selected", String(m === own));
  }
  $("#hoverTip").hidden = true;
  if (m === "quiz") {
    state.selection = -1;
    markTree();
    quizReset();
    if (isNarrow()) openDrawer("right");
  } else if (m === "film") {
    state.selection = -1;
    state.renderer.selected.fill(0);
    markTree();
    closeDrawers();
    $("#app").dataset.film = "";
    tabBefore = sideTab;
    showTab("films");
  } else if (m === "catalog") {
    state.selection = -1;
    state.renderer.selected.fill(0);
    markTree();
    closeDrawers();
  } else if (m === "home") {
    closeDrawers();
    $("#app").dataset.home = "";
    renderHome();
  } else {
    paintMark();
    setXray(quiz.userXray);
    resumeBoard();
  }
  showInspector();
  nameDocument();
  writeHash();
}

/** Clinical films: the list, or one film by its id. */
export function openFilms(id: string | null = null): void {
  if (!state.atlas) return;
  batchHash(() => {
    if (state.mode !== "film") {
      saveSession();
      if (state.mode === "quiz") quizXray(false);
      setMode("film");
    }
    state.films.open(id);
  });
}
