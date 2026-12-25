import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { decodeMeshes } from "@/features/mirror/engine/anatomyLoader";
import type { AnatomyMeta } from "@/types/common.types";
import { ATLAS_GROUPS, BODY_LABELS, HAND_STRUCTURE, LAYER_COLORS, STRUCTURES } from "@/constants/anatomy";
import { ORGANS } from "@/constants/organs";
import { LAYER_KEYS } from "@/services/settings";

const metaPath = new URL("../../public/assets/anatomy/meta.json", import.meta.url);
const binPath = new URL("../../public/assets/anatomy/meshes.bin", import.meta.url);

describe("decodeMeshes", () => {
  it("dequantizes positions and indices for a synthetic mesh", () => {
    const meta: AnatomyMeta = {
      labels: [],
      jawPivot: [0, 0, 0],
      demoHand: [],
      fit: {},
      meshes: [
        {
          name: "tri",
          offV: 0,
          nv: 3,
          offI: 18,
          ni: 3,
          min: [-1, 0, 2],
          size: [2, 4, 6],
        },
      ],
    };
    const buffer = new ArrayBuffer(18 + 6);
    const view = new DataView(buffer);
    const q = [0, 0, 0, 65535, 32768, 0, 32768, 65535, 65535];
    q.forEach((value, i) => view.setUint16(i * 2, value, true));
    [0, 2, 1].forEach((value, i) => view.setUint16(18 + i * 2, value, true));

    const geos = decodeMeshes(meta, buffer);
    const geo = geos.tri;
    expect(geo.getAttribute("position").count).toBe(3);
    const pos = geo.getAttribute("position").array as Float32Array;
    expect(pos[0]).toBeCloseTo(-1, 5);
    expect(pos[1]).toBeCloseTo(0, 5);
    expect(pos[2]).toBeCloseTo(2, 5);
    expect(pos[3]).toBeCloseTo(1, 5);
    expect(pos[4]).toBeCloseTo(2, 4);
    expect(pos[5]).toBeCloseTo(2, 5);
    expect(pos[6]).toBeCloseTo(0, 4);
    expect(pos[7]).toBeCloseTo(4, 5);
    expect(pos[8]).toBeCloseTo(8, 5);
    expect(Array.from(geo.index!.array)).toEqual([0, 2, 1]);
    expect(geo.getAttribute("normal").count).toBe(3);
    expect(geo.boundingSphere).not.toBeNull();
  });
});

describe("shipped anatomy dataset", () => {
  it("decodes every declared mesh with valid vertex and index ranges", { timeout: 20_000 }, () => {
    const meta = JSON.parse(readFileSync(metaPath, "utf8")) as AnatomyMeta;
    const raw = readFileSync(binPath);
    const buffer = raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength);
    const geos = decodeMeshes(meta, buffer);

    expect(Object.keys(geos).sort()).toEqual(meta.meshes.map((m) => m.name).sort());
    for (const m of meta.meshes) {
      const geo = geos[m.name];
      expect(geo.getAttribute("position").count).toBe(m.nv);
      expect(geo.index!.count).toBe(m.ni);
      expect(m.ni % 3).toBe(0);
      const pos = geo.getAttribute("position").array as Float32Array;
      let nonFinite = 0;
      for (let i = 0; i < pos.length; i++) if (!Number.isFinite(pos[i])) nonFinite++;
      expect(nonFinite).toBe(0);
      const idx = geo.index!.array as Uint16Array;
      let maxIndex = 0;
      for (let i = 0; i < idx.length; i++) if (idx[i] > maxIndex) maxIndex = idx[i];
      expect(maxIndex).toBeLessThan(m.nv);
    }

    // Every layer that renders a mesh must exist in the shared metadata.
    expect(meta.meshes.some((m) => m.name === "skin")).toBe(true);
    expect(meta.meshes.some((m) => m.name === "cranium")).toBe(true);
    expect(meta.meshes.some((m) => m.name === "hand_palm")).toBe(true);
    expect(meta.fit["1"]).toHaveLength(3);
    expect(meta.demoHand).toHaveLength(21);
  });
});

describe("anatomy atlas catalog", () => {
  const meta = JSON.parse(readFileSync(metaPath, "utf8")) as AnatomyMeta;

  it("describes every label carried by the mesh metadata in both languages", () => {
    for (const label of meta.labels) {
      const info = STRUCTURES[label.t];
      expect(info, `missing catalog entry for ${label.t}`).toBeDefined();
      for (const locale of ["en", "vi"] as const) {
        expect(info.name[locale].length).toBeGreaterThan(0);
        expect(info.desc[locale].length).toBeGreaterThan(10);
      }
    }
    for (const locale of ["en", "vi"] as const) {
      expect(HAND_STRUCTURE.name[locale].length).toBeGreaterThan(0);
      expect(HAND_STRUCTURE.desc[locale].length).toBeGreaterThan(10);
    }
  });

  it("places every label in exactly one atlas group that matches its layer", () => {
    // Head structures come from the mesh metadata; body skeleton structures are procedural.
    const labelLayers = new Map<string, string>([
      ...meta.labels.map((label) => [label.t, label.layer] as [string, string]),
      ...BODY_LABELS.map((name) => [name, "body"] as [string, string]),
      ...ORGANS.map((organ) => [organ.label, organ.system] as [string, string]),
    ]);
    const seen = new Set<string>();
    for (const group of ATLAS_GROUPS) {
      expect(LAYER_KEYS).toContain(group.layer);
      expect(LAYER_COLORS[group.layer]).toMatch(/^#[0-9a-f]{6}$/i);
      for (const name of group.labels) {
        expect(seen.has(name), `duplicate atlas label ${name}`).toBe(false);
        seen.add(name);
        expect(labelLayers.get(name), `atlas label ${name} not in metadata`).toBe(group.layer);
      }
    }
    for (const label of meta.labels) {
      expect(seen.has(label.t), `metadata label ${label.t} missing from atlas`).toBe(true);
    }
    expect(new Set(ATLAS_GROUPS.flatMap((g) => g.labels)).size).toBe(
      meta.labels.length + BODY_LABELS.length + ORGANS.length,
    );
  });
});
