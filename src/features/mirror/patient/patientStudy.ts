import { ORGAN_BY_ID, ORGAN_SYSTEM_KEYS, type OrganSystemKey } from "@/constants/organs";
import {
  isFiniteMatrix16,
  isFiniteVec3,
  resolveRegistration,
  type LandmarkPair,
  type RegistrationResolution,
  type RegistrationStatus,
  type Vec3Mm,
} from "./registration.js";

/**
 * Patient-specific study manifest produced by pipeline/run_patient_pipeline.py
 * (CT/MRI → TotalSegmentator → patient-LPS GLB meshes + landmark registration).
 * Status fields are kept separate per the X-MIRRO blueprint: segmentation,
 * measurement, registration and clinical review never collapse into one score.
 */

export type PatientModality = "CT" | "MR" | "synthetic";
export type SegmentationStatus = "completed" | "provided_masks" | "synthetic_demo";
export type ReviewStatus = "unreviewed" | "reviewed" | "synthetic_demo";

export interface PatientOrganMeasurements {
  volume_ml: number | null;
  bbox_mm: { min: Vec3Mm; max: Vec3Mm } | null;
  bbox_size_mm: Vec3Mm | null;
}

export interface PatientOrganManifest {
  id: string;
  label: string;
  system: OrganSystemKey;
  mesh_uri: string;
  mask_uri: string | null;
  coordinate_system: "DICOM_LPS";
  measurements: PatientOrganMeasurements;
  segmentation_label: string;
  provenance: {
    model: string;
    version: string;
    task?: string;
  };
}

export interface PatientRegistrationManifest {
  status: RegistrationStatus;
  method: "landmark_rigid";
  coordinate_system: "patient_LPS_to_body_mm";
  threshold_mm: number;
  transform: { patient_to_body_mm: number[] } | null;
  fit_landmarks: LandmarkPair[];
  check_landmarks: LandmarkPair[];
  fit_rms_mm: number | null;
  tre_mm: number | null;
  tre_max_mm: number | null;
  independent_check: boolean;
  quality_gate: { passed: boolean; threshold_mm: number; reason?: string };
}

export interface PatientStudyManifest {
  schema_version: 1;
  study_id: string;
  anatomy_mode: "patient_specific";
  subject?: { id?: string; note?: string };
  source: {
    modality: PatientModality;
    input_file?: string;
    coordinate_system: "DICOM_LPS";
    geometry_validated: boolean;
    spacing_mm?: Vec3Mm;
    orientation?: string;
    synthetic?: boolean;
  };
  segmentation: {
    model: string;
    task?: string;
    version?: string;
    status: SegmentationStatus;
    review_status: ReviewStatus;
  };
  registration: PatientRegistrationManifest;
  display: {
    overlay_allowed: boolean;
    frame: "chest_local_mm";
    reason?: string;
  };
  organs: PatientOrganManifest[];
  provenance?: Record<string, unknown>;
}

export interface PatientStudySummary {
  study_id: string;
  anatomy_mode: "patient_specific";
  source_modality: PatientModality;
  synthetic: boolean;
  segmentation: { model: string; task?: string; version?: string; status: SegmentationStatus; review_status: ReviewStatus };
  organ_count: number;
  organs: { id: string; volume_ml: number | null; bbox_size_mm: Vec3Mm | null }[];
  registration: {
    status: RegistrationStatus;
    tre_mm: number | null;
    tre_max_mm: number | null;
    threshold_mm: number;
    gate_passed: boolean;
    independent_check: boolean;
    transform_source: RegistrationResolution["transformSource"];
  };
}

const MODALITIES: readonly PatientModality[] = ["CT", "MR", "synthetic"];
const SEG_STATUSES: readonly SegmentationStatus[] = ["completed", "provided_masks", "synthetic_demo"];
const REVIEW_STATUSES: readonly ReviewStatus[] = ["unreviewed", "reviewed", "synthetic_demo"];
const REG_STATUSES: readonly RegistrationStatus[] = ["not_registered", "registered_unverified", "registered"];

export function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function fail(message: string): never {
  throw new Error(`Invalid patient study manifest: ${message}`);
}

function requireString(src: Record<string, unknown>, key: string, where: string): string {
  const value = src[key];
  if (typeof value !== "string" || !value.trim()) fail(`${where}.${key} must be a non-empty string`);
  return value.trim();
}

function optionalString(src: Record<string, unknown>, key: string): string | undefined {
  const value = src[key];
  return typeof value === "string" ? value : undefined;
}

function nonNegativeOrNull(value: unknown, where: string): number | null {
  if (value === null || value === undefined) return null;
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0) {
    fail(`${where} must be a non-negative finite number or null`);
  }
  return value;
}

function parseLandmark(value: unknown, where: string, expectedRole?: "fit" | "check"): LandmarkPair {
  if (!isRecord(value)) fail(`${where} must be an object`);
  const name = requireString(value, "name", where);
  if (!isFiniteVec3(value.scan_mm)) fail(`${where}.scan_mm must be [x, y, z] finite mm in DICOM LPS`);
  if (!isFiniteVec3(value.body_mm)) fail(`${where}.body_mm must be [x, y, z] finite mm in chest body frame`);
  if (value.role !== undefined && value.role !== "fit" && value.role !== "check") {
    fail(`${where}.role must be "fit" or "check"`);
  }
  if (expectedRole && value.role !== undefined && value.role !== expectedRole) {
    fail(`${where}.role must be "${expectedRole}"`);
  }
  const pair: LandmarkPair = {
    name,
    scan_mm: [value.scan_mm[0], value.scan_mm[1], value.scan_mm[2]],
    body_mm: [value.body_mm[0], value.body_mm[1], value.body_mm[2]],
  };
  if (value.role !== undefined) pair.role = value.role;
  return pair;
}

function parseLandmarkList(value: unknown, where: string, role: "fit" | "check"): LandmarkPair[] {
  if (!Array.isArray(value)) fail(`${where} must be an array`);
  return value.map((item, index) => parseLandmark(item, `${where}[${index}]`, role));
}

function parseMeasurements(value: unknown, where: string): PatientOrganMeasurements {
  if (!isRecord(value)) fail(`${where} must be an object`);
  const volume_ml = nonNegativeOrNull(value.volume_ml, `${where}.volume_ml`);
  let bbox_mm: PatientOrganMeasurements["bbox_mm"] = null;
  if (value.bbox_mm !== null && value.bbox_mm !== undefined) {
    if (!isRecord(value.bbox_mm)) fail(`${where}.bbox_mm must be an object or null`);
    if (!isFiniteVec3(value.bbox_mm.min) || !isFiniteVec3(value.bbox_mm.max)) {
      fail(`${where}.bbox_mm min/max must be finite [x, y, z] mm`);
    }
    for (let i = 0; i < 3; i++) {
      if (value.bbox_mm.min[i]! > value.bbox_mm.max[i]! + 1e-6) {
        fail(`${where}.bbox_mm.min must not exceed max on axis ${i}`);
      }
    }
    bbox_mm = {
      min: [value.bbox_mm.min[0], value.bbox_mm.min[1], value.bbox_mm.min[2]],
      max: [value.bbox_mm.max[0], value.bbox_mm.max[1], value.bbox_mm.max[2]],
    };
  }
  let bbox_size_mm: Vec3Mm | null = null;
  if (value.bbox_size_mm !== null && value.bbox_size_mm !== undefined) {
    if (!isFiniteVec3(value.bbox_size_mm) || value.bbox_size_mm.some((v) => v < 0)) {
      fail(`${where}.bbox_size_mm must be three non-negative finite mm values or null`);
    }
    bbox_size_mm = [value.bbox_size_mm[0], value.bbox_size_mm[1], value.bbox_size_mm[2]];
  }
  return { volume_ml, bbox_mm, bbox_size_mm };
}

function parseOrgan(value: unknown, index: number): PatientOrganManifest {
  const where = `organs[${index}]`;
  if (!isRecord(value)) fail(`${where} must be an object`);
  const id = requireString(value, "id", where);
  const def = ORGAN_BY_ID[id];
  if (!def) fail(`${where}.id "${id}" is not a known X-Ray Mirror organ id`);
  const label = optionalString(value, "label")?.trim() || def.label;
  if (label !== def.label) {
    fail(`${where}.label must be the canonical label "${def.label}" for id "${id}"`);
  }
  const system = requireString(value, "system", where);
  if (!(ORGAN_SYSTEM_KEYS as readonly string[]).includes(system) || system !== def.system) {
    fail(`${where}.system must be "${def.system}" for organ "${id}"`);
  }
  const mesh_uri = requireString(value, "mesh_uri", where);
  if (mesh_uri.includes("..")) fail(`${where}.mesh_uri must stay inside the study folder`);
  if (value.coordinate_system !== "DICOM_LPS") fail(`${where}.coordinate_system must be "DICOM_LPS"`);
  const mask_uri = optionalString(value, "mask_uri")?.trim() || null;
  const measurements = parseMeasurements(value.measurements, `${where}.measurements`);
  const segLabel = optionalString(value, "segmentation_label")?.trim() || id;
  if (!isRecord(value.provenance)) fail(`${where}.provenance must be an object`);
  const model = requireString(value.provenance, "model", `${where}.provenance`);
  const version = requireString(value.provenance, "version", `${where}.provenance`);
  const task = optionalString(value.provenance, "task");
  const provenance: PatientOrganManifest["provenance"] = { model, version };
  if (task) provenance.task = task;
  return {
    id,
    label,
    system: system as OrganSystemKey,
    mesh_uri,
    mask_uri,
    coordinate_system: "DICOM_LPS",
    measurements,
    segmentation_label: segLabel,
    provenance,
  };
}

function parseRegistration(value: unknown): PatientRegistrationManifest {
  if (!isRecord(value)) fail("registration must be an object");
  const status = value.status;
  if (typeof status !== "string" || !(REG_STATUSES as readonly string[]).includes(status)) {
    fail(`registration.status must be one of ${REG_STATUSES.join(", ")}`);
  }
  if (value.method !== "landmark_rigid") fail('registration.method must be "landmark_rigid"');
  if (value.coordinate_system !== "patient_LPS_to_body_mm") {
    fail('registration.coordinate_system must be "patient_LPS_to_body_mm"');
  }
  const thresholdRaw = value.threshold_mm;
  if (typeof thresholdRaw !== "number" || !Number.isFinite(thresholdRaw) || thresholdRaw <= 0) {
    fail("registration.threshold_mm must be a positive finite number");
  }
  let transform: PatientRegistrationManifest["transform"] = null;
  if (value.transform !== null && value.transform !== undefined) {
    if (!isRecord(value.transform) || !isFiniteMatrix16(value.transform.patient_to_body_mm)) {
      fail("registration.transform.patient_to_body_mm must be a finite row-major 4x4 matrix");
    }
    transform = { patient_to_body_mm: value.transform.patient_to_body_mm.slice() };
  }
  const fit_landmarks = parseLandmarkList(value.fit_landmarks, "registration.fit_landmarks", "fit");
  const check_landmarks = parseLandmarkList(value.check_landmarks, "registration.check_landmarks", "check");
  const fit_rms_mm = nonNegativeOrNull(value.fit_rms_mm, "registration.fit_rms_mm");
  const tre_mm = nonNegativeOrNull(value.tre_mm, "registration.tre_mm");
  const tre_max_mm = nonNegativeOrNull(value.tre_max_mm, "registration.tre_max_mm");
  if (typeof value.independent_check !== "boolean") fail("registration.independent_check must be boolean");
  if (!isRecord(value.quality_gate)) fail("registration.quality_gate must be an object");
  if (typeof value.quality_gate.passed !== "boolean") fail("registration.quality_gate.passed must be boolean");
  const gateThreshold = value.quality_gate.threshold_mm;
  if (typeof gateThreshold !== "number" || !Number.isFinite(gateThreshold) || gateThreshold <= 0) {
    fail("registration.quality_gate.threshold_mm must be a positive finite number");
  }
  const quality_gate: PatientRegistrationManifest["quality_gate"] = {
    passed: value.quality_gate.passed,
    threshold_mm: gateThreshold,
  };
  const gateReason = optionalString(value.quality_gate, "reason");
  if (gateReason) quality_gate.reason = gateReason;
  return {
    status: status as RegistrationStatus,
    method: "landmark_rigid",
    coordinate_system: "patient_LPS_to_body_mm",
    threshold_mm: thresholdRaw,
    transform,
    fit_landmarks,
    check_landmarks,
    fit_rms_mm,
    tre_mm,
    tre_max_mm,
    independent_check: value.independent_check,
    quality_gate,
  };
}

/** Validate an untrusted manifest (bundled demo or user-uploaded CT/MRI study). */
export function validatePatientStudy(raw: unknown): PatientStudyManifest {
  if (!isRecord(raw)) fail("root must be a JSON object");
  if (raw.schema_version !== 1) fail("schema_version must be 1");
  const study_id = requireString(raw, "study_id", "manifest");
  if (raw.anatomy_mode !== "patient_specific") fail('anatomy_mode must be "patient_specific"');

  let subject: PatientStudyManifest["subject"];
  if (raw.subject !== undefined) {
    if (!isRecord(raw.subject)) fail("subject must be an object");
    subject = {};
    const id = optionalString(raw.subject, "id");
    const note = optionalString(raw.subject, "note");
    if (id) subject.id = id;
    if (note) subject.note = note;
  }

  if (!isRecord(raw.source)) fail("source must be an object");
  const modality = raw.source.modality;
  if (typeof modality !== "string" || !(MODALITIES as readonly string[]).includes(modality)) {
    fail(`source.modality must be one of ${MODALITIES.join(", ")}`);
  }
  if (raw.source.coordinate_system !== "DICOM_LPS") fail('source.coordinate_system must be "DICOM_LPS"');
  if (typeof raw.source.geometry_validated !== "boolean") fail("source.geometry_validated must be boolean");
  let spacing_mm: Vec3Mm | undefined;
  if (raw.source.spacing_mm !== undefined) {
    if (!isFiniteVec3(raw.source.spacing_mm) || raw.source.spacing_mm.some((v) => v <= 0)) {
      fail("source.spacing_mm must be three positive finite mm values");
    }
    spacing_mm = [raw.source.spacing_mm[0], raw.source.spacing_mm[1], raw.source.spacing_mm[2]];
  }
  const source: PatientStudyManifest["source"] = {
    modality: modality as PatientModality,
    coordinate_system: "DICOM_LPS",
    geometry_validated: raw.source.geometry_validated,
  };
  const inputFile = optionalString(raw.source, "input_file");
  const orientation = optionalString(raw.source, "orientation");
  if (inputFile) source.input_file = inputFile;
  if (spacing_mm) source.spacing_mm = spacing_mm;
  if (orientation) source.orientation = orientation;
  if (typeof raw.source.synthetic === "boolean") source.synthetic = raw.source.synthetic;

  if (!isRecord(raw.segmentation)) fail("segmentation must be an object");
  const segModel = requireString(raw.segmentation, "model", "segmentation");
  const segStatus = raw.segmentation.status;
  if (typeof segStatus !== "string" || !(SEG_STATUSES as readonly string[]).includes(segStatus)) {
    fail(`segmentation.status must be one of ${SEG_STATUSES.join(", ")}`);
  }
  const review = raw.segmentation.review_status;
  if (typeof review !== "string" || !(REVIEW_STATUSES as readonly string[]).includes(review)) {
    fail(`segmentation.review_status must be one of ${REVIEW_STATUSES.join(", ")}`);
  }
  const segmentation: PatientStudyManifest["segmentation"] = {
    model: segModel,
    status: segStatus as SegmentationStatus,
    review_status: review as ReviewStatus,
  };
  const segTask = optionalString(raw.segmentation, "task");
  const segVersion = optionalString(raw.segmentation, "version");
  if (segTask) segmentation.task = segTask;
  if (segVersion) segmentation.version = segVersion;

  const registration = parseRegistration(raw.registration);

  if (!isRecord(raw.display)) fail("display must be an object");
  if (typeof raw.display.overlay_allowed !== "boolean") fail("display.overlay_allowed must be boolean");
  if (raw.display.frame !== "chest_local_mm") fail('display.frame must be "chest_local_mm"');
  const display: PatientStudyManifest["display"] = {
    overlay_allowed: raw.display.overlay_allowed,
    frame: "chest_local_mm",
  };
  const displayReason = optionalString(raw.display, "reason");
  if (displayReason) display.reason = displayReason;

  if (!Array.isArray(raw.organs) || raw.organs.length === 0) fail("organs must be a non-empty array");
  const organs = raw.organs.map(parseOrgan);
  const ids = new Set<string>();
  for (const organ of organs) {
    if (ids.has(organ.id)) fail(`duplicate organ id "${organ.id}"`);
    ids.add(organ.id);
  }

  const manifest: PatientStudyManifest = {
    schema_version: 1,
    study_id,
    anatomy_mode: "patient_specific",
    source,
    segmentation,
    registration,
    display,
    organs,
  };
  if (subject) manifest.subject = subject;
  if (isRecord(raw.provenance)) manifest.provenance = raw.provenance;
  return manifest;
}

/** Effective registration: uses the manifest matrix when present, otherwise fits from landmarks; TRE is recomputed. */
export function resolvePatientRegistration(manifest: PatientStudyManifest): RegistrationResolution {
  return resolveRegistration(manifest.registration);
}

/** Compact, measurement-grounded summary sent to the AI assistant (no fabricated values). */
export function patientStudySummary(
  manifest: PatientStudyManifest,
  registration: RegistrationResolution = resolvePatientRegistration(manifest),
): PatientStudySummary {
  return {
    study_id: manifest.study_id,
    anatomy_mode: manifest.anatomy_mode,
    source_modality: manifest.source.modality,
    synthetic: Boolean(manifest.source.synthetic),
    segmentation: {
      model: manifest.segmentation.model,
      task: manifest.segmentation.task,
      version: manifest.segmentation.version,
      status: manifest.segmentation.status,
      review_status: manifest.segmentation.review_status,
    },
    organ_count: manifest.organs.length,
    organs: manifest.organs.map((organ) => ({
      id: organ.id,
      volume_ml: organ.measurements.volume_ml,
      bbox_size_mm: organ.measurements.bbox_size_mm,
    })),
    registration: {
      status: registration.status,
      tre_mm: registration.treMm,
      tre_max_mm: registration.treMaxMm,
      threshold_mm: registration.thresholdMm,
      gate_passed: registration.gatePassed,
      independent_check: registration.independentCheck,
      transform_source: registration.transformSource,
    },
  };
}
