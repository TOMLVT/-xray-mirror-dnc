import type { OrganSystemKey } from "../constants/organs.js";

export type LayerKey =
  | "skull" | "brain" | "muscles" | "eyes" | "outline" | "hands" | "body"
  | OrganSystemKey;
export type StyleKey = "xray" | "solid";
export type RevealKey = "whole" | "left" | "right" | "top" | "bottom" | "lens";
export type PresetKey = "skull" | "brain" | "muscles" | "body" | "organs" | "all";
export type OrganSource = "reference" | "patient";
export type Locale = "en" | "vi";
export type BodyHabitus = "slim" | "average" | "full" | "unknown";

export interface TorsoScaleAdjustment {
  scaleX: number;
  scaleY: number;
  scaleZ: number;
}

/** Validated JSON returned by the asynchronous VLM calibration/QA layer. */
export interface VlmCalibration {
  bodyType: BodyHabitus;
  looseClothingDetected: boolean;
  torsoScaleAdjustment: TorsoScaleAdjustment;
  overlayAlignmentScore: number;
  correctionHint: string;
  userFeedback: string;
}

export interface Settings {
  skull: boolean;
  brain: boolean;
  muscles: boolean;
  eyes: boolean;
  outline: boolean;
  hands: boolean;
  body: boolean;
  respiratory: boolean;
  cardiovascular: boolean;
  digestive: boolean;
  urinary: boolean;
  organSource: OrganSource;
  style: StyleKey;
  bright: number;
  real: number;
  feather: number;
  reveal: RevealKey;
  cut: number;
  showdata: boolean;
  fs: number;
  fw: number;
  fh: number;
  fd: number;
  fx: number;
  fy: number;
  fz: number;
  labels: boolean;
  locale: Locale;
}

export type Vec3 = [number, number, number];
export type Vec2 = [number, number];

export interface MeshMeta {
  name: string;
  offV: number;
  nv: number;
  offI: number;
  ni: number;
  min: Vec3;
  size: Vec3;
}

export interface AnatomyLabel {
  /** Canonical English name, also the dictionary key for the atlas. */
  t: string;
  layer: string;
  jaw: number;
  pts: Vec3[];
}

export interface AnatomyMeta {
  labels: AnatomyLabel[];
  meshes: MeshMeta[];
  jawPivot: Vec3;
  demoHand: Vec3[];
  fit: Record<string, Vec3>;
}

export interface TrackingMetrics {
  faceFound: boolean;
  facePointCount: number;
  distanceCm: number;
  yawDeg: number;
  pitchDeg: number;
  rollDeg: number;
  jawOpen: number;
  fitScale: number;
  fitX: number;
  fitY: number;
  hands: ("left" | "right")[];
  indexTip: Vec2 | null;
  layers: LayerKey[];
  fps: number;
  body: BodyMetrics;
  /** OrganDef id nearest the raised hand's index fingertip, if any (Layer-1 pointer picking). */
  pointerOrgan: string | null;
  /** Face-model reprojection residual in stage pixels (null when no face model is fitted). */
  reprojectionErrorPx: number | null;
  /** Percentage of projected organ samples inside the live person mask (null without a mask). */
  torsoContainmentRate: number | null;
  /** IoU between the projected torso polygon and the live person mask (null without a mask). */
  torsoIoU: number | null;
  /** Per-organ confidence / occlusion / in-bounds status for the analytics dashboard. */
  organScores: Record<string, OrganTelemetry>;
}

export interface OrganTelemetry {
  confidence: number;
  isOccluded: boolean;
  inBounds: boolean;
  containment: number | null;
  system: OrganSystemKey;
}

export interface BodyMetrics {
  found: boolean;
  /** Pose landmarks currently trusted (of 33). */
  visibleJoints: number;
  /** How much of the body is in the picture. */
  coverage: "none" | "head" | "upper" | "torso" | "full";
  /** Where the skull model is placed from: the face mesh, the body pose (far away), or nowhere. */
  headSource: "face" | "pose" | "none";
  shoulderTiltDeg: number | null;
  torsoLeanDeg: number | null;
  /** Positive when the subject's left shoulder is nearer the camera. */
  turnDeg: number | null;
  /** Inner joint angles, [left, right]; 180 = straight. */
  elbowDeg: [number | null, number | null];
  kneeDeg: [number | null, number | null];
  pxPerCm: number | null;
  /** Mean frame-to-frame landmark displacement of stable joints, px/frame. */
  jitterPx: number;
  /** Measured chest/waist silhouette width in cm when a person mask was available. */
  torsoWidthCm: number | null;
  waistWidthCm: number | null;
  torsoWidthSource: "mask" | "pose";
  visibilityMean: number;
  /** Heuristic 0..1 body detection score (visibility, silhouette reprojection, joint plausibility). */
  detectionScore: number;
  detection: {
    visibility: number;
    reprojection: number | null;
    anatomical: number;
  };
}

/** Person-segmentation mask: one value per pixel, row by row. */
export interface MaskLike {
  data: ArrayLike<number>;
  width: number;
  height: number;
}
