import { describe, expect, it } from "vitest";
import { buildExplainMessages, normalizeExplanation, parseExplainRequest } from "../../server/atlasAi";

describe("atlas AI explain", () => {
  it("validates and trims the request", () => {
    const r = parseExplainRequest({ name: "  Femur ", locale: "xx", path: ["Organ", 3, "Long bone"], fmaId: "9611" });
    expect(r).toMatchObject({ name: "Femur", locale: "vi", path: ["Organ", "Long bone"], fmaId: "9611" });
    expect(() => parseExplainRequest({ name: "" })).toThrow(/name/);
  });

  it("asks for the requested language and passes the structure facts", () => {
    const [system, user] = buildExplainMessages({ locale: "vi", name: "Femur", latin: "Os femoris", path: ["Bone organ", "Femur"] });
    expect(system.content).toMatch(/Vietnamese/);
    expect(system.content).toMatch(/never for diagnosis/);
    expect(user.content).toMatch(/Os femoris/);
    expect(user.content).toMatch(/Bone organ > Femur/);
  });

  it("normalises model output and accepts string or object relations", () => {
    const x = normalizeExplanation({
      name_local: "Xương đùi",
      summary: "Xương dài nhất.",
      relations: ["Xương chậu", { name: "Xương bánh chè", en: "patella" }, 5],
      quiz: [{ question: "Q?", answer: "A" }, { question: "missing answer" }],
    });
    expect(x.relations).toEqual([
      { name: "Xương chậu", en: "" },
      { name: "Xương bánh chè", en: "patella" },
    ]);
    expect(x.quiz).toHaveLength(1);
    expect(() => normalizeExplanation({ relations: [] })).toThrow();
  });
});
