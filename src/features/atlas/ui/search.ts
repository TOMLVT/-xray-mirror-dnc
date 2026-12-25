/** The search field. Beside the structure tree it cuts the tree down to what is found; elsewhere it lists the results. */

import { $, $$, el } from "../app/dom";
import { setMode } from "../app/modes";
import { catName, isNarrow, state, tr } from "../app/state";
import { addOrgan, board } from "../board/board";
import { select } from "../viewer/selection";
import { nameOf, otherName, viLabel } from "./names";
import { sideTab } from "./sidebar";
import { bestInTree, enterTree, filterTree } from "./tree";

let results: number[] = [];
let active = -1;

/** The tree is in view and shows what is found itself. */
const inTree = (): boolean => sideTab === "tree" && !isNarrow();
let timer = 0;

/** The field and the page beside it go together: after typing, and when another page is opened. */
export function syncSearch(): void {
  clearTimeout(timer);
  const input = $<HTMLInputElement>("#search");
  $("#searchClear").hidden = !input.value;
  if (!inTree()) return;
  $("#searchResults").hidden = true;
  input.setAttribute("aria-expanded", "false");
  filterTree(input.value.trim());
}

function clearSearch(): void {
  $<HTMLInputElement>("#search").value = "";
  renderResults();
  syncSearch();
}

function renderResults(): void {
  const ul = $("#searchResults");
  const input = $<HTMLInputElement>("#search");
  const q = input.value.trim();
  ul.textContent = "";
  if (!q || !state.atlas || inTree()) {
    ul.hidden = true;
    input.setAttribute("aria-expanded", "false");
    return;
  }
  results = state.atlas.search(q, 60);
  if (!results.length) ul.appendChild(el("li", { class: "none", text: tr("search.none") }));
  results.forEach((ci, i) => {
    // In Vietnamese: the Vietnamese name, the English one under it. In English: the Vietnamese name
    // under the English one only when the query matched just that (so it is clear why the row is there).
    const other = state.locale === "vi" ? otherName(ci) : !state.atlas!.matchesEnglish(ci, q) ? viLabel(ci) : "";
    const li = el("li", { role: "option", "aria-selected": i === active ? "true" : "false" }, [
      el("span", { class: "n", text: nameOf(ci) }),
      other ? el("span", { class: "v", text: other }) : null,
      el("span", { class: "c", text: catName(state.atlas!.categoryOf(ci)) }),
    ]);
    li.addEventListener("mousedown", (ev) => {
      ev.preventDefault();
      pickResult(i);
    });
    ul.appendChild(li);
  });
  ul.hidden = false;
  input.setAttribute("aria-expanded", "true");
}

function pickResult(i: number): void {
  const ci = results[i];
  if (ci === undefined) return;
  const input = $<HTMLInputElement>("#search");
  clearSearch();
  input.blur();
  if (state.mode !== "explore") setMode("explore");
  if (board.on || board.inBody) {
    addOrgan(state.atlas!.concepts[ci].id);
    return;
  }
  select(ci, { focus: true });
}

export function bindSearch(): void {
  const s = $<HTMLInputElement>("#search");
  s.addEventListener("input", () => {
    active = 0;
    renderResults();
    $("#searchClear").hidden = !s.value;
    clearTimeout(timer);
    timer = window.setTimeout(syncSearch, s.value ? 70 : 0); // not with every key of a quick typist
  });
  $("#searchClear").addEventListener("click", () => {
    clearSearch();
    s.focus();
  });
  s.addEventListener("keydown", (e) => {
    if (e.isComposing) return;
    if (inTree() && (e.key === "Enter" || e.key === "ArrowDown" || e.key === "ArrowUp")) {
      e.preventDefault();
      syncSearch();
      if (e.key === "ArrowDown") enterTree();
      else if (e.key === "Enter" && bestInTree() >= 0) {
        if (state.mode !== "explore") setMode("explore");
        if (board.on || board.inBody) addOrgan(state.atlas!.concepts[bestInTree()].id);
        else select(bestInTree(), { focus: true });
      }
      return;
    }
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      if (!results.length) return;
      active = (active + (e.key === "ArrowDown" ? 1 : -1) + results.length) % results.length;
      renderResults();
      $$("#searchResults li")[active]?.scrollIntoView({ block: "nearest" });
    } else if (e.key === "Enter") {
      e.preventDefault();
      pickResult(Math.max(0, active));
    } else if (e.key === "Escape") {
      clearSearch();
      s.blur();
    }
  });
  s.addEventListener("blur", () =>
    setTimeout(() => {
      $("#searchResults").hidden = true;
    }, 120),
  );
  s.addEventListener("focus", () => {
    if (s.value.trim()) renderResults();
  });
}
