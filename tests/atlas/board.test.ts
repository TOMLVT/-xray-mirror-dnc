import { describe, expect, it } from "vitest";
import {
  align, type Board, boardOk, cardFor, cardRect, fitOnCard, type FrameItem, frameBox, pullBox, setFrameBox, tops, withMembers, distribute, fitView, freePlace, meets, moveBeside, newBoard, normalDegrees, type OrganItem, pullFactor, type Rect, reorder, snap, spin, tidy, turnedBox, zoomAt,
} from "../../src/features/atlas/board/model";
import {
  autoFlowPorts, buildFlowPath, cloneFlowsForIds, computeEdgeSlots, flowOk, makeFlow, nearestFlowPort, portAnchor, previewFlow, pruneFlows,
} from "../../src/features/atlas/board/flowModel";
import { layoutSplitDiagram, retargetFlowsForCollapse, retargetFlowsForSplit } from "../../src/features/atlas/board/splitLayout";
import { boxFrom, drawnAt, nearestPlaceSide, normalizeYaw, outline, PLACE_SIDES, placeOn, placeYaw, projectCenter, sightThrough } from "../../src/features/atlas/board/shape";
import type { Atlas } from "../../src/features/atlas/data/model";
import { activePage, changeSource, contentKey, newFile, pageState, parseFile } from "../../src/features/atlas/practice/model";
import type { AtlasGeometry } from "../../src/features/atlas/viewer/renderer";

const box = (l: number, t: number, w = 10, h = 10): Rect => ({ l, t, r: l + w, b: t + h });
const organ = (over: Partial<OrganItem> = {}): OrganItem => ({
  id: "a", name: "", x: 0, y: 0, roll: 0, alpha: 1, color: null, hidden: false, locked: false, kind: "organ", concept: "FMA7088", scale: 100, yaw: 0, pitch: 0, ...over,
});

describe("looking at a board", () => {
  it("zooms about the pointer", () => {
    const v = { x: 5, y: -3, zoom: 1 };
    const w = zoomAt(v, 2, 100, 40);
    expect(w.zoom).toBe(2);
    expect(w.x + 100 / w.zoom).toBeCloseTo(v.x + 100);
    expect(w.y + 40 / w.zoom).toBeCloseTo(v.y + 40);
    expect(zoomAt(v, 1e9, 0, 0).zoom).toBeLessThanOrEqual(20);
  });

  it("shows the whole of what lies on it", () => {
    const v = fitView(box(100, 100, 1000, 200), 800, 600);
    expect([v.x, v.y]).toEqual([600, 200]);
    expect(1000 * v.zoom).toBeLessThan(800);
  });
});

describe("moving things on a board", () => {
  it("snaps to edges and middles of the others, with a line to show it", () => {
    const s = snap(box(103, 50, 60), [box(100, 0, 90)], 5);
    expect([s.dx, s.dy]).toEqual([-3, 0]);
    expect(s.guides[0]).toEqual({ axis: "x", at: 100, from: 0, to: 60 });
    expect(snap(box(300, 50, 60), [box(100, 0, 90)], 5)).toEqual({ dx: 0, dy: 0, guides: [] });
  });

  it("lines things up and spreads them evenly", () => {
    const r = [box(0, 0), box(20, 5, 20), box(100, 9)];
    expect(align(r, "left").map((d) => d[0])).toEqual([0, -20, -100]);
    expect(align(r, "bottom").map((d) => d[1])).toEqual([9, 4, 0]);
    const d = distribute(r, "x");
    expect(d.map((p) => p[0])).toEqual([0, 25, 0]); // gaps of 35 on both sides
  });

  it("tidies without anything lying over another", () => {
    const r = [box(0, 0, 50, 80), box(3, 3, 70, 20), box(5, 0), box(2, 9, 30, 30), box(1, 1)];
    const at = tidy(r).map(([x, y], i) => box(r[i].l + x, r[i].t + y, r[i].r - r[i].l, r[i].b - r[i].t));
    for (const a of at) for (const b of at) if (a !== b) expect(meets(a, b)).toBe(false);
  });

  it("finds an empty place beside what is there", () => {
    const taken = [box(-50, -50, 100, 100)];
    const [x, y] = freePlace([0, 0], 40, 40, taken);
    expect(meets(box(x - 20, y - 20, 40, 40), taken[0])).toBe(false);
    expect(freePlace([500, 0], 40, 40, taken)).toEqual([500, 0]);
  });

  it("turns and scales", () => {
    expect(spin([1, 0], 90)[1]).toBeCloseTo(1); // clockwise, as y runs down
    expect(turnedBox(box(-10, -5, 20, 10), 90).b).toBeCloseTo(10);
    expect([normalDegrees(270), normalDegrees(-180), normalDegrees(720)]).toEqual([-90, 180, 0]);
    expect(pullFactor([0, 0], [10, 10], [20, 20])).toBe(2);
  });

  it("changes what lies in front", () => {
    const list = ["a", "b", "c", "d"].map((id) => ({ id }));
    const ids = (l: { id: string }[]): string => l.map((i) => i.id).join("");
    expect(ids(reorder(list, new Set(["a", "c"]), "front"))).toBe("bdac");
    expect(ids(reorder(list, new Set(["c", "d"]), "back"))).toBe("cdab");
    expect(ids(reorder(list, new Set(["a", "b"]), "forward"))).toBe("cabd");
    expect(ids(reorder(list, new Set(["c", "d"]), "forward"))).toBe("abcd");
    expect(ids(moveBeside(list, new Set(["a"]), "c", true))).toBe("bcad");
    expect(ids(moveBeside(list, new Set(["d"]), "b", false))).toBe("adbc");
  });
});

describe("a structure on a board", () => {
  // a box 2 wide, 4 high, 6 deep, well away from the origin
  const corners = [0, 1, 2, 3, 4, 5, 6, 7].flatMap((i) => [10 + (i & 1) * 2, 20 + ((i >> 1) & 1) * 4, 30 + ((i >> 2) & 1) * 6]);
  const geo = { positions: new Float32Array(corners), positionSize: 3, indices: new Uint32Array([0, 1, 2, 3, 4, 5, 6, 7, 0]), quant: null } as unknown as AtlasGeometry;
  const atlas = { elements: [{ o: 0, n: 9 }], bbox: () => [10, 20, 30, 12, 24, 36] } as unknown as Atlas;
  const s = outline(atlas, geo, [0]);

  it("has the size it has in the body, from every side", () => {
    const from = (yaw: number, pitch = 0): number[] => {
      const b = boxFrom(s, organ({ yaw, pitch }));
      return [b.r - b.l, b.b - b.t].map(Math.round);
    };
    expect(from(0)).toEqual([200, 400]);
    expect(from(Math.PI / 2)).toEqual([600, 400]);
    expect(from(0, Math.PI / 2)).toEqual([200, 600]);
  });

  it("is not mirrored: what is on the left of the body from the front is on the right of the board", () => {
    expect(placeOn(s, organ(), [12, 22, 33])[0]).toBeCloseTo(100); // x grows to the left side of the body
    expect(placeOn(s, organ(), [11, 24, 33])[1]).toBeCloseTo(-200);
    expect(placeOn(s, organ({ yaw: Math.PI }), [12, 22, 33])[0]).toBeCloseTo(-100);
  });

  it("is drawn where it is reckoned to be, and the line of sight goes through the same place", () => {
    const it_ = organ({ x: 40, y: -25, roll: 30, yaw: 0.7, pitch: -0.4 });
    const view = { x: 12, y: 8, zoom: 1.5 };
    const p = [12, 24, 30];
    const at = placeOn(s, it_, p);
    const { mvp } = drawnAt(s, it_, view, 800, 600);
    const clip = [0, 1, 2, 3].map((r) => mvp[r] * p[0] + mvp[4 + r] * p[1] + mvp[8 + r] * p[2] + mvp[12 + r]);
    expect(((clip[0] / clip[3]) * 400) / view.zoom + view.x).toBeCloseTo(at[0], 2);
    expect((-(clip[1] / clip[3]) * 300) / view.zoom + view.y).toBeCloseTo(at[1], 2);
    expect(Math.abs(clip[2])).toBeLessThanOrEqual(1);
    const { from, dir } = sightThrough(s, it_, at);
    const d = [0, 1, 2].map((i) => p[i] - from[i]);
    const along = d[0] * dir[0] + d[1] * dir[1] + d[2] * dir[2];
    expect(along).toBeGreaterThan(0);
    for (const i of [0, 1, 2]) expect(from[i] + dir[i] * along).toBeCloseTo(p[i], 4);
  });
});

describe("the card a structure lies on", () => {
  const box: Rect = { l: -39, t: -120, r: 39, b: 120 };

  it("leaves room round it, and is never too narrow", () => {
    expect(cardFor(box)).toEqual([116, 276]);
    expect(cardFor(box, 2)).toEqual([232, 312]);
    expect(cardRect(box, [116, 276])).toEqual({ l: -58, t: -138, r: 58, b: 138 });
  });

  it("grows with a structure turned to a longer side, which shrinks when the card is pulled in", () => {
    const wide = cardRect({ l: -100, t: -20, r: 100, b: 20 }, [116, 276]);
    expect(wide.r - wide.l).toBeCloseTo(212);
    expect(fitOnCard(box, 300, 300)).toBe(1);
    expect(fitOnCard(box, 300, 134.4)).toBeCloseTo(0.5);
  });
});

describe("frames on a board", () => {
  const frame = (over: Partial<FrameItem> = {}): FrameItem => ({
    id: "f", name: "Khung 1", x: 0, y: 0, roll: 0, alpha: 1, color: null, hidden: false, locked: false, kind: "frame", w: 200, h: 100, ...over,
  });

  it("take what is in them along, once", () => {
    const [f, a, b] = [frame(), organ({ id: "a", frame: "f" }), organ({ id: "b" })];
    expect(withMembers([f, a, b], [f])).toEqual([f, a]);
    expect(withMembers([f, a, b], [f, a])).toEqual([f, a]);
    expect(tops([f, a, b])).toEqual([f, b]);
    expect(tops([a, b])).toEqual([a, b]);
  });

  it("are pulled by an edge or a corner, down to the least", () => {
    const r = frameBox(frame());
    expect(pullBox(r, "e", 40, 99, false, 60)).toEqual({ l: -100, t: -50, r: 140, b: 50 });
    expect(pullBox(r, "nw", 500, -10, false, 60)).toEqual({ l: 40, t: -60, r: 100, b: 50 });
    expect(pullBox(r, "s", 0, 20, true, 60)).toEqual({ l: -100, t: -70, r: 100, b: 70 });
    const f = frame();
    setFrameBox(f, { l: 0, t: 0, r: 50, b: 80 });
    expect([f.x, f.y, f.w, f.h]).toEqual([25, 40, 50, 80]);
  });

  it("are checked when a file is read", () => {
    expect(boardOk({ ...newBoard(), items: [frame(), organ({ frame: "f" })] })).toBe(true);
    expect(boardOk({ ...newBoard(), items: [{ ...frame(), w: 0 }] })).toBe(false);
    expect(boardOk({ ...newBoard(), items: [{ ...organ(), frame: 3 }] })).toBe(false);
  });
});

describe("a board in a practice file", () => {
  const file = () => newFile("me", "Bài giảng", "bp3d43-lite", "Trang 1", 1, true);

  it("is kept, and refused when damaged", () => {
    const f = file();
    const b = activePage(f).board!;
    b.items.push(organ(), { ...organ({ id: "t" }), kind: "text", text: "Tuần hoàn", size: 32 } as never);
    expect(parseFile(JSON.parse(JSON.stringify(f)))).not.toBeNull();
    for (const bad of [{ x: NaN }, { scale: 0 }, { color: [2, 0, 0] }, { kind: "film" }, { concept: 7 }, { card: [10] }, { card: [0, 5] }]) {
      expect(boardOk({ ...b, items: [{ ...organ(), ...bad }] })).toBe(false);
    }
    expect(boardOk({ ...b, items: [organ({ card: [116, 276] })] })).toBe(true);
    expect(boardOk({ ...b, view: { x: 0, y: 0, zoom: 0 } })).toBe(false);
  });

  it("counts a moved thing as a change, but not looking about", () => {
    const p = activePage(file());
    p.board!.items.push(organ());
    const was = contentKey(pageState(p));
    p.board!.view = { x: 90, y: 0, zoom: 3 };
    expect(contentKey(pageState(p))).toBe(was);
    p.board!.items[0].x = 5;
    expect(contentKey(pageState(p))).not.toBe(was);
  });

  it("each body has a board of its own", () => {
    const f = file();
    const p = activePage(f);
    p.board!.items.push(organ());
    changeSource(f, "hra-vhf-lite");
    expect(p.board).toEqual<Board>(newBoard());
    changeSource(f, "bp3d43-lite");
    expect(p.board!.items.length).toBe(1);
  });
});

describe("Figma-style flow connectors on a board", () => {
  const rA: Rect = { l: 0, t: 0, r: 100, b: 100 };
  const rB: Rect = { l: 260, t: 20, r: 360, b: 120 };
  const rC: Rect = { l: 10, t: 240, r: 110, b: 340 };

  it("picks clean automatic ports and respects pinned ports", () => {
    expect(autoFlowPorts(rA, rB)).toEqual({ fromPort: "right", toPort: "left" });
    expect(autoFlowPorts(rB, rA)).toEqual({ fromPort: "left", toPort: "right" });
    expect(autoFlowPorts(rA, rC)).toEqual({ fromPort: "bottom", toPort: "top" });
    expect(autoFlowPorts(rA, rB, "top", "bottom")).toEqual({ fromPort: "top", toPort: "bottom" });
  });

  it("anchors ports on edges, snaps to the nearest port, and spreads shared edges without crossing", () => {
    expect(portAnchor(rA, "right")).toEqual([100, 50]);
    expect(portAnchor(rA, "top", 10)).toEqual([60, 0]);
    expect(nearestFlowPort(rA, [96, 48]).port).toBe("right");
    expect(nearestFlowPort(rA, [50, 4]).port).toBe("top");

    const topTarget: Rect = { l: 260, t: -80, r: 360, b: 20 };
    const botTarget: Rect = { l: 260, t: 160, r: 360, b: 260 };
    const slots = computeEdgeSlots([
      { id: "f1", from: "a", to: "bot", fromPort: "right", toPort: "left", fromRect: rA, toRect: botTarget },
      { id: "f2", from: "a", to: "top", fromPort: "right", toPort: "left", fromRect: rA, toRect: topTarget },
    ]);
    // Top target gets the upper (negative) slot offset so the two lines do not cross.
    expect(slots.get("f2")!.from).toBeLessThan(slots.get("f1")!.from);
  });

  it("builds valid SVG paths for curved, elbow, and straight routes with arrowheads", () => {
    const a = portAnchor(rA, "right");
    const b = portAnchor(rB, "left");
    const curved = buildFlowPath(a, "right", b, "left", "curved", "end", 2);
    expect(curved.line).toMatch(/^M.+C/);
    expect(curved.headEnd).toMatch(/^M.+Z$/);
    expect(curved.headStart).toBe("");

    const elbow = buildFlowPath(a, "right", b, "left", "elbow", "both", 2);
    expect(elbow.line).toMatch(/^M/);
    expect(elbow.headEnd).toMatch(/^M.+Z$/);
    expect(elbow.headStart).toMatch(/^M.+Z$/);

    const straight = buildFlowPath(a, "right", b, "left", "straight", "none", 2);
    expect(straight.line).toMatch(/^M.+L/);
    expect(straight.headEnd).toBe("");
    expect(straight.headStart).toBe("");

    const prev = previewFlow(a, "right", [220, 60]);
    expect(prev.line).toMatch(/^M/);
    expect(prev.head).toBe("");

    const defaultFl = makeFlow("fl0", "a", "b");
    expect(defaultFl.width).toBe(1);
    expect(defaultFl.arrow).toBe("none");
  });

  it("validates, clones with remapped IDs, prunes, and tracks flows in undo history", () => {
    const fl = makeFlow("fl1", "a", "b", { fromPort: "right", toPort: "left", label: "Máu giàu oxy", color: "#d8402f", route: "elbow", style: "animated", arrow: "both", width: 3 });
    expect(flowOk(fl)).toBe(true);
    expect(flowOk({ ...fl, from: "a", to: "a" })).toBe(false);
    expect(flowOk({ ...fl, color: "red" })).toBe(false);
    expect(flowOk({ ...fl, route: "zigzag" })).toBe(false);
    expect(flowOk({ ...fl, width: 20 })).toBe(false);

    const cloned = cloneFlowsForIds([fl, makeFlow("fl2", "a", "c")], new Map([["a", "a2"], ["b", "b2"]]), () => "fl_new");
    expect(cloned).toHaveLength(1);
    expect(cloned[0]).toMatchObject({ id: "fl_new", from: "a2", to: "b2", label: "Máu giàu oxy" });

    expect(pruneFlows([fl, makeFlow("fl2", "a", "gone")], new Set(["a", "b"]))).toHaveLength(1);

    const f = newFile("me", "Sơ đồ", "bp3d43-lite", "Trang 1", 1, true);
    const p = activePage(f);
    p.board!.items.push(organ({ id: "a" }), organ({ id: "b" }));
    const before = contentKey(pageState(p));
    p.board!.flows = [fl];
    expect(boardOk(p.board)).toBe(true);
    expect(contentKey(pageState(p))).not.toBe(before);
    expect(parseFile(JSON.parse(JSON.stringify(f)))?.pages[0].board?.flows).toHaveLength(1);
  });
});

describe("in-body placement multi-angle views", () => {
  it("maps front, back, left, right to canonical anatomical yaws and recovers nearest side", () => {
    expect(PLACE_SIDES).toEqual(["front", "back", "left", "right"]);
    expect(placeYaw("front")).toBe(0);
    expect(placeYaw("back")).toBeCloseTo(Math.PI);
    expect(placeYaw("left")).toBeCloseTo(Math.PI / 2);
    expect(placeYaw("right")).toBeCloseTo(-Math.PI / 2);
    for (const side of PLACE_SIDES) expect(nearestPlaceSide(placeYaw(side))).toBe(side);
    expect(nearestPlaceSide(2 * Math.PI + 0.1)).toBe("front");
    expect(nearestPlaceSide(-Math.PI + 0.05)).toBe("back");
    expect(normalizeYaw(3 * Math.PI)).toBeCloseTo(Math.PI);
    expect(normalizeYaw(-Math.PI)).toBeCloseTo(Math.PI);
  });

  it("keeps multiple shapes aligned at the same 3D world center from every horizontal angle", () => {
    const cornersA = [0, 1, 2, 3, 4, 5, 6, 7].flatMap((i) => [(i & 1) * 2, ((i >> 1) & 1) * 2, ((i >> 2) & 1) * 2]);
    const cornersB = [0, 1, 2, 3, 4, 5, 6, 7].flatMap((i) => [4 + (i & 1) * 2, 1 + ((i >> 1) & 1) * 2, 3 + ((i >> 2) & 1) * 2]);
    const makeShape = (corners: number[], box: [number, number, number, number, number, number]) => {
      const geo = { positions: new Float32Array(corners), positionSize: 3, indices: new Uint32Array([0, 1, 2, 3, 4, 5, 6, 7, 0]), quant: null } as unknown as AtlasGeometry;
      const atlas = { elements: [{ o: 0, n: 9 }], bbox: () => box } as unknown as Atlas;
      return outline(atlas, geo, [0]);
    };
    const body = makeShape(cornersA, [0, 0, 0, 2, 2, 2]);
    const organShape = makeShape(cornersB, [4, 1, 3, 6, 3, 5]);
    const focus = organShape.center;
    const scale = 120;

    for (const yaw of [0, Math.PI / 2, Math.PI, -Math.PI / 2, 0.73]) {
      const view = { ...projectCenter(focus, yaw, 0, scale), zoom: 1 };
      const projectPoint = (s: typeof body, pt: readonly number[]) => {
        const p = projectCenter(s.center, yaw, 0, scale);
        const { mvp } = drawnAt(s, { x: p.x, y: p.y, roll: 0, scale, yaw, pitch: 0 }, view, 650, 860);
        return [
          mvp[0] * pt[0] + mvp[4] * pt[1] + mvp[8] * pt[2] + mvp[12],
          mvp[1] * pt[0] + mvp[5] * pt[1] + mvp[9] * pt[2] + mvp[13],
        ];
      };
      // The focused organ's own center always lands at NDC (0, 0), and both shapes agree on shared world points.
      const ndcFocus = projectPoint(organShape, focus);
      expect(ndcFocus[0]).toBeCloseTo(0, 5);
      expect(ndcFocus[1]).toBeCloseTo(0, 5);

      const probe = [2.5, 1.5, 2.0];
      const fromBody = projectPoint(body, probe);
      const fromOrgan = projectPoint(organShape, probe);
      expect(fromBody[0]).toBeCloseTo(fromOrgan[0], 5);
      expect(fromBody[1]).toBeCloseTo(fromOrgan[1], 5);
    }
  });
});

describe("board split-into-parts frames, flow-aware layout, and collapse", () => {
  it("lays out Heart's 6 layers & 4 flows cleanly inside a frame without overlap or skips", () => {
    // Heart recipe: 0:coronary, 1:veins, 2:wall, 3:papillary, 4:valves, 5:cavity
    const links = [
      { from: 0, to: 2, label: "Máu giàu oxy nuôi cơ tim" },
      { from: 2, to: 1, label: "Máu nghèo oxy" },
      { from: 3, to: 4, label: "Giữ lá van" },
      { from: 5, to: 4, label: "Thất bóp, máu qua van" },
    ];
    const cardW = 176;
    const cardH = 160;
    const layout = layoutSplitDiagram(6, links, cardW, cardH);

    expect(layout.centers).toHaveLength(6);
    expect(layout.cols).toBe(3);
    expect(layout.rows).toBe(2);

    const cardRects: Rect[] = layout.centers.map(([cx, cy]) => ({
      l: cx - cardW / 2,
      t: cy - cardH / 2,
      r: cx + cardW / 2,
      b: cy + cardH / 2,
    }));

    // Every card lies strictly inside the frame with padding for titles and margins.
    for (const r of cardRects) {
      expect(r.l).toBeGreaterThanOrEqual(layout.frame.l + 30);
      expect(r.r).toBeLessThanOrEqual(layout.frame.r - 30);
      expect(r.t).toBeGreaterThanOrEqual(layout.frame.t + 50);
      expect(r.b).toBeLessThanOrEqual(layout.frame.b - 30);
    }

    // No two cards overlap and generous corridor exists between adjacent cards for flow pills.
    for (let i = 0; i < cardRects.length; i++) {
      for (let j = i + 1; j < cardRects.length; j++) {
        expect(meets(cardRects[i], cardRects[j])).toBe(false);
      }
    }

    // All 4 Heart flows connect directly adjacent cards (zero skips -> no pinned arc ports needed).
    for (const p of layout.ports) {
      expect(p).toEqual({});
    }
  });

  it("pins outer arc ports and expands frame margins when a flow must skip a card in a row", () => {
    // 3 cards in 1 row with a triangle (0->1, 1->2, 0->2): one link must span across the middle card.
    const links = [
      { from: 0, to: 1, label: "A → B" },
      { from: 1, to: 2, label: "B → C" },
      { from: 0, to: 2, label: "A → C" },
    ];
    const layout = layoutSplitDiagram(3, links, 160, 140);
    expect(layout.rows).toBe(1);
    expect(layout.cols).toBe(3);
    const arcPorts = layout.ports.filter((p) => p.fromPort && p.fromPort === p.toPort);
    expect(arcPorts).toHaveLength(1);
    expect(arcPorts[0]).toEqual({ fromPort: "top", toPort: "top" });
  });

  it("lays out link-less parts in a neat non-overlapping grid inside the frame", () => {
    const layout = layoutSplitDiagram(5, [], 160, 150);
    expect(layout.centers).toHaveLength(5);
    const rects = layout.centers.map(([cx, cy]) => box(cx - 80, cy - 75, 160, 150));
    for (let i = 0; i < rects.length; i++) {
      for (let j = i + 1; j < rects.length; j++) expect(meets(rects[i], rects[j])).toBe(false);
    }
  });

  it("retargets external flows across split and collapse while dropping internal split flows", () => {
    const external = makeFlow("f_ext", "frame_1", "heart_1", { label: "Tuần hoàn" });
    const afterSplit = retargetFlowsForSplit([external], "heart_1", "split_frame_1");
    expect(afterSplit).toHaveLength(1);
    expect(afterSplit[0]).toMatchObject({ id: "f_ext", from: "frame_1", to: "split_frame_1", label: "Tuần hoàn" });

    const internal1 = makeFlow("f_int1", "part_coronary", "part_wall", { label: "Máu giàu oxy nuôi cơ tim" });
    const internal2 = makeFlow("f_int2", "part_wall", "part_veins", { label: "Máu nghèo oxy" });
    const fromPartExternal = makeFlow("f_out", "part_veins", "other_organ", { label: "Ra ngoài" });
    const removed = new Set(["split_frame_1", "part_coronary", "part_wall", "part_veins"]);

    const afterCollapse = retargetFlowsForCollapse(
      [...afterSplit, internal1, internal2, fromPartExternal],
      removed,
      "heart_1",
    );
    expect(afterCollapse).toHaveLength(2);
    expect(afterCollapse.map((f) => [f.id, f.from, f.to])).toEqual([
      ["f_ext", "frame_1", "heart_1"],
      ["f_out", "heart_1", "other_organ"],
    ]);
  });

  it("validates split-frame origin metadata and split-part fields in boardOk and parseFile", () => {
    const origin = organ({ id: "orig_heart", concept: "FMA7088", card: [180, 170] });
    const splitFrame: FrameItem = {
      id: "sf1",
      name: "Khung tách: Tim",
      x: 0,
      y: 0,
      roll: 0,
      alpha: 1,
      color: null,
      hidden: false,
      locked: false,
      kind: "frame",
      w: 840,
      h: 560,
      split: { organ: origin, order: "depth" },
    };
    const partCard = organ({
      id: "p1",
      frame: "sf1",
      concept: "FMA7088",
      meshes: ["FJ100"],
      card: [176, 160],
      splitSource: "FMA7088",
      splitLayer: "coronary",
    });

    expect(boardOk({ ...newBoard(), items: [splitFrame, partCard] })).toBe(true);
    expect(boardOk({ ...newBoard(), items: [{ ...splitFrame, split: { organ: origin, order: "invalid" as never } }] })).toBe(false);
    expect(boardOk({ ...newBoard(), items: [{ ...splitFrame, split: { organ: { ...origin, scale: 0 } } }] })).toBe(false);
    expect(boardOk({ ...newBoard(), items: [{ ...partCard, splitLayer: 42 as never }] })).toBe(false);

    const file = newFile("me", "Sơ đồ tim", "bp3d43-lite", "Trang 1", 1, true);
    activePage(file).board!.items.push(splitFrame, partCard);
    const parsed = parseFile(JSON.parse(JSON.stringify(file)));
    expect(parsed?.pages[0].board?.items[0]).toMatchObject({ id: "sf1", split: { order: "depth" } });
  });
});
