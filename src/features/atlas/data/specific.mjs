// Which name a mesh goes by. BodyParts3D files every mesh under one FMA term and all the terms above
// it, so a mesh can be alone in several: the body of the sternum is the only "body of organ" there is,
// and the patella is all there is of the knee. The atlas index picked any of those; the name a learner
// needs is the most specific one. Plain JavaScript, because tools/build-hra-female.mjs uses it too.

/** Meshes whose terms are not linked to each other in the index; decided by hand from their shape and neighbours. */
/** @type {Record<string, string>} */
const TERM = {
  FJ1252: "FMA59763", // gingiva of upper jaw (FJ1253 is the lower one), not "upper jaw"
  FJ1471M: "FMA40121", // flexor retinaculum of left wrist, as on the right
  FJ1737: "FMA78497", // central canal of spinal cord, not "cavity of neuraxis"
  FJ2418: "FMA7264", // lateral papillary muscle of left ventricle, not "myocardial zone 11"
  FJ2432: "FMA7243", // posterior leaflet of mitral valve, not "myocardial zone 4"
  FJ2762: "FMA46733", // uvular muscle: the only term all the others follow from
  FJ3152: "FMA16586", // hip bones, not "hip"
  FJ3288: "FMA16587",
  FJ3287: "FMA52893", // zygomatic bones, not "cheek"
  FJ6397: "FMA52893",
  FJ3392: "FMA52892",
  FJ6483: "FMA52892",
};

const plain = (name) => name.replace(/\b(left|right)\b/g, " ").replace(/\s+/g, " ").trim();
const centerX = (e) => (e?.b ? (e.b[0] + e.b[3]) / 2 : 0);

/** Left/right pairs whose meshes BodyParts3D 4.3 filed on the opposite side of the body. */
const SWAPPED_SIDES = [
  ["FMA37389", "FMA37388"], // left / right flexor pollicis brevis
  ["FMA46634", "FMA46633"], // left / right middle pharyngeal constrictor
  ["FMA73462", "FMA73461"], // brachium of left / right superior colliculus
  ["FMA4950", "FMA4843"], // left / right ascending lumbar vein
];

/**
 * Fixes BodyParts3D 4.3 side mistakes in place (idempotent; patient left is +x, right is -x):
 * 1. Four paired structures whose left and right meshes were swapped.
 * 2. Seventeen copies of left finger/toe phalanges filed under the matching right phalanges.
 */
export function useRightSides(elements, concepts) {
  let changed = 0;
  const byId = new Map(concepts.map((c, i) => [c.id, i]));
  const byName = new Map(concepts.map((c, i) => [c.name.toLowerCase(), i]));

  for (const [leftId, rightId] of SWAPPED_SIDES) {
    const li = byId.get(leftId);
    const ri = byId.get(rightId);
    if (li === undefined || ri === undefined) continue;
    const lc = concepts[li];
    const rc = concepts[ri];
    if (lc.el.length !== 1 || rc.el.length !== 1) continue;
    const elL = lc.el[0];
    const elR = rc.el[0];
    if (!(centerX(elements[elL]) < 0 && centerX(elements[elR]) > 0)) continue;
    lc.el = [elR];
    rc.el = [elL];
    if (elements[elL].c === li) elements[elL].c = ri;
    if (elements[elR].c === ri) elements[elR].c = li;
    changed += 2;
  }

  for (let rci = 0; rci < concepts.length; rci++) {
    const rc = concepts[rci];
    if (!/\bphalanx of right\b/i.test(rc.name)) continue;
    const strays = rc.el.filter((ei) => centerX(elements[ei]) > 0.05);
    if (!strays.length || !rc.el.some((ei) => centerX(elements[ei]) < -0.05)) continue;
    const lci = byName.get(rc.name.toLowerCase().replace(/\bright\b/, "left"));
    if (lci === undefined) continue;
    for (const sei of strays) {
      for (let ci = 0; ci < concepts.length; ci++) {
        const c = concepts[ci];
        if (!/\bright\b/i.test(c.name) || /\bleft\b/i.test(c.name)) continue;
        const pos = c.el.indexOf(sei);
        if (pos < 0) continue;
        c.el.splice(pos, 1);
        const target = byName.get(c.name.toLowerCase().replace(/\bright\b/, "left"));
        if (target !== undefined && !concepts[target].el.includes(sei)) {
          concepts[target].el.push(sei);
          concepts[target].el.sort((a, b) => a - b);
        }
      }
      if (elements[sei].c === rci) elements[sei].c = lci;
      changed++;
    }
  }

  return changed;
}

/** Points every mesh at its most specific term (in place) and returns how many changed. */
export function useSpecificNames(elements, concepts) {
  const terms = elements.map(() => []);
  concepts.forEach((c, ci) => {
    if (!c.synthetic) for (const e of c.el) terms[e]?.push(ci);
  });
  const above = new Map();
  const ancestors = (ci) => {
    let seen = above.get(ci);
    if (seen) return seen;
    seen = new Set();
    above.set(ci, seen);
    const todo = [ci];
    while (todo.length) {
      const c = concepts[todo.pop()];
      for (const p of [...c.pp, ...c.ip]) if (!seen.has(p)) seen.add(p), todo.push(p);
    }
    return seen;
  };
  let changed = 0;
  elements.forEach((e, i) => {
    const now = concepts[e.c];
    if (!now) return;
    // Only terms that hold exactly the same meshes: anything else is really a different structure.
    const same = terms[i].filter((ci) => concepts[ci].el.length === now.el.length && concepts[ci].el.every((x, k) => x === now.el[k]));
    const pick = () => {
      const byHand = same.find((ci) => concepts[ci].id === TERM[e.k]);
      if (byHand !== undefined) return byHand;
      const lowest = same.filter((ci) => concepts[ci].name !== `trunk of ${now.name}` && !same.some((x) => x !== ci && concepts[x].name !== `trunk of ${now.name}` && ancestors(x).has(ci)));
      if (lowest.length === 1) return lowest[0];
      // The same structure with its side named is better than without; otherwise nothing decides.
      return lowest.find((ci) => ci !== e.c && plain(concepts[ci].name) === now.name) ?? e.c;
    };
    const c = pick();
    if (c !== e.c) (e.c = c), changed++;
  });
  return changed;
}

/**
 * Layers the source got wrong, by the specific name. It sorted meshes by words, so "cerebral" put the
 * arteries of the brain among the nerves and "vertebra" put the discs among the bones.
 */
const LAYERS = [
  [/^(tensor fasciae latae|obturator internus|geniohyoid|aryepiglotticus|uvular muscle)$|interosseous of foot$|interossei of hand$/, "muscle"],
  [/^interosseous membrane|^iliotibial tract$|^linea alba$|\braphe$|^conus elasticus$|^(stylohyoid|lateral thyrohyoid|median thyrohyoid) ligament$/, "ligament"],
  [/^intervertebral dis[ck]\b/, "cartilage"],
  [/^(patella|zygomatic bone)$/, "bone"],
  [/^lens$|^gingiva|^tarsal plate|papillary muscle|\b(leaflet|cusp) of .*valve$|^cavity of ventricle$|^wall of atrium$|biliary tree$|^duct of caudate lobe/, "organ"],
  [/^pubic hair$/, "skin"],
  [/^coronary sinus$/, "vein"],
  [/^(red|lateral preoptic|medial preoptic|suprachiasmatic|supraoptic|periventricular) nucleus$|^anterior commissure$|^brachium of|^interventricular foramen$|^interpeduncular fossa$|^stria terminalis$|^septum of telencephalon$|^olfactory tract$/, "nervous"],
];

/** Puts meshes with a clearly wrong layer in the right one (in place) and returns how many changed. */
export function useRightLayers(elements, concepts, known) {
  let changed = 0;
  for (const e of elements) {
    const name = plain(concepts[e.c]?.name ?? "");
    let t = LAYERS.find(([re]) => re.test(name))?.[1];
    if (!t && e.t === "nervous" && !/\b(nerve|ganglion)\b/.test(name)) {
      if (/\barter(y|ies)\b/.test(name)) t = "artery";
      else if (/\bveins?\b|\bvenous\b/.test(name)) t = "vein";
    }
    if (t && t !== e.t && (!known || t in known)) (e.t = t), changed++;
  }
  return changed;
}
