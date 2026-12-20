import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { ATLAS_GROUPS, LAYER_COLORS, STRUCTURES } from "../src/core/anatomy";
import {
  ORGAN_PROVENANCE,
  ORGAN_SYSTEMS,
  ORGAN_SYSTEM_KEYS,
  ORGANS,
  organsOfSystem,
} from "../src/core/organs";
import { BODY_RIG_LAYERS, bodyRigWanted, DEFAULTS } from "../src/core/settings";
import type { Settings } from "../src/core/types";
import { BodyRig } from "../src/engine/BodyRig";
import { buildOrganGeometries, buildOrganGeometry } from "../src/engine/organGeometry";
import { HEAD_POSE_POINTS, POSE, type P3 } from "../src/engine/bodyMath";
import type { RawLandmark } from "../src/engine/bodyMath";

describe("organ registry", () => {
  it("defines every reference organ once, inside a known system and the atlas dictionary", () => {
    const ids = new Set<string>();
    const labels = new Set<string>();
    for (const organ of ORGANS) {
      expect(ids.has(organ.id), `duplicate organ id ${organ.id}`).toBe(false);
      expect(labels.has(organ.label), `duplicate organ label ${organ.label}`).toBe(false);
      ids.add(organ.id);
      labels.add(organ.label);
      expect(ORGAN_SYSTEM_KEYS).toContain(organ.system);
      expect(["chest", "pelvis"]).toContain(organ.space);
      for (const locale of ["en", "vi"] as const) {
        expect(organ.name[locale].length, organ.id).toBeGreaterThan(0);
        expect(organ.desc[locale].length, organ.id).toBeGreaterThan(10);
      }
      for (const value of organ.anchor) expect(Number.isFinite(value)).toBe(true);
      const info = STRUCTURES[organ.label];
      expect(info, organ.label).toBeDefined();
      expect(info.name.vi).toBe(organ.name.vi);
      expect(LAYER_COLORS[organ.system]).toMatch(/^#[0-9a-f]{6}$/i);
    }
  });

  it("covers the blueprint systems with the expected key organs", () => {
    expect(organsOfSystem("respiratory").map((o) => o.id)).toEqual(
      expect.arrayContaining(["lung_left", "lung_right", "trachea"]),
    );
    expect(organsOfSystem("cardiovascular").map((o) => o.id)).toEqual(
      expect.arrayContaining(["heart", "aorta", "vena_cava"]),
    );
    expect(organsOfSystem("digestive").map((o) => o.id)).toEqual(
      expect.arrayContaining(["liver", "gallbladder", "stomach", "spleen", "pancreas", "colon", "small_intestine"]),
    );
    expect(organsOfSystem("urinary").map((o) => o.id)).toEqual(
      expect.arrayContaining(["kidney_left", "kidney_right", "adrenals", "bladder"]),
    );
    for (const group of ATLAS_GROUPS) {
      if ((ORGAN_SYSTEM_KEYS as readonly string[]).includes(group.layer)) {
        expect(group.labels.length).toBeGreaterThan(0);
      }
    }
    expect(ORGAN_PROVENANCE).toMatchObject({
      mode: "reference_anatomy",
      measurementStatus: "not_measured",
      registrationStatus: "not_registered",
    });
  });

  it("has bilingual system names and colours", () => {
    for (const key of ORGAN_SYSTEM_KEYS) {
      const system = ORGAN_SYSTEMS[key];
      expect(system.name.en.length).toBeGreaterThan(0);
      expect(system.name.vi.length).toBeGreaterThan(0);
      expect(system.color).toBe(LAYER_COLORS[key]);
      expect(system.solidColor).toMatch(/^#[0-9a-f]{6}$/i);
    }
  });
});

describe("reference organ geometry", () => {
  const geos = buildOrganGeometries();

  it("builds a finite, non-empty geometry for every registered organ", () => {
    expect(Object.keys(geos).sort()).toEqual(ORGANS.map((o) => o.id).sort());
    for (const organ of ORGANS) {
      const geo = geos[organ.id]!;
      const pos = geo.getAttribute("position");
      expect(pos, organ.id).toBeDefined();
      expect(pos.count, organ.id).toBeGreaterThan(60);
      let bad = 0;
      for (let i = 0; i < pos.array.length; i++) if (!Number.isFinite(pos.array[i])) bad++;
      expect(bad, organ.id).toBe(0);
      expect(geo.getAttribute("normal"), organ.id).toBeDefined();
    }
    expect(() => buildOrganGeometry("not_an_organ")).toThrow();
  });

  it("keeps chest organs inside the torso frame and the bladder in the pelvis", () => {
    for (const organ of ORGANS) {
      const geo = geos[organ.id]!;
      geo.computeBoundingBox();
      const box = geo.boundingBox!;
      expect(box, organ.id).toBeTruthy();
      if (organ.space === "chest") {
        expect(box.min.x, organ.id).toBeGreaterThan(-14);
        expect(box.max.x, organ.id).toBeLessThan(14);
        expect(box.min.y, organ.id).toBeGreaterThan(-48);
        expect(box.max.y, organ.id).toBeLessThan(8);
        expect(box.min.z, organ.id).toBeGreaterThan(-10);
        expect(box.max.z, organ.id).toBeLessThan(9);
      } else {
        expect(box.min.x, organ.id).toBeGreaterThan(-12);
        expect(box.max.x, organ.id).toBeLessThan(12);
        expect(box.min.y, organ.id).toBeGreaterThan(-9);
        expect(box.max.y, organ.id).toBeLessThan(14);
        expect(box.min.z, organ.id).toBeGreaterThan(-11);
        expect(box.max.z, organ.id).toBeLessThan(7);
      }
    }
  });

  it("mirrors the lungs and kidneys and keeps the heart on the subject's left, liver on the right", () => {
    const center = (id: string) => {
      const geo = geos[id]!;
      geo.computeBoundingBox();
      return geo.boundingBox!.getCenter(new THREE.Vector3());
    };
    const lx = center("lung_left").x;
    const rx = center("lung_right").x;
    expect(lx).toBeGreaterThan(0);
    expect(rx).toBeLessThan(0);
    expect(Math.abs(lx + rx)).toBeLessThan(0.6);
    expect(center("kidney_left").x).toBeGreaterThan(0);
    expect(center("kidney_right").x).toBeLessThan(0);
    expect(center("heart").x).toBeGreaterThan(0);
    expect(center("liver").x).toBeLessThan(0);
    expect(center("stomach").x).toBeGreaterThan(0);
    expect(center("spleen").x).toBeGreaterThan(0);
  });
});

describe("BodyRig reference organs", () => {
  const W = 1000;
  const H = 1000;
  const K = 2;

  function standingCm(): P3[] {
    const J: P3[] = Array.from({ length: 33 }, () => [0, 0, 0] as P3);
    const set = (i: number, p: P3) => (J[i] = p);
    set(POSE.leftShoulder, [19, 50, 0]);
    set(POSE.rightShoulder, [-19, 50, 0]);
    set(POSE.leftElbow, [22, 20, 0]);
    set(POSE.rightElbow, [-22, 20, 0]);
    set(POSE.leftWrist, [23, -5, 2]);
    set(POSE.rightWrist, [-23, -5, 2]);
    set(POSE.leftIndex, [23, -13, 3]);
    set(POSE.rightIndex, [-23, -13, 3]);
    set(POSE.leftPinky, [25, -12, 2]);
    set(POSE.rightPinky, [-25, -12, 2]);
    set(POSE.leftThumb, [20, -9, 4]);
    set(POSE.rightThumb, [-20, -9, 4]);
    set(POSE.leftHip, [10, 0, 0]);
    set(POSE.rightHip, [-10, 0, 0]);
    set(POSE.leftKnee, [11, -43, 1]);
    set(POSE.rightKnee, [-11, -43, 1]);
    set(POSE.leftAnkle, [11, -83, 0]);
    set(POSE.rightAnkle, [-11, -83, 0]);
    set(POSE.leftHeel, [11, -89, -5]);
    set(POSE.rightHeel, [-11, -89, -5]);
    set(POSE.leftFootIndex, [13, -91, 15]);
    set(POSE.rightFootIndex, [-13, -91, 15]);
    for (const [id, local] of HEAD_POSE_POINTS) set(id, [local[0], local[1] + 74, local[2] + 2]);
    set(POSE.leftEye, [3.1, 76.6, 5.5]);
    set(POSE.rightEye, [-3.1, 76.6, 5.5]);
    return J;
  }

  const toLandmark = (p: P3): RawLandmark => ({
    x: 0.5 + (p[0] * K) / W,
    y: 0.5 - (p[1] * K) / H + 0.08,
    z: -(p[2] * K) / W,
    visibility: 0.99,
  });

  const makeMat = () =>
    new THREE.ShaderMaterial({
      uniforms: { uOrtho: { value: 0 }, uGain: { value: 1 }, uFeather: { value: 0 }, uOpacity: { value: 1 }, uClipOn: { value: 0 } },
    });

  it("creates and poses every reference organ with the torso", () => {
    const rig = new BodyRig(makeMat);
    expect(rig.track(standingCm().map(toLandmark), 0, W, H)).toBe(true);
    rig.update(null, []);
    expect(rig.organMeshes).toHaveLength(ORGANS.length);
    for (const organ of rig.organMeshes) {
      expect(organ.mesh.visible, organ.id).toBe(true);
      expect(Number.isFinite(organ.mesh.matrix.determinant()), organ.id).toBe(true);
      expect(Math.abs(organ.mesh.matrix.determinant()), organ.id).toBeGreaterThan(1e-6);
    }
    const anchors = rig.labelAnchors();
    for (const organ of ORGANS) {
      const anchor = anchors.find((a) => a.id === organ.label);
      expect(anchor, organ.label).toBeDefined();
      expect(anchor!.layer).toBe(organ.system);
      expect(Number.isFinite(anchor!.p.x)).toBe(true);
    }
    for (const bone of anchors.filter((a) => a.layer === "body")) expect(bone.id).toBeTruthy();
  });

  it("hides the bladder when the hips are out of frame but keeps chest organs", () => {
    const lms = standingCm().map((p) => toLandmark(p));
    for (let i = 23; i <= 32; i++) lms[i] = { ...lms[i], visibility: 0.05 };
    const rig = new BodyRig(makeMat);
    expect(rig.track(lms, 0, W, H)).toBe(true);
    rig.update(null, []);
    const bladder = rig.organMeshes.find((o) => o.id === "bladder")!;
    const heart = rig.organMeshes.find((o) => o.id === "heart")!;
    expect(bladder.mesh.visible).toBe(false);
    expect(heart.mesh.visible).toBe(true);
  });
});

describe("organ settings and reference status", () => {
  const base: Settings = { ...DEFAULTS, locale: "en" };

  it("uses the body rig when only an organ system is enabled", () => {
    expect(BODY_RIG_LAYERS).toEqual(expect.arrayContaining(["body", "respiratory", "cardiovascular", "digestive", "urinary"]));
    const onlyOrgans: Settings = { ...base, body: false, respiratory: false, cardiovascular: false, digestive: true, urinary: false };
    expect(bodyRigWanted(onlyOrgans)).toBe(true);
    expect(bodyRigWanted({ ...base, body: false, respiratory: false, cardiovascular: false, digestive: false, urinary: false })).toBe(false);
  });
});
