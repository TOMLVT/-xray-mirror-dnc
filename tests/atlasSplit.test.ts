import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { mirrorNameVi } from "../src/atlas/mirrorLink";
import { Atlas, type AtlasIndex } from "../src/atlas/model";
import { layoutLayers, spreadLabels, type Area, type Box } from "../src/atlas/split/layout";
import { MAX_LAYERS, planFor, straysOf, wallFor, type Plan } from "../src/atlas/split/plan";
import { RECIPES, WALLS } from "../src/atlas/split/recipes";
import { SPLIT_SOURCES } from "../src/atlas/split/sources";
import { viName } from "../src/atlas/vi";

const load = (id: string): Atlas => new Atlas(JSON.parse(readFileSync(new URL(`../public/atlas/${id}/index.json`, import.meta.url), "utf8")) as AtlasIndex);
const male = load("bp3d43-lite");
const female = load("hra-vhf-lite");
const plan = (a: Atlas, id: string): Plan => {
  const p = planFor(a, a.findById(id));
  expect(p, id).not.toBeNull();
  return p!;
};
const ids = (p: Plan): string[] => p.layers.map((l) => l.id);

describe("layers of a structure", () => {
  it("puts every mesh in exactly one layer, for every structure of both atlases", () => {
    for (const a of [male, female]) {
      let plans = 0;
      a.concepts.forEach((c, ci) => {
        const p = planFor(a, ci);
        if (!p) return;
        plans++;
        const placed = [...p.layers.flatMap((l) => l.els), ...p.strays].sort((x, y) => x - y);
        if (placed.join() !== [...c.el].sort((x, y) => x - y).join()) throw new Error(`${c.id} ${c.name}`);
        if (p.layers.length < 2 || p.layers.length > MAX_LAYERS || p.layers.some((l) => !l.els.length)) throw new Error(`${c.id} ${c.name}: ${p.layers.length}`);
      });
      expect(plans).toBeGreaterThan(100);
    }
  });

  it("leaves nothing over in the main organs", () => {
    const organs: [Atlas, string[]][] = [
      [male, ["FMA7088", "FMA7310", "FMA7309", "FMA7197", "FMA50801", "FMA46565", "FMA7201", "FMA7200"]],
      [female, ["UBERON:0004538", "UBERON:0004539", "UBERON:0004548"]],
    ];
    for (const [a, list] of organs) for (const id of list) expect(ids(plan(a, id)), id).not.toContain("other");
  });

  it("goes from the outside in", () => {
    const en = (p: Plan): string[] => p.layers.map((l) => ("text" in l.label ? l.label.text.vi : l.id));
    expect(en(plan(male, "FMA7088"))).toEqual(["Động mạch vành", "Tĩnh mạch tim", "Thành tim (cơ tim)", "Cơ nhú", "Van tim", "Buồng tâm thất"]);
    expect(en(plan(female, "UBERON:0004538")).slice(0, 4)).toEqual(["Bao xơ", "Vỏ thận", "Cột thận", "Tháp thận (tủy thận)"]);
    expect(en(plan(female, "UBERON:0004548"))).toEqual(["Kết mạc", "Lớp xơ", "Lớp mạch", "Lớp thần kinh (võng mạc)", "Thể thủy tinh và dây treo", "Thủy dịch và dịch kính"]);
    const arm = plan(male, "FMA7185");
    expect(arm.order).toBe("depth");
    expect(ids(arm)).toEqual(["fascia", "muscle", "vein", "artery", "bone"]);
  });

  it("does not call a set of vessels superficial or deep", () => {
    for (const a of [male, female])
      a.concepts.forEach((c, ci) => {
        const p = planFor(a, ci);
        if (p?.order === "depth" && !p.sources.length) throw new Error(`${c.name}: no source for its order`);
      });
  });

  it("leaves out right finger bones that lie in the left hand", () => {
    const ci = male.findById("FMA7185");
    const strays = straysOf(male, ci);
    expect(strays).toHaveLength(10);
    for (const e of strays) expect(male.elements[e].b[0]).toBeGreaterThan(0.1);
    expect(straysOf(male, male.findById("FMA7186"))).toEqual([]);
    expect(straysOf(male, male.findById("FMA7088"))).toEqual([]);
  });

  it("describes in words an organ that is one solid mesh, and links to one with real layers", () => {
    const kidney = male.findById("FMA7205");
    expect(planFor(male, kidney)).toBeNull();
    expect(wallFor(male, kidney)).not.toBeNull();
    expect(wallFor(male, male.findById("FMA7148"))).not.toBeNull();
    for (const id of ["UBERON:0004538", "UBERON:0004539", "UBERON:0002113"]) expect(planFor(female, female.findById(id)), id).not.toBeNull();
  });

  it("writes every recipe in both languages and names its sources", () => {
    for (const r of RECIPES) {
      expect(r.sources.length).toBeGreaterThan(0);
      for (const l of r.layers) expect([l.name.vi, l.name.en, l.note?.vi, l.note?.en].every(Boolean), l.id).toBe(true);
    }
    for (const x of [...RECIPES, ...WALLS]) for (const s of x.sources) expect(SPLIT_SOURCES[s], s).toBeDefined();
  });

  it("credits its sources on the About page and in the notices", () => {
    const about = readFileSync(new URL("../atlas.html", import.meta.url), "utf8");
    const notices = readFileSync(new URL("../THIRD-PARTY-NOTICES.md", import.meta.url), "utf8");
    expect(about).toContain('data-src-sex="split"');
    for (const text of ["OpenStax", "Bronchopulmonary_segment", "Liver_segment"]) {
      expect(about, text).toContain(text);
      expect(notices, text).toContain(text);
    }
  });
});

describe("layout of the layers", () => {
  const area = (w: number, h: number): Area => ({ w, h, top: 70, bottom: 80, side: 20, label: 44, gap: 12 });
  const cases: Box[][] = [
    [{ w: 0.1, h: 0.1, min: 120 }, { w: 0.1, h: 0.12, min: 150 }],
    Array.from({ length: 6 }, (_, i) => ({ w: 0.05 + i * 0.01, h: 0.09, min: 110 + i * 10 })),
    Array.from({ length: 5 }, () => ({ w: 0.2, h: 0.75, min: 120 })),
    Array.from({ length: 12 }, (_, i) => ({ w: i ? 0.002 : 0.2, h: 0.06, min: 130 })),
  ];
  it("fits the stage without layers or names on top of each other", () => {
    for (const boxes of cases)
      for (const a of [area(838, 582), area(1400, 900), area(390, 620)]) {
        const { scale, cells } = layoutLayers(boxes, a);
        const r = boxes.map((b, i) => {
          const w = Math.max(b.w / scale, b.min);
          const h = b.h / scale;
          return { l: cells[i].x - w / 2, r: cells[i].x + w / 2, t: cells[i].y + h / 2, b: cells[i].y - h / 2 - a.label, row: cells[i].row };
        });
        for (const q of r) {
          expect(q.l).toBeGreaterThanOrEqual(-a.w / 2 - 0.5);
          expect(q.r).toBeLessThanOrEqual(a.w / 2 + 0.5);
          expect(q.t).toBeLessThanOrEqual(a.h / 2 - a.top + 0.5);
          expect(q.b).toBeGreaterThanOrEqual(-a.h / 2 + a.bottom - 0.5);
        }
        r.forEach((p, i) => r.slice(i + 1).forEach((q) => expect(p.r <= q.l + 0.5 || q.r <= p.l + 0.5 || p.b >= q.t - 0.5 || q.b >= p.t - 0.5).toBe(true)));
      }
  });

  it("reads left to right, then down", () => {
    const { cols, cells } = layoutLayers(cases[1], area(838, 582));
    cells.forEach((c, i) => {
      expect(c.row).toBe(Math.floor(i / cols));
      if (i && cells[i - 1].row === c.row) expect(c.x).toBeGreaterThan(cells[i - 1].x);
      if (i && cells[i - 1].row < c.row) expect(c.y).toBeLessThan(cells[i - 1].y);
    });
  });

  it("keeps part names apart and in the order of their parts", () => {
    const want = [100, 101, 102, 400, 90];
    const y = spreadLabels(want, [20, 34, 20, 20, 20], 76, 500, 6);
    const order = [4, 0, 1, 2, 3];
    const h = [20, 34, 20, 20, 20];
    order.slice(1).forEach((i, k) => expect(y[i] - y[order[k]]).toBeGreaterThanOrEqual((h[i] + h[order[k]]) / 2 + 6 - 1e-6));
    expect(y[3]).toBe(400);
  });
});

describe("sides in Vietnamese names", () => {
  it("never gives a left structure a right name, or the other way round", () => {
    expect(mirrorNameVi("Left lung")).toBe("Phổi trái");
    expect(mirrorNameVi("Right lung")).toBe("Phổi phải");
    expect(viName("Right branch of left artery").text).toMatch(/phải.*trái/);
    for (const a of [male, female])
      for (const c of a.concepts) {
        const vi = mirrorNameVi(c.name) || viName(c.name).text;
        if (/\bleft\b/i.test(c.name) && !/trái/i.test(vi)) throw new Error(`${c.name} -> ${vi}`);
        if (/\bright\b/i.test(c.name) && !/phải/i.test(vi)) throw new Error(`${c.name} -> ${vi}`);
      }
  });
});
