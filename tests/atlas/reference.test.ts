import fs from "node:fs";
import { describe, expect, it } from "vitest";
import { viName } from "@/features/atlas/data/vi";
import { findReference, moreText, referenceLinks, referenceText, type ReferenceData } from "@/features/atlas/data/reference";
import type { AtlasIndex } from "@/features/atlas/data/model";

const read = <T>(f: string): T => JSON.parse(fs.readFileSync(f, "utf8")) as T;
const data = read<ReferenceData>("public/atlas/reference.json");
const reviewed = read<Record<string, string>>("tools/reference/images.json");
const title = (name: string): string | undefined => findReference(data, name)?.article.t;

describe("atlas reference descriptions", () => {
  it("never describes a structure with its everyday namesake", () => {
    const expected: Record<string, string> = {
      atlas: "Atlas (anatomy)", // not a book of maps
      axis: "Axis (anatomy)",
      radius: "Radius (bone)", // not a line in a circle
      orbit: "Orbit (anatomy)", // not a planet's path
      lens: "Lens (vertebrate anatomy)", // not an optical device
      olive: "Olivary body", // not a fruit
      bucinator: "Buccinator muscle", // not a Roman horn
      trapezoid: "Trapezoid bone",
      nose: "Human nose", // not a dog's nose
    };
    for (const [name, t] of Object.entries(expected)) {
      if (name === "olive" || name === "bucinator") continue; // only in the online Z-Anatomy atlas
      expect(title(name), name).toBe(t);
    }
    const everyday = /^(Atlas|Radius|Orbit|Lens|Olive|Buccina|Trapezoid|Valve|Iris|Nose|Snout|Female body shape|Surgical anastomosis)$/;
    expect(data.articles.filter((a) => everyday.test(a.t)).map((a) => a.t)).toEqual([]);
  });

  it("keeps left and right structures apart when they differ", () => {
    expect(title("left gastric artery")).toBe("Left gastric artery");
    expect(title("right gastric artery")).toBe("Right gastric artery");
    expect(title("Left femur")).toBe("Femur");
  });

  it("says when the text is about something larger", () => {
    expect(findReference(data, "trunk of facial artery")).toMatchObject({ exact: false, article: { t: "Facial artery" } });
    expect(findReference(data, "facial artery")).toMatchObject({ exact: true });
    expect(findReference(data, "intervertebral disk of axis")?.article.t).toBe("Intervertebral disc");
    expect(findReference(data, "no such structure")).toBeNull();
    expect(findReference(data, "constructor")).toBeNull();
  });

  it("has a text for every article and points names at existing ones", () => {
    for (const a of data.articles) expect(a.en.length, a.t).toBeGreaterThan(20);
    for (const [n, v] of Object.entries(data.names)) expect(data.articles[typeof v === "number" ? v : v[0]], n).toBeDefined();
  });

  it("keeps one entry per page, except for texts written for a specific part", () => {
    const seen = new Set<string>();
    const twice = data.articles.filter((a) => !a.own).filter((a) => (seen.has(a.t) ? true : (seen.add(a.t), false)));
    expect(twice.map((a) => a.t)).toEqual([]);
    expect(findReference(data, "skull")?.article.img).toBeDefined();
    expect(findReference(data, "skull")?.article.en).not.toMatch(/vertebrate/);
  });

  it("covers most selectable structures of both bundled atlases", () => {
    for (const id of ["bp3d43-lite", "hra-vhf-lite"]) {
      const names = read<AtlasIndex>(`public/atlas/${id}/index.json`).concepts.filter((c) => !c.synthetic).map((c) => c.name);
      const found = names.filter((n) => findReference(data, n));
      expect(found.length / names.length, id).toBeGreaterThan(0.9);
    }
  });

  it("only shows pictures that were reviewed, with credit", () => {
    const allowed = new Set(Object.keys(reviewed));
    for (const a of data.articles) {
      if (!a.img) continue;
      expect(a.img.u).toMatch(/^https:\/\/(upload|thumb)\.wikimedia\.org\//);
      expect(a.img.p).toMatch(/^https:\/\/commons\.wikimedia\.org\//);
      expect(a.img.l, a.t).not.toBe("");
    }
    expect(data.articles.filter((a) => a.img).length).toBeLessThanOrEqual(allowed.size);
    expect(Object.values(reviewed).join("\n")).not.toMatch(/Mona Lisa|DogNose|Dog nose/i);
  });

  it("leaves no structure without a description", () => {
    for (const f of ["bp3d43-lite", "hra-vhf-lite"]) {
      const { concepts } = read<AtlasIndex>(`public/atlas/${f}/index.json`);
      expect(concepts.filter((c) => !c.synthetic && !findReference(data, c.name)).map((c) => c.name), f).toEqual([]);
    }
  });

  it("describes the body of the sternum as itself and an ontology class as a class", () => {
    const body = findReference(data, "body of sternum")!;
    expect(body).toMatchObject({ exact: true, article: { t: "Sternum", own: 1 } });
    expect(body.article.vi).toMatch(/^Thân xương ức/);
    expect(body.article.img).toBeDefined();
    expect(findReference(data, "body of organ")!.article.vi).toContain("lớp phân loại");
    expect(data.articles.some((a) => a.t === "Human body" && a.n)).toBe(false);
    // Texts from Gray's Anatomy link to the page they come from.
    const vein = findReference(data, "right anterior vertebral vein")!;
    expect(referenceLinks(vein, "vi").find((l) => l.kind === "gray")?.url).toContain("/page/651/");
  });

  it("states the real numbers in the About page", () => {
    const n = (f: (a: (typeof data.articles)[number]) => unknown): number => data.articles.filter(f).length;
    const files = new Set(data.articles.flatMap((a) => (a.img ? [a.img.p] : [])));
    const gray = [...files].filter((p) => p.includes("File:Gray"));
    const src = ["en", "vi"].map((l) => fs.readFileSync(`src/features/atlas/locales/${l}.ts`, "utf8")).join("\n");
    const says = (key: string, ...values: number[]): void => {
      const lines = [...src.matchAll(new RegExp(`"asrc\\.${key}": "(.*)"`, "g"))].map((m) => m[1].replace(/(\d)[.,](\d{3})/g, "$1$2"));
      expect(lines, key).toHaveLength(2);
      for (const l of lines) for (const v of values) expect(l, key).toMatch(new RegExp(`\\b${v}\\b`));
    };
    says("textLead", data.articles.length);
    says("own\\.d", n((a) => a.own), n((a) => a.ownEn));
    says("wp\\.d", n((a) => a.vi && !a.own), n((a) => a.more));
    says("wc\\.d", files.size);
    says("gray\\.d", gray.length);
    says("mesh\\.d", n((a) => a.mesh));
    says("ta98\\.d", n((a) => a.ta98));
  });

  it("shows the Wikipedia text together with the one written for the atlas", () => {
    const glans = findReference(data, "glans penis")!.article;
    expect(glans.img).toBeDefined();
    expect(moreText(glans, "vi")).toMatchObject({ lang: "vi" });
    expect(moreText(glans, "en")).toBeNull();
    expect(referenceLinks({ article: glans, exact: true }, "vi").map((l) => l.kind)).toEqual(["wikipedia", "wikipedia", "ta98"]);
    // No checked Vietnamese text: the English one is offered instead.
    expect(moreText(findReference(data, "radius")!.article, "vi")).toMatchObject({ lang: "en" });
    // Texts known to be wrong stay out: "biceps pronates", "taste map", ulnar artery ending in the deep arch, sensory ganglia called motor, ascending aorta start misread as end, and mistranslated vi.wiki excerpts.
    for (const t of [
      "Biceps",
      "Tongue",
      "Ulnar artery",
      "Face",
      "Ganglion",
      "Ascending aorta",
      "Anterior interosseous nerve",
      "Superior thyroid artery",
      "Occipital artery",
      "Cingulate cortex",
      "Upper subscapular nerve",
      "Splenius capitis muscle",
    ])
      expect(data.articles.find((a) => a.t === t)?.more, t).toBeUndefined();
    const ganglion = data.articles.find((a) => a.t === "Ganglion")!;
    expect(ganglion.own).toBe(1);
    expect(ganglion.vi).toContain("Hạch sinh ba và hạch rễ lưng là các hạch cảm giác");
    expect(ganglion.vi).not.toContain("thần kinh vận động");
    const ascAorta = data.articles.find((a) => a.t === "Ascending aorta")!;
    expect(ascAorta.own).toBe(1);
    expect(ascAorta.vi).toContain("ngang bờ dưới sụn sườn 3");
    expect(ascAorta.vi).not.toContain("đến bờ dưới sụn sườn ba");
    const ain = data.articles.find((a) => a.t === "Anterior interosseous nerve")!;
    expect(ain.own).toBe(1);
    expect(ain.vi).toContain("cơ gấp ngón tay cái dài, phần ngoài cơ gấp các ngón sâu và cơ sấp vuông");
    expect(ain.vi).not.toContain("phía sau");
    const supThyroid = data.articles.find((a) => a.t === "Superior thyroid artery")!;
    expect(supThyroid.own).toBe(1);
    expect(supThyroid.vi).toContain("ngay phía dưới sừng lớn của xương móng");
    expect(supThyroid.vi).not.toContain("ngay phía trên sừng lớn của xương móng");
    const smallIntestine = data.articles.find((a) => a.t === "Small intestine")!;
    expect(smallIntestine.own).toBe(1);
    expect(smallIntestine.ownEn).toBe(1);
    expect(smallIntestine.vi).toContain("khoảng 3 m ở người sống");
    expect(smallIntestine.vi).toContain("khoảng 6 m khi đo trong mổ");
    expect(smallIntestine.en).toContain("about 3 m in life");
    expect(smallIntestine.en).toContain("about 6 m when measured during surgery");
    const cingulate = data.articles.find((a) => a.t === "Cingulate cortex")!;
    expect(cingulate.own).toBe(1);
    expect(cingulate.vi).toContain("bó đai (cingulum), là một bó chất trắng");
    expect(cingulate.vi).not.toContain("đai răng");
    const upperSubscapular = data.articles.find((a) => a.t === "Upper subscapular nerve")!;
    expect(upperSubscapular.own).toBe(1);
    expect(upperSubscapular.vi).toContain("nhánh của bó sau đám rối cánh tay");
    expect(upperSubscapular.vi).not.toContain("nhánh lưng");
    const occipital = data.articles.find((a) => a.t === "Occipital artery")!;
    expect(occipital.own).toBe(1);
    expect(occipital.vi).toContain("đối diện với động mạch mặt");
    expect(occipital.vi).not.toContain("đối bên");
    const spleniusCapitis = data.articles.find((a) => a.t === "Splenius capitis muscle")!;
    expect(spleniusCapitis.own).toBe(1);
    expect(spleniusCapitis.vi).toContain("mỏm chũm");
    expect(spleniusCapitis.vi).toContain("đường gáy trên");
    expect(spleniusCapitis.vi).not.toContain("mặt dưới xương chũm");
    expect(spleniusCapitis.vi).not.toContain("đường cong chẩm trên");
    expect(viName("glans penis").text).toBe("Quy đầu dương vật");
  });

  it("uses Vietnamese when there is one and links to sources", () => {
    const nose = findReference(data, "nose")!;
    expect(referenceText(nose.article, "vi").lang).toBe("vi");
    expect(referenceText(nose.article, "en").lang).toBe("en");
    expect(referenceText({ t: "X", en: "text" }, "vi")).toEqual({ text: "text", lang: "en" });
    const radius = findReference(data, "radius")!;
    expect(referenceLinks(radius, "vi").map((l) => l.kind)).toContain("ta98");
    expect(referenceLinks({ ...radius, exact: false }, "vi").map((l) => l.kind)).toEqual(["wikipedia"]);
  });
});
