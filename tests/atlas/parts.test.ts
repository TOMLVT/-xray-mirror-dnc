import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { Atlas, type AtlasIndex } from "@/features/atlas/data/model";
import { indexParts, partsIn, searchParts, type Part } from "@/features/atlas/data/parts";
import { categoryLabel } from "@/features/atlas/i18n";

const read = (id: string): Atlas => new Atlas(JSON.parse(readFileSync(new URL(`../../public/atlas/${id}/index.json`, import.meta.url), "utf8")) as AtlasIndex);
const atlas = read("bp3d43-lite");
const whole = (a: Atlas, name: string): Part => {
  const ci = a.concepts.findIndex((c) => c.name === name);
  return { ci, cat: null, els: a.concepts[ci].el };
};
const names = (a: Atlas, p: Part): string[] => partsIn(a, p).map((k) => (k.ci >= 0 ? a.concepts[k.ci].name : `[${k.cat}]`));

describe("the parts of a structure", () => {
  it("go down one step at a time", () => {
    expect(names(atlas, whole(atlas, "alimentary system"))).toEqual(["gastrointestinal tract", "mouth", "pancreaticobiliary system"]);
    expect(names(atlas, whole(atlas, "stomach"))).toEqual([]);
  });

  it("are listed once: what lies in another part is found there", () => {
    const kids = names(atlas, whole(atlas, "cardiovascular system"));
    expect(kids).toContain("systemic arterial system");
    expect(kids).not.toContain("systemic arterial tree");
    const system = partsIn(atlas, whole(atlas, "cardiovascular system")).find((k) => atlas.concepts[k.ci]?.name === "systemic arterial system")!;
    expect(names(atlas, system)).toContain("systemic arterial tree");
    expect(names(atlas, whole(atlas, "small intestine"))).toEqual(["duodenum", "ileum", "jejunum"]);
  });

  it("skip a step that says nothing new", () => {
    expect(names(atlas, whole(atlas, "skeletal system"))).not.toContain("skeleton (in vivo)");
    expect(names(atlas, whole(atlas, "skeletal system")).length).toBeGreaterThan(1);
  });

  it("gather many loose pieces by what they are", () => {
    expect(names(atlas, whole(atlas, "heart"))).toContain("[artery]");
  });

  it("keep to the meshes shown", () => {
    const heart = whole(atlas, "heart");
    const some = { ...heart, els: heart.els.slice(0, 10) };
    for (const k of partsIn(atlas, some)) expect(k.els.every((e) => some.els.includes(e))).toBe(true);
  });

  it("make up a layer that is no structure itself", () => {
    const els = atlas.elements.flatMap((e, i) => (e.t === "cartilage" ? [i] : []));
    const kids = partsIn(atlas, { ci: -1, cat: null, els });
    expect(new Set(kids.flatMap((k) => k.els)).size).toBe(els.length);
  });

  it.each(["bp3d43-lite", "hra-vhf-lite"])("leave nothing out and come to an end (%s)", (id) => {
    const a = read(id);
    const walk = (p: Part, way: Set<number>): void => {
      expect(way.size).toBeLessThan(40);
      const kids = partsIn(a, p, way);
      if (!kids.length) return;
      const held = new Set(kids.flatMap((k) => k.els));
      for (const e of p.els) expect(held.has(e) || a.concepts[a.conceptOf(e)].el.length >= p.els.length).toBe(true);
      const next = new Set([...way, p.ci]);
      for (const k of kids) if (k.els.length > 40) walk(k, next);
    };
    a.concepts.forEach((c, ci) => {
      if (c.el.length > 1 && c.el.length < 300) walk({ ci, cat: null, els: c.el }, new Set());
    });
  });

  it("indexes and searches constituent parts in Vietnamese and English, scoped to the structure", () => {
    const heart = whole(atlas, "heart");
    const nameOf = (p: Part): string => (p.ci >= 0 ? (atlas.viNames[p.ci] || atlas.concepts[p.ci].name) : categoryLabel("vi", p.cat ?? "", p.cat ?? ""));
    const otherOf = (p: Part): string => (p.ci >= 0 ? atlas.concepts[p.ci].name : "");
    const idx = indexParts(atlas, heart, nameOf, otherOf);

    expect(idx.nodes.length).toBeGreaterThan(5);

    // Vietnamese with and without accents finds cardiac parts, never unrelated structures like femur
    const byVi = searchParts(atlas, idx, "tâm thất");
    const byPlain = searchParts(atlas, idx, "tam that");
    expect(byVi.total).toBeGreaterThan(0);
    expect(byPlain.total).toBeGreaterThan(0);
    expect(byVi.tops.length).toBeGreaterThan(0);
    expect(byVi.best).not.toBeNull();

    // Unrelated organ outside heart returns 0 results even though it exists in the atlas
    expect(searchParts(atlas, idx, "xương đùi").total).toBe(0);
    expect(searchParts(atlas, idx, "femur").total).toBe(0);

    // English query works
    const byEn = searchParts(atlas, idx, "coronary");
    expect(byEn.total).toBeGreaterThan(0);

    // Category-group nodes (ci === -1, e.g. "Động mạch") are searchable too
    const byCat = searchParts(atlas, idx, "động mạch");
    expect(byCat.total).toBeGreaterThan(0);
    expect(byCat.matched.size).toBe(byCat.total);

    // Empty query returns empty result
    expect(searchParts(atlas, idx, "   ")).toEqual({ total: 0, tops: [], matched: new Set(), ways: new Set(), best: null });
  });

  it("searches large compound structures (organ region) quickly and promotes matching branches cleanly", () => {
    const region = whole(atlas, "organ region");
    const nameOf = (p: Part): string => (p.ci >= 0 ? (atlas.viNames[p.ci] || atlas.concepts[p.ci].name) : categoryLabel("vi", p.cat ?? "", p.cat ?? ""));
    const otherOf = (p: Part): string => (p.ci >= 0 ? atlas.concepts[p.ci].name : "");
    const idx = indexParts(atlas, region, nameOf, otherOf);

    const res = searchParts(atlas, idx, "động mạch");
    expect(res.total).toBeGreaterThan(5);
    expect(res.tops.length).toBeGreaterThan(0);
    expect(res.tops.length).toBeLessThanOrEqual(res.total);
    // Searching a term that also appears in the root ("cơ quan") still surfaces constituent children at top level
    const organHits = searchParts(atlas, idx, "cơ quan");
    expect(organHits.total).toBeGreaterThan(1);
    expect(organHits.tops.every((t) => t !== idx.root)).toBe(true);
  });
});
