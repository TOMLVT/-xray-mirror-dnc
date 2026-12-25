// The BodyParts3D catalogue: what the source site (https://lifesciencedb.jp/bp3d/) lists for each data version, packed
// by tools/build-bp3d-catalog.mjs. This file reads the packed form, filters, counts and sorts; it draws nothing.
import { SEGMENTS, VOLUMES, segmentOf, volumeOf, type SegmentId } from "./rules.mjs";
import { foldVi, viName } from "../data/vi";
import { mirrorNameVi } from "@/utils/mirrorLink";

export { SEGMENTS, VOLUMES, segmentOf, volumeOf };
export const SITE = "https://lifesciencedb.jp/bp3d/";
export const STL_REPO = "https://github.com/Kevin-Mattheus-Moerman/BodyParts3D";

export type CatalogTree = "isa" | "partof";
export type Direction = "front" | "back" | "left" | "right";
/** Rows of the segment table: head, trunk, legs, more than one of them, all. */
export type SegmentRow = SegmentId | "M" | "ANY";
export const SEGMENT_ROWS: readonly SegmentRow[] = ["H", "U", "L", "M", "ANY"];
/** Columns of the table: one of VOLUMES, or -1 for any volume. */
export const VOLUME_COLUMNS: readonly number[] = [0, 1, 2, 3, 4, -1];

export interface CatalogVersion {
  id: string;
  /** The set of meshes the version is drawn with; versions that share one differ in the FMA tree only. */
  objects: string;
  fma: string;
  /** Folder of its pictures on the source site. */
  pictures: string;
  note?: string;
  isa: { file: string; count: number; table: number[][] };
  partof: { file: string; count: number; table: number[][] };
}

export interface CatalogIndex {
  format: "bp3d-catalog-index/1";
  source: string;
  /** Day the data was read from the site. */
  taken: string;
  versions: CatalogVersion[];
  /** FMA numbers with an STL file of version 3.0 in the GitHub copy. */
  stl: number[];
}

interface Extra {
  ta?: string;
  la?: string;
  ja?: string;
  syn?: string;
  def?: string;
  space?: 1;
  nopic?: 1;
}
type Row = [
  /** A number, or one with the site's own suffix ("63612-R"). */
  fma: number | string, bp: number, name: string, system: number, volume: number, box: [number, number, number, number, number, number],
  density: number, ends: number, primary: 0 | 1, shape: number, keeper: 0 | 1, extra?: Extra,
];
export interface CatalogFile {
  format: "bp3d-catalog/1";
  version: string;
  tree: CatalogTree;
  /** Mesh files (FJ..., MM...). */
  elements: string[];
  /** Per shape, runs [start, length, ...] into `elements`. */
  shapes: number[][];
  rows: Row[];
}

export interface Concept {
  /** Without "FMA": "7088", "63612-R". */
  fma: string;
  bp: number;
  name: string;
  /** Vietnamese name, or "" when some word of the English one has no translation. */
  vi: string;
  latin: string;
  japanese: string;
  ta: string;
  synonyms: string;
  definition: string;
  /** 0 none, 1 bone, 2 muscle, 3 vessel, 4 internal: the site's own groups. */
  system: number;
  /** Cubic centimetres. */
  volume: number;
  /** Millimetres: [xmin, xmax, ymin, ymax, zmin, zmax]. */
  box: [number, number, number, number, number, number];
  /** Percent of the concept's end parts that have a model. */
  density: number;
  /** How many end parts the concept has in the FMA tree. */
  ends: number;
  /** ELEMENT/PRIMARY: a model of its own, not one put together from others. */
  primary: boolean;
  shape: number;
  /** The one the site shows when concepts with the same model are shown once. */
  keeper: boolean;
  /** An empty space (a cavity), not tissue. */
  space: boolean;
  picture: boolean;
  segment: SegmentId | "M";
  volumeClass: number;
  /** Folded text for searching. */
  text: string;
}

export interface Filter {
  /** 0 for all systems. */
  system: number;
  segment: SegmentRow;
  volume: number;
  /** Only names listed in Terminologia Anatomica. */
  ta: boolean;
  /** Concepts with the same model once. */
  unique: boolean;
  /** Only models a horizontal plane at this height (mm) goes through. */
  height: number | null;
  query: string;
}
export const NO_FILTER: Readonly<Filter> = { system: 0, segment: "ANY", volume: -1, ta: false, unique: true, height: null, query: "" };

export type SortKey = "volume" | "name" | "fma" | "bp" | "density" | "zmax" | "zmin" | "ta";
export const SORT_KEYS: readonly SortKey[] = ["volume", "name", "zmax", "zmin", "density", "fma", "bp", "ta"];

/** viName's hint: which "ventricle" is meant, and names that leave "muscle" implied. */
const viCategory = (system: number, name: string): string | undefined =>
  /\b((cerebral|third|fourth) ventricle|ventricular system)\b/i.test(name) ? "nervous" : system === 1 ? "bone" : system === 2 && !/\b(tendon|ligament|fascia|wall|heart|ventricle|atrium|septum|layer)\b/i.test(name) ? "muscle" : undefined;

function vietnamese(name: string, system: number): string {
  const own = mirrorNameVi(name);
  if (own) return own;
  const built = viName(name, viCategory(system, name));
  return built.complete ? built.text : "";
}

function concept(r: Row): Concept {
  const [id, bp, name, system, volume, box, density, ends, primary, shape, keeper, x = {}] = r;
  const fma = String(id);
  const vi = vietnamese(name, system);
  return {
    fma, bp, name, vi, system, volume, box, density, ends, shape,
    primary: primary === 1, keeper: keeper === 1, space: x.space === 1, picture: x.nopic !== 1,
    latin: x.la ?? "", japanese: x.ja ?? "", ta: x.ta ?? "", synonyms: x.syn ?? "", definition: x.def ?? "",
    segment: segmentOf(box[4], box[5]) || "M",
    volumeClass: volumeOf(volume),
    text: foldVi(`${name} ${vi} ${x.la ?? ""} ${x.syn ?? ""} ${x.ja ?? ""} fma${fma} bp${bp} ${x.ta ?? ""}`.toLowerCase()),
  };
}

export class Catalog {
  readonly concepts: Concept[];
  /** Lowest and highest point of all models, in mm. */
  readonly span: [number, number];
  private readonly byFma = new Map<string, Concept>();
  private readonly byShape = new Map<number, Concept[]>();
  /** What a mesh is called, by its number: the smallest concept drawn with it, often that mesh alone. */
  private readonly ofElement = new Map<number, Concept>();

  constructor(readonly version: CatalogVersion, private readonly file: CatalogFile) {
    this.concepts = file.rows.map(concept);
    let lo = Infinity;
    let hi = -Infinity;
    for (const c of this.concepts) {
      this.byFma.set(c.fma, c);
      const same = this.byShape.get(c.shape);
      if (same) same.push(c);
      else this.byShape.set(c.shape, [c]);
      lo = Math.min(lo, c.box[4]);
      hi = Math.max(hi, c.box[5]);
    }
    this.span = [lo, hi];
    const bySize = [...this.byShape.values()]
      .map((same) => {
        const c = same.find((o) => o.primary) ?? same.find((o) => o.keeper) ?? same[0];
        return { c, els: this.elementNumbers(c) };
      })
      .sort((a, b) => a.els.length - b.els.length || a.c.volume - b.c.volume);
    for (const { c, els } of bySize) for (const e of els) if (!this.ofElement.has(e)) this.ofElement.set(e, c);
  }

  get tree(): CatalogTree {
    return this.file.tree;
  }

  find(fma: string): Concept | undefined {
    return this.byFma.get(fma);
  }

  /** The smallest concept drawn with this mesh. */
  ofMesh(element: string): Concept | undefined {
    return this.ofElement.get(this.file.elements.indexOf(element));
  }

  /** Other concepts drawn with the very same meshes. */
  twins(c: Concept): Concept[] {
    return this.byShape.get(c.shape)!.filter((o) => o !== c);
  }

  private elementNumbers(c: Concept): number[] {
    const out: number[] = [];
    const r = this.file.shapes[c.shape];
    for (let i = 0; i < r.length; i += 2) for (let k = 0; k < r[i + 1]; k++) out.push(r[i] + k);
    return out;
  }

  /** The mesh files a concept is drawn with. */
  elements(c: Concept): string[] {
    return this.elementNumbers(c).map((e) => this.file.elements[e]);
  }

  /** Its meshes, each with the smallest concept it belongs to, largest first. */
  components(c: Concept): { element: string; concept: Concept | undefined }[] {
    return this.elementNumbers(c)
      .map((e) => ({ element: this.file.elements[e], concept: this.ofElement.get(e) }))
      .sort((a, b) => (b.concept?.volume ?? 0) - (a.concept?.volume ?? 0));
  }

  /** Concepts passing every filter but the table's own two (segment and volume), which `table` counts. */
  private passing(f: Filter): Concept[] {
    const words = foldVi(f.query.toLowerCase()).split(/\s+/).filter(Boolean);
    return this.concepts.filter(
      (c) =>
        (!f.system || c.system === f.system) &&
        (!f.ta || c.ta !== "") &&
        (f.height === null || (c.box[4] <= f.height && c.box[5] >= f.height)) &&
        words.every((w) => c.text.includes(w)),
    );
  }

  /** Counts per segment (rows) and volume (columns), concepts with the same model counted each, as the site does. */
  table(f: Filter): number[][] {
    const out = SEGMENT_ROWS.map(() => VOLUME_COLUMNS.map(() => 0));
    const any = VOLUME_COLUMNS.length - 1;
    for (const c of this.passing(f)) {
      for (const y of [SEGMENT_ROWS.indexOf(c.segment), SEGMENT_ROWS.length - 1]) {
        out[y][c.volumeClass]++;
        out[y][any]++;
      }
    }
    return out;
  }

  /** What the filter lets through: `total` concepts, and those to show (each model once if asked). */
  query(f: Filter): { total: number; shown: Concept[] } {
    const all = this.passing(f).filter((c) => (f.segment === "ANY" || c.segment === f.segment) && (f.volume < 0 || c.volumeClass === f.volume));
    if (!f.unique) return { total: all.length, shown: all };
    // Usually the site's own pick; when the search or a filter left that one out, the first of its twins that is in.
    const pick = new Map<number, Concept>();
    for (const c of all) if (!pick.has(c.shape) || c.keeper) pick.set(c.shape, c);
    return { total: all.length, shown: all.filter((c) => pick.get(c.shape) === c) };
  }
}

const natural = new Intl.Collator("vi", { numeric: true, sensitivity: "base" });

export function sortConcepts(list: Concept[], key: SortKey, up: boolean, label: (c: Concept) => string): Concept[] {
  const k = up ? 1 : -1;
  const by: Record<SortKey, (a: Concept, b: Concept) => number> = {
    volume: (a, b) => a.volume - b.volume,
    name: (a, b) => natural.compare(label(a), label(b)),
    fma: (a, b) => natural.compare(a.fma, b.fma),
    bp: (a, b) => a.bp - b.bp,
    density: (a, b) => a.density - b.density,
    zmax: (a, b) => a.box[5] - b.box[5],
    zmin: (a, b) => a.box[4] - b.box[4],
    ta: (a, b) => natural.compare(a.ta, b.ta),
  };
  return [...list].sort((a, b) => {
    if (key === "ta" && !a.ta !== !b.ta) return a.ta ? -1 : 1; // names without a number go last either way
    return by[key](a, b) * k || natural.compare(a.fma, b.fma);
  });
}

/** A picture of the model on the source site (they come in 120 and 640 pixels), or null when it has none. */
export function pictureUrl(v: CatalogVersion, tree: CatalogTree, c: Concept, side: Direction, size: 120 | 640 = 120): string | null {
  if (!c.picture) return null;
  const n = c.fma;
  return `${SITE}bp3d_images/${v.pictures}/${tree === "isa" ? 3 : 4}/FMA/${n.slice(0, 2)}/${n.slice(2, 4)}/FMA${n}_${side}_${size}x${size}.png`;
}
/** The model turning about its long axis (animated, 120 pixels). */
export const spinUrl = (c: Concept): string => `${SITE}icon.cgi?i=BP${c.bp}&p=rotate`;
export const stlUrl = (c: Concept): string => `${STL_REPO}/blob/main/assets/BodyParts3D_data/stl/FMA${c.fma}.stl`;

export function toCsv(v: CatalogVersion, list: Concept[]): string {
  const cell = (x: string | number): string => (/[",\n]/.test(String(x)) ? `"${String(x).replace(/"/g, '""')}"` : String(x));
  const head = ["data_version", "representation", "fma_id", "name_en", "name_vi", "name_latin", "ta_id", "volume_cc", "xmin_mm", "xmax_mm", "ymin_mm", "ymax_mm", "zmin_mm", "zmax_mm", "method", "density_percent"];
  const rows = list.map((c) => [v.id, `BP${c.bp}`, `FMA${c.fma}`, c.name, c.vi, c.latin, c.ta, c.volume, ...c.box, c.primary ? "ELEMENT" : "COMPOUND", c.density]);
  return [head, ...rows].map((r) => r.map(cell).join(",")).join("\r\n") + "\r\n";
}

const BASE = "./atlas/bp3d-catalog/";
let index: Promise<CatalogIndex> | null = null;
const files = new Map<string, Promise<Catalog>>();

async function json<T>(url: string): Promise<T> {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`${url}: ${r.status}`);
  return (await r.json()) as T;
}
/** Remember an answer, but ask again after a failure. */
function kept<T>(p: Promise<T>, forget: () => void): Promise<T> {
  p.catch(forget);
  return p;
}

export function loadIndex(): Promise<CatalogIndex> {
  return (index ??= kept(json<CatalogIndex>(`${BASE}index.json`), () => (index = null)));
}

export function loadCatalog(v: CatalogVersion, tree: CatalogTree): Promise<Catalog> {
  const { file } = v[tree];
  let p = files.get(file);
  if (!p) files.set(file, (p = kept(json<CatalogFile>(BASE + file).then((f) => new Catalog(v, f)), () => files.delete(file))));
  return p;
}
