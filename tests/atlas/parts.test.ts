import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { Atlas, type AtlasIndex } from "@/features/atlas/data/model";
import { partsIn, type Part } from "@/features/atlas/data/parts";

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
});
