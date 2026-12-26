import { describe, expect, it } from "vitest";
import { routeKeyOf, shouldPushRoute } from "@/features/atlas/app/route";

const keyOf = (hash: string): string => routeKeyOf(new URLSearchParams(hash.replace(/^#/, "")));

describe("atlas browser history routing", () => {
  it("pushes when navigating between a practice file and the full model library", () => {
    const board = keyOf("#file=81prrc0immy3aopw5");
    const catalog = keyOf("#file=81prrc0immy3aopw5&catalog=4.3%3Aisa%3A50869");
    expect(shouldPushRoute(board, catalog)).toBe(true);
    expect(shouldPushRoute(catalog, board)).toBe(true);
  });

  it("replaces in place when browsing different items inside the model library", () => {
    const first = keyOf("#file=81prrc0immy3aopw5&catalog=4.3%3Aisa%3A50869");
    const second = keyOf("#file=81prrc0immy3aopw5&catalog=4.3%3Aisa%3A7195");
    expect(shouldPushRoute(first, second)).toBe(false);
  });

  it("pushes across Home sections, practice files, pages, films, and quiz", () => {
    const recent = keyOf("#files=recent");
    const templates = keyOf("#files=templates");
    const fileP1 = keyOf("#file=abc");
    const fileP2 = keyOf("#file=abc&page=p2");
    const filmList = keyOf("#file=abc&film=");
    const filmCase = keyOf("#file=abc&film=chest-pa");
    const quiz = keyOf("#file=abc&quiz=1");

    expect(shouldPushRoute(recent, templates)).toBe(true);
    expect(shouldPushRoute(recent, fileP1)).toBe(true);
    expect(shouldPushRoute(fileP1, fileP2)).toBe(true);
    expect(shouldPushRoute(fileP1, filmList)).toBe(true);
    expect(shouldPushRoute(filmList, filmCase)).toBe(true);
    expect(shouldPushRoute(fileP1, quiz)).toBe(true);
  });

  it("replaces in place when selecting different organs or split layers in explore mode", () => {
    const empty = keyOf("");
    const organA = keyOf("#s=FMA7088");
    const organB = keyOf("#s=FMA7197");
    const splitA = keyOf("#s=FMA7088&layers=2");
    expect(shouldPushRoute(empty, organA)).toBe(false);
    expect(shouldPushRoute(organA, organB)).toBe(false);
    expect(shouldPushRoute(organA, splitA)).toBe(false);
  });

  it("does not push before an initial route key exists", () => {
    expect(shouldPushRoute(null, keyOf("#file=abc"))).toBe(false);
  });
});
