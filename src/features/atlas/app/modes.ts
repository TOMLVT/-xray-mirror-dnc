/** Switching between Explore, Quiz, Clinical films and the model library. */

import { showInspector } from "../ui/inspector";
import { quiz, quizReset, quizXray } from "../ui/quiz";
import { closeDrawers, openDrawer } from "../ui/sidebar";
import { markTree } from "../ui/tree";
import { leaveCatalog } from "../viewer/catalogMode";
import { paintMark } from "../viewer/selection";
import { setXray } from "../viewer/viewStyle";
import { writeHash } from "./address";
import { $ } from "./dom";
import { saveSession } from "./sessionStore";
import { isNarrow, type Mode, state } from "./state";

export function setMode(m: Mode): void {
  if (state.mode === "film" && m !== "film") {
    state.films.close();
    delete $("#app").dataset.film;
  }
  if (state.mode === "catalog" && m !== "catalog") leaveCatalog();
  if (m !== "explore") state.split.close(false);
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
  } else if (m === "catalog") {
    state.selection = -1;
    state.renderer.selected.fill(0);
    markTree();
    closeDrawers();
  } else {
    paintMark();
    setXray(quiz.userXray);
  }
  showInspector();
  writeHash();
}

/** Clinical films: the list, or one film by its id. */
export function openFilms(id: string | null = null): void {
  if (!state.atlas) return;
  if (state.mode !== "film") {
    saveSession();
    if (state.mode === "quiz") quizXray(false);
    setMode("film");
  }
  state.films.open(id);
}
