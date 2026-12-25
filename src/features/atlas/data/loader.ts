// Atlas sources and loading. The compact atlas ships with the app (works
// offline and on Vercel); the full-resolution atlases are streamed on demand
// from the Open Anatomy Atlas site, which serves them with CORS.
import { MeshoptDecoder } from "meshoptimizer/decoder";
import type { AtlasIndex, GlossaryEntry } from "./model";
import type { AtlasGeometry } from "../viewer/renderer";

export interface AtlasSource {
  id: string;
  base: string;
  /** Shipped with this app (false = streamed from the internet). */
  local: boolean;
  size: string;
  licence: string;
  /** Whose body the atlas shows. */
  sex: Sex;
}

export type Sex = "male" | "female";

const OAA_DATA = "https://cognitionlabsnuc.github.io/open-anatomy-atlas/data/";

export const ATLAS_SOURCES: readonly AtlasSource[] = [
  { id: "bp3d43-lite", base: "./atlas/bp3d43-lite/", local: true, size: "16 MB", licence: "CC BY 4.0", sex: "male" },
  { id: "hra-vhf-lite", base: "./atlas/hra-vhf-lite/", local: true, size: "20 MB", licence: "CC BY 4.0", sex: "female" },
  { id: "bp3d43", base: `${OAA_DATA}bp3d43/`, local: false, size: "192 MB", licence: "CC BY 4.0", sex: "male" },
  { id: "zanatomy", base: `${OAA_DATA}zanatomy/`, local: false, size: "213 MB", licence: "CC BY-SA 4.0", sex: "male" },
];

export const DEFAULT_SOURCE = "bp3d43-lite";
/** The atlas each sex opens with. */
export const DEFAULT_BY_SEX: Record<Sex, string> = { male: "bp3d43-lite", female: "hra-vhf-lite" };

export function sourceById(id: string | null | undefined): AtlasSource | undefined {
  return ATLAS_SOURCES.find((s) => s.id === id);
}

export interface LoadedAtlas {
  source: AtlasSource;
  index: AtlasIndex & { buffers: unknown; parts?: { file: string; size: number }[]; quant?: { min: number[]; extent: number[] } };
  geometry: AtlasGeometry;
  glossary: Record<string, GlossaryEntry> | null;
}

export type Progress = (loadedBytes: number, totalBytes: number) => void;

async function readBody(res: Response, onBytes: (n: number) => void): Promise<Uint8Array> {
  if (!res.body?.getReader) {
    const buf = new Uint8Array(await res.arrayBuffer());
    onBytes(buf.length);
    return buf;
  }
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let n = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    n += value.length;
    onBytes(value.length);
  }
  const out = new Uint8Array(n);
  let o = 0;
  for (const c of chunks) {
    out.set(c, o);
    o += c.length;
  }
  return out;
}

interface LiteBuffers {
  codec: "meshopt";
  positions: [number, number, number, number];
  normals: [number, number, number, number];
  indices: [number, number, number, number];
}
interface RawBuffers {
  positions: [number, number];
  normals: [number, number];
  indices: [number, number];
}

/** Turns the downloaded bytes into GPU-ready arrays, for both atlas formats. */
export async function decodeGeometry(index: LoadedAtlas["index"], bin: Uint8Array): Promise<AtlasGeometry> {
  const b = index.buffers as LiteBuffers | RawBuffers;
  if ("codec" in b && b.codec === "meshopt") {
    await MeshoptDecoder.ready;
    const [po, pl, pc, ps] = b.positions;
    const [no, nl, nc, ns] = b.normals;
    const [io, il, ic] = b.indices;
    const pos = new Uint8Array(pc * ps);
    MeshoptDecoder.decodeVertexBuffer(pos, pc, ps, bin.subarray(po, po + pl));
    const nor = new Uint8Array(nc * ns);
    MeshoptDecoder.decodeVertexBuffer(nor, nc, ns, bin.subarray(no, no + nl));
    const idx = new Uint8Array(ic * 4);
    MeshoptDecoder.decodeIndexBuffer(idx, ic, 4, bin.subarray(io, io + il));
    return {
      positions: new Uint16Array(pos.buffer),
      positionSize: 4,
      normals: new Int8Array(nor.buffer),
      normalSize: 4,
      indices: new Uint32Array(idx.buffer),
      quant: index.quant,
    };
  }
  const raw = b as RawBuffers;
  const buf = bin.byteOffset === 0 && bin.byteLength === bin.buffer.byteLength ? bin.buffer : bin.slice().buffer;
  const [po, pl] = raw.positions;
  const [no, nl] = raw.normals;
  const [io, il] = raw.indices;
  return {
    positions: new Float32Array(buf, po, pl / 4),
    positionSize: 3,
    normals: new Int16Array(buf, no, nl / 2),
    normalSize: 3,
    indices: new Uint32Array(buf, io, il / 4),
  };
}

/** Bytes the index says meshes.bin must hold. */
export function expectedBinSize(index: LoadedAtlas["index"]): number {
  const b = index.buffers as Record<string, unknown>;
  let end = 0;
  for (const k of ["positions", "normals", "indices"]) {
    const v = b[k] as number[] | undefined;
    if (v) end = Math.max(end, v[0] + v[1]);
  }
  return end;
}

async function fetchParts(
  source: AtlasSource,
  parts: { file: string; size: number }[],
  cache: RequestCache,
  onProgress: Progress,
): Promise<Uint8Array> {
  let total = parts.reduce((t, p) => t + p.size, 0);
  let got = 0;
  const tick = (k: number): void => {
    got += k;
    onProgress(got, Math.max(total, got));
  };
  const pieces = await Promise.all(
    parts.map(async (p) => {
      const res = await fetch(source.base + p.file, { cache });
      if (!res.ok) throw new Error(`Atlas mesh file is missing: ${p.file}`);
      if (!p.size) total += Number(res.headers.get("content-length") ?? 0);
      return readBody(res, tick);
    }),
  );
  if (pieces.length === 1) return pieces[0];
  const bin = new Uint8Array(pieces.reduce((t, x) => t + x.length, 0));
  let o = 0;
  for (const x of pieces) {
    bin.set(x, o);
    o += x.length;
  }
  return bin;
}

export async function fetchAtlas(source: AtlasSource, onProgress: Progress): Promise<LoadedAtlas> {
  const base = source.base;
  const cache: RequestCache = source.local ? "no-cache" : "default";
  const r = await fetch(`${base}index.json`, { cache });
  if (!r.ok) throw new Error(`No atlas at ${base} (HTTP ${r.status})`);
  const index = (await r.json()) as LoadedAtlas["index"];
  // Large atlases on static hosting are split into parts (GitHub limits single files).
  const parts = index.parts ?? [{ file: "meshes.bin", size: 0 }];
  const want = expectedBinSize(index);
  let bin = await fetchParts(source, parts, cache, onProgress);
  if (bin.length < want) {
    // A truncated or partial (range) response in the HTTP cache: fetch again from the network.
    bin = await fetchParts(source, parts, "reload", onProgress);
    if (bin.length < want) throw new Error(`Atlas mesh data is incomplete (${bin.length} of ${want} bytes)`);
  }
  let glossary: Record<string, GlossaryEntry> | null = null;
  try {
    const g = await fetch(`${base}glossary.json`, { cache });
    if (g.ok) glossary = (await g.json()) as Record<string, GlossaryEntry>;
  } catch {
    /* optional */
  }
  const geometry = await decodeGeometry(index, bin);
  return { source, index, geometry, glossary };
}
