import { describe, expect, it } from "vitest";
import { pickOrganAtTip } from "@/features/mirror/tracking/pointer";

function handAt(nx: number, ny: number) {
  // Hand landmark 8 holds the normalized tracker index fingertip; other points are placeholders.
  return Array.from({ length: 21 }, (_, i) => (i === 8 ? { x: nx, y: ny } : { x: 0.5, y: 0.5 }));
}

const anchors = [
  { organId: "heart", x: 600, y: 700, layer: "cardiovascular" },
  { organId: "liver", x: 400, y: 400, layer: "digestive" },
  { organId: "bladder", x: 500, y: 100, layer: "urinary" },
  { x: 500, y: 500, layer: "body" },
];

describe("Layer-1 fingertip organ picking", () => {
  it("selects the organ anchor nearest the index fingertip", () => {
    // Mirrored screen point for liver anchor (400,400) is normalized (0.6, 0.6).
    expect(pickOrganAtTip([handAt(0.4, 0.6)], anchors, 1000, 1000, () => true)).toBe("liver");
    // Near the bladder anchor (500,100): screen (0.5, 0.9) -> unmirrored tip (0.5, 0.9).
    expect(pickOrganAtTip([handAt(0.5, 0.9)], anchors, 1000, 1000, () => true)).toBe("bladder");
  });

  it("respects hidden layers, ignores non-organ anchors and rejects far fingertips", () => {
    const allowDigestive = (layer: string) => layer === "digestive";
    expect(pickOrganAtTip([handAt(0.4, 0.6)], anchors, 1000, 1000, allowDigestive)).toBe("liver");
    expect(pickOrganAtTip([handAt(0.5, 0.9)], anchors, 1000, 1000, allowDigestive)).toBeNull();
    expect(pickOrganAtTip([handAt(0.95, 0.05)], anchors, 1000, 1000, () => true)).toBeNull();
    expect(pickOrganAtTip([handAt(0.4, 0.6)], anchors, 1000, 1000, (l) => l === "body")).toBeNull();
    expect(pickOrganAtTip([], anchors, 1000, 1000, () => true)).toBeNull();
  });
});
