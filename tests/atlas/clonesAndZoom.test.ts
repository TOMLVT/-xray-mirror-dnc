import { describe, expect, it } from "vitest";
import { buildCloneTransform, cloneOk, cloneWorldBox, frameOk, frameRect, hugRect, memberRect, onPlane, reframe, type StageClone, type StageFrame, tidyMembers, faced, facedModel, holdStill, unfaced, writeFacing } from "@/features/atlas/viewer/cloneModel";
import { cameraBasis, zoomCameraAt, type Camera } from "@/features/atlas/viewer/renderer";
import { changeSource, duplicatePage, exportFiles, History, importFiles, newFile, pageState, parseFile, restoreState } from "@/features/atlas/practice/model";
import { makeFlow } from "@/features/atlas/board/flowModel";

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

describe("cards that stay in place while the body turns", () => {
  const mid = [0.02, 0.86, -0.03];
  const at = (yaw: number, pitch: number, off: number[] = [0, 0, 0]) => ({ mid, off, axes: cameraBasis(yaw, pitch) });
  /** A place as the viewer sees it, turning about a point that keeps still. */
  const onScreen = (w: readonly number[], about: readonly number[], a: ReturnType<typeof cameraBasis>): number[] =>
    [a.right, a.up, a.forward].map((k) => k.reduce((s, v, i) => s + v * (w[i] - about[i]), 0));

  it("goes to the world and back", () => {
    const f = at(2.1, -0.6, [0.1, -0.2, 0.05]);
    unfaced(faced([0.5, 1.4, 0.2], f), f).forEach((v, i) => expect(v).toBeCloseTo([0.5, 1.4, 0.2][i], 6));
    faced([0.5, 1.4, 0.2], at(0, 0)).forEach((v, i) => expect(v).toBeCloseTo([0.5, 1.4, 0.2][i], 6));
  });

  it("is seen at the same place whatever the view turns about", () => {
    const [was, now] = [at(0.3, 0.05, [0.04, 0, 0]), at(2.6, 0.9)];
    const about = [0.3, 1.5, 0.1];
    now.off = holdStill(was.off, about, mid, was.axes, now.axes);
    const p = [0.6, 1.7, 0];
    const before = onScreen(faced(p, was), about, was.axes);
    onScreen(faced(p, now), about, now.axes).forEach((v, i) => expect(v).toBeCloseTo(before[i], 6));
  });

  it("keeps an older page as it was last seen", () => {
    const old = { id: "a", concept: "x", pos: [0.5, 1.2, 0.3] as [number, number, number], yaw: 0.4, pitch: 0.2, scale: 1.5 };
    const c = structuredClone(old);
    const f = at(1.1, 0.3);
    writeFacing([c], [], f);
    const now = facedModel(buildCloneTransform([0, 0, 0], c.pos, c.yaw, c.pitch, c.scale, (c as { roll?: number }).roll).model, f);
    const then = buildCloneTransform([0, 0, 0], old.pos, old.yaw, old.pitch, old.scale).model;
    now.forEach((v, i) => expect(v).toBeCloseTo(then[i], 5));
  });
});

describe("frames that gather cards", () => {
  const axes = cameraBasis(0.7, -0.3);
  const card = (id: string, at: [number, number], size: [number, number] = [0.2, 0.1]): StageClone => ({
    id, concept: "FMA7088", pos: [0, 0, 0], yaw: 0, pitch: 0, scale: 1, cardSize: size, frame: "f1", at,
  });
  const frame = (): StageFrame => ({ id: "f1", name: "Khung 1", pos: [0.4, 1.2, -0.1], size: [1, 0.6] });

  it("keeps the cards where they are when its edges are moved", () => {
    const f = frame();
    const cards = [card("a", [-0.2, 0.1]), card("b", [0.3, -0.15])];
    const before = cards.map((c) => onPlane(f.pos, c.at!, axes));
    reframe(f, cards, { l: -0.9, t: -0.3, r: 0.5, b: 0.7 }, axes);
    expect(f.size[0]).toBeCloseTo(1.4, 9);
    expect(f.size[1]).toBeCloseTo(1, 9);
    cards.forEach((c, i) => onPlane(f.pos, c.at!, axes).forEach((v, k) => expect(v).toBeCloseTo(before[i][k], 9)));
  });

  it("lays cards out without overlap and closes round them", () => {
    const f = frame();
    const cards = Array.from({ length: 7 }, (_, i) => card(`c${i}`, [0, 0], [0.1 + i * 0.02, 0.1]));
    tidyMembers(cards, 0.02);
    const rects = cards.map(memberRect);
    rects.forEach((p, i) => rects.slice(i + 1).forEach((q) => expect(p.r <= q.l || q.r <= p.l || p.b <= q.t || q.b <= p.t).toBe(true)));
    reframe(f, cards, hugRect(cards, 0.03)!, axes);
    const edge = frameRect(f);
    for (const r of cards.map(memberRect)) {
      expect(r.l).toBeGreaterThanOrEqual(edge.l + 0.03 - 1e-9);
      expect(r.b).toBeLessThanOrEqual(edge.b - 0.03 + 1e-9);
    }
    expect(hugRect([], 0.03)).toBeNull();
  });

  it("checks what comes from storage", () => {
    expect(frameOk(frame())).toBe(true);
    expect(frameOk({ ...frame(), size: [0, 1] })).toBe(false);
    expect(frameOk({ ...frame(), pos: [0, 1] })).toBe(false);
    expect(cloneOk(card("a", [0, 0]))).toBe(true);
    expect(cloneOk({ ...card("a", [0, 0]), at: undefined })).toBe(false);
    expect(cloneOk({ ...card("a", [0, 0]), frame: undefined })).toBe(false);

    const splitPart: StageClone = {
      ...card("p1", [-0.1, 0]),
      meshes: ["FJ101", "FJ102"],
      label: "Tâm thất trái",
      splitSource: "FMA7088",
      splitLayer: "lv",
    };
    expect(cloneOk(splitPart)).toBe(true);
    expect(cloneOk({ ...splitPart, meshes: [""] })).toBe(false);
    expect(cloneOk({ ...splitPart, splitSource: "" })).toBe(false);

    const origin: StageClone = { id: "orig", concept: "FMA7088", pos: [0.3, 1.1, 0], yaw: 0, pitch: 0, scale: 1 };
    const splitFrame: StageFrame = { ...frame(), name: "Khung tách: Tim", split: { clone: origin, order: "flow" } };
    expect(frameOk(splitFrame)).toBe(true);
    expect(frameOk({ ...splitFrame, split: { clone: origin, order: "bad" as "flow" } })).toBe(false);
    expect(frameOk({ ...splitFrame, split: { clone: { ...origin, scale: 0 } } })).toBe(false);
  });

  it("persists split frames, split cards, and anatomical flows across export/import and page duplication", () => {
    const file = newFile("u1", "Split Test", "bp3d43-lite", "Trang 1", 1000);
    const page = file.pages[0];
    const origin: StageClone = { id: "orig", concept: "FMA7088", pos: [0.2, 1.0, 0], yaw: 0, pitch: 0, scale: 1 };
    const splitFrame: StageFrame = { ...frame(), name: "Khung tách: Tim", split: { clone: origin, order: "flow" } };
    const p1: StageClone = { ...card("p1", [-0.12, 0]), meshes: ["FJ1"], splitSource: "FMA7088", splitLayer: "ra" };
    const p2: StageClone = { ...card("p2", [0.12, 0]), meshes: ["FJ2"], splitSource: "FMA7088", splitLayer: "rv" };
    page.frames = [splitFrame];
    page.clones = [p1, p2];
    page.flows = [makeFlow("fl1", "p1", "p2", { label: "Máu tĩnh mạch", style: "animated", route: "curved" })];

    const [read] = importFiles(exportFiles([file]), "u2", 2000)!;
    expect(read.pages[0].frames![0].split?.clone.concept).toBe("FMA7088");
    expect(read.pages[0].frames![0].split?.order).toBe("flow");
    expect(read.pages[0].clones![0].splitSource).toBe("FMA7088");
    expect(read.pages[0].clones![0].meshes).toEqual(["FJ1"]);
    expect(read.pages[0].flows![0].label).toBe("Máu tĩnh mạch");

    const dup = duplicatePage(file, page.id)!;
    expect(dup.frames![0].split?.clone.concept).toBe("FMA7088");
    expect(dup.clones![0].splitLayer).toBe("ra");
    expect(dup.clones![1].splitLayer).toBe("rv");
    expect(dup.flows![0].from).toBe(dup.clones![0].id);
    expect(dup.flows![0].to).toBe(dup.clones![1].id);
  });

  it("goes with its page: export, copy, the other body, and undo", () => {
    const file = newFile("u1", "Test", "bp3d43-lite", "Trang 1", 1000);
    const page = file.pages[0];
    const history = new History(pageState(page));
    page.clones = [card("a", [0.1, 0])];
    page.frames = [frame()];
    page.flows = [makeFlow("fl1", "f1", "a", { label: "Luồng 1", route: "curved" })];
    expect(history.note(pageState(page))).toBe(true);
    page.frames[0].name = "Tiêu hóa";
    expect(history.note(pageState(page))).toBe(true);

    const [read] = importFiles(exportFiles([file]), "u2", 2000)!;
    expect(read.pages[0].frames![0].name).toBe("Tiêu hóa");
    expect(read.pages[0].clones![0].frame).toBe(read.pages[0].frames![0].id);
    expect(read.pages[0].flows).toHaveLength(1);
    expect(read.pages[0].flows![0].from).toBe(read.pages[0].frames![0].id);
    expect(read.pages[0].flows![0].to).toBe(read.pages[0].clones![0].id);

    const dup = duplicatePage(file, page.id)!;
    expect(dup.frames![0].id).not.toBe("f1");
    expect(dup.clones![0].frame).toBe(dup.frames![0].id);
    expect(dup.flows).toHaveLength(1);
    expect(dup.flows![0].from).toBe(dup.frames![0].id);
    expect(dup.flows![0].to).toBe(dup.clones![0].id);

    changeSource(file, "hra-vhf-lite");
    expect(page.frames).toBeUndefined();
    expect(page.flows).toBeUndefined();
    changeSource(file, "bp3d43-lite");
    expect(page.frames).toHaveLength(1);
    expect(page.flows).toHaveLength(1);

    restoreState(page, history.undo()!);
    expect(page.frames![0].name).toBe("Khung 1");
    restoreState(page, history.undo()!);
    expect(page.frames).toBeUndefined();
    expect(page.clones).toBeUndefined();
    expect(page.flows).toBeUndefined();
  });
});
