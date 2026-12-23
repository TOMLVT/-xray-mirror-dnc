#!/usr/bin/env node
// Converts the Human Reference Atlas (HRA) 3D Reference Object Library model of the
// Visible Human Female ("3d-vh-f-united.glb", CC BY 4.0) into a full-resolution
// "open-anatomy-atlas/1" build (index.json + meshes.bin), the same format
// tools/build-atlas.mjs turns into the compact atlas served by atlas.html.
//
//   node tools/build-hra-female.mjs --glb 3d-vh-f-united.glb --crosswalk asct-b-3d-models-crosswalk.csv \
//     [--legs "<Final 3D STL Models folder>"] [--bonehub <Mesh/02_Female folder>] [--male <male lite atlas dir>] --out <dir>
//   node tools/build-atlas.mjs --in <dir> --out public/atlas/hra-vhf-lite --ratio 0.14
//
// Both inputs come from https://github.com/hubmapconsortium/ccf-releases (v2.0/models):
// the GLB ships as 3d-vh-f-united.glb.7z, the crosswalk as asct-b-3d-models-crosswalk.csv.
// --legs adds the lower-limb muscles, foot bones and joint cartilages of the same donor
// (Andreassen et al. 2023, https://doi.org/10.56902/COB.vh.2022.1, CC BY 4.0), registered
// onto the HRA bones; see tools/lib/vhf-lower-limb.mjs.
// --bonehub adds the rest of the donor's skeleton (skull, ribs, sternum, shoulder girdles, hands,
// separate foot bones) from BoneHub "Visible Human 3D Models" (https://doi.org/10.57967/hf/10464,
// CC BY 4.0), with the arms turned into the HRA skin; see tools/lib/vhf-bonehub.mjs.
// --male (with --bonehub) carries the structures no open female dataset has (upper-limb, trunk,
// head and neck muscles, peripheral nerves, limb and head vessels, costal cartilages, discs)
// over from the male BodyParts3D lite atlas onto this skeleton; see tools/lib/male-template.mjs.
//
// The HRA model already uses the atlas axes (metres, +Y up, +Z anterior, +X patient's
// left), so the only change to the geometry is a translation: feet on y = 0, body
// centred in x and z. Every GLB node becomes a structure; the crosswalk gives its
// label and FMA / UBERON id, and the GLB node tree gives the part-of hierarchy.
import fs from "node:fs";
import path from "node:path";
import { placeLowerLimb, indexMesh } from "./lib/vhf-lower-limb.mjs";
import { placeBoneHub, poseArm, skinArmLine } from "./lib/vhf-bonehub.mjs";
import { readLiteAtlas } from "./lib/atlas-lite.mjs";
import { fitMaleSkeleton, adaptMale, makeKeepInside, outsideScore } from "./lib/male-template.mjs";
import { IDENTITY, KDTree, apply, centroid, compose, concat, cross as vcross, dot, normalize, principalAxes, rotationAbout, sub, subsample, transform } from "./lib/geom.mjs";

const args = Object.fromEntries(
  process.argv.slice(2).reduce((acc, a, i, all) => {
    if (a.startsWith("--")) acc.push([a.slice(2), all[i + 1] && !all[i + 1].startsWith("--") ? all[i + 1] : "1"]);
    return acc;
  }, []),
);
if (!args.glb || !args.crosswalk || !args.out) {
  console.error("usage: node tools/build-hra-female.mjs --glb 3d-vh-f-united.glb --crosswalk asct-b-3d-models-crosswalk.csv --out <dir>");
  process.exit(2);
}

// ---------------- GLB ----------------
const glb = fs.readFileSync(args.glb);
if (glb.readUInt32LE(0) !== 0x46546c67) throw new Error("not a GLB file");
const jsonLen = glb.readUInt32LE(12);
const gltf = JSON.parse(glb.subarray(20, 20 + jsonLen).toString("utf8"));
const binStart = 20 + jsonLen + 8;
if (gltf.extensionsUsed?.length) throw new Error(`unsupported glTF extensions: ${gltf.extensionsUsed.join(", ")}`);

const COMPONENTS = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 };
const ARRAYS = { 5120: Int8Array, 5121: Uint8Array, 5122: Int16Array, 5123: Uint16Array, 5125: Uint32Array, 5126: Float32Array };
function readAccessor(ai) {
  const a = gltf.accessors[ai];
  const bv = gltf.bufferViews[a.bufferView];
  const Ctor = ARRAYS[a.componentType];
  const nc = COMPONENTS[a.type];
  const stride = bv.byteStride ? bv.byteStride / Ctor.BYTES_PER_ELEMENT : nc;
  const start = binStart + (bv.byteOffset ?? 0) + (a.byteOffset ?? 0);
  const src = new Ctor(glb.buffer.slice(glb.byteOffset + start, glb.byteOffset + start + (a.count - 1) * stride * Ctor.BYTES_PER_ELEMENT + nc * Ctor.BYTES_PER_ELEMENT));
  if (stride === nc) return src;
  const out = new Ctor(a.count * nc);
  for (let i = 0; i < a.count; i++) for (let c = 0; c < nc; c++) out[i * nc + c] = src[i * stride + c];
  return out;
}
for (const n of gltf.nodes) {
  if (n.matrix || n.translation || n.rotation || n.scale) throw new Error(`node ${n.name} has a transform; this converter expects baked coordinates`);
}

// ---------------- crosswalk ----------------
function parseCsv(text) {
  const rows = [];
  let row = [];
  let cell = "";
  let q = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (q) {
      if (ch === '"' && text[i + 1] === '"') (cell += '"'), i++;
      else if (ch === '"') q = false;
      else cell += ch;
    } else if (ch === '"') q = true;
    else if (ch === ",") row.push(cell), (cell = "");
    else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && text[i + 1] === "\n") i++;
      row.push(cell), rows.push(row), (row = []), (cell = "");
    } else cell += ch;
  }
  if (cell || row.length) row.push(cell), rows.push(row);
  return rows;
}
const csv = parseCsv(fs.readFileSync(args.crosswalk, "utf8").replace(/^\uFEFF/, ""));
const head = csv.findIndex((r) => r[0] === "anatomical_structure_of");
const col = Object.fromEntries(csv[head].map((h, i) => [h, i]));
const cross = new Map();
for (const r of csv.slice(head + 1)) {
  const node = r[col.node_name];
  // Allen brain and lymph node names are shared by the male and female models.
  if (!node || !/Female/.test(r[col.source_spatial_entity] ?? "")) continue;
  const label = (r[col.label] ?? "").trim();
  const ont = (r[col.OntologyID] ?? "").trim();
  cross.set(node, { label: label && label !== "-" ? label : null, ont: /^(FMA|UBERON):\d+$/.test(ont) ? ont : null });
}

// ---------------- names ----------------
const FIX = {
  // Spelling slips in the HRA node names, so names built from them read correctly.
  jejenum: "jejunum", heptopancreatic: "hepatopancreatic", hepataduodenal: "hepatoduodenal", ucinate: "uncinate",
  opthalmic: "ophthalmic", eigth: "eighth", fibria: "fimbria", epiglotic: "epiglottic", segmennt: "segment",
  segm: "segment", perichondular: "perichondral", lungs: "lung", schlemms: "Schlemm's", caecum: "cecum",
};
function sideOf(node) {
  const w = node.split("_");
  if (w.includes("L") || w.includes("left")) return "left";
  if (w.includes("R") || w.includes("right")) return "right";
  return null;
}
function nameFromNode(node) {
  const words = node
    .replace(/^VH_F_|^Allen_|^Yao_/, "")
    .split("_")
    .filter((w, i, all) => w && !["L", "R"].includes(w) && !(i === all.length - 1 && /^[a-k]$/.test(w))) // _a, _b: pieces of one structure
    .map((w) => w.replace(/^([a-z]{3,})1$/, "$1")) // "segment1", "process1": second copies in the GLB
    .map((w) => FIX[w] ?? w);
  return words.join(" ").replace(/\s+/g, " ").trim();
}
// Crosswalk labels that are wrong or shared by several structures, replaced by specific names.
const RENAME = [
  // Veins labelled as their arteries in the crosswalk.
  [/^VH_F_superior_rectal_vein$/, () => "superior rectal vein", { dropId: true }],
  [/^VH_F_inferior_mesenteric_vein$/, () => "inferior mesenteric vein", { dropId: true }],
  [/^VH_F_hilum_(upper|middle|lower)_[LR]$/, (m) => `hilum of ${m[1]} lobe of lung`],
  [/^VH_F_(pubis|ilium|ischium)_(compact|spongy)_bone(?:_[LR])?$/, (m) => `${m[2]} bone of ${m[1]}`],
];
function rename(node) {
  for (const [re, f, opt] of RENAME) {
    const m = re.exec(node);
    if (m) return { name: f(m), dropId: Boolean(opt?.dropId) };
  }
  return null;
}
function nameOf(node) {
  const x = cross.get(node);
  let name = rename(node)?.name ?? x?.label ?? nameFromNode(node);
  if (/^[A-Z][a-z]/.test(name)) name = name[0].toLowerCase() + name.slice(1);
  name = name.replace(/\bfemale (areola)\b/, "$1");
  const side = sideOf(node);
  if (side && !/\b(left|right)\b/i.test(name)) name = `${side} ${name}`;
  return name.replace(/\s+/g, " ").trim();
}

// ---------------- categories ----------------
const CATEGORIES = {
  bone: { label: "Bones & teeth", color: [0.89, 0.86, 0.78] },
  cartilage: { label: "Cartilage & discs", color: [0.66, 0.8, 0.86] },
  ligament: { label: "Ligaments & joints", color: [0.8, 0.77, 0.58] },
  muscle: { label: "Muscles & tendons", color: [0.72, 0.24, 0.22] },
  artery: { label: "Arteries", color: [0.85, 0.12, 0.13] },
  vein: { label: "Veins", color: [0.22, 0.34, 0.78] },
  nervous: { label: "Nervous system", color: [0.95, 0.82, 0.32] },
  organ: { label: "Organs & viscera", color: [0.8, 0.5, 0.52] },
  reproductive: { label: "Reproductive organs & breast", color: [0.86, 0.45, 0.62] },
  skin: { label: "Skin", color: [0.92, 0.75, 0.64] },
  lymph: { label: "Lymphatic system", color: [0.45, 0.74, 0.42] },
  pregnancy: { label: "Pregnancy (placenta)", color: [0.7, 0.36, 0.44] },
};
function categoryOf(node, ancestors) {
  const all = [...ancestors, node].join(" ");
  const has = (s) => all.includes(s);
  const n = node.toLowerCase();
  if (has("VH_F_placenta")) return "pregnancy";
  if (has("VH_F_skin")) return "skin";
  if (has("blood_vasculature") && !has("Yao_")) return /vein|vena_cava|coronary_sinus/.test(n) ? "vein" : "artery";
  if (/ligament/.test(n)) return "ligament";
  if (/cartilage|meniscus|condyle_of|perichondular|trochlear_groove/.test(n)) return "cartilage";
  if (has("_muscular_system")) return "muscle";
  if (has("VH_F_skeletal_system")) return "bone";
  if (has("Yao_lymph_node")) return "lymph";
  if (has("VH_F_eyes")) return "organ";
  if (has("_nervous_system")) return "nervous";
  if (has("VH_F_reproductive_system") || has("VH_F_mammary_gland")) return "reproductive";
  return "organ";
}

// ---------------- walk the node tree ----------------
const root = gltf.scenes[gltf.scene ?? 0].nodes;
if (root.length !== 1) throw new Error("expected one root node");

const concepts = []; // { id?, name, ont, node, parent, kids: [], own: [] (element indices) }
const elements = []; // { k, c, t, node, mesh }
const conceptOfName = new Map(); // `${parentConcept}|${name}` -> concept (siblings of one name share it)

function walk(ni, parentConcept, ancestors) {
  const n = gltf.nodes[ni];
  const node = n.name;
  const name = ni === root[0] ? "female body" : nameOf(node);
  let ci;
  if (parentConcept >= 0 && concepts[parentConcept].name === name) ci = parentConcept; // a piece of its parent
  else if (conceptOfName.has(`${parentConcept}|${name}`)) ci = conceptOfName.get(`${parentConcept}|${name}`); // pieces a, b, c ...
  else {
    ci = concepts.length;
    concepts.push({ name, ont: rename(node)?.dropId ? null : (cross.get(node)?.ont ?? null), node, parent: parentConcept, kids: [], own: [] });
    if (parentConcept >= 0) concepts[parentConcept].kids.push(ci);
    conceptOfName.set(`${parentConcept}|${name}`, ci);
  }
  if (n.mesh !== undefined) {
    // The skin is kept finer than the rest: simplified, its flat facets cut into the curved
    // surface and let the muscles just under it show through.
    elements.push({ k: node, c: ci, t: categoryOf(node, ancestors), mesh: n.mesh, ...(node === "VH_F_skin" ? { r: 0.4 } : {}) });
    concepts[ci].own.push(elements.length - 1);
  }
  for (const k of n.children ?? []) walk(k, ci, [...ancestors, node]);
}
walk(root[0], -1, []);

// ---------------- lower limb (University of Denver) ----------------
let legs = null;
let bh = null;
let adapted = null;
const armPose = {};
const nudges = {}; // label -> { turn (deg), shift (mm) }
let maleFit = null;
let group = null; // (side, kind) -> group concept of the Denver lower-limb parts
if (args.bonehub && !args.legs) throw new Error("--bonehub needs --legs (the feet are placed on the Denver feet)");
if (args.male && !args.bonehub) throw new Error("--male needs --bonehub (the male template is fitted to the full female skeleton)");
const raw = (name) => {
  const n = gltf.nodes.find((x) => x.name === name);
  if (!n || n.mesh === undefined) throw new Error(`HRA node ${name} not found`);
  return Float32Array.from(gltf.meshes[n.mesh].primitives.flatMap((p) => [...readAccessor(p.attributes.POSITION)]));
};
const conceptOfNode = (node) => {
  const ci = concepts.findIndex((c) => c.node === node);
  if (ci < 0) throw new Error(`HRA concept ${node} not found`);
  return ci;
};
const addConcept = (name, node, parent, extra = {}) => {
  const ci = concepts.length;
  concepts.push({ name, ont: null, node, parent, kids: [], own: [], ...extra });
  concepts[parent].kids.push(ci);
  return ci;
};
if (args.legs) {
  legs = placeLowerLimb(args.legs, raw, (m) => console.log(m));
  if (args.bonehub) {
    bh = placeBoneHub(args.bonehub, raw, legs, (m) => console.log(m));
    // BoneHub separates the metatarsals and toes; its foot bones replace the Denver ones.
    const DU_FOOT = new Set(["Calcaneous", "Talus", "Navicular", "Cuboid", "MedialCuneiform", "IntermediateCuneiform", "LateralCuneiform", "Phalanges"]);
    legs.parts = legs.parts.filter((p) => !(p.tissue === "bone" && DU_FOOT.has(p.part)));
  }
  const groups = {};
  group = (side, kind) => {
    const key = `${side}|${kind}`;
    if (groups[key] === undefined) {
      const S = side === "left" ? "L" : "R";
      groups[key] =
        kind === "muscle"
          ? addConcept(`muscles of ${side} lower limb`, `DU_muscles_of_lower_limb_${S}`, conceptOfNode("VH_F_muscular_system"))
          : kind === "bone"
            ? addConcept(`bones of ${side} foot`, `DU_bones_of_foot_${S}`, conceptOfNode(`VH_F_lower_limb_${S}`))
            : addConcept(`articular cartilages of ${side} lower limb`, `DU_cartilages_of_lower_limb_${S}`, conceptOfNode(`VH_F_lower_limb_${S}`));
    }
    return groups[key];
  };
  for (const p of legs.parts) {
    const node = `DU_${path.basename(p.file, ".stl").replace(/^VHF_/, "").replace(/_smooth$/, "")}`;
    const ci = addConcept(p.name, node, group(p.side, p.tissue));
    elements.push({ k: node, c: ci, t: p.tissue === "bone" ? "bone" : p.tissue === "muscle" ? "muscle" : "cartilage", data: p.mesh });
    concepts[ci].own.push(elements.length - 1);
  }
}

// ---------------- rest of the skeleton (BoneHub) and the male template ----------------
const conceptNamed = (name) => {
  const ci = concepts.findIndex((c) => c.name === name);
  if (ci < 0) throw new Error(`concept "${name}" not found`);
  return ci;
};
const namedGroups = new Map();
const groupConcept = (name, parent) => {
  const key = `${parent}|${name}`;
  if (!namedGroups.has(key)) {
    const existing = concepts[parent].kids.find((k) => concepts[k].name === name);
    namedGroups.set(key, existing ?? addConcept(name, `VHF_group_${name.replace(/\W+/g, "_")}`, parent, { fixedId: `VHF-group-${name.replace(/\W+/g, "-")}` }));
  }
  return namedGroups.get(key);
};
if (bh) {
  const log = (m) => console.log(m);
  // Female bones every male bone is fitted to: HRA spine, pelvis and legs, and the BoneHub rest.
  const targets = new Map();
  for (const b of bh.bones) if (!["spine", "leg"].includes(b.group)) targets.set(b.key, b.pos);
  const V = { C: "cervical", T: "thoracic", L: "lumbar" };
  for (const [p, n] of [["C", 7], ["T", 12], ["L", 6]]) for (let i = 1; i <= n; i++) targets.set(`${p}${i}`, raw(`VH_F_${V[p]}_vertebra_${i}`));
  targets.set("sacrum", raw("VH_F_sacrum"));
  for (const S of ["L", "R"]) {
    targets.set(`hip ${S}`, concat(["ilium", "ischium", "pubis"].map((b) => raw(`VH_F_${b}_compact_bone_${S}`))));
    for (const b of ["femur", "tibia", "fibula", "patella"]) targets.set(`${b} ${S}`, raw(`VH_F_${b}_${S}`));
  }
  // Female skin with unit normals pointing out, for keeping carried-over tissue inside it.
  const sn = gltf.nodes.find((x) => x.name === "VH_F_skin");
  const prims = gltf.meshes[sn.mesh].primitives;
  const skinPos = concat(prims.map((pr) => readAccessor(pr.attributes.POSITION)));
  const skinNor = concat(prims.map((pr) => Float32Array.from(readAccessor(pr.attributes.NORMAL))));
  let skinBase = 0;
  const skinIdx = concat(prims.map((pr) => {
    const ix = Uint32Array.from(readAccessor(pr.indices), (v) => v + skinBase);
    skinBase += readAccessor(pr.attributes.POSITION).length / 3;
    return ix;
  }));
  const sc = centroid(skinPos);
  let outward = 0;
  for (let i = 0; i < skinPos.length; i += 300) outward += (skinPos[i] - sc[0]) * skinNor[i] + (skinPos[i + 1] - sc[1]) * skinNor[i + 1] + (skinPos[i + 2] - sc[2]) * skinNor[i + 2];
  for (let i = 0; i < skinNor.length; i += 3) {
    const l = Math.hypot(skinNor[i], skinNor[i + 1], skinNor[i + 2]) * (outward < 0 ? -1 : 1) || 1;
    for (let a = 0; a < 3; a++) skinNor[i + a] /= l;
  }
  const skin = skinPos;
  const skinTree = new KDTree(skinPos);

  // The CT donor and the illustrated HRA skin do not agree everywhere: the shoulder girdles and
  // feet of the CT stick out of the skin by up to 3 cm. Each is moved by the small rigid turn and
  // shift that leaves the fewest bone points outside the skin (feet turn about the talus only).
  const nudge = (label, keys, { shift, turn, pivot }) => {
    const parts = keys.filter((k) => targets.has(k));
    const pts = subsample(concat(parts.map((k) => targets.get(k))), 4000);
    const c = pivot ?? centroid(pts);
    const score = (T) => outsideScore(skinTree, skinPos, skinNor, transform(pts, T));
    const before = score(IDENTITY);
    let best = { T: IDENTITY, pen: before };
    // Coarse-to-fine search over three turns and three shifts.
    let step = { a: turn / 2, d: shift / 2 };
    for (let round = 0; round < 4; round++) {
      let improved = true;
      while (improved) {
        improved = false;
        for (const [kind, ax] of [["r", 0], ["r", 1], ["r", 2], ["t", 0], ["t", 1], ["t", 2]])
          for (const sg of [-1, 1]) {
            if (kind === "t" && !shift) continue;
            const axis = [0, 0, 0];
            axis[ax] = 1;
            const D = kind === "r" ? rotationAbout(axis, (sg * step.a * Math.PI) / 180, apply(best.T, c)) : { s: 1, R: IDENTITY.R, t: axis.map((v) => v * sg * step.d) };
            const T = compose(D, best.T);
            const ang = (Math.acos(Math.min(1, (T.R[0][0] + T.R[1][1] + T.R[2][2] - 1) / 2)) * 180) / Math.PI;
            const off = apply(T, c).map((v, i) => v - c[i]);
            if (ang > turn || Math.hypot(...off) > shift + 1e-9) continue;
            const pen = score(T);
            if (pen < best.pen - 1e-7) (best = { T, pen }), (improved = true);
          }
      }
      step = { a: step.a / 2, d: step.d / 2 };
    }
    for (const k of parts) targets.set(k, transform(targets.get(k), best.T));
    for (const b of bh.bones) if (parts.includes(b.key)) b.pos = targets.get(b.key);
    const off = apply(best.T, c).map((v, i) => v - c[i]);
    const ang = (Math.acos(Math.min(1, (best.T.R[0][0] + best.T.R[1][1] + best.T.R[2][2] - 1) / 2)) * 180) / Math.PI;
    nudges[label] = { turn: Math.round(ang * 10) / 10, shift: Math.round(Math.hypot(...off) * 1000) };
    log(`${label}: turned ${ang.toFixed(1)}°, shifted ${(Math.hypot(...off) * 1000).toFixed(0)} mm; outside the skin ${(before * 1000).toFixed(0)} -> ${(best.pen * 1000).toFixed(0)} mm summed over ${pts.length / 3} points`);
    return best.T;
  };
  const FOOTKEY = /^(calcaneus|talus|navicular|cuboid|(medial|intermediate|lateral)-cuneiform|metatarsal\d|toe\d) [LR]$/;
  for (const [side, S] of [["left", " L"], ["right", " R"]]) {
    nudge(`${side} shoulder girdle`, [`scapula${S}`, `clavicle${S}`], { shift: 0.02, turn: 10 });
    const footKeys = [...targets.keys()].filter((k) => FOOTKEY.test(k) && k.endsWith(S));
    const T = nudge(`${side} foot`, footKeys, { shift: 0.01, turn: 12, pivot: centroid(targets.get(`talus${S}`)) });
    // The Denver talus cartilage goes with the foot bones (and the Denver muscles' insertions
    // stay within a centimetre of them).
    for (const e of elements) if (e.k === `DU_${side[0].toUpperCase()}${side.slice(1)}_Cartilage_Talus`) e.data.pos = transform(e.data.pos, T);
  }
  let male = null;
  if (args.male) {
    male = await readLiteAtlas(args.male);
    maleFit = fitMaleSkeleton(male, targets, log);
    // The donor's fingers are curled in the CT and BoneHub models each finger as one piece, so
    // they cannot be straightened into the skin's open hand: the male phalanges (one model per
    // phalanx, straight) are used instead, each finger following its own female metacarpal.
    for (const S of [" L", " R"])
      for (let k = 1; k <= 5; k++) {
        const mc = maleFit.fits.get(`metacarpal${k}${S}`);
        if (mc) maleFit.fits.set(`finger${k}${S}`, { T: mc.T, rms: mc.rms, byMetacarpal: true });
      }
  }

  // Arms: the CT arms hang at the sides; turn each one into the HRA skin at shoulder, elbow and wrist.
  const HANDKEY = /^(scaphoid|lunate|triquetral|pisiform|trapezium|trapezoid|capitate|hamate|metacarpal\d|finger\d) [LR]$/;
  const segOf = (key) => (/^humerus /.test(key) ? "upper" : /^(radius|ulna) /.test(key) ? "fore" : HANDKEY.test(key) ? "hand" : null);
  for (const side of ["left", "right"]) {
    const S = side === "left" ? " L" : " R";
    const bone = (k) => (maleFit?.fits.has(k) ? transform(maleFit.src.get(k), maleFit.fits.get(k).T) : targets.get(k));
    const hum = bone(`humerus${S}`);
    const pa = principalAxes(hum);
    let ax = pa.axes[0];
    if (ax[1] > 0) ax = ax.map((v) => -v); // pointing down the arm
    const t = [];
    for (let i = 0; i < hum.length; i += 3) t.push(dot(sub([hum[i], hum[i + 1], hum[i + 2]], pa.center), ax));
    const sorted = t.slice().sort((a, b) => a - b);
    const lo = sorted[Math.floor(sorted.length * 0.06)], hi = sorted[Math.floor(sorted.length * 0.95)];
    const pick = (keep) => {
      const pts = [];
      for (let i = 0; i < t.length; i++) if (keep(t[i])) pts.push(hum[i * 3], hum[i * 3 + 1], hum[i * 3 + 2]);
      return centroid(Float32Array.from(pts));
    };
    const shoulder = pick((v) => v <= lo);
    const elbow = pick((v) => v >= hi);
    const wrist = centroid(concat([targets.get(`lunate${S}`), targets.get(`scaphoid${S}`)]));
    // Middle finger tip: of the straight male finger when the male template is used.
    const f3 = maleFit ? transform(maleFit.src.get(`finger3${S}`), maleFit.fits.get(`finger3${S}`).T) : targets.get(`finger3${S}`);
    let tip = null, best = -1;
    for (let i = 0; i < f3.length; i += 3) {
      const d = Math.hypot(f3[i] - wrist[0], f3[i + 1] - wrist[1], f3[i + 2] - wrist[2]);
      if (d > best) (best = d), (tip = [f3[i], f3[i + 1], f3[i + 2]]);
    }
    const width = [centroid(targets.get(`metacarpal2${S}`)), centroid(targets.get(`metacarpal5${S}`))];
    armPose[side] = poseArm({ shoulder, elbow, wrist, tip, width }, skin, side, log);
    // Refine: small turns at shoulder, elbow and wrist that leave the fewest bone points outside the skin.
    {
      const P0 = armPose[side];
      const pts = {
        upper: subsample(bone(`humerus${S}`), 1500),
        fore: subsample(concat([bone(`radius${S}`), bone(`ulna${S}`)]), 1500),
        hand: subsample(concat([...bh.bones.filter((b) => b.side === side && segOf(b.key) === "hand" && !/^finger/.test(b.key)).map((b) => b.pos),
          ...(maleFit ? [1, 2, 3, 4, 5].map((k) => transform(maleFit.src.get(`finger${k}${S}`), maleFit.fits.get(`finger${k}${S}`).T)) : [])]), 2500),
      };
      const score = (T, segs) => segs.reduce((t, g) => t + outsideScore(skinTree, skinPos, skinNor, transform(pts[g], T[g])), 0);
      const T = { upper: P0.upper, fore: P0.fore, hand: P0.hand };
      const chain = ["upper", "fore", "hand"];
      const jointOf = { upper: shoulder, fore: elbow, hand: wrist };
      const tipOf = { upper: elbow, fore: wrist, hand: tip };
      const before = score(T, chain);
      for (const [n, g] of chain.entries()) {
        const c = apply(T[g], jointOf[g]);
        const axis = normalize(sub(apply(T[g], tipOf[g]), c));
        const u = normalize(vcross(axis, Math.abs(axis[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0]));
        const v = vcross(axis, u);
        const rest = chain.slice(n);
        let best = { pen: score(T, rest), R: null };
        for (let tw = -30; tw <= 30; tw += 10)
          for (let a = -12; a <= 12; a += 3)
            for (let b = -12; b <= 12; b += 3) {
              const R = compose(rotationAbout(axis, (tw * Math.PI) / 180, c), compose(rotationAbout(u, (a * Math.PI) / 180, c), rotationAbout(v, (b * Math.PI) / 180, c)));
              const T2 = Object.fromEntries(rest.map((r) => [r, compose(R, T[r])]));
              const pen = score(T2, rest);
              if (pen < best.pen - 1e-9) best = { pen, R, tw, a, b };
            }
        if (best.R) {
          for (const r of rest) T[r] = compose(best.R, T[r]);
          log(`${side} ${g}: refined by ${best.a}°/${best.b}° and ${best.tw}° twist`);
        }
      }
      log(`${side} arm outside the skin: ${(before * 1000).toFixed(0)} -> ${(score(T, chain) * 1000).toFixed(0)} mm summed over ${(pts.upper.length + pts.fore.length + pts.hand.length) / 3} points`);
      armPose[side] = { ...P0, ...T };
    }
    const P = armPose[side];
    for (const b of bh.bones) {
      const seg = b.side === side && segOf(b.key);
      if (seg) b.pos = transform(b.pos, P[seg]);
    }
    for (const [k, v] of targets) if (k.endsWith(S) && segOf(k)) targets.set(k, transform(v, P[segOf(k)]));
    if (maleFit) for (const [k, f] of maleFit.fits) if (k.endsWith(S) && segOf(k)) f.T = compose(P[segOf(k)], f.T);
  }

  // The donor's own bones.
  const skeletal = conceptNamed("skeletal system");
  const bhGroup = (b) => {
    if (b.group === "head") return groupConcept("skull", skeletal);
    if (b.group === "thorax" && /^(rib|sternum)/.test(b.key)) return groupConcept("thoracic cage", skeletal);
    if (b.group === "foot") return group(b.side, "bone");
    if (/^(clavicle|scapula|humerus|radius|ulna) /.test(b.key)) return groupConcept(`bones of ${b.side} upper limb`, skeletal);
    return groupConcept(`bones of ${b.side} hand`, groupConcept(`bones of ${b.side} upper limb`, skeletal));
  };
  let added = 0;
  for (const b of bh.bones) {
    if (b.group === "spine" || b.group === "leg") continue; // the HRA has these
    if (b.partial && maleFit) continue; // humerus, radius, ulna: CT lacks the elbow; the fitted complete bone is used
    if (/^finger\d/.test(b.key) && maleFit) continue; // curled in the CT; straight male phalanges are used
    const ci = addConcept(b.name, `BH_${b.stem}`, bhGroup(b), { fixedId: `VHF-BH-${b.stem}` });
    const mesh = indexMesh(b.pos);
    const tris = mesh.idx.length / 3;
    elements.push({ k: `BH_${b.stem}`, c: ci, t: "bone", data: mesh, r: Math.min(0.14, 12000 / tris) });
    concepts[ci].own.push(elements.length - 1);
    added++;
  }
  console.log(`BoneHub: ${added} bones added`);

  if (male) {
    const female = elements
      .filter((e) => e.t !== "skin" && e.t !== "pregnancy")
      .map((e) => ({ cat: e.t === "reproductive" ? "organ" : e.t, name: concepts[e.c].name, pos: e.data ? e.data.pos : raw(e.k) }));
    // Abdominal wall: from the top of the iliac crests to the lowest point of the sternum.
    const ymax = (p) => { let m = -Infinity; for (let i = 1; i < p.length; i += 3) m = Math.max(m, p[i]); return m; };
    const ymin = (p) => { let m = Infinity; for (let i = 1; i < p.length; i += 3) m = Math.min(m, p[i]); return m; };
    const spine = [];
    for (const [k, v] of targets) if (/^(C|T|L)\d+$/.test(k)) spine.push(centroid(v));
    spine.push(centroid(targets.get("sacrum")));
    const trunk = { skin, spine, y0: Math.max(ymax(targets.get("hip L")), ymax(targets.get("hip R"))) - 0.03, y1: ymin(targets.get("sternum")) + 0.02 };
    // Vertices of the arms in the skin (below the armpits, where the arms stand apart).
    const arm = new Uint8Array(skinPos.length / 3);
    for (const side of ["left", "right"]) for (const sl of skinArmLine(skinPos, side)) for (const i of sl.ids) arm[i / 3] = 1;
    adapted = adaptMale(male, maleFit, female, log, { trunk, skin: { pos: skinPos, nor: skinNor, idx: skinIdx, arm } });
    // The Denver leg muscles were registered on the bones; where the illustrated HRA skin is
    // tighter than the cryosection muscles (calves), keep them inside it too.
    const inside = makeKeepInside({ pos: skinPos, nor: skinNor, idx: skinIdx, arm });
    let duMoved = 0;
    for (const e of elements) if (e.k.startsWith("DU_") && e.t === "muscle") {
      const r = inside(e.data.pos);
      e.data.pos = r.pos;
      duMoved += r.moved;
    }
    log(`Denver muscles: ${duMoved.toLocaleString()} vertices moved back inside the skin`);
    const PLURAL = { muscle: "muscles", nervous: "nerves", artery: "arteries", vein: "veins", cartilage: "cartilages", ligament: "ligaments", bone: "bones", organ: "organs" };
    const pns = groupConcept("peripheral nervous system", 0);
    const parentOf = {
      muscle: conceptNamed("muscle organ"), nervous: pns, artery: conceptNamed("circulatory system"), vein: conceptNamed("circulatory system"),
      cartilage: skeletal, ligament: skeletal, bone: skeletal, organ: 0,
    };
    const maleConcept = new Map();
    for (const a of adapted) {
      const g = groupConcept(`${PLURAL[a.cat]} of ${a.region}`, parentOf[a.cat]);
      let ci = maleConcept.get(a.concept.id);
      if (ci === undefined) {
        ci = addConcept(a.name, `M_${a.concept.id}`, g, { fixedId: `${a.concept.id}-m`, from: "male" });
        maleConcept.set(a.concept.id, ci);
      }
      elements.push({ k: `M_${a.k}`, c: ci, t: a.cat, data: { pos: a.pos, nor: a.nor, idx: a.idx }, r: 1 });
      concepts[ci].own.push(elements.length - 1);
    }
  }
}

// Unique ids: the ontology id when only one structure carries it, else the id plus the GLB node name.
const ontUse = new Map();
for (const c of concepts) if (c.ont) ontUse.set(c.ont, (ontUse.get(c.ont) ?? 0) + 1);
for (const c of concepts) {
  if (c.fixedId) {
    c.id = c.fixedId;
    continue;
  }
  const base = c.ont ? c.ont.replace(/^FMA:/, "FMA") : c.node.startsWith("DU_") ? "VHF" : "HRA";
  c.id = c.ont && ontUse.get(c.ont) === 1 ? base : `${base}-${c.node.replace(/^VH_F_|^Allen_|^Yao_|^DU_/, "")}`;
}
const seen = new Set();
for (const c of concepts) {
  if (seen.has(c.id)) throw new Error(`duplicate id ${c.id}`);
  seen.add(c.id);
}

// ---------------- geometry ----------------
// Many HRA meshes repeat a vertex for every triangle that uses it. Vertices at the same
// place (to 0.01 mm) are merged and their normals averaged, so the simplifier sees one
// connected surface; degenerate triangles left by the merge are dropped.
function weld(pos, nor, idx) {
  const map = new Map();
  const remap = new Uint32Array(pos.length / 3);
  const P = [];
  const N = [];
  for (let v = 0; v < remap.length; v++) {
    const key = `${Math.round(pos[v * 3] * 1e5)},${Math.round(pos[v * 3 + 1] * 1e5)},${Math.round(pos[v * 3 + 2] * 1e5)}`;
    let w = map.get(key);
    if (w === undefined) {
      w = P.length / 3;
      map.set(key, w);
      P.push(pos[v * 3], pos[v * 3 + 1], pos[v * 3 + 2]);
      N.push(0, 0, 0);
    }
    N[w * 3] += nor[v * 3];
    N[w * 3 + 1] += nor[v * 3 + 1];
    N[w * 3 + 2] += nor[v * 3 + 2];
    remap[v] = w;
  }
  const I = [];
  for (let t = 0; t < idx.length; t += 3) {
    const a = remap[idx[t]], b = remap[idx[t + 1]], c = remap[idx[t + 2]];
    if (a !== b && b !== c && a !== c) I.push(a, b, c);
  }
  return { pos: Float32Array.from(P), nor: Float32Array.from(N), idx: Uint32Array.from(I) };
}
let V = 0;
let T = 0;
const meshData = elements.map((e) => {
  if (e.data) {
    V += e.data.pos.length / 3;
    T += e.data.idx.length / 3;
    return e.data;
  }
  const prims = gltf.meshes[e.mesh].primitives;
  const pos = [];
  const nor = [];
  const idx = [];
  let base = 0;
  for (const p of prims) {
    if ((p.mode ?? 4) !== 4) throw new Error(`${e.k}: only triangle lists are supported`);
    const P = readAccessor(p.attributes.POSITION);
    const N = p.attributes.NORMAL !== undefined ? readAccessor(p.attributes.NORMAL) : null;
    const I = p.indices !== undefined ? readAccessor(p.indices) : Uint32Array.from({ length: P.length / 3 }, (_, i) => i);
    pos.push(P);
    nor.push(N ?? new Float32Array(P.length));
    idx.push(Uint32Array.from(I, (v) => v + base));
    base += P.length / 3;
  }
  const cat = (arrs, Ctor) => {
    const out = new Ctor(arrs.reduce((t, a) => t + a.length, 0));
    let o = 0;
    for (const a of arrs) out.set(a, o), (o += a.length);
    return out;
  };
  const m = weld(cat(pos, Float32Array), cat(nor, Float32Array), cat(idx, Uint32Array));
  V += m.pos.length / 3;
  T += m.idx.length / 3;
  return m;
});

// Body box from everything except the placenta, which the HRA places in front of the abdomen.
const box = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity];
elements.forEach((e, i) => {
  if (e.t === "pregnancy") return;
  const P = meshData[i].pos;
  for (let v = 0; v < P.length; v += 3)
    for (let a = 0; a < 3; a++) {
      if (P[v + a] < box[a]) box[a] = P[v + a];
      if (P[v + a] > box[a + 3]) box[a + 3] = P[v + a];
    }
});
const shift = [-(box[0] + box[3]) / 2, -box[1], -(box[2] + box[5]) / 2];

const posAll = new Float32Array(V * 3);
const norAll = new Int16Array(V * 3);
const idxAll = new Uint32Array(T * 3);
const full = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity];
let vo = 0;
let io = 0;
const r4 = (x) => Math.round(x * 1e4) / 1e4;
elements.forEach((e, i) => {
  const { pos, nor, idx } = meshData[i];
  const nv = pos.length / 3;
  const b = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity];
  for (let v = 0; v < nv; v++) {
    let nx = nor[v * 3], ny = nor[v * 3 + 1], nz = nor[v * 3 + 2];
    const len = Math.hypot(nx, ny, nz) || 1;
    nx /= len, ny /= len, nz /= len;
    for (let a = 0; a < 3; a++) {
      const x = pos[v * 3 + a] + shift[a];
      posAll[(vo + v) * 3 + a] = x;
      if (x < b[a]) b[a] = x;
      if (x > b[a + 3]) b[a + 3] = x;
    }
    norAll[(vo + v) * 3] = Math.round(nx * 32767);
    norAll[(vo + v) * 3 + 1] = Math.round(ny * 32767);
    norAll[(vo + v) * 3 + 2] = Math.round(nz * 32767);
  }
  for (let k = 0; k < idx.length; k++) idxAll[io + k] = idx[k] + vo;
  e.o = io;
  e.n = idx.length;
  e.b = b.map(r4);
  for (let a = 0; a < 3; a++) {
    full[a] = Math.min(full[a], b[a]);
    full[a + 3] = Math.max(full[a + 3], b[a + 3]);
  }
  vo += nv;
  io += idx.length;
});

// ---------------- concepts in the atlas format ----------------
const out = concepts.map((c) => ({ id: c.id, name: c.name, pp: c.parent >= 0 ? [c.parent] : [], pc: c.kids.slice(), ip: [], ic: [], el: [], ...(c.from ? { from: c.from } : {}) }));
function collect(ci) {
  const s = new Set(concepts[ci].own);
  for (const k of concepts[ci].kids) for (const e of collect(k)) s.add(e);
  out[ci].el = [...s].sort((a, b) => a - b);
  return out[ci].el;
}
collect(0);
for (const c of out) {
  const side = /^(left|right) /.exec(c.name);
  if (side) c.side = side[1];
}

// "By type": one group per layer, and within it left/right pairs under their shared name.
const isaRoots = [];
const TYPE_NAMES = {
  bone: "bone", cartilage: "cartilage", ligament: "ligament", muscle: "muscle", artery: "artery", vein: "vein",
  nervous: "nervous system", organ: "organ", reproductive: "female reproductive system", skin: "skin",
  lymph: "lymphatic system", pregnancy: "placenta",
};
const elCat = (ci) => {
  const n = {};
  for (const e of concepts[ci].own) n[elements[e].t] = (n[elements[e].t] ?? 0) + 1;
  return Object.entries(n).sort((a, b) => b[1] - a[1])[0]?.[0];
};
for (const t of Object.keys(CATEGORIES)) {
  const members = concepts.map((_, ci) => ci).filter((ci) => concepts[ci].own.length && elCat(ci) === t);
  if (!members.length) continue;
  const groupIdx = out.length;
  out.push({ id: `HRA-type-${t}`, name: TYPE_NAMES[t], pp: [], pc: [], ip: [], ic: [], el: [], synthetic: true });
  isaRoots.push(groupIdx);
  const byBase = new Map();
  for (const ci of members) {
    const base = out[ci].name.replace(/^(left|right) /, "");
    if (!byBase.has(base)) byBase.set(base, []);
    byBase.get(base).push(ci);
  }
  for (const [base, list] of byBase) {
    let child = list[0];
    if (list.length > 1) {
      child = out.length;
      out.push({ id: `HRA-type-${t}-${base.replace(/\W+/g, "-")}`, name: base, pp: [], pc: [], ip: [groupIdx], ic: list.slice(), el: [], synthetic: true });
      for (const ci of list) out[ci].ip.push(child);
      out[child].el = [...new Set(list.flatMap((ci) => out[ci].el))].sort((a, b) => a - b);
    } else out[child].ip.push(groupIdx);
    out[groupIdx].ic.push(child);
  }
  out[groupIdx].el = [...new Set(out[groupIdx].ic.flatMap((ci) => out[ci].el))].sort((a, b) => a - b);
}

// ---------------- write ----------------
const align = (n) => (n + 3) & ~3;
const pBytes = posAll.byteLength;
const nOff = align(pBytes);
const iOff = nOff + align(norAll.byteLength);
const bin = Buffer.alloc(iOff + idxAll.byteLength);
Buffer.from(posAll.buffer).copy(bin, 0);
Buffer.from(norAll.buffer).copy(bin, nOff);
Buffer.from(idxAll.buffer).copy(bin, iOff);

const index = {
  format: "open-anatomy-atlas/1",
  source: "hra-vhf",
  name: "Human Reference Atlas, Visible Human Female",
  version: "2.0",
  attribution: adapted
    ? "Human Reference Atlas 3D Reference Object Library (HuBMAP), Andreassen et al. 2023 (University of Denver), BoneHub Visible Human 3D Models (Alavi & Asseln, University of Twente) and BodyParts3D (DBCLS), based on the Visible Human Female (NLM), licensed under CC Attribution 4.0 International"
    : legs
    ? "Human Reference Atlas 3D Reference Object Library (HuBMAP) and Andreassen et al. 2023 (Center for Orthopaedic Biomechanics, University of Denver), Visible Human Female (NLM), licensed under CC Attribution 4.0 International"
    : "Human Reference Atlas 3D Reference Object Library (HuBMAP), Visible Human Female (NLM), licensed under CC Attribution 4.0 International",
  license: "CC BY 4.0",
  licenseUrl: "https://creativecommons.org/licenses/by/4.0/",
  sourceUrl: "https://humanatlas.io/3d-reference-library",
  notes: [
    "3D reference organs of the Human Reference Atlas (ccf-releases v2.0, 3d-vh-f-united.glb), built by medical illustrators from the NLM Visible Human Female, a 59-year-old woman: post-menopausal anatomy of one person.",
    "Names and FMA / UBERON ids from the ASCT+B to 3D crosswalk (v1.5); part-of hierarchy from the GLB node tree.",
    adapted
      ? "Female structures: reproductive organs, breasts, viscera, heart and great vessels, eyes, brain, spinal cord, pelvis, vertebrae and the lower limbs (HRA and Andreassen 2023), and the skull, mandible, ribs, sternum, shoulder girdles, hand and foot bones (BoneHub, from the same donor's CT). Everything else (muscles of the head, neck, trunk and upper limbs, peripheral nerves and most named vessels, ligaments, cartilages, teeth, and the stomach, oesophagus, adrenal and pituitary glands) is carried over from the male atlas and fitted to the female skeleton; those structures are marked from: \"male\" and are approximate."
      : legs
      ? "Covers the reproductive organs, breasts, viscera, heart and great vessels, eyes, brain, spinal cord, pelvis, vertebrae, the whole lower limbs (bones, muscles of hip, thigh and leg, joint cartilages) and knees. The skull, ribs, upper limbs, trunk and face muscles and peripheral nerves are not in these sources."
      : "Covers the reproductive organs, breasts, viscera, heart and great vessels, eyes, brain, spinal cord, pelvis, vertebrae and knees. Most of the skeleton (skull, ribs, limbs), skeletal muscles and peripheral nerves are not part of the HRA.",
    "Placed in atlas axes by translation only (feet on y = 0, centred in x and z); no mirroring.",
    ...(legs
      ? [
          `Lower-limb muscles, foot bones and joint cartilages: Andreassen TE et al., Three-dimensional lower extremity musculoskeletal geometry of the Visible Human Female and Male, Scientific Data 10:34 (2023), final 3D STL models (https://doi.org/10.56902/COB.vh.2022.1, CC BY 4.0). Bones, knee ligaments and rectus femoris that the HRA already models are taken from the HRA only.`,
          `The Denver models were registered to the HRA with similarity transforms fitted by ICP on shared bones (pelvis, each femur, each tibia with patella) and blended around the hip and knee. Residual RMS distance per bone, mm: ${Object.entries(legs.report).filter(([k]) => !k.includes("(deg)")).map(([k, v]) => `${k} ${v}`).join(", ")}.`,
          `The cadaver's feet are pointed; each foot (bones and talar cartilage) was turned about the ankle until its toes meet the HRA skin's: ${Object.entries(legs.report).filter(([k]) => k.includes("(deg)")).map(([k, v]) => `${k.replace(" dorsiflexion (deg)", "")} ${v}°`).join(", ")} of dorsiflexion. Leg muscles end at the ankle in this set (no long tendons into the foot).`,
        ]
      : []),
    ...(bh
      ? [
          `Skull, ribs, sternum, shoulder girdles and the bones of the hands and feet: BoneHub Visible Human 3D Models, Alavi & Asseln, University of Twente (2026), https://doi.org/10.57967/hf/10464, CC BY 4.0, segmented from the CT of the same Visible Human Female. Placed on the HRA by ICP on shared bones, RMS mm: ${Object.entries(bh.report).map(([k, v]) => `${k} ${v}`).join(", ")}. Its humerus, radius and ulna stop short of the elbow and its fingers are curled; those are taken from the male atlas, fitted to the female bones (hand bones on the female metacarpals). It has no costal cartilages and no hyoid.`,
          `The CT donor lies with the arms at the sides; the HRA skin holds them out. Each arm was turned at the shoulder, elbow and wrist onto the skin's arm (left ${armPose.left?.report ? Object.entries(armPose.left.report).map(([k, v]) => `${k} ${Math.round(v)}°`).join(", ") : "-"}; right ${armPose.right?.report ? Object.entries(armPose.right.report).map(([k, v]) => `${k} ${Math.round(v)}°`).join(", ") : "-"}), then refined so the bones sit inside the skin. Shoulder girdles and feet were moved by the small rigid turn and shift that keeps them inside the HRA skin: ${Object.entries(nudges).map(([k, v]) => `${k} ${v.turn}° / ${v.shift} mm`).join(", ")}.`,
        ]
      : []),
    ...(adapted
      ? [
          `Male template: BodyParts3D 4.3 (Database Center for Life Science, CC BY 4.0), as in this site's male atlas. Each male bone was fitted to its female counterpart with a similarity transform by symmetric ICP (${maleFit.fits.size} bones, median RMS ${(() => { const v = [...maleFit.fits.values()].filter((f) => !f.byMetacarpal).map((f) => f.rms * 1000).sort((a, b) => a - b); return v[v.length >> 1].toFixed(1); })()} mm). Soft tissue follows the bones by a blended warp (Gaussian weights on the distance to each bone, sigma 1.5 cm); the front of the abdomen is widened to the female skin, and everything is kept inside it. ${adapted.length} male meshes were carried over; male-only organs, the central nervous system, internal organs and vessels the female atlas already has were left out.`,
          "Limits: carried-over structures show male proportions moved onto a female skeleton, not the donor's own anatomy. The male source lacks some muscles too (e.g. rectus abdominis, masseter, temporalis, latissimus dorsi, most facial muscles), so they are missing here as well. Where the illustrated HRA skin and the CT bones disagree, small parts of bones (heels, thumb metacarpals) can show through the skin.",
        ]
      : []),
  ],
  categories: CATEGORIES,
  // Camera framing and section planes use the body; quantisation must also hold the placenta.
  bbox: box.map((v, a) => r4(v + shift[a % 3])),
  quantBox: full.map(r4),
  counts: { elements: elements.length, concepts: out.length, triangles: T, vertices: V, mirrored: 0 },
  buffers: { positions: [0, pBytes], normals: [nOff, norAll.byteLength], indices: [iOff, idxAll.byteLength] },
  elements: elements.map((e) => ({ k: e.k, c: e.c, t: e.t, o: e.o, n: e.n, b: e.b, ...(e.r ? { r: Math.round(e.r * 1e4) / 1e4 } : {}) })),
  concepts: out,
  roots: { partof: [0], isa: isaRoots },
};

fs.mkdirSync(args.out, { recursive: true });
fs.writeFileSync(path.join(args.out, "meshes.bin"), bin);
fs.writeFileSync(path.join(args.out, "index.json"), JSON.stringify(index));
const byCat = {};
for (const e of elements) byCat[e.t] = (byCat[e.t] ?? 0) + 1;
console.log(`${elements.length} meshes, ${out.length} structures, ${T.toLocaleString()} triangles, body box ${index.bbox.join(", ")}, all meshes ${index.quantBox.join(", ")}`);
console.log(byCat);
