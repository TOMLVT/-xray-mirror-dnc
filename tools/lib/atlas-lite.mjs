// Reads a compact "xray-atlas-lite/1" atlas (index.json + meshes.bin, meshopt codec) back into
// float geometry, one mesh per element: positions in metres, unit normals, local indices.
import fs from "node:fs";
import path from "node:path";
import { MeshoptDecoder } from "meshoptimizer";

export async function readLiteAtlas(dir) {
  const index = JSON.parse(fs.readFileSync(path.join(dir, "index.json"), "utf8"));
  if (index.format !== "xray-atlas-lite/1" || index.buffers.codec !== "meshopt") throw new Error(`${dir}: not a meshopt lite atlas`);
  await MeshoptDecoder.ready;
  const bin = fs.readFileSync(path.join(dir, "meshes.bin"));
  const [po, pl, pc, ps] = index.buffers.positions;
  const [no, nl, nc, ns] = index.buffers.normals;
  const [io, il, ic] = index.buffers.indices;
  const pos = new Uint8Array(pc * ps);
  MeshoptDecoder.decodeVertexBuffer(pos, pc, ps, bin.subarray(po, po + pl));
  const nor = new Uint8Array(nc * ns);
  MeshoptDecoder.decodeVertexBuffer(nor, nc, ns, bin.subarray(no, no + nl));
  const idx = new Uint8Array(ic * 4);
  MeshoptDecoder.decodeIndexBuffer(idx, ic, 4, bin.subarray(io, io + il));
  const Q = new Uint16Array(pos.buffer);
  const N = new Int8Array(nor.buffer);
  const I = new Uint32Array(idx.buffer);
  const { min, extent } = index.quant;

  /** Geometry of element e: { pos, nor, idx } with indices local to the mesh. */
  const mesh = (e) => {
    const el = index.elements[e];
    const src = I.subarray(el.o, el.o + el.n);
    let lo = Infinity, hi = -1;
    for (const v of src) (lo = Math.min(lo, v)), (hi = Math.max(hi, v));
    const n = hi - lo + 1;
    const P = new Float32Array(n * 3);
    const M = new Float32Array(n * 3);
    for (let v = 0; v < n; v++)
      for (let a = 0; a < 3; a++) {
        P[v * 3 + a] = min[a] + (Q[(lo + v) * 4 + a] / 65535) * extent[a];
        M[v * 3 + a] = N[(lo + v) * 4 + a] / 127;
      }
    return { pos: P, nor: M, idx: Uint32Array.from(src, (v) => v - lo) };
  };
  return { index, mesh };
}
