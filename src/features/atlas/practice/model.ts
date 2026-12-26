/**
 * Practice files: each one is a workspace of its own on the 3D model, as a design file is in Figma. A file has pages;
 * a page keeps a view of the model (what is shown, the cut, the look, the camera) and the marks put on it, or it is a
 * board without the model (see board/).
 * No DOM and no storage in here.
 */

import { type Board, boardOk, newBoard } from "../board/model";
import { type FlowConnector, flowOk, MAX_FLOWS } from "../board/flowModel";
import type { AtlasSession, SessionCamera } from "../data/session";
import { cloneOk, frameOk, type StageClone, type StageFrame, withNewIds } from "../viewer/cloneModel";

export interface Look {
  xray: boolean;
  film: boolean;
}

/** Something pinned to the surface of the model. */
export interface Mark {
  id: string;
  kind: "note" | "label";
  /** Mesh it sits on (source key, e.g. FJ1228), so it hides along with it. */
  mesh: string;
  /** On a board: the thing it is pinned to. */
  item?: string;
  /** Structure it names (labels follow the interface language). */
  concept: string;
  /** Place on the model in metres, and the way the surface faces there. */
  at: [number, number, number];
  normal: [number, number, number];
  /** A note's words; a label's own text, or "" for the structure's name. */
  text: string;
  /** Where a label stands from its place, in pixels. */
  off: [number, number];
  made: number;
}

export interface PracticePage {
  id: string;
  name: string;
  /** Null until the page has been looked at: the whole body, as the atlas opens. */
  session: AtlasSession | null;
  look: Look;
  marks: Mark[];
  /** Detached 3D structure copies placed beside the body on a model page. */
  clones?: StageClone[];
  /** The frames those copies are gathered in. */
  frames?: StageFrame[];
  /** Flow connectors between detached cards and frames on a model page. */
  flows?: FlowConnector[];
  /** How far they have shifted from the body on the screen, by turning it; absent where they were written before they faced the viewer. */
  facing?: [number, number, number];
  /** What lies on a page without the model; absent on a page with it. */
  board?: Board;
  /** What was made on the other body, by atlas: meshes and places only mean something on their own one. */
  kept?: Record<string, Pick<PracticePage, "session" | "marks" | "board" | "clones" | "frames" | "flows" | "facing">>;
}

export interface PracticeFile {
  v: 1;
  id: string;
  /** Account the file belongs to: people share computers. */
  owner: string;
  name: string;
  /** Atlas the file is shown on. */
  source: string;
  created: number;
  edited: number;
  viewed: number;
  starred: boolean;
  /** When it was put in the trash; null when it is not. */
  trashed: number | null;
  pages: PracticePage[];
  active: string;
  /** Picture of the active page, as a data address. */
  thumb: string;
  /** Starting point still to be laid out on the first opening. */
  template?: string;
}

export const newId = (): string => {
  const b = crypto.getRandomValues(new Uint8Array(9));
  return Array.from(b, (x) => (x % 36).toString(36)).join("") + Date.now().toString(36);
};

export const newPage = (name: string, blank = false): PracticePage => ({
  id: newId(), name, session: null, look: { xray: false, film: false }, marks: [], ...(blank && { board: newBoard() }),
});

export function newFile(owner: string, name: string, source: string, pageName: string, now = Date.now(), blank = false): PracticeFile {
  const page = newPage(pageName, blank);
  return { v: 1, id: newId(), owner, name, source, created: now, edited: now, viewed: now, starred: false, trashed: null, pages: [page], active: page.id, thumb: "" };
}

export const activePage = (f: PracticeFile): PracticePage => f.pages.find((p) => p.id === f.active) ?? f.pages[0];

/** "Heart", "Heart 2", "Heart 3": the first of these not taken yet. */
export function freeName(base: string, taken: Iterable<string>): string {
  const used = new Set(taken);
  if (!used.has(base)) return base;
  const stem = base.replace(/ \d+$/, "");
  for (let n = 2; ; n++) if (!used.has(`${stem} ${n}`)) return `${stem} ${n}`;
}

function copyPage(p: PracticePage, name: string): PracticePage {
  const { clones, frames, flows } = withNewIds(p.clones ?? [], p.frames ?? [], newId, p.flows ?? []);
  return {
    ...structuredClone(p),
    id: newId(),
    name,
    marks: p.marks.map((m) => ({ ...structuredClone(m), id: newId() })),
    ...(p.clones && { clones }),
    ...(p.frames && { frames }),
    ...(p.flows && flows.length && { flows }),
  };
}

export function duplicatePage(f: PracticeFile, id: string): PracticePage | null {
  const i = f.pages.findIndex((p) => p.id === id);
  if (i < 0) return null;
  const copy = copyPage(f.pages[i], freeName(f.pages[i].name, f.pages.map((p) => p.name)));
  f.pages.splice(i + 1, 0, copy);
  return copy;
}

/** Take a page out; the last one stays. The page beside it becomes the active one. */
export function removePage(f: PracticeFile, id: string): boolean {
  const i = f.pages.findIndex((p) => p.id === id);
  if (i < 0 || f.pages.length < 2) return false;
  f.pages.splice(i, 1);
  if (f.active === id) f.active = f.pages[Math.min(i, f.pages.length - 1)].id;
  return true;
}

/** Put page `id` where page `to` is. */
export function movePage(f: PracticeFile, id: string, to: string): boolean {
  const from = f.pages.findIndex((p) => p.id === id);
  const at = f.pages.findIndex((p) => p.id === to);
  if (from < 0 || at < 0 || from === at) return false;
  f.pages.splice(at, 0, ...f.pages.splice(from, 1));
  return true;
}

export function duplicateFile(f: PracticeFile, name: string, now = Date.now()): PracticeFile {
  const pages = f.pages.map((p) => copyPage(p, p.name));
  const active = pages[Math.max(0, f.pages.findIndex((p) => p.id === f.active))].id;
  return { ...f, id: newId(), name, pages, active, created: now, edited: now, viewed: now, starred: false, trashed: null };
}

/** Put the file on another atlas. What each page has on the one being left waits there until the file comes back to it. */
export function changeSource(f: PracticeFile, source: string): void {
  if (f.source === source) return;
  for (const p of f.pages) {
    const { [source]: back, ...rest } = p.kept ?? {};
    p.kept = { ...rest, [f.source]: { session: p.session, marks: p.marks, ...(p.clones && { clones: p.clones }), ...(p.frames && { frames: p.frames }), ...(p.flows && { flows: p.flows }), ...(p.facing && { facing: p.facing }), ...(p.board && { board: p.board }) } };
    p.session = back?.session ?? null;
    p.marks = back?.marks ?? [];
    if (back?.clones) p.clones = back.clones;
    else delete p.clones;
    if (back?.frames) p.frames = back.frames;
    else delete p.frames;
    if (back?.flows) p.flows = back.flows;
    else delete p.flows;
    if (back?.facing) p.facing = back.facing;
    else delete p.facing;
    if (p.board) p.board = back?.board ?? newBoard();
  }
  f.source = source;
}

/** The layers a page not yet looked at on this body starts with: those shown on the body it came from. */
export function startLayers(p: PracticePage, layers: Record<string, boolean>): Record<string, boolean> {
  const from = Object.values(p.kept ?? {}).find((k) => k.session)?.session;
  if (p.session || !from) return layers;
  const cat = from.before?.cat ?? from.cat;
  // A layer only this body has (the reproductive organs) goes with the organs.
  return Object.fromEntries(Object.entries(layers).map(([k, on]) => [k, cat[k] ?? (on && cat.organ !== false)]));
}

// ---- the view a page opens on ----

/** The part of a standing body the view opens on, as shares of its height measured down from the crown. */
const OPEN_FROM = -0.055;
const OPEN_TO = 0.605;

/** That part of a body's box, with some space above the crown. */
export function openingBox(b: readonly number[]): number[] {
  const h = b[4] - b[1];
  return [b[0], b[4] - OPEN_TO * h, b[2], b[3], b[4] - OPEN_FROM * h, b[5]];
}

// ---- lists ----

export type SortKey = "viewed" | "edited" | "name";

const fold = (s: string): string =>
  s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/đ/g, "d").replace(/Đ/g, "D").toLowerCase();

/** The files to list: matching every word typed (accents do not matter), in the order asked for. */
export function listFiles(files: readonly PracticeFile[], { query = "", sort = "viewed" as SortKey, locale = "vi" } = {}): PracticeFile[] {
  const words = fold(query).split(/\s+/).filter(Boolean);
  const hit = files.filter((f) => {
    const text = fold([f.name, ...f.pages.map((p) => p.name)].join(" "));
    return words.every((w) => text.includes(w));
  });
  return hit.sort((a, b) => (sort === "name" ? a.name.localeCompare(b.name, locale, { numeric: true }) : b[sort] - a[sort]));
}

/** "43 minutes ago", in the interface language; null for less than a minute. */
export function timeAgo(then: number, now: number, locale: string): string | null {
  const s = Math.max(0, (now - then) / 1000);
  const rtf = new Intl.RelativeTimeFormat(locale, { numeric: "auto" });
  const steps: [number, number, Intl.RelativeTimeFormatUnit][] = [
    [3600, 60, "minute"],
    [86400, 3600, "hour"],
    [604800, 86400, "day"],
    [2629800, 604800, "week"],
    [31557600, 2629800, "month"],
  ];
  if (s < 60) return null;
  for (const [below, unit, name] of steps) if (s < below) return rtf.format(-Math.floor(s / unit), name);
  return rtf.format(-Math.floor(s / 31557600), "year");
}

// ---- undo ----

/** What undo brings back: everything on a page but its name. */
export type PageState = Pick<PracticePage, "session" | "look" | "marks" | "board" | "clones" | "frames" | "flows">;

export const pageState = (p: PracticePage): PageState =>
  structuredClone({ session: p.session, look: p.look, marks: p.marks, ...(p.clones && { clones: p.clones }), ...(p.frames && { frames: p.frames }), ...(p.flows && { flows: p.flows }), ...(p.board && { board: p.board }) });

/** Put a page back into a state. What the state does not have goes from the page too. */
export function restoreState(p: PracticePage, s: PageState): void {
  delete p.clones;
  delete p.frames;
  delete p.flows;
  Object.assign(p, s);
}

/** Says whether two states of a page differ in what was made, not merely in where one looks from. */
export function contentKey(p: PageState): string {
  const s = p.session;
  return JSON.stringify([s && [s.cat, s.hidden, s.isolated ?? null, s.layers ?? null, s.mirrored, s.plane], p.look, p.marks, p.clones ?? null, p.frames ?? null, p.flows ?? null, p.board && [p.board.items, p.board.flows ?? null, p.board.names]]);
}

const DEPTH = 100;

export class History {
  private past: PageState[] = [];
  private future: PageState[] = [];
  constructor(private now: PageState) {}

  get canUndo(): boolean {
    return this.past.length > 0;
  }
  get canRedo(): boolean {
    return this.future.length > 0;
  }

  /** Take note of the page as it is now. True when something was made or changed since the last time. */
  note(next: PageState): boolean {
    const changed = contentKey(next) !== contentKey(this.now);
    if (changed) {
      this.past.push(this.now);
      if (this.past.length > DEPTH) this.past.shift();
      this.future = [];
    }
    this.now = next;
    return changed;
  }

  /** The present state without anything having been made: a page laid out again. */
  rebase(now: PageState): void {
    this.now = now;
  }

  undo(): PageState | null {
    return this.step(this.past, this.future);
  }
  redo(): PageState | null {
    return this.step(this.future, this.past);
  }

  private step(from: PageState[], to: PageState[]): PageState | null {
    const s = from.pop();
    if (!s) return null;
    to.push(this.now);
    this.now = s;
    return structuredClone(s);
  }
}

/** The same state seen from another place: undo does not move the camera. */
export function seenFrom(s: PageState, camera: SessionCamera): PageState {
  return s.session ? { ...s, session: { ...s.session, camera } } : s;
}
export const boardSeenFrom = (s: PageState, view: Board["view"]): PageState => (s.board ? { ...s, board: { ...s.board, view: { ...view } } } : s);

// ---- files on disk ----

export const EXPORT_FORMAT = "dnc-anatomy-practice/1";

export function exportFiles(files: readonly PracticeFile[]): string {
  return JSON.stringify({ format: EXPORT_FORMAT, files: files.map(({ owner: _owner, ...rest }) => rest) });
}

type Obj = Record<string, unknown>;
const isObj = (x: unknown): x is Obj => typeof x === "object" && x !== null && !Array.isArray(x);
const num = (x: unknown): x is number => typeof x === "number" && Number.isFinite(x);
const str = (x: unknown, max: number): x is string => typeof x === "string" && x.length <= max;
const vec = (x: unknown, n: number): boolean => Array.isArray(x) && x.length === n && x.every(num);

const NAME_MAX = 200;
export const TEXT_MAX = 2000;
const THUMB = /^data:image\/(webp|png|jpeg);base64,[A-Za-z0-9+/=]*$/;

const markOk = (m: unknown): m is Mark =>
  isObj(m) && str(m.id, 64) && (m.kind === "note" || m.kind === "label") && str(m.mesh, 200) && str(m.concept, 200) &&
  vec(m.at, 3) && vec(m.normal, 3) && str(m.text, TEXT_MAX) && vec(m.off, 2) && num(m.made) && (m.item === undefined || str(m.item, 64));

// The session is checked against the atlas when the page is opened (parseSession).
const madeOk = (p: unknown): boolean =>
  isObj(p) &&
  (p.session === null || isObj(p.session)) &&
  Array.isArray(p.marks) &&
  p.marks.every(markOk) &&
  (p.clones === undefined || (Array.isArray(p.clones) && p.clones.every(cloneOk))) &&
  (p.frames === undefined || (Array.isArray(p.frames) && p.frames.every(frameOk))) &&
  (p.flows === undefined || (Array.isArray(p.flows) && p.flows.length <= MAX_FLOWS && p.flows.every(flowOk))) &&
  (p.facing === undefined || vec(p.facing, 3)) &&
  (p.board === undefined || boardOk(p.board));
const pageOk = (p: unknown): p is PracticePage =>
  isObj(p) && str(p.id, 64) && str(p.name, NAME_MAX) && madeOk(p) && (p.kept === undefined || (isObj(p.kept) && Object.values(p.kept).every(madeOk))) &&
  isObj(p.look) && typeof p.look.xray === "boolean" && typeof p.look.film === "boolean";

/** A stored or imported file, or null when it is damaged. */
export function parseFile(x: unknown): PracticeFile | null {
  const ok =
    isObj(x) && x.v === 1 && str(x.id, 64) && str(x.name, NAME_MAX) && str(x.source, 64) &&
    [x.created, x.edited, x.viewed].every(num) && typeof x.starred === "boolean" && (x.trashed === null || num(x.trashed)) &&
    Array.isArray(x.pages) && x.pages.length > 0 && x.pages.every(pageOk) && str(x.active, 64) &&
    typeof x.thumb === "string" && (x.thumb === "" || THUMB.test(x.thumb)) && (x.template === undefined || str(x.template, 64));
  return ok ? (x as unknown as PracticeFile) : null;
}

/** Files read from disk become the reader's own, under new ids. Null when the text is not such a file at all. */
export function importFiles(text: string, owner: string, now = Date.now()): PracticeFile[] | null {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return null;
  }
  if (!isObj(raw) || raw.format !== EXPORT_FORMAT || !Array.isArray(raw.files)) return null;
  const files = raw.files.map(parseFile);
  if (!files.length || files.some((f) => !f)) return null;
  return (files as PracticeFile[]).map((f) => ({ ...duplicateFile(f, f.name, now), owner, starred: f.starred, created: f.created, edited: f.edited }));
}

export const cleanName = (s: string): string => s.replace(/\s+/g, " ").trim().slice(0, NAME_MAX);

export const RECENT_PAGE_SIZE = 8;
export const TRASH_PAGE_SIZE = 12;

export interface PageSlice<T> {
  items: T[];
  page: number;
  pages: number;
  total: number;
  from: number;
  to: number;
}

/** Slice a list into a 1-indexed page of `size` items, clamping out-of-range page numbers cleanly. */
export function paginate<T>(all: readonly T[], page: number, size: number): PageSlice<T> {
  const per = Math.max(1, Math.floor(size));
  const total = all.length;
  const pages = Math.max(1, Math.ceil(total / per));
  const safe = Math.max(1, Math.min(pages, Math.floor(page) || 1));
  const start = (safe - 1) * per;
  const items = all.slice(start, start + per);
  return {
    items,
    page: safe,
    pages,
    total,
    from: total ? start + 1 : 0,
    to: total ? start + items.length : 0,
  };
}

/** Compact page numbers with ellipsis so large page counts stay clean and predictable. */
export function paginationRange(page: number, pages: number): (number | "...")[] {
  const total = Math.max(1, Math.floor(pages));
  const cur = Math.max(1, Math.min(total, Math.floor(page) || 1));
  if (total <= 7) return Array.from({ length: total }, (_, i) => i + 1);
  if (cur <= 4) return [1, 2, 3, 4, 5, "...", total];
  if (cur >= total - 3) return [1, "...", total - 4, total - 3, total - 2, total - 1, total];
  return [1, "...", cur - 1, cur, cur + 1, "...", total];
}
