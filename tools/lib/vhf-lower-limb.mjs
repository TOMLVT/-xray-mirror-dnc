// Lower-limb musculoskeletal geometry of the Visible Human Female (Andreassen et al. 2023,
// Center for Orthopaedic Biomechanics, University of Denver, CC BY 4.0), placed in the frame
// of the Human Reference Atlas female model. Both come from the same donor, so a similarity
// transform (rotation, uniform scale, translation) fitted on the bones present in both sets
// (hip bones, femurs, patellae, tibiae, sacrum) brings the legs onto the HRA pelvis and knees.
//
// Input: the "Final 3D STL Models" folder (Left/ and Right/ with VHF_<Side>_<Tissue>_<Name>_smooth.stl,
// millimetres, +Z superior, +Y anterior, patient's left on -X).
import fs from "node:fs";
import path from "node:path";
import { KDTree } from "./kdtree.mjs";

/** Binary or ASCII STL -> flat triangle positions (millimetres). */
export function readStl(file) {
  const b = fs.readFileSync(file);
  const n = b.length >= 84 ? b.readUInt32LE(80) : 0;
  if (84 + n * 50 !== b.length) {
    // ASCII ("solid ... facet normal ... vertex x y z ..."), as MeshLab wrote two of the files.
    const text = b.toString("latin1");
    if (!/^\s*solid/.test(text)) throw new Error(`${file}: not an STL file`);
    const v = [];
    for (const m of text.matchAll(/vertex\s+(\S+)\s+(\S+)\s+(\S+)/g)) v.push(+m[1], +m[2], +m[3]);
    if (!v.length || v.length % 9 || v.some(Number.isNaN)) throw new Error(`${file}: bad ASCII STL`);
    return Float32Array.from(v);
  }
  const pos = new Float32Array(n * 9);
  for (let t = 0; t < n; t++) for (let k = 0; k < 9; k++) pos[t * 9 + k] = b.readFloatLE(84 + t * 50 + 12 + k * 4);
  return pos;
}

/** Applies x' = s R x + t to flat xyz positions. */
export function transform(pos, { s, R, t }) {
  const out = new Float32Array(pos.length);
  for (let i = 0; i < pos.length; i += 3) {
    const x = pos[i], y = pos[i + 1], z = pos[i + 2];
    for (let a = 0; a < 3; a++) out[i + a] = s * (R[a][0] * x + R[a][1] * y + R[a][2] * z) + t[a];
  }
  return out;
}

/** Merges coincident vertices of a triangle soup and gives each vertex an area-weighted normal. */
export function indexMesh(soup) {
  const map = new Map();
  const P = [];
  const I = [];
  for (let v = 0; v < soup.length / 3; v++) {
    const key = `${Math.round(soup[v * 3] * 1e5)},${Math.round(soup[v * 3 + 1] * 1e5)},${Math.round(soup[v * 3 + 2] * 1e5)}`;
    let w = map.get(key);
    if (w === undefined) {
      w = P.length / 3;
      map.set(key, w);
      P.push(soup[v * 3], soup[v * 3 + 1], soup[v * 3 + 2]);
    }
    I.push(w);
  }
  const idx = [];
  for (let t = 0; t < I.length; t += 3) if (I[t] !== I[t + 1] && I[t + 1] !== I[t + 2] && I[t] !== I[t + 2]) idx.push(I[t], I[t + 1], I[t + 2]);
  const N = new Float32Array(P.length);
  for (let t = 0; t < idx.length; t += 3) {
    const [a, b, c] = [idx[t] * 3, idx[t + 1] * 3, idx[t + 2] * 3];
    const u = [P[b] - P[a], P[b + 1] - P[a + 1], P[b + 2] - P[a + 2]];
    const w = [P[c] - P[a], P[c + 1] - P[a + 1], P[c + 2] - P[a + 2]];
    const n = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]];
    for (const v of [a, b, c]) for (let k = 0; k < 3; k++) N[v + k] += n[k];
  }
  return { pos: Float32Array.from(P), nor: N, idx: Uint32Array.from(idx) };
}

// ---------------- similarity fit (Horn 1987, unit quaternions) ----------------
function jacobiEigen4(A) {
  const a = A.map((r) => r.slice());
  const V = [[1, 0, 0, 0], [0, 1, 0, 0], [0, 0, 1, 0], [0, 0, 0, 1]];
  for (let sweep = 0; sweep < 60; sweep++) {
    let off = 0;
    for (let p = 0; p < 4; p++) for (let q = p + 1; q < 4; q++) off += a[p][q] ** 2;
    if (off < 1e-20) break;
    for (let p = 0; p < 4; p++)
      for (let q = p + 1; q < 4; q++) {
        if (Math.abs(a[p][q]) < 1e-30) continue;
        const th = (a[q][q] - a[p][p]) / (2 * a[p][q]);
        const t = Math.sign(th || 1) / (Math.abs(th) + Math.sqrt(th * th + 1));
        const c = 1 / Math.sqrt(t * t + 1);
        const s = t * c;
        for (let k = 0; k < 4; k++) {
          const akp = a[k][p], akq = a[k][q];
          a[k][p] = c * akp - s * akq;
          a[k][q] = s * akp + c * akq;
        }
        for (let k = 0; k < 4; k++) {
          const apk = a[p][k], aqk = a[q][k];
          a[p][k] = c * apk - s * aqk;
          a[q][k] = s * apk + c * aqk;
        }
        for (let k = 0; k < 4; k++) {
          const vkp = V[k][p], vkq = V[k][q];
          V[k][p] = c * vkp - s * vkq;
          V[k][q] = s * vkp + c * vkq;
        }
      }
  }
  let best = 0;
  for (let i = 1; i < 4; i++) if (a[i][i] > a[best][best]) best = i;
  return [V[0][best], V[1][best], V[2][best], V[3][best]];
}

/** Best s, R, t with q ≈ s R p + t for paired points. */
export function fitSimilarity(src, dst) {
  const n = src.length / 3;
  const ps = [0, 0, 0], qs = [0, 0, 0];
  for (let i = 0; i < n; i++) for (let a = 0; a < 3; a++) (ps[a] += src[i * 3 + a] / n), (qs[a] += dst[i * 3 + a] / n);
  const S = [[0, 0, 0], [0, 0, 0], [0, 0, 0]];
  let pp = 0;
  for (let i = 0; i < n; i++) {
    const p = [0, 1, 2].map((a) => src[i * 3 + a] - ps[a]);
    const q = [0, 1, 2].map((a) => dst[i * 3 + a] - qs[a]);
    pp += p[0] ** 2 + p[1] ** 2 + p[2] ** 2;
    for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) S[r][c] += p[r] * q[c];
  }
  const [[xx, xy, xz], [yx, yy, yz], [zx, zy, zz]] = S;
  const N = [
    [xx + yy + zz, yz - zy, zx - xz, xy - yx],
    [yz - zy, xx - yy - zz, xy + yx, zx + xz],
    [zx - xz, xy + yx, -xx + yy - zz, yz + zy],
    [xy - yx, zx + xz, yz + zy, -xx - yy + zz],
  ];
  const [w, x, y, z] = jacobiEigen4(N);
  const R = [
    [w * w + x * x - y * y - z * z, 2 * (x * y - w * z), 2 * (x * z + w * y)],
    [2 * (x * y + w * z), w * w - x * x + y * y - z * z, 2 * (y * z - w * x)],
    [2 * (x * z - w * y), 2 * (y * z + w * x), w * w - x * x - y * y + z * z],
  ];
  let qRp = 0;
  for (let i = 0; i < n; i++) {
    const p = [0, 1, 2].map((a) => src[i * 3 + a] - ps[a]);
    for (let a = 0; a < 3; a++) qRp += (dst[i * 3 + a] - qs[a]) * (R[a][0] * p[0] + R[a][1] * p[1] + R[a][2] * p[2]);
  }
  const s = qRp / pp;
  const t = [0, 1, 2].map((a) => qs[a] - s * (R[a][0] * ps[0] + R[a][1] * ps[1] + R[a][2] * ps[2]));
  return { s, R, t };
}

const compose = (B, A) => ({
  // B(A(x)) = sB RB (sA RA x + tA) + tB
  s: B.s * A.s,
  R: [0, 1, 2].map((r) => [0, 1, 2].map((c) => B.R[r][0] * A.R[0][c] + B.R[r][1] * A.R[1][c] + B.R[r][2] * A.R[2][c])),
  t: [0, 1, 2].map((r) => B.s * (B.R[r][0] * A.t[0] + B.R[r][1] * A.t[1] + B.R[r][2] * A.t[2]) + B.t[r]),
});

function sample(pos, max) {
  const n = pos.length / 3;
  const step = Math.max(1, Math.floor(n / max));
  const out = [];
  for (let i = 0; i < n; i += step) out.push(pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2]);
  return Float32Array.from(out);
}

/**
 * Trimmed point-to-point ICP over paired bone sets: each source bone only matches its own
 * target bone. Returns the transform and the per-bone RMS distance after the fit (metres).
 */
export function registerBones(pairs, init, { iterations = 60, samples = 2500 } = {}) {
  const P = pairs.map((p) => {
    const dst = sample(p.dst, samples * 2);
    return { name: p.name, src: sample(p.src, samples), dst, tree: new KDTree(dst) };
  });
  let X = init;
  for (let it = 0; it < iterations; it++) {
    const A = [];
    const B = [];
    const d2all = [];
    const matches = [];
    for (const p of P) {
      const s = transform(p.src, X);
      for (let i = 0; i < s.length; i += 3) {
        const [j, best] = p.tree.nearest(s[i], s[i + 1], s[i + 2]);
        const bj = j * 3;
        matches.push([s[i], s[i + 1], s[i + 2], p.dst[bj], p.dst[bj + 1], p.dst[bj + 2], best]);
        d2all.push(best);
      }
    }
    d2all.sort((a, b) => a - b);
    const cut = d2all[Math.floor(d2all.length * 0.85)] * 1.0001; // drop the worst 15 % (parts one set lacks)
    for (const m of matches) if (m[6] <= cut) A.push(m[0], m[1], m[2]), B.push(m[3], m[4], m[5]);
    const step = fitSimilarity(Float32Array.from(A), Float32Array.from(B));
    X = compose(step, X);
    const moved = Math.abs(step.s - 1) + Math.hypot(...step.t);
    if (moved < 1e-7) break;
  }
  const rms = {};
  for (const p of P) {
    const s = transform(p.src, X);
    let sum = 0;
    for (let i = 0; i < s.length; i += 3) sum += p.tree.nearest(s[i], s[i + 1], s[i + 2])[1];
    rms[p.name] = Math.sqrt(sum / (s.length / 3));
  }
  return { transform: X, rms };
}

// ---------------- names ----------------
const NAMES = {
  Calcaneous: "calcaneus", Talus: "talus", Navicular: "navicular bone", Cuboid: "cuboid bone",
  MedialCuneiform: "medial cuneiform bone", IntermediateCuneiform: "intermediate cuneiform bone",
  LateralCuneiform: "lateral cuneiform bone", Phalanges: "metatarsals and toe phalanges",
  Femur: "femur", Tibia: "tibia", Fibula: "fibula", Patella: "patella", Pelvis: "hip bone", Sacrum: "sacrum", Coccyx: "coccyx",
  "cart:FemurHead": "articular cartilage of head of femur", "cart:PelvisAcetabulum": "articular cartilage of acetabulum",
  "cart:Patella": "articular cartilage of patella", "cart:Talus": "articular cartilage of talus",
  "cart:TibiaDistal": "articular cartilage of distal tibia", "cart:TibiaLateral": "articular cartilage of lateral tibial plateau",
  "cart:TibiaMedial": "articular cartilage of medial tibial plateau", "cart:FemurDistal": "articular cartilage of distal femur",
  "lig:ACL": "anterior cruciate ligament", "lig:PCL": "posterior cruciate ligament",
  "lig:LCL": "fibular collateral ligament", "lig:MCL": "tibial collateral ligament",
  AdductorBrevis: "adductor brevis", AdductorLongus: "adductor longus", AdductorMagnus: "adductor magnus",
  BicepsFemorisLong: "long head of biceps femoris", BicepsFemorisLongHead: "long head of biceps femoris",
  BicepsFemorisShort: "short head of biceps femoris", BicepsFemorisShortHead: "short head of biceps femoris",
  ExtensorDigitorumLongus: "extensor digitorum longus", ExtensorHallucisLongus: "extensor hallucis longus",
  FlexorDigitorumLongus: "flexor digitorum longus", FlexorHallucisLongus: "flexor hallucis longus",
  GastrocnemiusLateral: "lateral head of gastrocnemius", GastrocnemiusMedial: "medial head of gastrocnemius",
  GluteusMaximus: "gluteus maximus", GluteusMedius: "gluteus medius", GluteusMinimus: "gluteus minimus",
  Gracilis: "gracilis", Illiacus: "iliacus", InferiorGemellus: "inferior gemellus", SuperiorGemellus: "superior gemellus",
  ObturatorExternus: "obturator externus", ObturatorInternus: "obturator internus", Pectineus: "pectineus",
  PeroneusLongus: "fibularis longus", Piriformis: "piriformis", Plantaris: "plantaris", Popliteus: "popliteus",
  PsoasMajor: "psoas major", QuadratusFemoris: "quadratus femoris", QuadratisFemoris: "quadratus femoris",
  RectusFemoris: "rectus femoris", Sartorius: "sartorius", Semimembranosus: "semimembranosus",
  Semitendinosus: "semitendinosus", Semitendonosus: "semitendinosus", Soleus: "soleus",
  TensorFasciaeLatae: "tensor fasciae latae", TibialisAnterior: "tibialis anterior", TibialisPosterior: "tibialis posterior",
  VastusIntermedius: "vastus intermedius", VastusLateralis: "vastus lateralis", VastusMedialis: "vastus medialis",
};

/** Every STL of the set: { file, side: "left"|"right", tissue, part, name }. */
export function listLowerLimb(dir) {
  const out = [];
  for (const sub of ["Left", "Right"]) {
    const d = path.join(dir, sub);
    if (!fs.existsSync(d)) throw new Error(`${d} is missing: pass the "Final 3D STL Models" folder`);
    for (const f of fs.readdirSync(d).sort()) {
      const m = /^VHF_(Left|Right)_(Bone|Muscle|Cartilage|Ligament)_(\w+?)_smooth\.stl$/.exec(f);
      if (!m) continue;
      const side = m[1].toLowerCase();
      const tissue = m[2].toLowerCase();
      const part = m[3];
      const key = tissue === "cartilage" ? `cart:${part}` : tissue === "ligament" ? `lig:${part}` : part;
      const base = NAMES[key];
      if (!base) throw new Error(`no name for ${f}`);
      // The sacrum and coccyx come once, in the Left folder: they are midline bones.
      const midline = part === "Sacrum" || part === "Coccyx";
      out.push({ file: path.join(d, f), side: midline ? null : side, tissue, part, name: midline ? base : `${side} ${base}` });
    }
  }
  return out;
}

// ---------------- placing the set in the HRA frame ----------------
const centroid = (p) => [0, 1, 2].map((a) => {
  let s = 0;
  for (let i = a; i < p.length; i += 3) s += p[i];
  return s / (p.length / 3);
});
const concat = (arrs) => {
  const o = new Float32Array(arrs.reduce((t, x) => t + x.length, 0));
  let k = 0;
  for (const x of arrs) o.set(x, k), (k += x.length);
  return o;
};
const smooth = (a, b, x) => {
  const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** Structures the HRA already models; the Denver copies are left out so nothing is drawn twice. */
export const COVERED_BY_HRA = new Set([
  "bone:Femur", "bone:Tibia", "bone:Fibula", "bone:Patella", "bone:Pelvis", "bone:Sacrum", "bone:Coccyx",
  "muscle:RectusFemoris", "cartilage:FemurDistal",
  "ligament:ACL", "ligament:PCL", "ligament:LCL", "ligament:MCL",
]);

/**
 * Registers the lower-limb set to the HRA (same donor, but the legs were posed differently):
 * one similarity transform for the pelvis, one for each thigh and one for each leg and foot,
 * fitted on the bones both sets share. Vertices are blended between neighbouring transforms
 * around the hip and knee (linear blend skinning), so muscles crossing a joint stay whole.
 *
 * hra(name) returns raw HRA positions of a GLB node. Returns the parts to add, as indexed
 * meshes in the HRA frame, and the fit report.
 */
export function placeLowerLimb(dir, hra, log = () => {}) {
  const parts = listLowerLimb(dir);
  const get = (tissue, part, side) => parts.find((d) => d.tissue === tissue && d.part === part && (d.side === side || d.side === null));
  const stl = new Map(parts.map((p) => [p.file, readStl(p.file)]));
  const src = (tissue, part, side) => stl.get(get(tissue, part, side).file);
  const hip = (S) => concat(["ilium", "ischium", "pubis"].map((b) => hra(`VH_F_${b}_compact_bone_${S}`)));
  const S = { left: "L", right: "R" };
  const pair = (name, tissue, part, side, dst) => ({ name, src: src(tissue, part, side), dst });

  // Start: DU axes (mm, +Z up, +Y anterior, left on -X) turned into HRA axes, centroids matched.
  const R = [[-1, 0, 0], [0, 0, 1], [0, 1, 0]];
  const pelvisPairs = [
    pair("left hip bone", "bone", "Pelvis", "left", hip("L")),
    pair("right hip bone", "bone", "Pelvis", "right", hip("R")),
    pair("sacrum", "bone", "Sacrum", null, hra("VH_F_sacrum")),
  ];
  const cs = centroid(concat(pelvisPairs.map((p) => p.src)));
  const cd = centroid(concat(pelvisPairs.map((p) => p.dst)));
  const init = { s: 0.001, R, t: [0, 1, 2].map((a) => cd[a] - 0.001 * (R[a][0] * cs[0] + R[a][1] * cs[1] + R[a][2] * cs[2])) };
  const report = {};
  const fit = (label, pairs, start) => {
    const r = registerBones(pairs, start, { iterations: 60, samples: 1500 });
    for (const [k, v] of Object.entries(r.rms)) report[k] = Math.round(v * 1e4) / 10; // mm
    log(`${label}: scale ${r.transform.s.toFixed(6)}, RMS ${Object.entries(r.rms).map(([k, v]) => `${k} ${(v * 1000).toFixed(1)} mm`).join(", ")}`);
    return r.transform;
  };
  const trunk = fit("pelvis", pelvisPairs, init);
  const limb = {};
  for (const side of ["left", "right"]) {
    const thigh = fit(`${side} thigh`, [pair(`${side} femur`, "bone", "Femur", side, hra(`VH_F_femur_${S[side]}`))], trunk);
    const shank = fit(`${side} leg`, [
      pair(`${side} tibia`, "bone", "Tibia", side, hra(`VH_F_tibia_${S[side]}`)),
      pair(`${side} patella`, "bone", "Patella", side, hra(`VH_F_patella_${S[side]}`)),
    ], thigh);
    // Joint centres in the Denver frame: head of femur, and the middle of the knee joint surfaces.
    const hipC = centroid(src("cartilage", "FemurHead", side));
    const knee = centroid(concat(["FemurDistal", "TibiaLateral", "TibiaMedial"].map((p) => src("cartilage", p, side))));
    limb[side] = { thigh, shank, hipC, axis: [0, 1, 2].map((a) => knee[a] - hipC[a]) };
  }

  const place = (pos, side) => {
    const L = limb[side];
    const a2 = L.axis[0] ** 2 + L.axis[1] ** 2 + L.axis[2] ** 2;
    const A = transform(pos, trunk);
    const B = transform(pos, L.thigh);
    const C = transform(pos, L.shank);
    const out = new Float32Array(pos.length);
    for (let i = 0; i < pos.length; i += 3) {
      // Position along the femur: 0 at the hip centre, 1 at the knee.
      const u = ((pos[i] - L.hipC[0]) * L.axis[0] + (pos[i + 1] - L.hipC[1]) * L.axis[1] + (pos[i + 2] - L.hipC[2]) * L.axis[2]) / a2;
      const wc = smooth(0.92, 1.06, u);
      const wa = 1 - smooth(-0.06, 0.08, u);
      const wb = Math.max(0, 1 - wa - wc);
      for (let k = 0; k < 3; k++) out[i + k] = wa * A[i + k] + wb * B[i + k] + wc * C[i + k];
    }
    return out;
  };

  // The cadaver's feet are pointed (plantar flexed); the HRA skin stands on flat feet. Each foot
  // is turned about the ankle's left-right axis until the toes point where the skin's toes are.
  const FOOT = new Set(["Calcaneous", "Talus", "Navicular", "Cuboid", "MedialCuneiform", "IntermediateCuneiform", "LateralCuneiform", "Phalanges"]);
  const isFoot = (p) => (p.tissue === "bone" && FOOT.has(p.part)) || (p.tissue === "cartilage" && p.part === "Talus");
  const skin = hra("VH_F_skin");
  const foot = {};
  for (const side of ["left", "right"]) {
    const ankle = centroid(place(src("cartilage", "TibiaDistal", side), side));
    const tip = (pts, keep) => {
      let best = null;
      for (let i = 0; i < pts.length; i += 3) if (keep(pts, i) && (!best || pts[i + 2] > best[2])) best = [pts[i], pts[i + 1], pts[i + 2]];
      return best;
    };
    const near = (pts, i) => Math.abs(pts[i] - ankle[0]) < 0.07 && pts[i + 1] < ankle[1];
    const skinToe = tip(skin, near);
    const boneToe = tip(place(src("bone", "Phalanges", side), side), () => true);
    const ang = (p) => Math.atan2(p[1] - ankle[1], p[2] - ankle[2]);
    const angle = ang(skinToe) - ang(boneToe);
    foot[side] = { ankle, angle };
    report[`${side} foot dorsiflexion (deg)`] = Math.round((angle * 180) / Math.PI * 10) / 10;
    log(`${side} foot turned ${(angle * 180 / Math.PI).toFixed(1)} deg about the ankle to stand flat in the HRA skin`);
  }
  const turnFoot = (pos, side) => {
    const { ankle, angle } = foot[side];
    const c = Math.cos(angle), s = Math.sin(angle);
    const out = new Float32Array(pos.length);
    for (let i = 0; i < pos.length; i += 3) {
      const y = pos[i + 1] - ankle[1], z = pos[i + 2] - ankle[2];
      out[i] = pos[i];
      out[i + 1] = ankle[1] + c * y + s * z;
      out[i + 2] = ankle[2] - s * y + c * z;
    }
    return out;
  };

  const out = [];
  for (const p of parts) {
    if (COVERED_BY_HRA.has(`${p.tissue}:${p.part}`)) continue;
    const placed = place(stl.get(p.file), p.side);
    out.push({ ...p, mesh: indexMesh(isFoot(p) ? turnFoot(placed, p.side) : placed) });
  }
  return {
    parts: out,
    report,
    transforms: { pelvis: trunk, left: { thigh: limb.left.thigh, leg: limb.left.shank }, right: { thigh: limb.right.thigh, leg: limb.right.shank } },
    /** Places foot geometry given in the Denver frame (mm) the way the Denver foot bones were placed. */
    placeFoot: (pos, side) => turnFoot(place(pos, side), side),
    /** Raw Denver geometry (mm) of one model, e.g. ("bone", "Talus", "left"). */
    source: (tissue, part, side) => src(tissue, part, side),
  };
}
