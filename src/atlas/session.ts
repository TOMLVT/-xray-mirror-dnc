// What the user was looking at, kept per atlas so a reload (or coming back later) continues there.
// The tab's own copy (sessionStorage) comes first, so two open tabs do not overwrite each other.

export interface SessionCamera {
  yaw: number;
  pitch: number;
  dist: number;
  target: [number, number, number];
}

export interface SessionVisibility {
  /** Layers switched on or off. */
  cat: Record<string, boolean>;
  /** Individually hidden meshes, one bit each (see packBits). */
  hidden: string;
}

export interface SessionQuiz {
  phase: "setup" | "run" | "done";
  type: "find" | "name";
  total: number;
  i: number;
  score: number;
  pool: number[];
  missed: number[];
  cur: number;
  answered: boolean;
  options: number[];
  /** Feedback under the question: its text and style. */
  feedback: [string, string];
}

export interface AtlasSession extends SessionVisibility {
  v: 1;
  /** Identifies the data: mesh and structure numbers only mean something for the same atlas build. */
  stamp: string;
  sel: string | null;
  focused: boolean;
  /** Visibility before "Isolate", while it is on. */
  before: SessionVisibility | null;
  /** The structure "Isolate" left on screen, and the layer of it looked at (-1: all of them; null: not in layers). */
  isolated?: string | null;
  layers?: number | null;
  mirrored: boolean;
  camera: SessionCamera;
  plane: { kind: "none" | "axial" | "coronal" | "sagittal"; pos: number; flip: boolean };
  tab: string;
  tree: "partof" | "isa";
  open: number[];
  /** Scroll positions: the information panel and each sidebar pane. */
  scroll: Record<string, number>;
  mode: "explore" | "quiz";
  quiz: SessionQuiz | null;
}

export function packBits(flags: Uint8Array): string {
  const bytes = new Uint8Array(Math.ceil(flags.length / 8));
  flags.forEach((f, i) => {
    if (f) bytes[i >> 3] |= 1 << (i & 7);
  });
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s);
}

export function unpackBits(s: string, length: number): Uint8Array<ArrayBuffer> {
  const out = new Uint8Array(length);
  const bytes = atob(s);
  for (let i = 0; i < length; i++) out[i] = (bytes.charCodeAt(i >> 3) >> (i & 7)) & 1;
  return out;
}

type Obj = Record<string, unknown>;
const isObj = (x: unknown): x is Obj => typeof x === "object" && x !== null && !Array.isArray(x);
const num = (x: unknown): x is number => typeof x === "number" && Number.isFinite(x);
const indices = (x: unknown): x is number[] => Array.isArray(x) && x.every((n) => Number.isInteger(n) && n >= 0);
const visibility = (x: unknown, meshes: number): x is Obj & SessionVisibility => {
  if (!isObj(x) || !isObj(x.cat) || !Object.values(x.cat).every((b) => typeof b === "boolean") || typeof x.hidden !== "string") return false;
  try {
    return atob(x.hidden).length === Math.ceil(meshes / 8);
  } catch {
    return false;
  }
};
const quizOk = (q: unknown, concepts: number): boolean =>
  isObj(q) &&
  ["setup", "run", "done"].includes(q.phase as string) &&
  ["find", "name"].includes(q.type as string) &&
  [q.total, q.i, q.score].every((n) => num(n) && n >= 0) &&
  [q.pool, q.missed, q.options].every((l) => indices(l) && l.every((c) => c < concepts)) &&
  typeof q.answered === "boolean" &&
  Array.isArray(q.feedback) &&
  q.feedback.length === 2 &&
  q.feedback.every((t) => typeof t === "string") &&
  (q.phase !== "run" || (indices([q.cur]) && (q.cur as number) < concepts && (q.i as number) < (q.total as number)));

/** The saved state, or null when it is missing, damaged or from other atlas data. */
export function parseSession(raw: string | null, stamp: string, meshes: number, concepts: number): AtlasSession | null {
  let s: unknown;
  try {
    s = JSON.parse(raw ?? "null");
  } catch {
    return null;
  }
  if (!isObj(s) || s.v !== 1 || s.stamp !== stamp || !visibility(s, meshes)) return null;
  const { camera: c, plane: p, scroll } = s as Obj;
  const ok =
    (s.sel === null || typeof s.sel === "string") &&
    (s.before === null || visibility(s.before, meshes)) &&
    (s.isolated == null || typeof s.isolated === "string") &&
    (s.layers == null || (Number.isInteger(s.layers) && (s.layers as number) >= -1)) &&
    isObj(c) && num(c.yaw) && num(c.pitch) && num(c.dist) && c.dist > 0 &&
    Array.isArray(c.target) && c.target.length === 3 && c.target.every(num) &&
    isObj(p) && ["none", "axial", "coronal", "sagittal"].includes(p.kind as string) && num(p.pos) &&
    typeof s.tab === "string" && (s.tree === "partof" || s.tree === "isa") && indices(s.open) &&
    isObj(scroll) && Object.values(scroll).every(num) &&
    (s.mode === "explore" || s.mode === "quiz") &&
    (s.quiz === null || quizOk(s.quiz, concepts));
  return ok ? (s as unknown as AtlasSession) : null;
}
