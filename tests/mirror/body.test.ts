import { readFileSync } from "node:fs";
import * as THREE from "three";
import { describe, expect, it } from "vitest";
import {
  angleDeg,
  bodyCoverage,
  bodyUnit,
  DepthFromLength,
  fitSimilarity,
  HEAD_POSE_POINTS,
  OneEuro,
  POSE,
  PoseSmoother,
  type P3,
  type RawLandmark,
} from "@/features/mirror/engine/bodyMath";
import { buildBodyGeometries, LIMB_REF } from "@/features/mirror/engine/bodyGeometry";
import { BodyRig } from "@/features/mirror/engine/BodyRig";
import { downsampleMask } from "@/features/mirror/engine/mask";
import { BODY_LABELS, STRUCTURES } from "@/constants/anatomy";
import type { AnatomyMeta } from "@/types/common.types";

const W = 1000;
const H = 1000;
const K = 2; // px per cm in the synthetic picture

/** A person standing upright facing the camera, positions in cm (+x subject's left, +y up, +z toward camera). */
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

/** cm → normalized tracker landmark (picture y down, z = depth in picture widths, negative = closer). */
const toLandmark = (p: P3, visibility = 0.99): RawLandmark => ({
  x: 0.5 + (p[0] * K) / W,
  y: 0.5 - ((p[1] - 0) * K) / H + 0.08,
  z: -(p[2] * K) / W,
  visibility,
});

describe("OneEuro filter", () => {
  it("smooths jitter when still and tracks fast motion with little lag", () => {
    const f = new OneEuro(0.35, 18);
    let sq = 0;
    for (let i = 0; i < 120; i++) {
      const noisy = 100 + (i % 2 ? 1.5 : -1.5);
      const out = f.filter(noisy, i / 30, 100);
      if (i > 30) sq += (out - 100) ** 2;
    }
    expect(Math.sqrt(sq / 89)).toBeLessThan(0.6); // raw jitter RMS is 1.5

    const g = new OneEuro(0.35, 18);
    let out = 0;
    for (let i = 0; i <= 30; i++) out = g.filter(i * 20, i / 30, 100); // 600 px/s
    expect(600 - out).toBeLessThan(60);
  });

  it("ignores repeated or backwards timestamps", () => {
    const f = new OneEuro();
    f.filter(1, 1);
    expect(f.filter(50, 1)).toBe(1);
    expect(f.filter(50, 0.5)).toBe(1);
  });
});

describe("PoseSmoother", () => {
  it("flips y to y-up pixels, scales z like x, and trusts a confident first frame", () => {
    const sm = new PoseSmoother();
    const lms = standingCm().map((p) => toLandmark(p));
    const out = sm.update(lms, 0, W, H);
    expect(out.visible.every(Boolean)).toBe(true);
    const ls = out.pts[POSE.leftShoulder];
    expect(ls[0]).toBeCloseTo(lms[POSE.leftShoulder].x * W, 5);
    expect(ls[1]).toBeCloseTo((1 - lms[POSE.leftShoulder].y) * H, 5);
    expect(out.pts[POSE.leftFootIndex][2]).toBeGreaterThan(0); // toes nearer the camera
  });

  it("gates points with hysteresis instead of flickering at the threshold", () => {
    const sm = new PoseSmoother();
    const base = standingCm().map((p) => toLandmark(p));
    sm.update(base, 0, W, H);
    const dim = base.map((p, i) => (i === POSE.leftKnee ? { ...p, visibility: 0.5 } : p));
    let out = sm.update(dim, 1 / 30, W, H);
    expect(out.visible[POSE.leftKnee]).toBe(true); // 0.5 is above the "stay on" level
    for (let i = 2; i < 8; i++) out = sm.update(base.map((p, j) => (j === POSE.leftKnee ? { ...p, visibility: 0.1 } : p)), i / 30, W, H);
    expect(out.visible[POSE.leftKnee]).toBe(false);
    out = sm.update(dim, 9 / 30, W, H);
    expect(out.visible[POSE.leftKnee]).toBe(false); // 0.5 is below the "turn on" level
  });

  it("drops points that leave the picture", () => {
    const sm = new PoseSmoother();
    const lms = standingCm().map((p) => toLandmark(p));
    lms[POSE.leftAnkle] = { ...lms[POSE.leftAnkle], y: 1.2 };
    expect(sm.update(lms, 0, W, H).visible[POSE.leftAnkle]).toBe(false);
  });
});

describe("DepthFromLength", () => {
  it("recovers the depth step of a foreshortened forearm from its learned length", () => {
    const pts: P3[] = Array.from({ length: 33 }, () => [0, 0, 0] as P3);
    const vis = Array.from({ length: 33 }, () => false);
    const unit = 380; // shoulder width in px → 10 px/cm
    pts[POSE.leftElbow] = [0, 0, 0];
    vis[POSE.leftElbow] = vis[POSE.leftWrist] = true;
    const d = new DepthFromLength();
    // First seen side-on (true length 25 cm = 250 px), then pointing 60° toward the camera.
    pts[POSE.leftWrist] = [250, 0, 0];
    d.apply(pts, vis, unit);
    pts[POSE.leftWrist] = [125, 0, 40]; // tracker under-reports depth (true: 216 px)
    d.apply(pts, vis, unit, 1);
    expect(pts[POSE.leftWrist][2]).toBeGreaterThan(200);
    expect(pts[POSE.leftWrist][2]).toBeLessThan(225);
  });

  it("keeps lengths inside anthropometric bounds", () => {
    const d = new DepthFromLength();
    const pts: P3[] = Array.from({ length: 33 }, () => [0, 0, 0] as P3);
    const vis = Array.from({ length: 33 }, () => true);
    pts[POSE.leftElbow] = [0, 0, 0];
    pts[POSE.leftWrist] = [5000, 0, 0]; // absurd outlier
    d.apply(pts, vis, 380);
    expect(d.ratios[1]).toBeLessThanOrEqual((25 * 1.3) / 38 + 1e-9);
  });
});

describe("fitSimilarity (Horn)", () => {
  it("recovers scale, rotation and translation exactly, never a reflection", () => {
    const src: P3[] = HEAD_POSE_POINTS.map(([, p]) => [p[0], p[1], p[2]]);
    const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(0.3, -0.7, 0.2));
    const m = new THREE.Matrix4().compose(new THREE.Vector3(320, 410, -15), q, new THREE.Vector3(3.2, 3.2, 3.2));
    const dst = src.map((p) => new THREE.Vector3(...p).applyMatrix4(m).toArray() as P3);
    const fit = fitSimilarity(src, dst)!;
    expect(fit.scale).toBeCloseTo(3.2, 6);
    expect(fit.rms).toBeLessThan(1e-6);
    const R = new THREE.Matrix3().set(...(fit.R as [number, number, number, number, number, number, number, number, number]));
    expect(R.determinant()).toBeCloseTo(1, 6);
    expect(fit.t[0]).toBeCloseTo(320, 4);
  });

  it("refuses too few points", () => {
    expect(fitSimilarity([[0, 0, 0], [1, 0, 0]], [[0, 0, 0], [1, 0, 0]])).toBeNull();
  });

  it("uses the same head-local points as the face-mesh fit table", () => {
    const meta = JSON.parse(readFileSync(new URL("../../public/assets/anatomy/meta.json", import.meta.url), "utf8")) as AnatomyMeta;
    const byPose = new Map(HEAD_POSE_POINTS.map(([id, p]) => [id, p]));
    expect(byPose.get(POSE.nose)).toEqual(meta.fit["1"]);
    expect(byPose.get(POSE.leftEyeOuter)).toEqual(meta.fit["263"]);
    expect(byPose.get(POSE.rightEyeOuter)).toEqual(meta.fit["33"]);
    expect(byPose.get(POSE.mouthLeft)).toEqual(meta.fit["291"]);
  });
});

describe("posture helpers", () => {
  it("measures joint angles and body coverage", () => {
    expect(angleDeg([1, 0, 0], [0, 0, 0], [0, 1, 0])).toBeCloseTo(90, 6);
    expect(angleDeg([1, 0, 0], [0, 0, 0], [-1, 0, 0])).toBeCloseTo(180, 6);
    const vis = Array.from({ length: 33 }, () => false);
    expect(bodyCoverage(vis)).toBe("none");
    vis[POSE.nose] = true;
    expect(bodyCoverage(vis)).toBe("head");
    vis[POSE.leftShoulder] = vis[POSE.rightShoulder] = true;
    expect(bodyCoverage(vis)).toBe("upper");
    vis[POSE.leftHip] = vis[POSE.rightHip] = true;
    expect(bodyCoverage(vis)).toBe("torso");
    vis[POSE.rightAnkle] = true;
    expect(bodyCoverage(vis)).toBe("full");
  });

  it("derives a body unit that survives turning sideways", () => {
    const pts = standingCm().map((p) => [p[0] * K, p[1] * K, p[2] * K] as P3);
    const vis = Array.from({ length: 33 }, () => true);
    expect(bodyUnit(pts, vis)).toBeCloseTo(38 * K, 6);
    pts[POSE.leftShoulder][0] = 4 * K; // shoulders nearly overlap when side-on
    pts[POSE.rightShoulder][0] = -4 * K;
    expect(bodyUnit(pts, vis)!).toBeGreaterThan(36 * K); // falls back on the torso height
  });

  it("downsamples segmentation masks with buffer reuse", () => {
    const src = new Float32Array(800 * 600).map((_, i) => (i % 800) / 800);
    const a = downsampleMask(src, 800, 600, 200);
    expect(a.width).toBe(200);
    expect(a.height).toBe(150);
    expect(a.data[199]).toBeCloseTo(796 / 800, 6);
    const b = downsampleMask(src, 800, 600, 200, a);
    expect(b.data).toBe(a.data);
  });
});

describe("procedural skeleton geometry", () => {
  const geos = buildBodyGeometries();

  it("builds every part with finite, non-empty geometry", () => {
    for (const [name, geo] of Object.entries(geos)) {
      const pos = geo.getAttribute("position");
      expect(pos.count, name).toBeGreaterThan(30);
      let bad = 0;
      for (let i = 0; i < pos.array.length; i++) if (!Number.isFinite(pos.array[i])) bad++;
      expect(bad, name).toBe(0);
    }
  });

  it("keeps the trunk left-right symmetric and limb bones at their reference length", () => {
    for (const name of ["chest", "pelvis", "cartilage"] as const) {
      geos[name].computeBoundingBox();
      const box = geos[name].boundingBox!;
      expect(box.min.x, name).toBeCloseTo(-box.max.x, 3);
    }
    geos.femur.computeBoundingBox();
    const f = geos.femur.boundingBox!;
    expect(f.max.x - f.min.x).toBeGreaterThan(LIMB_REF.femur * 0.95);
    expect(f.max.x - f.min.x).toBeLessThan(LIMB_REF.femur * 1.15);
    geos.chest.computeBoundingBox();
    const c = geos.chest.boundingBox!;
    expect(c.max.x - c.min.x).toBeGreaterThan(30); // rib cage plus shoulder blades
    expect(c.max.z - c.min.z).toBeGreaterThan(17); // chest depth
  });
});

describe("BodyRig", () => {
  const makeMat = () => new THREE.ShaderMaterial({ uniforms: { uOrtho: { value: 0 } } });

  function rigFor(lms: RawLandmark[]) {
    const rig = new BodyRig(makeMat);
    expect(rig.track(lms, 0, W, H)).toBe(true);
    rig.update(null, []);
    return rig;
  }

  it("poses the whole skeleton from a standing body", () => {
    const rig = rigFor(standingCm().map((p) => toLandmark(p)));
    expect(rig.pxPerCm).toBeCloseTo(K, 1);
    const ids = rig.labelAnchors().map((a) => a.id);
    for (const id of BODY_LABELS) {
      if (id === "Cervical vertebrae") continue; // needs a skull base
      expect(ids, id).toContain(id);
    }
    for (const id of ids) expect(STRUCTURES[id], id).toBeDefined();
    expect(ids).toContain("Metacarpal");
    // Cloned meshes (costal cartilage, ulna, patella, fibula) share another
    // bone's matrix but must still count as placed for layer visibility.
    const parts = rig as unknown as {
      cartilage: THREE.Mesh;
      sides: { ulna: THREE.Mesh; patella: THREE.Mesh; fibula: THREE.Mesh }[];
    };
    expect(parts.cartilage.userData.placed).toBe(true);
    for (const sd of parts.sides) {
      expect(sd.ulna.userData.placed).toBe(true);
      expect(sd.patella.userData.placed).toBe(true);
      expect(sd.fibula.userData.placed).toBe(true);
    }
    const m = rig.metrics("none");
    expect(m.coverage).toBe("full");
    expect(rig.fullBody).toBe(true);
    expect(rig.torsoVisible).toBe(true);
    expect(m.jitterPx).toBeGreaterThanOrEqual(0);
    expect(m.visibleJoints).toBe(33);
    expect(m.kneeDeg[0]!).toBeGreaterThan(170);
    expect(Math.abs(m.shoulderTiltDeg!)).toBeLessThan(1);
  });

  it("places the femur from the hip landmark to the knee landmark", () => {
    const rig = rigFor(standingCm().map((p) => toLandmark(p)));
    const femur = rig.meshes.find((mesh) => mesh.geometry === (rig as unknown as { sides: { femur: THREE.Mesh }[] }).sides[0].femur.geometry)!;
    const hip = rig.point(POSE.leftHip)!;
    const knee = rig.point(POSE.leftKnee)!;
    const a = new THREE.Vector3(0, 0, 0).applyMatrix4(femur.matrix);
    const b = new THREE.Vector3(LIMB_REF.femur, 0, 0).applyMatrix4(femur.matrix);
    expect(a.distanceTo(hip)).toBeLessThan(1e-6);
    expect(b.distanceTo(knee)).toBeLessThan(1e-3);
  });

  it("draws only the upper body when hips and legs are out of the picture", () => {
    const lms = standingCm().map((p, i) => toLandmark(p, i >= POSE.leftHip ? 0.05 : 0.99));
    const rig = new BodyRig(makeMat);
    expect(rig.track(lms, 0, W, H)).toBe(true);
    rig.update(new THREE.Vector3(500, 600, 0), []);
    const ids = rig.labelAnchors().map((a) => a.id);
    expect(ids).toContain("Ribs");
    expect(ids).toContain("Sternum");
    expect(ids).toContain("Intervertebral discs");
    expect(ids).toContain("Cervical vertebrae");
    expect(ids).toContain("Humerus");
    expect(ids).toContain("Radius");
    expect(ids).toContain("Ulna");
    // Coarse pose hands keep the same five label groups as detailed hand tracking.
    expect(ids).toContain("Carpal bones (wrist)");
    expect(ids).toContain("Metacarpal");
    expect(ids).toContain("Proximal phalanx");
    expect(ids).not.toContain("Femur");
    expect(ids).not.toContain("Hip bone (pelvis)");
    expect(ids).not.toContain("Tarsal bones");
    expect(rig.shellParts.filter((part) => part.mesh.userData.placed && part.mesh.visible).length).toBeGreaterThan(6);
    expect(rig.metrics("face").coverage).toBe("upper");
    expect(rig.fullBody).toBe(false);
    expect(rig.torsoVisible).toBe(false);
  });

  it("skips the coarse pose hand where the detailed hand tracker already has one", () => {
    const rig = new BodyRig(makeMat);
    rig.track(standingCm().map((p) => toLandmark(p)), 0, W, H);
    const handsBefore = rig.meshes.filter((m) => m.visible).length;
    rig.update(null, []);
    const all = rig.meshes.filter((m) => m.visible).length;
    expect(rig.labelAnchors().map((a) => a.id)).toContain("Metacarpal");
    rig.update(null, [rig.point(POSE.leftWrist)!.clone(), rig.point(POSE.rightWrist)!.clone()]);
    const covered = rig.meshes.filter((m) => m.visible).length;
    expect(rig.labelAnchors().map((a) => a.id)).not.toContain("Metacarpal");
    expect(handsBefore).toBe(0);
    expect(all - covered).toBe(2);
  });
});

describe("soft-tissue body shell and detection score", () => {
  it("builds organic body envelopes that stay symmetric and finite", async () => {
    const { buildBodyShellGeometries } = await import("@/features/mirror/engine/bodyGeometry");
    const shells = buildBodyShellGeometries();
    for (const [name, geo] of Object.entries(shells)) {
      const pos = geo.getAttribute("position");
      expect(pos.count, name).toBeGreaterThan(100);
      for (let i = 0; i < pos.array.length; i++) expect(Number.isFinite(pos.array[i]), name).toBe(true);
      geo.computeBoundingBox();
      const box = geo.boundingBox!;
      if (name === "torso") expect(box.min.x).toBeCloseTo(-box.max.x, 3);
    }
    shells.torso.computeBoundingBox();
    shells.upperArm.computeBoundingBox();
    expect(shells.torso.boundingBox!.max.y - shells.torso.boundingBox!.min.y).toBeGreaterThan(40);
    expect(shells.upperArm.boundingBox!.max.x - shells.upperArm.boundingBox!.min.x).toBeGreaterThan(30);
  });

  it("poses dark veil and blue rim shells for every tracked body segment", async () => {
    const { BodyRig } = await import("@/features/mirror/engine/BodyRig");
    const makeMat = () =>
      new THREE.ShaderMaterial({ uniforms: { uOrtho: { value: 0 }, uMode: { value: 0 }, uOpacity: { value: 1 }, uGain: { value: 1 }, uFeather: { value: 0 }, uClipOn: { value: 0 }, uCore: { value: 0.035 } } });
    const rig = new BodyRig(makeMat);
    rig.track(standingCm().map((p) => toLandmark(p)), 0, W, H);
    const skullBase = new THREE.Vector3(0, 800, 0);
    rig.update(skullBase, []);
    const placed = rig.shellParts.filter((part) => part.mesh.userData.placed && part.mesh.visible);
    expect(placed.length).toBeGreaterThan(10);
    expect(new Set(rig.shellParts.map((p) => p.kind))).toEqual(new Set(["veil", "outline"]));
    for (const part of placed) {
      expect(part.mesh.matrix.determinant(), part.kind).not.toBeCloseTo(0, 5);
    }
    const metrics = rig.metrics("face");
    expect(metrics.detectionScore).toBeGreaterThan(0.5);
    expect(metrics.detection.visibility).toBeGreaterThan(0.9);
    expect(metrics.detection.anatomical).toBeGreaterThan(0.75);
  });
});
