import { describe, expect, it } from "vitest";
import { measureTorsoWidth } from "@/features/mirror/tracking/silhouette";
import type { MaskLike } from "@/types/common.types";

function rectMask(width: number, height: number, spans: Array<[number, number, number, number]>): MaskLike {
  const data = new Float32Array(width * height);
  for (const [x0, x1, y0, y1] of spans) {
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) data[y * width + x] = 1;
  }
  return { data, width, height };
}

const torsoPoints = {
  shoulderLeft: { x: 0.7, y: 0.2 },
  shoulderRight: { x: 0.3, y: 0.2 },
  hipLeft: { x: 0.6, y: 0.8 },
  hipRight: { x: 0.4, y: 0.8 },
};

describe("torso silhouette width measurement", () => {
  it("measures the central chest and waist span from a person mask", () => {
    const mask = rectMask(100, 100, [[30, 70, 25, 75]]);
    const out = measureTorsoWidth(mask, torsoPoints, 1);
    expect(out.chest).toBeCloseTo(0.41, 2);
    expect(out.waist).toBeCloseTo(0.41, 2);
    expect(out.shoulderSpan).toBeCloseTo(0.4, 6);
  });

  it("ignores detached arms outside the central torso run", () => {
    const mask = rectMask(100, 100, [
      [35, 65, 25, 75], // torso
      [5, 15, 25, 75], // left arm, detached
      [85, 95, 25, 75], // right arm, detached
    ]);
    const out = measureTorsoWidth(mask, torsoPoints, 1);
    expect(out.chest).toBeCloseTo(0.31, 2);
    expect(out.waist).toBeCloseTo(0.31, 2);
  });

  it("uses a shoulder-width torso fallback when the hips are not visible", () => {
    const mask = rectMask(100, 100, [[30, 70, 20, 70]]);
    const out = measureTorsoWidth(
      mask,
      { shoulderLeft: { x: 0.7, y: 0.2 }, shoulderRight: { x: 0.3, y: 0.2 } },
      1,
    );
    expect(out.chest).toBeCloseTo(0.41, 2);
    expect(out.waist).toBeCloseTo(0.41, 2);
  });

  it("returns null widths for missing or empty masks", () => {
    const missing = measureTorsoWidth(null, torsoPoints);
    expect(missing.chest).toBeNull();
    expect(missing.waist).toBeNull();
    expect(missing.shoulderSpan).toBeCloseTo(0.4, 6);
    const empty = rectMask(100, 100, []);
    const none = measureTorsoWidth(empty, torsoPoints, 1);
    expect(none.chest).toBeNull();
    expect(none.waist).toBeNull();
    expect(none.shoulderSpan).toBeCloseTo(0.4, 6);
  });
});
