// Bridges the X-ray mirror's bilingual structure dictionary and atlas names,
// so each app can point at the same structure in the other.
import { STRUCTURES, type StructureInfo } from "@/constants/anatomy";

const PLURALS: Record<string, string> = {
  teeth: "tooth",
  phalanges: "phalanx",
  vertebrae: "vertebra",
  bones: "bone",
  ribs: "rib",
  discs: "disc",
  lobes: "lobe",
  cartilages: "cartilage",
  kidneys: "kidney",
  lungs: "lung",
  muscles: "muscle",
  glands: "gland",
  bronchi: "bronchus",
  // BodyParts3D spells it "disk".
  disk: "disc",
};

/** Mirror labels whose atlas name differs beyond spelling. */
const QUERY_ALIASES: Record<string, string> = {
  "trachea and bronchus": "trachea",
  "intervertebral disc": "intervertebral disk",
};

/**
 * Mirror structures that BodyParts3D 4.3 does not model (the facial expression
 * muscles and the coccyx come from the mirror's own head dataset). Kept explicit
 * so a test can confirm they are still absent.
 */
export const NOT_IN_ATLAS: ReadonlySet<string> = new Set([
  "Frontalis",
  "Temporalis",
  "Orbicularis oculi",
  "Nasalis",
  "Zygomaticus major",
  "Orbicularis oris",
  "Depressor anguli oris",
  "Coccyx",
]);

/** Comparable key: no side words, no parentheses, singular nouns. */
export function structureKey(label: string): string {
  return label
    .toLowerCase()
    .replace(/\([^)]*\)/g, " ")
    .replace(/\b(left|right)\b/g, " ")
    .split(/\s+/)
    .filter(Boolean)
    .map((w) => PLURALS[w] ?? w)
    .join(" ");
}

const sideOf = (name: string): string => /\b(left|right)\b/i.exec(name)?.[1].toLowerCase() ?? "";

let byKey: Map<string, StructureInfo> | null = null;

/**
 * The mirror's bilingual entry for an atlas structure name, if the mirror shows it. An entry written
 * for one side ("Lung (left)") only ever answers for that side.
 */
export function mirrorEntry(atlasName: string): StructureInfo | null {
  if (!byKey) {
    byKey = new Map();
    for (const [label, info] of Object.entries(STRUCTURES)) byKey.set(`${sideOf(label)}|${structureKey(label)}`, info);
  }
  const key = structureKey(atlasName);
  return byKey.get(`${sideOf(atlasName)}|${key}`) ?? byKey.get(`|${key}`) ?? null;
}

/** The mirror's Vietnamese name for an atlas structure, with the side the atlas name gives. */
export function mirrorNameVi(atlasName: string): string {
  const name = mirrorEntry(atlasName)?.name.vi;
  if (!name) return "";
  const side = { left: "trái", right: "phải" }[sideOf(atlasName)];
  return side && !/(trái|phải)/.test(name) ? `${name} ${side}` : name;
}

/** Atlas search text for a mirror label, or null when the atlas has no such structure. */
export function atlasQuery(mirrorLabel: string): string | null {
  if (NOT_IN_ATLAS.has(mirrorLabel)) return null;
  const key = structureKey(mirrorLabel);
  return QUERY_ALIASES[key] ?? key;
}

/** Link from a mirror label to the atlas page opening that structure, or null. */
export function atlasHref(mirrorLabel: string): string | null {
  const q = atlasQuery(mirrorLabel);
  return q === null ? null : `./atlas.html#q=${encodeURIComponent(q)}`;
}
