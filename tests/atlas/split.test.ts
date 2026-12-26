import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { mirrorNameVi } from "@/utils/mirrorLink";
import { Atlas, type AtlasIndex } from "@/features/atlas/data/model";
import { bendLinks, curve, pointOn, type Rect } from "@/features/atlas/split/curves";
import { bestPorts, cardRect, cubicFlowPath, nearestPort, portPoint, spreadFlowLabels } from "@/features/atlas/split/flows";
import { DARK, LIT, TIED, darken, shades, towards } from "@/features/atlas/split/hover";
import { layoutLayers, outline, placeNames, routeLinks, spreadLabels, stackLayers, type Area, type Box, type Outline } from "@/features/atlas/split/layout";
import { LINKS } from "@/features/atlas/split/links";
import { MAX_LAYERS, planFor, straysOf, wallFor, type Plan } from "@/features/atlas/split/plan";
import { RECIPES, WALLS } from "@/features/atlas/split/recipes";
import { SPLIT_SOURCES } from "@/features/atlas/split/sources";
import { viName } from "@/features/atlas/data/vi";

const load = (id: string): Atlas => new Atlas(JSON.parse(readFileSync(new URL(`../../public/atlas/${id}/index.json`, import.meta.url), "utf8")) as AtlasIndex);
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

  it("has no stray opposite-side bones in the bundled limbs and still filters strays defensively", () => {
    for (const id of ["FMA7185", "FMA7186", "FMA7187", "FMA7088"]) {
      expect(straysOf(male, male.findById(id)), id).toEqual([]);
    }
    // Defensive check: if an unpatched atlas puts a left-hand mesh inside a right limb, straysOf catches it.
    const limb = male.findById("FMA7185");
    const leftFinger = male.concepts[male.findById("FMA23953")].el[0];
    const saved = male.concepts[limb].el;
    male.concepts[limb].el = [...saved, leftFinger];
    try {
      expect(straysOf(male, limb)).toEqual([leftFinger]);
    } finally {
      male.concepts[limb].el = saved;
    }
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

  it("uses accurate Vietnamese terminology and consistent in-life small intestine measurements", () => {
    const heart = RECIPES.find((r) => r.id === "heart")!;
    const papillary = heart.layers.find((l) => l.id === "papillary")!;
    expect(papillary.note.vi).toContain("thừng gân");
    expect(papillary.note.vi).not.toMatch(/dây chằng (van|gân)/);

    const bowel = RECIPES.find((r) => r.id === "small-intestine")!;
    expect(bowel.layers.find((l) => l.id === "duodenum")!.note.vi).toContain("25–30 cm");
    expect(bowel.layers.find((l) => l.id === "jejunum")!.note.vi).toContain("0,9 m ở người sống");
    expect(bowel.layers.find((l) => l.id === "ileum")!.note.vi).toContain("1,8 m ở người sống");

    const lung = RECIPES.find((r) => r.id === "lung")!;
    const lungSeg = lung.layers.find((l) => l.id === "segments")!;
    expect(lungSeg.note.vi).toContain("chưa có nhu mô phân thùy đáy trong");
    expect(lungSeg.note.en).toContain("medial basal segment");
  });

  it("drops the duplicate liver segment VI mesh so the liver has 8 Couinaud segments", () => {
    const liver = plan(male, "FMA7197");
    const segs = liver.layers.find((l) => l.id === "segments")!;
    expect(segs.els).toHaveLength(8);
    expect(segs.els.map((e) => male.elements[e].k)).not.toContain("FJ2409");
    expect(segs.els.map((e) => male.elements[e].k)).toContain("FJ2822");
    expect(liver.strays.map((e) => male.elements[e].k)).toEqual(["FJ2409"]);
  });

  it("joins layers that exist, each arrow with its text in both languages", () => {
    for (const [id, links] of Object.entries(LINKS)) {
      const r = RECIPES.find((x) => x.id === id);
      expect(r, id).toBeDefined();
      const known = new Set(r!.layers.map((l) => l.id));
      for (const l of links) {
        expect([known.has(l.from), known.has(l.to), l.from !== l.to, Boolean(l.text.vi), Boolean(l.text.en)], `${id}: ${l.from} > ${l.to}`).toEqual([true, true, true, true, true]);
      }
    }
    const vi = (p: Plan): string[] => p.links.map((l) => `${p.layers[l.from].id}>${p.layers[l.to].id}`);
    expect(vi(plan(male, "FMA7088"))).toEqual(["coronary>wall", "wall>veins", "papillary>valves", "cavity>valves"]);
    expect(vi(plan(male, "FMA7185"))).toEqual(["artery>muscle", "muscle>vein", "muscle>bone"]);
  });

  it("credits its sources on the About page and in the notices", () => {
    const about = readFileSync(new URL("../../atlas.html", import.meta.url), "utf8");
    const notices = readFileSync(new URL("../../THIRD-PARTY-NOTICES.md", import.meta.url), "utf8");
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

  it("stacks the layers up to the right inside the stage, most of each one uncovered", () => {
    for (const n of [2, 5, 6, 7]) {
      const a = { ...area(770, 588), label: 46 };
      const st = stackLayers(n, { w: 0.12, h: 0.13 }, a, 96)!;
      expect(st, String(n)).not.toBeNull();
      st.cells.slice(1).forEach((c, i) => {
        expect(c.x - st.cells[i].x).toBeGreaterThanOrEqual(96);
        expect(c.y).toBeGreaterThan(st.cells[i].y);
      });
      expect(1 - Math.max(0, 1 - st.dx / st.w) * (1 - st.dy / st.h)).toBeGreaterThan(0.6);
      const last = st.cells[n - 1];
      expect(last.x + st.w / 2).toBeLessThanOrEqual(a.w / 2 - a.side + 0.5);
      expect(last.y + st.h / 2).toBeLessThanOrEqual(a.h / 2 - a.top - a.label + 0.5);
      expect(st.cells[0].y - st.h / 2).toBeGreaterThanOrEqual(-a.h / 2 + a.bottom - 0.5);
    }
    expect(stackLayers(12, { w: 0.12, h: 0.13 }, area(770, 588), 86)).toBeNull();
  });

  it("keeps the names of stacked layers on one line clear of each other", () => {
    const shapes = Array.from({ length: 7 }, (_, i) => {
      const [x, y, r] = [90 + i * 96, 420 - i * 42, i === 2 || i === 3 ? 18 : 55];
      return outline([[x - r, y - r], [x + r, y - r], [x - r, y + r], [x + r, y + r]]);
    });
    const sizes = [66, 88, 160, 78, 74, 78, 78].map((w) => ({ w, h: 24 }));
    const at = placeNames(shapes, sizes, 770, 70);
    at.forEach((a, i) => {
      expect(a.px).toBeGreaterThanOrEqual(a.x);
      expect(a.px).toBeLessThanOrEqual(a.x + sizes[i].w);
      at.slice(i + 1).forEach((b, k) => expect(a.x + sizes[i].w <= b.x || b.x + sizes[i + 1 + k].w <= a.x || Math.abs(a.y - b.y) >= 24).toBe(true));
    });
  });

  it("runs the arrows below the layers without laying one text over another", () => {
    const shapes = (n: number): Outline[] => Array.from({ length: n }, (_, i) => outline([[40 + i * 110, 300 - i * 25], [180 + i * 110, 300 - i * 25], [40 + i * 110, 440 - i * 25], [180 + i * 110, 440 - i * 25]]));
    for (const id of ["FMA7088", "FMA7310", "FMA7197", "FMA50801", "FMA46565"]) {
      const p = plan(male, id);
      const s = shapes(p.layers.length);
      const links = p.links.map((l) => ({ from: l.from, to: l.to, w: 60 + l.text.vi.length * 6, h: 22 }));
      const routes = routeLinks(s, links, 900);
      const box = routes.map((r, i) => ({ l: Math.min(r.x1, r.x2, r.tx - links[i].w / 2), r: Math.max(r.x1, r.x2, r.tx + links[i].w / 2), y: r.y }));
      routes.forEach((r, i) => {
        for (const [x, k] of [[r.x1, links[i].from], [r.x2, links[i].to]]) {
          expect(x).toBeGreaterThanOrEqual(s[k].l);
          expect(x).toBeLessThanOrEqual(s[k].r);
        }
        expect(r.y).toBeGreaterThan(Math.max(r.y1, r.y2));
        box.slice(i + 1).forEach((q) => expect(q.l > box[i].r || box[i].l > q.r || Math.abs(q.y - r.y) >= 22).toBe(true));
      });
    }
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

describe("what the pointer brings out", () => {
  const links = [{ from: 0, to: 1 }, { from: 1, to: 3 }];
  it("lights the layer pointed at, half-lights the ones tied to it and darkens the rest", () => {
    expect(shades(5, links, 1, -1)).toEqual([TIED, LIT, DARK, TIED, DARK]);
    expect(shades(5, links, -1, 1)).toEqual([DARK, LIT, DARK, LIT, DARK]);
    expect(shades(3, links, -1, -1)).toEqual([LIT, LIT, LIT]);
  });

  it("darkens a colour in step, and leaves a lit one alone", () => {
    const c: [number, number, number] = [0.8, 0.5, 0.4];
    darken(c, 0, 0.36).forEach((v, a) => expect(v).toBeCloseTo(c[a]));
    const sum = (d: number): number => darken(c, d, 0.36).reduce((t, v) => t + v, 0);
    expect(sum(0.5)).toBeLessThan(sum(0));
    expect(sum(1)).toBeLessThan(sum(0.5));
  });

  it("glides to its goal at the same pace whatever the frame rate, and arrives", () => {
    let a = 0;
    for (let i = 0; i < 12; i++) a = towards(a, 1, 8, 95);
    expect(a).toBeCloseTo(towards(towards(0, 1, 48, 95), 1, 48, 95), 5);
    expect(towards(0, 1, Infinity, 95)).toBe(1);
    for (let i = 0; i < 80; i++) a = towards(a, 1, 16, 95);
    expect(a).toBe(1);
  });
});

describe("arrows between layers lying anywhere", () => {
  const at = (x: number, y: number, r = 40): Outline => outline([[x - r, y - r], [x + r, y - r], [x - r, y + r], [x + r, y + r]]);
  const room: Rect = [0, 0, 900, 600];
  const text = { w: 90, h: 22 };

  it("leaves one layer and meets the other, whichever way it goes", () => {
    for (const [x, y] of [[600, 300], [100, 300], [300, 80], [520, 540]]) {
      const [a, b] = [at(300, 300), at(x, y)];
      const c = curve(a, b, 0.28);
      expect(Math.hypot(c.a[0] - 300, c.a[1] - 300)).toBeCloseTo(47, 0);
      expect(Math.hypot(c.b[0] - x, c.b[1] - y)).toBeCloseTo(47, 0);
    }
  });

  it("bends round a layer and a name in the way", () => {
    const layers = [at(150, 300), at(450, 300, 50), at(750, 300)];
    const names: Rect[] = [[110, 346, 190, 370], [400, 356, 500, 380], [710, 346, 790, 370]];
    const [b] = bendLinks(layers, names, [{ from: 0, to: 2, ...text }], room);
    const c = curve(layers[0], layers[2], b.bow);
    for (let t = 0; t <= 1; t += 0.05) {
      const [x, y] = pointOn(c, t);
      expect(Math.hypot(x - 450, y - 300)).toBeGreaterThan(50);
      expect(names.some((n) => x > n[0] && x < n[2] && y > n[1] && y < n[3])).toBe(false);
    }
  });

  it("keeps the arrows there and back apart, and holds on to a bend that still works", () => {
    const layers = [at(200, 300), at(600, 300)];
    const links = [{ from: 0, to: 1, ...text }, { from: 1, to: 0, ...text }];
    const bends = bendLinks(layers, [null, null], links, room);
    const [p, q] = links.map((l, i) => pointOn(curve(layers[l.from], layers[l.to], bends[i].bow), 0.5));
    expect(Math.abs(p[1] - q[1])).toBeGreaterThan(22);
    expect(bendLinks([at(204, 303), layers[1]], [null, null], links, room, bends)).toEqual(bends);
  });
});

describe("Figma-style card flows", () => {
  const c1 = cardRect(40, 80, 220, 260);
  const c2 = cardRect(280, 80, 460, 260);
  const c3 = cardRect(520, 80, 700, 260);
  const c4 = cardRect(40, 320, 220, 500);

  it("connects adjacent horizontal cards right-to-left and non-adjacent same-row cards via bottom arc", () => {
    expect(bestPorts(c1, c2)).toEqual({ fromPort: "right", toPort: "left" });
    expect(bestPorts(c2, c1)).toEqual({ fromPort: "left", toPort: "right" });
    expect(bestPorts(c1, c3)).toEqual({ fromPort: "bottom", toPort: "bottom" });
    expect(bestPorts(c1, c4)).toEqual({ fromPort: "bottom", toPort: "top" });
  });

  it("respects fixed user-chosen ports and snaps to the nearest card edge port", () => {
    expect(bestPorts(c1, c2, "top", "bottom")).toEqual({ fromPort: "top", toPort: "bottom" });
    expect(nearestPort(c2, 275, 170).side).toBe("left");
    expect(nearestPort(c2, 370, 72).side).toBe("top");
  });

  it("produces valid cubic Bezier path, arrowhead, and spreads overlapping flow labels", () => {
    const a = portPoint(c1, "right");
    const b = portPoint(c2, "left");
    const flow = cubicFlowPath(a, "right", b, "left");
    expect(flow.line).toMatch(/^M220\.0 170\.0C/);
    expect(flow.head).toMatch(/^M280\.0 170\.0L/);
    expect(flow.mid[0]).toBeCloseTo(250, 0);
    expect(flow.mid[1]).toBeCloseTo(170, 0);

    const spread = spreadFlowLabels(
      [[250, 170], [250, 170]],
      [{ w: 120, h: 24 }, { w: 120, h: 24 }],
      [10, 60, 800, 560],
    );
    expect(Math.abs(spread[0][1] - spread[1][1])).toBeGreaterThanOrEqual(24);
  });
});
