import { describe, expect, it } from "vitest";
import {
  IDENTITY_VIEW,
  VIEW_MAX_SCALE,
  clampView,
  isIdentityView,
  panView,
  stageToContent,
  zoomViewAt,
} from "@/features/mirror/engine/viewZoom";

describe("stage zoom and pan", () => {
  it("keeps the point under the cursor fixed while zooming", () => {
    const v = zoomViewAt(IDENTITY_VIEW, 2, 300, 200, 800, 600);
    expect(v.scale).toBe(2);
    const c = stageToContent(v, 300, 200);
    expect(c.x).toBeCloseTo(300);
    expect(c.y).toBeCloseTo(200);
  });

  it("clamps scale between 1x and the maximum", () => {
    expect(zoomViewAt(IDENTITY_VIEW, 0.2, 400, 300, 800, 600).scale).toBe(1);
    expect(zoomViewAt(IDENTITY_VIEW, 100, 400, 300, 800, 600).scale).toBe(VIEW_MAX_SCALE);
  });

  it("lets content edges travel at most to the stage centre", () => {
    expect(panView(IDENTITY_VIEW, 1000, -1000, 800, 600)).toEqual({ scale: 1, x: 400, y: -300 });
    const zoomed = clampView({ scale: 3, x: -5000, y: 5000 }, 800, 600);
    expect(zoomed.x).toBe(400 - 800 * 3);
    expect(zoomed.y).toBe(300);
  });

  it("recognises the identity view", () => {
    expect(isIdentityView(IDENTITY_VIEW)).toBe(true);
    expect(isIdentityView(panView(IDENTITY_VIEW, 0, 40, 800, 600))).toBe(false);
  });
});
