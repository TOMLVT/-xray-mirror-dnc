import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { Atlas, sectionPlane, type AtlasIndex } from "@/features/atlas/data/model";
import { edgeSides } from "@/features/atlas/viewer/orientation";

const load = (id: string): Atlas => new Atlas(JSON.parse(readFileSync(new URL(`../../public/atlas/${id}/index.json`, import.meta.url), "utf8")) as AtlasIndex);
const names = (yaw: number, pitch = 0): string[] => {
  const e = edgeSides(yaw, pitch);
  return [e.left, e.right, e.top, e.bottom];
};

describe("sides of the patient in the picture", () => {
  it("reads like a frontal film from the front: the patient's right on the left", () => {
    expect(names(0)).toEqual(["R", "L", "H", "F"]);
  });

  it("swaps sides from behind", () => {
    expect(names(Math.PI)).toEqual(["L", "R", "H", "F"]);
  });

  it("faces the patient to the left when seen from their left", () => {
    expect(names(Math.PI / 2)).toEqual(["A", "P", "H", "F"]);
    expect(names(-Math.PI / 2)).toEqual(["P", "A", "H", "F"]);
  });

  it("reads like an axial CT slice from the feet: right on the left, front on top", () => {
    expect(names(0, -1.45)).toEqual(["R", "L", "A", "P"]);
  });

  it("names only the main direction in oblique views", () => {
    expect(names(0.6)).toEqual(["R", "L", "H", "F"]);
    expect(names(1)).toEqual(["A", "P", "H", "F"]);
  });

  it.each(["bp3d43-lite", "hra-vhf-lite"])("matches the axes of %s", (id) => {
    const atlas = load(id);
    const centre = (side: string, axis: number): number => {
      const els = atlas.concepts.filter((c) => new RegExp(`\\b${side}\\b`, "i").test(c.name) && /femur|kidney|lung/i.test(c.name)).flatMap((c) => c.el);
      expect(els.length).toBeGreaterThan(0);
      const b = atlas.bbox(els)!;
      return (b[axis] + b[axis + 3]) / 2;
    };
    expect(centre("left", 0)).toBeGreaterThan(0.02);
    expect(centre("right", 0)).toBeLessThan(-0.02);
    const mid = (re: RegExp, axis: number): number => {
      const b = atlas.bbox(atlas.concepts.filter((c) => re.test(c.name)).flatMap((c) => c.el))!;
      return (b[axis] + b[axis + 3]) / 2;
    };
    expect(mid(/sternum|manubrium/i, 2)).toBeGreaterThan(mid(/thoracic vertebra/i, 2)); // +z is the front
  });

  it("keeps the part above an axial cut, so its cut face shows from the feet", () => {
    const b = [-0.3, 0, -0.15, 0.3, 1.7, 0.15];
    const hidden = (y: number, flip: boolean): boolean => {
      const p = sectionPlane("axial", b, 0.5, flip);
      return p[1] * y + p[3] > 0;
    };
    expect(hidden(0.2, false)).toBe(true);
    expect(hidden(1.5, false)).toBe(false);
    expect(hidden(1.5, true)).toBe(true);
  });
});
