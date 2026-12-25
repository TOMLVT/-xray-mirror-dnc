import { describe, expect, it } from "vitest";
import fs from "node:fs";
import { fileNameOf, isMirrored, largerVersions, restPose, turnBy, zoomAt, ZOOM_MAX, ZOOM_MIN } from "@/features/atlas/imageViewer/imageViewer";

const THUMB = "https://thumb.wikimedia.org/wikipedia/commons/thumb/5/5c/Aorta_segments.svg/500px-Aorta_segments.svg.png";

describe("picture viewer", () => {
  it("keeps the point under the pointer in place while zooming", () => {
    const p = { ...restPose(), zoom: 1.5, x: 30, y: -20 };
    const q = zoomAt(p, 3, 100, 50);
    // The same spot of the picture, before and after.
    expect((100 - q.x) / q.zoom).toBeCloseTo((100 - p.x) / p.zoom);
    expect((50 - q.y) / q.zoom).toBeCloseTo((50 - p.y) / p.zoom);
    expect(zoomAt(p, 99).zoom).toBe(ZOOM_MAX);
    expect(zoomAt(p, 0).zoom).toBe(ZOOM_MIN);
  });

  it("knows when left and right have changed places, and still turns the right way", () => {
    const flipped = { ...restPose(), flipX: true };
    expect(isMirrored(restPose())).toBe(false);
    expect(isMirrored(flipped)).toBe(true);
    expect(isMirrored({ ...flipped, flipY: true })).toBe(false);
    expect(turnBy(restPose(), 90).turn).toBe(90);
    expect(turnBy(flipped, 90).turn).toBe(-90); // the flip is applied after the turn
  });

  it("finds a sharper version and a file name for every kind of picture in the atlas", () => {
    expect(largerVersions(THUMB)).toEqual([THUMB.replace("500px", "1280px"), "https://upload.wikimedia.org/wikipedia/commons/5/5c/Aorta_segments.svg"]);
    expect(fileNameOf({ page: "https://commons.wikimedia.org/wiki/File:Aorta_segments.svg" }, THUMB)).toBe("Aorta_segments.svg.png");
    expect(fileNameOf({ page: "https://commons.wikimedia.org/wiki/File:Gray%27s_1.JPG" }, "https://x/Gray's_1.jpg")).toBe("Gray's_1.JPG");
    const { articles } = JSON.parse(fs.readFileSync("public/atlas/reference.json", "utf8")) as { articles: { img?: { u: string; p: string } }[] };
    for (const { img } of articles) {
      if (!img) continue;
      expect(largerVersions(img.u).length, img.u).toBe(img.u.includes("/thumb/") ? 2 : 0);
      expect(fileNameOf({ page: img.p }, img.u)).toMatch(/\.\w+$/);
    }
  });
});
