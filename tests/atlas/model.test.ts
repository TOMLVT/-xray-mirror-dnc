import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { ATLAS_GROUPS, HAND_STRUCTURE, STRUCTURES } from "@/constants/anatomy";
import { NOT_IN_ATLAS, atlasHref, atlasQuery, mirrorEntry, structureKey } from "@/utils/mirrorLink";
import { foundIn, startsExactly } from "@/features/atlas/data/match";
import { foldVi, viName } from "@/features/atlas/data/vi";
import { Atlas, baseName, elementColor, hash01, sectionPlane, shuffle, type AtlasIndex } from "@/features/atlas/data/model";

const index = JSON.parse(readFileSync(new URL("../../public/atlas/bp3d43-lite/index.json", import.meta.url), "utf8")) as AtlasIndex & {
  format: string;
  buffers: { codec: string };
};
const atlas = new Atlas(index);

function rng(seed: number): () => number {
  let s = seed;
  return () => ((s = (s * 16807) % 2147483647) - 1) / 2147483646;
}

describe("bundled compact atlas", () => {
  it("keeps every BodyParts3D 4.3 mesh and named structure", () => {
    expect(index.format).toBe("xray-atlas-lite/1");
    expect(index.buffers.codec).toBe("meshopt");
    expect(atlas.elements).toHaveLength(3210);
    expect(atlas.concepts).toHaveLength(3954);
    expect(index.counts.triangles).toBeLessThan(index.counts.sourceTriangles!);
  });

  it("lays meshes out back to back in the index buffer", () => {
    let next = 0;
    for (const e of atlas.elements) {
      expect(e.o).toBe(next);
      expect(e.n % 3).toBe(0);
      next += e.n;
    }
    expect(next).toBe(index.counts.triangles * 3);
  });

  it("counts meshes per layer", () => {
    expect(atlas.catCount.bone).toBe(340);
    expect(atlas.catCount.muscle).toBe(442);
  });

  it("names a mesh by its most specific term, not by an ontology class", () => {
    const of = (k: string): string => atlas.concepts[atlas.elements.find((e) => e.k === k)!.c].name;
    expect(of("FJ3178")).toBe("body of sternum"); // was "body of organ"
    expect(of("FJ3275")).toBe("left patella"); // was "left knee"
    expect(of("FJ3133")).toBe("corpus spongiosum of penis"); // was "cavernous organ"
    expect(of("FJ2816")).toBe("caudate lobe of liver"); // was "lobular segment"
    expect(of("FJ1737")).toBe("central canal of spinal cord"); // was "cavity of neuraxis"
    expect(of("FJ3287")).toBe("left zygomatic bone"); // was "left cheek"
    expect(of("FJ1459")).toBe("right serratus anterior"); // already right: stays
    const abstract = /\b(organ|entity|cluster|neuraxis|lobular)\b|^variant|^anatomical/;
    expect(atlas.elements.map((e) => atlas.concepts[e.c].name).filter((n) => abstract.test(n))).toEqual([]);
    expect(atlas.elements.every((e, i) => atlas.concepts[e.c].el.includes(i))).toBe(true);
  });

  it("gives the corrected names proper Vietnamese terms", () => {
    const vi = (id: string): string => atlas.viDisplayName(atlas.findById(id));
    expect(vi("FMA7487")).toBe("Thân xương ức");
    expect(vi("FMA13501")).toBe("Đĩa gian đốt sống ngực thứ tư");
    expect(vi("FMA59090")).toBe("Sụn mi mắt dưới trái"); // not the tarsus of the foot
    expect(vi("FMA40121")).toBe("Mạc giữ gân gấp cổ tay trái");
    expect(vi("FMA15739")).toBe("Hạ phân thùy gan II");
    expect(vi("FMA15744")).toBe("Hạ phân thùy gan VI");
    expect(vi("FMA15747")).toBe("Hạ phân thùy gan IX");
  });

  it("uses textbook Vietnamese anatomical names for common structures", () => {
    const cases: [string, string, string?][] = [
      ["respiratory tract", "Đường hô hấp"],
      ["gastrointestinal tract", "Ống tiêu hóa"],
      ["upper urinary tract", "Đường tiết niệu trên"],
      ["iliotibial tract", "Dải chậu chày"],
      ["pulmonary trunk", "Thân động mạch phổi"],
      ["pulmonary valve", "Van động mạch phổi"],
      ["superior mesenteric artery", "Động mạch mạc treo tràng trên"],
      ["inferior mesenteric artery", "Động mạch mạc treo tràng dưới"],
      ["anterior spinal artery", "Động mạch tủy sống trước"],
      ["maxillary artery", "Động mạch hàm"],
      ["maxillary nerve", "Thần kinh hàm trên"],
      ["princeps pollicis artery", "Động mạch chính ngón cái"],
      ["arteria princeps pollicis", "Động mạch chính ngón cái"],
      ["lateral cord of left brachial nerve plexus", "Bó ngoài đám rối thần kinh cánh tay trái"],
      ["infra-orbital nerve", "Thần kinh dưới ổ mắt"],
      ["left supra-orbital nerve", "Thần kinh trên ổ mắt trái"],
      ["tentorium cerebelli", "Lều tiểu não"],
      ["midbrain", "Trung não"],
      ["pineal body", "Thể tùng"],
      ["linea alba", "Đường trắng"],
      ["rhomboid major", "Cơ trám lớn", "muscle"],
      ["rhomboid minor", "Cơ trám bé", "muscle"],
      ["spinal part of deltoid", "Phần gai cơ delta", "muscle"],
      ["taenia coli", "Dải cơ dọc đại tràng", "muscle"],
      ["taenia of colon", "Dải cơ dọc đại tràng", "muscle"],
      ["cuneiform cartilage", "Sụn chêm"],
      ["medial cuneiform bone", "Xương chêm trong"],
      ["permanent molar tooth", "Răng hàm vĩnh viễn"],
      ["secondary molar tooth", "Răng hàm vĩnh viễn"],
      ["ring finger", "Ngón nhẫn"],
      ["dorsal venous arch of foot", "Cung tĩnh mạch mu chân"],
      ["dorsal venous network of right hand", "Mạng tĩnh mạch mu tay phải"],
    ];
    for (const [en, expected, cat] of cases) {
      expect(viName(en, cat), en).toEqual({ text: expected, complete: true });
    }
    // Check actual bundled atlas concepts too.
    const vi = (id: string): string => atlas.viDisplayName(atlas.findById(id));
    expect(vi("FMA265130")).toBe("Đường hô hấp");
    expect(vi("FMA71132")).toBe("Ống tiêu hóa");
    expect(vi("FMA51048")).toBe("Dải chậu chày");
    expect(vi("FMA8612")).toBe("Thân động mạch phổi");
    expect(vi("FMA7246")).toBe("Van động mạch phổi");
    expect(vi("FMA14749")).toBe("Động mạch mạc treo tràng trên");
    expect(vi("FMA50531")).toBe("Động mạch tủy sống trước");
    expect(vi("FMA22762")).toBe("Động mạch chính ngón cái");
    expect(vi("FMA45239")).toBe("Bó ngoài đám rối thần kinh cánh tay trái");
    expect(vi("FMA83966")).toBe("Lều tiểu não");
    expect(vi("FMA61993")).toBe("Trung não");
    expect(vi("FMA62033")).toBe("Thể tùng");
    expect(vi("FMA11336")).toBe("Đường trắng");
    expect(vi("FMA13379")).toBe("Cơ trám lớn");
    expect(vi("FMA13380")).toBe("Cơ trám bé");
    expect(vi("FMA34679")).toBe("Phần gai cơ delta");
    expect(vi("FMA15041")).toBe("Dải cơ dọc đại tràng");
    expect(vi("FMA55111")).toBe("Sụn chêm");
    expect(vi("FMA84207")).toBe("Răng hàm vĩnh viễn");
    expect(vi("FMA60330")).toBe("Ngón nhẫn trái");
    expect(vi("FMA44356")).toBe("Cung tĩnh mạch mu chân");
  });

  it("keeps vessels of the brain out of the nerves and discs out of the bones", () => {
    const wrong = atlas.elements.filter((e) => {
      const n = atlas.concepts[e.c].name;
      if (/^intervertebral disk/.test(n)) return e.t !== "cartilage";
      if (/cerebral artery$/.test(n)) return e.t !== "artery";
      if (/cerebral vein$/.test(n)) return e.t !== "vein";
      return /patella$|^(left|right) zygomatic bone$/.test(n) && e.t !== "bone";
    });
    expect(wrong).toEqual([]);
  });

  it("places the four previously swapped left/right pairs on their true anatomical side", () => {
    const cx = (id: string): number => {
      const c = atlas.concepts[atlas.findById(id)];
      expect(c.el, id).toHaveLength(1);
      const b = atlas.elements[c.el[0]].b;
      return (b[0] + b[3]) / 2;
    };
    const pairs: [string, string][] = [
      ["FMA37389", "FMA37388"], // left / right flexor pollicis brevis
      ["FMA46634", "FMA46633"], // left / right middle pharyngeal constrictor
      ["FMA73462", "FMA73461"], // brachium of left / right superior colliculus
      ["FMA4950", "FMA4843"], // left / right ascending lumbar vein
    ];
    for (const [leftId, rightId] of pairs) {
      expect(cx(leftId), leftId).toBeGreaterThan(0);
      expect(cx(rightId), rightId).toBeLessThan(0);
    }
    // Left flexor pollicis brevis matches its superficial head on the left hand (+x).
    expect(cx("FMA37389")).toBeGreaterThan(0.2);
    expect(cx("FMA65199")).toBeGreaterThan(0.2);
    expect(cx("FMA37388")).toBeLessThan(-0.2);
    expect(cx("FMA65198")).toBeLessThan(-0.2);
  });

  it("keeps left-side phalanx meshes out of right phalanges, hands, feet and limbs", () => {
    const cx = (ei: number): number => (atlas.elements[ei].b[0] + atlas.elements[ei].b[3]) / 2;
    const rightPhalanges = atlas.concepts.filter((c) => /\bphalanx of right\b/i.test(c.name));
    expect(rightPhalanges.length).toBeGreaterThan(20);
    for (const c of rightPhalanges) {
      expect(c.el.length, c.name).toBeGreaterThan(0);
      for (const ei of c.el) expect(cx(ei), c.name).toBeLessThan(0);
    }
    expect(atlas.concepts[atlas.findById("FMA24460")].el).toHaveLength(1);
    for (const c of atlas.concepts.filter((x) => /\bphalanx of left\b/i.test(x.name))) {
      for (const ei of c.el) expect(cx(ei), c.name).toBeGreaterThan(0);
    }
    for (const id of ["FMA9713", "FMA11343", "FMA7185", "FMA7187"]) {
      const c = atlas.concepts[atlas.findById(id)];
      for (const ei of c.el) expect(cx(ei), `${id} ${c.name}`).toBeLessThan(0.05);
    }
  });
});

describe("Atlas queries", () => {
  it("ranks an exact name first in search", () => {
    const [first] = atlas.search("femur");
    expect(atlas.displayName(first)).toBe("Femur");
    expect(atlas.search("")).toEqual([]);
    expect(atlas.search("left coronary").length).toBeGreaterThan(0);
  });

  it("builds a readable part-of breadcrumb ending at the structure", () => {
    const femur = atlas.search("femur")[0];
    const path = atlas.breadcrumb(femur);
    expect(path[path.length - 1]).toBe(femur);
    expect(path.length).toBeLessThanOrEqual(6);
    expect(path.map((p) => atlas.concepts[p].name)).not.toContain("anatomical entity");
  });

  it("finds concepts by FMA id and reports the id", () => {
    const ci = atlas.findById("FMA9611");
    expect(ci).toBeGreaterThanOrEqual(0);
    expect(atlas.fmaId(ci)).toBe("9611");
    expect(atlas.categoryOf(ci)).toBe("bone");
  });

  it("classifies organs like heart, liver, and lung lobes as organ even when vessel branches outnumber parenchyma meshes", () => {
    expect(atlas.categoryOf(atlas.findById("FMA7088"))).toBe("organ"); // heart
    expect(atlas.categoryOf(atlas.findById("FMA7165"))).toBe("organ"); // right side of heart
    expect(atlas.categoryOf(atlas.findById("FMA7166"))).toBe("organ"); // left side of heart
    expect(atlas.categoryOf(atlas.findById("FMA7197"))).toBe("organ"); // liver
    expect(atlas.categoryOf(atlas.findById("FMA13362"))).toBe("organ"); // right lobe of liver
    expect(atlas.categoryOf(atlas.findById("FMA7383"))).toBe("organ"); // middle lobe of lung
    expect(atlas.categoryOf(atlas.findById("FMA45628"))).toBe("vein"); // portal venous system
  });

  it("does not append (left)/(right) or (trái)/(phải) to unpaired structures", () => {
    for (const id of [
      "FMA7246", // pulmonary valve
      "FMA8612", // pulmonary trunk
      "FMA7240", // septal leaflet of tricuspid valve
      "FMA15742", // hepatovenous segment iv
      "FMA7148", // stomach
      "FMA7196", // spleen
      "FMA7202", // gallbladder
      "FMA7206", // duodenum
      "FMA14542", // appendix
      "FMA14818", // appendicular artery
    ]) {
      const ci = atlas.findById(id);
      expect(atlas.displayName(ci), id).not.toMatch(/\((left|right)\)/i);
      expect(atlas.viDisplayName(ci), id).not.toMatch(/\((trái|phải)\)/i);
    }
    // Paired structures still show their side normally.
    expect(atlas.viDisplayName(atlas.findById("FMA7310"))).toBe("Phổi trái");
    expect(atlas.viDisplayName(atlas.findById("FMA7309"))).toBe("Phổi phải");
  });

  it("only quizzes on fully visible, specific structures", () => {
    const all = new Uint8Array(atlas.elements.length).fill(1);
    const pool = atlas.quizPool(all);
    expect(pool.length).toBeGreaterThan(500);
    for (const ci of pool.slice(0, 200)) expect(atlas.concepts[ci].el.length).toBeLessThanOrEqual(4);
    const bonesOnly = Uint8Array.from(atlas.elements, (e) => (e.t === "bone" ? 1 : 0));
    for (const ci of atlas.quizPool(bonesOnly)) expect(atlas.concepts[ci].el.every((e) => atlas.elements[e].t === "bone")).toBe(true);
  });

  it("picks three distinct distractors that are not the answer", () => {
    const pool = atlas.quizPool(new Uint8Array(atlas.elements.length).fill(1));
    const target = pool[10];
    const d = atlas.quizDistractors(target, pool, rng(7));
    expect(d).toHaveLength(3);
    expect(new Set(d).size).toBe(3);
    expect(d).not.toContain(target);
  });
});

describe("helpers", () => {
  it("strips side words for lookups", () => {
    expect(baseName("Left  Femur")).toBe("femur");
    expect(baseName("right lung ( )")).toBe("lung");
  });

  it("varies colours deterministically within a layer", () => {
    expect(hash01("FJ1")).toBe(hash01("FJ1"));
    const c = elementColor(atlas, 0);
    expect(c.every((v) => v >= 0 && v <= 1)).toBe(true);
  });

  it("places section planes inside the body box", () => {
    const b = [-0.3, 0, -0.15, 0.3, 1.7, 0.15];
    expect(sectionPlane("axial", b, 0.5, true)).toEqual([0, 1, 0, -0.85]);
    expect(sectionPlane("sagittal", b, 0, true)).toEqual([-1, 0, 0, -0.3]);
    expect(sectionPlane("coronal", b, 2, false)[3]).toBeCloseTo(-0.15);
  });

  it("shuffles in place without losing items", () => {
    expect(shuffle([1, 2, 3, 4, 5], rng(3)).sort()).toEqual([1, 2, 3, 4, 5]);
  });
});

describe("mirror <-> atlas links", () => {
  it("normalises labels to comparable keys", () => {
    expect(structureKey("Zygomatic bone (cheekbone)")).toBe("zygomatic bone");
    expect(structureKey("Lung (left)")).toBe("lung");
    expect(structureKey("Cervical vertebrae")).toBe("cervical vertebra");
    expect(atlasHref("Femur")).toBe("./atlas.html#q=femur");
  });

  it("finds the mirror's Vietnamese entry for atlas names", () => {
    expect(mirrorEntry("left femur")?.name.vi).toBe("Xương đùi");
    expect(mirrorEntry("heart")).not.toBeNull();
  });

  it("every linked mirror structure opens something in the atlas", () => {
    const labels = [...ATLAS_GROUPS.flatMap((g) => g.labels), HAND_STRUCTURE.name.en].filter((l) => STRUCTURES[l] || l === HAND_STRUCTURE.name.en);
    const broken = labels.filter((l) => {
      const q = atlasQuery(l);
      return q !== null && atlas.search(q, 1).length === 0;
    });
    expect(broken).toEqual([]);
    expect(labels.filter((l) => atlasQuery(l) !== null).length).toBeGreaterThan(50);
  });

  it("structures marked as not in the atlas really are absent", () => {
    for (const l of NOT_IN_ATLAS) expect(atlas.search(structureKey(l), 1)).toEqual([]);
    expect(atlasHref("Coccyx")).toBeNull();
  });

  it("maps BodyParts3D spellings back to the mirror's entries", () => {
    expect(mirrorEntry("intervertebral disk")).not.toBeNull();
    expect(mirrorEntry("left adrenal gland")).not.toBeNull();
  });
});

describe("Vietnamese names and search", () => {
  const top = (q: string): string => atlas.concepts[atlas.search(q, 1)[0]]?.name ?? "";

  it("builds Vietnamese names in Vietnamese word order", () => {
    expect(viName("Left femoral artery").text).toBe("Động mạch đùi trái");
    expect(viName("Head of femur", "bone").text).toBe("Đầu xương đùi");
    expect(viName("Right external oblique", "muscle").text).toBe("Cơ chéo ngoài phải");
    expect(viName("Flexor digitorum profundus", "muscle").text).toBe("Cơ gấp các ngón sâu");
    expect(viName("Molar tooth").text).toBe("Răng hàm");
    expect(viName("Fourth ventricle", "nervous").text).toBe("Não thất thứ tư");
  });

  it("distinguishes thumb (pollicis) and big toe (hallucis) muscles", () => {
    expect(viName("Left flexor pollicis longus", "muscle").text).toBe("Cơ gấp ngón tay cái dài trái");
    expect(viName("Left flexor hallucis longus", "muscle").text).toBe("Cơ gấp ngón chân cái dài trái");
    expect(viName("Extensor pollicis longus", "muscle").text).toBe("Cơ duỗi ngón tay cái dài");
    expect(viName("Extensor hallucis longus", "muscle").text).toBe("Cơ duỗi ngón chân cái dài");
    expect(viName("Extensor pollicis brevis", "muscle").text).toBe("Cơ duỗi ngón tay cái ngắn");
    expect(viName("Extensor hallucis brevis", "muscle").text).toBe("Cơ duỗi ngón chân cái ngắn");
    expect(viName("Oblique head of adductor pollicis", "muscle").text).toBe("Đầu chéo cơ khép ngón tay cái");
    expect(viName("Oblique head of adductor hallucis", "muscle").text).toBe("Đầu chéo cơ khép ngón chân cái");
    expect(viName("Transverse head of adductor pollicis", "muscle").text).toBe("Đầu ngang cơ khép ngón tay cái");
    expect(viName("Transverse head of adductor hallucis", "muscle").text).toBe("Đầu ngang cơ khép ngón chân cái");
  });

  it("distinguishes vitreous body (dịch kính) from lens (thủy tinh thể)", () => {
    expect(viName("Left vitreous body", "organ").text).toBe("Dịch kính trái");
    expect(viName("Right vitreous body", "organ").text).toBe("Dịch kính phải");
    expect(viName("Vitreous body", "organ").text).toBe("Dịch kính");
    expect(viName("Humor of right vitreous body", "organ").text).toBe("Dịch kính phải");
    expect(viName("Humor of left vitreous body", "organ").text).toBe("Dịch kính trái");
    expect(viName("Left lens", "organ").text).toBe("Thủy tinh thể trái");
    expect(viName("Lens", "organ").text).toBe("Thủy tinh thể");
  });

  it("names putamen as bèo sẫm and subthalamic nucleus as nhân dưới đồi thị", () => {
    expect(viName("Putamen", "nervous").text).toBe("Bèo sẫm");
    expect(viName("Left putamen", "nervous").text).toBe("Bèo sẫm trái");
    expect(viName("Right putamen", "nervous").text).toBe("Bèo sẫm phải");
    expect(viName("Left lentiform nucleus", "nervous").text).toBe("Nhân bèo trái");
    expect(viName("Subthalamic nucleus", "nervous").text).toBe("Nhân dưới đồi thị");
    expect(viName("Left subthalamic nucleus", "nervous").text).toBe("Nhân dưới đồi thị trái");
    expect(viName("Right subthalamic nucleus", "nervous").text).toBe("Nhân dưới đồi thị phải");
  });

  it("names appendicular artery and mammillary structures accurately without breaking appendicular skeleton", () => {
    expect(viName("Appendicular artery", "artery").text).toBe("Động mạch ruột thừa");
    expect(viName("Appendicular skeleton", "bone").text).toBe("Bộ xương chi");
    expect(viName("Mammillary body", "nervous").text).toBe("Thể vú");
    expect(viName("Right mammillary artery", "artery").text).toBe("Động mạch thể vú phải");
    expect(viName("Left mammillothalamic tract", "nervous").text).toBe("Bó thể vú đồi thị trái");
    expect(viName("Nipple", "skin").text).toBe("Núm vú");
  });

  it("translates nearly every structure in the bundled atlas", () => {
    const real = atlas.concepts.map((c, i) => [c, i] as const).filter(([c]) => !c.synthetic);
    const full = real.filter(([, i]) => atlas.viComplete[i]).length;
    expect(full / real.length).toBeGreaterThan(0.99);
  });

  it("folds accents so queries work with or without them", () => {
    expect(foldVi("Động mạch đùi")).toBe("dong mach dui");
    expect(top("xương đùi")).toBe(top("xuong dui"));
  });

  it("finds organs by their Vietnamese names", () => {
    expect(top("tim")).toBe("heart");
    expect(top("gan")).toBe("liver");
    expect(top("thận")).toBe("kidney");
    expect(top("não")).toBe("brain");
    expect(top("xương đùi")).toBe("femur");
    expect(top("dong mach chu")).toBe("aorta");
    expect(top("tủy sống")).toBe("spinal cord");
  });

  it("keeps accents apart when they are typed", () => {
    // "cơ" (muscle) must not rank the neck ("cổ") first.
    expect(atlas.categoryOf(atlas.search("cơ", 1)[0])).toBe("muscle");
  });

  it("still finds structures by English name", () => {
    expect(top("heart")).toBe("heart");
    expect(top("femoral artery")).toBe("femoral artery");
    expect(atlas.matchesEnglish(atlas.search("femur", 1)[0], "femur")).toBe(true);
    expect(atlas.matchesEnglish(atlas.search("xương đùi", 1)[0], "xương đùi")).toBe(false);
  });
});

describe("cutting the tree down to a search", () => {
  const vi = (q: string): string[] => atlas.filter(q).map((ci) => atlas.viDisplayName(ci).toLowerCase());

  it("takes accents at their word, however the tone is placed", () => {
    expect(startsExactly("tuyến", "tụy")).toBe(false);
    expect(startsExactly("Tuỵ", "tụy")).toBe(true);
    expect(startsExactly("cổ", "cơ")).toBe(false);
    expect(vi("tụy").length).toBeGreaterThan(3);
    expect(vi("tụy").every((n) => n.includes("tụy"))).toBe(true);
    expect(vi("tuỵ")).toEqual(vi("tụy"));
    expect(atlas.filter("tuy").length).toBeGreaterThan(atlas.filter("tụy").length);
    expect(atlas.filter("pancreas").length).toBeGreaterThan(0);
  });

  it("takes a whole Vietnamese word for that word", () => {
    expect(vi("gan").length).toBeGreaterThan(3);
    expect(vi("gan").some((n) => /gân/.test(n) && !/gan/.test(n))).toBe(false);
    expect(vi("dong mach dui").some((n) => n.includes("động mạch đùi"))).toBe(true);
    expect(atlas.filter("femur").length).toBe(atlas.search("femur", Infinity).length);
  });

  it("knows a way down to every structure, in either tree", () => {
    for (const kind of ["partof", "isa"] as const) {
      for (const ci of atlas.filter("artery")) {
        const path = atlas.treePath(ci, kind);
        expect(path.at(-1)).toBe(ci);
        for (let i = 1; i < path.length; i++) expect(atlas.children(path[i - 1], kind)).toContain(path[i]);
      }
    }
  });

  it("starts at what was asked for, not at the groups above it", () => {
    for (const kind of ["partof", "isa"] as const) {
      for (const q of ["tụy", "tim", "gan", "pancreas", "xương đùi"]) {
        const all = atlas.filter(q);
        const { tops, ways } = atlas.outline(all, q, kind);
        expect(tops[0]).toBe(all[0]);
        expect(tops.every((ci) => all.includes(ci))).toBe(true);
        // Everything found is reached from the top, through branches that are open.
        const seen = new Set<number>();
        const walk = (ci: number): void => {
          if (seen.has(ci)) return;
          seen.add(ci);
          if (ways.has(ci)) atlas.children(ci, kind).forEach(walk);
        };
        tops.forEach(walk);
        expect(all.filter((ci) => !seen.has(ci))).toEqual([]);
      }
    }
  });

  it("says where in a name the words are", () => {
    expect(foundIn("Động mạch tụy lớn", "tụy")).toEqual([[10, 13]]);
    expect(foundIn("Động mạch đùi", "dong mach")).toEqual([[0, 4], [5, 9]]);
    expect(foundIn("Thyrocarotid trunk", "carotid")).toEqual([[5, 12]]);
    expect(foundIn("Tim", "gan")).toEqual([]);
  });
});
