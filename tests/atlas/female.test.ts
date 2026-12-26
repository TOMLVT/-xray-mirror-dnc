import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { ATLAS_SOURCES, DEFAULT_BY_SEX, sourceById } from "@/features/atlas/data/loader";
import { Atlas, HIDDEN_BY_DEFAULT, type AtlasIndex } from "@/features/atlas/data/model";
import { viName } from "@/features/atlas/data/vi";

const read = (dir: string): AtlasIndex & { buffers: { codec: string } } =>
  JSON.parse(readFileSync(new URL(`../../public/atlas/${dir}/index.json`, import.meta.url), "utf8"));

const female = read("hra-vhf-lite");
const male = read("bp3d43-lite");
const atlas = new Atlas(female);

describe("female atlas (Human Reference Atlas, Visible Human Female)", () => {
  it("is a compact atlas with every HRA mesh and a full hierarchy", () => {
    expect(female.format).toBe("xray-atlas-lite/1");
    expect(female.buffers.codec).toBe("meshopt");
    // 888 HRA meshes, the Denver leg muscles and cartilages, BoneHub bones, the male template.
    expect(atlas.elements.length).toBeGreaterThan(2300);
    expect(female.license).toBe("CC BY 4.0");
    const root = atlas.concepts[female.roots.partof![0]];
    expect(root.name).toBe("female body");
    expect(root.el).toHaveLength(atlas.elements.length);
  });

  it("stands in the same frame as the male atlas: feet on y = 0, centred, about the same height", () => {
    const [x0, y0, z0, x1, y1, z1] = female.bbox;
    expect(y0).toBe(0);
    expect(x0 + x1).toBeCloseTo(0, 3);
    expect(z0 + z1).toBeCloseTo(0, 3);
    expect(y1).toBeGreaterThan(1.55);
    expect(y1).toBeLessThan(male.bbox[4]);
  });

  it("names female structures with FMA or UBERON ids and Vietnamese names", () => {
    for (const q of ["uterus", "left ovary", "vagina", "left mammary gland", "left nipple"]) {
      const ci = atlas.concepts.findIndex((c) => c.name === q);
      expect(ci, q).toBeGreaterThanOrEqual(0);
      expect(atlas.fmaId(ci) ?? atlas.uberonId(ci), q).toBeTruthy();
      expect(viName(q).complete, q).toBe(true);
    }
    expect(atlas.search("tử cung", 1).map((i) => atlas.concepts[i].name)[0]).toMatch(/uterus|uterine/);
    expect(atlas.search("buong trung", 3).some((i) => /ovary/.test(atlas.concepts[i].name))).toBe(true);
    // Names that already include left/right must not repeat "(left)" / "(right)".
    const leftOvary = atlas.concepts.findIndex((c) => c.name === "left ovary");
    expect(atlas.displayName(leftOvary)).toBe("Left ovary");
    expect(atlas.viDisplayName(leftOvary)).toBe("Buồng trứng trái");
  });

  it("keeps the patient's left on +x", () => {
    const box = (name: string): number[] => atlas.elements[atlas.concepts.find((c) => c.name === name)!.el[0]].b;
    expect(box("left ovary")[0]).toBeGreaterThan(0);
    expect(box("right ovary")[3]).toBeLessThan(0);
    expect(box("right middle pharyngeal constrictor")[3]).toBeLessThan(0);
    expect(atlas.concepts.find((c) => c.name === "left middle pharyngeal constrictor")).toBeUndefined();
  });

  it("gives every structure a unique id and hides the placenta at first", () => {
    expect(new Set(atlas.concepts.map((c) => c.id)).size).toBe(atlas.concepts.length);
    expect(atlas.catCount.reproductive).toBeGreaterThan(20);
    expect(atlas.catCount.pregnancy).toBeGreaterThan(0);
    expect(HIDDEN_BY_DEFAULT.has("pregnancy")).toBe(true);
  });
});

describe("female lower limb (Andreassen et al. 2023)", () => {
  const named = (n: string): number => atlas.concepts.findIndex((c) => c.name === n);

  it("adds the hip, thigh and leg muscles and the foot bones on both sides", () => {
    for (const side of ["left", "right"])
      for (const n of ["gluteus maximus", "vastus lateralis", "semitendinosus", "soleus", "tibialis anterior", "calcaneus", "talus"]) {
        const ci = named(`${side} ${n}`);
        expect(ci, `${side} ${n}`).toBeGreaterThanOrEqual(0);
        expect(atlas.concepts[ci].id.startsWith("VHF-")).toBe(true);
        expect(atlas.concepts[ci].from, `${side} ${n}`).toBeUndefined();
      }
    expect(atlas.catCount.muscle).toBeGreaterThan(80);
  });

  it("does not draw a bone twice where the HRA already has it", () => {
    for (const n of ["left femur", "right tibia", "left patella"]) {
      const c = atlas.concepts[named(n)];
      expect(c.el.every((e) => !atlas.elements[e].k.startsWith("DU_")), n).toBe(true);
    }
    expect(atlas.elements.some((e) => /^DU_.*_Bone_(Femur|Tibia|Patella|Pelvis)$/.test(e.k))).toBe(false);
  });

  it("registers the legs onto the HRA skeleton: muscles beside their bones, feet on the ground", () => {
    const box = (n: string): number[] => {
      const els = atlas.concepts[named(n)].el.map((e) => atlas.elements[e].b);
      return [0, 1, 2].map((a) => Math.min(...els.map((b) => b[a]))).concat([0, 1, 2].map((a) => Math.max(...els.map((b) => b[a + 3]))));
    };
    const femur = box("left femur");
    const vastus = box("left vastus lateralis");
    expect(vastus[1]).toBeGreaterThan(femur[1] - 0.05);
    expect(vastus[4]).toBeLessThan(femur[4] + 0.02);
    expect(vastus[3]).toBeGreaterThan(femur[3]); // lateral to the femur, on the patient's left
    const heel = box("left calcaneus");
    expect(heel[1]).toBeLessThan(0.06);
    expect(heel[1]).toBeGreaterThanOrEqual(0);
    expect(female.notes!.some((n) => /Andreassen/.test(n))).toBe(true);
  });
});

describe("female skeleton (BoneHub) and structures adapted from the male atlas", () => {
  const named = (n: string): number => atlas.concepts.findIndex((c) => c.name === n);
  const box = (n: string): number[] => {
    const els = atlas.concepts[named(n)].el.map((e) => atlas.elements[e].b);
    return [0, 1, 2].map((a) => Math.min(...els.map((b) => b[a]))).concat([0, 1, 2].map((a) => Math.max(...els.map((b) => b[a + 3]))));
  };

  it("has the donor's own skull, ribs, shoulder girdles and hand and foot bones", () => {
    const own = ["cranium", "mandible", "sternum", "left first rib", "right twelfth rib", "left clavicle", "right scapula", "left capitate", "right first metacarpal bone", "left first metatarsal bone", "phalanges of right big toe", "navicular bone of left foot"];
    for (const n of own) {
      const ci = named(n);
      expect(ci, n).toBeGreaterThanOrEqual(0);
      expect(atlas.concepts[ci].id.startsWith("VHF-BH-"), n).toBe(true);
      expect(atlas.concepts[ci].from, n).toBeUndefined();
      expect(viName(n, "bone").complete, n).toBe(true);
    }
    expect(female.notes!.some((n) => /BoneHub/.test(n) && /10\.57967\/hf\/10464/.test(n))).toBe(true);
  });

  it("fills in what has no open female model from the male atlas, marked and with its own ids", () => {
    const adapted = atlas.concepts.filter((c) => c.from === "male");
    expect(adapted.length).toBeGreaterThan(800);
    for (const c of adapted) expect(c.id.endsWith("-m"), c.name).toBe(true);
    for (const n of ["left humerus", "right radius", "left deltoid", "right trapezius", "left pectoralis major", "stomach", "left median nerve", "hyoid bone"]) {
      const ci = atlas.concepts.findIndex((c) => (c.name === n || c.name.endsWith(` ${n}`)) && c.from === "male");
      expect(ci, n).toBeGreaterThanOrEqual(0);
    }
    // Male-only organs, and what the female atlas has of its own, are not carried over.
    expect(adapted.some((c) => /prostate|testis|penis/.test(c.name))).toBe(false);
    for (const n of ["heart", "left kidney", "uterus"]) expect(atlas.concepts.filter((c) => c.name === n && c.from === "male"), n).toHaveLength(0);
    expect(female.attribution).toMatch(/BodyParts3D/);
  });

  it("fits adapted bones to the female skeleton: arms held out like the skin, hands beyond the hips", () => {
    const humerus = box("left humerus");
    const scapula = box("left scapula");
    expect(humerus[4]).toBeGreaterThan(scapula[1]); // the head of the humerus reaches the scapula
    expect(humerus[4]).toBeLessThan(scapula[4] + 0.03);
    const hand = box("left capitate");
    const hip = box("left compact bone of ilium");
    expect(hand[0]).toBeGreaterThan(hip[3]); // A-pose: the hand is lateral to the pelvis
  });
});

describe("atlas sources by sex", () => {
  it("bundles one atlas for each sex", () => {
    expect(sourceById(DEFAULT_BY_SEX.male)?.sex).toBe("male");
    expect(sourceById(DEFAULT_BY_SEX.female)?.sex).toBe("female");
    expect(sourceById(DEFAULT_BY_SEX.female)?.local).toBe(true);
    for (const s of ATLAS_SOURCES) expect(["male", "female"]).toContain(s.sex);
  });
});
