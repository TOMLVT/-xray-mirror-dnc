import { describe, expect, it } from "vitest";
import { bodyDetection, detectionScore, jointPlausibility, silhouetteFit } from "@/features/mirror/tracking/detection";
import type { MaskLike } from "@/types/common.types";

describe("body detection score (training blueprint formula)", () => {
  const weights = { visibility: 0.45, reprojection: 0.35, anatomical: 0.2 };

  it("combines the three components with normalized weights", () => {
    expect(detectionScore({ visibility: 1, reprojection: 0, anatomical: 0 }, weights)).toBeCloseTo(0.45, 6);
    expect(detectionScore({ visibility: 1, reprojection: 1, anatomical: 1 }, weights)).toBeCloseTo(1, 6);
    expect(detectionScore({ visibility: 0, reprojection: 0, anatomical: 0 }, weights)).toBe(0);
  });

  it("renormalizes the weights when no live segmentation mask provides reprojection", () => {
    const withMask = detectionScore({ visibility: 0.8, reprojection: 0.4, anatomical: 1 }, weights);
    const noMask = detectionScore({ visibility: 0.8, reprojection: null, anatomical: 1 }, weights);
    expect(noMask).toBeCloseTo((0.45 * 0.8 + 0.2 * 1) / 0.65, 6);
    expect(noMask).not.toBeCloseTo(withMask, 2);
  });

  it("clamps out-of-range and non-finite inputs", () => {
    expect(detectionScore({ visibility: 4, reprojection: -2, anatomical: Number.NaN }, weights)).toBeCloseTo(0.45, 6);
  });

  it("measures how many projected landmarks fall inside the person mask", () => {
    const data = new Float32Array(20);
    // Left half of the mask is occupied.
    for (let y = 0; y < 4; y++) for (let x = 0; x < 2; x++) data[y * 5 + x] = 0.9;
    const mask: MaskLike = { data, width: 5, height: 4 };
    expect(silhouetteFit([{ x: 0.1, y: 0.2 }, { x: 0.3, y: 0.8 }, { x: 0.75, y: 0.5 }], mask)).toBeCloseTo(2 / 3, 6);
    expect(silhouetteFit([{ x: 0.1, y: 0.2 }], null)).toBeNull();
    expect(silhouetteFit([], mask)).toBeNull();
  });

  it("rewards normal joint ranges and penalizes collapsed or hyperextended knees/elbows", () => {
    expect(jointPlausibility([175, 120, 90, 15])).toBeCloseTo(1, 2);
    expect(jointPlausibility([190, 0])).toBeLessThan(0.1);
    expect(jointPlausibility([null, null])).toBe(0.5);
  });

  it("produces a full breakdown with a mask", () => {
    const mask: MaskLike = { data: new Float32Array(100).fill(0.9), width: 10, height: 10 };
    const result = bodyDetection({
      visibility: 0.9,
      points: [{ x: 0.5, y: 0.5 }, { x: 0.2, y: 0.8 }],
      mask,
      angles: [170, 168],
    });
    expect(result.reprojection).toBe(1);
    expect(result.anatomical).toBeCloseTo(1, 2);
    expect(result.score).toBeGreaterThan(0.9);
  });
});
