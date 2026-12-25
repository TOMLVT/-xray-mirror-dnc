import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { Catalog, NO_FILTER, SEGMENT_ROWS, VOLUME_COLUMNS, pictureUrl, segmentOf, sortConcepts, toCsv, volumeOf, type CatalogFile, type CatalogIndex, type CatalogTree } from "@/features/atlas/catalog/data";

const read = <T>(path: string): T => JSON.parse(readFileSync(new URL(`../../public/atlas/${path}`, import.meta.url), "utf8")) as T;
const index = read<CatalogIndex>("bp3d-catalog/index.json");
const load = (id: string, tree: CatalogTree): Catalog => {
  const v = index.versions.find((x) => x.id === id)!;
  return new Catalog(v, read<CatalogFile>(`bp3d-catalog/${v[tree].file}`));
};
const isa = load("4.3", "isa");
const partof = load("4.3", "partof");

describe("BodyParts3D catalogue", () => {
  it("has every data version of the source", () => {
    expect(index.versions.map((v) => v.id).sort()).toEqual(
      ["2.0", "2.0i", "20161017i3", "20161017i4", "20181210i412", "3.0", "3.0i", "4.0", "4.1", "4.3", "4.3i", "brain5.0", "brain5.0i", "heart5.0i"],
    );
  });

  // The tables in index.json are the site's own answers.
  for (const v of index.versions) {
    it(`counts ${v.id} as the source's segment table does`, () => {
      for (const tree of ["isa", "partof"] as const) {
        const cat = load(v.id, tree);
        expect(cat.concepts).toHaveLength(v[tree].count);
        expect(cat.table(NO_FILTER)).toEqual(v[tree].table);
        expect(new Set(cat.concepts.map((c) => c.fma)).size).toBe(v[tree].count);
        const { total, shown } = cat.query(NO_FILTER);
        expect(total).toBe(v[tree].count);
        expect(shown).toHaveLength(new Set(cat.concepts.map((c) => c.shape)).size);
        expect(shown.every((c) => c.keeper)).toBe(true);
      }
    });
  }

  it("puts the limits of segments and volumes on the right side", () => {
    expect([segmentOf(1431.1, 1500), segmentOf(914.2, 1431), segmentOf(914.2, 1431.1), segmentOf(0, 914.1), segmentOf(0, 914.2)]).toEqual(["H", "U", "", "L", ""]);
    expect([0.0999, 0.1, 0.35, 1, 9.99, 10].map(volumeOf)).toEqual([0, 1, 2, 3, 3, 4]);
  });

  it("shows as many as the table's cell says, for every cell", () => {
    for (const f of [NO_FILTER, { ...NO_FILTER, system: 1 }, { ...NO_FILTER, ta: true, height: 1300 }]) {
      const table = isa.table(f);
      SEGMENT_ROWS.forEach((segment, y) => VOLUME_COLUMNS.forEach((volume, x) => expect(isa.query({ ...f, segment, volume }).total).toBe(table[y][x])));
    }
  });

  it("finds concepts by either language, id or number", () => {
    const first = (query: string): string[] => partof.query({ ...NO_FILTER, unique: false, query }).shown.map((c) => c.fma);
    for (const q of ["heart", "tim", "FMA7088", "BP19861"]) expect(first(q)).toContain("7088");
    expect(first("no such thing")).toEqual([]);
  });

  it("keeps a concept findable when only its twin stands for the shared model", () => {
    const hidden = isa.concepts.find((c) => !c.keeper)!;
    expect(isa.twins(hidden).length).toBeGreaterThan(0);
    expect(isa.query({ ...NO_FILTER, query: `FMA${hidden.fma}` }).shown.map((c) => c.fma)).toContain(hidden.fma);
  });

  it("sorts both ways, names without a TA number last", () => {
    const vol = sortConcepts(isa.concepts, "volume", false, (c) => c.name).map((c) => c.volume);
    expect(vol).toEqual([...vol].sort((a, b) => b - a));
    for (const up of [true, false]) {
      const ta = sortConcepts(isa.concepts, "ta", up, (c) => c.name).map((c) => c.ta !== "");
      expect(ta.indexOf(false)).toBeGreaterThan(ta.lastIndexOf(true));
    }
  });

  it("uses meshes of the bundled 4.3 atlas only, so its models can be shown in 3D", () => {
    const atlas = new Set(read<{ elements: { k: string }[] }>("bp3d43-lite/index.json").elements.map((e) => e.k));
    for (const cat of [isa, partof, load("4.3i", "isa"), load("4.3i", "partof")]) {
      expect(cat.version.objects).toBe("4.3");
      for (const c of cat.concepts) {
        const els = cat.elements(c);
        expect(els.length).toBeGreaterThan(0);
        expect(els.every((e) => atlas.has(e))).toBe(true);
      }
    }
  });

  it("names every mesh after the smallest concept it belongs to", () => {
    for (const cat of [isa, partof]) {
      const smallest = new Map<string, number>();
      for (const c of cat.concepts) {
        const els = cat.elements(c);
        for (const e of els) smallest.set(e, Math.min(smallest.get(e) ?? Infinity, els.length));
      }
      for (const [e, n] of smallest) {
        const c = cat.ofMesh(e)!;
        expect(cat.elements(c)).toContain(e);
        expect(cat.elements(c)).toHaveLength(n);
      }
    }
  });

  it("builds the source's picture addresses, ids with a suffix included", () => {
    expect(pictureUrl(partof.version, "partof", partof.find("7088")!, "front")).toBe("https://lifesciencedb.jp/bp3d/bp3d_images/4.3.1403311232/4/FMA/70/88/FMA7088_front_120x120.png");
    const late = load("20181210i412", "isa");
    expect(pictureUrl(late.version, "isa", late.find("63612-R")!, "left", 640)).toBe("https://lifesciencedb.jp/bp3d/bp3d_images/5.3.1812101249/3/FMA/63/61/FMA63612-R_left_640x640.png");
    const none = load("20161017i3", "isa");
    expect(pictureUrl(none.version, "isa", none.concepts[0], "front")).toBeNull();
  });

  it("writes a CSV with one line per concept and quoted commas", () => {
    const heart = partof.find("7088")!;
    const lines = toCsv(partof.version, [heart, { ...heart, name: 'a, "b"' }]).trimEnd().split("\r\n");
    expect(lines).toHaveLength(3);
    expect(lines[1]).toMatch(/^4\.3,BP19861,FMA7088,Heart,Tim,/);
    expect(lines[2]).toContain('"a, ""b"""');
  });

  it("gives Vietnamese names that keep brain and heart ventricles apart", () => {
    const names = Object.fromEntries(load("brain5.0i", "isa").concepts.map((c) => [c.name, c.vi]));
    for (const [en, vi] of Object.entries(names)) if (/cerebral ventricle|lateral ventricle/i.test(en) && vi) expect(vi).not.toMatch(/tâm thất/i);
  });
});
