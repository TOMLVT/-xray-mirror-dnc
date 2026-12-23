#!/usr/bin/env node
// Builds the compact "lite" anatomy atlas served by atlas.html from a full
// Open Anatomy Atlas build (format "open-anatomy-atlas/1": index.json +
// meshes.bin or meshes.part*.bin, positions f32 / normals i16 / indices u32).
//
//   node tools/build-atlas.mjs --in <dir with index.json> --out public/atlas/bp3d43-lite [--ratio 0.14]
//
// Every mesh is simplified with meshoptimizer (kept vertices keep their
// original normals), positions are quantised to 16 bits inside the body box,
// normals to 8 bits, and the three streams are packed with the meshopt
// vertex/index codecs. The result is "xray-atlas-lite/1": index.json + meshes.bin.
import fs from "node:fs";
import path from "node:path";
import { MeshoptSimplifier, MeshoptEncoder } from "meshoptimizer";

const args = Object.fromEntries(
  process.argv.slice(2).reduce((acc, a, i, all) => {
    if (a.startsWith("--")) acc.push([a.slice(2), all[i + 1] && !all[i + 1].startsWith("--") ? all[i + 1] : "1"]);
    return acc;
  }, []),
);
if (!args.in || !args.out) {
  console.error("usage: node tools/build-atlas.mjs --in <full atlas dir> --out <lite dir> [--ratio 0.14] [--glossary <glossary.json>]");
  process.exit(2);
}
const RATIO = Number(args.ratio ?? 0.14);
const MIN_TRIS = Number(args.min ?? 48);
const MAX_ERR = Number(args.error ?? 0.004);

await MeshoptSimplifier.ready;
await MeshoptEncoder.ready;

const index = JSON.parse(fs.readFileSync(path.join(args.in, "index.json"), "utf8"));
const parts = index.parts ?? [{ file: "meshes.bin" }];
const bin = Buffer.concat(parts.map((p) => fs.readFileSync(path.join(args.in, p.file))));
const ab = bin.buffer.slice(bin.byteOffset, bin.byteOffset + bin.byteLength);
const [po, pl] = index.buffers.positions;
const [no, nl] = index.buffers.normals;
const [io, il] = index.buffers.indices;
const P = new Float32Array(ab, po, pl / 4);
const N = new Int16Array(ab, no, nl / 2);
const I = new Uint32Array(ab, io, il / 4);

// [minx,miny,minz,maxx,maxy,maxz] metres; quantBox, when given, also holds meshes outside the body box.
const box = index.quantBox ?? index.bbox;
const pad = 0.002;
const qMin = [box[0] - pad, box[1] - pad, box[2] - pad];
const qExt = [box[3] - box[0] + 2 * pad, box[4] - box[1] + 2 * pad, box[5] - box[2] + 2 * pad];

const outPos = [];
const outNor = [];
const outIdx = [];
let V = 0;
let T = 0;
const elements = [];
const started = Date.now();

for (let ei = 0; ei < index.elements.length; ei++) {
  const e = index.elements[ei];
  const src = I.subarray(e.o, e.o + e.n);
  let vmin = Infinity;
  let vmax = -1;
  for (let k = 0; k < src.length; k++) {
    const v = src[k];
    if (v < vmin) vmin = v;
    if (v > vmax) vmax = v;
  }
  const nv = vmax - vmin + 1;
  const pos = P.slice(vmin * 3, (vmax + 1) * 3);
  const local = new Uint32Array(src.length);
  for (let k = 0; k < src.length; k++) local[k] = src[k] - vmin;

  const tris = src.length / 3;
  // e.r: a per-mesh ratio from the converter (1 = already simplified, keep as is).
  const target = Math.max(MIN_TRIS, Math.round(tris * (e.r ?? RATIO))) * 3;
  let simp = local;
  if (target < local.length) {
    // Error is relative to the mesh extent; small vessels and nerves keep
    // their shape because MIN_TRIS floors the budget.
    const [s] = MeshoptSimplifier.simplify(local, pos, 3, target, MAX_ERR, ["Prune"]);
    if (s.length >= 3) simp = s;
  }
  const opt = simp;
  // Compact the kept vertices.
  const remap = new Int32Array(nv).fill(-1);
  let kept = 0;
  const order = [];
  for (let k = 0; k < opt.length; k++) {
    const v = opt[k];
    if (remap[v] < 0) {
      remap[v] = kept++;
      order.push(v);
    }
  }
  const qp = new Uint16Array(kept * 4);
  const qn = new Int8Array(kept * 4);
  for (let j = 0; j < kept; j++) {
    const v = order[j];
    for (let a = 0; a < 3; a++) {
      const t = (pos[v * 3 + a] - qMin[a]) / qExt[a];
      qp[j * 4 + a] = Math.max(0, Math.min(65535, Math.round(t * 65535)));
      const nn = N[(vmin + v) * 3 + a] / 32767;
      qn[j * 4 + a] = Math.max(-127, Math.min(127, Math.round(nn * 127)));
    }
  }
  const qi = new Uint32Array(opt.length);
  for (let k = 0; k < opt.length; k++) qi[k] = remap[opt[k]] + V;
  outPos.push(qp);
  outNor.push(qn);
  outIdx.push(qi);
  const el = { k: e.k, c: e.c, t: e.t, o: T * 3, n: qi.length, b: e.b };
  if (e.m) el.m = 1;
  elements.push(el);
  V += kept;
  T += qi.length / 3;
  if (ei % 200 === 0) process.stdout.write(`\r${ei}/${index.elements.length} meshes, ${T.toLocaleString()} triangles`);
}

const cat = (arrs, Ctor, len) => {
  const out = new Ctor(len);
  let o = 0;
  for (const a of arrs) {
    out.set(a, o);
    o += a.length;
  }
  return out;
};
const posAll = cat(outPos, Uint16Array, V * 4);
const norAll = cat(outNor, Int8Array, V * 4);
const idxAll = cat(outIdx, Uint32Array, T * 3);

const encPos = MeshoptEncoder.encodeVertexBuffer(new Uint8Array(posAll.buffer), V, 8);
const encNor = MeshoptEncoder.encodeVertexBuffer(new Uint8Array(norAll.buffer), V, 4);
const encIdx = MeshoptEncoder.encodeIndexBuffer(new Uint8Array(idxAll.buffer), T * 3, 4);

const align = (n) => (n + 3) & ~3;
const offPos = 0;
const offNor = align(encPos.length);
const offIdx = offNor + align(encNor.length);
const total = offIdx + encIdx.length;
const out = new Uint8Array(total);
out.set(encPos, offPos);
out.set(encNor, offNor);
out.set(encIdx, offIdx);

// Concepts: keep the hierarchy, drop nothing the viewer needs.
const glossary = args.glossary ? JSON.parse(fs.readFileSync(args.glossary, "utf8")) : null;

const lite = {
  format: "xray-atlas-lite/1",
  source: index.source,
  name: index.name,
  version: index.version,
  variant: "lite",
  attribution: index.attribution,
  license: index.license,
  licenseUrl: index.licenseUrl,
  sourceUrl: index.sourceUrl,
  notes: [
    ...(index.notes ?? []),
    `Simplified for the web by X-Ray Mirror (meshoptimizer, about ${Math.round(RATIO * 100)}% of the original triangles); names, FMA IDs and hierarchy unchanged.`,
  ],
  builtAt: new Date().toISOString(),
  categories: index.categories,
  bbox: index.bbox,
  quant: { min: qMin, extent: qExt },
  counts: { ...index.counts, triangles: T, vertices: V, sourceTriangles: index.counts.triangles },
  buffers: {
    codec: "meshopt",
    positions: [offPos, encPos.length, V, 8],
    normals: [offNor, encNor.length, V, 4],
    indices: [offIdx, encIdx.length, T * 3, 4],
  },
  elements,
  concepts: index.concepts,
  roots: index.roots,
};

fs.mkdirSync(args.out, { recursive: true });
fs.writeFileSync(path.join(args.out, "meshes.bin"), out);
fs.writeFileSync(path.join(args.out, "index.json"), JSON.stringify(lite));
if (glossary) fs.writeFileSync(path.join(args.out, "glossary.json"), JSON.stringify(glossary));
console.log(
  `\nDone in ${((Date.now() - started) / 1000).toFixed(1)} s: ${elements.length} meshes, ${T.toLocaleString()} triangles ` +
    `(${((T / index.counts.triangles) * 100).toFixed(1)}% of ${index.counts.triangles.toLocaleString()}), ${V.toLocaleString()} vertices, ` +
    `meshes.bin ${(total / 1048576).toFixed(1)} MB (pos ${(encPos.length / 1048576).toFixed(1)}, nor ${(encNor.length / 1048576).toFixed(1)}, idx ${(encIdx.length / 1048576).toFixed(1)})`,
);
