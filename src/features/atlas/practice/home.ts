/** The list of practice files, in place of the model: recent, starred, templates and trash. */

import { $, el } from "../app/dom";
import { batchHash, writeHash } from "../app/address";
import { isNarrow, state, tr } from "../app/state";
import { store } from "../app/storage";
import { confirmDialog } from "../ui/confirm";
import { inlineEdit } from "../ui/inlineEdit";
import { type MenuAt, openMenu } from "../ui/menu";
import { syncSegPill } from "../ui/segSlider";
import { copyFile, createFromTemplate, filesChanged, goHome, openFile, renameFile, scheduleThumbRepair, sexOf, starFiles, trashFiles } from "./controller";
import { download, takeIn } from "./disk";
import { icon } from "./icons";
import { activePage, listFiles, paginate, paginationRange, type PageSlice, type PracticeFile, RECENT_PAGE_SIZE, type SortKey, timeAgo, TRASH_PAGE_SIZE } from "./model";
import { renderPracticePane } from "./panel";
import { practiceStore } from "./store";
import { type Template, templateName, templateNote, TEMPLATES, templateThumb } from "./templates";

export type Section = "recent" | "starred" | "templates" | "trash";
const SECTIONS: readonly Section[] = ["recent", "starred", "templates", "trash"];
type Body = "all" | "male" | "female";

const LAYOUT_KEY = "xr_atlas_files_layout";
const SORT_KEY = "xr_atlas_files_sort";
const BANNER_KEY = "xr_atlas_files_banner"; // "shut": the row of templates was closed

let section: Section = "recent";
let query = "";
let body: Body = "all";
let first = 0; // of the templates in the banner
const pageBySection: Partial<Record<Section, number>> = { recent: 1, trash: 1 };
let picked = new Set<string>();

const pageSizeOf = (s: Section): number | null =>
  s === "recent" ? RECENT_PAGE_SIZE : s === "trash" ? TRASH_PAGE_SIZE : null;

function resetPage(s: Section = section): void {
  if (pageSizeOf(s) !== null) pageBySection[s] = 1;
}
/** Where a range picked with Shift starts. */
let anchor: string | null = null;

const CHEV_LEFT = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15 6l-6 6 6 6"/></svg>';
const CHEV_RIGHT = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 6l6 6-6 6"/></svg>';
const MORE_POCKET =
  '<svg viewBox="0 0 300 64" preserveAspectRatio="none" aria-hidden="true"><path d="M0,0 H68 C98,0 106,38 150,38 C194,38 202,0 232,0 H300 V64 H0 Z"/></svg>';

const layout = (): "grid" | "list" => (store.get(LAYOUT_KEY) === "list" ? "list" : "grid");
const sort = (): SortKey => {
  const v = store.get(SORT_KEY);
  return v === "edited" || v === "name" ? v : "viewed";
};

export const homeSection = (): Section => section;
export const homeQuery = (): string => query;

export function setHomeQuery(q: string): void {
  query = q;
  pageBySection.recent = 1;
  pageBySection.trash = 1;
  if (state.mode !== "home") goHome();
  if (section === "templates") section = "recent";
  renderHome();
}

export function openHomeSection(id: string | null): void {
  const next = SECTIONS.find((s) => s === id) ?? "recent";
  if (next !== section) {
    picked.clear();
    resetPage(next);
    $("#homeStage").scrollTop = 0;
  }
  section = next;
  batchHash(() => {
    if (state.mode !== "home") goHome();
    renderHome();
    renderPracticePane();
    writeHash();
  });
  void practiceStore.refresh();
}

const listed = (): PracticeFile[] =>
  listFiles(
    practiceStore.all().filter((f) => (section === "trash") === (f.trashed !== null) && (section !== "starred" || f.starred) && (body === "all" || sexOf(f) === body)),
    { query, sort: sort(), locale: state.locale },
  );

// ---- drawing ----

export function renderHome(): void {
  if (state.mode !== "home") return;
  const page = $("#homeStage");
  if (page.querySelector(".inline-edit")) return;
  const top = page.scrollTop;
  renderHead();
  page.textContent = "";
  if (section === "templates") {
    page.append(el("p", { class: "home-lead", text: tr("practice.templatesLead") }), el("div", { class: "file-grid" }, TEMPLATES.map((t) => templateCard(t))));
    return;
  }
  if (section === "recent" && !query && store.get(BANNER_KEY) !== "shut") page.appendChild(banner());
  const files = listed();
  const size = pageSizeOf(section);
  const paged = size ? paginate(files, pageBySection[section] ?? 1, size) : null;
  if (paged) pageBySection[section] = paged.page;
  const shown = paged ? paged.items : files;
  picked = new Set([...picked].filter((id) => shown.some((f) => f.id === id)));
  page.appendChild(bar(files.length));
  if (!files.length) page.appendChild(nothing());
  else if (layout() === "list") page.appendChild(table(shown));
  else page.appendChild(el("div", { class: "file-grid", role: "listbox", "aria-multiselectable": "true", "aria-label": tr(`practice.${section}`) }, shown.map(fileCard)));
  if (paged && paged.pages > 1) page.appendChild(pager(paged));
  page.scrollTop = top;
  showPicked();
  scheduleThumbRepair();
}

function goPage(next: number): void {
  const size = pageSizeOf(section);
  if (!size) return;
  const files = listed();
  const clamped = paginate(files, next, size).page;
  if (clamped === (pageBySection[section] ?? 1)) return;
  pageBySection[section] = clamped;
  picked.clear();
  anchor = null;
  renderHome();
  const stage = $("#homeStage");
  const listBar = stage.querySelector<HTMLElement>(".home-bar");
  const top = listBar ? Math.max(0, listBar.offsetTop - 12) : 0;
  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) stage.scrollTop = top;
  else stage.scrollTo({ top, behavior: "smooth" });
}

function pager(slice: PageSlice<PracticeFile>): HTMLElement {
  const info = el("span", {
    class: "home-pager-info",
    text: tr("practice.pagerSummary", { from: slice.from, to: slice.to, total: slice.total }),
  });
  const nav = el("nav", { class: "home-pager-nav", "aria-label": tr("practice.pagerLabel") });
  const prev = el("button", {
    type: "button",
    class: "home-page-btn home-page-step",
    title: tr("practice.pagerPrev"),
    "aria-label": tr("practice.pagerPrev"),
    html: CHEV_LEFT,
  }) as HTMLButtonElement;
  prev.disabled = slice.page <= 1;
  prev.addEventListener("click", (e) => {
    e.stopPropagation();
    goPage(slice.page - 1);
  });
  nav.appendChild(prev);

  for (const token of paginationRange(slice.page, slice.pages)) {
    if (token === "...") {
      nav.appendChild(el("span", { class: "home-page-gap", "aria-hidden": "true", text: "…" }));
      continue;
    }
    const cur = token === slice.page;
    const btn = el("button", {
      type: "button",
      class: `home-page-btn${cur ? " on" : ""}`,
      text: String(token),
      "aria-label": tr("practice.pagerPage", { n: token }),
      ...(cur ? { "aria-current": "page" } : {}),
    });
    btn.addEventListener("click", (e) => {
      e.stopPropagation();
      goPage(token);
    });
    nav.appendChild(btn);
  }

  const next = el("button", {
    type: "button",
    class: "home-page-btn home-page-step",
    title: tr("practice.pagerNext"),
    "aria-label": tr("practice.pagerNext"),
    html: CHEV_RIGHT,
  }) as HTMLButtonElement;
  next.disabled = slice.page >= slice.pages;
  next.addEventListener("click", (e) => {
    e.stopPropagation();
    goPage(slice.page + 1);
  });
  nav.appendChild(next);

  const wrap = el("div", { class: "home-pager" }, [info, nav]);
  wrap.addEventListener("click", (e) => e.stopPropagation());
  return wrap;
}

function renderHead(): void {
  const head = $("#homeHead");
  head.textContent = "";
  head.appendChild(el("h1", { text: tr(`practice.${section}`) }));
}

function banner(): HTMLElement {
  const again = el("button", { type: "button", class: "mini-btn", title: tr("practice.others"), "aria-label": tr("practice.others"), html: icon("again") });
  again.addEventListener("click", () => {
    first = (first + 3) % TEMPLATES.length;
    renderHome();
  });
  const shut = el("button", { type: "button", class: "mini-btn", title: tr("practice.close"), "aria-label": tr("practice.close"), html: icon("close") });
  shut.addEventListener("click", () => {
    store.set(BANNER_KEY, "shut");
    renderHome();
  });
  const at = (i: number): Template => TEMPLATES[(first + i) % TEMPLATES.length];
  const more = el("button", { type: "button", class: "more-card", onclick: () => openHomeSection("templates") }, [
    el("span", { class: "more-pile" }, [
      ...[3, 4, 5].map((i) => el("img", { src: templateThumb(at(i)), alt: "", loading: "lazy" })),
      el("span", { class: "more-pocket", "aria-hidden": "true", html: MORE_POCKET }),
    ]),
    el("b", { text: tr("practice.moreTemplates") }),
  ]);
  return el("section", { class: "banner" }, [
    el("header", {}, [el("h2", { text: tr("practice.bannerTitle") }), again, shut]),
    el("div", { class: "banner-row" }, [...[0, 1, 2].map((i) => templateCard(at(i))), more]),
  ]);
}

function templateCard(t: Template): HTMLElement {
  return el("button", { type: "button", class: "tpl-card", "data-template": t.id, onclick: () => createFromTemplate(t.id) }, [
    el("span", { class: "tpl-thumb" }, [
      el("span", { class: "tpl-glass", "aria-hidden": "true" }),
      el("img", { src: templateThumb(t), alt: "", loading: "lazy" }),
    ]),
    el("b", { text: tr(templateName(t)) }),
    el("small", { text: tr(templateNote(t)) }),
  ]);
}

function bar(count: number): HTMLElement {
  const tabs = el("div", { class: "home-tabs", role: "tablist" });
  for (const b of ["all", "male", "female"] as const) {
    const n = el("button", { type: "button", role: "tab", class: b === body ? "on" : "", "aria-selected": String(b === body), text: tr(`practice.${b}`) });
    n.addEventListener("click", () => {
      body = b;
      resetPage();
      renderHome();
    });
    tabs.appendChild(n);
  }
  const by = el("button", { type: "button", class: "drop-btn", "aria-haspopup": "menu", html: icon("caret") });
  by.prepend(tr(`practice.by.${sort()}`));
  by.addEventListener("click", () =>
    openMenu(
      by,
      (["viewed", "edited", "name"] as const).map((k) => ({
        label: tr(`practice.by.${k}`),
        checked: k === sort(),
        run: () => {
          store.set(SORT_KEY, k);
          resetPage();
          renderHome();
        },
      })),
      true,
    ),
  );
  const ways = el("div", { class: "layout-btns", role: "group" });
  for (const w of ["grid", "list"] as const) {
    const b = el("button", { type: "button", class: w === layout() ? "on" : "", title: tr(`practice.${w}`), "aria-label": tr(`practice.${w}`), "aria-pressed": String(w === layout()), html: icon(w) });
    b.addEventListener("click", () => {
      store.set(LAYOUT_KEY, w);
      renderHome();
    });
    ways.appendChild(b);
  }
  const empty =
    section === "trash" && count
      ? el("button", { type: "button", class: "drop-btn", text: tr("practice.emptyTrash"), onclick: () => void destroy(practiceStore.all().filter((f) => f.trashed !== null)) })
      : null;
  const barEl = el("div", { class: "home-bar" }, [tabs, empty, by, ways]);
  syncSegPill(tabs, "home-tabs");
  syncSegPill(ways, "home-layout");
  return barEl;
}

const SEARCH_ICON =
  '<svg class="retro-ic" viewBox="1.8 1.8 20.4 20.4" aria-hidden="true"><path fill-rule="evenodd" clip-rule="evenodd" d="M10.7 3.4C14.7 3.4 17.9 6.6 17.9 10.6C17.9 14.6 14.7 17.8 10.7 17.8C6.7 17.8 3.5 14.6 3.5 10.6C3.5 6.6 6.7 3.4 10.7 3.4ZM10.4 5.2C7.4 5.2 5.2 7.5 5.2 10.4C5.2 13.3 7.5 15.6 10.4 15.6C13.3 15.6 15.6 13.3 15.6 10.4C15.6 7.5 13.3 5.2 10.4 5.2Z" fill="currentColor"/><path d="M15.8 15.8L20.4 20.4" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/></svg>';

function emptyIcon(what: "None" | "Trash" | "Star" | "Files"): string {
  if (what === "None") return SEARCH_ICON;
  if (what === "Trash") return icon("trash");
  if (what === "Star") return icon("star");
  return icon(body === "female" ? "female" : body === "male" ? "male" : "body");
}

function nothing(): HTMLElement {
  const what = query ? "None" : section === "trash" ? "Trash" : section === "starred" ? "Star" : "Files";
  return el("div", { class: "home-empty" }, [
    el("span", { class: "home-empty-ic", "aria-hidden": "true", html: emptyIcon(what) }),
    el("b", { text: tr(`practice.empty${what}`) }),
    el("p", { text: tr(`practice.empty${what}Lead`, { q: query }) }),
  ]);
}

function when(f: PracticeFile): string {
  const inTrash = section === "trash";
  const ago = timeAgo(inTrash ? f.trashed! : f.edited, Date.now(), state.locale) ?? tr("practice.justNow");
  return tr(inTrash ? "practice.trashedAgo" : "practice.editedAgo", { ago });
}

const sexIcon = (f: PracticeFile): HTMLElement => el("i", { class: `file-ic ${sexOf(f)}`, html: icon(sexOf(f)) });

function starButton(f: PracticeFile): HTMLElement | null {
  if (section === "trash") return null;
  const title = tr(f.starred ? "practice.unstar" : "practice.star");
  const b = el("button", { type: "button", class: f.starred ? "star on" : "star", title, "aria-label": title, "aria-pressed": String(f.starred), html: icon("star") });
  b.addEventListener("click", (e) => {
    e.stopPropagation();
    starFiles([f.id], !f.starred);
  });
  b.addEventListener("dblclick", (e) => e.stopPropagation());
  return b;
}

function fileCard(f: PracticeFile): HTMLElement {
  const pages = f.pages.length > 1 ? ` · ${tr("practice.nPages", { n: f.pages.length })}` : "";
  const card = el("article", { class: "file-card", "data-file": f.id, role: "option", tabindex: "0", "aria-label": f.name }, [
    el("div", { class: "file-pic" }, f.thumb ? el("img", { src: f.thumb, alt: "", draggable: "false", loading: "lazy", decoding: "async" }) : f.template ? el("img", { src: `./assets/practice/${encodeURIComponent(f.template)}.webp`, alt: "", draggable: "false", loading: "lazy", decoding: "async" }) : el("i", { html: icon(activePage(f).board ? "board" : "body") })),
    starButton(f),
    el("footer", {}, [sexIcon(f), el("div", {}, [el("b", { class: "file-name", text: f.name, title: f.name }), el("small", { text: when(f) + pages })])]),
  ]);
  bindFile(card, f);
  return card;
}

function table(files: PracticeFile[]): HTMLElement {
  const day = (t: number): string => new Date(t).toLocaleDateString(state.locale);
  const rows = files.map((f) => {
    const tr2 = el("tr", { class: "file-row", "data-file": f.id, tabindex: "0", "aria-label": f.name }, [
      el("td", {}, el("div", { class: "row-name" }, [f.thumb ? el("img", { src: f.thumb, alt: "", loading: "lazy", decoding: "async" }) : f.template ? el("img", { src: `./assets/practice/${encodeURIComponent(f.template)}.webp`, alt: "", loading: "lazy", decoding: "async" }) : sexIcon(f), el("b", { class: "file-name", text: f.name, title: f.name }), starButton(f)])),
      el("td", { text: tr(sexOf(f) === "female" ? "practice.female" : "practice.male") }),
      el("td", { text: String(f.pages.length) }),
      el("td", { text: when(f) }),
      el("td", { text: day(f.created) }),
    ]);
    bindFile(tr2, f);
    return tr2;
  });
  const heads = (["colName", "colBody", "pages", "colEdited", "colMade"] as const).map((k) => el("th", { scope: "col", text: tr(`practice.${k}`) }));
  return el("table", { class: "file-table" }, [el("thead", {}, el("tr", {}, heads)), el("tbody", {}, rows)]);
}

// ---- picking and opening ----

const nodes = (): HTMLElement[] => [...$("#homeStage").querySelectorAll<HTMLElement>("[data-file]")];

function showPicked(): void {
  for (const n of nodes()) {
    const on = picked.has(n.dataset.file!);
    n.classList.toggle("sel", on);
    n.setAttribute("aria-selected", String(on));
  }
}

function pick(id: string, e: { shiftKey: boolean; ctrlKey: boolean; metaKey: boolean }): void {
  const ids = nodes().map((n) => n.dataset.file!);
  if (e.shiftKey && anchor && ids.includes(anchor)) {
    const [a, b] = [ids.indexOf(anchor), ids.indexOf(id)].sort((x, y) => x - y);
    picked = new Set(ids.slice(a, b + 1));
  } else {
    if (e.ctrlKey || e.metaKey) {
      if (!picked.delete(id)) picked.add(id);
    } else picked = new Set([id]);
    anchor = id;
  }
  showPicked();
}

function open(f: PracticeFile, newTab = false): void {
  if (section === "trash") {
    openMenu(nodes().find((n) => n.dataset.file === f.id)!, [{ label: tr("practice.restore"), run: () => trashFiles([f.id], false) }]);
    return;
  }
  if (newTab) window.open(`${location.pathname}#file=${f.id}`, "_blank", "noopener");
  else openFile(f.id);
}

function rename(f: PracticeFile): void {
  const name = nodes().find((n) => n.dataset.file === f.id)?.querySelector<HTMLElement>(".file-name");
  if (name) inlineEdit(name, f.name, (text) => queueMicrotask(() => renameFile(f.id, text)), tr("practice.rename"));
}

/** One click picks, two open, as in any file browser; a finger opens at once. */
function bindFile(node: HTMLElement, f: PracticeFile): void {
  let touch = false;
  node.addEventListener("pointerdown", (e) => (touch = e.pointerType === "touch"));
  node.addEventListener("click", (e) => {
    e.stopPropagation();
    if (touch || isNarrow()) open(f);
    else pick(f.id, e);
  });
  node.addEventListener("dblclick", () => open(f));
  node.addEventListener("auxclick", (e) => e.button === 1 && section !== "trash" && open(f, true));
  node.addEventListener("contextmenu", (e) => {
    e.preventDefault();
    if (!picked.has(f.id)) pick(f.id, { shiftKey: false, ctrlKey: false, metaKey: false });
    fileMenu(f, { x: e.clientX, y: e.clientY });
  });
}

function fileMenu(f: PracticeFile, at: MenuAt): void {
  const ids = picked.has(f.id) ? [...picked] : [f.id];
  const files = ids.map((id) => practiceStore.get(id)).filter((x): x is PracticeFile => Boolean(x));
  const one = files.length === 1;
  if (section === "trash") {
    openMenu(at, [
      { label: tr("practice.restore"), run: () => trashFiles(ids, false) },
      "-",
      { label: tr("practice.destroy"), danger: true, run: () => void destroy(files) },
    ]);
    return;
  }
  openMenu(at, [
    one && { label: tr("practice.open"), keys: "Enter", run: () => open(f) },
    one && { label: tr("practice.openTab"), run: () => open(f, true) },
    "-",
    { label: tr(f.starred ? "practice.unstar" : "practice.star"), run: () => starFiles(ids, !f.starred) },
    one && { label: tr("practice.rename"), keys: "F2", run: () => rename(f) },
    {
      label: tr("practice.duplicate"),
      keys: "Ctrl+D",
      run: () => duplicate(ids),
    },
    { label: tr("practice.download"), run: () => download(files, one ? f.name : tr("practice.backupName")) },
    "-",
    { label: tr("practice.toTrash"), keys: "Del", danger: true, run: () => trashFiles(ids, true) },
  ]);
}

function duplicate(ids: readonly string[]): void {
  const copies = ids.map(copyFile).filter((x): x is PracticeFile => Boolean(x));
  if (section === "recent" && sort() !== "name") pageBySection.recent = 1;
  picked = new Set(copies.map((c) => c.id));
  filesChanged();
}

async function destroy(files: PracticeFile[]): Promise<void> {
  if (!files.length) return;
  const text = files.length === 1 ? tr("practice.destroyOne", { name: files[0].name }) : tr("practice.destroyMany", { n: files.length });
  if (!(await confirmDialog(tr("practice.destroy"), text, tr("practice.destroy")))) return;
  practiceStore.remove(files.map((f) => f.id));
  filesChanged();
}

/** Keys on the list of files. */
export function homeKey(e: KeyboardEvent): boolean {
  const ctrl = e.ctrlKey || e.metaKey;
  if (e.key === "/" && !ctrl) {
    document.querySelector<HTMLInputElement>("#homeSearch")?.focus();
    return true;
  }
  if (section === "templates" || e.altKey) return false;
  const all = nodes();
  const ids = all.map((n) => n.dataset.file!);
  if (ctrl && e.key.toLowerCase() === "a") {
    picked = new Set(ids);
    showPicked();
    return true;
  }
  if (e.key === "Escape" && picked.size) {
    picked.clear();
    showPicked();
    return true;
  }
  if (pageSizeOf(section) !== null && !ctrl && (e.key === "PageDown" || e.key === "PageUp")) {
    goPage((pageBySection[section] ?? 1) + (e.key === "PageDown" ? 1 : -1));
    return true;
  }
  if (e.key.startsWith("Arrow") && ids.length && !ctrl) {
    const last = [...picked].at(-1);
    const now = last ? ids.indexOf(last) : -1;
    const columns = all.filter((n) => n.offsetTop === all[0].offsetTop).length;
    const by = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -columns, ArrowDown: columns }[e.key] ?? 0;
    const to = all[now < 0 ? 0 : now + by];
    if (to) {
      pick(to.dataset.file!, { shiftKey: false, ctrlKey: false, metaKey: false });
      to.focus({ preventScroll: true });
      to.scrollIntoView({ block: "nearest" });
    }
    return true;
  }
  const focused = document.activeElement as HTMLElement | null;
  if (focused?.dataset.file && !picked.has(focused.dataset.file) && ["Enter", "F2", "Delete"].includes(e.key)) picked = new Set([focused.dataset.file]);
  else if (focused?.closest("button, a")) return false; // Enter on a button presses the button
  const files = [...picked].map((id) => practiceStore.get(id)).filter((f): f is PracticeFile => Boolean(f));
  if (!files.length) return false;
  if (e.key === "Enter" && !ctrl) open(files[0]);
  else if (e.key === "F2" && section !== "trash") rename(files[0]);
  else if (e.key === "Delete" || (e.key === "Backspace" && e.metaKey)) {
    if (section === "trash") void destroy(files);
    else trashFiles([...picked], true);
  } else if (ctrl && e.key.toLowerCase() === "d" && section !== "trash") duplicate([...picked]);
  else return false;
  return true;
}

export function bindHome(): void {
  const page = $("#homeStage");
  page.addEventListener("click", () => {
    picked.clear();
    showPicked();
  });
  // Files dropped anywhere on the list are taken in.
  page.addEventListener("dragover", (e) => {
    if (!e.dataTransfer?.types.includes("Files")) return;
    e.preventDefault();
    page.classList.add("drop");
  });
  page.addEventListener("dragleave", (e) => e.target === page && page.classList.remove("drop"));
  page.addEventListener("drop", (e) => {
    page.classList.remove("drop");
    if (!e.dataTransfer?.files.length) return;
    e.preventDefault();
    void takeIn([...e.dataTransfer.files]);
  });
}
