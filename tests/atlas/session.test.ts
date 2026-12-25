import { describe, expect, it } from "vitest";
import { packBits, parseSession, unpackBits, type AtlasSession } from "@/features/atlas/data/session";

const hidden = new Uint8Array([1, 0, 0, 1, 0, 0, 0, 0, 1, 0]);
const session: AtlasSession = {
  v: 1,
  stamp: "10/5/x",
  sel: "FMA52734",
  focused: true,
  cat: { bone: true, muscle: false },
  hidden: packBits(hidden),
  before: { cat: { bone: true, muscle: true }, hidden: packBits(new Uint8Array(10)) },
  mirrored: true,
  camera: { yaw: 0.6, pitch: 0.1, dist: 0.9, target: [0, 1.6, 0.02] },
  plane: { kind: "axial", pos: 730, flip: true },
  tab: "tree",
  tree: "isa",
  open: [0, 3],
  scroll: { inspector: 240, tree: 80 },
  mode: "quiz",
  quiz: { phase: "run", type: "name", total: 2, i: 1, score: 1, pool: [1, 2, 3, 4], missed: [], cur: 2, answered: false, options: [1, 2, 3, 4], feedback: ["", "quiz-feedback"] },
};
const read = (s: unknown, stamp = "10/5/x"): AtlasSession | null => parseSession(JSON.stringify(s), stamp, 10, 5);

describe("atlas session", () => {
  it("packs the hidden meshes and gets them back", () => {
    expect([...unpackBits(packBits(hidden), 10)]).toEqual([...hidden]);
    // A whole body with everything hidden stays small.
    expect(packBits(new Uint8Array(3210).fill(1)).length).toBeLessThan(600);
  });

  it("survives a round trip", () => {
    expect(read(session)).toEqual(session);
    expect(read({ ...session, sel: null, before: null, mode: "explore", quiz: null })).not.toBeNull();
  });

  it("ignores missing, damaged or foreign states", () => {
    expect(parseSession(null, "10/5/x", 10, 5)).toBeNull();
    expect(parseSession("{oops", "10/5/x", 10, 5)).toBeNull();
    expect(read(session, "11/5/x")).toBeNull(); // another build of the atlas data
    const bad: Partial<Record<keyof AtlasSession, unknown>>[] = [
      { v: 2 },
      { hidden: "AAAA" + "AAAA" },
      { hidden: "%%" },
      { cat: { bone: "yes" } },
      { camera: { ...session.camera, dist: 0 } },
      { camera: { ...session.camera, target: [0, null, 0] } },
      { plane: { kind: "oblique", pos: 1, flip: false } },
      { open: [-1] },
      { quiz: { ...session.quiz, cur: 99 } },
      { quiz: { ...session.quiz, i: 2 } },
      { quiz: { ...session.quiz, pool: [1, 77] } },
    ];
    for (const b of bad) expect(read({ ...session, ...b }), JSON.stringify(b)).toBeNull();
  });
});
