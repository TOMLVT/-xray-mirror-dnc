import { describe, expect, it } from "vitest";
import { applyCoverToLandmarks, coverCrop, mapCoverPoint } from "@/features/mirror/tracking/cover";
import { downsampleMask } from "@/features/mirror/engine/mask";

describe("camera cover geometry", () => {
  it("leaves matching aspect ratios uncropped", () => {
    expect(coverCrop(1280, 720, 1280, 720)).toEqual({ x0: 0, y0: 0, x1: 1, y1: 1 });
    expect(coverCrop(0, 0, 390, 844)).toEqual({ x0: 0, y0: 0, x1: 1, y1: 1 });
  });

  it("crops the sides of a wide camera frame in a portrait phone pane", () => {
    const crop = coverCrop(1920, 1080, 390, 844);
    expect(crop.y0).toBe(0);
    expect(crop.y1).toBe(1);
    expect(crop.x0).toBeCloseTo(0.3699, 3);
    expect(crop.x1).toBeCloseTo(0.6301, 3);
    expect(mapCoverPoint({ x: 0.5, y: 0.4 }, crop)).toEqual({
      x: expect.closeTo(0.5, 5),
      y: expect.closeTo(0.4, 5),
    });
    const left = mapCoverPoint({ x: crop.x0, y: 0 }, crop);
    const right = mapCoverPoint({ x: crop.x1, y: 1 }, crop);
    expect(left.x).toBeCloseTo(0, 5);
    expect(right.x).toBeCloseTo(1, 5);
    expect(right.y).toBeCloseTo(1, 5);
  });

  it("crops top and bottom of a 16:9 camera frame in a wide landscape pane", () => {
    const crop = coverCrop(1280, 720, 844, 390);
    expect(crop.x0).toBe(0);
    expect(crop.x1).toBe(1);
    expect(crop.y0).toBeGreaterThan(0);
    expect(crop.y1).toBeLessThan(1);
    expect(crop.y0).toBeCloseTo(crop.y1 - (crop.y1 - crop.y0), 5);
    expect(crop.y0 + crop.y1).toBeCloseTo(1, 6);
    const top = mapCoverPoint({ x: 0.2, y: crop.y0, z: 0.1 }, crop);
    expect(top.y).toBeCloseTo(0, 5);
    expect(top.z).toBeCloseTo(0.1, 5);
  });

  it("maps landmarks in place while preserving extra tracker fields and scaling depth on x-crop", () => {
    const crop = coverCrop(1920, 1080, 390, 844);
    const point = { x: crop.x0, y: 0.25, z: 0.02, visibility: 0.8, presence: 0.7 };
    const list = [point];
    applyCoverToLandmarks(list, crop);
    expect(point.x).toBeCloseTo(0, 6);
    expect(point.y).toBeCloseTo(0.25, 6);
    const sx = crop.x1 - crop.x0;
    expect(point.z).toBeCloseTo(0.02 / sx, 6);
    expect(point.visibility).toBe(0.8);
    expect(point.presence).toBe(0.7);
  });

  it("samples only the visible cropped region of the body mask", () => {
    // 4x4 source: value = x + 4*y; crop x in [0.25, 0.75] (columns 1 and 2).
    const src = Array.from({ length: 16 }, (_, i) => i);
    const crop = { x0: 0.25, y0: 0, x1: 0.75, y1: 1 };
    const mask = downsampleMask(src, 4, 4, 192, undefined, crop);
    expect(mask.width).toBe(2);
    expect(mask.height).toBe(4);
    expect(Array.from(mask.data)).toEqual([1, 2, 5, 6, 9, 10, 13, 14]);
  });
});
