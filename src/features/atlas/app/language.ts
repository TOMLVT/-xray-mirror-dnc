/** Interface language: fills in the page's texts and redraws what is written in it. */

import { loadSettings, saveSettings } from "@/services/settings";
import type { Locale } from "@/types/common.types";
import { paintInBody } from "../board/inBody";
import { renderShelf } from "../board/shelf";
import { hasKey } from "../i18n";
import { renderHome } from "../practice/home";
import { renderMarks } from "../practice/marks";
import { nameDocument, renderPracticePane } from "../practice/panel";
import { syncProps } from "../practice/props";
import { renderToolbar } from "../practice/workspace";
import { applyThemeLabel } from "../ui/appearance";
import { renderCommentsPanel } from "../ui/comments";
import { showInspector } from "../ui/inspector";
import { applyVisibility, buildLayers } from "../ui/layers";
import { quizAsk } from "../ui/quiz";
import { movePill } from "../ui/settingsDialog";
import { nameSidePage, nameSideToggle, sideTab } from "../ui/sidebar";
import { renderAtlasList, updateStatus } from "../ui/status";
import { rebuildTree } from "../ui/tree";
import { showPlaneView } from "../viewer/sections";
import { updateModeSwitches } from "../viewer/viewStyle";
import { $, $$ } from "./dom";
import { state, tr } from "./state";
import { storage } from "./storage";

export function applyI18n(): void {
  document.documentElement.lang = state.locale;
  if (state.renderer) {
    updateModeSwitches();
    showPlaneView();
    state.split?.refresh();
    state.split?.reframe();
  }
  document.title = `${tr("app.title")} · ${tr("app.sub")}`;
  for (const n of $$("[data-i18n]")) {
    const k = n.dataset.i18n!;
    if (hasKey(k)) n.textContent = tr(k);
  }
  for (const n of $$("[data-i18n-title]")) {
    const k = n.dataset.i18nTitle!;
    if (hasKey(k)) {
      n.title = tr(k);
      if (!n.textContent?.trim() || n.hasAttribute("aria-label")) n.setAttribute("aria-label", tr(k));
    }
  }
  for (const n of $$<HTMLInputElement>("[data-i18n-ph]")) {
    const k = n.dataset.i18nPh!;
    if (hasKey(k)) n.placeholder = tr(k);
  }
  for (const b of $$("[data-lang]")) b.classList.toggle("on", b.dataset.lang === state.locale);
  applyThemeLabel();
  if (state.films) {
    nameSidePage();
    nameSideToggle();
    nameDocument();
    renderToolbar();
    if (sideTab === "shelf") renderShelf();
    renderPracticePane();
    renderMarks();
    syncProps();
    renderCommentsPanel();
    paintInBody(false);
    renderHome();
  }
}

export function setLocale(next: Locale): void {
  if (next === state.locale) return;
  state.locale = next;
  state.settings = { ...loadSettings(storage), locale: state.locale };
  saveSettings(storage, state.settings);
  applyI18n();
  if ($<HTMLDialogElement>("#settingsDialog").open) movePill(true);
  if (!state.atlas) return;
  buildLayers();
  rebuildTree();
  applyVisibility();
  showInspector();
  updateStatus();
  if (state.mode === "quiz" && !$("#quizRun").hidden) quizAsk(true);
  if (state.mode === "film") state.films.refresh();
  if (state.mode === "catalog") state.catalog.refresh();
  if ($<HTMLDialogElement>("#settingsDialog").open) renderAtlasList();
}
