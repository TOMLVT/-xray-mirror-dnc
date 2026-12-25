import { describe, expect, it } from "vitest";
import { initialScreenFit, needsTranspose, updateScreenFit } from "@/features/mirror/engine/fit";
import type { Vec2 } from "@/types/common.types";

const square = (scale: number, cx = 0, cy = 0): Vec2[] => [
  [cx - scale, cy - scale],
  [cx + scale, cy - scale],
  [cx + scale, cy + scale],
  [cx - scale, cy + scale],
];

describe("needsTranspose", () => {
  it("accepts column-vector layout translation in slots 12..14", () => {
    const m = new Array(16).fill(0);
    m[12] = 0.1;
    m[13] = -0.2;
    m[14] = -46;
    expect(needsTranspose(m)).toBe(false);
  });

  it("detects row-vector layout translation in slots 3,7,11", () => {
    const m = new Array(16).fill(0);
    m[3] = 0.1;
    m[7] = -0.2;
    m[11] = -46;
    expect(needsTranspose(m)).toBe(true);
  });
});

describe("updateScreenFit", () => {
  it("leaves identity when model and landmarks already match", () => {
    const fit = updateScreenFit(initialScreenFit(), square(0.5), square(0.5));
    expect(fit.scale).toBeCloseTo(1, 10);
    expect(fit.x).toBeCloseTo(0, 10);
    expect(fit.y).toBeCloseTo(0, 10);
  });

  it("scales toward landmarks that are 1.4 times as large", () => {
    let fit = initialScreenFit();
    fit = updateScreenFit(fit, square(0.5), square(0.7));
    expect(fit.scale).toBeCloseTo(1.2, 6);
    expect(fit.x).toBeCloseTo(0, 6);
    expect(fit.y).toBeCloseTo(0, 6);
    for (let i = 0; i < 60; i++) fit = updateScreenFit(fit, square(0.5), square(0.7));
    expect(fit.scale).toBeCloseTo(1.4, 3);
  });

  it("clamps scale to the requested range", () => {
    let fit = initialScreenFit();
    for (let i = 0; i < 80; i++) fit = updateScreenFit(fit, square(0.1), square(1));
    expect(fit.scale).toBeCloseTo(1.6, 4);
    fit = initialScreenFit();
    for (let i = 0; i < 80; i++) fit = updateScreenFit(fit, square(2), square(0.2));
    expect(fit.scale).toBeCloseTo(0.6, 4);
  });

  it("shifts to follow a translated landmark set", () => {
    let fit = initialScreenFit();
    fit = updateScreenFit(fit, square(0.5, 0, 0), square(0.5, 0.4, -0.2));
    expect(fit.scale).toBeCloseTo(1, 6);
    expect(fit.x).toBeCloseTo(0.4 * 0.7, 6);
    expect(fit.y).toBeCloseTo(-0.2 * 0.7, 6);
    for (let i = 0; i < 80; i++) fit = updateScreenFit(fit, square(0.5, 0, 0), square(0.5, 0.4, -0.2));
    expect(fit.x).toBeCloseTo(0.4, 4);
    expect(fit.y).toBeCloseTo(-0.2, 4);
  });

  it("returns a copy of the state when there are fewer than two pairs", () => {
    const state = { scale: 1.2, x: 0.1, y: -0.3 };
    expect(updateScreenFit(state, [], [])).toEqual(state);
    expect(updateScreenFit(state, [[0, 0]], [[1, 1]])).toEqual(state);
  });

  it("uses only paired points when landmark arrays differ in length", () => {
    const state = initialScreenFit();
    const fit = updateScreenFit(state, square(0.5), square(0.5, 0.3, 0.3).slice(0, 2));
    expect(Number.isFinite(fit.scale)).toBe(true);
    expect(Number.isFinite(fit.x)).toBe(true);
    expect(Number.isFinite(fit.y)).toBe(true);
  });
});
