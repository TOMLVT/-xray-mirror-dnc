import { describe, expect, it } from "vitest";
import type { AtlasElement } from "../../src/features/atlas/data/model";
import {
  activePage,
  changeSource,
  contentKey,
  duplicateFile,
  duplicatePage,
  exportFiles,
  freeName,
  History,
  importFiles,
  listFiles,
  type Mark,
  movePage,
  newFile,
  newPage,
  openingBox,
  pageState,
  paginate,
  paginationRange,
  parseFile,
  type PracticeFile,
  RECENT_PAGE_SIZE,
  removePage,
  seenFrom,
  startLayers,
  timeAgo,
  TRASH_PAGE_SIZE,
} from "../../src/features/atlas/practice/model";
import type { AtlasGeometry } from "../../src/features/atlas/viewer/renderer";
import { surfacePoint } from "../../src/features/atlas/viewer/surfacePoint";

const NOW = Date.UTC(2026, 11, 25, 12);
const mark = (id: string): Mark => ({ id, kind: "note", mesh: "FJ1", concept: "FMA7088", at: [0, 1, 0], normal: [0, 0, 1], text: "van hai lá", off: [0, 0], made: NOW });
const file = (name: string, over: Partial<PracticeFile> = {}): PracticeFile => ({ ...newFile("me", name, "bp3d43-lite", "Trang 1", NOW), ...over });
type Session = NonNullable<PracticeFile["pages"][0]["session"]>;
const session = (over: object = {}): Session =>
  ({ cat: {}, hidden: [], mirrored: true, plane: null, camera: { yaw: 0, pitch: 0, dist: 3, target: [0, 1, 0] }, ...over }) as unknown as Session;

describe("practice files", () => {
  it("names a new file after the ones there", () => {
    expect(freeName("Tim", [])).toBe("Tim");
    expect(freeName("Tim", ["Tim"])).toBe("Tim 2");
    expect(freeName("Tim 2", ["Tim", "Tim 2"])).toBe("Tim 3");
  });

  it("copies a file without sharing anything with it", () => {
    const f = file("Tim", { starred: true });
    f.pages[0].marks.push(mark("a"));
    const c = duplicateFile(f, "Tim 2", NOW + 5);
    expect(c.id).not.toBe(f.id);
    expect(c.starred).toBe(false);
    expect(activePage(c)).toBe(c.pages[0]);
    expect(c.pages[0].marks[0].id).not.toBe("a");
    c.pages[0].marks[0].at[0] = 9;
    expect(f.pages[0].marks[0].at[0]).toBe(0);
  });

  it("adds, moves and removes pages, and always keeps one", () => {
    const f = file("Tim");
    const [one] = f.pages;
    expect(removePage(f, one.id)).toBe(false);
    const two = newPage("Trang 2");
    f.pages.push(two);
    f.active = two.id;
    const copy = duplicatePage(f, one.id)!;
    expect(f.pages.map((p) => p.name)).toEqual(["Trang 1", "Trang 3", "Trang 2"]);
    expect(movePage(f, two.id, one.id)).toBe(true);
    expect(f.pages.map((p) => p.id)).toEqual([two.id, one.id, copy.id]);
    expect(removePage(f, two.id)).toBe(true);
    expect(f.active).toBe(one.id);
  });

  it("changes body, each with what was made on it", () => {
    const f = file("Tim");
    const p = f.pages[0];
    p.session = session({ cat: { bone: true, organ: false }, before: null });
    p.marks.push(mark("a"));
    changeSource(f, "hra-vhf-lite");
    expect([f.source, p.session, p.marks]).toEqual(["hra-vhf-lite", null, []]);
    expect(startLayers(p, { bone: true, organ: true, reproductive: true, pregnancy: false })).toEqual({ bone: true, organ: false, reproductive: false, pregnancy: false });
    p.marks.push(mark("b"));
    expect(parseFile(JSON.parse(JSON.stringify(f)))).not.toBeNull();
    changeSource(f, "bp3d43-lite");
    expect([p.session!.cat.bone, p.marks.map((m) => m.id)]).toEqual([true, ["a"]]);
    changeSource(f, "hra-vhf-lite");
    expect(p.marks.map((m) => m.id)).toEqual(["b"]);
    p.kept = { x: { session: null, marks: [{}] } } as never;
    expect(parseFile(f)).toBeNull();
  });

  it("finds files with or without accents, by file or page name", () => {
    const a = file("Động mạch vành", { viewed: 1, edited: 3 });
    const b = file("Bộ xương", { viewed: 2, edited: 1 });
    b.pages[0].name = "Đầu gối";
    expect(listFiles([a, b], { query: "dong mach" })).toEqual([a]);
    expect(listFiles([a, b], { query: "goi dau" })).toEqual([b]);
    expect(listFiles([a, b])).toEqual([b, a]);
    expect(listFiles([a, b], { sort: "edited" })).toEqual([a, b]);
    expect(listFiles([a, b], { sort: "name" })).toEqual([b, a]);
  });

  it("tells how long ago", () => {
    expect(timeAgo(NOW - 59_000, NOW, "en")).toBeNull();
    expect(timeAgo(NOW + 9_000, NOW, "en")).toBeNull();
    expect(timeAgo(NOW - 43 * 60_000, NOW, "en")).toBe("43 minutes ago");
    expect(timeAgo(NOW - 43 * 60_000, NOW, "vi")).toBe("43 phút trước");
    expect(timeAgo(NOW - 2 * 86400_000, NOW, "en")).toBe("2 days ago");
    expect(timeAgo(NOW - 800 * 86400_000, NOW, "en")).toBe("2 years ago");
  });
});

describe("undo", () => {
  const page = (s: Session, marks: Mark[] = []) => pageState({ ...newPage("x"), session: s, marks });

  it("steps over what was made, not over looking around", () => {
    const h = new History(page(session()));
    expect(h.note(page(session({ camera: { yaw: 2, pitch: 0, dist: 1, target: [0, 0, 0] } })))).toBe(false);
    expect(h.canUndo).toBe(false);
    expect(h.note(page(session({ hidden: [3] })))).toBe(true);
    expect(h.note(page(session({ hidden: [3] }), [mark("a")]))).toBe(true);
    expect(h.undo()!.marks).toEqual([]);
    expect(h.undo()!.session!.hidden).toEqual([]);
    expect(h.undo()).toBeNull();
    expect(h.redo()!.session!.hidden).toEqual([3]);
    h.note(page(session({ hidden: [4] })));
    expect(h.canRedo).toBe(false);
  });

  it("leaves the camera where it is", () => {
    const camera = { yaw: 1, pitch: 0.2, dist: 2, target: [0, 1, 0] as [number, number, number] };
    const s = page(session());
    expect(seenFrom(s, camera as never).session!.camera).toEqual(camera);
    expect(contentKey(seenFrom(s, camera as never))).toBe(contentKey(s));
  });
});

describe("files on disk", () => {
  it("come back whole, as the reader's own, without the account they came from", () => {
    const f = file("Tim", { starred: true, thumb: "data:image/webp;base64,AAAA" });
    f.pages[0].marks.push(mark("a"));
    const text = exportFiles([f]);
    expect(text).not.toContain('"owner"');
    const [g] = importFiles(text, "you", NOW)!;
    expect(g.owner).toBe("you");
    expect(g.id).not.toBe(f.id);
    expect([g.name, g.starred, g.pages[0].marks[0].text]).toEqual(["Tim", true, "van hai lá"]);
  });

  it("are refused when they are something else or damaged", () => {
    expect(importFiles("{", "me")).toBeNull();
    expect(importFiles('{"format":"other","files":[]}', "me")).toBeNull();
    const bad = JSON.parse(exportFiles([file("Tim")]));
    bad.files[0].pages[0].marks = [{ kind: "note" }];
    expect(importFiles(JSON.stringify(bad), "me")).toBeNull();
    expect(parseFile({ ...file("Tim"), thumb: "javascript:alert(1)" })).toBeNull();
    expect(parseFile({ ...file("Tim"), pages: [] })).toBeNull();
    expect(parseFile(file("Tim"))).not.toBeNull();
  });
});

describe("the place clicked on the model", () => {
  // two squares facing the viewer, at z = 0 and z = 1
  const positions = new Float32Array([0, 0, 0, 1, 0, 0, 1, 1, 0, 0, 1, 0, 0, 0, 1, 1, 0, 1, 1, 1, 1, 0, 1, 1]);
  const indices = new Uint32Array([0, 1, 2, 0, 2, 3, 4, 5, 6, 4, 6, 7]);
  const geo = { positions, positionSize: 3, indices, quant: null } as unknown as AtlasGeometry;
  const mesh = { o: 0, n: 12 } as AtlasElement;
  const ray = { from: [0.3, 0.6, 5] as [number, number, number], dir: [0, 0, -1] as [number, number, number] };

  it("is on the nearest surface, facing the viewer", () => {
    const hit = surfacePoint(ray, mesh, geo)!;
    expect(hit.at[2]).toBeCloseTo(1);
    expect(hit.normal[2]).toBeCloseTo(1);
  });

  it("is on what the cut leaves", () => {
    expect(surfacePoint(ray, mesh, geo, [0, 0, 1, -0.5])!.at[2]).toBeCloseTo(0); // away: z > 0.5
  });

  it("is nowhere when the ray misses", () => {
    expect(surfacePoint({ ...ray, from: [3, 3, 5] }, mesh, geo)).toBeNull();
  });
});

describe("home pagination", () => {
  it("slices 8 cards per page in Recent", () => {
    const items = Array.from({ length: 18 }, (_, i) => i + 1);
    expect(RECENT_PAGE_SIZE).toBe(8);

    expect(paginate(items, 1, RECENT_PAGE_SIZE)).toEqual({
      items: items.slice(0, 8),
      page: 1,
      pages: 3,
      total: 18,
      from: 1,
      to: 8,
    });
    expect(paginate(items, 2, RECENT_PAGE_SIZE)).toEqual({
      items: items.slice(8, 16),
      page: 2,
      pages: 3,
      total: 18,
      from: 9,
      to: 16,
    });
    expect(paginate(items, 3, RECENT_PAGE_SIZE)).toEqual({
      items: items.slice(16, 18),
      page: 3,
      pages: 3,
      total: 18,
      from: 17,
      to: 18,
    });
  });

  it("slices 12 cards per page in Trash and clamps out-of-range page numbers", () => {
    const items = Array.from({ length: 28 }, (_, i) => i + 1);
    expect(TRASH_PAGE_SIZE).toBe(12);

    const p1 = paginate(items, 1, TRASH_PAGE_SIZE);
    expect(p1).toEqual({ items: items.slice(0, 12), page: 1, pages: 3, total: 28, from: 1, to: 12 });

    const p3 = paginate(items, 3, TRASH_PAGE_SIZE);
    expect(p3).toEqual({ items: items.slice(24, 28), page: 3, pages: 3, total: 28, from: 25, to: 28 });

    expect(paginate(items, 9, TRASH_PAGE_SIZE).page).toBe(3);
    expect(paginate(items, 0, TRASH_PAGE_SIZE).page).toBe(1);
    expect(paginate([], 2, TRASH_PAGE_SIZE)).toEqual({ items: [], page: 1, pages: 1, total: 0, from: 0, to: 0 });
  });

  it("produces compact page ranges with ellipses for large page counts", () => {
    expect(paginationRange(1, 5)).toEqual([1, 2, 3, 4, 5]);
    expect(paginationRange(2, 10)).toEqual([1, 2, 3, 4, 5, "...", 10]);
    expect(paginationRange(6, 10)).toEqual([1, "...", 5, 6, 7, "...", 10]);
    expect(paginationRange(9, 10)).toEqual([1, "...", 6, 7, 8, 9, 10]);
  });
});

describe("the view a new page opens on", () => {
  it("runs from above the crown down to the hips, as wide as the body", () => {
    const [x0, y0, z0, x1, y1, z1] = openingBox([-0.4, 0, -0.2, 0.4, 1.7, 0.2]);
    expect([x0, z0, x1, z1]).toEqual([-0.4, -0.2, 0.4, 0.2]);
    expect(y1).toBeGreaterThan(1.7);
    expect(y0).toBeGreaterThan(0.5);
    expect(y0).toBeLessThan(0.85);
  });
});
