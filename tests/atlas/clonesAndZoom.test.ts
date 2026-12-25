import { describe, expect, it } from "vitest";
import { buildCloneTransform, cloneOk, cloneWorldBox, type StageClone } from "@/features/atlas/viewer/cloneModel";
import { cameraBasis, zoomCameraAt, type Camera } from "@/features/atlas/viewer/renderer";
import { changeSource, duplicatePage, exportFiles, History, importFiles, newFile, pageState, parseFile } from "@/features/atlas/practice/model";

function applyMat4(m: Float32Array, p: readonly [number, number, number]): [number, number, number] {
  return [
    m[0] * p[0] + m[4] * p[1] + m[8] * p[2] + m[12],
    m[1] * p[0] + m[5] * p[1] + m[9] * p[2] + m[13],
    m[2] * p[0] + m[6] * p[1] + m[10] * p[2] + m[14],
  ];
}

describe("directional 3D zoom (zoomCameraAt)", () => {
  it("keeps the focal-plane world point under the cursor stationary while zooming", () => {
    const cam: Camera = { yaw: 0.6, pitch: -0.25, dist: 2.4, target: [0.1, 0.9, -0.05], fov: (40 * Math.PI) / 180 };
    const viewH = 800;
    const ox = 210;
    const oy = -145;
    const { right, up } = cameraBasis(cam.yaw, cam.pitch);

    const worldUnder = (c: { dist: number; target: [number, number, number] }): [number, number, number] => {
      const s = (2 * c.dist * Math.tan(cam.fov / 2)) / viewH;
      return [
        c.target[0] + (right[0] * ox - up[0] * oy) * s,
        c.target[1] + (right[1] * ox - up[1] * oy) * s,
        c.target[2] + (right[2] * ox - up[2] * oy) * s,
      ];
    };

    const before = worldUnder(cam);
    const zoomedIn = zoomCameraAt(cam, 0.7, ox, oy, viewH, 0.05, 15);
    const afterIn = worldUnder(zoomedIn);
    expect(zoomedIn.dist).toBeCloseTo(cam.dist * 0.7, 6);
    expect(afterIn[0]).toBeCloseTo(before[0], 6);
    expect(afterIn[1]).toBeCloseTo(before[1], 6);
    expect(afterIn[2]).toBeCloseTo(before[2], 6);

    const zoomedOut = zoomCameraAt({ ...cam, ...zoomedIn }, 1.5, ox, oy, viewH, 0.05, 15);
    const afterOut = worldUnder(zoomedOut);
    expect(afterOut[0]).toBeCloseTo(before[0], 6);
    expect(afterOut[1]).toBeCloseTo(before[1], 6);
    expect(afterOut[2]).toBeCloseTo(before[2], 6);
  });

  it("keeps target unchanged when zooming at viewport centre and respects dist bounds", () => {
    const cam: Camera = { yaw: 0, pitch: 0, dist: 2, target: [0, 1, 0], fov: (40 * Math.PI) / 180 };
    const mid = zoomCameraAt(cam, 0.5, 0, 0, 600, 0.1, 10);
    expect(mid.dist).toBeCloseTo(1, 6);
    expect(mid.target).toEqual([0, 1, 0]);

    const clampedMin = zoomCameraAt(cam, 0.001, 120, 80, 600, 0.2, 10);
    expect(clampedMin.dist).toBe(0.2);

    const clampedMax = zoomCameraAt(cam, 100, 120, 80, 600, 0.2, 10);
    expect(clampedMax.dist).toBe(10);
  });
});

describe("3D stage clone transform and persistence", () => {
  it("maps mesh center to pos and makes localEye the exact inverse of model", () => {
    const center: [number, number, number] = [0.12, 1.15, -0.04];
    const pos: [number, number, number] = [0.65, 1.2, 0.18];
    const yaw = 0.85;
    const pitch = -0.35;
    const scale = 1.4;
    const { model, localEye } = buildCloneTransform(center, pos, yaw, pitch, scale);

    const mappedCenter = applyMat4(model, center);
    expect(mappedCenter[0]).toBeCloseTo(pos[0], 6);
    expect(mappedCenter[1]).toBeCloseTo(pos[1], 6);
    expect(mappedCenter[2]).toBeCloseTo(pos[2], 6);

    const worldEye: [number, number, number] = [1.2, 1.5, 2.8];
    const invEye = localEye(worldEye);
    const roundTrip = applyMat4(model, invEye);
    expect(roundTrip[0]).toBeCloseTo(worldEye[0], 5);
    expect(roundTrip[1]).toBeCloseTo(worldEye[1], 5);
    expect(roundTrip[2]).toBeCloseTo(worldEye[2], 5);
  });

  it("computes conservative world bounding boxes and validates StageClone records", () => {
    const raw = [0, 0, 0, 0.2, 0.2, 0.2];
    const box = cloneWorldBox(raw, [1, 2, 3], 2);
    const expectedR = (Math.hypot(0.2, 0.2, 0.2) / 2) * 2;
    expect(box[0]).toBeCloseTo(1 - expectedR, 6);
    expect(box[3]).toBeCloseTo(1 + expectedR, 6);
    expect(box[4]).toBeCloseTo(2 + expectedR, 6);

    const valid: StageClone = { id: "c1", concept: "FMA13114", pos: [0.5, 1.1, 0], yaw: 0.2, pitch: -0.1, scale: 1, cardSize: [0.42, 0.36] };
    expect(cloneOk(valid)).toBe(true);
    expect(cloneOk({ ...valid, cardSize: [0, 0.3] })).toBe(false);
    expect(cloneOk({ ...valid, scale: 0 })).toBe(false);
    expect(cloneOk({ ...valid, scale: 10 })).toBe(false);
    expect(cloneOk({ ...valid, pos: [0.5, 1.1] })).toBe(false);
    expect(cloneOk({ ...valid, concept: "" })).toBe(false);
  });

  it("persists, duplicates, switches body, and undoes clones in PracticeFile", () => {
    const file = newFile("u1", "Test", "bp3d43-lite", "Trang 1", 1000);
    const page = file.pages[0];
    const history = new History(pageState(page));

    const clone: StageClone = { id: "clone1", concept: "FMA13114", pos: [0.55, 1.25, 0], yaw: 0.4, pitch: 0, scale: 1.25 };
    page.clones = [clone];
    expect(history.note(pageState(page))).toBe(true);

    // Export / import round-trip preserves clones
    const imported = importFiles(exportFiles([file]), "u2", 2000);
    expect(imported).not.toBeNull();
    expect(imported![0].pages[0].clones).toHaveLength(1);
    expect(imported![0].pages[0].clones![0].concept).toBe("FMA13114");
    expect(parseFile(JSON.parse(JSON.stringify(file)))).not.toBeNull();

    // Duplicate page clones with fresh IDs
    const dup = duplicatePage(file, page.id)!;
    expect(dup.clones).toHaveLength(1);
    expect(dup.clones![0].id).not.toBe(clone.id);

    // Undo removes the pasted clone
    const undone = history.undo();
    expect(undone).not.toBeNull();
    expect(undone!.clones).toBeUndefined();

    // Switching body source keeps clones per atlas
    changeSource(file, "hra-vhf-lite");
    expect(file.pages[0].clones).toBeUndefined();
    changeSource(file, "bp3d43-lite");
    expect(file.pages[0].clones).toHaveLength(1);
  });
});
