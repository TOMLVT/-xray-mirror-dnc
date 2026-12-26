/**
 * The practice file that is open: showing its pages, keeping what is done to them, and undo. While a file is open,
 * the view of the model belongs to its active page; the view of free exploring waits until it is closed.
 */

import { $, cssColor } from "../app/dom";
import { PAGE_KEY, tabStore } from "../app/storage";
import { logAtlasAction } from "../app/actionLog";
import { batchHash, hashParams, writeHash } from "../app/address";
import { loadSource } from "../app/loading";
import { setMode } from "../app/modes";
import { captureSession, checkSession, readSession, restoreSession, saveSession } from "../app/sessionStore";
import { state, tr } from "../app/state";
import { board, closeBoard, fitBoard, openBoard, withAll } from "../board/board";
import { showInBody } from "../board/inBody";
import type { Board } from "../board/model";
import { paintWords } from "../board/overlay";
import { DEFAULT_BY_SEX, DEFAULT_SOURCE, type Sex, sourceById } from "../data/loader";
import type { AtlasSession } from "../data/session";
import { quiz } from "../ui/quiz";
import { applyVisibility } from "../ui/layers";
import { renderCommentPins, renderCommentsPanel, syncCommentsBadge } from "../ui/comments";
import { showInspector } from "../ui/inspector";
import { openSidePage, showSidePage, showTab, sideTab } from "../ui/sidebar";
import { markTree } from "../ui/tree";
import { toast, toastDone } from "../ui/toast";
import { faceStage } from "../viewer/stagePage";
import { frameOpening } from "../viewer/openingView";
import { loadView, resetAll, setFilm, setXray } from "../viewer/viewStyle";
import { renderHome } from "./home";
import { renderMarks, selectMark } from "./marks";
import {
  activePage,
  boardSeenFrom,
  changeSource,
  cleanName,
  duplicateFile,
  duplicatePage,
  freeName,
  History,
  movePage,
  newFile,
  newPage,
  type PageState,
  pageState,
  type PracticeFile,
  removePage,
  restoreState,
  seenFrom,
  startLayers,
} from "./model";
import { nameDocument, renderPracticePane } from "./panel";
import { syncProps } from "./props";
import { practiceStore } from "./store";
import { layOutTemplate, TEMPLATE_SOURCE, templateName, TEMPLATES } from "./templates";
import { setTool } from "./tools";

/** The file waiting for its atlas. */
let pending: string | null = null;
/** The page of the sidebar that was open beside the file before a reload; it opens there again. */
let resumeTab: string | null = null;
export const resumeSidePage = (tab: string): void => void (resumeTab = tab || null);
/** Undo steps of the open file's pages, for as long as it is open. */
let histories = new Map<string, History>();
/** The view is being laid out by the program: nothing of it is the user's doing. */
let laying = false;
/** This tab shows what another one is doing to the file, and writes nothing until it is used again. */
let following = false;
for (const ev of ["focus", "pointerdown", "keydown"]) window.addEventListener(ev, () => (following = false), true);
/** While presenting, looking around changes nothing in the file. */
export let presenting = false;

export const viewLocked = (): boolean => laying || presenting;

// ---- opening and closing ----

/** What a link asks for before the atlas is there; the file's atlas decides which one to fetch. */
export function pendingFromAddress(): PracticeFile | null {
  const f = practiceStore.get(hashParams().get("file"));
  if (!f || f.trashed) return null;
  pending = f.id;
  return f;
}

/** The file to show on the atlas that has just been loaded, if there is one. */
export function fileFor(source: string): PracticeFile | null {
  const f = practiceStore.get(pending) ?? state.file;
  pending = null;
  return f?.source === source ? f : null;
}

/** Another atlas is on its way: the open file, which belongs to this one, is put away. */
export function leaveFileFor(source: string): void {
  if (pending && practiceStore.get(pending)?.source !== source) pending = null;
  if (state.file && state.file.source !== source) letGo();
}

export function openFile(id: string, opts?: { pageId?: string; keepTab?: boolean }): void {
  resumeTab = null;
  const f = practiceStore.get(id);
  if (!f || f.trashed) {
    toast(tr("practice.gone"));
    if (state.mode === "home") renderHome();
    return;
  }
  if (opts?.pageId && f.pages.some((p) => p.id === opts.pageId)) f.active = opts.pageId;
  batchHash(() => {
    if (state.mode !== "explore") setMode("explore");
    if (state.file?.id === id) {
      if (!opts?.keepTab) openSidePage("practice");
      return;
    }
    saveSession();
    if (state.file) letGo();
    if (state.atlas && state.loaded?.source.id === f.source) showFile(f);
    else {
      pending = f.id;
      const s = sourceById(f.source);
      if (s) void loadSource(s);
      else toast(tr("practice.noSource"));
    }
  });
}

/** What a page of the sidebar is called beside an open file; the one of the cut through the body is not there on a board. */
function besideFile(tab: string, onBoard: boolean): string {
  if (tab === "catalog") return "shelf";
  return tab === "layers" || (onBoard && tab === "sections") ? "practice" : tab;
}

/** Lay the file out on the model; its atlas is loaded. */
export function showFile(f: PracticeFile): void {
  histories = new Map();
  // After a reload, or with another body in the same file, the sidebar stays on its page.
  const kept = state.file?.id === f.id ? sideTab : resumeTab;
  resumeTab = null;
  state.file = f;
  f.viewed = Date.now();
  logAtlasAction("practice_open", "practice_file", f.id, { name: f.name, source: f.source });
  $("#app").dataset.file = "";
  if (state.mode !== "explore") setMode("explore");
  const page = activePage(f);
  const tab = kept && besideFile(kept, Boolean(page.board));
  if (tab) {
    const top = page.session?.scroll[tab] ?? 0; // laying the page out writes this anew
    if (tab !== sideTab) showTab(tab);
    showPage();
    $(`.pane[data-pane="${tab}"]`).scrollTop = top;
  } else {
    showPage();
    // An empty board wants something put on it.
    openSidePage(board.data && !board.data.items.length ? "tree" : "practice", false);
  }
  nameDocument();
  writeHash();
}

function letGo(): void {
  closeBoard();
  state.file = null;
  delete $("#app").dataset.file;
  selectMark(null);
  setTool("select");
  histories.clear();
  renderMarks();
  nameDocument();
  if (sideTab === "practice" || sideTab === "shelf") {
    showTab("layers");
    tabStore.set(PAGE_KEY, "layers");
  }
}

/** Put the file away and bring back the view of free exploring. */
export function closeFile(): void {
  if (!state.file) return;
  batchHash(() => {
    if (state.mode !== "explore") setMode("explore");
    saveSession();
    void practiceStore.flush();
    letGo();
    layOut({ session: readSession(), look: lookOf(loadView()), marks: [] });
    writeHash();
  });
}

/** The list of files, in place of the model. */
export function goHome(): void {
  if (state.mode === "home") return;
  batchHash(() => {
    if (state.file) closeFile();
    else saveSession();
    if (state.mode !== "explore") setMode("explore");
    setMode("home");
    showSidePage("practice");
  });
  void practiceStore.flush().then(() => practiceStore.refresh());
}

const lookOf = (v: { xray: boolean; film: boolean }): PageState["look"] => ({ xray: v.xray, film: v.film });
const seen = (): PageState["look"] => ({ xray: quiz.userXray, film: state.renderer.style === "film" });

/** Nothing picked, alone or in layers. */
function clearStage(keepMode = false): void {
  if (!keepMode && state.mode !== "explore") setMode("explore");
  state.split.close(false);
  state.isolateSnap = null;
  state.isolated = -1;
  state.selection = -1;
  state.renderer.selected.fill(0);
}

/** Put a board in place of the model. While presenting it is a copy, which goes at the end. */
function layBoard(b: Board, look: PageState["look"]): void {
  laying = true;
  try {
    clearStage();
    state.focused = false;
    setFilm(look.film);
    setXray(look.xray);
    markTree();
    openBoard(presenting ? structuredClone(b) : b);
    showInspector();
    if (presenting) fitBoard(undefined, true);
  } finally {
    laying = false;
  }
}

/** Bring the model to a state: what is shown, the cut, the look and the camera. */
function layOut(s: PageState, keepMode = false): void {
  laying = true;
  try {
    closeBoard();
    clearStage(keepMode);
    setFilm(s.look.film);
    const session = s.session && checkSession(s.session);
    if (session) {
      // The look first: a structure opened in layers puts X-ray aside for as long as it is open.
      setXray(s.look.xray);
      restoreSession(keepMode ? { ...session, mode: "explore", layers: null } : session);
    } else {
      if (s.session && !keepMode) toast(tr("practice.newData"));
      $<HTMLInputElement>("#mirrorToggle").checked = true;
      resetAll();
      setXray(s.look.xray);
      setFilm(s.look.film);
      state.renderer.jump(state.renderer.goal);
    }
  } finally {
    laying = false;
  }
}

/** Show the active page. `glide`: the camera travels there from where it is. */
function showPage(glide = false): void {
  const f = state.file!;
  if (f.source !== state.loaded?.source.id) return; // its body is still on the way
  const p = activePage(f);
  const { yaw, pitch, dist, target } = state.renderer.camera;
  const from = { yaw, pitch, dist, target: [...target] as [number, number, number] };
  selectMark(null);
  if (!p.board) faceStage(p, p.session?.camera);
  if (p.board) layBoard(p.board, p.look);
  else layOut(pageState(p));
  if (p.board) {
    /* the model has no part in it */
  } else if (f.template) {
    laying = true;
    layOutTemplate(f.template);
    laying = false;
    delete f.template;
  } else if (!p.session) {
    if (p.kept) {
      Object.assign(state.catOn, startLayers(p, state.catOn));
      applyVisibility();
    }
    frameOpening(false);
  }
  if (!presenting) {
    p.session = captureSession() ?? p.session;
    p.look = seen();
    const h = histories.get(p.id);
    if (h) h.rebase(pageState(p));
    else histories.set(p.id, new History(pageState(p)));
    if (!following) {
      if (!p.board && !board.inBody) f.thumb = picture() || f.thumb;
      practiceStore.put(f);
    }
  }
  if (glide && !state.split.open && !p.board) {
    const to = state.renderer.goal;
    const goal = { ...to, target: [...to.target] as [number, number, number] };
    state.renderer.jump(from);
    state.renderer.animateTo(goal, 700);
  }
  renderMarks();
  renderPracticePane();
  syncProps();
  renderCommentPins();
  renderCommentsPanel();
  syncCommentsBadge();
}

// ---- keeping ----

/** The view has settled: keep it on the page. A board has no session; what is on it is on the page already. */
export function keepPage(session: AtlasSession | null): void {
  const f = state.file;
  if (!f || following || f.source !== state.loaded?.source.id) return;
  const p = activePage(f);
  if (Boolean(p.board) === (session !== null)) return;
  p.session = session;
  p.look = seen();
  if (histories.get(p.id)?.note(pageState(p))) f.edited = Date.now();
  f.thumb = (board.on ? withAll(picture) : board.inBody ? "" : picture()) || f.thumb;
  practiceStore.put(f);
}

const THUMB = { w: 480, h: 300 };

/** The whole view of the model, on a card of the same ground colour. */
function picture(): string {
  if (!board.on && state.atlas) state.renderer.renderNow();
  const src = state.renderer.canvas;
  if (!src.width || !src.height) return "";
  const k = Math.min(THUMB.w / src.width, THUMB.h / src.height);
  const c = document.createElement("canvas");
  c.width = THUMB.w;
  c.height = THUMB.h;
  const ctx = c.getContext("2d")!;
  ctx.imageSmoothingQuality = "high";
  ctx.fillStyle = cssColor(state.renderer.ground);
  ctx.fillRect(0, 0, THUMB.w, THUMB.h);
  ctx.drawImage(src, (THUMB.w - src.width * k) / 2, (THUMB.h - src.height * k) / 2, src.width * k, src.height * k);
  ctx.translate((THUMB.w - src.width * k) / 2, (THUMB.h - src.height * k) / 2);
  paintWords(ctx, (src.width * k) / Math.max(1, src.clientWidth), false); // names would be too small to read
  return c.toDataURL("image/webp", 0.82);
}

const repairedThumbs = new Set<string>();
let thumbRepairQueued = false;

/**
 * Re-render thumbnails for files (including trashed ones) that have a duplicated/stale
 * or missing thumbnail, using the hidden 3D canvas while the home file list is shown.
 */
export function scheduleThumbRepair(): void {
  if (thumbRepairQueued) return;
  thumbRepairQueued = true;
  requestAnimationFrame(() => {
    thumbRepairQueued = false;
    repairThumbsNow();
  });
}

function repairThumbsNow(): void {
  if (state.mode !== "home" || state.file || !state.atlas || !state.loaded || board.on) return;
  const src = state.renderer.canvas;
  if (!src.width || !src.height) return;

  const all = practiceStore.all();
  const counts = new Map<string, number>();
  for (const f of all) {
    if (f.thumb) counts.set(f.thumb, (counts.get(f.thumb) ?? 0) + 1);
  }

  const sourceId = state.loaded.source.id;
  const candidates = all.filter((f) => {
    if (f.source !== sourceId) return false;
    const p = activePage(f);
    if (p.board) return false;
    const key = `${f.id}:${f.edited}:${f.trashed ?? 0}`;
    if (repairedThumbs.has(key)) return false;
    const duplicated = Boolean(f.thumb && (counts.get(f.thumb) ?? 0) > 1);
    const missing = !f.thumb && !f.template && p.session !== null;
    return duplicated || missing;
  });
  if (!candidates.length) return;

  const savedSession = readSession();
  const savedLook = lookOf(loadView());
  let changed = false;

  try {
    for (const f of candidates) {
      repairedThumbs.add(`${f.id}:${f.edited}:${f.trashed ?? 0}`);
      const p = activePage(f);
      if (f.template && !p.session) {
        if (f.thumb) {
          f.thumb = "";
          practiceStore.put(f);
          changed = true;
        }
        continue;
      }
      layOut(pageState(p), true);
      const next = picture();
      if (next && next !== f.thumb) {
        f.thumb = next;
        practiceStore.put(f);
        changed = true;
      }
    }
  } finally {
    layOut({ session: savedSession, look: savedLook, marks: [] }, true);
  }

  if (changed && state.mode === "home") renderHome();
}

/** The marks have changed. */
export function marksChanged(): void {
  saveSession();
  renderMarks();
  renderPracticePane();
  syncProps();
  renderCommentPins();
  renderCommentsPanel();
  syncCommentsBadge();
}

/** Another tab has written files; while this one is out of use it follows. */
export function changedOutside(id: string | null): void {
  if (state.file) {
    const f = practiceStore.get(state.file.id);
    if (!f || f.trashed) closeFile();
    else if (id === f.id && !document.hasFocus()) {
      state.file = f;
      following = true;
      histories = new Map();
      if (f.source !== state.loaded?.source.id) bringBody(f);
      else if (state.mode === "explore") showPage();
      nameDocument();
    } else practiceStore.adopt(state.file); // the one being worked on here counts
  }
  if (state.mode === "home") renderHome();
  renderPracticePane();
}

// ---- undo ----

function step(which: "undo" | "redo"): void {
  const f = state.file;
  if (!f || state.mode !== "explore" || board.busy) return;
  saveSession();
  const p = activePage(f);
  const s = histories.get(p.id)?.[which]();
  if (!s) return;
  restoreState(p, p.board ? boardSeenFrom(s, p.board.view) : p.session ? seenFrom(s, p.session.camera) : s);
  f.edited = Date.now();
  showPage();
}
export const undo = (): void => step("undo");
export const redo = (): void => step("redo");
export const canStep = (): { undo: boolean; redo: boolean } => {
  const h = state.file && histories.get(activePage(state.file).id);
  return { undo: Boolean(h && h.canUndo), redo: Boolean(h && h.canRedo) };
};

// ---- pages ----

export function goToPage(id: string, glide = false): void {
  const f = state.file;
  if (!f || !f.pages.some((p) => p.id === id)) return;
  batchHash(() => {
    if (state.mode !== "explore") setMode("explore");
    if (f.active === id) return;
    saveSession();
    f.active = id;
    showPage(glide);
    writeHash();
  });
}

/** The page before or after; false at either end. */
export function turnPage(by: 1 | -1, glide = false): boolean {
  const f = state.file;
  const to = f?.pages[f.pages.indexOf(activePage(f)) + by];
  if (!to) return false;
  goToPage(to.id, glide);
  return true;
}

function pagesChanged(): void {
  const f = state.file!;
  f.edited = Date.now();
  practiceStore.put(f);
  renderPracticePane();
  syncProps();
}

/** `blank`: a board, without the model. */
export function addPage(blank = false): void {
  const f = state.file;
  if (!f) return;
  const p = newPage(freeName(tr("practice.pageN", { n: f.pages.length + 1 }), f.pages.map((x) => x.name)), blank);
  f.pages.push(p);
  goToPage(p.id);
  pagesChanged();
  openSidePage(blank ? "tree" : "practice", false); // structures to put on a board; the layers of a body
}

/** To the board nearest to the page that is open, or a new one. */
export function goToBoard(): void {
  const f = state.file;
  if (!f || board.on) return;
  const at = f.pages.indexOf(activePage(f));
  const near = f.pages.filter((p) => p.board).sort((a, b) => Math.abs(f.pages.indexOf(a) - at) - Math.abs(f.pages.indexOf(b) - at))[0];
  if (near) goToPage(near.id);
  else addPage(true);
}

export function copyPage(id: string): void {
  const f = state.file;
  if (!f) return;
  saveSession();
  const p = duplicatePage(f, id);
  if (p) goToPage(p.id);
  pagesChanged();
}

export function renamePage(id: string, name: string): void {
  const p = state.file?.pages.find((x) => x.id === id);
  const clean = cleanName(name);
  if (p && clean && clean !== p.name) p.name = clean;
  if (p) pagesChanged();
}

export function deletePage(id: string): void {
  const f = state.file;
  if (!f) return;
  saveSession();
  const at = f.pages.findIndex((p) => p.id === id);
  const page = f.pages[at];
  const shown = f.active === id;
  if (!removePage(f, id)) return;
  if (shown) showPage();
  pagesChanged();
  toastDone(tr("practice.pageDeleted", { name: page.name }), {
    label: tr("practice.undo"),
    run: () => {
      if (state.file !== f) return;
      f.pages.splice(at, 0, page);
      goToPage(id);
      pagesChanged();
    },
  });
}

export function reorderPage(id: string, to: string): void {
  if (state.file && movePage(state.file, id, to)) pagesChanged();
}

// ---- files ----

const names = (): string[] => practiceStore.all().filter((f) => !f.trashed).map((f) => f.name);

/** `blank`: starting with a board instead of the model. */
export function createFile(sex: Sex, blank = false): void {
  const f = newFile(practiceStore.owner, freeName(tr("practice.untitled"), names()), DEFAULT_BY_SEX[sex], tr("practice.pageN", { n: 1 }), Date.now(), blank);
  practiceStore.put(f, "practice_create");
  openFile(f.id);
}

export function createFromTemplate(id: string): void {
  const t = TEMPLATES.find((x) => x.id === id);
  if (!t) return;
  const f = newFile(practiceStore.owner, freeName(tr(templateName(t)), names()), TEMPLATE_SOURCE, tr("practice.pageN", { n: 1 }));
  f.template = id;
  practiceStore.put(f, "practice_create");
  openFile(f.id);
}

/** The view of free exploring becomes the first page of a new file. */
export function createFromView(): void {
  if (!state.atlas || !state.loaded || state.file) return;
  if (state.mode !== "explore") setMode("explore");
  saveSession();
  const ci = state.selection;
  const name = ci >= 0 ? $("#tagName").textContent || tr("practice.untitled") : tr("practice.untitled");
  const f = newFile(practiceStore.owner, freeName(name, names()), state.loaded.source.id, tr("practice.pageN", { n: 1 }));
  f.pages[0].session = captureSession();
  f.pages[0].look = seen();
  practiceStore.put(f, "practice_create");
  showFile(f);
  toastDone(tr("practice.saved", { name: f.name }));
}

export function copyFile(id: string): PracticeFile | null {
  if (state.file?.id === id) saveSession();
  const f = practiceStore.get(id);
  if (!f) return null;
  const copy = duplicateFile(f, freeName(f.name, names()));
  practiceStore.put(copy, "practice_create");
  return copy;
}

export function renameFile(id: string, name: string): void {
  const f = practiceStore.get(id);
  const clean = cleanName(name);
  if (f && clean && clean !== f.name) {
    f.name = clean;
    f.edited = Date.now();
    practiceStore.put(f, "practice_rename");
  }
  filesChanged();
}

export function starFiles(ids: readonly string[], on: boolean): void {
  for (const f of ids.map((id) => practiceStore.get(id))) {
    if (!f) continue;
    f.starred = on;
    practiceStore.put(f, "practice_star");
  }
  filesChanged();
}

/** To the trash, or out of it. */
export function trashFiles(ids: readonly string[], on: boolean): void {
  if (on && state.file && ids.includes(state.file.id)) goHome();
  for (const f of ids.map((id) => practiceStore.get(id))) {
    if (!f) continue;
    f.trashed = on ? Date.now() : null;
    practiceStore.put(f, on ? "practice_trash" : "practice_restore");
  }
  filesChanged();
  toastDone(tr(on ? "practice.trashed" : "practice.restored", { n: ids.length }), { label: tr("practice.undo"), run: () => trashFiles(ids, !on) });
}

export function filesChanged(): void {
  if (state.mode === "home") renderHome();
  renderPracticePane();
  nameDocument();
}

/** Fetch the atlas the open file is on; the file is laid out when it arrives. */
function bringBody(f: PracticeFile): void {
  const s = sourceById(f.source);
  if (!s) return;
  pending = f.id;
  void loadSource(s);
}

/** Put the open file on the male or the female body. Each keeps its own views, notes and labels. */
export function setBody(sex: Sex): void {
  const f = state.file;
  if (!f || sexOf(f) === sex) return;
  saveSession();
  const been = f.pages.flatMap((p) => Object.keys(p.kept ?? {})).find((id) => sourceById(id)?.sex === sex);
  const marked = f.pages.some((p) => p.marks.length);
  const laid = f.pages.some((p) => p.board?.items.length);
  selectMark(null);
  closeBoard();
  changeSource(f, been ?? DEFAULT_BY_SEX[sex]);
  histories = new Map();
  f.edited = Date.now();
  practiceStore.put(f);
  bringBody(f);
  renderMarks();
  renderPracticePane();
  syncProps();
  nameDocument();
  if (laid) toast(tr("board.waits"));
  else if (marked) toast(tr("practice.marksWait"));
}

export const sexOf = (f: PracticeFile): Sex => sourceById(f.source)?.sex ?? sourceById(DEFAULT_SOURCE)!.sex;

// ---- presenting ----

/** From here on, turning the model is only for the audience; at the end the page is as it was. */
export function setPresenting(on: boolean): void {
  if (on === presenting || !state.file) return;
  if (on) saveSession();
  presenting = on;
  const { inBody } = board;
  if (!on || board.on || inBody) showPage(); // a board is shown as a copy, for the audience to turn things about
  else selectMark(null);
  if (on && inBody) showInBody();
}
