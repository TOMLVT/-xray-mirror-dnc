// Structures the open female data lacks, adapted from the male BodyParts3D atlas (DBCLS, CC BY 4.0).
//
// No open dataset has the upper-limb, trunk, head and neck muscles, peripheral nerves or limb
// vessels of a woman. Those structures follow the skeleton closely, so they are carried over from
// the male atlas: every male bone that has a female counterpart (HRA, BoneHub and Denver bones of
// the Visible Human Female) gets its own similarity transform, fitted by ICP; soft tissue is then
// moved by blending the transforms of the bones nearest to it (bone-driven warp, weights from the
// distance to each bone, interpolated on a 1 cm grid so the deformation is smooth).
//
// Everything carried over is named as in the male atlas and flagged as adapted: it shows where a
// structure runs relative to the female skeleton, not the donor's own soft tissue.
import { KDTree } from "./kdtree.mjs";
import { icpMulti } from "./vhf-bonehub.mjs";
import { useRightSides, useSpecificNames } from "../../src/features/atlas/data/specific.mjs";
import {
  IDENTITY, centroid, compose, concat, cross, dot, fitSimilarity, normalize, principalAxes, rotationBetween, sub, subsample, transform,
} from "./geom.mjs";

const ORD = ["first", "second", "third", "fourth", "fifth", "sixth", "seventh", "eighth", "ninth", "tenth", "eleventh", "twelfth"];
const ordinal = (w) => ORD.indexOf(w) + 1;
const FINGER = { thumb: 1, "index finger": 2, "middle finger": 3, "ring finger": 4, "little finger": 5 };
const TOE = { "big toe": 1, "second toe": 2, "third toe": 3, "fourth toe": 4, "little toe": 5 };
const SKULL = /^(frontal bone|occipital bone|sphenoid bone|ethmoid|perpendicular plate of ethmoid|vomer|(left|right) (parietal|temporal|nasal|lacrimal|palatine) bone|(left|right) maxilla|(left|right) inferior nasal concha)$/;

/** Canonical bone key of a male bone name, shared with the female targets; null if it drives nothing. */
export function maleBoneKey(name) {
  const side = /\b(left|right)\b/.exec(name)?.[1];
  const S = side ? (side === "left" ? " L" : " R") : "";
  let m;
  if (name === "atlas") return "C1";
  if (name === "axis") return "C2";
  if ((m = /^(\w+) cervical vertebra$/.exec(name))) return `C${ordinal(m[1])}`;
  if ((m = /^(\w+) thoracic vertebra$/.exec(name))) return `T${ordinal(m[1])}`;
  if ((m = /^(\w+) lumbar vertebra$/.exec(name))) return `L${ordinal(m[1])}`;
  if (name === "sacrum") return "sacrum";
  if (/^(left|right) hip$|^bony part of (left|right) hip bone$/.test(name)) return `hip${S}`;
  if ((m = /^(left|right) (femur|tibia|fibula|patella|clavicle|scapula|humerus|radius|ulna|calcaneus|talus)$/.exec(name))) return `${m[2]}${S}`;
  if ((m = /^(left|right) (scaphoid|lunate|triquetral|pisiform|trapezium|trapezoid|capitate|hamate)$/.exec(name))) return `${m[2]}${S}`;
  if ((m = /^(left|right) (\w+) metacarpal bone$/.exec(name))) return `metacarpal${ordinal(m[2])}${S}`;
  if ((m = /^(left|right) (\w+) metatarsal bone$/.exec(name))) return `metatarsal${ordinal(m[2])}${S}`;
  if ((m = /^(left|right) (\w+) rib$/.exec(name))) return `rib${ordinal(m[2])}${S}`;
  if ((m = /^(left|right) (medial|intermediate|lateral) cuneiform bone$/.exec(name))) return `${m[2]}-cuneiform${S}`;
  if ((m = /^(left|right) cuboid bone$/.exec(name))) return `cuboid${S}`;
  if (/^navicular bone of (left|right) foot$/.test(name)) return `navicular${S}`;
  if ((m = /phalanx of (left|right) (thumb|index finger|middle finger|ring finger|little finger)$/.exec(name))) return `finger${FINGER[m[2]]}${S}`;
  if ((m = /phalanx of (left|right) (big toe|second toe|third toe|fourth toe|little toe)$/.exec(name))) return `toe${TOE[m[2]]}${S}`;
  if (/^(manubrium|body of organ|xiphoid process)$/.test(name)) return "sternum";
  if (SKULL.test(name) || /^(left|right) upper .*tooth$/.test(name)) return "cranium";
  if (name === "mandible" || /^(left|right) lower .*tooth$/.test(name)) return "mandible";
  return null;
}

/** Region of a bone key, for grouping what is carried over. */
export function regionOf(key) {
  const side = / L$/.test(key) ? "left" : / R$/.test(key) ? "right" : null;
  if (/^(cranium|mandible|C\d)/.test(key)) return "head and neck";
  if (/^(T\d|L\d|sacrum|rib|sternum|hip)/.test(key)) return "trunk";
  if (/^(clavicle|scapula|humerus|radius|ulna|scaphoid|lunate|triquetral|pisiform|trapezium|trapezoid|capitate|hamate|metacarpal|finger)/.test(key)) return `${side} upper limb`;
  return `${side} lower limb`;
}

// ---------------- what to carry over ----------------
const MALE_ONLY = /penis|penile|testi|scrot|prostat|seminal|deferent|epididym|sperm|cremaster|ejaculat|bulbourethral|urethra|cavernous|glans|bulbospongiosus|ischiocavernosus|transverse perineal|perine|sphincter urethrae|mons pubis/;
// Vessels of the viscera follow organs, not bones; the female organs have their own (HRA) vessels.
const VISCERAL = /hepatovenous|cecal|caecal|hepatic|gastric|splenic|lienal|renal|mesenteric|colic|rectal|sigmoid|pancrea|cystic|portal|pulmonary|coronary|cardiac|bronchial|ileal|jejunal|appendicular|duoden|gastro|ileocolic|vesical|umbilical|lobar|segmental|lingular|caudate|atri(um|al)|ventric|heart|aort|vena cava|pudendal|celiac|coeliac|esophag|of liver|of lung|of kidney|of stomach|retinal|ciliary|thymic|biliary|hepatic|interlobular|arcuate|myocard|valve|cusp|chorda|papillary|sinus of|azygos|hemiazygos|uterine|ovarian/;
const CNS = /gyrus|cortex|lobule|nucleus|ventricle|corpus|commissure|fornix|thalam|hypothal|colliculus|cerebell|cerebral (crus|peduncle|aqueduct)|capsule|pons|medulla oblongata|brainstem|amygdala|hippocamp|insula|cuneus|habenula|lamina terminalis|mammillary|geniculate|pallidus|putamen|caudate|claustrum|choroid plexus|tract|lemniscus|neuraxis|archicortex|spinal cord|dura mater|falx|tentorium|arachnoid|pia mater|optic nerve|optic chiasm|olfactory|retina|tuber cinereum|infundibulum|pineal|septum pellucidum|stria|gyri|sulcus|operculum|precuneus|uncus|tegmentum|substantia|pyramid|olive|red nucleus|interpeduncular|cingul|preoptic|periventricular|mammillothalamic|suprachiasmatic|supraoptic|arcuate nucleus|area postrema/;
// Organs of the head and neck, and the few viscera the HRA female model has no model of.
const HEAD_ORGANS = /^(left |right )?(stomach|esophagus|adrenal gland|pituitary gland|tongue|sublingual gland|submandibular gland|lip|cheek|external ear|eyebrow|lacrimal gland|lacrimal sac|lacrimal canaliculus|lacrimal lake|nasolacrimal duct|uvula|gingiva of (upper|lower) jaw|pharyngeal raphe|pterygomandibular raphe|common tendinous ring|(inferior|superior) parathyroid gland|upper eyelid|lower eyelid)$/;
const KEEP_BONE = /^((proximal|middle|distal) phalanx of (left|right) (thumb|index finger|middle finger|ring finger|little finger)|hyoid bone|(left|right) (humerus|radius|ulna)|sesamoid bone of (left|right) foot|interosseous membrane of (left|right) (forearm|leg)|(left|right) iliotibial tract|.*intervertebral symphysis|tarsal plate of (left|right) (upper|lower) eyelid)$/;
const BONE_AS_MUSCLE = /interosse(ous|i) of|interossei of|geniohyoid|obturator internus/;

/**
 * Decides, from the male name and layer, whether and as what a male mesh is carried over.
 * Returns the female layer ("muscle", "nervous", "artery", ...) or null.
 */
export function carryOver(name, t) {
  const base = name.replace(/^(left|right) /, "");
  if (MALE_ONLY.test(name)) return null;
  if (t === "skin") return null;
  if (t === "bone") {
    if (BONE_AS_MUSCLE.test(name) && !/membrane/.test(name)) return "muscle";
    if (/intervertebral symphysis/.test(name)) return "cartilage";
    if (/iliotibial tract/.test(name)) return "ligament";
    return KEEP_BONE.test(name) ? "bone" : null;
  }
  if (t === "organ") return name === "linea alba" ? "ligament" : HEAD_ORGANS.test(name) ? "organ" : null;
  if (t === "nervous") {
    if (CNS.test(name)) return null;
    if (/arter/.test(name)) return VISCERAL.test(name) ? null : "artery";
    if (/vein|venous|sinus|pterygoid plexus/.test(name)) return VISCERAL.test(name) ? null : "vein";
    if (/nerve|plexus|ganglion|ansa|cauda equina|ramus|rami|cord of .*plexus|trunk of/.test(name)) return "nervous";
    return null;
  }
  if (t === "artery" || t === "vein") return VISCERAL.test(name) ? null : t;
  // Smooth muscle of the gut and heart muscle belong to organs the female atlas has its own of.
  if (t === "muscle" && /taenia|papillary|of ventricle|trabecula/.test(name)) return null;
  if (t === "muscle" || t === "cartilage" || t === "ligament" || t === "fascia") {
    if (/^(epiglottis|trachea)/.test(base)) return null;
    return t === "fascia" ? "ligament" : t;
  }
  return null;
}

/**
 * Male elements worth reading: BodyParts3D lists some meshes twice (an FJ6xxx copy of an FJ3xxx
 * mesh) and some copies carry the other side's name. Keeps the first mesh of each bounding box and
 * drops meshes whose left/right name contradicts where they lie (patient's left is +x).
 */
export function usableMaleElements(index) {
  const keep = new Set();
  const seen = new Set();
  index.elements.forEach((e, i) => {
    if (e.m) return;
    const sig = e.b.join(",");
    if (seen.has(sig)) return;
    const side = /\b(left|right)\b/.exec(index.concepts[e.c].name)?.[1];
    const cx = (e.b[0] + e.b[3]) / 2;
    if (side && Math.abs(cx) > 0.01 && (cx > 0) !== (side === "left")) return;
    seen.add(sig);
    keep.add(i);
  });
  return keep;
}

// ---------------- fitting the male skeleton onto the female one ----------------
const LONG = /^(femur|tibia|fibula|humerus|radius|ulna|clavicle|metacarpal|metatarsal|rib)/;
const PARTIAL = /^(humerus|radius|ulna) /; // the BoneHub elbow region is missing (see its README)
const HAND = /^(scaphoid|lunate|triquetral|pisiform|trapezium|trapezoid|capitate|hamate|metacarpal\d|finger\d) [LR]$/;

/**
 * male: { index, mesh } from readLiteAtlas; targets: Map key -> female positions (HRA frame).
 * Returns { fits: Map key -> { T, rms, src } , elementsOf: Map key -> male element ids }.
 */
export function fitMaleSkeleton(male, targets, log = () => {}) {
  const { index, mesh } = male;
  const cs = index.concepts;
  const elementsOf = new Map();
  const usable = usableMaleElements(index);
  index.elements.forEach((e, i) => {
    if (!usable.has(i)) return;
    const key = maleBoneKey(cs[e.c].name);
    if (!key) return;
    if (!elementsOf.has(key)) elementsOf.set(key, []);
    elementsOf.get(key).push(i);
  });
  const src = new Map([...elementsOf].map(([k, els]) => [k, concat(els.map((e) => mesh(e).pos))]));
  const keys = [...src.keys()].filter((k) => targets.has(k));
  const missing = [...src.keys()].filter((k) => !targets.has(k));
  if (missing.length) log(`male bones without a female counterpart (moved with their neighbours): ${missing.join(", ")}`);

  // 1. Whole trunk.
  const trunkKeys = keys.filter((k) => /^(T\d+|L[1-5]|sacrum|hip [LR])$/.test(k));
  const a = concat(trunkKeys.map((k) => src.get(k))), b = concat(trunkKeys.map((k) => targets.get(k)));
  const ca = centroid(a), cb = centroid(b);
  const init = { s: 1, R: IDENTITY.R, t: sub(cb, ca) };
  const g = icpMulti(trunkKeys.map((k) => [transform(src.get(k), init), targets.get(k)]), { iterations: 60, symmetric: true });
  const trunk = compose(g.transform, init);
  log(`male -> female trunk: scale ${trunk.s.toFixed(4)}, RMS ${(g.rms * 1000).toFixed(1)} mm`);

  // 2. Each hand as a whole, started from matching principal frames (the arms are posed differently).
  const handInit = {};
  for (const S of [" L", " R"]) {
    const hk = keys.filter((k) => HAND.test(k) && k.endsWith(S));
    if (!hk.length) continue;
    const ms = concat(hk.map((k) => transform(src.get(k), trunk)));
    const fs_ = concat(hk.map((k) => targets.get(k)));
    const frame = (pts, side) => {
      const wrist = centroid(concat(["lunate", "scaphoid"].map((c) => side(`${c}${S}`))));
      const tipC = centroid(side(`finger3${S}`));
      const along = normalize(sub(tipC, wrist));
      const thumbward = sub(centroid(side(`metacarpal1${S}`)), centroid(side(`metacarpal5${S}`)));
      const across = normalize(sub(thumbward, along.map((v) => v * dot(thumbward, along))));
      return { o: centroid(pts), X: along, Y: across, Z: cross(along, across) };
    };
    const F1 = frame(ms, (k) => transform(src.get(k), trunk));
    const F2 = frame(fs_, (k) => targets.get(k));
    // R maps F1 axes onto F2 axes.
    const R = [0, 1, 2].map((r) => [0, 1, 2].map((c) => F2.X[r] * F1.X[c] + F2.Y[r] * F1.Y[c] + F2.Z[r] * F1.Z[c]));
    const Rt = { s: 1, R, t: [0, 1, 2].map((r) => F2.o[r] - (R[r][0] * F1.o[0] + R[r][1] * F1.o[1] + R[r][2] * F1.o[2])) };
    const start = compose(Rt, trunk);
    const r = icpMulti(hk.map((k) => [transform(src.get(k), start), targets.get(k)]), { iterations: 60, symmetric: true });
    handInit[S] = compose(r.transform, start);
    log(`male -> female${S === " L" ? " left" : " right"} hand: RMS ${(r.rms * 1000).toFixed(1)} mm`);
  }

  // 3. Each bone on its own.
  const fits = new Map();
  for (const k of keys) {
    const S = / [LR]$/.exec(k)?.[0];
    let start = HAND.test(k) && handInit[S] ? handInit[S] : trunk;
    const m0 = transform(src.get(k), start);
    const tgt = targets.get(k);
    // Long bones: line up the long axes first (signs chosen to agree), then centroids.
    if (LONG.test(k)) {
      const pa = principalAxes(m0), pb = principalAxes(tgt);
      let ax = pb.axes[0];
      if (dot(ax, pa.axes[0]) < 0) ax = ax.map((v) => -v);
      start = compose(rotationBetween(pa.axes[0], ax, pa.center), start);
    }
    const m1 = transform(src.get(k), start);
    const shift = sub(centroid(tgt), centroid(m1));
    start = compose({ s: 1, R: IDENTITY.R, t: shift }, start);
    const r = PARTIAL.test(k)
      ? icpReverse(transform(src.get(k), start), tgt)
      : icpMulti([[transform(src.get(k), start), tgt]], { iterations: 60, trim: 0.85, symmetric: true });
    const T = compose(r.transform, start);
    fits.set(k, { T, rms: r.rms });
  }
  const bad = [...fits].filter(([, f]) => f.rms > 0.006).map(([k, f]) => `${k} ${(f.rms * 1000).toFixed(1)}`);
  log(`male bones fitted: ${fits.size}; RMS median ${median([...fits.values()].map((f) => f.rms * 1000)).toFixed(1)} mm${bad.length ? `; above 6 mm: ${bad.join(", ")}` : ""}`);
  return { fits, elementsOf, trunk, src };
}

const median = (a) => a.slice().sort((x, y) => x - y)[a.length >> 1];

/** ICP that matches every target point to the moved model, so a complete bone fits a partial one. */
function icpReverse(model, target, { iterations = 60, trim = 0.9, samples = 3000 } = {}) {
  const M = subsample(model, samples * 2);
  const D = subsample(target, samples);
  let X = IDENTITY;
  let rms = Infinity;
  for (let it = 0; it < iterations; it++) {
    const moved = transform(M, X);
    const tree = new KDTree(moved);
    const pairs = [];
    for (let i = 0; i < D.length; i += 3) {
      const [j, d] = tree.nearest(D[i], D[i + 1], D[i + 2]);
      pairs.push([j, i, d]);
    }
    pairs.sort((x, y) => x[2] - y[2]);
    const keep = pairs.slice(0, Math.floor(pairs.length * trim));
    const A = new Float32Array(keep.length * 3), B = new Float32Array(keep.length * 3);
    let sum = 0;
    keep.forEach(([j, i, d], k) => {
      for (let a = 0; a < 3; a++) (A[k * 3 + a] = moved[j * 3 + a]), (B[k * 3 + a] = D[i + a]);
      sum += d;
    });
    rms = Math.sqrt(sum / keep.length);
    // Rigid only: the missing elbow would otherwise let the scale drift.
    const step = rigidFit(A, B);
    X = compose(step, X);
    if (Math.hypot(...step.t) < 1e-8) break;
  }
  return { transform: X, rms };
}

function rigidFit(A, B) {
  const s = fitSimilarity(A, B);
  const ca = centroid(A), cb = centroid(B);
  const Rc = [0, 1, 2].map((r) => s.R[r][0] * ca[0] + s.R[r][1] * ca[1] + s.R[r][2] * ca[2]);
  return { s: 1, R: s.R, t: [0, 1, 2].map((r) => cb[r] - Rc[r]) };
}

// ---------------- moving soft tissue with the bones ----------------
/**
 * Bone-driven warp from the male frame to the female one.
 * drivers: [{ key, pos (male frame), T }]. Returns warp(pos, nor) -> { pos, nor, region weights }.
 */
export function makeWarp(drivers, { sigma = 0.015, cell = 0.01 } = {}) {
  const trees = drivers.map((d) => new KDTree(subsample(d.pos, 6000)));
  const boxes = drivers.map((d) => {
    const b = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity];
    for (let i = 0; i < d.pos.length; i += 3) for (let a = 0; a < 3; a++) (b[a] = Math.min(b[a], d.pos[i + a])), (b[a + 3] = Math.max(b[a + 3], d.pos[i + a]));
    return b;
  });
  const all = [];
  const label = [];
  drivers.forEach((d, bi) => {
    const s = subsample(d.pos, 600);
    for (let i = 0; i < s.length; i += 3) all.push(s[i], s[i + 1], s[i + 2]), label.push(bi);
  });
  const coarse = new KDTree(Float32Array.from(all));
  const boxDist = (b, x, y, z) => Math.hypot(Math.max(b[0] - x, 0, x - b[3]), Math.max(b[1] - y, 0, y - b[4]), Math.max(b[2] - z, 0, z - b[5]));
  const caches = new Map();
  let cache = null;
  let skip = null;
  const nodeWeights = (ix, iy, iz) => {
    const key = `${ix},${iy},${iz}`;
    let w = cache.get(key);
    if (w) return w;
    const x = ix * cell, y = iy * cell, z = iz * cell;
    const [, d2c] = coarse.nearest(x, y, z);
    const reach = Math.sqrt(d2c) + 4 * sigma + 0.01;
    const cand = [];
    let dmin = Infinity;
    drivers.forEach((_, bi) => {
      if (skip?.has(bi)) return;
      if (boxDist(boxes[bi], x, y, z) > reach) return;
      const d = Math.sqrt(trees[bi].nearest(x, y, z)[1]);
      cand.push([bi, d]);
      if (d < dmin) dmin = d;
    });
    if (!cand.length)
      // Every bone within reach was excluded: fall back to the nearest of the others.
      drivers.forEach((_, bi) => {
        if (skip?.has(bi)) return;
        const d = Math.sqrt(trees[bi].nearest(x, y, z)[1]);
        cand.push([bi, d]);
        if (d < dmin) dmin = d;
      });
    let ws = cand.map(([bi, d]) => [bi, Math.exp(-(((d - dmin) / sigma) ** 2))]).filter(([, v]) => v > 1e-3);
    ws.sort((p, q) => q[1] - p[1]);
    ws = ws.slice(0, 6);
    const tot = ws.reduce((s, [, v]) => s + v, 0);
    w = ws.map(([bi, v]) => [bi, v / tot]);
    cache.set(key, w);
    return w;
  };
  /** exclude: optional set of driver indices that must not move these points. */
  return (pos, nor, exclude = null) => {
    const ck = exclude ? [...exclude].sort((a, b) => a - b).join(",") : "";
    if (!caches.has(ck)) caches.set(ck, new Map());
    cache = caches.get(ck);
    skip = exclude;
    const out = new Float32Array(pos.length);
    const outN = new Float32Array(nor.length);
    const region = new Float64Array(drivers.length);
    for (let i = 0; i < pos.length; i += 3) {
      const fx = pos[i] / cell, fy = pos[i + 1] / cell, fz = pos[i + 2] / cell;
      const x0 = Math.floor(fx), y0 = Math.floor(fy), z0 = Math.floor(fz);
      const tx = fx - x0, ty = fy - y0, tz = fz - z0;
      const acc = new Map();
      for (let c = 0; c < 8; c++) {
        const dx = c & 1, dy = (c >> 1) & 1, dz = (c >> 2) & 1;
        const tw = (dx ? tx : 1 - tx) * (dy ? ty : 1 - ty) * (dz ? tz : 1 - tz);
        if (tw === 0) continue;
        for (const [bi, v] of nodeWeights(x0 + dx, y0 + dy, z0 + dz)) acc.set(bi, (acc.get(bi) ?? 0) + tw * v);
      }
      const p = [pos[i], pos[i + 1], pos[i + 2]], n = [nor[i], nor[i + 1], nor[i + 2]];
      const q = [0, 0, 0], m = [0, 0, 0];
      for (const [bi, v] of acc) {
        const T = drivers[bi].T;
        region[bi] += v;
        for (let a = 0; a < 3; a++) {
          q[a] += v * (T.s * (T.R[a][0] * p[0] + T.R[a][1] * p[1] + T.R[a][2] * p[2]) + T.t[a]);
          m[a] += v * (T.R[a][0] * n[0] + T.R[a][1] * n[1] + T.R[a][2] * n[2]);
        }
      }
      const len = Math.hypot(...m) || 1;
      for (let a = 0; a < 3; a++) (out[i + a] = q[a]), (outN[i + a] = m[a] / len);
    }
    return { pos: out, nor: outN, region };
  };
}

// ---------------- choosing and moving what is carried over ----------------
const TOL = { muscle: 0.005, organ: 0.005, bone: 0.004, cartilage: 0.003, ligament: 0.003, artery: 0.003, vein: 0.003, nervous: 0.003 };
const CLASS = { artery: "vessel", vein: "vessel" };

/**
 * Carries the male soft tissue (and the few bones the female sets lack) onto the female skeleton.
 * fit: fitMaleSkeleton() result with final (posed) transforms; female: [{ cat, name, pos }] of the
 * female structures already in the atlas. A male structure is left out when the female atlas has
 * one of the same name and layer, or when 40 % of it lies on female geometry of the same kind.
 */
export function adaptMale(male, fit, female, log = () => {}, { trunk = null, skin = null } = {}) {
  const { index, mesh } = male;
  const cs = index.concepts;
  const usable = usableMaleElements(index);
  const drivers = [...fit.fits].map(([key, f]) => ({ key, pos: fit.src.get(key), T: f.T }));
  const warp = makeWarp(drivers);
  const armDrivers = new Set(drivers.map((d, i) => (/^(humerus|radius|ulna|scaphoid|lunate|triquetral|pisiform|trapezium|trapezoid|capitate|hamate|metacarpal|finger)/.test(d.key) ? i : -1)).filter((i) => i >= 0));
  // Between the ribs and the pelvis no bone holds the body wall: widen it to the female skin there.
  let fixTrunk = null;
  if (trunk) {
    const skinEl = [...usable].find((i) => index.elements[i].t === "skin" && cs[index.elements[i].c].name === "skin");
    const ms = mesh(skinEl);
    fixTrunk = makeTrunkFix(warp(ms.pos, ms.nor).pos, trunk, log);
  }
  // Nothing carried over may stick out of the female skin.
  const inside = skin ? makeKeepInside(skin) : null;
  let pushed = 0;
  const keepInside = inside
    ? (pos, onTrunk) => {
        const r = inside(pos, onTrunk);
        pushed += r.moved;
        return r.pos;
      }
    : null;
  let refined = 0;
  const skinTree = skin ? new KDTree(skin.pos) : null;
  const skinInside = skin?.idx ? makeInsideTest(skin.pos, skin.idx) : null;
  const nearSkin = (x, y, z) => skinTree.nearest(x, y, z, 0.025 * 0.025)[0] >= 0 || (skinInside && !skinInside(x, y, z));
  const femaleNames = new Set(female.map((f) => `${CLASS[f.cat] ?? f.cat}|${f.name}`));
  const byClass = new Map();
  for (const f of female) {
    const c = CLASS[f.cat] ?? f.cat;
    if (!byClass.has(c)) byClass.set(c, []);
    byClass.get(c).push(subsample(f.pos, 20000));
  }
  const trees = new Map([...byClass].map(([c, arrs]) => [c, new KDTree(concat(arrs))]));
  const out = [];
  const dropped = { name: 0, overlap: 0 };
  // What is carried over is decided by the names above; it is published under its most specific one.
  const named = index.elements.map((e) => ({ ...e }));
  useRightSides(named, cs);
  useSpecificNames(named, cs);
  let moved = 0;
  for (const i of usable) {
    const e = index.elements[i];
    const name = cs[e.c].name;
    const cat = carryOver(name, e.t);
    if (!cat) continue;
    const cls = CLASS[cat] ?? cat;
    if (femaleNames.has(`${cls}|${name}`)) {
      dropped.name++;
      continue;
    }
    const m = mesh(i);
    const key = maleBoneKey(name);
    let pos, nor, region;
    if (key && fit.fits.has(key)) {
      // A bone with its own fit (humerus, radius, ulna, finger phalanges) moves rigidly with it.
      const T = fit.fits.get(key).T;
      pos = transform(m.pos, T);
      nor = transform(m.nor, { s: 1, R: T.R, t: [0, 0, 0] });
      region = regionOf(key);
    } else {
      let w = warp(m.pos, m.nor);
      const score = new Map();
      w.region.forEach((v, bi) => v && score.set(regionOf(drivers[bi].key), (score.get(regionOf(drivers[bi].key)) ?? 0) + v));
      region = [...score].sort((a, b) => b[1] - a[1])[0][0];
      // The male arms hang against the trunk, the female ones are held out: tissue of the trunk,
      // head and neck must not follow the arm bones, or the body wall would be drawn out with them.
      if (region === "trunk" || region === "head and neck") w = warp(m.pos, m.nor, armDrivers);
      pos = w.pos;
      nor = w.nor;
    }
    if (fixTrunk && region === "trunk") pos = fixTrunk(pos);
    let idx = m.idx;
    if (keepInside) {
      // Long triangles near the skin can bridge a fold (the armpit) with every corner inside:
      // split them first, so the new corners can be moved in too.
      // Twice: moving corners in can leave a new edge bridging the fold.
      let wasRefined = false;
      for (let pass = 0; pass < 2; pass++) {
        const r = refineNear(pos, nor, idx, nearSkin, 0.012);
        if (r.idx !== idx) (pos = r.pos), (nor = r.nor), (idx = r.idx), (wasRefined = true);
        pos = keepInside(pos, region === "trunk" || region === "head and neck");
      }
      if (wasRefined) refined++;
    }
    moved += pos.length / 3;
    const tree = trees.get(cls);
    if (tree) {
      const tol2 = TOL[cat] ** 2;
      const pts = subsample(pos, 400);
      let on = 0;
      for (let j = 0; j < pts.length; j += 3) if (tree.nearest(pts[j], pts[j + 1], pts[j + 2], tol2)[0] >= 0) on++;
      if (on / (pts.length / 3) > 0.4) {
        dropped.overlap++;
        continue;
      }
    }
    const concept = cs[named[i].c];
    out.push({ k: e.k, concept, name: concept.name, cat, region, pos, nor, idx });
  }
  if (skin) log(`male template: ${pushed.toLocaleString()} vertices moved back inside the female skin (${refined} meshes refined near it)`);
  for (const o of out) if (o.pos.some(Number.isNaN)) throw new Error(`male template: ${o.name} has invalid positions`);
  log(`male template: ${out.length} meshes carried over (${moved.toLocaleString()} vertices moved); left out ${dropped.name} already named in the female atlas and ${dropped.overlap} lying on female structures`);
  return out;
}

/**
 * Radial correction of the abdominal wall. In horizontal slices between y0 (lower) and y1 (upper),
 * the distance from the spine to the skin is measured in 10° sectors for the warped male skin and
 * the female skin; soft tissue in front of the spine is pushed out (or in) by the ratio, smoothly
 * faded out at both ends and towards the sides and back, where bones still hold it.
 * trunk: { skin: female skin positions, spine: [[x, y, z] centres of the vertebrae], y0, y1 }.
 */
export function makeTrunkFix(maleSkin, { skin, spine, y0, y1 }, log = () => {}) {
  const sp = spine.slice().sort((a, b) => a[1] - b[1]);
  const centre = (y) => {
    if (y <= sp[0][1]) return sp[0];
    for (let i = 1; i < sp.length; i++) if (y <= sp[i][1]) {
      const t = (y - sp[i - 1][1]) / (sp[i][1] - sp[i - 1][1]);
      return [0, 1, 2].map((a) => sp[i - 1][a] + t * (sp[i][a] - sp[i - 1][a]));
    }
    return sp[sp.length - 1];
  };
  const H = 0.02, NA = 36;
  const nh = Math.ceil((y1 - y0) / H) + 1;
  const reach = (pts) => {
    const R = Array.from({ length: nh }, () => new Float64Array(NA));
    for (let i = 0; i < pts.length; i += 3) {
      const y = pts[i + 1];
      if (y < y0 - H || y > y1 + H) continue;
      const h = Math.round((y - y0) / H);
      if (h < 0 || h >= nh) continue;
      const c = centre(y);
      const dx = pts[i] - c[0], dz = pts[i + 2] - c[2];
      if (Math.abs(dx) > 0.24) continue; // arms
      const a = (((Math.atan2(dx, dz) / (2 * Math.PI)) * NA) % NA + NA) % NA;
      const k = Math.floor(a);
      R[h][k] = Math.max(R[h][k], Math.hypot(dx, dz));
    }
    return R;
  };
  const Rf = reach(skin), Rm = reach(maleSkin);
  // ratio per (slice, sector), front half only, smoothed over neighbours
  const K = Array.from({ length: nh }, () => new Float64Array(NA).fill(1));
  for (let h = 0; h < nh; h++)
    for (let k = 0; k < NA; k++) {
      let num = 0, den = 0;
      for (let dh = -1; dh <= 1; dh++)
        for (let dk = -1; dk <= 1; dk++) {
          const hh = h + dh, kk = (k + dk + NA) % NA;
          if (hh < 0 || hh >= nh || !Rf[hh][kk] || !Rm[hh][kk]) continue;
          num += Rf[hh][kk];
          den += Rm[hh][kk];
        }
      if (den) K[h][k] = Math.max(0.85, Math.min(1.8, num / den));
    }
  let maxK = 1;
  for (const row of K) for (let k = 0; k < NA; k++) if (Math.abs(k - NA / 2) > NA / 4 + 1) maxK = Math.max(maxK, row[k]);
  log(`abdominal wall widened to the female skin by up to ${Math.round((maxK - 1) * 100)}% between y ${y0.toFixed(3)} and ${y1.toFixed(3)} m`);
  const smooth = (a, b, x) => {
    const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
    return t * t * (3 - 2 * t);
  };
  return (pos) => {
    const out = Float32Array.from(pos);
    for (let i = 0; i < pos.length; i += 3) {
      const y = pos[i + 1];
      const fade = smooth(y0 - 0.04, y0 + 0.02, y) * (1 - smooth(y1 - 0.02, y1 + 0.04, y));
      if (fade <= 0) continue;
      const c = centre(y);
      const dx = pos[i] - c[0], dz = pos[i + 2] - c[2];
      const ang = Math.atan2(dx, dz); // 0 = straight ahead
      const front = 1 - smooth(Math.PI * 0.35, Math.PI * 0.6, Math.abs(ang));
      if (front <= 0) continue;
      const hf = Math.max(0, Math.min(nh - 1.001, (y - y0) / H));
      const h0 = Math.floor(hf), th = hf - h0;
      const af = ((((ang / (2 * Math.PI)) * NA - 0.5) % NA) + NA) % NA;
      const k0 = Math.floor(af), ta = af - k0, k1 = (k0 + 1) % NA;
      const h1 = Math.min(nh - 1, h0 + 1);
      const k = (1 - th) * ((1 - ta) * K[h0][k0] + ta * K[h0][k1]) + th * ((1 - ta) * K[h1][k0] + ta * K[h1][k1]);
      const f = 1 + (k - 1) * fade * front;
      out[i] = c[0] + dx * f;
      out[i + 2] = c[2] + dz * f;
    }
    return out;
  };
}

/**
 * Inside test for a closed, consistently wound triangle mesh: the signed crossings of a ray from
 * the point along +z sum to a non-zero winding number. Triangles are binned on a grid in x and y.
 */
export function makeInsideTest(pos, idx, cell = 0.01) {
  const grid = new Map();
  for (let t = 0; t < idx.length; t += 3) {
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
    for (let k = 0; k < 3; k++) {
      const v = idx[t + k] * 3;
      x0 = Math.min(x0, pos[v]); x1 = Math.max(x1, pos[v]);
      y0 = Math.min(y0, pos[v + 1]); y1 = Math.max(y1, pos[v + 1]);
    }
    for (let i = Math.floor(x0 / cell); i <= Math.floor(x1 / cell); i++)
      for (let j = Math.floor(y0 / cell); j <= Math.floor(y1 / cell); j++) {
        const key = i * 100003 + j;
        if (!grid.has(key)) grid.set(key, []);
        grid.get(key).push(t);
      }
  }
  return (x, y, z) => {
    const list = grid.get(Math.floor(x / cell) * 100003 + Math.floor(y / cell));
    if (!list) return false;
    let n = 0;
    for (const t of list) {
      const a = idx[t] * 3, b = idx[t + 1] * 3, c = idx[t + 2] * 3;
      // Barycentric coordinates of (x, y) in the triangle's projection.
      const d = (pos[b + 1] - pos[c + 1]) * (pos[a] - pos[c]) + (pos[c] - pos[b]) * (pos[a + 1] - pos[c + 1]);
      if (Math.abs(d) < 1e-14) continue;
      const l1 = ((pos[b + 1] - pos[c + 1]) * (x - pos[c]) + (pos[c] - pos[b]) * (y - pos[c + 1])) / d;
      const l2 = ((pos[c + 1] - pos[a + 1]) * (x - pos[c]) + (pos[a] - pos[c]) * (y - pos[c + 1])) / d;
      const l3 = 1 - l1 - l2;
      // Half-open on the edges, so a ray through a shared edge counts once.
      if (l1 < 0 || l2 < 0 || l3 <= 0 || (l1 === 0 && d < 0) || (l2 === 0 && d < 0)) continue;
      // Signed: the winding number along the ray, which stays right where the skin of the arm
      // runs into the skin of the trunk (the surface intersects itself in the armpits).
      if (l1 * pos[a + 2] + l2 * pos[b + 2] + l3 * pos[c + 2] > z) n += d > 0 ? 1 : -1;
    }
    return n !== 0;
  };
}

/**
 * Moves points that lie outside the skin (or within `margin` of it) back in.
 * skin: { pos, nor (unit, outward), idx (closed mesh), arm?: Uint8Array marking arm vertices }.
 * The returned function takes (pos, onTrunk): tissue of the trunk is moved toward the skin of the
 * trunk only, since in the gap between arm and body the nearest skin may be the inside of the arm.
 */
export function makeKeepInside(skin, margin = 0.003) {
  const pick = (keep) => {
    const ids = [];
    for (let v = 0; v < skin.pos.length / 3; v++) if (keep(v)) ids.push(v);
    const P = new Float32Array(ids.length * 3), N = new Float32Array(ids.length * 3);
    ids.forEach((v, k) => {
      P.set(skin.pos.subarray(v * 3, v * 3 + 3), k * 3);
      N.set(skin.nor.subarray(v * 3, v * 3 + 3), k * 3);
    });
    return { tree: new KDTree(P), P, N };
  };
  const whole = pick(() => true);
  const torso = skin.arm ? pick((v) => !skin.arm[v]) : whole;
  const inside = skin.idx ? makeInsideTest(skin.pos, skin.idx) : null;
  return (pos, onTrunk = false) => {
    const { tree, P, N } = onTrunk ? torso : whole;
    const out = Float32Array.from(pos);
    let moved = 0;
    for (let i = 0; i < pos.length; i += 3) {
      const [j, d2] = tree.nearest(pos[i], pos[i + 1], pos[i + 2], inside ? Infinity : 0.05 * 0.05);
      if (j < 0) continue;
      const n0 = N[j * 3], n1 = N[j * 3 + 1], n2 = N[j * 3 + 2];
      const d = (pos[i] - P[j * 3]) * n0 + (pos[i + 1] - P[j * 3 + 1]) * n1 + (pos[i + 2] - P[j * 3 + 2]) * n2;
      if (inside && d2 > 0.01 * 0.01 && inside(pos[i], pos[i + 1], pos[i + 2])) continue; // well inside
      if (inside && !inside(pos[i], pos[i + 1], pos[i + 2])) {
        // Outside (also in folds, where the nearest normal would say inside): onto the skin, then in.
        out[i] = P[j * 3] - margin * n0;
        out[i + 1] = P[j * 3 + 1] - margin * n1;
        out[i + 2] = P[j * 3 + 2] - margin * n2;
        moved++;
      } else if (d > -margin) {
        out[i] -= (d + margin) * n0;
        out[i + 1] -= (d + margin) * n1;
        out[i + 2] -= (d + margin) * n2;
        moved++;
      }
    }
    return { pos: out, moved };
  };
}

/** Sum of how far points lie outside the skin (metres), for scoring poses. */
export function outsideScore(skinTree, P, N, pts, margin = 0.002) {
  let pen = 0;
  for (let i = 0; i < pts.length; i += 3) {
    const [j] = skinTree.nearest(pts[i], pts[i + 1], pts[i + 2], 0.05 * 0.05);
    if (j < 0) continue;
    const d = (pts[i] - P[j * 3]) * N[j * 3] + (pts[i + 1] - P[j * 3 + 1]) * N[j * 3 + 1] + (pts[i + 2] - P[j * 3 + 2]) * N[j * 3 + 2];
    if (d > -margin) pen += d + margin;
  }
  return pen;
}

/**
 * Splits every edge longer than maxLen with an end or its middle near(x, y, z), repeatedly, keeping the
 * mesh conforming: a triangle with one, two or three split edges becomes two, three or four.
 * Returns the input arrays unchanged when nothing was split.
 */
export function refineNear(pos, nor, idx, near, maxLen, rounds = 4) {
  let P = Array.from(pos), N = Array.from(nor), I = Array.from(idx);
  let changed = false;
  const nearV = (v) => near(P[v * 3], P[v * 3 + 1], P[v * 3 + 2]);
  for (let round = 0; round < rounds; round++) {
    const mid = new Map();
    const isNear = new Map();
    const nv = (v) => (isNear.has(v) ? isNear.get(v) : (isNear.set(v, nearV(v)), isNear.get(v)));
    const split = (a, b) => {
      const key = a < b ? `${a}_${b}` : `${b}_${a}`;
      if (mid.has(key)) return mid.get(key);
      const l = Math.hypot(P[a * 3] - P[b * 3], P[a * 3 + 1] - P[b * 3 + 1], P[a * 3 + 2] - P[b * 3 + 2]);
      if (l <= maxLen) return mid.set(key, -1), -1;
      const m = [0, 1, 2].map((k) => (P[a * 3 + k] + P[b * 3 + k]) / 2);
      if (!(nv(a) || nv(b) || near(m[0], m[1], m[2]))) return mid.set(key, -1), -1;
      const v = P.length / 3;
      for (let k = 0; k < 3; k++) P.push((P[a * 3 + k] + P[b * 3 + k]) / 2);
      const n = [0, 1, 2].map((k) => N[a * 3 + k] + N[b * 3 + k]);
      const ln = Math.hypot(...n) || 1;
      N.push(...n.map((x) => x / ln));
      mid.set(key, v);
      return v;
    };
    const out = [];
    let any = false;
    for (let t = 0; t < I.length; t += 3) {
      const a = I[t], b = I[t + 1], c = I[t + 2];
      const ab = split(a, b), bc = split(b, c), ca = split(c, a);
      const k = (ab >= 0) + (bc >= 0) + (ca >= 0);
      if (!k) { out.push(a, b, c); continue; }
      any = true;
      if (k === 3) out.push(a, ab, ca, ab, b, bc, ca, bc, c, ab, bc, ca);
      else if (k === 1) {
        if (ab >= 0) out.push(a, ab, c, ab, b, c);
        else if (bc >= 0) out.push(a, b, bc, a, bc, c);
        else out.push(a, b, ca, ca, b, c);
      } else {
        // Two split edges: a corner triangle plus the remaining quad cut in two.
        if (ab < 0) out.push(c, ca, bc, ca, a, b, ca, b, bc);
        else if (bc < 0) out.push(a, ab, ca, ab, b, c, ab, c, ca);
        else out.push(b, bc, ab, bc, c, a, bc, a, ab);
      }
    }
    I = out;
    if (!any) break;
    changed = true;
  }
  if (!changed) return { pos, nor, idx };
  return { pos: Float32Array.from(P), nor: Float32Array.from(N), idx: Uint32Array.from(I) };
}
