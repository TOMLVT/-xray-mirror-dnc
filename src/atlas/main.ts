// Anatomy Atlas 3D: UI controller. Behaviour follows Open Anatomy Atlas (MIT,
// Cognition Lab SNU Chennai) and adds what X-Ray Mirror needs: Vietnamese /
// English UI, light and dark themes, a compact offline atlas, a radiograph
// film look, AI explanations, deep links and touch gestures.
import "./atlas.css";
import type { Locale } from "../core/types";
import { STORAGE_KEY, loadSettings, saveSettings } from "../core/settings";
import { at, categoryLabel, hasKey, type AtlasKey } from "./i18n";
import { ATLAS_SOURCES, DEFAULT_SOURCE, fetchAtlas, sourceById, type AtlasSource, type LoadedAtlas } from "./loader";
import { mirrorEntry } from "./mirrorLink";
import { Atlas, HIDDEN_BY_DEFAULT, elementColor, sectionPlane, shuffle, type Rgb, type TreeKind } from "./model";
import { AtlasRenderer, type ViewName } from "./renderer";
import { wikiSummary } from "./wiki";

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
const EYE =
  '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M2 12s3.6-6.5 10-6.5S22 12 22 12s-3.6 6.5-10 6.5S2 12 2 12z"/><circle cx="12" cy="12" r="2.8"/></svg>';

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

// ======================= state =======================

const SOURCE_KEY = "xr_atlas_source";
const THEME_KEY = "xr_atlas_theme";
const BEST_KEY = "xr_atlas_quiz_best";
const VIEW_KEY = "xr_atlas_view";
const INSP_KEY = "xr_atlas_insp_w";
/** First visit: X-ray on, solid (not film) colours. The user's later choice is remembered. */
const DEFAULT_VIEW = { xray: true, film: false };

let settings = loadSettings(storage);
// The atlas opens in Vietnamese unless the user has already chosen a language (here or in the mirror).
let locale: Locale = storage?.getItem(STORAGE_KEY) ? settings.locale : "vi";
let renderer: AtlasRenderer;
let atlas: Atlas | null = null;
let loaded: LoadedAtlas | null = null;
let catOn: Record<string, boolean> = {};
let userHidden = new Uint8Array(0);
let selection = -1;
let treeKind: TreeKind = "partof";
let mode: "explore" | "quiz" = "explore";
let loadToken = 0;
const treeRows = new Map<number, { row: HTMLElement; eye: HTMLElement }[]>();
const fmt = (n: number): string => n.toLocaleString(locale === "vi" ? "vi-VN" : "en-US");
const tr = (key: AtlasKey, vars?: Record<string, string | number>): string => at(locale, key, vars);
const catName = (k: string): string => categoryLabel(locale, k, atlas?.categories[k]?.label ?? k);
const isNarrow = (): boolean => window.matchMedia("(max-width: 900px)").matches;
const coarse = window.matchMedia("(pointer: coarse)").matches;

// ======================= i18n & theme =======================

function applyI18n(): void {
  document.documentElement.lang = locale;
  if (renderer) updateModeSwitches();
  document.title = `${tr("app.title")} · X-Ray Mirror`;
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
  $("#stageHint").textContent = tr(coarse ? "stage.hintTouch" : "stage.hint");
  applyThemeLabel();
}

function setLocale(next: Locale): void {
  if (next === locale) return;
  locale = next;
  settings = { ...loadSettings(storage), locale };
  saveSettings(storage, settings);
  applyI18n();
  if (!atlas) return;
  buildLayers();
  applyVisibility();
  showInspector();
  updateStatus();
  if (mode === "quiz" && !$("#quizRun").hidden) quizAsk(true);
  if ($<HTMLDialogElement>("#dataDialog").open) renderAtlasList();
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
  store.set(THEME_KEY, theme);
  document.querySelector<HTMLMetaElement>('meta[name="theme-color"]')!.content = theme === "dark" ? "#1e252e" : "#eef2f6";
  if (renderer) {
    renderer.background = theme === "dark" ? [0.118, 0.145, 0.18] : [0.905, 0.925, 0.945];
    renderer.selColor = theme === "dark" ? [0.56, 0.86, 0.8] : [0.05, 0.62, 0.58];
    renderer.requestRender();
  }
  applyThemeLabel();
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
  const p = new URLSearchParams();
  if (loaded.source.id !== DEFAULT_SOURCE) p.set("atlas", loaded.source.id);
  if (selection >= 0 && mode === "explore") p.set("s", atlas.concepts[selection].id);
  const h = p.toString();
  history.replaceState(null, "", h ? `#${h}` : location.pathname + location.search);
}

function pickSource(): AtlasSource {
  return sourceById(hashParams().get("atlas")) ?? sourceById(store.get(SOURCE_KEY)) ?? sourceById(DEFAULT_SOURCE)!;
}

async function loadSource(source: AtlasSource): Promise<void> {
  const token = ++loadToken;
  const title = tr(`src.${source.id}.title` as AtlasKey);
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
  if (mode === "quiz") quizReset();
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
  const p = hashParams();
  const sid = p.get("s");
  const q = p.get("q");
  let target = sid ? atlas.findById(sid) : -1;
  if (target < 0 && q) target = atlas.search(q, 1)[0] ?? -1;
  if (target >= 0) select(target, { focus: true });
  else showInspector();
  writeHash();
}

// ======================= visibility =======================

function applyVisibility(): void {
  if (!atlas) return;
  const v = renderer.visible;
  let hidden = 0;
  const mirrorsOn = $<HTMLInputElement>("#mirrorToggle").checked;
  atlas.elements.forEach((e, i) => {
    const on = catOn[e.t] !== false && (mirrorsOn || !e.m);
    v[i] = on && !userHidden[i] ? 1 : 0;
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

function buildTree(): void {
  if (!atlas) return;
  const ul = $("#tree");
  ul.textContent = "";
  treeRows.clear();
  const roots = atlas.roots(treeKind);
  for (const r of roots) ul.appendChild(treeNode(r));
  if (roots.length <= 2) for (const li of ul.querySelectorAll<HTMLElement>(":scope > li")) expandNode(li);
  markTree();
}

function treeNode(ci: number): HTMLElement {
  const a = atlas!;
  const c = a.concepts[ci];
  const kids = a.children(ci, treeKind);
  const li = el("li", { role: "treeitem", "data-ci": String(ci) });
  const caret = el("button", { type: "button", class: `caret${kids.length ? "" : " leaf"}`, text: "▸", "aria-label": tr("tree.expand"), tabindex: kids.length ? "0" : "-1" });
  const eye = el("button", { type: "button", class: "eye", html: EYE, title: tr("tree.eye") });
  const label = el("button", { type: "button", class: "label", text: a.displayName(ci), title: a.displayName(ci) });
  const row = el("div", { class: "row" }, [caret, eye, label, el("span", { class: "cnt", text: c.el.length > 1 ? String(c.el.length) : "" })]);
  li.appendChild(row);
  if (kids.length) {
    li.setAttribute("aria-expanded", "false");
    caret.addEventListener("click", () => (li.getAttribute("aria-expanded") === "true" ? collapseNode(li) : expandNode(li)));
  }
  eye.addEventListener("click", () => toggleConcept(ci));
  label.addEventListener("click", () => {
    select(ci, { focus: true, reveal: false });
    if (isNarrow()) closeDrawers();
  });
  if (!treeRows.has(ci)) treeRows.set(ci, []);
  treeRows.get(ci)!.push({ row, eye });
  updateEye(ci, eye);
  return li;
}

function expandNode(li: HTMLElement): void {
  const ci = Number(li.dataset.ci);
  if (!li.querySelector(":scope > ul")) {
    const ul = el("ul", { role: "group" });
    for (const k of atlas!.children(ci, treeKind)) ul.appendChild(treeNode(k));
    li.appendChild(ul);
    markTree();
  }
  li.querySelector<HTMLElement>(":scope > ul")!.hidden = false;
  li.setAttribute("aria-expanded", "true");
  li.querySelector(":scope > .row .caret")!.textContent = "▾";
}

function collapseNode(li: HTMLElement): void {
  const ul = li.querySelector<HTMLElement>(":scope > ul");
  if (ul) ul.hidden = true;
  li.setAttribute("aria-expanded", "false");
  li.querySelector(":scope > .row .caret")!.textContent = "▸";
}

function updateEye(ci: number, eye: HTMLElement): void {
  const els = atlas!.concepts[ci].el;
  let vis = 0;
  for (const e of els) vis += renderer.visible[e];
  eye.classList.toggle("off", vis === 0);
  eye.classList.toggle("part", vis > 0 && vis < els.length);
}

function refreshEyes(): void {
  for (const [ci, rows] of treeRows) for (const r of rows) updateEye(ci, r.eye);
}

function toggleConcept(ci: number): void {
  const els = atlas!.concepts[ci].el;
  if (els.some((e) => renderer.visible[e])) for (const e of els) userHidden[e] = 1;
  else ensureVisible(els);
  applyVisibility();
}

function markTree(): void {
  for (const r of $$("#tree .row.sel")) r.classList.remove("sel");
  for (const r of treeRows.get(selection) ?? []) r.row.classList.add("sel");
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
  if (last && !$('[data-pane="tree"]').hidden) last.querySelector(".row")!.scrollIntoView({ block: "nearest" });
}

// ======================= selection & inspector =======================

function select(ci: number, { focus = false, reveal = true }: { focus?: boolean; reveal?: boolean } = {}): void {
  if (!atlas) return;
  if (ci == null || ci < 0) {
    clearSelection();
    return;
  }
  selection = ci;
  $("#hoverTip").hidden = true;
  const els = atlas.concepts[ci].el;
  if (els.some((e) => !renderer.visible[e])) {
    ensureVisible(els);
    applyVisibility();
  }
  renderer.selected.fill(0);
  for (const e of els) renderer.selected[e] = 1;
  renderer.requestRender();
  showInspector();
  if (reveal) revealInTree(ci);
  else markTree();
  if (focus) focusSelection();
  writeHash();
}

function clearSelection(): void {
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
  const els = selection >= 0 ? atlas.concepts[selection].el.filter((e) => renderer.visible[e]) : [];
  if (!els.length) {
    renderer.frame(visibleBox());
    return;
  }
  frameWithContext(els, 1.4);
}

function showInspector(): void {
  const quizOn = mode === "quiz";
  $("#quiz").hidden = !quizOn;
  const has = Boolean(atlas) && !quizOn && selection >= 0;
  $("#inspectEmpty").hidden = quizOn || has;
  if (!has) $("#inspector").scrollTop = 0;
  $("#tag").hidden = !has;
  $("#wiki").hidden = !has;
  $("#ai").hidden = !has;
  $("#pin").hidden = !has;
  $("#mirrorRef").hidden = true;
  if (!has || !atlas) return;

  const a = atlas;
  const ci = selection;
  const c = a.concepts[ci];
  const name = a.displayName(ci);
  $("#tagName").textContent = name;
  const mirror = mirrorEntry(c.name);
  const local = locale === "vi" ? viLabel(ci) : "";
  $("#tagLocal").textContent = local;
  $("#tagLocal").hidden = !local;
  const fma = a.fmaId(ci);
  $("#tagId").textContent = fma ? tr("insp.fma", { id: fma }) : "";
  $("#tagId").hidden = !fma;
  const gl = a.glossaryOf(ci);
  $("#tagLatin").textContent = gl?.la ?? "";
  $("#tagLatin").hidden = !gl?.la;
  const note = a.mirrorNote(ci);
  $("#tagNote").textContent = note === "copy" ? tr("insp.mirrorCopy") : note === "source" ? tr("insp.mirrorSource") : "";
  $("#tagNote").hidden = !note;
  const cat = a.categoryOf(ci);
  $("#tagSwatch").style.background = cssColor(a.categories[cat]?.color ?? [0.8, 0.5, 0.52]);
  $("#tagCat").textContent = catName(cat);
  $("#tagCount").textContent = c.el.length > 1 ? tr("insp.parts", { n: fmt(c.el.length) }) : "";
  const path = $("#tagPath");
  path.textContent = "";
  for (const p of a.breadcrumb(ci, "partof")) {
    path.appendChild(el("li", {}, el("button", { type: "button", text: a.displayName(p), onclick: () => select(p, { focus: true }) })));
  }
  if (mirror) {
    $("#mirrorRef").hidden = false;
    $("#mirrorRefText").textContent = `${mirror.name[locale]}: ${mirror.desc[locale]}`;
  }
  $("#pin span").textContent = local || name;
  resetAi();
  void loadWiki(ci);
  positionPin();
}

let wikiToken = 0;
async function loadWiki(ci: number): Promise<void> {
  const tok = ++wikiToken;
  const a = atlas!;
  const text = $("#wikiText");
  const link = $<HTMLAnchorElement>("#wikiLink");
  const img = $<HTMLImageElement>("#wikiImg");
  const src = $("#wikiSource");
  img.hidden = true;
  link.hidden = true;
  src.textContent = "";
  const gl = a.glossaryOf(ci);
  // Offline definition (Z-Anatomy glossary) is English; in Vietnamese prefer the online article.
  if (gl?.def?.text && locale === "en") {
    text.textContent = gl.def.text;
    if (gl.def.url) {
      link.href = gl.def.url;
      link.textContent = tr("wiki.readFull");
      link.hidden = false;
    }
    src.textContent = tr("wiki.glossary");
    return;
  }
  text.textContent = tr("wiki.loading");
  try {
    const s = await wikiSummary(a.concepts[ci].name, locale);
    if (tok !== wikiToken) return;
    if (!s) {
      if (gl?.def?.text) {
        text.textContent = gl.def.text;
        src.textContent = tr("wiki.glossary");
      } else text.textContent = tr("wiki.none");
      return;
    }
    text.textContent = s.extract;
    link.href = s.url;
    link.textContent = tr("wiki.read", { title: s.title });
    link.hidden = false;
    if (locale === "vi" && s.lang === "en") src.textContent = tr("wiki.fallbackEn");
    if (s.thumb) {
      img.src = s.thumb;
      img.alt = s.title;
      img.hidden = false;
    }
  } catch {
    if (tok !== wikiToken) return;
    if (gl?.def?.text) {
      text.textContent = gl.def.text;
      src.textContent = tr("wiki.glossary");
    } else text.textContent = tr("wiki.offline");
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
  const p = b && renderer.project([(b[0] + b[3]) / 2, b[4], (b[2] + b[5]) / 2]);
  const stage = $("#stage");
  if (!p || p[0] < 0 || p[1] < 0 || p[0] > stage.clientWidth || p[1] > stage.clientHeight) {
    pin.hidden = true;
    return;
  }
  pin.hidden = false;
  pin.style.left = `${p[0]}px`;
  pin.style.top = `${p[1]}px`;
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
const aiCache = new Map<string, Explanation>();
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
    // Vietnamese name under the English one: always in Vietnamese, and in English when the query
    // only matched the Vietnamese name (so it is clear why the row is there).
    const vi = viLabel(ci);
    const showVi = vi && (locale === "vi" || !atlas!.matchesEnglish(ci, q));
    const li = el("li", { role: "option", "aria-selected": i === active ? "true" : "false" }, [
      el("span", { class: "n", text: atlas!.displayName(ci) }),
      showVi ? el("span", { class: "v", text: vi }) : null,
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
  const m = mirrorEntry(atlas.concepts[ci].name);
  if (m) return m.name.vi;
  return atlas.viComplete[ci] ? atlas.viNames[ci] : "";
}

function pickResult(i: number): void {
  const ci = results[i];
  if (ci === undefined) return;
  const input = $<HTMLInputElement>("#search");
  input.value = "";
  renderResults();
  input.blur();
  if (mode === "quiz") setMode("explore");
  select(ci, { focus: true });
}

// ======================= sections =======================

type PlaneKind = "none" | "axial" | "coronal" | "sagittal";
const planeKind = (): PlaneKind => ($$<HTMLInputElement>('input[name="plane"]').find((r) => r.checked)?.value as PlaneKind) ?? "none";

function setPlane(kind: PlaneKind): void {
  for (const r of $$<HTMLInputElement>('input[name="plane"]')) r.checked = r.value === kind;
  const off = kind === "none";
  $<HTMLInputElement>("#planePos").disabled = off;
  $<HTMLInputElement>("#planeFlip").disabled = off;
  if (!off) {
    $<HTMLInputElement>("#planePos").value = "500";
    renderer.view(kind === "sagittal" ? "left" : "front");
    if (kind === "axial") renderer.animateTo({ ...renderer.camera, yaw: 0.35, pitch: 0.75, target: [...renderer.camera.target] });
  }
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
  type: "find" as "find" | "name",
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
  const m = locale === "vi" ? mirrorEntry(a.concepts[ci].name) : null;
  return m ? `${a.displayName(ci)} (${m.name.vi})` : a.displayName(ci);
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
  quiz.type = ($$<HTMLInputElement>('input[name="qtype"]').find((r) => r.checked)?.value as "find" | "name") ?? "find";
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
      renderer.frame(a.index.bbox);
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

function setMode(m: "explore" | "quiz"): void {
  mode = m;
  $("#modeExplore").classList.toggle("on", m === "explore");
  $("#modeQuiz").classList.toggle("on", m === "quiz");
  $("#modeExplore").setAttribute("aria-selected", String(m === "explore"));
  $("#modeQuiz").setAttribute("aria-selected", String(m === "quiz"));
  $("#hoverTip").hidden = true;
  if (m === "quiz") {
    selection = -1;
    markTree();
    quizReset();
    if (isNarrow()) openDrawer("right");
  } else {
    renderer.selected.fill(0);
    setXray(quiz.userXray);
  }
  showInspector();
  writeHash();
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
            $<HTMLDialogElement>("#dataDialog").close();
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

function openDataDialog(): void {
  $("#dlError").textContent = "";
  renderAtlasList();
  const dlg = $<HTMLDialogElement>("#dataDialog");
  if (!dlg.open) dlg.showModal();
}

function openAbout(): void {
  const i = atlas?.index;
  $("#aboutData").textContent = i ? `${i.name} ${i.version}. ${i.attribution ?? ""}. ${i.license ?? ""}.` : "";
  $<HTMLDialogElement>("#aboutDialog").showModal();
}

// ======================= input =======================

/** The slide gesture keeps the view centre between the lowest and highest visible structure. */
function updateSlideRange(): void {
  const b = visibleBox();
  renderer.slideRange = b ? [b[1], b[4]] : null;
}

const NAV_STEPS = 1000;

/** The rail at the stage's right edge: zoom buttons and a head-to-feet height slider. */
function bindStageNav(): void {
  const rail = $<HTMLInputElement>("#navHeight");
  rail.addEventListener("pointerdown", updateSlideRange);
  rail.addEventListener("focus", updateSlideRange);
  rail.addEventListener("input", () => {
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
    renderer.camera.pitch = 0.02;
    renderer.frame(visibleBox());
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

// ---- resizable right panel ----
const INSP_MIN = 280;

function inspMax(): number {
  return Math.max(INSP_MIN, Math.min(820, Math.round(window.innerWidth * 0.55)));
}

function setInspWidth(w: number | null, save = true): void {
  const app = $("#app");
  const handle = $("#inspResizer");
  if (w === null) {
    app.style.removeProperty("--insp-w");
    if (save) store.set(INSP_KEY, "");
    handle.removeAttribute("aria-valuenow");
    return;
  }
  const v = Math.round(Math.max(INSP_MIN, Math.min(inspMax(), w)));
  app.style.setProperty("--insp-w", `${v}px`);
  handle.setAttribute("aria-valuenow", String(v));
  handle.setAttribute("aria-valuemin", String(INSP_MIN));
  handle.setAttribute("aria-valuemax", String(inspMax()));
  if (save) store.set(INSP_KEY, String(v));
}

function bindInspResizer(): void {
  const handle = $("#inspResizer");
  const insp = $("#inspector");
  const saved = Number(store.get(INSP_KEY));
  if (saved > 0) setInspWidth(saved, false);
  let drag: { x: number; w: number } | null = null;
  handle.addEventListener("pointerdown", (e) => {
    if (e.button !== 0) return;
    e.preventDefault();
    handle.setPointerCapture(e.pointerId);
    drag = { x: e.clientX, w: insp.getBoundingClientRect().width };
    handle.classList.add("active");
    document.body.classList.add("resizing-insp");
  });
  handle.addEventListener("pointermove", (e) => {
    if (drag) setInspWidth(drag.w + (drag.x - e.clientX), false); // dragging left widens
  });
  const end = (): void => {
    if (!drag) return;
    drag = null;
    handle.classList.remove("active");
    document.body.classList.remove("resizing-insp");
    setInspWidth(insp.getBoundingClientRect().width);
  };
  handle.addEventListener("pointerup", end);
  handle.addEventListener("pointercancel", end);
  handle.addEventListener("dblclick", () => setInspWidth(null));
  handle.addEventListener("keydown", (e) => {
    const step = e.shiftKey ? 60 : 20;
    const w = insp.getBoundingClientRect().width;
    if (e.key === "ArrowLeft") setInspWidth(w + step);
    else if (e.key === "ArrowRight") setInspWidth(w - step);
    else if (e.key === "Home") setInspWidth(INSP_MIN);
    else if (e.key === "End") setInspWidth(inspMax());
    else return;
    e.preventDefault();
    e.stopPropagation();
  });
  // Keep a saved width valid when the window shrinks.
  window.addEventListener("resize", () => {
    const cur = parseFloat($("#app").style.getPropertyValue("--insp-w"));
    if (cur > inspMax()) setInspWidth(inspMax(), false);
  });
}

function bindStage(): void {
  const canvas = $<HTMLCanvasElement>("#viewport");
  const pointers = new Map<number, { x: number; y: number }>();
  // Left drag: sideways spins the body 360°, up/down slides it under the fixed view centre.
  // Right drag or Shift+drag: tilt to look from above or below.
  let drag: { x: number; y: number; btn: number; tilt: boolean; moved: boolean; axis: "h" | "v" | "both" | null } | null = null;
  let pinch: { dist: number; mx: number; my: number } | null = null;
  let hoverTimer = 0;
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
    $("#hoverTip").hidden = true;
    if (pointers.size === 2) {
      pinch = pinchState();
      if (drag) drag.moved = true; // a second finger cancels the tap
      return;
    }
    drag = { x: e.clientX, y: e.clientY, btn: e.button, tilt: e.button !== 0 || e.shiftKey, moved: false, axis: null };
    updateSlideRange();
  });
  canvas.addEventListener("pointermove", (e) => {
    if (pointers.has(e.pointerId)) pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pinch && pointers.size >= 2) {
      const s = pinchState();
      renderer.slide(s.my - pinch.my); // two fingers: slide up/down and pinch to zoom
      if (s.dist > 0 && pinch.dist > 0) renderer.zoom(pinch.dist / s.dist);
      pinch = s;
      return;
    }
    if (drag) {
      const dx = e.clientX - drag.x;
      const dy = e.clientY - drag.y;
      if (!drag.moved && Math.hypot(dx, dy) < (e.pointerType === "touch" ? 8 : 3)) return;
      drag.moved = true;
      canvas.classList.add("dragging");
      drag.x = e.clientX;
      drag.y = e.clientY;
      if (drag.tilt) renderer.tilt(dx, dy);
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
    if (mode === "quiz" || !atlas || e.pointerType === "touch") return; // hovering would give answers away
    clearTimeout(hoverTimer);
    hoverTimer = window.setTimeout(
      () => {
        if (!atlas) return;
        const i = renderer.pick(e.clientX, e.clientY);
        const tip = $("#hoverTip");
        if (i < 0) {
          tip.hidden = true;
          return;
        }
        const r = canvas.getBoundingClientRect();
        const ci = atlas.conceptOf(i);
        const m = locale === "vi" ? mirrorEntry(atlas.concepts[ci].name) : null;
        tip.textContent = m ? `${atlas.displayName(ci)} · ${m.name.vi}` : atlas.displayName(ci);
        tip.style.left = `${e.clientX - r.left}px`;
        tip.style.top = `${e.clientY - r.top}px`;
        tip.hidden = false;
      },
      atlas.index.counts.triangles > 4e6 ? 220 : 80,
    );
  });
  canvas.addEventListener("pointerleave", () => {
    clearTimeout(hoverTimer);
    $("#hoverTip").hidden = true;
  });
  const end = (e: PointerEvent): void => {
    pointers.delete(e.pointerId);
    if (pointers.size < 2) pinch = null;
    canvas.classList.remove("dragging");
    if (pointers.size > 0) return;
    if (drag && !drag.moved && drag.btn === 0 && atlas && e.type === "pointerup") {
      const i = renderer.pick(e.clientX, e.clientY);
      const now = performance.now();
      const dbl = e.pointerType === "touch" && now - lastTap.t < 320 && Math.hypot(e.clientX - lastTap.x, e.clientY - lastTap.y) < 30;
      lastTap = { t: now, x: e.clientX, y: e.clientY };
      if (mode === "quiz") quizPick(i);
      else if (dbl) {
        if (i >= 0) select(atlas.conceptOf(i), { focus: true });
        else renderer.frame(visibleBox());
      } else if (i < 0) clearSelection();
      else select(atlas.conceptOf(i));
    }
    drag = null;
  };
  canvas.addEventListener("pointerup", end);
  canvas.addEventListener("pointercancel", end);
  canvas.addEventListener("dblclick", (e) => {
    if (mode === "quiz" || !atlas) return;
    const i = renderer.pick(e.clientX, e.clientY);
    if (i >= 0) select(atlas.conceptOf(i), { focus: true });
    else renderer.frame(visibleBox());
  });
  canvas.addEventListener(
    "wheel",
    (e) => {
      e.preventDefault();
      renderer.zoom(Math.exp(e.deltaY * 0.0012));
    },
    { passive: false },
  );
}

function resetAll(): void {
  if (!atlas) return;
  userHidden.fill(0);
  for (const k of Object.keys(catOn)) catOn[k] = !HIDDEN_BY_DEFAULT.has(k);
  setXray(DEFAULT_VIEW.xray);
  setFilm(DEFAULT_VIEW.film);
  setPlane("none");
  if (mode === "explore") clearSelection();
  applyVisibility();
  renderer.camera.yaw = 0;
  renderer.camera.pitch = 0.05;
  renderer.frame(atlas.index.bbox);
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
  ctx.textBaseline = "bottom";
  if (selection >= 0) {
    const name = atlas.displayName(selection);
    const m = locale === "vi" ? mirrorEntry(atlas.concepts[selection].name) : null;
    ctx.font = `600 ${Math.round(26 * s)}px Charter, Georgia, serif`;
    ctx.fillStyle = dark ? "#efe8da" : "#1d2733";
    ctx.fillText(m ? `${name} · ${m.name.vi}` : name, 24 * s, out.height - 44 * s);
  }
  ctx.font = `${Math.round(13 * s)}px system-ui, sans-serif`;
  ctx.fillStyle = dark ? "rgba(230,225,214,0.75)" : "rgba(30,40,50,0.7)";
  ctx.fillText(`${atlas.index.attribution ?? ""} · ${tr("app.title")} — X-Ray Mirror (DNC)`, 24 * s, out.height - 18 * s);
  const name = selection >= 0 ? atlas.concepts[selection].name.replace(/[^a-z0-9]+/gi, "-") : "view";
  const a = el("a", { href: out.toDataURL("image/png"), download: `anatomy-${name}.png` });
  document.body.appendChild(a);
  a.click();
  a.remove();
}

function isolateSelection(): void {
  if (!atlas || selection < 0) return;
  const keep = new Set(atlas.concepts[selection].el);
  atlas.elements.forEach((_, i) => {
    userHidden[i] = keep.has(i) ? 0 : 1;
  });
  ensureVisible(keep);
  applyVisibility();
  focusSelection();
}

function hideSelection(): void {
  if (!atlas || selection < 0) return;
  for (const e of atlas.concepts[selection].el) userHidden[e] = 1;
  applyVisibility();
  clearSelection();
}

async function copyLink(): Promise<void> {
  writeHash();
  const btn = $("#actLink");
  try {
    await navigator.clipboard.writeText(location.href);
    btn.classList.add("done");
    btn.title = tr("insp.copied");
    setTimeout(() => {
      btn.classList.remove("done");
      btn.title = tr("insp.copyLink");
    }, 1400);
  } catch {
    /* clipboard blocked: the address bar already holds the link */
  }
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
  for (const [id, on] of [["#btnXray", renderer.xray], ["#btnFilm", renderer.style === "film"]] as const) {
    $(`${id} .vmode-state`).textContent = tr(on ? "vm.on" : "vm.off");
  }
}

function openToolsMenu(focusFirst = false): void {
  $("#toolsList").hidden = false;
  $("#btnTools").setAttribute("aria-expanded", "true");
  if (focusFirst) $$<HTMLButtonElement>("#toolsList [role^=menuitem]")[0]?.focus();
}

function closeToolsMenu(returnFocus = false): void {
  if ($("#toolsList").hidden) return;
  $("#toolsList").hidden = true;
  $("#btnTools").setAttribute("aria-expanded", "false");
  if (returnFocus) $("#btnTools").focus();
}

function bindToolsMenu(): void {
  const btn = $("#btnTools");
  const list = $("#toolsList");
  btn.addEventListener("click", () => (list.hidden ? openToolsMenu() : closeToolsMenu()));
  btn.addEventListener("keydown", (e) => {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      openToolsMenu(true);
    }
  });
  list.addEventListener("keydown", (e) => {
    const items = $$<HTMLButtonElement>("#toolsList [role^=menuitem]");
    const i = items.indexOf(document.activeElement as HTMLButtonElement);
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      items[(i + (e.key === "ArrowDown" ? 1 : -1) + items.length) % items.length].focus();
    } else if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      closeToolsMenu(true);
    } else if (e.key === "Tab") closeToolsMenu();
  });
  document.addEventListener("pointerdown", (e) => {
    if (!$("#toolsMenu").contains(e.target as Node)) closeToolsMenu();
  });
}

function bindUI(): void {
  $("#modeExplore").addEventListener("click", () => setMode("explore"));
  $("#modeQuiz").addEventListener("click", () => setMode("quiz"));
  for (const b of $$("[data-view]")) b.addEventListener("click", () => renderer.view(b.dataset.view as ViewName));
  $("#btnReset").addEventListener("click", resetAll);
  $("#btnXray").addEventListener("click", () => setXray(!renderer.xray));
  $("#btnFilm").addEventListener("click", () => setFilm(renderer.style !== "film"));
  $("#btnShot").addEventListener("click", () => {
    closeToolsMenu();
    saveImage();
  });
  $("#btnData").addEventListener("click", () => {
    closeToolsMenu();
    openDataDialog();
  });
  bindToolsMenu();
  $("#btnHelp").addEventListener("click", () => $<HTMLDialogElement>("#helpDialog").showModal());
  $("#btnAbout").addEventListener("click", () => {
    closeToolsMenu();
    openAbout();
  });
  $("#statusLab").addEventListener("click", openAbout);
  $("#btnShowHidden").addEventListener("click", () => {
    userHidden.fill(0);
    applyVisibility();
  });
  for (const b of $$("[data-lang]")) b.addEventListener("click", () => setLocale(b.dataset.lang as Locale));
  $("#themeToggle").addEventListener("click", () => applyTheme(currentTheme() === "dark" ? "light" : "dark"));
  $("#btnPanels").addEventListener("click", () => ($("#app").dataset.left === "open" ? closeDrawers() : openDrawer("left")));
  $("#btnInfo").addEventListener("click", () => ($("#app").dataset.right === "open" ? closeDrawers() : openDrawer("right")));
  $("#scrim").addEventListener("click", closeDrawers);

  for (const t of $$(".tab")) {
    t.addEventListener("click", () => {
      for (const x of $$(".tab")) x.classList.toggle("on", x === t);
      for (const p of $$(".pane")) p.hidden = p.dataset.pane !== t.dataset.tab;
      if (t.dataset.tab === "tree" && selection >= 0) revealInTree(selection);
    });
  }
  for (const b of $$("[data-tree]")) {
    b.addEventListener("click", () => {
      treeKind = b.dataset.tree as TreeKind;
      for (const x of $$("[data-tree]")) x.classList.toggle("on", x === b);
      buildTree();
      if (selection >= 0) revealInTree(selection);
    });
  }

  for (const r of $$<HTMLInputElement>('input[name="plane"]')) r.addEventListener("change", () => setPlane(r.value as PlaneKind));
  $("#planePos").addEventListener("input", updatePlane);
  $("#planeFlip").addEventListener("change", updatePlane);

  $("#actFocus").addEventListener("click", focusSelection);
  $("#actIsolate").addEventListener("click", isolateSelection);
  $("#actHide").addEventListener("click", hideSelection);
  $("#actLink").addEventListener("click", () => void copyLink());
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
    if (k === "/") {
      e.preventDefault();
      s.focus();
    } else if (k === "?") $<HTMLDialogElement>("#helpDialog").showModal();
    else if (k === "Escape") {
      if (!$("#toolsList").hidden) closeToolsMenu(true);
      else if ($("#scrim").hidden === false) closeDrawers();
      else if (mode === "explore") clearSelection();
    } else if (k === "f" || k === "F") focusSelection();
    else if ((k === "i" || k === "I") && mode === "explore") isolateSelection();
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
    const sid = p.get("s");
    const q = p.get("q");
    const target = sid ? atlas.findById(sid) : q ? (atlas.search(q, 1)[0] ?? -1) : -1;
    if (target < 0) return;
    if (mode === "quiz") setMode("explore");
    if (target !== selection) select(target, { focus: true });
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
  applyTheme(currentTheme());
  renderer.onFrame = () => {
    positionPin();
    syncStageNav();
  };
  bindStageNav();
  bindInspResizer();
  bindStage();
  bindUI();
  const view = loadView();
  setXray(view.xray);
  setFilm(view.film);
  for (const b of $$("[data-go]")) {
    b.addEventListener("click", () => {
      const ci = atlas?.findById(b.dataset.go!) ?? -1;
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
