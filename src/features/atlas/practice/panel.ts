/** The practice page of the sidebar: places in the list of files, or the pages and layers of the open one. */

import { $, $$, cssColor, el } from "../app/dom";
import { catName, fmt, isNarrow, state, tr } from "../app/state";
import { inlineEdit } from "../ui/inlineEdit";
import { applyVisibility } from "../ui/layers";
import { type MenuAt, openMenu } from "../ui/menu";
import { board } from "../board/board";
import { boardLayers } from "../board/layers";
import { currentSex } from "../ui/sexSwitch";
import { closeDrawers, openSidePage } from "../ui/sidebar";
import {
  addPage,
  canStep,
  copyFile,
  copyPage,
  createFromView,
  deletePage,
  goHome,
  goToPage,
  openFile,
  redo,
  renameFile,
  renamePage,
  reorderPage,
  sexOf,
  starFiles,
  trashFiles,
  undo,
} from "./controller";
import { chooseNew } from "./create";
import { download, pickImport } from "./disk";
import { homeQuery, homeSection, openHomeSection, type Section, setHomeQuery } from "./home";
import { icon, type IconName } from "./icons";
import { editLabel, markPlace, markText, selectedMark, showMark } from "./marks";
import { activePage, type PracticePage } from "./model";
import { practiceStore } from "./store";

export function renderPracticePane(): void {
  const pane = $("#practicePane");
  if (pane.querySelector(".inline-edit")) return; // a name is being typed
  const search = document.activeElement?.id === "homeSearch" ? (document.activeElement as HTMLInputElement) : null;
  const caret = search?.selectionStart ?? 0;
  const top = pane.scrollTop;
  pane.textContent = "";
  if (state.file) fileParts(pane);
  else homeParts(pane);
  pane.scrollTop = top;
  if (search) {
    const again = $<HTMLInputElement>("#homeSearch");
    again.focus();
    again.setSelectionRange(caret, caret);
  }
}

// ---- the list of files ----

const PLACES: [Section, IconName][] = [["recent", "clock"], ["starred", "star"], ["templates", "book"], ["trash", "trash"]];

function homeParts(pane: HTMLElement): void {
  const input = el("input", { id: "homeSearch", type: "search", placeholder: tr("practice.search"), "aria-label": tr("practice.search"), autocomplete: "off" });
  input.value = homeQuery();
  input.addEventListener("input", () => setHomeQuery(input.value));
  pane.appendChild(el("div", { class: "field-search" }, [el("span", { html: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="6.5"/><path d="M16 16l4.5 4.5"/></svg>' }), input]));

  const nav = el("nav", { class: "home-nav", "aria-label": tr("practice.title") });
  for (const [id, ic] of PLACES) {
    const on = state.mode === "home" && homeSection() === id;
    const b = el("button", { type: "button", class: on ? "on" : "", html: icon(ic), onclick: () => openHomeSection(id) }, null);
    b.appendChild(el("span", { text: tr(`practice.${id}`) }));
    if (on) b.setAttribute("aria-current", "page");
    nav.appendChild(b);
  }
  // The rail of icons is put away on this page: this leads to the model without opening a file.
  const free = el("button", { type: "button", id: "homeFree", html: icon("body") }, null);
  free.appendChild(el("span", { text: tr("practice.free") }));
  free.addEventListener("click", () => {
    openSidePage("layers");
    if (isNarrow()) closeDrawers();
  });
  nav.append(el("hr"), free);
  pane.appendChild(nav);

  const files = practiceStore.all().filter((f) => !f.trashed);
  const card = el("button", { type: "button", class: "home-card" }, [
    el("span", {}, [el("b", { text: tr("practice.kept", { n: files.length }) }), el("small", { text: tr(practiceStore.lasting ? "practice.keptHere" : "practice.keptNot") })]),
    el("i", { html: icon("next") }),
  ]);
  card.addEventListener("click", () =>
    openMenu(card, [
      { label: tr("practice.backup"), disabled: !files.length, run: () => download(files, tr("practice.backupName")) },
      { label: tr("practice.import"), run: pickImport },
    ]),
  );
  pane.appendChild(card);

  const starred = files.filter((f) => f.starred).sort((a, b) => a.name.localeCompare(b.name, state.locale));
  if (starred.length) {
    const list = el("div", { class: "home-nav" });
    for (const f of starred) {
      const b = el("button", { type: "button", html: icon(sexOf(f) === "female" ? "female" : "male"), title: f.name, onclick: () => openFile(f.id) });
      b.appendChild(el("span", { text: f.name }));
      list.appendChild(b);
    }
    pane.append(el("h3", { class: "side-h", text: tr("practice.starred") }), list);
  }
  pane.appendChild(el("button", { type: "button", class: "btn primary home-new", html: icon("plus"), onclick: chooseNew }, null)).append(tr("practice.new"));
}

// ---- the open file ----

function fileParts(pane: HTMLElement): void {
  const f = state.file!;
  const add = el("button", { type: "button", class: "mini-btn", title: tr("practice.pageAdd"), "aria-label": tr("practice.pageAdd"), "aria-haspopup": "menu", html: icon("plus") });
  add.addEventListener("click", () =>
    openMenu(add, [
      { label: tr("create.pageModel"), run: () => addPage() },
      { label: tr("create.pageBoard"), run: () => addPage(true) },
    ]),
  );
  const list = el("ul", { class: "page-list", role: "listbox", "aria-label": tr("practice.pages") });
  for (const p of f.pages) list.appendChild(pageRow(p, p === activePage(f)));
  pane.append(el("div", { class: "side-h row" }, [el("span", { text: tr("practice.pages") }), add]), list, el("hr"));

  pane.appendChild(el("div", { class: "side-h row" }, el("span", { text: tr("tab.layers") })));
  if (board.data) {
    boardLayers(pane);
    return;
  }
  const layers = el("ul", { class: "file-layers" });
  const marks = activePage(f).marks;
  let n = 0;
  for (const m of marks) {
    const name = m.kind === "note" ? `${++n}. ${m.text}` : markText(m);
    const b = el("button", { type: "button", class: "layer-name", title: m.kind === "note" ? `${markPlace(m)}: ${m.text}` : name, html: icon(m.kind), onclick: () => showMark(m) });
    b.appendChild(el("span", { text: name }));
    if (m.kind === "label") b.addEventListener("dblclick", () => editLabel(m));
    layers.appendChild(el("li", { class: m.id === selectedMark() ? "sel" : "" }, b));
  }
  if (state.atlas) {
    for (const [k, cat] of Object.entries(state.atlas.categories)) {
      if (!state.atlas.catCount[k]) continue;
      const only = (): void => {
        for (const c of Object.keys(state.catOn)) state.catOn[c] = c === k;
        applyVisibility();
      };
      const sw = el("i", { class: "swatch" });
      sw.style.background = cssColor(cat.color);
      const name = el("button", { type: "button", class: "layer-name", title: tr("practice.layerHint") }, [sw, el("span", { text: catName(k) }), el("small", { text: fmt(state.atlas.catCount[k]) })]);
      name.addEventListener("click", () => toggleLayer(k));
      name.addEventListener("dblclick", only);
      const eye = el("button", { type: "button", class: "mini-btn eye", onclick: () => toggleLayer(k) });
      const li = el("li", { "data-layer": k }, [name, eye]);
      li.addEventListener("contextmenu", (e) => {
        e.preventDefault();
        openMenu({ x: e.clientX, y: e.clientY }, [
          { label: tr(state.catOn[k] === false ? "practice.show1" : "insp.hide"), run: () => toggleLayer(k) },
          { label: tr("layers.only"), run: only },
          {
            label: tr("practice.allLayers"),
            run: () => {
              for (const c of Object.keys(state.catOn)) state.catOn[c] = true;
              applyVisibility();
            },
          },
        ]);
      });
      layers.appendChild(li);
    }
  }
  pane.appendChild(layers);
  syncFileLayers();
}

function toggleLayer(k: string): void {
  state.catOn[k] = state.catOn[k] === false;
  applyVisibility();
}

/** The eyes of the layers, after what is shown has changed. */
export function syncFileLayers(): void {
  for (const li of $$("#practicePane [data-layer]")) {
    const on = state.catOn[li.dataset.layer!] !== false;
    li.classList.toggle("off", !on);
    const eye = li.querySelector<HTMLElement>(".eye")!;
    eye.innerHTML = icon(on ? "eye" : "eyeOff");
    eye.title = tr(on ? "insp.hide" : "practice.show1");
    eye.setAttribute("aria-label", `${eye.title}: ${li.querySelector("span")!.textContent}`);
    eye.setAttribute("aria-pressed", String(on));
  }
}

function pageRow(p: PracticePage, on: boolean): HTMLElement {
  const name = el("span", { text: p.name });
  const kind = el("i", { class: "page-ic", title: tr(p.board ? "create.board" : "create.model"), html: icon(p.board ? "board" : "body") });
  const li = el("li", { class: on ? "on" : "", role: "option", "aria-selected": String(on), tabindex: "0", draggable: "true", "data-page": p.id }, [kind, name]);
  const rename = (): void => inlineEdit(name, p.name, (text) => queueMicrotask(() => renamePage(p.id, text)));
  li.addEventListener("click", () => goToPage(p.id));
  // The first click lays the page out and draws the list anew, so the name is looked up again.
  li.addEventListener("dblclick", rename);
  li.addEventListener("keydown", (e) => {
    if (e.target !== li) return;
    if (e.key === "Enter" || e.key === " ") goToPage(p.id);
    else if (e.key === "F2") rename();
    else if (e.key === "ArrowDown" || e.key === "ArrowUp") ((e.key === "ArrowDown" ? li.nextElementSibling : li.previousElementSibling) as HTMLElement | null)?.focus();
    else return;
    e.preventDefault();
    e.stopPropagation();
  });
  li.addEventListener("contextmenu", (e) => {
    e.preventDefault();
    openMenu({ x: e.clientX, y: e.clientY }, [
      { label: tr("practice.rename"), keys: "F2", run: rename },
      { label: tr("practice.duplicate"), run: () => copyPage(p.id) },
      "-",
      { label: tr("practice.delete"), danger: true, disabled: state.file!.pages.length < 2, run: () => deletePage(p.id) },
    ]);
  });
  li.addEventListener("dragstart", (e) => {
    e.dataTransfer!.setData("text/x-page", p.id);
    e.dataTransfer!.effectAllowed = "move";
  });
  li.addEventListener("dragover", (e) => {
    if (!e.dataTransfer!.types.includes("text/x-page")) return;
    e.preventDefault();
    li.classList.add("drop");
  });
  li.addEventListener("dragleave", () => li.classList.remove("drop"));
  li.addEventListener("drop", (e) => {
    e.preventDefault();
    li.classList.remove("drop");
    reorderPage(e.dataTransfer!.getData("text/x-page"), p.id);
  });
  return li;
}

// ---- the name at the top ----

/** What is open, at the head of the sidebar: the file, or free exploring. */
export function nameDocument(): void {
  const f = state.file;
  const sex = tr((f ? sexOf(f) : currentSex) === "female" ? "practice.female" : "practice.male");
  const isHome = state.mode === "home";
  const baseName = isHome ? tr("practice.title") : f ? f.name : tr("practice.free");
  $("#docName").textContent = isHome ? baseName : `${baseName} - ${sex.toLowerCase()}`;
  const sub = $("#docSub");
  sub.textContent = isHome ? tr("app.title") : "";
  sub.hidden = !isHome;
  $("#chipName").textContent = f?.name ?? tr("practice.free");
  // In a file a bare icon like its neighbours; elsewhere a button that says what it makes.
  const share = $("#btnShare");
  share.className = f ? "icon-btn square" : "btn primary";
  share.setAttribute("aria-label", tr(f ? "practice.share" : "practice.keep"));
  share.querySelector("span")!.textContent = tr(f ? "practice.share" : "practice.keep");
  share.title = tr(f ? "practice.shareTitle" : "practice.keepTitle");
  document.title = f ? `${f.name} · ${tr("app.title")}` : `${tr("app.title")} · ${tr("app.sub")}`;
}

export function renameOpenFile(): void {
  const f = state.file;
  if (f) inlineEdit($("#docName"), f.name, (text) => renameFile(f.id, text), tr("practice.rename"));
}

export function documentMenu(at: MenuAt): void {
  const f = state.file;
  if (!f) {
    openMenu(at, [
      { label: tr("practice.keepTitle"), disabled: !state.atlas, run: createFromView },
      { label: tr("practice.new"), run: chooseNew },
      "-",
      { label: tr("practice.toList"), run: goHome },
    ]);
    return;
  }
  const can = canStep();
  openMenu(at, [
    { label: tr("practice.toList"), run: goHome },
    "-",
    { label: tr("practice.undo"), keys: "Ctrl+Z", disabled: !can.undo, run: undo },
    { label: tr("practice.redo"), keys: "Ctrl+Shift+Z", disabled: !can.redo, run: redo },
    "-",
    { label: tr("practice.rename"), run: renameOpenFile },
    {
      label: tr("practice.duplicate"),
      run: () => {
        const copy = copyFile(f.id);
        if (copy) openFile(copy.id);
      },
    },
    { label: tr(f.starred ? "practice.unstar" : "practice.star"), run: () => starFiles([f.id], !f.starred) },
    { label: tr("practice.download"), run: () => download([f], f.name) },
    "-",
    { label: tr("practice.toTrash"), danger: true, run: () => trashFiles([f.id], true) },
  ]);
}
