// Full-skeleton bone models of the Visible Human Female (BoneHub "Visible Human 3D Models",
// Alavi & Asseln, University of Twente, 2026, https://doi.org/10.57967/hf/10464, CC BY 4.0),
// segmented from the aligned CT of Andreassen et al. 2023. Same donor as the HRA female model.
//
// Input: the visible_human_3d_models/CT/Mesh/02_Female folder (SKULL, THORAX, SPINAL_COLUMN,
// UPPER_EXTREMITY_*, HAND_*, LOWER_EXTREMITY_*, FOOT_* with <BONE>.stl in millimetres, DICOM LPS
// axes: +X patient's left, +Y posterior, +Z superior).
//
// The bones are placed in the HRA frame piece by piece: the thorax (ribs, sternum, shoulder
// girdles, arms) on the thoracic vertebrae, the head on the upper cervical vertebrae, and each
// foot onto the Denver foot already standing in the HRA skin. The CT arms hang at the sides,
// while the HRA skin holds them away from the body, so poseArms() later turns each arm at the
// shoulder, elbow and wrist into the skin.
import fs from "node:fs";
import path from "node:path";
import { readStl, indexMesh } from "./vhf-lower-limb.mjs";
import {
  IDENTITY, KDTree, add, apply, centroid, compose, concat, cross, dot, fitSimilarity as fitSim, norm, normalize, principalAxes,
  rotationAbout, rotationBetween, scale, sub, subsample as subsampleN, transform,
} from "./geom.mjs";

const ORD = ["first", "second", "third", "fourth", "fifth", "sixth", "seventh", "eighth", "ninth", "tenth", "eleventh", "twelfth"];
const FINGERS = ["thumb", "index finger", "middle finger", "ring finger", "little finger"];
const TOES = ["big toe", "second toe", "third toe", "fourth toe", "little toe"];
const CARPALS = { CAPITATE: "capitate", HAMATE: "hamate", LUNATE: "lunate", PISIFORM: "pisiform", SCAPHOID: "scaphoid", TRAPEZIUM: "trapezium", TRAPEZOID: "trapezoid", TRIQUETRUM: "triquetral" };
const TARSALS = { CALCANEUS: "calcaneus", TALUS: "talus", CUBOID: "cuboid bone", MEDIAL_CUNEIFORM: "medial cuneiform bone", INTERMEDIATE_CUNEIFORM: "intermediate cuneiform bone", LATERAL_CUNEIFORM: "lateral cuneiform bone" };

/**
 * One BoneHub file -> { key, name, side, group } where key is the canonical bone key shared with
 * the male template (e.g. "rib3 L", "finger2 R", "cranium") and group says how it is placed.
 */
function describe(anatomy, stem) {
  const m = /^(.*?)(?:_(LEFT|RIGHT))?$/.exec(stem);
  const base = m[1];
  const side = m[2] ? m[2].toLowerCase() : null;
  const S = side ? (side === "left" ? " L" : " R") : "";
  let r;
  if (base === "SKULL_CRANIAL_MAXILLA") r = { key: "cranium", name: "cranium", group: "head" };
  else if (base === "SKULL_MANDIBLE") r = { key: "mandible", name: "mandible", group: "head" };
  else if (/^VERTEBRA_([CTL])(\d+)$/.test(base)) r = { key: base.replace("VERTEBRA_", ""), group: "spine" };
  else if (base === "SACRUM") r = { key: "sacrum", group: "spine" };
  else if (/^RIB_(\d+)$/.test(base)) r = { key: `rib${RegExp.$1}${S}`, name: `${side} ${ORD[RegExp.$1 - 1]} rib`, group: "thorax" };
  else if (base === "STERNUM") r = { key: "sternum", name: "sternum", group: "thorax" };
  else if (base === "CLAVICLE" || base === "SCAPULA") r = { key: `${base.toLowerCase()}${S}`, name: `${side} ${base.toLowerCase()}`, group: "thorax" };
  else if (["HUMERUS", "RADIUS", "ULNA"].includes(base)) r = { key: `${base.toLowerCase()}${S}`, name: `${side} ${base.toLowerCase()}`, group: "arm", partial: true };
  else if (CARPALS[base]) r = { key: `${CARPALS[base].split(" ")[0]}${S}`, name: `${side} ${CARPALS[base]}`, group: "arm" };
  else if (/^METACARPAL_(\d)$/.test(base)) r = { key: `metacarpal${RegExp.$1}${S}`, name: `${side} ${ORD[RegExp.$1 - 1]} metacarpal bone`, group: "arm" };
  else if (/^PHALANGE_HAND_(\d)$/.test(base)) r = { key: `finger${RegExp.$1}${S}`, name: `phalanges of ${side} ${FINGERS[RegExp.$1 - 1]}`, group: "arm" };
  else if (TARSALS[base]) r = { key: `${TARSALS[base].replace(/ bone$/, "").replace(/ /g, "-")}${S}`, name: `${side} ${TARSALS[base]}`, group: "foot" };
  else if (base === "NAVICULAR") r = { key: `navicular${S}`, name: `navicular bone of ${side} foot`, group: "foot" };
  else if (/^METATARSAL_(\d)$/.test(base)) r = { key: `metatarsal${RegExp.$1}${S}`, name: `${side} ${ORD[RegExp.$1 - 1]} metatarsal bone`, group: "foot" };
  else if (/^PHALANGE_FOOT_(\d)$/.test(base)) r = { key: `toe${RegExp.$1}${S}`, name: `phalanges of ${side} ${TOES[RegExp.$1 - 1]}`, group: "foot" };
  else if (["FEMUR", "TIBIA", "FIBULA", "PATELLA", "HIP"].includes(base)) r = { key: `${base.toLowerCase()}${S}`, group: "leg" };
  else throw new Error(`BoneHub: no rule for ${anatomy}/${stem}`);
  return { ...r, side, stem };
}

export function listBoneHub(dir) {
  if (!fs.existsSync(path.join(dir, "SKULL"))) throw new Error(`${dir}: expected the Mesh/02_Female folder of BoneHub visible-human-3d-models`);
  const out = [];
  for (const anatomy of fs.readdirSync(dir).sort()) {
    const d = path.join(dir, anatomy);
    if (!fs.statSync(d).isDirectory()) continue;
    for (const f of fs.readdirSync(d).sort()) if (f.endsWith(".stl")) out.push({ file: path.join(d, f), anatomy, ...describe(anatomy, f.slice(0, -4)) });
  }
  return out;
}

// LPS millimetres -> atlas axes (x left, y up, z anterior), metres; translation set by the fit.
const LPS = [[1, 0, 0], [0, 0, 1], [0, -1, 0]];

/**
 * hra(node) -> raw HRA positions; legs = placeLowerLimb() result (for the feet).
 * Returns { bones: [{ ...desc, pos }] in the HRA frame (arms not yet posed), report }.
 */
export function placeBoneHub(dir, hra, legs, log = () => {}) {
  const list = listBoneHub(dir);
  const raw = new Map(list.map((b) => [b.key, readStl(b.file)]));
  const get = (k) => {
    const p = raw.get(k);
    if (!p) throw new Error(`BoneHub bone ${k} missing`);
    return p;
  };
  const report = {};
  const hraVert = (k) => {
    const m = /^([CTL])(\d+)$/.exec(k);
    return hra(`VH_F_${{ C: "cervical", T: "thoracic", L: "lumbar" }[m[1]]}_vertebra_${m[2]}`);
  };
  const hraHip = (S) => concat(["ilium", "ischium", "pubis"].map((b) => hra(`VH_F_${b}_compact_bone_${S}`)));

  // Similarity fitted on several paired bones at once (each source bone matched to its own target).
  const fitPairs = (label, pairs, init, opts = {}, unit = 1000) => {
    const r = icpMulti(pairs.map(([a, b]) => [transform(a, init), b]), opts);
    const mm = r.rms * unit; // targets in metres (HRA) or millimetres (Denver)
    log(`BoneHub ${label}: RMS ${mm.toFixed(1)} mm`);
    report[label] = Math.round(mm * 10) / 10;
    return compose(r.transform, init);
  };

  // Start: axes swapped, millimetres to metres, centroids of the spine matched.
  const spineKeys = [...Array(12)].map((_, i) => `T${i + 1}`).concat([...Array(6)].map((_, i) => `L${i + 1}`));
  const sSrc = concat(spineKeys.map(get).concat([get("sacrum")]));
  const sDst = concat(spineKeys.map(hraVert).concat([hra("VH_F_sacrum")]));
  const cs = centroid(sSrc), cd = centroid(sDst);
  const init = { s: 0.001, R: LPS, t: [0, 1, 2].map((a) => cd[a] - 0.001 * (LPS[a][0] * cs[0] + LPS[a][1] * cs[1] + LPS[a][2] * cs[2])) };

  const trunk = fitPairs("trunk (T1-L6, sacrum, hip bones)", [
    ...spineKeys.map((k) => [get(k), hraVert(k)]),
    [get("sacrum"), hra("VH_F_sacrum")],
    [get("hip L"), hraHip("L")],
    [get("hip R"), hraHip("R")],
  ], init);
  const thorax = fitPairs("thorax (T1-T12)", spineKeys.slice(0, 12).map((k) => [get(k), hraVert(k)]), trunk);
  const neck = fitPairs("head and neck (C1-C4)", ["C1", "C2", "C3", "C4"].map((k) => [get(k), hraVert(k)]), thorax, { kind: "rigid" });

  // Feet: BoneHub (LPS) -> Denver frame (mm, +Y anterior, left on -X), fitted on the tarsals,
  // then placed like the Denver foot. Denver joins the metatarsals and toe phalanges in one model.
  const feet = {};
  for (const side of ["left", "right"]) {
    const S = side === "left" ? " L" : " R";
    const du = (part) => legs.source("bone", part, side);
    const pairs = [
      ["calcaneus", "Calcaneous"], ["talus", "Talus"], ["navicular", "Navicular"], ["cuboid", "Cuboid"],
      ["medial-cuneiform", "MedialCuneiform"], ["intermediate-cuneiform", "IntermediateCuneiform"], ["lateral-cuneiform", "LateralCuneiform"],
    ].map(([k, p]) => [get(k + S), du(p)]);
    pairs.push([concat([1, 2, 3, 4, 5].flatMap((i) => [get(`metatarsal${i}${S}`), get(`toe${i}${S}`)])), du("Phalanges")]);
    const a = concat(pairs.map((p) => p[0])), b = concat(pairs.map((p) => p[1]));
    const R = [[-1, 0, 0], [0, -1, 0], [0, 0, 1]];
    const ca = centroid(a), cb = centroid(b);
    const start = { s: 1, R, t: [0, 1, 2].map((k) => cb[k] - (R[k][0] * ca[0] + R[k][1] * ca[1] + R[k][2] * ca[2])) };
    feet[side] = fitPairs(`${side} foot (to the Denver foot)`, pairs, start, { kind: "rigid" }, 1);
  }

  const bones = [];
  for (const b of list) {
    const p = raw.get(b.key);
    let pos;
    if (b.group === "foot") pos = legs.placeFoot(transform(p, feet[b.side]), b.side);
    else if (b.group === "head") pos = transform(p, neck);
    else if (b.group === "thorax" || b.group === "arm") pos = transform(p, thorax);
    else pos = transform(p, trunk); // spine and leg bones: only used to check the fit
    bones.push({ ...b, pos });
  }
  return { bones, report, transforms: { trunk, thorax, neck } };
}

/**
 * ICP over several bone pairs at once; each source cloud only matches its own target cloud.
 * symmetric: also match every target point to the moved source, so the source cannot shrink
 * into one part of its target.
 */
export function icpMulti(pairs, { kind = "similarity", iterations = 50, trim = 0.85, samples = 1500, symmetric = false } = {}) {
  const P = pairs.map(([a, b]) => {
    const S = subsampleN(a, samples), D = subsampleN(b, samples * 2);
    return { S, tree: new KDTree(D), D, Dq: subsampleN(b, samples) };
  });
  let X = IDENTITY;
  let rms = Infinity;
  for (let it = 0; it < iterations; it++) {
    const fwd = [], rev = [];
    for (const p of P) {
      const m = transform(p.S, X);
      for (let i = 0; i < m.length; i += 3) {
        const [j, d] = p.tree.nearest(m[i], m[i + 1], m[i + 2]);
        fwd.push([i, p, j * 3, d]);
      }
      if (symmetric) {
        const mt = new KDTree(m);
        for (let i = 0; i < p.Dq.length; i += 3) {
          const [j, d] = mt.nearest(p.Dq[i], p.Dq[i + 1], p.Dq[i + 2]);
          rev.push([j * 3, p, i, d, m]);
        }
      }
    }
    const keepOf = (arr) => arr.sort((x, y) => x[3] - y[3]).slice(0, Math.max(3, Math.floor(arr.length * trim)));
    const kf = keepOf(fwd), kr = symmetric ? keepOf(rev) : [];
    const n = kf.length + kr.length;
    const A = new Float32Array(n * 3), B = new Float32Array(n * 3);
    let sum = 0, k = 0;
    // Source points are the moved source; for forward pairs recompute it from p.S.
    for (const [i, p, j, d] of kf) {
      const q = transform(p.S.subarray(i, i + 3), X);
      A.set(q, k * 3);
      B.set(p.D.subarray(j, j + 3), k * 3);
      sum += d;
      k++;
    }
    for (const [j, p, i, d, m] of kr) {
      A.set(m.subarray(j, j + 3), k * 3);
      B.set(p.Dq.subarray(i, i + 3), k * 3);
      sum += d;
      k++;
    }
    rms = Math.sqrt(sum / n);
    let step = fitSim(A, B);
    if (kind === "rigid") {
      const ca = centroid(A), cb = centroid(B);
      const Rc = [0, 1, 2].map((r) => step.R[r][0] * ca[0] + step.R[r][1] * ca[1] + step.R[r][2] * ca[2]);
      step = { s: 1, R: step.R, t: [0, 1, 2].map((r) => cb[r] - Rc[r]) };
    }
    X = compose(step, X);
    if (Math.abs(step.s - 1) + Math.hypot(...step.t) < 1e-8) break;
  }
  return { transform: X, rms };
}

// ---------------- arm posing ----------------
/**
 * Centre line of one arm of the HRA skin, from the armpit down: the skin is cut in horizontal
 * slices, and where the arm is apart from the trunk its slice is the outermost run of points.
 */
export function skinArmLine(skin, side) {
  const sg = side === "left" ? 1 : -1; // patient's left is +x
  let ymin = Infinity, ymax = -Infinity;
  for (let i = 1; i < skin.length; i += 3) (ymin = Math.min(ymin, skin[i])), (ymax = Math.max(ymax, skin[i]));
  const h = 0.006;
  const slices = new Map();
  for (let i = 0; i < skin.length; i += 3) {
    if (skin[i] * sg <= 0) continue;
    const k = Math.round(skin[i + 1] / h);
    if (!slices.has(k)) slices.set(k, []);
    slices.get(k).push(i);
  }
  const line = [];
  for (const k of [...slices.keys()].sort((a, b) => b - a)) {
    const ids = slices.get(k).sort((a, b) => skin[a] * sg - skin[b] * sg);
    // runs separated by a gap of 2 cm in |x|
    const runs = [[ids[0]]];
    for (let j = 1; j < ids.length; j++) {
      if ((skin[ids[j]] - skin[ids[j - 1]]) * sg > 0.02) runs.push([]);
      runs[runs.length - 1].push(ids[j]);
    }
    if (runs.length < 2) continue;
    const arm = runs[runs.length - 1];
    const c = [0, 0, 0];
    for (const i of arm) (c[0] += skin[i]), (c[1] += skin[i + 1]), (c[2] += skin[i + 2]);
    line.push({ p: c.map((v) => v / arm.length), n: arm.length, ids: arm });
  }
  // Keep the longest stretch of slices that follow each other (drops stray runs, e.g. hands near the thigh).
  return line;
}

/** Point along a polyline whose distance from `from` first reaches `d` (searching downward). */
function pointAtDistance(line, from, d, startIdx = 0) {
  for (let i = Math.max(1, startIdx); i < line.length; i++) {
    const a = norm(sub(line[i - 1].p, from)), b = norm(sub(line[i].p, from));
    if (a <= d && b >= d) {
      const t = (d - a) / (b - a || 1);
      return { p: add(line[i - 1].p, scale(sub(line[i].p, line[i - 1].p), t)), i };
    }
  }
  return { p: line[line.length - 1].p, i: line.length - 1 };
}

/**
 * Turns each arm into the skin: joints { shoulder, elbow, wrist, tip } of the unposed arm (HRA
 * frame), skin = HRA skin positions. Returns { upper, fore, hand } transforms per side.
 */
export function poseArm(joints, skin, side, log = () => {}) {
  const line = skinArmLine(skin, side);
  if (line.length < 10) throw new Error(`no ${side} arm found in the skin`);
  const { shoulder: G, elbow: E, wrist: W, tip: H, width } = joints;
  const Lh = norm(sub(E, G)), Lf = norm(sub(W, E)), Lp = norm(sub(H, W));
  // Elbow target: the centre line point at humerus length from the shoulder.
  const e = pointAtDistance(line, G, Lh);
  const upper = rotationBetween(sub(E, G), sub(e.p, G), G);
  const W1 = apply(upper, W);
  const w = pointAtDistance(line, e.p, Lf, e.i);
  const foreTurn = rotationBetween(sub(W1, e.p), sub(w.p, e.p), e.p);
  const fore = compose(foreTurn, upper);
  const H2 = apply(fore, H);
  // Hand: point the fingers down the skin's hand, then turn the palm into the plane of the skin's hand.
  const handSkin = [];
  for (const s of line.slice(w.i)) for (const i of s.ids) handSkin.push(skin[i], skin[i + 1], skin[i + 2]);
  const hs = principalAxes(Float32Array.from(handSkin));
  let dir = hs.axes[0];
  if (dot(dir, sub(line[line.length - 1].p, w.p)) < 0) dir = scale(dir, -1);
  const handTurn = rotationBetween(sub(H2, w.p), dir, w.p);
  let hand = compose(handTurn, fore);
  // Palm width: the bones' thumb-to-little-finger direction against the skin hand's second axis.
  const wb = normalize(sub(apply(hand, width[0]), apply(hand, width[1])));
  const across = (v) => normalize(sub(v, scale(dir, dot(v, dir))));
  const a = across(wb), b0 = across(hs.axes[1]);
  // Either sign of the skin's axis; keep the smaller turn.
  const ang = (u, v) => Math.atan2(dot(cross(u, v), dir), dot(u, v));
  let twist = ang(a, b0);
  const alt = ang(a, scale(b0, -1));
  if (Math.abs(alt) < Math.abs(twist)) twist = alt;
  hand = compose(rotationAbout(dir, twist, w.p), hand);
  const deg = (T) => (Math.acos(Math.max(-1, Math.min(1, (T.R[0][0] + T.R[1][1] + T.R[2][2] - 1) / 2))) * 180) / Math.PI;
  const f = (p) => p.map((v) => v.toFixed(3)).join(",");
  log(`${side} arm: shoulder ${f(G)}; elbow ${f(E)} -> skin ${f(e.p)}; wrist ${f(W)} -> ${f(w.p)}; finger tip -> ${f(apply(hand, H))}, skin hand end ${f(line[line.length - 1].p)}; skin line ${line.length} slices from y ${line[0].p[1].toFixed(3)} to ${line[line.length - 1].p[1].toFixed(3)}`);
  log(`${side} arm turned ${deg(upper).toFixed(0)}° at the shoulder, ${deg(foreTurn).toFixed(0)}° at the elbow, hand ${deg(handTurn).toFixed(0)}° + ${((twist * 180) / Math.PI).toFixed(0)}° twist`);
  return { upper, fore, hand, report: { shoulder: deg(upper), elbow: deg(foreTurn), wrist: deg(handTurn), twist: (twist * 180) / Math.PI } };
}
