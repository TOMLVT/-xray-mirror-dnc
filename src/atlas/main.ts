// Anatomy Atlas 3D: UI controller. Behaviour follows Open Anatomy Atlas (MIT,
// Cognition Lab SNU Chennai) and adds what X-Ray Mirror needs: Vietnamese /
// English UI, light and dark themes, a compact offline atlas, a radiograph
// film look, AI explanations, deep links and touch gestures.
import "./atlas.css";
import type { Locale } from "../core/types";
import { STORAGE_KEY, loadSettings, saveSettings } from "../core/settings";
import { at, categoryLabel, hasKey, type AtlasKey } from "./i18n";
import { ATLAS_SOURCES, DEFAULT_BY_SEX, DEFAULT_SOURCE, fetchAtlas, sourceById, type AtlasSource, type LoadedAtlas, type Sex } from "./loader";
import { mirrorEntry, mirrorNameVi } from "./mirrorLink";
import { Atlas, HIDDEN_BY_DEFAULT, elementColor, sectionPlane, shuffle, type Rgb, type TreeKind } from "./model";
import { edgeSides, type Edges, type Side } from "./orientation";
import { AtlasRenderer, type ViewName } from "./renderer";
import { packBits, parseSession, unpackBits, type AtlasSession, type SessionCamera, type SessionQuiz } from "./session";
import { viName } from "./vi";
import { FilmPlayer } from "./film/player";
import { CatalogView } from "./catalog/view";
import "./catalog/catalog.css";
import { planFor, type Plan } from "./split/plan";
import { ICONS as SPLIT_ICONS, SplitView, type Arrangement } from "./split/view";
import "./split/split.css";
import { ImageViewer } from "./imageViewer";
import "./imageViewer.css";
import { findReference, loadReference, moreText, referenceLinks, referenceText } from "./reference";

// ======================= DOM helpers =======================

const $ = <T extends HTMLElement = HTMLElement>(s: string): T => {
  const n = document.querySelector<T>(s);
  if (!n) throw new Error(`Missing element ${s}`);
  return n;
};
const $$ = <T extends HTMLElement = HTMLElement>(s: string): T[] => [...document.querySelectorAll<T>(s)];

type Attrs = Record<string, string | ((ev: Event) => void)>;
function el<K extends keyof HTMLElementTagNameMap>(tag: K, attrs: Attrs = {}, kids: (Node | null)[] | Node | null = []): HTMLElementTagNameMap[K] {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (typeof v === "function") n.addEventListener(k.slice(2), v);
    else if (k === "class") n.className = v;
    else if (k === "text") n.textContent = v;
    else if (k === "html") n.innerHTML = v;
    else n.setAttribute(k, v);
  }
  for (const c of ([] as (Node | null)[]).concat(kids)) if (c) n.appendChild(c);
  return n;
}
const cssColor = (rgb: Rgb): string => `rgb(${rgb.map((v) => Math.round(v * 255)).join(",")})`;

const storage: Storage | null = (() => {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
})();
const store = {
  get: (k: string): string | null => {
    try {
      return storage?.getItem(k) ?? null;
    } catch {
      return null;
    }
  },
  set: (k: string, v: string): void => {
    try {
      storage?.setItem(k, v);
    } catch {
      /* storage blocked */
    }
  },
};

/** This tab only, but kept across reloads. */
const tabStore = {
  get: (k: string): string | null => {
    try {
      return window.sessionStorage.getItem(k);
    } catch {
      return null;
    }
  },
  set: (k: string, v: string): void => {
    try {
      window.sessionStorage.setItem(k, v);
    } catch {
      /* storage blocked or full */
    }
  },
};

// ======================= state =======================

const SOURCE_KEY = "xr_atlas_source";
/** The last atlas shown for each sex, so switching back returns to it. */
const SEX_SOURCE_KEY = "xr_atlas_source_";
/** What was being looked at, per atlas (see session.ts). */
const SESSION_KEY = "xr_atlas_session_";
const AI_KEY = "xr_atlas_ai";
const THEME_KEY = "xr_atlas_theme";
const BEST_KEY = "xr_atlas_quiz_best";
const VIEW_KEY = "xr_atlas_view2"; // "2": Basic became the default; earlier saved views start over
const ARRANGE_KEY = "xr_atlas_layers"; // how the layers of a structure are laid out
const LAYER_LIST_KEY = "xr_atlas_layer_list"; // "shut": the list of layers in the panel stays folded
const INSP_KEY = "xr_atlas_insp_w";
const SIDE_KEY = "xr_atlas_side_w";
const MINI_KEY = "xr_atlas_side_mini";
/** The sidebar page that is open, for a reload of this tab; atlas.html reads it (and MINI_KEY) before first paint. */
const PAGE_KEY = "xr_atlas_side_page";
/** First visit: X-ray on, solid (not film) colours. The user's later choice is remembered. */
const DEFAULT_VIEW = { xray: false, film: false };

type Mode = "explore" | "quiz" | "film" | "catalog";

let settings = loadSettings(storage);
// The atlas opens in Vietnamese unless the user has already chosen a language (here or in the mirror).
let locale: Locale = storage?.getItem(STORAGE_KEY) ? settings.locale : "vi";
let renderer: AtlasRenderer;
let atlas: Atlas | null = null;
let loaded: LoadedAtlas | null = null;
let catOn: Record<string, boolean> = {};
let userHidden = new Uint8Array(0);
let selection = -1;
/** What was visible before "Isolate", so the same button can bring it back. */
let isolateSnap: { hidden: Uint8Array; cat: Record<string, boolean> } | null = null;
/** The structure "Isolate" left on screen, and whether its layers were put back together by hand. */
let isolated = -1;
let splitDismissed = false;
let split: SplitView;
/** The camera is framed on the selection, so "Focus" now zooms back out. */
let focused = false;
let treeKind: TreeKind = "partof";
let mode: Mode = "explore";
let films: FilmPlayer;
let catalog: CatalogView;
let loadToken = 0;
const treeRows = new Map<number, HTMLElement[]>();
const fmt = (n: number): string => n.toLocaleString(locale === "vi" ? "vi-VN" : "en-US");
const tr = (key: AtlasKey, vars?: Record<string, string | number>): string => at(locale, key, vars);
const catName = (k: string): string => categoryLabel(locale, k, atlas?.categories[k]?.label ?? k);
const isNarrow = (): boolean => window.matchMedia("(max-width: 900px)").matches;

// ======================= i18n & theme =======================

function applyI18n(): void {
  document.documentElement.lang = locale;
  if (renderer) {
    updateModeSwitches();
    showPlaneView();
    split?.refresh();
    split?.reframe();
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
  for (const b of $$("[data-lang]")) b.classList.toggle("on", b.dataset.lang === locale);
  applyThemeLabel();
  if (films) {
    nameSidePage();
    nameSideToggle();
  }
}

function setLocale(next: Locale): void {
  if (next === locale) return;
  locale = next;
  settings = { ...loadSettings(storage), locale };
  saveSettings(storage, settings);
  applyI18n();
  if ($<HTMLDialogElement>("#settingsDialog").open) movePill(true);
  if (!atlas) return;
  buildLayers();
  rebuildTree();
  applyVisibility();
  showInspector();
  updateStatus();
  if (mode === "quiz" && !$("#quizRun").hidden) quizAsk(true);
  if (mode === "film") films.refresh();
  if (mode === "catalog") catalog.refresh();
  if ($<HTMLDialogElement>("#settingsDialog").open) renderAtlasList();
}

type ThemePref = "light" | "dark" | "auto";
const darkQuery = window.matchMedia("(prefers-color-scheme: dark)");
/** What the user chose: a fixed look, or "auto" to follow the operating system. */
let themePref: ThemePref = ((): ThemePref => {
  const v = store.get(THEME_KEY);
  return v === "dark" || v === "auto" ? v : "light";
})();
const resolveTheme = (p: ThemePref): "light" | "dark" => (p === "auto" ? (darkQuery.matches ? "dark" : "light") : p);

function setThemePref(p: ThemePref): void {
  themePref = p;
  store.set(THEME_KEY, p);
  applyTheme(resolveTheme(p));
}

function currentTheme(): "light" | "dark" {
  return document.documentElement.dataset.theme === "light" ? "light" : "dark";
}
function applyThemeLabel(): void {
  const label = tr(currentTheme() === "dark" ? "theme.toLight" : "theme.toDark");
  $("#themeToggle").title = label;
  $("#themeToggle").setAttribute("aria-label", label);
}
function applyTheme(theme: "light" | "dark"): void {
  document.documentElement.dataset.theme = theme;
  document.querySelector<HTMLMetaElement>('meta[name="theme-color"]')!.content = theme === "dark" ? "#1e252e" : "#eef2f6";
  if (renderer) {
    renderer.background = theme === "dark" ? [0.118, 0.145, 0.18] : [0.905, 0.925, 0.945];
    renderer.requestRender();
  }
  split?.repaint();
  applyThemeLabel();
  markThemeButtons();
  applyAccent(); // each accent has a tone per theme
}

// ======================= loading =======================

function showLoading(text: string, frac: number | null): void {
  $("#loading").hidden = false;
  $("#loadingText").textContent = text;
  $("#loadingBar").style.width = frac == null ? "0%" : `${Math.round(frac * 100)}%`;
}

function hashParams(): URLSearchParams {
  return new URLSearchParams(location.hash.replace(/^#/, ""));
}

function writeHash(): void {
  if (!atlas || !loaded) return;
  if (pendingCatalog !== null) return; // the page the address names is still to be opened
  const p = new URLSearchParams();
  if (loaded.source.id !== DEFAULT_SOURCE) p.set("atlas", loaded.source.id);
  if (mode === "explore" && split.open) {
    // A link to a structure taken apart: "all" of its layers, or the number of one.
    p.set("s", atlas.concepts[split.plan!.ci].id);
    p.set("layers", split.active < 0 ? "all" : String(split.active + 1));
  } else if (selection >= 0 && mode === "explore") p.set("s", atlas.concepts[selection].id);
  if (mode === "film") p.set("film", films.caseId ?? "");
  if (mode === "catalog") p.set("catalog", catalog.address);
  const h = p.toString();
  history.replaceState(null, "", h ? `#${h}` : location.pathname + location.search);
}

function pickSource(): AtlasSource {
  const p = hashParams();
  // Links leave the default atlas out, so a structure without an atlas belongs to that one.
  const linked = p.get("atlas") ?? (p.get("s") ? DEFAULT_SOURCE : null);
  return sourceById(linked) ?? sourceById(tabStore.get(SOURCE_KEY)) ?? sourceById(store.get(SOURCE_KEY)) ?? sourceById(DEFAULT_SOURCE)!;
}

async function loadSource(source: AtlasSource): Promise<void> {
  saveSession(); // the atlas being left keeps its latest view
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
  split.close(false);
  isolated = -1;
  if (mode === "quiz") quizReset();
  const film = p.get("film") ?? (mode === "film" ? films.caseId : null);
  const inFilm = film !== null || mode === "film";
  // The catalogue does not depend on the atlas: it steps aside while the new one is put in place.
  const inCatalog = !inFilm && (mode === "catalog" || pendingCatalog !== null);
  const catalogAt = pendingCatalog;
  if (mode === "film") setMode("explore");
  else if (mode === "catalog") leaveCatalog(true);
  loaded = data;
  atlas = new Atlas(data.index);
  atlas.glossary = data.glossary;
  // The mirror's hand-written Vietnamese names are better than built ones: search by them too.
  atlas.concepts.forEach((c, ci) => {
    const m = mirrorEntry(c.name);
    if (m) atlas!.addAliases(ci, [m.name.vi]);
  });
  renderer.setAtlas(atlas.elements, atlas.index.bbox, data.geometry);
  userHidden = new Uint8Array(atlas.elements.length);
  isolateSnap = null;
  focused = false;
  catOn = {};
  for (const k of Object.keys(atlas.categories)) catOn[k] = !HIDDEN_BY_DEFAULT.has(k);
  for (let i = 0; i < atlas.elements.length; i++) renderer.setColor(i, elementColor(atlas, i));
  selection = -1;
  renderer.selected.fill(0);
  $("#mirrorToggleRow").hidden = !atlas.elements.some((e) => e.m);
  $<HTMLInputElement>("#mirrorToggle").checked = true;
  buildLayers();
  buildTree();
  applyVisibility();
  setPlane("none");
  updateStatus();
  $("#loading").hidden = true;

  // Deep links: #s=FMA12345 selects a structure, #q=femur searches for one.
  const sid = p.get("s");
  const q = p.get("q");
  let target = sid ? atlas.findById(sid) : -1;
  if (target < 0 && q) target = atlas.search(q, 1)[0] ?? -1;
  // After a reload the address names the structure that was selected: carry on from there. A link to
  // another structure opens that one instead.
  const last = readSession();
  const layers = p.get("layers");
  if (last && (target < 0 || atlas.concepts[target].id === (last.layers != null ? last.isolated : last.sel))) restoreSession(last);
  else if (target >= 0) select(target, { focus: true });
  else showInspector();
  if (layers && target >= 0 && !inFilm && mode === "explore" && !split.open) openSplit(target, Number(layers) - 1);
  else if (layers && target >= 0 && split.open && split.plan!.ci === target) split.show((Number(layers) || 0) - 1); // the address knows better which layer
  pendingCatalog = null;
  if (inFilm) openFilms(film);
  else if (inCatalog) openCatalog(catalogAt || null);
  writeHash();
}

// ======================= session: carry on after a reload =======================

const sessionStamp = (): string => `${atlas!.elements.length}/${atlas!.concepts.length}/${atlas!.index.version}`;
let sessionTimer = 0;
/** Scroll position to return to once the description and its picture have loaded. */
let pendingScroll: number | null = null;

function settleScroll(): void {
  if (pendingScroll !== null) $("#inspector").scrollTop = pendingScroll;
}

function readSession(): AtlasSession | null {
  const key = SESSION_KEY + loaded!.source.id;
  const read = (raw: string | null): AtlasSession | null => parseSession(raw, sessionStamp(), atlas!.elements.length, atlas!.concepts.length);
  return read(tabStore.get(key)) ?? read(store.get(key));
}

/** Save soon; many small changes (turning the body) become one write. */
function touchSession(): void {
  clearTimeout(sessionTimer);
  sessionTimer = window.setTimeout(saveSession, 400);
}

function saveSession(): void {
  clearTimeout(sessionTimer);
  // A film moves the camera and hides layers for its own ends: keep what was saved before it.
  if (!atlas || !loaded || mode === "film" || mode === "catalog") return;
  // With the layers laid out the camera is theirs: keep the way of looking, and frame them anew.
  const { yaw, pitch, dist, target } = split.open ? { ...splitCamera, ...splitLook() } : renderer.goal;
  const scroll: Record<string, number> = { inspector: pendingScroll ?? $("#inspector").scrollTop };
  const tab = sideTab;
  // Only the open pane has a scroll position; hidden ones read as 0.
  scroll[tab] = $(`.pane[data-pane="${tab}"]`).scrollTop;
  const s: AtlasSession = {
    v: 1,
    stamp: sessionStamp(),
    sel: selection >= 0 ? atlas.concepts[selection].id : null,
    focused,
    cat: catOn,
    hidden: packBits(userHidden),
    before: isolateSnap && { cat: isolateSnap.cat, hidden: packBits(isolateSnap.hidden) },
    isolated: isolateSnap && isolated >= 0 ? atlas.concepts[isolated].id : null,
    layers: split.open ? split.active : null,
    mirrored: $<HTMLInputElement>("#mirrorToggle").checked,
    camera: { yaw, pitch, dist, target },
    plane: { kind: planeKind(), pos: Number($<HTMLInputElement>("#planePos").value), flip: $<HTMLInputElement>("#planeFlip").checked },
    tab,
    tree: treeKind,
    open: openNodes(),
    scroll,
    mode,
    quiz: mode === "quiz" ? quizState() : null,
  };
  const raw = JSON.stringify(s);
  tabStore.set(SESSION_KEY + loaded.source.id, raw);
  store.set(SESSION_KEY + loaded.source.id, raw);
}

function restoreSession(s: AtlasSession): void {
  const a = atlas!;
  // Switching atlas in the middle of a quiz stays in the quiz, starting over.
  const inQuiz = mode === "quiz";
  if (!inQuiz) {
    // A page that is open stays, also when the other body is loaded from it.
    if (!$("#sidebar").classList.contains("in-page")) showTab(s.tab);
    if (treeKind !== s.tree) setTreeKind(s.tree);
    const ci = s.sel ? a.findById(s.sel) : -1;
    if (ci >= 0) select(ci);
    else showInspector();
    reopenNodes(new Set(s.open));
  } else showInspector();
  for (const k of Object.keys(catOn)) catOn[k] = s.cat[k] ?? catOn[k];
  userHidden = unpackBits(s.hidden, a.elements.length);
  if (s.before) isolateSnap = { cat: { ...catOn, ...s.before.cat }, hidden: unpackBits(s.before.hidden, a.elements.length) };
  isolated = isolateSnap && s.isolated ? a.findById(s.isolated) : -1;
  if (!inQuiz) paintMark();
  $<HTMLInputElement>("#mirrorToggle").checked = s.mirrored;
  applyVisibility();
  setPlane(s.plane.kind);
  if (s.plane.kind !== "none") {
    $<HTMLInputElement>("#planePos").value = String(s.plane.pos);
    $<HTMLInputElement>("#planeFlip").checked = s.plane.flip;
    updatePlane();
  }
  if (!inQuiz && s.mode === "quiz") {
    setMode("quiz");
    if (s.quiz) restoreQuiz(s.quiz);
  }
  focused = s.focused && selection >= 0;
  if (selection >= 0) updateActions();
  // Last: the steps above may have started camera moves of their own.
  renderer.jump(s.camera);
  splitDismissed = s.layers == null; // it was together when the page was left
  if (!inQuiz && s.mode === "explore" && s.layers != null && isolated >= 0) openSplit(isolated, s.layers);
  updateSplitHint();
  const pane = $(".pane:not([hidden])");
  pane.scrollTop = s.scroll[pane.dataset.pane!] ?? 0;
  pendingScroll = s.scroll.inspector ?? 0;
  settleScroll();
  window.setTimeout(() => (pendingScroll = null), 8000);
}

function bindSession(): void {
  // Leaving, reloading, or a phone putting the page away: save now rather than soon.
  window.addEventListener("pagehide", saveSession);
  document.addEventListener("visibilitychange", () => document.visibilityState === "hidden" && saveSession());
  for (const ev of ["click", "change", "scroll", "keyup"]) document.addEventListener(ev, touchSession, { capture: true, passive: true });
  // Once the user scrolls the panel themselves, leave it where they put it.
  for (const ev of ["wheel", "pointerdown", "keydown", "touchstart"]) {
    $("#inspector").addEventListener(ev, () => (pendingScroll = null), { capture: true, passive: true });
  }
}

// ======================= visibility =======================

function applyVisibility(): void {
  if (!atlas) return;
  if (mode === "catalog") {
    paintCatalogModel(false);
    return;
  }
  const v = renderer.visible;
  let hidden = 0;
  const mirrorsOn = $<HTMLInputElement>("#mirrorToggle").checked;
  atlas.elements.forEach((e, i) => {
    const on = catOn[e.t] !== false && (mirrorsOn || !e.m);
    v[i] = on && !userHidden[i] && !split.hides(i) ? 1 : 0;
    if (on && userHidden[i]) hidden++;
  });
  updateSlideRange();
  renderer.requestRender();
  // The layers footer only appears when it has something to say: hidden structures or the mirrored-copies switch.
  $("#hiddenNote").textContent = hidden ? tr("layers.hidden", { n: fmt(hidden) }) : "";
  $("#hiddenNote").hidden = !hidden;
  $("#btnShowHidden").hidden = !hidden;
  $(".pane-foot").hidden = !hidden && $("#mirrorToggleRow").hidden;
  refreshEyes();
  for (const cb of $$<HTMLInputElement>("#layerList input")) cb.checked = catOn[cb.dataset.cat!] !== false;
}

function ensureVisible(els: Iterable<number>): void {
  if (!atlas) return;
  for (const e of els) {
    userHidden[e] = 0;
    catOn[atlas.elements[e].t] = true;
  }
}

function buildLayers(): void {
  if (!atlas) return;
  const list = $("#layerList");
  list.textContent = "";
  for (const [k, cat] of Object.entries(atlas.categories)) {
    const n = atlas.catCount[k] ?? 0;
    if (!n) continue;
    const id = `layer-${k}`;
    const cb = el("input", { type: "checkbox", class: "toggle", id, "data-cat": k });
    cb.checked = catOn[k] !== false;
    cb.addEventListener("change", () => {
      catOn[k] = cb.checked;
      applyVisibility();
    });
    const solo = el("button", {
      type: "button",
      class: "solo",
      text: tr("layers.only"),
      title: tr("layers.onlyTitle", { name: catName(k).toLowerCase() }),
      onclick: () => {
        for (const c of Object.keys(catOn)) catOn[c] = c === k;
        applyVisibility();
      },
    });
    const sw = el("span", { class: "swatch" });
    sw.style.background = cssColor(cat.color);
    list.appendChild(
      el("li", {}, [cb, el("label", { for: id, class: "name" }, [sw, document.createTextNode(catName(k))]), el("span", { class: "count", text: fmt(n) }), solo]),
    );
  }
}

// ======================= tree =======================

const CHEVRON = '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M6 4l4 4-4 4"/></svg>';

function buildTree(): void {
  if (!atlas) return;
  const ul = $("#tree");
  ul.textContent = "";
  treeRows.clear();
  const roots = atlas.roots(treeKind);
  for (const r of roots) ul.appendChild(treeNode(r, 0));
  if (roots.length <= 2) for (const li of ul.querySelectorAll<HTMLElement>(":scope > li")) expandNode(li);
  markTree();
  const first = ul.querySelector<HTMLElement>(".row");
  if (first && !ul.querySelector('.row[tabindex="0"]')) first.tabIndex = 0;
}

/** Rebuild the tree in the new language, keeping the branches that were open. */
function rebuildTree(): void {
  const open = new Set(openNodes());
  const pane = $("#tree").closest<HTMLElement>(".pane");
  const scroll = pane?.scrollTop ?? 0;
  buildTree();
  reopenNodes(open);
  if (pane) pane.scrollTop = scroll;
}

const openNodes = (): number[] => $$("#tree li[aria-expanded=true]").map((li) => Number(li.dataset.ci));

function reopenNodes(open: Set<number>): void {
  const reopen = (scope: HTMLElement): void => {
    for (const li of scope.querySelectorAll<HTMLElement>(":scope > li")) {
      if (!open.has(Number(li.dataset.ci))) continue;
      expandNode(li);
      reopen(li.querySelector<HTMLElement>(":scope > ul")!);
    }
  };
  reopen($("#tree"));
  markTree();
}

function treeNode(ci: number, depth: number): HTMLElement {
  const a = atlas!;
  const c = a.concepts[ci];
  const kids = a.children(ci, treeKind);
  const name = nameOf(ci);
  const other = otherName(ci);
  const li = el("li", { "data-ci": String(ci), "data-d": String(depth) });
  const caret = el("span", { class: `caret${kids.length ? "" : " leaf"}`, html: kids.length ? CHEVRON : "", "aria-hidden": "true" });
  const cat = a.categoryOf(ci);
  const dot = el("span", { class: `dot${kids.length ? " group" : ""}`, title: catName(cat), "aria-hidden": "true" });
  dot.style.setProperty("--c", cssColor(a.categories[cat]?.color ?? [0.8, 0.5, 0.52]));
  const label = el("span", { class: "label" }, [
    el("span", { class: "nm", text: name }),
    other ? el("span", { class: "alt", text: other }) : null,
  ]);
  const n = c.el.length;
  const cnt = el("span", { class: "cnt", text: n > 1 ? fmt(n) : "", title: n > 1 ? tr("tree.parts", { n: fmt(n) }) : "" });
  // The row is the tree item: one tab stop, arrows move between rows, "h" shows or hides.
  const row = el("div", { class: "row", role: "treeitem", tabindex: "-1", "aria-level": String(depth + 1), "aria-label": name, title: other ? `${name} · ${other}` : name },
    [caret, dot, label, cnt]);
  row.style.setProperty("--d", String(depth));
  li.appendChild(row);
  if (kids.length) row.setAttribute("aria-expanded", "false");
  li.setAttribute("aria-expanded", "false");
  caret.addEventListener("click", (ev) => {
    ev.stopPropagation();
    toggleNode(li);
  });
  row.addEventListener("click", () => {
    focusRow(row);
    select(ci, { focus: true, reveal: false });
    if (isNarrow()) closeDrawers();
  });
  row.addEventListener("dblclick", () => kids.length && toggleNode(li));
  if (!treeRows.has(ci)) treeRows.set(ci, []);
  treeRows.get(ci)!.push(row);
  updateRowVisibility(ci, row);
  return li;
}

function toggleNode(li: HTMLElement): void {
  if (li.getAttribute("aria-expanded") === "true") collapseNode(li);
  else expandNode(li);
}

function expandNode(li: HTMLElement): void {
  const ci = Number(li.dataset.ci);
  const kids = atlas!.children(ci, treeKind);
  if (!kids.length) return;
  if (!li.querySelector(":scope > ul")) {
    const depth = Number(li.dataset.d) + 1;
    const ul = el("ul", { role: "group" });
    ul.style.setProperty("--d", String(depth));
    for (const k of kids) ul.appendChild(treeNode(k, depth));
    li.appendChild(ul);
    markTree();
  }
  li.querySelector<HTMLElement>(":scope > ul")!.hidden = false;
  li.setAttribute("aria-expanded", "true");
  li.querySelector(":scope > .row")!.setAttribute("aria-expanded", "true");
}

function collapseNode(li: HTMLElement): void {
  const ul = li.querySelector<HTMLElement>(":scope > ul");
  if (!ul) return;
  ul.hidden = true;
  li.setAttribute("aria-expanded", "false");
  li.querySelector(":scope > .row")!.setAttribute("aria-expanded", "false");
  // Keep the keyboard focus visible when it was inside the branch just closed.
  if (ul.contains(document.activeElement)) focusRow(li.querySelector<HTMLElement>(":scope > .row")!);
}

function focusRow(row: HTMLElement): void {
  for (const r of $$('#tree .row[tabindex="0"]')) r.tabIndex = -1;
  row.tabIndex = 0;
  row.focus({ preventScroll: true });
  row.scrollIntoView({ block: "nearest" });
}

/** Rows the user can see now, top to bottom (rows inside closed branches left out). */
function visibleRows(): HTMLElement[] {
  return $$("#tree .row").filter((r) => !r.closest("ul[hidden]"));
}

function treeKey(ev: KeyboardEvent): void {
  const row = (ev.target as HTMLElement).closest<HTMLElement>(".row");
  if (!row || !atlas) return;
  const li = row.parentElement!;
  const ci = Number(li.dataset.ci);
  const rows = visibleRows();
  const i = rows.indexOf(row);
  const open = li.getAttribute("aria-expanded") === "true";
  const hasKids = row.hasAttribute("aria-expanded");
  const go = (r: HTMLElement | undefined): void => {
    if (r) focusRow(r);
  };
  switch (ev.key) {
    case "ArrowDown": go(rows[i + 1]); break;
    case "ArrowUp": go(rows[i - 1]); break;
    case "Home": go(rows[0]); break;
    case "End": go(rows[rows.length - 1]); break;
    case "ArrowRight":
      if (hasKids && !open) expandNode(li);
      else if (hasKids) go(li.querySelector<HTMLElement>(":scope > ul > li > .row") ?? undefined);
      break;
    case "ArrowLeft":
      if (open) collapseNode(li);
      else go(li.parentElement?.closest("li")?.querySelector<HTMLElement>(":scope > .row") ?? undefined);
      break;
    case "Enter":
    case " ":
      select(ci, { focus: true, reveal: false });
      break;
    case "h":
    case "H":
      toggleConcept(ci);
      break;
    default:
      return;
  }
  ev.preventDefault();
}

/** Rows of hidden structures are drawn faded. */
function updateRowVisibility(ci: number, row: HTMLElement): void {
  const els = atlas!.concepts[ci].el;
  row.classList.toggle("dim", els.length > 0 && !els.some((e) => renderer.visible[e]));
}

function refreshEyes(): void {
  for (const [ci, rows] of treeRows) for (const r of rows) updateRowVisibility(ci, r);
}

function toggleConcept(ci: number): void {
  const els = atlas!.concepts[ci].el;
  if (els.some((e) => renderer.visible[e])) for (const e of els) userHidden[e] = 1;
  else ensureVisible(els);
  applyVisibility();
}

/** Highlight the selected row, and the guide lines of the branches that lead to it. */
function markTree(): void {
  for (const r of $$("#tree .row.sel")) {
    r.classList.remove("sel");
    r.removeAttribute("aria-selected");
  }
  for (const li of $$("#tree li.trail")) li.classList.remove("trail");
  for (const r of treeRows.get(selection) ?? []) {
    r.classList.add("sel");
    r.setAttribute("aria-selected", "true");
    for (let li = r.parentElement?.parentElement?.closest("li"); li; li = li.parentElement?.closest("li")) li.classList.add("trail");
  }
}

function revealInTree(ci: number): void {
  const path = atlas!.breadcrumb(ci, treeKind);
  let scope: HTMLElement = $("#tree");
  let last: HTMLElement | null = null;
  for (const p of path) {
    const li = scope.querySelector<HTMLElement>(`:scope > li[data-ci="${p}"]`);
    if (!li) break;
    last = li;
    if (p !== ci && atlas!.children(p, treeKind).length) {
      expandNode(li);
      scope = li.querySelector<HTMLElement>(":scope > ul")!;
    }
  }
  markTree();
  if (last && !$('[data-pane="tree"]').hidden) {
    const row = last.querySelector<HTMLElement>(":scope > .row")!;
    for (const r of $$('#tree .row[tabindex="0"]')) r.tabIndex = -1;
    row.tabIndex = 0;
    row.scrollIntoView({ block: "nearest" });
  }
}

// ======================= selection & inspector =======================

function select(ci: number, { focus = false, reveal = true }: { focus?: boolean; reveal?: boolean } = {}): void {
  if (!atlas) return;
  if (ci == null || ci < 0) {
    clearSelection();
    return;
  }
  selection = ci;
  unmarked = false;
  focused = false;
  pendingScroll = null;
  $("#hoverTip").hidden = true;
  const els = atlas.concepts[ci].el;
  if (els.some((e) => !renderer.visible[e])) {
    ensureVisible(els);
    applyVisibility();
  }
  // A structure from outside the layers on screen: put them back together to show it.
  if (split.open && !els.every((e) => split.holds(e))) {
    split.close(false);
    endIsolation();
  } else if (!split.open && isolated >= 0 && !els.every((e) => atlas!.concepts[isolated].el.includes(e))) isolated = -1;
  paintMark();
  showInspector();
  if (reveal) revealInTree(ci);
  else markTree();
  if (focus) focusSelection();
  writeHash();
}

/** The user has taken the blue mark off by pressing beside it; it stays off until something is picked. */
let unmarked = false;

/**
 * Mark the selected structure in blue, so it stands out among the others. On its own (isolated, or laid out in layers)
 * there is nothing to tell it from, and it shows its own colours; a part picked from it is marked again.
 */
function paintMark(): void {
  const alone = (isolated >= 0 && selection === isolated) || (split.open && split.plan!.ci === selection);
  renderer.selected.fill(0);
  if (mode === "explore" && selection >= 0 && !unmarked && !alone) for (const e of atlas!.concepts[selection].el) renderer.selected[e] = 1;
  renderer.requestRender();
}

/** Back to the isolated structure as a whole, in its own colours. */
function unmark(): void {
  if (isolated >= 0) {
    if (selection !== isolated) select(isolated);
    return;
  }
  unmarked = true;
  paintMark();
}

function clearSelection(): void {
  split.close(false);
  selection = -1;
  renderer.selected.fill(0);
  renderer.requestRender();
  markTree();
  showInspector();
  writeHash();
}

function frameWithContext(els: number[], k = 1): void {
  const a = atlas!;
  const b = a.bbox(els);
  if (!b) return;
  const c = [(b[0] + b[3]) / 2, (b[1] + b[4]) / 2, (b[2] + b[5]) / 2];
  const sb = a.index.bbox;
  const minR = Math.max(sb[4] - sb[1], 0.1) * 0.07;
  const r = Math.max(minR, (Math.hypot(b[3] - b[0], b[4] - b[1], b[5] - b[2]) / 2) * k);
  renderer.frame([c[0] - r, c[1] - r, c[2] - r, c[0] + r, c[1] + r, c[2] + r]);
}

/** Box around what is currently shown (the whole body when nothing is hidden). */
function visibleBox(): number[] | null {
  if (!atlas) return null;
  const shown: number[] = [];
  for (let i = 0; i < atlas.elements.length; i++) if (renderer.visible[i]) shown.push(i);
  return shown.length && shown.length < atlas.elements.length ? atlas.bbox(shown) : atlas.index.bbox;
}

function focusSelection(): void {
  if (!atlas) return;
  if (split.open) {
    split.reframe();
    return;
  }
  const els = selection >= 0 ? atlas.concepts[selection].el.filter((e) => renderer.visible[e]) : [];
  if (!els.length) {
    renderer.frame(visibleBox(), true, true);
    return;
  }
  frameWithContext(els, 1.4);
  focused = true;
  updateActions();
}

/** "Focus" toggles: zoom to the selection, then back out to the whole body. */
function toggleFocus(): void {
  if (!atlas) return;
  if (!focused || selection < 0) {
    focusSelection();
    return;
  }
  // "Whole body" means everything again: if Isolate hid the rest, bring it back as "Show all" does.
  if (isolateSnap) {
    restoreIsolation();
    return;
  }
  focused = false;
  renderer.frame(visibleBox(), true, true);
  updateActions();
}

const ICON = {
  focus: '<circle cx="12" cy="12" r="7"/><circle cx="12" cy="12" r="2"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3"/>',
  zoomOut: '<path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/><path d="M9 12h6"/>',
  isolate: '<rect x="8" y="8" width="8" height="8" rx="1.5"/><path d="M3 7V3h4M21 7V3h-4M3 17v4h4M21 17v4h-4"/>',
  showAll: '<path d="M2.5 12S6 5 12 5s9.5 7 9.5 7-3.5 7-9.5 7-9.5-7-9.5-7z"/><circle cx="12" cy="12" r="3"/>',
};

/** Labels, icons and pressed state of the inspector's Focus / Isolate / Take apart buttons. */
function updateActions(): void {
  const set = (id: string, on: boolean, icon: string, label: AtlasKey, title: AtlasKey): void => {
    const b = $(id);
    b.classList.toggle("on", on);
    b.setAttribute("aria-pressed", String(on));
    b.querySelector("svg")!.innerHTML = icon;
    b.querySelector("span")!.textContent = tr(label);
    b.title = tr(title);
  };
  set("#actFocus", focused, focused ? ICON.zoomOut : ICON.focus, focused ? "insp.zoomOut" : "insp.focus", focused ? "insp.zoomOutTitle" : "insp.focusTitle");
  const iso = isolateSnap !== null;
  set("#actIsolate", iso, iso ? ICON.showAll : ICON.isolate, iso ? "insp.showAll" : "insp.isolate", iso ? "insp.showAllTitle" : "insp.isolateTitle");
  const apart = split.open;
  set("#actSplit", apart, apart ? SPLIT_ICONS.join : SPLIT_ICONS.split, apart ? "split.join" : "split.open", apart ? "split.joinTitle" : "split.openTitle");
  $("#actSplit").hidden = !planOf(cardSubject()); // some structures have no layers to show
}

function showInspector(): void {
  const quizOn = mode === "quiz";
  const filmOn = mode === "film";
  const catalogOn = mode === "catalog";
  $("#quiz").hidden = !quizOn;
  $("#catalogDetail").hidden = !catalogOn;
  $("#film").hidden = !filmOn;
  const has = Boolean(atlas) && mode === "explore" && selection >= 0;
  $("#inspectEmpty").hidden = quizOn || filmOn || catalogOn || has;
  if (!has) $("#inspector").scrollTop = 0;
  $("#tag").hidden = !has;
  $("#wiki").hidden = !has;
  $("#ai").hidden = !has;
  $("#pin").hidden = !has;
  $("#mirrorRef").hidden = true;
  if (!has) $("#splitCard").hidden = true;
  updateSplitHint();
  if (!has || !atlas) return;
  renderSplitCard();
  updateActions();

  const a = atlas;
  const ci = selection;
  const c = a.concepts[ci];
  const name = nameOf(ci);
  $("#tagName").textContent = name;
  const mirror = mirrorEntry(c.name);
  // In Vietnamese the English (FMA) name goes underneath, for looking it up elsewhere.
  const local = otherName(ci);
  $("#tagLocal").textContent = local;
  $("#tagLocal").hidden = !local;
  const fma = a.fmaId(ci);
  const uberon = fma ? null : a.uberonId(ci);
  $("#tagId").textContent = fma ? tr("insp.fma", { id: fma }) : uberon ? tr("insp.uberon", { id: uberon }) : "";
  $("#tagId").hidden = !fma && !uberon;
  const gl = a.glossaryOf(ci);
  $("#tagLatin").textContent = gl?.la ?? "";
  $("#tagLatin").hidden = !gl?.la;
  const note = c.from === "male" ? "male" : a.mirrorNote(ci);
  $("#tagNote").textContent =
    note === "male" ? tr("insp.fromMale") : note === "copy" ? tr("insp.mirrorCopy") : note === "source" ? tr("insp.mirrorSource") : "";
  $("#tagNote").hidden = !note;
  const cat = a.categoryOf(ci);
  $("#tagSwatch").style.background = cssColor(a.categories[cat]?.color ?? [0.8, 0.5, 0.52]);
  $("#tagCat").textContent = catName(cat);
  $("#tagCount").textContent = c.el.length > 1 ? tr("insp.parts", { n: fmt(c.el.length) }) : "";
  const path = $("#tagPath");
  path.textContent = "";
  for (const p of a.breadcrumb(ci, "partof")) {
    path.appendChild(el("li", {}, el("button", { type: "button", text: nameOf(p), onclick: () => select(p, { focus: true }) })));
  }
  if (mirror) {
    $("#mirrorRef").hidden = false;
    $("#mirrorRefText").textContent = `${mirror.name[locale]}: ${mirror.desc[locale]}`;
  }
  $("#pin span").textContent = name;
  resetAi();
  void loadWiki(ci).then(settleScroll);
  positionPin();
}

let wikiToken = 0;
/** Description, picture and sources of a structure, from the checked reference data. */
let viewer: ImageViewer | null = null;

async function loadWiki(ci: number): Promise<void> {
  const tok = ++wikiToken;
  const a = atlas!;
  const text = $("#wikiText");
  const about = $("#wikiAbout");
  const links = $("#wikiLinks");
  const fig = $("#wikiFig");
  const src = $("#wikiSource");
  const more = $<HTMLDetailsElement>("#wikiMore");
  const reset = (msg: string): void => {
    about.hidden = true;
    fig.hidden = true;
    more.hidden = true;
    links.textContent = "";
    src.textContent = "";
    text.textContent = msg;
    text.lang = locale;
  };
  reset(tr("wiki.loading"));
  const data = await loadReference().catch(() => null);
  if (tok !== wikiToken) return;
  const hit = data && findReference(data, a.concepts[ci].name);
  // A definition of exactly this structure (Z-Anatomy glossary, English) beats one of something larger.
  const def = a.glossaryOf(ci)?.def?.text;
  if (!hit?.exact && def) {
    reset(def);
    text.lang = "en";
    src.textContent = tr("wiki.glossary");
    return;
  }
  if (!hit) {
    reset(tr(data ? "wiki.none" : "wiki.offline"));
    return;
  }
  const { article } = hit;
  const shown = referenceText(article, locale);
  text.textContent = shown.text;
  text.lang = shown.lang;
  const plain = (article.n ?? article.t).replace(/\s*\([^)]*\)/g, "");
  const vi = viName(plain.toLowerCase());
  const title = locale === "vi" && vi.complete ? vi.text : plain;
  if (!hit.exact) {
    about.textContent = tr("wiki.larger", { title });
    about.hidden = false;
  }
  src.textContent = tr((shown.lang === "vi" ? article.own : article.ownEn) ? "wiki.own" : shown.lang !== locale ? "wiki.fallbackEn" : "wiki.fromWikipedia");
  const extra = moreText(article, locale);
  if (extra) {
    $("#wikiMoreTitle").textContent = tr(extra.lang === "vi" ? "wiki.more" : "wiki.moreEn");
    const body = $("#wikiMoreText");
    body.textContent = extra.text;
    body.lang = extra.lang;
    // Vietnamese is read along with the text above; English is there for those who want it.
    more.open = extra.lang === "vi";
    more.hidden = false;
  }
  for (const l of referenceLinks(hit, locale)) {
    const label = l.kind === "wikipedia" ? tr("wiki.read", { title: l.title }) : tr(`wiki.${l.kind}`, { id: l.title });
    links.appendChild(el("li", {}, el("a", { href: l.url, target: "_blank", rel: "noopener", text: label })));
  }
  if (article.img) {
    const img = $<HTMLImageElement>("#wikiImg");
    img.onload = () => {
      if (tok !== wikiToken) return;
      fig.hidden = false;
      settleScroll();
    };
    img.alt = tr("wiki.imageAlt", { title: article.t });
    img.src = article.img.u;
    const credit = $<HTMLAnchorElement>("#wikiCredit");
    credit.href = article.img.p;
    credit.textContent = tr("wiki.credit", { by: article.img.by || "Wikimedia Commons", licence: article.img.l });
    const { u: src, p: page } = article.img;
    $("#wikiZoom").onclick = () => (viewer ??= new ImageViewer(tr)).open({ src, page, title, credit: credit.textContent! });
  }
}

function positionPin(): void {
  const pin = $("#pin");
  if (!atlas || selection < 0 || mode !== "explore") {
    pin.hidden = true;
    return;
  }
  const els = atlas.concepts[selection].el.filter((e) => renderer.visible[e]);
  const b = els.length ? atlas.bbox(els) : null;
  // With the layers laid out, only a part picked among them is pinned; the layers carry their own names.
  if (split.open && (split.active >= 0 || split.plan!.ci === selection)) {
    pin.hidden = true;
    return;
  }
  const d = els.length ? split.offsetOf(els[0]) : [0, 0, 0];
  const p = b && renderer.project([(b[0] + b[3]) / 2 + d[0], b[4] + d[1], (b[2] + b[5]) / 2 + d[2]]);
  const stage = $("#stage");
  if (!p || p[0] < 0 || p[1] < 0 || p[0] > stage.clientWidth || p[1] > stage.clientHeight) {
    pin.hidden = true;
    return;
  }
  pin.hidden = false;
  pin.style.left = `${p[0]}px`;
  pin.style.top = `${p[1]}px`;
}

// ======================= orientation: which side of the patient is where =======================

/** The edges to letter. Head and feet go without saying in an upright view. */
function shownEdges(): [keyof Edges, Side][] {
  const { yaw, pitch } = renderer.camera;
  const e = edgeSides(yaw, pitch);
  return (e.top === "H" ? (["left", "right"] as const) : (["left", "right", "top", "bottom"] as const)).map((k) => [k, e[k]]);
}

let orientKey = "";

function syncOrientation(): void {
  const shown = new Map(shownEdges());
  const key = `${atlas !== null}|${[...shown.values()].join("")}`;
  if (key === orientKey) return;
  orientKey = key;
  $("#orient").hidden = !atlas;
  for (const mark of $$("#orient [data-edge]")) mark.textContent = shown.get(mark.dataset.edge as keyof Edges) ?? "";
}

// ======================= AI explanation =======================

interface Explanation {
  name_local: string;
  summary: string;
  location: string;
  function: string;
  clinical: string;
  relations: { name: string; en: string }[];
  quiz: { question: string; answer: string }[];
}
/** Explanations already asked for; the tab keeps the latest ones across a reload. */
const aiCache = new Map<string, Explanation>(
  ((): [string, Explanation][] => {
    try {
      const v = JSON.parse(tabStore.get(AI_KEY) ?? "[]") as [string, Explanation][];
      return v.filter(([k, x]) => typeof k === "string" && Array.isArray(x.relations) && Array.isArray(x.quiz));
    } catch {
      return [];
    }
  })(),
);
let aiToken = 0;

function resetAi(): void {
  aiToken++;
  const out = $("#aiOut");
  out.textContent = "";
  $<HTMLButtonElement>("#aiBtn").disabled = false;
  const key = selection >= 0 && atlas ? `${locale}:${atlas.concepts[selection].id}` : "";
  const cached = key ? aiCache.get(key) : undefined;
  if (cached) renderAi(cached);
}

function renderAi(x: Explanation): void {
  const out = $("#aiOut");
  out.textContent = "";
  if (x.name_local) out.appendChild(el("p", { class: "ai-name", text: x.name_local }));
  if (x.summary) out.appendChild(el("p", { text: x.summary }));
  const block = (key: AtlasKey, text: string): void => {
    if (text) out.appendChild(el("div", { class: "ai-block" }, [el("h4", { text: tr(key) }), el("p", { text })]));
  };
  block("ai.location", x.location);
  block("ai.function", x.function);
  block("ai.clinical", x.clinical);
  if (x.relations.length) {
    const ul = el("ul", { class: "ai-rel" });
    for (const r of x.relations) {
      const hit = r.en ? atlas?.search(r.en, 1)[0] : undefined;
      const label = r.en && r.en.toLowerCase() !== r.name.toLowerCase() ? `${r.name} · ${r.en}` : r.name;
      ul.appendChild(
        el("li", {}, hit !== undefined ? el("button", { type: "button", text: label, onclick: () => select(hit, { focus: true }) }) : el("span", { text: label })),
      );
    }
    out.appendChild(el("div", { class: "ai-block" }, [el("h4", { text: tr("ai.relations") }), ul]));
  }
  if (x.quiz.length) {
    const box = el("div", { class: "ai-block" }, [el("h4", { text: tr("ai.check") })]);
    for (const q of x.quiz) box.appendChild(el("details", {}, [el("summary", { text: q.question }), el("p", { text: q.answer })]));
    out.appendChild(box);
  }
  out.appendChild(el("p", { class: "note", text: tr("ai.disclaimer") }));
}

async function explainWithAi(): Promise<void> {
  if (!atlas || selection < 0) return;
  const a = atlas;
  const ci = selection;
  const key = `${locale}:${a.concepts[ci].id}`;
  const tok = ++aiToken;
  const btn = $<HTMLButtonElement>("#aiBtn");
  const out = $("#aiOut");
  btn.disabled = true;
  out.textContent = "";
  out.appendChild(el("p", { class: "note pulse", text: tr("ai.loading") }));
  try {
    const res = await fetch("./api/ai/explain", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        locale,
        name: a.displayName(ci),
        latin: a.glossaryOf(ci)?.la,
        fmaId: a.fmaId(ci) ?? undefined,
        category: a.categories[a.categoryOf(ci)]?.label,
        path: a.breadcrumb(ci, "partof").map((p) => a.displayName(p)),
      }),
    });
    const body = (await res.json().catch(() => null)) as { result?: Explanation; message?: string } | null;
    if (tok !== aiToken) return;
    if (!res.ok || !body?.result) throw new Error(body?.message ?? `HTTP ${res.status}`);
    aiCache.set(key, body.result);
    tabStore.set(AI_KEY, JSON.stringify([...aiCache].slice(-20)));
    renderAi(body.result);
  } catch (e) {
    if (tok !== aiToken) return;
    out.textContent = "";
    out.appendChild(el("p", { class: "note warn", text: tr("ai.error", { msg: e instanceof Error ? e.message : String(e) }) }));
  } finally {
    if (tok === aiToken) btn.disabled = false;
  }
}

// ======================= search =======================

let results: number[] = [];
let active = -1;

function renderResults(): void {
  const ul = $("#searchResults");
  const input = $<HTMLInputElement>("#search");
  const q = input.value.trim();
  ul.textContent = "";
  if (!q || !atlas) {
    ul.hidden = true;
    input.setAttribute("aria-expanded", "false");
    return;
  }
  results = atlas.search(q, 60);
  if (!results.length) ul.appendChild(el("li", { class: "none", text: tr("search.none") }));
  results.forEach((ci, i) => {
    // In Vietnamese: the Vietnamese name, the English one under it. In English: the Vietnamese name
    // under the English one only when the query matched just that (so it is clear why the row is there).
    const other = locale === "vi" ? otherName(ci) : !atlas!.matchesEnglish(ci, q) ? viLabel(ci) : "";
    const li = el("li", { role: "option", "aria-selected": i === active ? "true" : "false" }, [
      el("span", { class: "n", text: nameOf(ci) }),
      other ? el("span", { class: "v", text: other }) : null,
      el("span", { class: "c", text: catName(atlas!.categoryOf(ci)) }),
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

/** Best Vietnamese name for a concept: the mirror's own, else a fully translated built one. */
function viLabel(ci: number): string {
  if (!atlas) return "";
  return mirrorNameVi(atlas.concepts[ci].name) || atlas.viDisplayName(ci);
}

/** A concept's name in the interface language (English when no Vietnamese one is known). */
function nameOf(ci: number): string {
  return (locale === "vi" && viLabel(ci)) || atlas!.displayName(ci);
}

/** The name in the other language, or "" when there is none or it says the same. */
function otherName(ci: number): string {
  const other = locale === "vi" ? atlas!.displayName(ci) : viLabel(ci);
  return other && other !== nameOf(ci) ? other : "";
}

/** "Tim · Heart" in Vietnamese, "Heart" in English. */
function bothNames(ci: number): string {
  const other = locale === "vi" ? otherName(ci) : "";
  return other ? `${nameOf(ci)} · ${other}` : nameOf(ci);
}

function pickResult(i: number): void {
  const ci = results[i];
  if (ci === undefined) return;
  const input = $<HTMLInputElement>("#search");
  input.value = "";
  renderResults();
  input.blur();
  if (mode !== "explore") setMode("explore");
  select(ci, { focus: true });
}

// ======================= sections =======================

type PlaneKind = "none" | "axial" | "coronal" | "sagittal";
const planeKind = (): PlaneKind => ($$<HTMLInputElement>('input[name="plane"]').find((r) => r.checked)?.value as PlaneKind) ?? "none";

/** The plane the camera was last turned to face. */
let facedPlane: PlaneKind = "none";

/** Say how the chosen section is viewed, in the words of the convention. */
function showPlaneView(): void {
  const kind = planeKind();
  $("#planeView").hidden = kind === "none";
  $("#planeView").textContent = kind === "none" ? "" : tr(`orient.${kind}`);
}

const planeHeight = (b: number[]): number => b[1] + ((b[4] - b[1]) * Number($<HTMLInputElement>("#planePos").value)) / 1000;

/** Turn to the usual side for reading a section: from the feet, the front, or the patient's left. */
function facePlane(kind: PlaneKind): void {
  const before = facedPlane;
  facedPlane = kind;
  if (!atlas) return;
  const b = atlas.index.bbox;
  if (kind === "axial") {
    const tanV = Math.tan(renderer.camera.fov / 2);
    const aspect = renderer.canvas.clientWidth / Math.max(1, renderer.canvas.clientHeight);
    const dist = Math.max((b[5] - b[2]) / 2 / tanV, (b[3] - b[0]) / 2 / (tanV * aspect)) * 1.15;
    renderer.animateTo({ ...renderer.camera, yaw: 0, pitch: -1.45, dist, target: [(b[0] + b[3]) / 2, planeHeight(b), (b[2] + b[5]) / 2] });
  } else if (before === "axial") {
    // Back from under the body: stand it up and fit it again.
    renderer.frame(b, true, true);
    renderer.animateTo({ ...renderer.goal, yaw: kind === "sagittal" ? Math.PI / 2 : 0, pitch: 0.02 });
  } else if (kind !== "none") renderer.view(kind === "sagittal" ? "left" : "front");
}

function setPlane(kind: PlaneKind): void {
  if (kind !== "none") split.close(false); // a cut goes through the body as it is, not through loose layers
  for (const r of $$<HTMLInputElement>('input[name="plane"]')) r.checked = r.value === kind;
  const off = kind === "none";
  $<HTMLInputElement>("#planePos").disabled = off;
  $<HTMLInputElement>("#planeFlip").disabled = off;
  if (!off) {
    $<HTMLInputElement>("#planePos").value = "500";
  }
  facePlane(kind);
  showPlaneView();
  updatePlane();
}

function updatePlane(): void {
  const kind = planeKind();
  const val = $("#planePosVal");
  if (kind === "none" || !atlas) {
    renderer.clip.on = false;
    val.textContent = "";
    renderer.requestRender();
    return;
  }
  const t = Number($<HTMLInputElement>("#planePos").value) / 1000;
  const b = atlas.index.bbox;
  renderer.clip.plane = sectionPlane(kind, b, t, $<HTMLInputElement>("#planeFlip").checked);
  renderer.clip.on = true;
  // Height above the soles for axial cuts, otherwise distance from the midline/front, in cm.
  const axis = { axial: 1, coronal: 2, sagittal: 0 }[kind];
  const pos = b[axis] + (b[axis + 3] - b[axis]) * t;
  val.textContent = `${(pos * 100).toFixed(1)} cm`;
  renderer.requestRender();
}

// ======================= quiz =======================

const quiz = {
  type: "name" as "find" | "name",
  total: 0,
  i: 0,
  score: 0,
  pool: [] as number[],
  missed: [] as number[],
  cur: -1,
  answered: false,
  userXray: false,
  options: [] as number[],
};

function quizXray(on: boolean): void {
  renderer.xray = on || quiz.userXray;
  renderer.requestRender();
}

function quizName(ci: number): string {
  const a = atlas!;
  const other = locale === "vi" ? otherName(ci) : "";
  return other ? `${nameOf(ci)} (${other})` : a.displayName(ci);
}
const lowerFirst = (s: string): string => s.charAt(0).toLowerCase() + s.slice(1);

function showBest(target: HTMLElement): void {
  const best = Number(store.get(BEST_KEY) ?? "");
  target.textContent = Number.isFinite(best) && store.get(BEST_KEY) !== null ? tr("quiz.best", { pct: best }) : "";
}

function quizReset(): void {
  if (renderer.xray !== quiz.userXray) quizXray(false);
  $("#quizSetup").hidden = false;
  $("#quizRun").hidden = true;
  $("#quizDone").hidden = true;
  $("#quizSetupMsg").textContent = "";
  showBest($("#quizBest"));
  renderer.selected.fill(0);
  renderer.requestRender();
}

function quizStart(): void {
  if (!atlas) return;
  const pool = atlas.quizPool(renderer.visible);
  if (pool.length < 4) {
    $("#quizSetupMsg").textContent = tr("quiz.needFour");
    return;
  }
  quiz.type = ($$<HTMLInputElement>('input[name="qtype"]').find((r) => r.checked)?.value as "find" | "name") ?? "name";
  quiz.pool = shuffle(pool);
  quiz.total = Math.min(Number($<HTMLSelectElement>("#qcount").value), pool.length);
  quiz.i = 0;
  quiz.score = 0;
  quiz.missed = [];
  $("#quizSetup").hidden = true;
  $("#quizRun").hidden = false;
  $("#quizDone").hidden = true;
  quizAsk();
}

function quizState(): SessionQuiz {
  const { type, total, i, score, pool, missed, cur, answered, options } = quiz;
  const phase = !$("#quizRun").hidden ? "run" : !$("#quizDone").hidden ? "done" : "setup";
  const fb = $("#quizFeedback");
  return { phase, type, total, i, score, pool, missed, cur, answered, options, feedback: [fb.textContent ?? "", fb.className] };
}

/** Back to the same question, answered or not, or to the result. */
function restoreQuiz(s: SessionQuiz): void {
  if (s.phase === "setup") return;
  const { type, total, i, score, pool, missed, cur, answered, options } = s;
  Object.assign(quiz, { type, total, i, score, pool, missed, cur, answered, options });
  $("#quizSetup").hidden = true;
  if (s.phase === "done") {
    quizFinish();
    return;
  }
  $("#quizRun").hidden = false;
  quizAsk(true);
  $("#quizFeedback").textContent = s.feedback[0];
  $("#quizFeedback").className = s.feedback[1];
  $("#quizNext").hidden = !answered;
  $("#quizSkip").hidden = answered;
  const show = answered || type === "name";
  if (show) for (const e of atlas!.concepts[cur].el) renderer.selected[e] = 1;
  quizXray(show);
}

function quizProgress(): void {
  $("#quizProgress").textContent = tr("quiz.progress", { i: quiz.i + 1, total: quiz.total, score: quiz.score });
  $("#quizMeter").style.width = `${((quiz.i + (quiz.answered ? 1 : 0)) / Math.max(1, quiz.total)) * 100}%`;
}

/** Ask the current question; `relabel` only re-renders texts after a language switch. */
function quizAsk(relabel = false): void {
  const a = atlas!;
  if (!relabel) {
    quiz.cur = quiz.pool[quiz.i];
    quiz.answered = false;
    quiz.options = quiz.type === "name" ? shuffle([quiz.cur, ...a.quizDistractors(quiz.cur, quiz.pool)]) : [];
  }
  quizProgress();
  if (!relabel) {
    $("#quizFeedback").textContent = "";
    $("#quizFeedback").className = "quiz-feedback";
    $("#quizNext").hidden = true;
    $("#quizSkip").hidden = false;
    renderer.selected.fill(0);
  }
  const opts = $("#quizOptions");
  opts.textContent = "";
  if (quiz.type === "find") {
    $("#quizPrompt").textContent = tr("quiz.click", { name: lowerFirst(quizName(quiz.cur)) });
    if (!relabel) {
      quizXray(false);
      renderer.frame(a.index.bbox, true, true);
    }
  } else {
    $("#quizPrompt").textContent = tr("quiz.what");
    if (!relabel) {
      for (const e of a.concepts[quiz.cur].el) renderer.selected[e] = 1;
      quizXray(true);
      frameWithContext(a.concepts[quiz.cur].el, 2);
    }
    for (const c of quiz.options) {
      const b = el("button", { type: "button", text: quizName(c), "data-ci": String(c), onclick: (ev) => quizAnswerName(c, ev.currentTarget as HTMLButtonElement) });
      if (quiz.answered) {
        b.disabled = true;
        if (c === quiz.cur) b.classList.add("right");
      }
      opts.appendChild(b);
    }
  }
  $("#quizNext").textContent = tr(quiz.i + 1 >= quiz.total ? "quiz.results" : "quiz.next");
  renderer.requestRender();
}

function quizResolve(correct: boolean, wrongText: string): void {
  const a = atlas!;
  quiz.answered = true;
  const fb = $("#quizFeedback");
  if (correct) {
    quiz.score++;
    fb.textContent = tr("quiz.correct", { name: lowerFirst(quizName(quiz.cur)) });
    fb.className = "quiz-feedback right";
  } else {
    quiz.missed.push(quiz.cur);
    fb.textContent = wrongText;
    fb.className = "quiz-feedback wrong";
  }
  renderer.selected.fill(0);
  for (const e of a.concepts[quiz.cur].el) renderer.selected[e] = 1;
  quizXray(true);
  if (!correct) frameWithContext(a.concepts[quiz.cur].el, 2);
  renderer.requestRender();
  quizProgress();
  $("#quizNext").hidden = false;
  $("#quizSkip").hidden = true;
  $("#quizNext").textContent = tr(quiz.i + 1 >= quiz.total ? "quiz.results" : "quiz.next");
  $("#quizNext").focus();
}

function quizPick(elIdx: number): void {
  if (quiz.answered || quiz.type !== "find" || $("#quizRun").hidden || !atlas) return;
  if (elIdx < 0) {
    $("#quizFeedback").textContent = tr("quiz.clickOn");
    return;
  }
  const correct = atlas.concepts[quiz.cur].el.includes(elIdx);
  const clicked = lowerFirst(quizName(atlas.conceptOf(elIdx)));
  quizResolve(correct, tr("quiz.wrongFind", { clicked, name: quizName(quiz.cur) }));
}

function quizAnswerName(ci: number, btn: HTMLButtonElement): void {
  if (quiz.answered) return;
  const correct = ci === quiz.cur;
  for (const b of $$<HTMLButtonElement>("#quizOptions button")) {
    b.disabled = true;
    if (Number(b.dataset.ci) === quiz.cur) b.classList.add("right");
  }
  if (!correct) btn.classList.add("wrong");
  quizResolve(correct, tr("quiz.wrongName", { name: lowerFirst(quizName(quiz.cur)) }));
}

function quizNext(): void {
  quiz.i++;
  if (quiz.i >= quiz.total) {
    quizFinish();
    return;
  }
  quizAsk();
}

function quizFinish(): void {
  const a = atlas!;
  $("#quizRun").hidden = true;
  $("#quizDone").hidden = false;
  const asked = Math.min(quiz.total, quiz.i + (quiz.answered && quiz.i < quiz.total ? 1 : 0));
  const pct = asked ? Math.round((quiz.score / asked) * 100) : 0;
  $("#quizScore").textContent = tr("quiz.score", { score: quiz.score, asked, pct });
  if (asked >= 5) {
    const prev = Number(store.get(BEST_KEY) ?? "-1");
    if (pct > prev) store.set(BEST_KEY, String(pct));
  }
  showBest($("#quizBestDone"));
  quizXray(false);
  const ul = $("#quizMissed");
  ul.textContent = "";
  if (!quiz.missed.length) ul.appendChild(el("li", { text: tr("quiz.perfect") }));
  for (const ci of [...new Set(quiz.missed)]) {
    ul.appendChild(
      el(
        "li",
        {},
        el("button", {
          type: "button",
          text: quizName(ci),
          onclick: () => {
            setMode("explore");
            select(ci, { focus: true });
          },
        }),
      ),
    );
  }
  renderer.selected.fill(0);
  renderer.requestRender();
  void a;
}

// ======================= modes, status, data =======================

function setMode(m: Mode): void {
  if (mode === "film" && m !== "film") {
    films.close();
    delete $("#app").dataset.film;
  }
  if (mode === "catalog" && m !== "catalog") leaveCatalog();
  if (m !== "explore") split.close(false);
  mode = m;
  for (const [id, own] of [["#modeExplore", "explore"], ["#modeQuiz", "quiz"], ["#modeFilm", "film"]] as const) {
    $(id).classList.toggle("on", m === own);
    $(id).setAttribute("aria-selected", String(m === own));
  }
  $("#hoverTip").hidden = true;
  if (m === "quiz") {
    selection = -1;
    markTree();
    quizReset();
    if (isNarrow()) openDrawer("right");
  } else if (m === "film") {
    selection = -1;
    renderer.selected.fill(0);
    markTree();
    closeDrawers();
    $("#app").dataset.film = "";
  } else if (m === "catalog") {
    selection = -1;
    renderer.selected.fill(0);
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
function openFilms(id: string | null = null): void {
  if (!atlas) return;
  if (mode !== "film") {
    saveSession();
    if (mode === "quiz") quizXray(false);
    setMode("film");
  }
  films.open(id);
}

// ---- the BodyParts3D catalogue: a page of its own over the 3D view (catalog/) ----
/** The place in the catalogue a link or a reload asks for ("" for wherever it was), until the atlas is there. */
let pendingCatalog: string | null = null;
/** What Explore showed before the catalogue opened. */
let beforeCatalog: { selection: number; camera: SessionCamera } | null = null;
/** The model from the catalogue in the 3D view: mesh names, and whether the body stays around it. */
let catalogModel: { elements: string[]; inBody: boolean } | null = null;
/** Its meshes are those of BodyParts3D 4.3, so only that atlas can show them. */
const CATALOG_ATLASES: ReadonlySet<string> = new Set(["bp3d43-lite", "bp3d43"]);

function openCatalog(address: string | null = null): void {
  if (!atlas) {
    pendingCatalog = address ?? "";
    return;
  }
  if (mode !== "catalog") {
    if (mode === "film") setMode("explore");
    saveSession();
    if (mode === "quiz") quizXray(false);
    split.close(false);
    const { yaw, pitch, dist, target } = renderer.goal;
    beforeCatalog = { selection: mode === "explore" ? selection : -1, camera: { yaw, pitch, dist, target } };
    setMode("catalog");
  }
  if (sideTab !== "catalog" || !$("#sidebar").classList.contains("in-page")) {
    $("#sidebar").classList.add("in-page");
    showTab("catalog");
    tabStore.set(PAGE_KEY, "catalog");
  }
  catalog.open(address);
}

/** Put Explore back as it was; setMode calls this on the way out. `resume`: it opens again in a moment. */
function leaveCatalog(resume = false): void {
  mode = "explore";
  catalog.close(resume);
  delete $("#app").dataset.catalog;
  if (sideTab === "catalog") {
    $("#sidebar").classList.remove("in-page");
    tabStore.set(PAGE_KEY, "");
  }
  $("#hoverTip").hidden = true;
  renderer.selected.fill(0);
  setXray(quiz.userXray);
  updatePlane();
  applyVisibility();
  if (beforeCatalog) {
    renderer.jump(beforeCatalog.camera);
    selection = beforeCatalog.selection;
    markTree();
  }
  beforeCatalog = null;
  showInspector();
  paintMark();
}

function showCatalogModel(model: typeof catalogModel): void {
  catalogModel = model;
  if (!model || !loaded) return;
  if (!CATALOG_ATLASES.has(loaded.source.id)) {
    // useAtlas opens the catalogue again when the male body is there, and that comes back here.
    void loadSource(sourceById(DEFAULT_BY_SEX.male)!);
    return;
  }
  paintCatalogModel(true);
}

function paintCatalogModel(frame: boolean): void {
  if (!atlas || !catalogModel || !loaded || !CATALOG_ATLASES.has(loaded.source.id)) return;
  const wanted = new Set(catalogModel.elements);
  const { inBody } = catalogModel;
  const els: number[] = [];
  atlas.elements.forEach((e, i) => {
    const on = wanted.has(e.k);
    if (on) els.push(i);
    renderer.visible[i] = on || (inBody && !HIDDEN_BY_DEFAULT.has(e.t)) ? 1 : 0;
    renderer.selected[i] = on && inBody ? 1 : 0;
  });
  renderer.xray = inBody;
  renderer.clip.on = false;
  updateSlideRange();
  if (frame && els.length) {
    if (inBody) frameWithContext(els, 2.2);
    else renderer.frame(atlas.bbox(els), true);
  }
  renderer.requestRender();
}

function updateStatus(): void {
  if (!atlas || !loaded) return;
  const i = atlas.index;
  const attr = $("#statusAttr");
  attr.textContent = "";
  attr.appendChild(
    el("a", {
      href: i.licenseUrl ?? i.sourceUrl ?? "#",
      target: "_blank",
      rel: "noopener",
      text: `${i.attribution ?? ""}${i.license && /NC/.test(i.license) ? tr("status.nc") : ""}`,
    }),
  );
}

function renderAtlasList(): void {
  const ul = $("#atlasList");
  ul.textContent = "";
  for (const s of ATLAS_SOURCES) {
    const isActive = loaded?.source.id === s.id;
    const li = el("li", { class: isActive ? "active" : "" });
    li.appendChild(
      el("div", { class: "head" }, [
        el("span", { class: "title", text: tr(`src.${s.id}.title` as AtlasKey) }),
        el("span", { class: "state", text: isActive ? tr("data.showing") : tr(s.local ? "data.bundled" : "data.online", { size: s.size }) }),
      ]),
    );
    li.appendChild(el("p", { text: tr(`src.${s.id}.summary` as AtlasKey) }));
    if (isActive && atlas) {
      const c = atlas.index.counts;
      li.appendChild(el("p", { text: tr("data.stats", { meshes: fmt(c.elements), concepts: fmt(c.concepts), tris: fmt(c.triangles), licence: s.licence }) }));
    } else if (!s.local) li.appendChild(el("p", { class: "warn-soft", text: tr("data.heavy") }));
    const actions = el("div", { class: "row-actions" });
    if (!isActive) {
      actions.appendChild(
        el("button", {
          type: "button",
          class: "primary",
          text: tr("data.show"),
          onclick: () => {
            closeSettings();
            history.replaceState(null, "", s.id === DEFAULT_SOURCE ? location.pathname : `#atlas=${s.id}`);
            void loadSource(s);
          },
        }),
      );
    }
    li.appendChild(actions);
    ul.appendChild(li);
  }
}

// ---- settings: one dialog, a grouped list of sections on the left and the open section on the right ----
type SettingsSection = "general" | "image" | "data" | "orient" | "keys" | "about";

/** Opens or shuts one body's group in the About page's data sources. */
function toggleSources(section: HTMLElement, open: boolean): void {
  section.classList.toggle("open", open);
  section.querySelector(".src-toggle")!.setAttribute("aria-expanded", String(open));
}

function showSettingsSection(sec: SettingsSection): void {
  for (const b of $$("#settingsDialog [data-set]")) {
    const on = b.dataset.set === sec;
    b.classList.toggle("on", on);
    if (on) b.setAttribute("aria-current", "page");
    else b.removeAttribute("aria-current");
  }
  for (const p of $$("#settingsDialog [data-panel]")) p.hidden = p.dataset.panel !== sec;
  movePill();
  if (sec === "data") {
    $("#dlError").textContent = "";
    renderAtlasList();
  } else if (sec === "about") {
    // Start with the sources of the body on screen.
    for (const s of $$("[data-src-sex]")) toggleSources(s, s.dataset.srcSex === currentSex);
  }
  $(".set-main").scrollTop = 0;
}

function openSettings(sec: SettingsSection = "general"): void {
  showSettingsSection(sec);
  const dlg = $<HTMLDialogElement>("#settingsDialog");
  settingsClosing?.(); // reopened during the close animation: stay open
  if (!dlg.open) {
    dlg.showModal();
    // Focus the content pane (no ring) rather than the first menu item; Tab still walks the controls.
    $(".set-main").focus({ preventScroll: true });
  }
  movePill(true);
}

// ---- typeface: Momo Trust Sans by default; html[data-font] switches the --sans stack in CSS ----
const FONT_KEY = "xr_atlas_font";
type FontPref = "momo" | "google" | "roboto" | "system";
const FONT_PREFS: FontPref[] = ["momo", "google", "roboto", "system"];

function fontPref(): FontPref {
  const v = store.get(FONT_KEY) as FontPref | null;
  return v && FONT_PREFS.includes(v) ? v : "momo";
}

function setFontPref(f: FontPref): void {
  store.set(FONT_KEY, f);
  if (f === "momo") delete document.documentElement.dataset.font;
  else document.documentElement.dataset.font = f;
  markFontButtons();
  if ($<HTMLDialogElement>("#settingsDialog").open) requestAnimationFrame(() => movePill(true));
  // Label widths change with the face, so let floating labels re-measure.
  renderer?.requestRender();
}

function markFontButtons(): void {
  const cur = fontPref();
  for (const b of $$("[data-font-set]")) {
    const on = b.dataset.fontSet === cur;
    b.classList.toggle("on", on);
    b.setAttribute("aria-checked", String(on));
  }
}

// ---- accent colour: Apple-style system palette (a light- and a dark-theme tone each), or any custom colour ----
const ACCENT_KEY = "xr_atlas_accent";
const ACCENT_CSS_KEY = "xr_atlas_accent_css"; // resolved colours, applied by the inline <head> script before first paint
const ACCENTS: { id: string; light: string; dark: string }[] = [
  { id: "blue", light: "#007AFF", dark: "#0A84FF" },
  { id: "orange", light: "#EA6A00", dark: "#FF9F0A" },
  { id: "pink", light: "#E5214A", dark: "#FF375F" },
  { id: "purple", light: "#9B45D0", dark: "#BF5AF2" },
  { id: "teal", light: "#0F8F86", dark: "#8CC7C1" },
  { id: "green", light: "#248A3D", dark: "#30D158" },
  { id: "cyan", light: "#0A84C6", dark: "#64D2FF" },
  { id: "graphite", light: "#5E6B7A", dark: "#98A2AE" },
];
const DEFAULT_ACCENT = "cyan";

function accentPref(): string {
  const v = store.get(ACCENT_KEY);
  return v && (ACCENTS.some((a) => a.id === v) || /^#[0-9a-f]{6}$/i.test(v)) ? v : DEFAULT_ACCENT;
}

function hexRgb(hex: string): [number, number, number] {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}

/** Text on a filled accent: white, unless the accent is light enough that dark text reads better. */
function inkFor(hex: string): string {
  const lin = (c: number): number => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
  const [r, g, b] = hexRgb(hex).map(lin);
  const L = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  return 1.05 / (L + 0.05) >= 3 ? "#ffffff" : "#10202a";
}

function applyAccent(): void {
  const pref = accentPref();
  const a = ACCENTS.find((x) => x.id === pref);
  const light = a ? a.light : pref;
  const dark = a ? a.dark : pref;
  const film = currentTheme() === "dark" ? dark : light;
  const st = document.documentElement.style;
  st.setProperty("--film", film);
  st.setProperty("--film-ink", inkFor(film));
  st.setProperty("--film-strong", light);
  store.set(ACCENT_CSS_KEY, JSON.stringify({ light: { f: light, i: inkFor(light) }, dark: { f: dark, i: inkFor(dark) } }));
  if (renderer) {
    // The selected structure on the model takes the accent, lifted a little so it glows against the body.
    const [r, g, b] = hexRgb(film);
    const lift = currentTheme() === "dark" ? 0.25 : 0.05;
    renderer.selColor = [r + (1 - r) * lift, g + (1 - g) * lift, b + (1 - b) * lift];
    renderer.requestRender();
  }
  markAccentButtons();
}

function setAccentPref(v: string): void {
  store.set(ACCENT_KEY, v);
  applyAccent();
}

function markAccentButtons(): void {
  const pref = accentPref();
  const custom = !ACCENTS.some((a) => a.id === pref);
  for (const b of $$("[data-accent]")) {
    const on = custom ? b.dataset.accent === "custom" : b.dataset.accent === pref;
    b.classList.toggle("on", on);
    b.setAttribute("aria-checked", String(on));
  }
  const swatch = $(".swatch-custom");
  if (custom) {
    swatch.style.setProperty("--sw-custom", pref);
    $<HTMLInputElement>("#accentCustom").value = pref.toLowerCase();
  } else swatch.style.removeProperty("--sw-custom");
  const name = custom ? `${tr("accent.custom")} · ${pref.toUpperCase()}` : tr(`accent.${pref}` as AtlasKey);
  $("#accentName").textContent = pref === DEFAULT_ACCENT ? `${name} · ${tr("set.default")}` : name;
}

/** The theme tiles in Settings show the saved choice (light, dark or automatic). */
function markThemeButtons(): void {
  for (const b of $$("[data-theme-set]")) {
    const on = b.dataset.themeSet === themePref;
    b.classList.toggle("on", on);
    b.setAttribute("aria-checked", String(on));
  }
}

/** Slide the shared highlight under the selected section; jump without animating when the dialog first opens. */
function movePill(instant = false): void {
  const pill = $(".set-nav-pill");
  const on = $("#settingsDialog [data-set].on");
  if (!on || !on.offsetParent) return;
  pill.classList.toggle("instant", instant);
  pill.style.transform = `translate(${on.offsetLeft}px, ${on.offsetTop}px)`;
  pill.style.width = `${on.offsetWidth}px`;
  pill.style.height = `${on.offsetHeight}px`;
  if (instant) void pill.offsetWidth; // apply the jump before transitions come back
  pill.classList.remove("instant");
}

/** Pending animated close, so reopening mid-close can call it off. */
let settingsClosing: (() => void) | null = null;

/** Close with the exit animation (sheet sinks and fades, backdrop clears), then really close the dialog. */
function closeSettings(): void {
  const dlg = $<HTMLDialogElement>("#settingsDialog");
  if (!dlg.open || settingsClosing) return;
  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
    dlg.close();
    return;
  }
  const cancel = (): void => {
    clearTimeout(timer);
    dlg.removeEventListener("animationend", onEnd);
    dlg.classList.remove("closing");
    settingsClosing = null;
  };
  const onEnd = (e: AnimationEvent): void => {
    if (e.target !== dlg) return; // ignore the panels' own animations bubbling up
    cancel();
    dlg.close();
  };
  dlg.addEventListener("animationend", onEnd);
  // Safety net: close anyway if the animation never reports back (tab hidden, styles missing).
  const timer = setTimeout(() => {
    cancel();
    dlg.close();
  }, 400);
  settingsClosing = cancel;
  dlg.classList.add("closing");
}

/** Fetch the optional typefaces in idle time so the Settings tiles never reflow on first open. */
function warmFonts(): void {
  const go = (): void => {
    for (const fam of ["Google Sans", "Roboto"]) void document.fonts?.load(`500 30px "${fam}"`).catch(() => undefined);
  };
  if ("requestIdleCallback" in window) window.requestIdleCallback(go, { timeout: 4000 });
  else setTimeout(go, 2500);
}

function bindSettings(): void {
  warmFonts();
  const dlg = $<HTMLDialogElement>("#settingsDialog");
  $("#btnSettings").addEventListener("click", () => openSettings());
  $("#setClose").addEventListener("click", closeSettings);
  window.addEventListener("resize", () => {
    if (dlg.open) movePill(true);
  });
  // However it closed (even a second quick Esc the browser forces through), leave no half-closed state behind.
  dlg.addEventListener("close", () => settingsClosing?.());
  // Esc goes through the same animated close instead of vanishing at once.
  dlg.addEventListener("cancel", (e) => {
    e.preventDefault();
    closeSettings();
  });
  // A click on the dimmed backdrop (outside the box) closes it too.
  dlg.addEventListener("click", (e) => {
    if (e.target === dlg) closeSettings();
  });
  for (const s of $$("[data-src-sex]")) {
    s.querySelector(".src-toggle")!.addEventListener("click", () => toggleSources(s, !s.classList.contains("open")));
  }
  for (const b of $$("#settingsDialog [data-set]")) b.addEventListener("click", () => showSettingsSection(b.dataset.set as SettingsSection));
  for (const b of $$("[data-theme-set]")) b.addEventListener("click", () => setThemePref(b.dataset.themeSet as ThemePref));
  for (const b of $$("[data-font-set]")) b.addEventListener("click", () => setFontPref(b.dataset.fontSet as FontPref));
  for (const b of $$("button[data-accent]")) b.addEventListener("click", () => setAccentPref(b.dataset.accent!));
  // The rainbow swatch wraps a native colour picker: the accent follows it live.
  const pick = $<HTMLInputElement>("#accentCustom");
  pick.addEventListener("input", () => setAccentPref(pick.value));
  markFontButtons();
  $("#btnShot").addEventListener("click", () => {
    closeSettings();
    saveImage();
  });
  markThemeButtons();
}

// ======================= input =======================

/** The slide gesture keeps the view centre between the lowest and highest visible structure. */
function updateSlideRange(): void {
  if (split.open) {
    renderer.slideRange = split.slideRange();
    return;
  }
  const b = visibleBox();
  renderer.slideRange = b ? [b[1], b[4]] : null;
}

const NAV_STEPS = 1000;

/** The bar along the stage's bottom edge: a feet-to-head height slider, zoom buttons and viewpoints. */
function bindStageNav(): void {
  const rail = $<HTMLInputElement>("#navHeight");
  rail.addEventListener("pointerdown", updateSlideRange);
  rail.addEventListener("focus", updateSlideRange);
  rail.addEventListener("input", () => {
    if (split.open) {
      split.moveToFraction(Number(rail.value) / NAV_STEPS);
      return;
    }
    const [lo, hi] = renderer.slideRange ?? [0, 1];
    renderer.setHeight(lo + ((hi - lo) * Number(rail.value)) / NAV_STEPS);
  });
  const stage = $("#stage");
  for (const ev of ["pointermove", "pointerdown", "wheel", "touchstart"]) stage.addEventListener(ev, wakeStageNav, { passive: true });
  $(".stage-nav").addEventListener("focusin", wakeStageNav);
  $(".stage-nav").addEventListener("focusout", wakeStageNav);
  stage.addEventListener("pointerleave", (e) => {
    if (e.pointerType === "mouse") {
      clearTimeout(navTimer);
      navTimer = window.setTimeout(sleepStageNav, 500);
    }
  });
  wakeStageNav(); // show it briefly on load so people learn it is there
  $("#navZoomIn").addEventListener("click", () => renderer.zoom(0.8));
  $("#navZoomOut").addEventListener("click", () => renderer.zoom(1.25));
  $("#navFit").addEventListener("click", () => {
    if (!atlas) return;
    if (split.open) {
      split.refit();
      return;
    }
    renderer.camera.pitch = 0.02;
    renderer.frame(visibleBox(), true, true);
  });
}

// The rail slides in while the model is being handled and slides away after a short idle spell.
const NAV_IDLE_MS = 2200;
let navTimer = 0;

function wakeStageNav(): void {
  const nav = $(".stage-nav");
  nav.classList.add("awake");
  clearTimeout(navTimer);
  navTimer = window.setTimeout(sleepStageNav, NAV_IDLE_MS);
}

function sleepStageNav(): void {
  const nav = $(".stage-nav");
  // Stay out while the pointer is on the rail or it has keyboard focus.
  if (nav.matches(":hover") || nav.contains(document.activeElement)) {
    navTimer = window.setTimeout(sleepStageNav, NAV_IDLE_MS);
    return;
  }
  nav.classList.remove("awake");
}

/** Keep the rail's thumb where the view centre is. */
function syncStageNav(): void {
  const rail = $<HTMLInputElement>("#navHeight");
  if (document.activeElement === rail && rail.matches(":active")) return;
  const v = String(Math.round(renderer.heightFraction() * NAV_STEPS));
  if (rail.value !== v) rail.value = v;
}

// ---- resizable side panels: drag the edge line next to the 3D view ----
interface Pane {
  cssVar: string;
  handle: string;
  panel: string;
  key: string;
  min: number;
  max: number;
  /** +1 when dragging right widens the panel (left sidebar), -1 for the right panel. */
  dir: 1 | -1;
}
const PANES: Pane[] = [
  { cssVar: "--side-w", handle: "#sideResizer", panel: "#sidebar", key: SIDE_KEY, min: 220, max: 600, dir: 1 },
  { cssVar: "--insp-w", handle: "#inspResizer", panel: "#inspector", key: INSP_KEY, min: 280, max: 820, dir: -1 },
];

function paneMax(p: Pane): number {
  return Math.max(p.min, Math.min(p.max, Math.round(window.innerWidth * (p.dir > 0 ? 0.4 : 0.55))));
}

function setPaneWidth(p: Pane, w: number | null, save = true): void {
  const app = $("#app");
  const handle = $(p.handle);
  if (w === null) {
    app.style.removeProperty(p.cssVar);
    if (save) store.set(p.key, "");
    handle.removeAttribute("aria-valuenow");
    return;
  }
  const v = Math.round(Math.max(p.min, Math.min(paneMax(p), w)));
  app.style.setProperty(p.cssVar, `${v}px`);
  handle.setAttribute("aria-valuenow", String(v));
  handle.setAttribute("aria-valuemin", String(p.min));
  handle.setAttribute("aria-valuemax", String(paneMax(p)));
  if (save) store.set(p.key, String(v));
}

function bindPaneResizer(p: Pane): void {
  const handle = $(p.handle);
  const panel = $(p.panel);
  const saved = Number(store.get(p.key));
  if (saved > 0) setPaneWidth(p, saved, false);
  let drag: { x: number; w: number } | null = null;
  handle.addEventListener("pointerdown", (e) => {
    if (e.button !== 0) return;
    e.preventDefault();
    handle.setPointerCapture(e.pointerId);
    drag = { x: e.clientX, w: panel.getBoundingClientRect().width };
    handle.classList.add("active");
    document.body.classList.add("resizing-insp");
  });
  handle.addEventListener("pointermove", (e) => {
    if (drag) setPaneWidth(p, drag.w + (e.clientX - drag.x) * p.dir, false);
  });
  const end = (): void => {
    if (!drag) return;
    drag = null;
    handle.classList.remove("active");
    document.body.classList.remove("resizing-insp");
    setPaneWidth(p, panel.getBoundingClientRect().width);
  };
  handle.addEventListener("pointerup", end);
  handle.addEventListener("pointercancel", end);
  handle.addEventListener("dblclick", () => setPaneWidth(p, null));
  handle.addEventListener("keydown", (e) => {
    const step = e.shiftKey ? 60 : 20;
    const w = panel.getBoundingClientRect().width;
    if (e.key === "ArrowRight") setPaneWidth(p, w + step * p.dir);
    else if (e.key === "ArrowLeft") setPaneWidth(p, w - step * p.dir);
    else if (e.key === "Home") setPaneWidth(p, p.min);
    else if (e.key === "End") setPaneWidth(p, paneMax(p));
    else return;
    e.preventDefault();
    e.stopPropagation();
  });
  // Keep a saved width valid when the window shrinks.
  window.addEventListener("resize", () => {
    const cur = parseFloat($("#app").style.getPropertyValue(p.cssVar));
    if (cur > paneMax(p)) setPaneWidth(p, paneMax(p), false);
  });
}

function bindStage(): void {
  const canvas = $<HTMLCanvasElement>("#viewport");
  const pointers = new Map<number, { x: number; y: number }>();
  // Left drag: sideways spins the body 360°, up/down slides it under the fixed view centre.
  // Right drag or Shift+drag: tilt to look from above or below.
  let drag: { x: number; y: number; btn: number; tilt: boolean; moved: boolean; axis: "h" | "v" | "both" | null; pan: boolean; layer: number } | null = null;
  let pinch: { dist: number; mx: number; my: number } | null = null;
  let hoverTimer = 0;
  let hoverAt = { x: 0, y: 0 };
  let splitTimer = 0;
  let lastTap = { t: 0, x: 0, y: 0 };

  const pinchState = (): { dist: number; mx: number; my: number } => {
    const [a, b] = [...pointers.values()];
    return { dist: Math.hypot(a.x - b.x, a.y - b.y), mx: (a.x + b.x) / 2, my: (a.y + b.y) / 2 };
  };

  canvas.addEventListener("contextmenu", (e) => e.preventDefault());
  canvas.addEventListener("pointerdown", (e) => {
    canvas.focus({ preventScroll: true });
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    canvas.setPointerCapture(e.pointerId);
    clearTimeout(splitTimer);
    $("#hoverTip").hidden = true;
    if (pointers.size === 2) {
      pinch = pinchState();
      split.drop();
      if (drag) drag.moved = true; // a second finger cancels the tap
      return;
    }
    // With the layers laid out: a drag on one takes it along, one beside them (or with the middle button) moves over
    // them, and one with the right button or Shift turns them. A layer looked at on its own turns with any drag on it.
    const plain = split.open && e.button === 0 && !e.shiftKey;
    const under = plain ? renderer.pick(e.clientX, e.clientY) : -1;
    const s = canvas.getBoundingClientRect();
    const layer = plain && split.active < 0 ? split.layerUnder(under, e.clientX - s.left, e.clientY - s.top) : -1;
    const pan = split.open && (e.button === 1 || (plain && (split.active < 0 || under < 0)));
    if (e.button === 1) e.preventDefault(); // no autoscroll
    drag = { x: e.clientX, y: e.clientY, btn: e.button, tilt: e.button !== 0 || e.shiftKey || split.open, moved: false, axis: null, pan, layer };
    updateSlideRange();
  });
  canvas.addEventListener("pointermove", (e) => {
    if (pointers.has(e.pointerId)) pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pinch && pointers.size >= 2) {
      const s = pinchState();
      if (split.open) {
        const r = canvas.getBoundingClientRect();
        split.moveBy(s.mx - pinch.mx, s.my - pinch.my);
        if (s.dist > 0 && pinch.dist > 0) split.zoomAt(pinch.dist / s.dist, s.mx - r.left, s.my - r.top);
        pinch = s;
        return;
      }
      renderer.slide(s.my - pinch.my); // two fingers: slide up/down and pinch to zoom
      if (s.dist > 0 && pinch.dist > 0) renderer.zoom(pinch.dist / s.dist);
      pinch = s;
      return;
    }
    if (drag) {
      const dx = e.clientX - drag.x;
      const dy = e.clientY - drag.y;
      if (!drag.moved && Math.hypot(dx, dy) < (e.pointerType === "touch" ? 8 : 3)) return;
      if (!drag.moved && drag.layer >= 0 && !split.grab(drag.layer)) drag.layer = -1;
      drag.moved = true;
      canvas.classList.add("dragging");
      drag.x = e.clientX;
      drag.y = e.clientY;
      if (drag.layer >= 0) split.carry(dx, dy);
      else if (drag.pan) split.moveBy(dx, dy);
      else if (drag.tilt) renderer.tilt(dx, dy);
      else {
        // Lock to the axis the gesture starts along, so a sideways spin doesn't drift up or down.
        if (!drag.axis) {
          const ax = Math.abs(dx);
          const ay = Math.abs(dy);
          drag.axis = ax > ay * 1.6 ? "h" : ay > ax * 1.6 ? "v" : "both";
        }
        if (drag.axis !== "v") renderer.orbit(dx);
        if (drag.axis !== "h") renderer.slide(dy);
      }
      return;
    }
    if ((mode !== "explore" && mode !== "catalog") || !atlas || e.pointerType === "touch") return; // hovering would give quiz answers away, and cover a film
    clearTimeout(splitTimer);
    hoverAt = { x: e.clientX, y: e.clientY };
    // With the layers apart they follow the pointer as it moves; otherwise names wait until it rests.
    if (split.open && hoverTimer) return;
    clearTimeout(hoverTimer);
    const heavy = atlas.index.counts.triangles > 4e6;
    hoverTimer = window.setTimeout(
      () => {
        hoverTimer = 0;
        if (!atlas || drag) return;
        const { x, y } = hoverAt;
        const i = renderer.pick(x, y);
        const tip = $("#hoverTip");
        const r = canvas.getBoundingClientRect();
        if (split.open) split.over(i, x - r.left, y - r.top);
        if (i < 0) {
          tip.hidden = true;
          return;
        }
        // Resting the pointer on an isolated structure takes it apart, until it is put back by hand.
        if (splitReady()) splitTimer = window.setTimeout(() => splitReady() && !drag && openSplit(isolated), 260);
        const ci = atlas.conceptOf(i);
        tip.textContent = (mode === "catalog" && catalog.elementName(atlas.elements[i].k)) || bothNames(ci);
        tip.style.left = `${x - r.left}px`;
        tip.style.top = `${y - r.top}px`;
        tip.hidden = false;
      },
      split.open ? (heavy ? 60 : 24) : heavy ? 220 : 80,
    );
  });
  canvas.addEventListener("pointerleave", () => {
    clearTimeout(hoverTimer);
    hoverTimer = 0;
    clearTimeout(splitTimer);
    split.setHover(-1);
    $("#hoverTip").hidden = true;
  });
  const end = (e: PointerEvent): void => {
    pointers.delete(e.pointerId);
    split.drop();
    if (pointers.size < 2) pinch = null;
    canvas.classList.remove("dragging");
    if (pointers.size > 0) return;
    if (drag && !drag.moved && drag.btn === 0 && atlas && e.type === "pointerup") {
      const i = renderer.pick(e.clientX, e.clientY);
      const now = performance.now();
      const dbl = e.pointerType === "touch" && now - lastTap.t < 320 && Math.hypot(e.clientX - lastTap.x, e.clientY - lastTap.y) < 30;
      lastTap = { t: now, x: e.clientX, y: e.clientY };
      if (mode === "film") {
        /* the film decides what is lit; turning the body is still free */
      } else if (mode === "quiz") quizPick(i);
      else if (mode === "catalog") {
        if (i >= 0) catalog.pickElement(atlas.elements[i].k);
      } else if (split.open) {
        // First a layer, then a part of it. A click beside them goes back the same way.
        const s = canvas.getBoundingClientRect();
        const layer = split.active < 0 ? split.layerUnder(i, e.clientX - s.left, e.clientY - s.top) : -1;
        if (layer >= 0) split.show(layer);
        else if (split.active >= 0 && i >= 0) select(atlas.conceptOf(i));
        else splitBack();
      } else if (e.pointerType === "touch" && i >= 0 && splitReady()) openSplit(isolated);
      else if (dbl) {
        if (i >= 0) select(atlas.conceptOf(i), { focus: true });
        else renderer.frame(visibleBox(), true, true);
      } else if (i < 0) {
        // While isolated the structure stays, with its panel: only the mark on a part of it goes.
        if (isolateSnap) unmark();
        else clearSelection();
      } else select(atlas.conceptOf(i));
    }
    drag = null;
  };
  canvas.addEventListener("pointerup", end);
  canvas.addEventListener("pointercancel", end);
  canvas.addEventListener("dblclick", (e) => {
    if (mode !== "explore" || !atlas || split.open) return;
    const i = renderer.pick(e.clientX, e.clientY);
    if (i >= 0) select(atlas.conceptOf(i), { focus: true });
    else renderer.frame(visibleBox(), true, true);
  });
  canvas.addEventListener(
    "wheel",
    (e) => {
      e.preventDefault();
      const factor = Math.exp(e.deltaY * 0.0012);
      if (!split.open) renderer.zoom(factor);
      else if (!e.ctrlKey && (e.shiftKey || Math.abs(e.deltaX) > Math.abs(e.deltaY))) {
        // Shift and the wheel, or a sideways swipe: from layer to layer.
        split.scrollBy((e.deltaX || e.deltaY) * (e.deltaMode === 1 ? 30 : 1));
      } else {
        const r = canvas.getBoundingClientRect();
        split.zoomAt(factor, e.clientX - r.left, e.clientY - r.top);
      }
    },
    { passive: false },
  );
}

function resetAll(): void {
  if (!atlas) return;
  if (mode === "catalog") {
    renderer.camera.yaw = 0;
    renderer.camera.pitch = 0.05;
    paintCatalogModel(true);
    return;
  }
  split.close(false);
  userHidden.fill(0);
  isolateSnap = null;
  isolated = -1;
  focused = false;
  updateActions();
  for (const k of Object.keys(catOn)) catOn[k] = !HIDDEN_BY_DEFAULT.has(k);
  setXray(DEFAULT_VIEW.xray);
  setFilm(DEFAULT_VIEW.film);
  setPlane("none");
  if (mode === "explore") clearSelection();
  applyVisibility();
  renderer.camera.yaw = 0;
  renderer.camera.pitch = 0.05;
  renderer.frame(atlas.index.bbox, true, true);
}

function setXray(on: boolean): void {
  renderer.xray = on;
  quiz.userXray = on;
  $("#btnXray").setAttribute("aria-checked", on ? "true" : "false");
  updateModeSwitches();
  saveView();
  renderer.requestRender();
}

function saveView(): void {
  store.set(VIEW_KEY, JSON.stringify({ xray: quiz.userXray, film: renderer.style === "film" }));
}

function loadView(): { xray: boolean; film: boolean } {
  try {
    const v = JSON.parse(store.get(VIEW_KEY) ?? "null") as { xray?: unknown; film?: unknown } | null;
    if (v && typeof v.xray === "boolean" && typeof v.film === "boolean") return { xray: v.xray, film: v.film };
  } catch {
    /* corrupt value: use defaults */
  }
  return DEFAULT_VIEW;
}

function setFilm(on: boolean): void {
  renderer.style = on ? "film" : "solid";
  $("#btnFilm").setAttribute("aria-checked", on ? "true" : "false");
  updateModeSwitches();
  $("#stage").classList.toggle("film", on);
  split?.repaint();
  saveView();
  renderer.requestRender();
}

/** PNG of the view with the selected structure's name and the data attribution burnt in. */
function saveImage(): void {
  if (!atlas) return;
  renderer.draw();
  const src = renderer.canvas;
  const out = document.createElement("canvas");
  out.width = src.width;
  out.height = src.height;
  const ctx = out.getContext("2d")!;
  ctx.drawImage(src, 0, 0);
  const s = out.height / 900;
  const dark = renderer.style === "film" || currentTheme() === "dark";
  const face = getComputedStyle(document.body).fontFamily; // the typeface chosen in the settings
  // Side letters, as on a film: a picture that leaves the app still says which side is which.
  ctx.fillStyle = dark ? "rgba(200,208,216,0.6)" : "rgba(92,107,122,0.6)";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.font = `600 ${Math.round(30 * s)}px ${face}`;
  for (const [edge, side] of shownEdges()) {
    const x = edge === "left" ? 36 * s : edge === "right" ? out.width - 36 * s : out.width / 2;
    const y = edge === "top" ? 36 * s : edge === "bottom" ? out.height - 60 * s : out.height / 2;
    ctx.fillText(side, x, y);
  }
  // Names of the layers, or of the parts of one layer with their lines.
  const px = out.width / Math.max(1, src.clientWidth);
  ctx.font = `600 ${Math.round(13 * px)}px ${face}`;
  ctx.lineWidth = px;
  for (const m of split.marks()) {
    ctx.fillStyle = ctx.strokeStyle = dark ? "#efe8da" : "#1d2733";
    if (m.line) {
      ctx.beginPath();
      ctx.moveTo(m.line[0] * px, m.line[1] * px);
      ctx.lineTo(m.line[2] * px, m.line[3] * px);
      ctx.stroke();
    }
    if (m.path) {
      ctx.save();
      ctx.scale(px, px);
      ctx.strokeStyle = ctx.fillStyle = m.path.color;
      ctx.lineWidth = 1.8;
      ctx.stroke(new Path2D(m.path.line));
      ctx.fill(new Path2D(m.path.head));
      ctx.restore();
      // The text breaks the line, as on screen.
      const w = ctx.measureText(m.text).width + 12 * px;
      ctx.save();
      ctx.fillStyle = dark ? "#1e252e" : "#e7ecf1";
      ctx.fillRect(m.x * px - w / 2, (m.y - 9) * px, w, 18 * px);
      ctx.restore();
    }
    ctx.textAlign = m.align;
    const inset = m.align === "right" ? -6 : m.align === "left" ? 6 : 0;
    ctx.fillText(m.text, (m.x + inset) * px, m.y * px);
  }
  ctx.textAlign = "left";
  ctx.textBaseline = "bottom";
  if (selection >= 0) {
    const label = bothNames(selection);
    ctx.font = `600 ${Math.round(26 * s)}px ${face}`;
    ctx.fillStyle = dark ? "#efe8da" : "#1d2733";
    ctx.fillText(label, 24 * s, out.height - 44 * s);
  }
  ctx.font = `${Math.round(13 * s)}px ${face}`;
  ctx.fillStyle = dark ? "rgba(230,225,214,0.75)" : "rgba(30,40,50,0.7)";
  ctx.fillText(`${atlas.index.attribution ?? ""} · ${tr("app.title")} — ${tr("app.sub")}`, 24 * s, out.height - 18 * s);
  const name = selection >= 0 ? atlas.concepts[selection].name.replace(/[^a-z0-9]+/gi, "-") : "view";
  const a = el("a", { href: out.toDataURL("image/png"), download: `anatomy-${name}.png` });
  document.body.appendChild(a);
  a.click();
  a.remove();
}

function isolateSelection(): void {
  if (!atlas) return;
  if (isolateSnap) {
    restoreIsolation();
    return;
  }
  if (selection < 0) return;
  isolate(selection);
  focusSelection();
}

/** Leave only this structure on screen, remembering what was shown before the first "Isolate". */
function isolate(ci: number): void {
  isolateSnap ??= { hidden: userHidden.slice(), cat: { ...catOn } };
  isolated = ci;
  splitDismissed = false;
  const keep = new Set(atlas!.concepts[ci].el);
  atlas!.elements.forEach((_, i) => {
    userHidden[i] = keep.has(i) ? 0 : 1;
  });
  ensureVisible(keep);
  applyVisibility();
  paintMark();
  updateActions();
  updateSplitHint();
}

// ======================= layers of one structure =======================

/** Where the camera was before the layers were laid out. */
let splitCamera: SessionCamera = { yaw: 0, pitch: 0, dist: 1, target: [0, 0, 0] };
let planCache: { atlas: Atlas; plans: Map<number, Plan | null> } | null = null;

function planOf(ci: number): Plan | null {
  if (!atlas || ci < 0) return null;
  if (planCache?.atlas !== atlas) planCache = { atlas, plans: new Map() };
  const known = planCache.plans.get(ci);
  if (known !== undefined) return known;
  const plan = planFor(atlas, ci);
  planCache.plans.set(ci, plan);
  return plan;
}

/** An isolated structure whole on screen, which resting the pointer on it will take apart. */
const splitReady = (): boolean => mode === "explore" && isolateSnap !== null && !split.plan && !splitDismissed && planOf(isolated) !== null;

function openSplit(ci: number, layer = -1): void {
  const plan = planOf(ci);
  if (!plan) return;
  if (planeKind() !== "none") setPlane("none");
  if (selection !== ci) select(ci);
  if (!isolateSnap || isolated !== ci) {
    isolate(ci);
    focusSelection();
  }
  const { yaw, pitch, dist, target } = renderer.goal;
  splitCamera = { yaw, pitch, dist, target: [...target] };
  $("#hoverTip").hidden = true;
  // Solid colours tell the layers apart; the X-ray look comes back with the whole structure.
  renderer.xray = false;
  updateModeSwitches();
  split.start(plan, Number.isFinite(layer) ? layer : -1);
  renderer.selected.fill(0);
  focused = true;
  updateActions();
}

/** The way of looking to keep when the layers go: the user's own, not the slant the stack took. */
function splitLook(): { yaw: number; pitch: number } {
  const { yaw, pitch } = split.leaning() ? splitCamera : renderer.goal;
  return { yaw, pitch };
}

function closeSplit(): void {
  splitDismissed = true;
  const look = splitLook();
  split.close(true);
  renderer.animateTo({ ...renderer.goal, ...look, dist: renderer.distAt(splitCamera.dist), target: [...splitCamera.target] }, 620);
}

/** With the layers apart, let go of the part picked, else of the layer looked at. False if there is neither. */
function splitBack(): boolean {
  if (selection >= 0 && selection !== split.plan!.ci) select(split.plan!.ci);
  else if (split.active >= 0) split.show(-1);
  else return false;
  return true;
}

/** The card's button, the bar's button and the L key. */
function toggleSplit(): void {
  if (split.open) closeSplit();
  else if (mode === "explore") openSplit(cardSubject());
}

/** What the card describes: the structure on screen in layers, or else the one selected. */
const cardSubject = (): number => (split.open ? split.plan!.ci : selection);

function renderSplitCard(): void {
  const ci = cardSubject();
  split.renderPanel(planOf(ci), ci);
}

/** The line over an isolated structure that says it comes apart. */
function updateSplitHint(): void {
  const hint = $("#splitHint");
  const plan = mode === "explore" && isolateSnap && !split.open ? planOf(isolated) : null;
  hint.hidden = !plan;
  if (!plan) return;
  const touch = window.matchMedia("(hover: none)").matches;
  hint.textContent = tr(splitDismissed ? "split.hintAgain" : touch ? "split.hintTouch" : "split.hint", { n: plan.layers.length });
}

/** Show again what "Isolate" hid, leaving the camera and the selection alone. */
function endIsolation(): void {
  if (!isolateSnap) return;
  userHidden.set(isolateSnap.hidden);
  Object.assign(catOn, isolateSnap.cat);
  isolateSnap = null;
  isolated = -1;
  if (selection >= 0) ensureVisible(atlas!.concepts[selection].el);
  applyVisibility();
  paintMark();
}

/** Undo "Isolate": show what was visible before it and step back out to that view. */
function restoreIsolation(): void {
  if (!atlas || !isolateSnap) return;
  split.close(false);
  endIsolation();
  focused = false;
  renderer.frame(visibleBox(), true, true);
  updateActions();
  showInspector();
}

function hideSelection(): void {
  if (!atlas || selection < 0) return;
  split.close(false);
  for (const e of atlas.concepts[selection].el) userHidden[e] = 1;
  applyVisibility();
  clearSelection();
}

// ---- narrow screens: the two side panels become drawers ----
function openDrawer(side: "left" | "right"): void {
  const app = $("#app");
  app.dataset.left = side === "left" ? "open" : "closed";
  app.dataset.right = side === "right" ? "open" : "closed";
  $("#btnPanels").setAttribute("aria-expanded", String(side === "left"));
  $("#btnInfo").setAttribute("aria-expanded", String(side === "right"));
  $("#scrim").hidden = false;
}
function closeDrawers(): void {
  const app = $("#app");
  app.dataset.left = "closed";
  app.dataset.right = "closed";
  $("#btnPanels").setAttribute("aria-expanded", "false");
  $("#btnInfo").setAttribute("aria-expanded", "false");
  $("#scrim").hidden = true;
}

// ---- "Tools" dropdown: X-ray, film, save image, atlas data, about ----
/** The sidebar's display-mode switches show plainly which look is on. */
function updateModeSwitches(): void {
  const xray = renderer.xray;
  const film = renderer.style === "film";
  // "Basic" is simply neither look: it is on exactly when X-ray and film are both off.
  for (const [id, on] of [["#btnBasic", !xray && !film], ["#btnXray", xray], ["#btnFilm", film]] as const) {
    $(id).setAttribute("aria-checked", on ? "true" : "false");
  }
}

// ---- sex: male (BodyParts3D) or female (Human Reference Atlas) body ----
/** The sex shown, or being loaded. */
let currentSex: Sex = "male";

function updateSexSwitch(sex: Sex): void {
  currentSex = sex;
  for (const b of $$<HTMLButtonElement>("[data-sex]")) {
    b.setAttribute("aria-checked", b.dataset.sex === sex ? "true" : "false");
  }
}

function setSex(sex: Sex): void {
  if (currentSex === sex) return;
  const want = sourceById(store.get(SEX_SOURCE_KEY + sex));
  const source = want?.sex === sex ? want : sourceById(DEFAULT_BY_SEX[sex])!;
  history.replaceState(null, "", source.id === DEFAULT_SOURCE ? location.pathname : `#atlas=${source.id}`);
  void loadSource(source);
}

// ---- sidebar: a list of tools; pressing one slides its page in, the page's title slides back to the list ----
let sideTab = "layers";

const sideItem = (tab: string): HTMLElement | undefined => $$(".side-item").find((b) => b.dataset.tab === tab);

/** Put a tool's controls on the page, whether or not the page is in view. */
function showTab(tab: string): void {
  if (!sideItem(tab)) return;
  sideTab = tab;
  for (const p of $$(".pane")) p.hidden = p.dataset.pane !== tab;
  nameSidePage();
  if (tab === "tree" && selection >= 0) revealInTree(selection);
}

/** The page's title, and the film list, which is written in the current language. */
function nameSidePage(): void {
  $("#sideTitle").textContent = sideItem(sideTab)!.textContent!.trim();
  if (sideTab === "films") {
    films.renderMenu($("#filmMenu"), (id) => openFilms(id));
  }
}

/** The sidebar is folded down to its icons (never in the drawer of a narrow screen). */
let sideMini = false;
/** Counts the moves, so one that was overtaken by the next does not settle the layout. */
let sideMove = 0;

function nameSideToggle(): void {
  const btn = $("#sideToggle");
  btn.title = tr(sideMini ? "side.expand" : "side.collapse");
  btn.setAttribute("aria-label", btn.title);
  btn.setAttribute("aria-expanded", String(!sideMini));
  // With only the icons left, their names come up on hover.
  for (const b of $$(".side-item")) b.title = sideMini ? b.textContent!.trim() : "";
}

/**
 * Fold the sidebar down to its icons, or unfold it. While it moves, the 3D view has its larger size and only shifts
 * along; the layout (and the canvas) changes size once: before folding, or after unfolding.
 */
function setSideMini(mini: boolean, animate = true): void {
  if (mini === sideMini) return;
  sideMini = mini;
  const move = ++sideMove;
  const app = $("#app");
  const settle = (roomy: boolean, moving: boolean): void => {
    app.classList.add("side-still");
    app.classList.toggle("side-roomy", roomy);
    app.classList.toggle("side-moving", moving);
    renderer.renderNow();
    void getComputedStyle($("#stage")).getPropertyValue("--shift"); // take this as the start of the move
    app.classList.remove("side-still");
  };
  if (!animate) {
    app.classList.toggle("side-mini", mini);
    settle(mini, false);
  } else {
    if (mini && !app.classList.contains("side-roomy")) settle(true, true);
    app.classList.add("side-moving");
    app.classList.toggle("side-mini", mini);
    const moves = [...$("#sidebar").getAnimations(), ...$("#stage").getAnimations()];
    void Promise.allSettled(moves.map((a) => a.finished)).then(() => {
      if (move === sideMove) settle(sideMini, false);
    });
  }
  nameSideToggle();
}

function toggleSideMini(): void {
  setSideMini(!sideMini);
  store.set(MINI_KEY, sideMini ? "1" : "");
}

function openSidePage(tab: string): void {
  if (mode === "catalog" && tab !== "catalog") setMode("explore");
  $("#sidebar").classList.add("in-page");
  showTab(tab);
  tabStore.set(PAGE_KEY, tab);
  if (sideMini) toggleSideMini();
  $("#sideBack").focus({ preventScroll: true });
  if (tab === "catalog") openCatalog();
}

function closeSidePage(): void {
  if (mode === "catalog") setMode("explore");
  $("#sidebar").classList.remove("in-page");
  tabStore.set(PAGE_KEY, "");
  sideItem(sideTab)!.focus({ preventScroll: true });
}

function setTreeKind(kind: TreeKind): void {
  treeKind = kind;
  for (const b of $$("[data-tree]")) b.classList.toggle("on", b.dataset.tree === kind);
  buildTree();
}

function bindUI(): void {
  // Exactly one is on; male is the default, so switching female off returns to it.
  $("#sexMale").addEventListener("click", () => setSex("male"));
  $("#sexFemale").addEventListener("click", () => setSex(currentSex === "female" ? "male" : "female"));
  $("#modeExplore").addEventListener("click", () => setMode("explore"));
  $("#modeQuiz").addEventListener("click", () => setMode("quiz"));
  $("#modeFilm").addEventListener("click", () => openFilms());
  for (const b of $$("[data-view]")) b.addEventListener("click", () => renderer.view(b.dataset.view as ViewName));
  $("#btnReset").addEventListener("click", resetAll);
  $("#btnBasic").addEventListener("click", () => {
    setXray(false);
    setFilm(false);
  });
  $("#btnXray").addEventListener("click", () => setXray(!renderer.xray));
  $("#btnFilm").addEventListener("click", () => setFilm(renderer.style !== "film"));
  bindSettings();
  $("#statusLab").addEventListener("click", () => openSettings("about"));
  $("#orientSources").addEventListener("click", () => {
    showSettingsSection("about");
    for (const s of $$("[data-src-sex]")) toggleSources(s, s.dataset.srcSex === "orient");
    $('[data-src-sex="orient"]').scrollIntoView({ block: "start" });
    $("#srcBtnOrient").focus({ preventScroll: true });
  });
  $("#splitHint").addEventListener("click", () => openSplit(isolated));
  $("#btnShowHidden").addEventListener("click", () => {
    split.close(false);
    userHidden.fill(0);
    isolateSnap = null;
    isolated = -1;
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
  $("#sideBack").addEventListener("click", closeSidePage);
  $("#sideToggle").addEventListener("click", toggleSideMini);
  window.matchMedia("(max-width: 900px)").addEventListener("change", (e) => setSideMini(!e.matches && store.get(MINI_KEY) === "1", false));
  $("#tree").addEventListener("keydown", treeKey);
  for (const b of $$("[data-tree]")) {
    b.addEventListener("click", () => {
      setTreeKind(b.dataset.tree as TreeKind);
      if (selection >= 0) revealInTree(selection);
    });
  }

  for (const r of $$<HTMLInputElement>('input[name="plane"]')) r.addEventListener("change", () => setPlane(r.value as PlaneKind));
  $("#planePos").addEventListener("input", () => {
    updatePlane();
    // Seen end-on, the view goes along with the cut, so slices keep their size as they do on CT.
    if (atlas && planeKind() === "axial" && Math.abs(renderer.camera.pitch) > 1) {
      renderer.slideRange = null;
      renderer.setHeight(planeHeight(atlas.index.bbox));
    }
  });
  $("#planeFlip").addEventListener("change", updatePlane);

  $("#actFocus").addEventListener("click", toggleFocus);
  $("#actIsolate").addEventListener("click", isolateSelection);
  $("#actSplit").addEventListener("click", toggleSplit);
  $("#aiBtn").addEventListener("click", () => void explainWithAi());

  const s = $<HTMLInputElement>("#search");
  s.addEventListener("input", () => {
    active = 0;
    renderResults();
  });
  s.addEventListener("keydown", (e) => {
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
      s.value = "";
      renderResults();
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

  $("#quizStart").addEventListener("click", quizStart);
  $("#quizNext").addEventListener("click", quizNext);
  $("#quizSkip").addEventListener("click", () => {
    quiz.missed.push(quiz.cur);
    quizNext();
  });
  $("#quizStop").addEventListener("click", () => (quiz.i > 0 || quiz.answered ? quizFinish() : quizReset()));
  $("#quizAgain").addEventListener("click", quizReset);
  $("#mirrorToggle").addEventListener("change", applyVisibility);

  document.addEventListener("keydown", (e) => {
    const t = e.target as HTMLElement;
    if (t.matches?.("input, select, textarea") && (t as HTMLInputElement).type !== "radio" && (t as HTMLInputElement).type !== "checkbox") return;
    if (document.querySelector("dialog[open]")) return;
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const k = e.key;
    if (mode === "catalog") {
      if (catalog.key(e)) e.preventDefault();
      else if (k === "?") openSettings("keys");
      return;
    }
    if (mode === "film") {
      // Keys that change layers or the look would fight with the film.
      if (films.key(e)) e.preventDefault();
      else if (k === "?") openSettings("keys");
      return;
    }
    if (k === "/") {
      e.preventDefault();
      s.focus();
    } else if (k === "?") openSettings("keys");
    else if (k === "Escape") {
      if ($("#scrim").hidden === false) closeDrawers();
      else if (split.open) {
        // One step back at a time: the part, the layer, all layers, the whole structure.
        if (!splitBack()) closeSplit();
      }
      else if (mode === "explore" && isolateSnap) restoreIsolation();
      else if (mode === "explore") clearSelection();
    } else if (k === "f" || k === "F") toggleFocus();
    else if ((k === "i" || k === "I") && mode === "explore") isolateSelection();
    else if (k === "l" || k === "L") toggleSplit();
    else if ((k === "[" || k === "]") && split.open) split.step(k === "[" ? -1 : 1);
    else if ((k === "h" || k === "H") && mode === "explore") hideSelection();
    else if (k === "a" || k === "A") resetAll();
    else if (k === "x" || k === "X") setXray(!renderer.xray);
    else if (k === "r" || k === "R") setFilm(renderer.style !== "film");
    else if (k >= "1" && k <= "4") renderer.view((["front", "back", "left", "right"] as const)[Number(k) - 1]);
    else if (k === "Enter" && mode === "quiz" && !$("#quizNext").hidden) quizNext();
    else if (k === "+" || k === "=") {
      renderer.zoom(0.8);
      wakeStageNav();
    } else if (k === "-" || k === "_") {
      renderer.zoom(1.25);
      wakeStageNav();
    }
    else if (k.startsWith("Arrow") && !e.defaultPrevented && (t === document.body || t.id === "viewport")) {
      // Arrows on the model: left/right spin, up/down move the view up or down the body.
      e.preventDefault();
      wakeStageNav();
      if (k === "ArrowLeft" || k === "ArrowRight") renderer.orbit(k === "ArrowLeft" ? -40 : 40);
      else if (split.open) split.scrollBy(k === "ArrowUp" ? 60 : -60);
      else {
        updateSlideRange();
        renderer.slide(k === "ArrowUp" ? 40 : -40);
      }
    }
  });

  // Following a deep link inside the page (e.g. pasted #s=...) re-selects.
  window.addEventListener("hashchange", () => {
    if (!atlas) return;
    const p = hashParams();
    const want = sourceById(p.get("atlas")) ?? sourceById(DEFAULT_SOURCE)!;
    if (loaded && want.id !== loaded.source.id) {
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
    const target = sid ? atlas.findById(sid) : q ? (atlas.search(q, 1)[0] ?? -1) : -1;
    if (target < 0) return;
    if (mode !== "explore") setMode("explore");
    const layers = p.get("layers");
    if (layers) openSplit(target, Number(layers) - 1);
    else if (target !== selection) select(target, { focus: true });
  });
}

// ======================= boot =======================

function boot(): void {
  applyI18n();
  try {
    renderer = new AtlasRenderer($<HTMLCanvasElement>("#viewport"));
  } catch {
    showLoading(tr("stage.noGl"), null);
    return;
  }
  split = new SplitView(
    {
      renderer,
      body: () => (atlas && loaded ? { atlas, geometry: loaded.geometry } : null),
      locale: () => locale,
      nameOf,
      selection: () => selection,
      select: (ci) => select(ci),
      toggle: toggleSplit,
      elsewhere: (source, id) => {
        const s = sourceById(source);
        if (!s) return;
        history.replaceState(null, "", `#atlas=${source}&s=${id}&layers=all`);
        void loadSource(s);
      },
      refreshVisibility: applyVisibility,
      arrangement: () => (store.get(ARRANGE_KEY) === "grid" ? "grid" : "stack"),
      setArrangement: (a: Arrangement) => store.set(ARRANGE_KEY, a),
      listOpen: () => store.get(LAYER_LIST_KEY) !== "shut",
      setListOpen: (open: boolean) => store.set(LAYER_LIST_KEY, open ? "open" : "shut"),
      changed: () => {
        if (!split.open) {
          renderer.xray = quiz.userXray;
          updateModeSwitches();
        }
        paintMark();
        if (mode === "explore" && selection >= 0) {
          renderSplitCard();
          updateActions();
        }
        updateSplitHint();
        writeHash();
        touchSession();
      },
    },
    $("#stage"),
    $("#splitCard"),
  );
  renderer.beforeDraw = () => split.beforeDraw();
  applyTheme(resolveTheme(themePref));
  darkQuery.addEventListener("change", () => {
    if (themePref === "auto") applyTheme(resolveTheme("auto"));
  });
  renderer.onFrame = () => {
    positionPin();
    syncOrientation();
    syncStageNav();
    if (mode === "film") films.overlay();
    split.draw();
    touchSession(); // whatever changes the picture is part of the view
  };
  films = new FilmPlayer(
    {
      renderer,
      body: () => (atlas && loaded ? { atlas, geometry: loaded.geometry } : null),
      locale: () => locale,
      explore: (ci) => {
        setMode("explore");
        select(ci, { focus: true });
      },
      showLayers: () => {
        applyVisibility();
        applyTheme(currentTheme());
      },
      leave: () => setMode("explore"),
      changed: () => {
        writeHash();
        nameSidePage(); // films watched to the end are marked in the list
      },
      store,
    },
    $("#stage"),
    $("#film"),
  );
  catalog = new CatalogView(
    {
      locale: () => locale,
      show: showCatalogModel,
      inAtlas: (fma) => (atlas?.findById(`FMA${fma}`) ?? -1) >= 0,
      explore: (fma) => {
        const ci = atlas?.findById(`FMA${fma}`) ?? -1;
        setMode("explore");
        if (ci >= 0) select(ci, { focus: true });
      },
      zoom: (img) => (viewer ??= new ImageViewer(tr)).open(img),
      changed: () => {
        if (mode !== "catalog") return;
        $("#app").dataset.catalog = $("#catalogStage").classList.contains("bp-over3d") ? "model" : "list";
        writeHash();
      },
      narrow: isNarrow,
      drawer: (side) => (side ? openDrawer(side) : closeDrawers()),
      store,
    },
    $("#catalogPane"),
    $("#catalogStage"),
    $("#catalogDetail"),
  );
  bindStageNav();
  for (const p of PANES) bindPaneResizer(p);
  bindStage();
  bindUI();
  const page = tabStore.get(PAGE_KEY) ?? "";
  $("#sidebar").classList.toggle("in-page", Boolean(sideItem(page)));
  showTab(sideItem(page) ? page : sideTab);
  const linked = hashParams();
  if (linked.has("catalog")) pendingCatalog = linked.get("catalog");
  else if (page === "catalog" && !linked.has("s") && !linked.has("film")) pendingCatalog = "";
  nameSideToggle();
  setSideMini(!isNarrow() && store.get(MINI_KEY) === "1", false);
  bindSession();
  const view = loadView();
  setXray(view.xray);
  setFilm(view.film);
  for (const b of $$("[data-go]")) {
    b.addEventListener("click", () => {
      // Ids to try in order: the male atlas uses FMA ids, the female one mostly UBERON ids.
      const ci = b.dataset.go!.split(/\s+/).map((id) => atlas?.findById(id) ?? -1).find((i) => i >= 0) ?? -1;
      if (ci >= 0) select(ci, { focus: true });
    });
  }
  void loadSource(pickSource());
  (window as unknown as { __atlasDebug: unknown }).__atlasDebug = {
    get atlas() {
      return atlas;
    },
    get renderer() {
      return renderer;
    },
    select,
  };
}

boot();
