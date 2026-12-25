import * as THREE from "three";
import type { AnatomyMeta, MeshMeta } from "@/types/common.types";

export type AnatomyGeometries = Record<string, THREE.BufferGeometry>;

/** Decode the quantized uint16 mesh blob described by `meta.meshes`. */
export function decodeMeshes(meta: AnatomyMeta, buffer: ArrayBuffer): AnatomyGeometries {
  const view = new DataView(buffer);
  const out: AnatomyGeometries = {};
  for (const m of meta.meshes) {
    out[m.name] = decodeMesh(m, view);
  }
  return out;
}

function decodeMesh(m: MeshMeta, view: DataView): THREE.BufferGeometry {
  const vertexCount = m.nv * 3;
  const pos = new Float32Array(vertexCount);
  for (let i = 0; i < vertexCount; i++) {
    const axis = i % 3;
    const q = view.getUint16(m.offV + i * 2, true);
    pos[i] = m.min[axis] + (q / 65535) * m.size[axis];
  }

  const index = new Uint16Array(m.ni);
  for (let i = 0; i < m.ni; i++) {
    index[i] = view.getUint16(m.offI + i * 2, true);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  geo.setIndex(new THREE.BufferAttribute(index, 1));
  geo.computeVertexNormals();
  geo.computeBoundingSphere();
  return geo;
}

export interface AnatomyAssets {
  meta: AnatomyMeta;
  geometries: AnatomyGeometries;
}

/** Fetch the anatomy metadata and mesh blob in parallel. */
export async function loadAnatomy(baseUrl: string): Promise<AnatomyAssets> {
  const [metaRes, binRes] = await Promise.all([
    fetch(new URL("assets/anatomy/meta.json", baseUrl)),
    fetch(new URL("assets/anatomy/meshes.bin", baseUrl)),
  ]);
  if (!metaRes.ok) throw new Error(`anatomy meta HTTP ${metaRes.status}`);
  if (!binRes.ok) throw new Error(`anatomy meshes HTTP ${binRes.status}`);
  const [meta, buffer] = await Promise.all([metaRes.json() as Promise<AnatomyMeta>, binRes.arrayBuffer()]);
  return { meta, geometries: decodeMeshes(meta, buffer) };
}
