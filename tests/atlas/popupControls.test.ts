import { describe, expect, it } from "vitest";
import { cameraBasis, type Camera } from "@/features/atlas/viewer/renderer";
import { cardRect, chooseFlowPorts } from "@/features/atlas/split/flows";
import { LINK_COLOR, LINKS, TISSUE_LINKS } from "@/features/atlas/split/links";
import {
  APART_MAX_ZOOM,
  APART_MIN_ZOOM,
  filterAxisDrag,
  orbitPopupCamera,
  panPopupCamera,
  POPUP_LEAVE_AXIS,
  POPUP_MAX_PITCH,
  POPUP_MIN_PITCH,
  resolvePopupWheel,
  shortestYaw,
  zoomApartViewAt,
  zoomPopupCameraAt,
  type DragAxis,
} from "@/features/atlas/split/popupControls";

describe("popup mouse & wheel controls", () => {
  it("resolves normal wheel, Firefox line mode, Ctrl/Cmd pinch, Shift horizontal pan, and horizontal scroll", () => {
    const scrollUp = resolvePopupWheel({ deltaX: 0, deltaY: -100, deltaMode: 0, ctrlKey: false, metaKey: false, shiftKey: false });
    expect(scrollUp.kind).toBe("zoom");
    if (scrollUp.kind === "zoom") expect(scrollUp.factor).toBeLessThan(1);

    const scrollDown = resolvePopupWheel({ deltaX: 0, deltaY: 100, deltaMode: 0, ctrlKey: false, metaKey: false, shiftKey: false });
    expect(scrollDown.kind).toBe("zoom");
    if (scrollDown.kind === "zoom") expect(scrollDown.factor).toBeGreaterThan(1);

    // Firefox line mode (deltaMode = 1) multiplies by 30
    const lineScroll = resolvePopupWheel({ deltaX: 0, deltaY: 3, deltaMode: 1, ctrlKey: false, metaKey: false, shiftKey: false });
    expect(lineScroll.kind).toBe("zoom");
    if (lineScroll.kind === "zoom") expect(lineScroll.factor).toBeCloseTo(Math.exp(90 * 0.0012), 6);

    // Trackpad pinch (ctrlKey) zooms with clamped sensitivity
    const pinchIn = resolvePopupWheel({ deltaX: 0, deltaY: -10, deltaMode: 0, ctrlKey: true, metaKey: false, shiftKey: false });
    expect(pinchIn.kind).toBe("zoom");
    if (pinchIn.kind === "zoom") expect(pinchIn.factor).toBeCloseTo(Math.exp(-10 * 0.01), 6);

    const hugePinch = resolvePopupWheel({ deltaX: 0, deltaY: 500, deltaMode: 0, ctrlKey: true, metaKey: false, shiftKey: false });
    expect(hugePinch.kind).toBe("zoom");
    if (hugePinch.kind === "zoom") expect(hugePinch.factor).toBeCloseTo(Math.exp(60 * 0.0042), 6);

    // Shift + wheel pans horizontally (matching board/input.ts)
    const shiftPan = resolvePopupWheel({ deltaX: 0, deltaY: 80, deltaMode: 0, ctrlKey: false, metaKey: false, shiftKey: true });
    expect(shiftPan).toEqual({ kind: "pan", dx: -80, dy: 0 });

    // Pure horizontal wheel tilt also pans horizontally
    const horizTilt = resolvePopupWheel({ deltaX: -50, deltaY: 0, deltaMode: 0, ctrlKey: false, metaKey: false, shiftKey: false });
    expect(horizTilt).toEqual({ kind: "pan", dx: 50, dy: 0 });
  });

  it("keeps the focal-plane point under the cursor stationary during 3D zoom", () => {
    const cam: Camera = { yaw: 0.4, pitch: 0.16, dist: 3.0, target: [0.2, -0.1, 0.05], fov: (32 * Math.PI) / 180 };
    const viewH = 720;
    const ox = 160;
    const oy = -90;
    const { right, up } = cameraBasis(cam.yaw, cam.pitch);

    const worldAtCursor = (c: { dist: number; target: [number, number, number] }): [number, number, number] => {
      const s = (2 * c.dist * Math.tan(cam.fov / 2)) / viewH;
      return [
        c.target[0] + (right[0] * ox - up[0] * oy) * s,
        c.target[1] + (right[1] * ox - up[1] * oy) * s,
        c.target[2] + (right[2] * ox - up[2] * oy) * s,
      ];
    };

    const before = worldAtCursor(cam);
    const zoomed = zoomPopupCameraAt(cam, 0.72, ox, oy, viewH, 0.08, 18);
    const after = worldAtCursor(zoomed);

    expect(zoomed.dist).toBeCloseTo(cam.dist * 0.72, 6);
    expect(after[0]).toBeCloseTo(before[0], 6);
    expect(after[1]).toBeCloseTo(before[1], 6);
    expect(after[2]).toBeCloseTo(before[2], 6);
  });

  it("orbits about a grabbed model pivot while keeping that pivot stationary on screen", () => {
    const cam: Camera = { yaw: 0.4, pitch: 0.16, dist: 2.2, target: [0.35, 0.42, -0.12], fov: (32 * Math.PI) / 180 };
    const about: [number, number, number] = [0.0, 0.55, 0.0];

    const screenLocal = (c: Pick<Camera, "yaw" | "pitch" | "target">): [number, number, number] => {
      const { right, up, forward } = cameraBasis(c.yaw, c.pitch);
      const d = [c.target[0] - about[0], c.target[1] - about[1], c.target[2] - about[2]];
      return [
        d[0] * right[0] + d[1] * right[1] + d[2] * right[2],
        d[0] * up[0] + d[1] * up[1] + d[2] * up[2],
        d[0] * forward[0] + d[1] * forward[1] + d[2] * forward[2],
      ];
    };

    const before = screenLocal(cam);
    const next = orbitPopupCamera(cam, 95, -40, about);
    const after = screenLocal(next);

    expect(next.yaw).not.toBe(cam.yaw);
    expect(next.pitch).not.toBe(cam.pitch);
    expect(after[0]).toBeCloseTo(before[0], 6);
    expect(after[1]).toBeCloseTo(before[1], 6);
    expect(after[2]).toBeCloseTo(before[2], 6);

    // Clamps pitch cleanly
    const extreme = orbitPopupCamera(cam, 0, 10000, null);
    expect(extreme.pitch).toBe(POPUP_MAX_PITCH);
    const extremeNeg = orbitPopupCamera(cam, 0, -10000, null);
    expect(extremeNeg.pitch).toBe(POPUP_MIN_PITCH);
  });

  it("pans camera target along camera right/up vectors inversely to drag direction", () => {
    const cam: Camera = { yaw: 0, pitch: 0, dist: 3, target: [0, 0, 0], fov: (32 * Math.PI) / 180 };
    const viewH = 600;
    const panned = panPopupCamera(cam, 100, 50, viewH);
    const expectedScale = (2 * cam.dist * Math.tan(cam.fov / 2)) / viewH;
    // Dragging right moves model right -> camera target shifts left (-X)
    expect(panned[0]).toBeCloseTo(-100 * expectedScale, 6);
    // Dragging down moves model down -> camera target shifts up (+Y)
    expect(panned[1]).toBeCloseTo(50 * expectedScale, 6);
    expect(panned[2]).toBeCloseTo(0, 6);
  });

  it("locks plain left-drag to horizontal axis until vertical drift exceeds threshold", () => {
    const st: { axis: DragAxis; sumX: number; sumY: number } = { axis: null, sumX: 0, sumY: 0 };
    const s1 = filterAxisDrag(st, 20, 4);
    expect(st.axis).toBe("h");
    expect(s1).toEqual({ dx: 20, dy: 0 });

    const s2 = filterAxisDrag(st, 15, 10);
    expect(st.axis).toBe("h");
    expect(s2).toEqual({ dx: 15, dy: 0 });

    // Exceed POPUP_LEAVE_AXIS vertically -> unlocks to both axes
    const s3 = filterAxisDrag(st, 5, POPUP_LEAVE_AXIS);
    expect(st.axis).toBe("both");
    expect(s3).toEqual({ dx: 5, dy: POPUP_LEAVE_AXIS });
  });

  it("computes shortest angular yaw path without unwinding full rotations", () => {
    const spun = 4 * Math.PI + 0.3;
    const toFront = shortestYaw(spun, 0);
    expect(toFront - spun).toBeCloseTo(-0.3, 6);

    const toRight = shortestYaw(0.2, -Math.PI / 2);
    expect(toRight).toBeCloseTo(-Math.PI / 2, 6);
  });

  it("zooms 2D exploded-cards view about the cursor point and clamps zoom range", () => {
    const view = { tx: 30, ty: -20, zoom: 1.5 };
    const ox = 120;
    const oy = -80;

    // Local coordinate under (ox, oy) before zoom
    const lx = (ox - view.tx) / view.zoom;
    const ly = (oy - view.ty) / view.zoom;

    const zoomed = zoomApartViewAt(view, 1.4, ox, oy);
    expect(zoomed.zoom).toBeCloseTo(2.1, 6);
    // Screen position of (lx, ly) after zoom must remain (ox, oy)
    expect(zoomed.tx + lx * zoomed.zoom).toBeCloseTo(ox, 6);
    expect(zoomed.ty + ly * zoomed.zoom).toBeCloseTo(oy, 6);

    expect(zoomApartViewAt(view, 0.001, ox, oy).zoom).toBe(APART_MIN_ZOOM);
    expect(zoomApartViewAt(view, 100, ox, oy).zoom).toBe(APART_MAX_ZOOM);
  });

  it("routes non-adjacent top-row flows over the top and bottom-row flows along the bottom", () => {
    // 3x2 grid (like Heart's 6 layers)
    const r0 = cardRect(0, 0, 180, 150);
    const r1 = cardRect(210, 0, 390, 150);
    const r2 = cardRect(420, 0, 600, 150);
    const r3 = cardRect(0, 190, 180, 340);
    const r4 = cardRect(210, 190, 390, 340);
    const r5 = cardRect(420, 190, 600, 340);
    const all = [r0, r1, r2, r3, r4, r5];

    // Top row skip (e.g. coronary 0 -> wall 2): cards sit below, so arc routes cleanly over the top
    expect(chooseFlowPorts(r0, r2, all)).toEqual({ fromPort: "top", toPort: "top" });
    // Bottom row skip (3 -> 5): cards sit above, so arc routes cleanly along the bottom
    expect(chooseFlowPorts(r3, r5, all)).toEqual({ fromPort: "bottom", toPort: "bottom" });
    // Adjacent cards still connect horizontally edge-to-edge
    expect(chooseFlowPorts(r2, r1, all)).toEqual({ fromPort: "left", toPort: "right" });
    expect(chooseFlowPorts(r3, r4, all)).toEqual({ fromPort: "right", toPort: "left" });
    // Pinned ports are always respected
    expect(chooseFlowPorts(r0, r2, all, "right", "left")).toEqual({ fromPort: "right", toPort: "left" });
  });

  it("provides a valid color in LINK_COLOR for every anatomical flow kind in recipes and tissue links", () => {
    const allSpecs = [...Object.values(LINKS).flat(), ...TISSUE_LINKS];
    expect(allSpecs.length).toBeGreaterThan(20);
    for (const spec of allSpecs) {
      expect(LINK_COLOR[spec.kind]).toMatch(/^#[0-9a-f]{6}$/i);
    }
  });
});
