import { describe, expect, it } from "vitest";
import {
  computeTre,
  fitRigidTransform,
  independentChecks,
  resolveRegistration,
  transformPoint,
  type LandmarkPair,
  type Vec3Mm,
} from "@/features/mirror/patient/registration";
import {
  patientStudySummary,
  resolvePatientRegistration,
  validatePatientStudy,
} from "@/features/mirror/patient/patientStudy";
import { DEFAULTS, sanitizeSettings } from "@/services/settings";
import type { Settings } from "@/types/common.types";
import { buildChatMessages } from "../../server/ai";

/** Rotation around Z then X, plus translation — a proper rigid transform. */
function knownRigid(): number[] {
  const a = 0.18;
  const b = -0.11;
  const ca = Math.cos(a), sa = Math.sin(a);
  const cb = Math.cos(b), sb = Math.sin(b);
  const Rz = [[ca, -sa, 0], [sa, ca, 0], [0, 0, 1]];
  const Rx = [[1, 0, 0], [0, cb, -sb], [0, sb, cb]];
  const R = Rz.map((row) => {
    const out = [0, 0, 0];
    for (let j = 0; j < 3; j++) for (let k = 0; k < 3; k++) out[j]! += row[k]! * Rx[k]![j]!;
    return out;
  });
  return [
    R[0]![0]!, R[0]![1]!, R[0]![2]!, 24.5,
    R[1]![0]!, R[1]![1]!, R[1]![2]!, -18.25,
    R[2]![0]!, R[2]![1]!, R[2]![2]!, 63.75,
    0, 0, 0, 1,
  ];
}

function scannerPoints(): Vec3Mm[] {
  return [
    [0, 0, 0],
    [120, 10, -20],
    [-15, 95, 30],
    [40, -30, 110],
  ];
}

function fitPairs(): LandmarkPair[] {
  const matrix = knownRigid();
  const names = ["left_shoulder", "right_shoulder", "left_hip", "right_hip"];
  return scannerPoints().map((scan_mm, i) => ({
    name: names[i]!,
    scan_mm,
    body_mm: transformPoint(matrix, scan_mm),
    role: "fit" as const,
  }));
}

function checkPairs(deltaX = 0): LandmarkPair[] {
  return [
    {
      name: "sternum_check",
      scan_mm: [50, 35, 12],
      body_mm: (() => {
        const p = transformPoint(knownRigid(), [50, 35, 12]);
        return [p[0] + deltaX, p[1], p[2]] as Vec3Mm;
      })(),
      role: "check",
    },
    {
      name: "lumbar_check",
      scan_mm: [-30, 20, -55],
      body_mm: (() => {
        const p = transformPoint(knownRigid(), [-30, 20, -55]);
        return [p[0], p[1] - deltaX * 0.5, p[2]] as Vec3Mm;
      })(),
      role: "check",
    },
  ];
}

function validManifest(overrides: Record<string, unknown> = {}) {
  const fit = fitPairs();
  const check = checkPairs();
  const organ = {
    id: "heart",
    label: "Heart",
    system: "cardiovascular",
    mesh_uri: "meshes/heart.glb",
    mask_uri: null,
    coordinate_system: "DICOM_LPS",
    measurements: {
      volume_ml: 512.4,
      bbox_mm: { min: [-90, -40, -20], max: [-50, 0, 20] },
      bbox_size_mm: [40, 40, 40],
    },
    segmentation_label: "heart",
    provenance: { model: "TotalSegmentator", version: "2.0.0", task: "total" },
  };
  return {
    schema_version: 1,
    study_id: "TEST_001",
    anatomy_mode: "patient_specific",
    source: {
      modality: "CT",
      coordinate_system: "DICOM_LPS",
      geometry_validated: true,
      spacing_mm: [1.5, 1.5, 2],
      synthetic: false,
    },
    segmentation: {
      model: "TotalSegmentator",
      task: "total",
      version: "2.0.0",
      status: "completed",
      review_status: "unreviewed",
    },
    registration: {
      status: "registered",
      method: "landmark_rigid",
      coordinate_system: "patient_LPS_to_body_mm",
      threshold_mm: 15,
      transform: { patient_to_body_mm: knownRigid() },
      fit_landmarks: fit,
      check_landmarks: check,
      fit_rms_mm: 0,
      tre_mm: 1,
      tre_max_mm: 2,
      independent_check: true,
      quality_gate: { passed: true, threshold_mm: 15, reason: "ok" },
    },
    display: { overlay_allowed: true, frame: "chest_local_mm" },
    organs: [organ],
    ...overrides,
  };
}

describe("rigid landmark registration", () => {
  it("recovers a known proper rigid transform from fit landmarks", () => {
    const fit = fitRigidTransform(fitPairs());
    expect(fit).not.toBeNull();
    expect(fit!.fitRmsMm).toBeLessThan(1e-6);
    const expected = knownRigid();
    for (const pair of fitPairs()) {
      const got = transformPoint(fit!.matrix, pair.scan_mm);
      for (let i = 0; i < 3; i++) expect(got[i]).toBeCloseTo(pair.body_mm[i]!, 4);
    }
    // Rotation block is orthonormal with determinant +1 (no reflection).
    const m = fit!.matrix;
    const det =
      m[0]! * (m[5]! * m[10]! - m[6]! * m[9]!) -
      m[1]! * (m[4]! * m[10]! - m[6]! * m[8]!) +
      m[2]! * (m[4]! * m[9]! - m[5]! * m[8]!);
    expect(det).toBeCloseTo(1, 5);
    expect(m[15]).toBe(1);
    const t = transformPoint(expected, [0, 0, 0]);
    expect(t[0]).toBeCloseTo(24.5, 4);
    expect(t[1]).toBeCloseTo(-18.25, 4);
    expect(t[2]).toBeCloseTo(63.75, 4);
  });

  it("returns null for fewer than three pairs", () => {
    expect(fitRigidTransform(fitPairs().slice(0, 2))).toBeNull();
  });

  it("computes TRE on independent check landmarks only", () => {
    const fit = fitPairs();
    const checks = checkPairs(2);
    const tre = computeTre(knownRigid(), checks);
    expect(tre).not.toBeNull();
    expect(tre!.rmsMm).toBeGreaterThan(0);
    expect(tre!.maxMm).toBeGreaterThanOrEqual(tre!.rmsMm);
    const sharedName: LandmarkPair[] = [{ ...fit[0]!, name: "left_shoulder" }];
    expect(independentChecks(fit, sharedName)).toHaveLength(0);
    const renamedCopy: LandmarkPair[] = [{ ...fit[0]!, name: "renamed_copy" }];
    expect(independentChecks(fit, renamedCopy)).toHaveLength(0);
    expect(independentChecks(fit, checks)).toHaveLength(2);
  });

  it("fits a transform in the viewer when the manifest omits it", () => {
    const manifest = validatePatientStudy(validManifest());
    manifest.registration.transform = null;
    const resolved = resolveRegistration(manifest.registration);
    expect(resolved.transformSource).toBe("fitted");
    expect(resolved.status).toBe("registered");
    expect(resolved.treMm).toBeLessThan(1e-6);
    expect(resolved.gatePassed).toBe(true);
  });

  it("gates on independent checks and the TRE threshold", () => {
    const noCheck = resolveRegistration({ ...validatePatientStudy(validManifest()).registration, check_landmarks: [] });
    expect(noCheck.status).toBe("registered_unverified");
    expect(noCheck.independentCheck).toBe(false);
    expect(noCheck.gatePassed).toBe(false);
    expect(noCheck.reason).toBe("no_independent_check");

    const high = resolveRegistration({
      ...validatePatientStudy(validManifest()).registration,
      check_landmarks: checkPairs(20),
    });
    expect(high.status).toBe("registered");
    expect(high.treMm).toBeGreaterThan(15);
    expect(high.gatePassed).toBe(false);
    expect(high.reason).toBe("tre_exceeds_threshold");

    const none = resolveRegistration({
      ...validatePatientStudy(validManifest()).registration,
      transform: null,
      fit_landmarks: [],
      check_landmarks: [],
    });
    expect(none.status).toBe("not_registered");
    expect(none.transform).toBeNull();
    expect(none.gatePassed).toBe(false);
  });
});

describe("patient study manifest", () => {
  it("validates and resolves a complete manifest with separate statuses", () => {
    const manifest = validatePatientStudy(validManifest());
    expect(manifest.study_id).toBe("TEST_001");
    expect(manifest.organs[0]!.id).toBe("heart");
    expect(manifest.organs[0]!.measurements.volume_ml).toBe(512.4);
    expect(manifest.segmentation.review_status).toBe("unreviewed");
    const reg = resolvePatientRegistration(manifest);
    expect(reg.gatePassed).toBe(true);
    const summary = patientStudySummary(manifest, reg);
    expect(summary.organ_count).toBe(1);
    expect(summary.organs[0]).toEqual({ id: "heart", volume_ml: 512.4, bbox_size_mm: [40, 40, 40] });
    expect(summary.registration.gate_passed).toBe(true);
  });

  it("rejects hostile or inconsistent manifests", () => {
    expect(() => validatePatientStudy(null)).toThrow(/schema_version|object/);
    expect(() => validatePatientStudy(validManifest({ schema_version: 2 }))).toThrow(/schema_version/);
    expect(() => validatePatientStudy(validManifest({ anatomy_mode: "reference_anatomy" }))).toThrow(/anatomy_mode/);
    const badOrgan = validManifest();
    badOrgan.organs = [{ ...badOrgan.organs[0]!, id: "spleen" }];
    expect(() => validatePatientStudy(badOrgan)).toThrow(/label|system/);
    const badSystem = validManifest();
    badSystem.organs = [{ ...badSystem.organs[0]!, system: "digestive" }];
    expect(() => validatePatientStudy(badSystem)).toThrow(/system/);
    const badMesh = validManifest();
    badMesh.organs = [{ ...badMesh.organs[0]!, mesh_uri: "../escape.glb" }];
    expect(() => validatePatientStudy(badMesh)).toThrow(/mesh_uri/);
    const badMeasure = validManifest();
    badMeasure.organs = [
      {
        ...badMeasure.organs[0]!,
        measurements: { volume_ml: -4, bbox_mm: null, bbox_size_mm: null } as unknown as (typeof badMeasure.organs)[number]["measurements"],
      },
    ];
    expect(() => validatePatientStudy(badMeasure)).toThrow(/volume_ml/);
    const badTransform = validManifest();
    badTransform.registration = {
      ...badTransform.registration,
      transform: { patient_to_body_mm: [1, 2, 3] },
    };
    expect(() => validatePatientStudy(badTransform)).toThrow(/patient_to_body_mm/);
    const dup = validManifest();
    dup.organs = [dup.organs[0]!, dup.organs[0]!];
    expect(() => validatePatientStudy(dup)).toThrow(/duplicate organ/);
  });

  it("adds organSource to settings and sanitizes it", () => {
    const base: Settings = { ...DEFAULTS, locale: "en" };
    expect(base.organSource).toBe("reference");
    const kept = sanitizeSettings({ organSource: "patient" }, "en");
    expect(kept.organSource).toBe("patient");
    const bad = sanitizeSettings({ organSource: "ct" }, "en");
    expect(bad.organSource).toBe("reference");
  });

  it("passes patient study context to the AI prompt", () => {
    const manifest = validatePatientStudy(validManifest());
    const summary = patientStudySummary(manifest);
    const messages = buildChatMessages({
      locale: "vi",
      mode: "demo",
      settings: { ...DEFAULTS, organSource: "patient" },
      metrics: null,
      frame: { width: 640, height: 480 },
      patientStudy: summary,
    });
    const system = messages[0]!.content as string;
    expect(system).toContain("patient_study");
    expect(system).toContain("reference anatomy");
    expect(system).toContain("NOT patient-specific anatomy");
    const user = messages[1]!.content as string;
    expect(user).toContain('"organSource": "patient"');
    expect(user).toContain('"patient_study"');
    expect(user).toContain('"study_id": "TEST_001"');
    expect(user).toContain("512.4");
  });
});
