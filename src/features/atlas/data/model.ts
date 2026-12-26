// Read-only queries over a loaded anatomy atlas (names, trees, search, boxes,
// quiz pools). Data format "open-anatomy-atlas/1" / "xray-atlas-lite/1".
// Ported to TypeScript from Open Anatomy Atlas (MIT, Cognition Lab SNU Chennai).

import { isAccented, startsExactly, wordsOf } from "./match";
import { useRightLayers, useRightSides, useSpecificNames } from "./specific.mjs";
import { foldVi, viName } from "./vi";

export type Rgb = [number, number, number];
export type TreeKind = "partof" | "isa";

export interface AtlasCategory {
  label: string;
  color: Rgb;
}

export interface AtlasElement {
  /** Source mesh key, e.g. FJ1228 (BodyParts3D). */
  k: string;
  /** Most specific concept this mesh belongs to. */
  c: number;
  /** Category (layer) key. */
  t: string;
  /** First index (in indices) and index count. */
  o: number;
  n: number;
  /** Bounding box [minx, miny, minz, maxx, maxy, maxz] in metres. */
  b: number[];
  /** Mirror copy added by the atlas builder. */
  m?: 1;
}

export interface GlossaryDefinition {
  text: string;
  url?: string;
}

export interface AtlasConcept {
  id: string;
  name: string;
  side?: string;
  pp: number[];
  pc: number[];
  ip: number[];
  ic: number[];
  el: number[];
  synthetic?: boolean;
  /** "male": carried over from the male atlas onto the female skeleton (female atlas only). */
  from?: string;
  orphan?: boolean;
  mirrored?: boolean;
  la?: string;
  def?: GlossaryDefinition;
}

export interface AtlasCounts {
  elements: number;
  concepts: number;
  triangles: number;
  vertices: number;
  mirrored?: number;
  sourceTriangles?: number;
}

export interface AtlasIndex {
  format: string;
  source?: string;
  name: string;
  version: string;
  variant?: string;
  attribution?: string;
  license?: string;
  licenseUrl?: string;
  sourceUrl?: string;
  notes?: string[];
  categories?: Record<string, AtlasCategory>;
  bbox: number[];
  counts: AtlasCounts;
  elements: AtlasElement[];
  concepts: AtlasConcept[];
  roots: { partof?: number[]; isa?: number[] };
  demo?: boolean;
}

export interface GlossaryEntry {
  la?: string;
  def?: GlossaryDefinition;
}

export const DEFAULT_CATEGORIES: Record<string, AtlasCategory> = {
  bone: { label: "Bones & teeth", color: [0.89, 0.86, 0.78] },
  cartilage: { label: "Cartilage & discs", color: [0.66, 0.8, 0.86] },
  ligament: { label: "Ligaments & joints", color: [0.8, 0.77, 0.58] },
  muscle: { label: "Muscles & tendons", color: [0.72, 0.24, 0.22] },
  artery: { label: "Arteries", color: [0.85, 0.12, 0.13] },
  vein: { label: "Veins", color: [0.22, 0.34, 0.78] },
  nervous: { label: "Nervous system", color: [0.95, 0.82, 0.32] },
  organ: { label: "Organs & viscera", color: [0.8, 0.5, 0.52] },
  skin: { label: "Skin", color: [0.92, 0.75, 0.64] },
  fascia: { label: "Fasciae", color: [0.86, 0.84, 0.7] },
  lymph: { label: "Lymphatic system", color: [0.45, 0.74, 0.42] },
  reproductive: { label: "Reproductive organs & breast", color: [0.86, 0.45, 0.62] },
  pregnancy: { label: "Pregnancy (placenta)", color: [0.7, 0.36, 0.44] },
};

/** Layers that cover everything else start switched off. */
export const HIDDEN_BY_DEFAULT: ReadonlySet<string> = new Set(["skin", "fascia", "pregnancy"]);

// Upper-ontology classes ("anatomical entity", "organ zone" ...) tell a learner nothing.
export const GENERIC_CLASS =
  /^(anatomical entity|physical anatomical entity|material anatomical entity|immaterial anatomical entity|anatomical structure|anatomical set|anatomical cluster|cardinal organ part|cardinal body part|organ region|organ zone|organ component|organ part|organ segment|segment of organ|zone of .*|region of organ.*|subdivision of .*|portion of tissue|body part|set of .*organs?)$/;

/** Name without side words, used to look a structure up in glossaries and encyclopaedias. */
export function baseName(name: string): string {
  return name
    .toLowerCase()
    .replace(/\b(left|right)\b/g, " ")
    .replace(/\(\s*\)/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

/** Deterministic 0..1 hash (FNV-1a) used to vary colours between neighbouring meshes. */
export function hash01(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0) / 4294967295;
}

/** Display colour of one mesh: its layer colour (or that of another layer) with a small per-mesh variation. */
export function elementColor(atlas: Atlas, i: number, layer = atlas.elements[i].t): Rgb {
  const e = atlas.elements[i];
  const base = (atlas.categories[layer] ?? atlas.categories.organ ?? DEFAULT_CATEGORIES.organ).color;
  const spread = layer === "artery" || layer === "vein" || layer === "nervous" ? 0.06 : 0.13;
  const f = 1 - spread + 2 * spread * hash01(e.k);
  return [Math.min(1, base[0] * f), Math.min(1, base[1] * f), Math.min(1, base[2] * f)];
}

export class Atlas {
  readonly index: AtlasIndex;
  readonly elements: AtlasElement[];
  readonly concepts: AtlasConcept[];
  readonly categories: Record<string, AtlasCategory>;
  readonly catCount: Record<string, number> = {};
  glossary: Record<string, GlossaryEntry> | null = null;
  private readonly lower: string[];
  /** Side label to append in parentheses: only when a side-less name actually comes in a left/right pair. */
  private readonly sideTag: (string | undefined)[];
  /** Vietnamese names built from the English ones (see vi.ts), and whether each is a full translation. */
  readonly viNames: string[];
  readonly viComplete: boolean[];
  /** Everything a concept can be found by, folded (no accents), as separate words. */
  private readonly words: string[][];
  private readonly viLower: string[];

  constructor(index: AtlasIndex) {
    this.index = index;
    this.elements = index.elements;
    this.concepts = index.concepts;
    this.categories = index.categories ?? DEFAULT_CATEGORIES;
    // The source files some meshes on the wrong side, under an ontology class ("body of organ") or in the wrong layer.
    useRightSides(this.elements, this.concepts);
    useSpecificNames(this.elements, this.concepts);
    useRightLayers(this.elements, this.concepts, this.categories);
    // Only show a parenthetical side when the same side-less name actually exists on both sides;
    // unpaired organs (stomach, spleen, pulmonary valve, liver segments...) must not get "(left)" / "(right)".
    const sidesByName = new Map<string, Set<string>>();
    for (const c of this.concepts) {
      if (c.side !== "left" && c.side !== "right") continue;
      const key = c.name.toLowerCase();
      if (/\b(left|right)\b/.test(key)) continue;
      let set = sidesByName.get(key);
      if (!set) sidesByName.set(key, (set = new Set()));
      set.add(c.side);
    }
    this.sideTag = this.concepts.map((c) => {
      if (c.side !== "left" && c.side !== "right") return undefined;
      const key = c.name.toLowerCase();
      return !/\b(left|right)\b/.test(key) && (sidesByName.get(key)?.size ?? 0) > 1 ? c.side : undefined;
    });
    this.lower = this.concepts.map((c, ci) => (this.sideTag[ci] ? `${c.name} (${this.sideTag[ci]})` : c.name).toLowerCase());
    for (const e of this.elements) this.catCount[e.t] = (this.catCount[e.t] ?? 0) + 1;
    const vi = this.concepts.map((c, ci) => viName(c.name, c.el.length ? this.categoryOf(ci) : undefined));
    this.viNames = vi.map((v) => v.text);
    this.viComplete = vi.map((v) => v.complete);
    this.viLower = this.viNames.map((v) => v.toLowerCase());
    this.words = this.concepts.map((_, ci) => splitWords(`${this.lower[ci]} ${this.viLower[ci]}`));
  }

  /** Extra names to find a concept by, e.g. the mirror's hand-written Vietnamese name. */
  addAliases(ci: number, names: string[]): void {
    const extra = names.filter(Boolean).map((n) => n.toLowerCase());
    if (!extra.length) return;
    this.viLower[ci] = [this.viLower[ci], ...extra].join(" | ");
    this.words[ci] = splitWords(`${this.lower[ci]} ${this.viLower[ci]}`);
  }

  get isDemo(): boolean {
    return Boolean(this.index.demo);
  }

  conceptOf(el: number): number {
    return this.elements[el].c;
  }

  displayName(ci: number): string {
    const c = this.concepts[ci];
    const side = this.sideTag[ci];
    const n = side ? `${c.name} (${side})` : c.name;
    return n.charAt(0).toUpperCase() + n.slice(1);
  }

  /** Built Vietnamese name with the concept's side (when paired), or "" when some words have no translation. */
  viDisplayName(ci: number): string {
    if (!this.viComplete[ci]) return "";
    const side = { left: "trái", right: "phải" }[this.sideTag[ci] ?? ""];
    const n = this.viNames[ci];
    return side && !n.endsWith(` ${side}`) ? `${n} (${side})` : n;
  }

  /** Latin name and definition: from the atlas itself (Z-Anatomy) or from the glossary. */
  glossaryOf(ci: number): GlossaryEntry | null {
    const c = this.concepts[ci];
    if (c.la || c.def) return { la: c.la, def: c.def };
    if (!this.glossary) return null;
    return this.glossary[baseName(c.name)] ?? null;
  }

  /** Why a mesh might not be a direct measurement. */
  mirrorNote(ci: number): "copy" | "source" | null {
    const c = this.concepts[ci];
    if (c.mirrored) return "copy";
    if (c.el.length && c.el.every((e) => /^FJ\d+M$/.test(this.elements[e].k))) return "source";
    return null;
  }

  /** FMA number of a concept. Ids like "FMA58088-main_lactiferous_sinuses_L" share one FMA term between sides. */
  fmaId(ci: number): string | null {
    const m = /^FMA(\d+)(?:-|$)/.exec(this.concepts[ci].id);
    return m ? m[1] : null;
  }

  /** UBERON number ("0002097" for "UBERON:0002097") of a concept from the Human Reference Atlas, if it has one. */
  uberonId(ci: number): string | null {
    const m = /^UBERON:(\d+)(?:-|$)/.exec(this.concepts[ci].id);
    return m ? m[1] : null;
  }

  /** Concept index by its id (e.g. "FMA24474"), or -1. */
  findById(id: string): number {
    return this.concepts.findIndex((c) => c.id === id);
  }

  /** Primary category of a concept, keeping organs/bones from being misclassified by subordinate vessels or cartilage. */
  categoryOf(ci: number): string {
    const c = this.concepts[ci];
    const count: Record<string, number> = {};
    for (const e of c.el) {
      const t = this.elements[e].t;
      count[t] = (count[t] ?? 0) + 1;
    }
    const entries = Object.entries(count);
    if (entries.length <= 1) return entries[0]?.[0] ?? "organ";
    const name = c.name.toLowerCase();
    // Explicit vessel, lymphoid, or cartilage concepts keep their own category even on ties or with mixed meshes.
    if (count.vein && /\b(vein|venous)\b/.test(name)) return "vein";
    if (count.artery && /\barter(y|ies|ial)\b/.test(name)) return "artery";
    if (count.lymph && /\blymph(atic|oid)?\b/.test(name)) return "lymph";
    if (count.cartilage && /\bcartilage\b/.test(name)) return "cartilage";
    // A bone whose articular cartilage is split into more meshes (e.g. femur in HRA) is still a bone.
    if (count.bone && entries.every(([k]) => k === "bone" || k === "cartilage")) return "bone";
    // An organ (heart, liver, lung lobes/segments) stays an organ even when its vessel branches outnumber parenchyma meshes.
    if (
      count.organ &&
      entries.every(([k]) => k === "organ" || k === "artery" || k === "vein") &&
      !/\b(vascular|vasculature|circulatory|arterial|venous)\b/.test(name)
    ) {
      return "organ";
    }
    if (/\bbronchopulmonary segment\b/.test(name) && "organ" in this.categories) return "organ";
    return entries.sort((a, b) => b[1] - a[1])[0][0];
  }

  bbox(elList: Iterable<number>): number[] | null {
    const b = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity];
    for (const e of elList) {
      const eb = this.elements[e].b;
      for (let a = 0; a < 3; a++) {
        if (eb[a] < b[a]) b[a] = eb[a];
        if (eb[a + 3] > b[a + 3]) b[a + 3] = eb[a + 3];
      }
    }
    return b[0] === Infinity ? null : b;
  }

  roots(tree: TreeKind): number[] {
    return this.sortByName(this.index.roots[tree] ?? []);
  }

  children(ci: number, tree: TreeKind): number[] {
    return this.sortByName(this.concepts[ci][tree === "isa" ? "ic" : "pc"]);
  }

  parents(ci: number, tree: TreeKind): number[] {
    return this.concepts[ci][tree === "isa" ? "ip" : "pp"];
  }

  sortByName(list: number[]): number[] {
    return list.slice().sort((a, b) => this.lower[a].localeCompare(this.lower[b]));
  }

  /** Path from a root down to ci, following the most specific parent each step. */
  breadcrumb(ci: number, tree: TreeKind = "partof"): number[] {
    const walk = (t: TreeKind): number[] => {
      const path = [ci];
      const seen = new Set([ci]);
      let cur = ci;
      for (let i = 0; i < 16; i++) {
        const ps = this.parents(cur, t).filter((p) => !seen.has(p) && !this.concepts[p].synthetic);
        if (!ps.length) break;
        ps.sort((a, b) => this.concepts[a].el.length - this.concepts[b].el.length);
        cur = ps[0];
        seen.add(cur);
        path.unshift(cur);
      }
      return path;
    };
    // Prefer "where it is" (part-of); use the type hierarchy only when nothing else exists.
    let path = walk(tree);
    if (path.length === 1 && tree === "partof") path = walk("isa");
    path = path.filter((p, i) => i === path.length - 1 || !GENERIC_CLASS.test(this.concepts[p].name.toLowerCase()));
    return path.length > 6 ? path.slice(-6) : path;
  }

  /** Every term must appear in the name; names starting with the first term rank first. */
  /**
   * Concepts matching a query in English or Vietnamese, with or without accents: every query word
   * must start a word of the name ("dong mach dui", "động mạch đùi" and "femoral artery" all work).
   * Best first: whole-name matches, then names that start with the query, then shorter names.
   */
  search(q: string, limit = 60): number[] {
    const raw = q.toLowerCase().replace(/\s+/g, " ").trim();
    const folded = foldVi(raw);
    const terms = splitWords(raw);
    if (!terms.length) return [];
    const accented = raw !== folded; // typed with Vietnamese accents: prefer exact-accent matches
    const rank = (s: string): number =>
      s === folded || s.split(" | ").includes(folded)
        ? -2000
        : s.startsWith(folded) || s.includes(" | " + folded)
          ? -1000
          : s.includes(" " + folded)
            ? -500
            : 0;
    const out: [number, number][] = [];
    for (let i = 0; i < this.words.length; i++) {
      if (this.concepts[i].synthetic) continue;
      const w = this.words[i];
      const en = this.lower[i];
      // Long English fragments may sit inside a word ("carotid" in "thyrocarotid"), as before.
      if (!terms.every((t) => w.some((x) => x.startsWith(t)) || (t.length >= 4 && en.includes(t)))) continue;
      const vl = this.viLower[i];
      let score = Math.min(en.length, vl.split(" | ")[0].length || Infinity);
      // With accents typed, the Vietnamese name only counts when the accents agree ("cơ" is not "cổ").
      const viOk = !accented || vl.includes(raw);
      const r = Math.min(rank(foldVi(en)), viOk ? rank(foldVi(vl)) : 0);
      score += r;
      // Prefer specific structures over big groups, unless the group is exactly what was asked for.
      if (r > -2000 && this.concepts[i].el.length > 40) score += 400;
      if (vl.includes(raw)) score -= 300; // exact spelling first: "gan" is liver before "gân"
      else if (accented) score += 200;
      out.push([score, i]);
    }
    out.sort((a, b) => a[0] - b[0]);
    return out.slice(0, limit).map((x) => x[1]);
  }

  /**
   * Everything a query finds, best first. Words typed with accents only mean names that have them, if there are any;
   * and what is a whole Vietnamese word as it stands means that word: "gan" is the liver, not "gân".
   */
  filter(q: string): number[] {
    const all = this.search(q, Infinity);
    const accented = wordsOf(q).filter(isAccented);
    if (!accented.length) {
      const terms = wordsOf(q.toLowerCase());
      const whole = all.filter((ci) => {
        const words = wordsOf(this.viLower[ci]);
        return terms.every((t) => words.includes(t));
      });
      return whole.length && !whole.some((ci) => this.matchesEnglish(ci, q)) ? whole : all;
    }
    const exact = all.filter((ci) => {
      const words = wordsOf(this.viLower[ci]);
      return accented.every((t) => words.some((w) => startsExactly(w, t)));
    });
    return exact.length ? exact : all;
  }

  /** The way down a tree to a concept, from a root, through the smallest group it is in at each step. */
  treePath(ci: number, tree: TreeKind): number[] {
    const path = [ci];
    const seen = new Set(path);
    for (;;) {
      const ps = this.parents(path[0], tree).filter((p) => !seen.has(p));
      if (!ps.length) return path;
      const up = ps.reduce((a, b) => (this.concepts[b].el.length < this.concepts[a].el.length ? b : a));
      seen.add(up);
      path.unshift(up);
    }
  }

  /**
   * How to lay out what `filter` found, without the groups above it: the topmost structure found on each branch,
   * the nearest first, and the branches to open below them to come to the others. What is called exactly as the
   * query has a place of its own, so "tim" gives the heart and not only the system it is somewhere in.
   */
  outline(found: readonly number[], q: string, tree: TreeKind): { tops: number[]; ways: Set<number> } {
    const name = foldVi(q.replace(/\s+/g, " ").trim());
    const called = (ci: number): boolean => [this.lower[ci], ...this.viLower[ci].split(" | ")].some((n) => foldVi(n) === name);
    const all = new Set(found);
    const tops = new Set<number>(); // a group stands where the nearest thing in it would
    const ways = new Set<number>();
    const paths = found.map((ci) => this.treePath(ci, tree));
    const isTop = new Set(found.filter((ci, i) => called(ci) || !paths[i].slice(0, -1).some((p) => all.has(p))));
    for (const path of paths) {
      let from = path.length - 1;
      while (from > 0 && !isTop.has(path[from])) from--;
      if (!isTop.has(path[from])) from = path.length - 1;
      tops.add(path[from]);
      for (const p of path.slice(from, -1)) ways.add(p);
    }
    return { tops: [...tops], ways };
  }

  /** Whether a query matches the English name (otherwise it matched the Vietnamese one). */
  matchesEnglish(ci: number, q: string): boolean {
    const en = splitWords(this.lower[ci]);
    return splitWords(q).every((t) => en.some((x) => x.startsWith(t)) || (t.length >= 4 && this.lower[ci].includes(t)));
  }

  /** Concepts that make good quiz questions among the currently visible meshes. */
  quizPool(visible: ArrayLike<number>): number[] {
    const out: number[] = [];
    this.concepts.forEach((c, ci) => {
      if (c.synthetic || c.orphan || !c.el.length || c.el.length > 4) return;
      if (/\bskin\b/i.test(c.name) || /^FJ\d+$/.test(c.name)) return;
      if (!c.el.every((e) => visible[e])) return;
      if (!c.el.some((e) => this.elements[e].c === ci)) return; // only the most specific names
      out.push(ci);
    });
    return out;
  }

  /** Three distractors for a "name it" question, preferring the same layer. */
  quizDistractors(target: number, pool: number[], rand: () => number = Math.random): number[] {
    const cat = this.categoryOf(target);
    const others = pool.filter((c) => c !== target && baseName(this.concepts[c].name) !== baseName(this.concepts[target].name));
    const pick = shuffle(others.filter((c) => this.categoryOf(c) === cat), rand).slice(0, 3);
    for (const c of shuffle(others.slice(), rand)) {
      if (pick.length >= 3) break;
      if (!pick.includes(c)) pick.push(c);
    }
    return pick;
  }
}

export function shuffle<T>(a: T[], rand: () => number = Math.random): T[] {
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/** Clip plane [nx, ny, nz, d] for a section through the body box (t in 0..1). */
export function sectionPlane(kind: "axial" | "coronal" | "sagittal", bbox: number[], t: number, flip: boolean): [number, number, number, number] {
  const axis = { axial: 1, coronal: 2, sagittal: 0 }[kind];
  const pos = bbox[axis] + (bbox[axis + 3] - bbox[axis]) * Math.max(0, Math.min(1, t));
  // The kept part shows its cut face to the usual viewpoint: from the feet (axial), the front, the left.
  const s = (axis === 1) !== flip ? -1 : 1;
  const n: [number, number, number, number] = [0, 0, 0, -s * pos];
  n[axis] = s;
  return n;
}

/** Folded words of a text: "Động mạch đùi (left)" -> ["dong", "mach", "dui", "left"]. */
function splitWords(s: string): string[] {
  return foldVi(s).split(/[^a-z0-9]+/).filter(Boolean);
}
