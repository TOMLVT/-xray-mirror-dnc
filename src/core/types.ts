import type { OrganSystemKey } from "./organs.js";

export type LayerKey =
  | "skull" | "brain" | "muscles" | "eyes" | "outline" | "hands" | "body"
  | OrganSystemKey;
export type StyleKey = "xray" | "solid";
export type RevealKey = "whole" | "left" | "right" | "top" | "bottom" | "lens";
export type PresetKey = "skull" | "brain" | "muscles" | "body" | "organs" | "all";
export type OrganSource = "reference" | "patient";
export type Locale = "en" | "vi";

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
  visibilityMean: number;
}
