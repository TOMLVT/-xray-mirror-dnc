import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { CASES, STRUCTURES } from "@/features/atlas/film/cases";
import { layoutLabels, moved, resolve } from "@/features/atlas/film/scene";
import { SOURCES } from "@/features/atlas/film/sources";
import { Cycle, beatAt, ddxAt, nextFreeze, numAt, partOf, sourcesOf, stepAt, stepIndex, stepsOf, type Anchor, type Beat, type Text } from "@/features/atlas/film/timeline";
import { Atlas } from "@/features/atlas/data/model";

const atlases = ["bp3d43-lite", "hra-vhf-lite"].map((d) => new Atlas(JSON.parse(readFileSync(new URL(`../../public/atlas/${d}/index.json`, import.meta.url), "utf8"))));

/** Every bilingual text inside a case. */
function texts(x: unknown, out: Text[] = []): Text[] {
  if (Array.isArray(x)) x.forEach((v) => texts(v, out));
  else if (x && typeof x === "object") {
    if ("vi" in x && "en" in x) out.push(x as Text);
    else Object.values(x).forEach((v) => texts(v, out));
  }
  return out;
}

describe("clinical films: structures", () => {
  it.each(Object.keys(STRUCTURES))("%s exists in the atlases that use it", (key) => {
    const where = ["vocalFolds", "thyroidGland"].includes(key) ? atlases.slice(0, 1) : atlases; // see the notes in cases.ts
    for (const a of where) expect(resolve(a, key).length).toBeGreaterThan(0);
  });
});

describe.each(CASES.map((c) => [c.id, c] as const))("clinical film %s", (_, c) => {
  it("keeps its beats in time order and inside the film", () => {
    c.beats.forEach((b, i) => {
      expect(b.t).toBeGreaterThanOrEqual(i ? c.beats[i - 1].t : 0);
      expect(b.t).toBeLessThan(c.end);
    });
  });

  it("only names structures and diagnoses that exist", () => {
    const keys = [...c.show, ...c.explore];
    const anchors: Anchor[] = [];
    for (const b of c.beats) {
      keys.push(...(b.glow ?? []));
      if (b.view) anchors.push(b.view.at, ...(b.view.cutAbove ? [b.view.cutAbove] : []));
      if (typeof b.prop === "object") anchors.push(...b.prop.path);
      anchors.push(...(b.freeze?.marks.map((m) => m.at) ?? []));
      for (const d of Object.keys(b.ddx ?? {})) expect(c.ddx?.map((x) => x.id)).toContain(d);
    }
    const named = (a: Anchor): string[] => ("between" in a ? a.between.flatMap(named) : "from" in a ? named(a.from) : "s" in a ? [a.s] : a.ribs);
    for (const a of anchors) keys.push(...named(a));
    for (const k of keys) expect(STRUCTURES).toHaveProperty(k);
  });

  it("covers the whole film with steps, each with a basis and a source", () => {
    const steps = stepsOf(c);
    expect(steps.length).toBeGreaterThanOrEqual(6);
    expect(steps[0].start).toBe(0);
    expect(steps.at(-1)!.end).toBe(c.end);
    steps.forEach((s, i) => {
      expect(s.from.length).toBeGreaterThan(0);
      expect(stepIndex(steps, s.start)).toBe(i);
      // Long enough to read the caption that comes with it.
      const said = beatAt(c.beats, "caption", s.start)!.caption!;
      expect(s.end - s.start, s.name.en).toBeGreaterThanOrEqual(4);
      expect(said.vi).not.toBe("");
    });
    for (const id of sourcesOf(c)) expect(SOURCES[id].url).toMatch(/^https:\/\//);
  });

  it("has every text in both languages and one right answer per question", () => {
    for (const q of c.recall) expect(q.choices.filter((x) => x.right)).toHaveLength(1);
    for (const t of texts(c)) {
      expect(t.vi.trim()).not.toBe("");
      expect(t.en.trim()).not.toBe("");
    }
  });

  it("only ever shows the correct course, and the patient ends well", () => {
    for (const t of texts(c)) expect(t.vi).not.toMatch(/sai lầm|hậu quả/i);
    expect(numAt(c.beats, "sys", c.end)).toBeGreaterThan(105);
    expect(numAt(c.beats, "vent", c.end)).toBeGreaterThan(0.5);
    if (c.ddx) expect(Object.values(ddxAt(c, c.end)).filter((s) => s === "confirmed")).toHaveLength(1);
  });

  it("stops at every freeze once", () => {
    let t = 0;
    let n = 0;
    for (let f = nextFreeze(c.beats, t, c.end); f; f = nextFreeze(c.beats, t, c.end)) {
      t = f.t;
      n++;
    }
    expect(n).toBe(c.beats.filter((b) => b.freeze).length);
  });
});

describe("clinical films: sources", () => {
  it("uses every listed source", () => {
    expect([...new Set(CASES.flatMap(sourcesOf))].sort()).toEqual(Object.keys(SOURCES).sort());
  });
});

describe("clinical films: timeline and layout", () => {
  const beats: Beat[] = [{ t: 0, num: { hr: 60 }, ecg: "off" }, { t: 5, ecg: "sinus" }, { t: 10, num: { hr: 120 } }];

  it("moves numbers smoothly and switches steps at their beat", () => {
    expect(numAt(beats, "hr", 5)).toBe(90);
    expect(numAt(beats, "hr", 50)).toBe(120);
    expect(stepAt(beats, "ecg", 4.9)).toBe("off");
    expect(stepAt(beats, "ecg", 5)).toBe("sinus");
  });

  it("counts heartbeats while the rate changes", () => {
    const c = new Cycle(beats, "hr", 20);
    expect(c.at(10)).toBeCloseTo(15, 1); // 90 a minute on average for 10 s
    expect(c.at(20) - c.at(10)).toBeCloseTo(20, 1);
  });

  it("slides an instrument in from its outer end", () => {
    const line: [number, number][] = [[0, 0], [10, 0], [10, 10]];
    expect(partOf(line, 0)).toEqual([[0, 0], [0, 0]]);
    expect(partOf(line, 0.75)).toEqual([[0, 0], [10, 0], [10, 5]]);
    expect(partOf(line, 1)).toBe(line);
  });

  it("bends a trachea below its fixed top", () => {
    const f = { pivot: [0, 1, 0], scale: 1, shift: [0.1, 0, 0], shear: 0.5, inflate: 0, tint: [1, 1, 1], tintAmount: 0, spot: [0, 0, 0, 0], boost: 1, flow: 0 } as Parameters<typeof moved>[1];
    expect(moved([0, 1, 0], f)[0]).toBe(0);
    expect(moved([0, 0.75, 0], f)[0]).toBeCloseTo(0.05);
    expect(moved([0, 0, 0], f)[0]).toBeCloseTo(0.1);
  });

  it("stacks labels without overlap and above the caption", () => {
    const l = layoutLabels([{ x: 10, y: 380, height: 40 }, { x: 20, y: 385, height: 40 }, { x: 900, y: 50, height: 40 }], 1000, { left: 100, right: 50 }, 400);
    expect(l[0].side).toBe("left");
    expect(l[2].side).toBe("right");
    expect(l[1].top - l[0].top).toBeGreaterThanOrEqual(50);
    expect(l[1].top + 40).toBeLessThanOrEqual(400);
  });
});
