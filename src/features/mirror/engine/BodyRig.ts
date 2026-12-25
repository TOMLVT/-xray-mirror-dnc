import * as THREE from "three";
import { ORGAN_SYSTEMS, ORGANS, TORSO_REF_NORM, type OrganSpace, type OrganSystemKey } from "@/constants/organs";
import type { BodyMetrics } from "@/types/common.types";
import type { MaskLike } from "@/types/common.types";
import { measureTorsoWidth } from "../tracking/silhouette";
import {
  angleDeg,
  bodyCoverage,
  bodyUnit,
  type Coverage,
  DepthFromLength,
  POSE,
  PoseSmoother,
  REF,
  type P3,
  type RawLandmark,
} from "./bodyMath";
import {
  buildBodyGeometries,
  buildBodyShellGeometries,
  CHEST_NECK_BASE,
  CHEST_SPINE_BOTTOM,
  LIMB_REF,
  PELVIS_SPINE_TOP,
  type BodyGeometries,
  type BodyShellGeometries,
} from "./bodyGeometry";
import { buildOrganGeometries } from "./organGeometry";
import { detectionScore, jointPlausibility } from "../tracking/detection";

type Mat = THREE.ShaderMaterial;
type BoneMesh = THREE.Mesh<THREE.BufferGeometry, Mat>;
export type MaterialFactory = (
  xray: THREE.ColorRepresentation,
  solid: THREE.ColorRepresentation,
  mode?: number,
) => Mat;

export interface BodyShellPart {
  kind: "veil" | "outline";
  mesh: BoneMesh;
}

interface ShellPair {
  veil: BoneMesh;
  outline: BoneMesh;
}

interface Side {
  sign: 1 | -1;
  shoulder: number;
  elbow: number;
  wrist: number;
  pinky: number;
  index: number;
  thumb: number;
  hip: number;
  knee: number;
  ankle: number;
  heel: number;
  toe: number;
  humerus: BoneMesh;
  radius: BoneMesh;
  ulna: BoneMesh;
  hand: BoneMesh;
  femur: BoneMesh;
  patella: BoneMesh;
  tibia: BoneMesh;
  fibula: BoneMesh;
  foot: BoneMesh;
  shellUpperArm: ShellPair;
  shellForearm: ShellPair;
  shellThigh: ShellPair;
  shellShin: ShellPair;
  shellFoot: ShellPair;
  shellHand: ShellPair;
}

export interface BodyLabelAnchor {
  id: string;
  /** OrganDef id for organ anchors; absent for bone labels. */
  organId?: string;
  /** Unmirrored stage pixels, y up. */
  p: THREE.Vector3;
  /** Layer/system whose visibility controls this label ("body" for bones, organ system for organs). */
  layer: string;
}

/** An organ mesh attached to a torso frame (reference or patient-specific). */
export interface OrganPart {
  id: string;
  label: string;
  system: OrganSystemKey;
  space: OrganSpace;
  /** Normalized torso-space centre [x, y, z] used by reference organs. */
  normalizedAnchor: [number, number, number];
  /** 0 = chest orientation, 1 = pelvis orientation (slerped for abdomen). */
  spineBlend: number;
  /** Label anchor in the mesh's local centimetres (reference meshes are origin-centred). */
  anchor: [number, number, number];
  mesh: BoneMesh;
}

/** Home for a patient-specific organ: geometry already baked into chest-local cm. */
export interface PatientOrganInput {
  id: string;
  label: string;
  system: OrganSystemKey;
  geometry: THREE.BufferGeometry;
  anchor: [number, number, number];
}

const BONE_XRAY = 0xd9f0ff;
const BONE_SOLID = 0xe9e2cf;

/** Label anchors: [structure, mesh key, preferred side (+1 subject's left, -1 right, 0 midline), local point]. */
const LABELS: readonly (readonly [string, string, -1 | 0 | 1, P3])[] = [
  ["Clavicle", "chest", 1, [11, -0.8, 6.6]],
  ["Scapula", "chest", -1, [-15, -6, -7.5]],
  ["Sternum", "chest", 0, [0, -12, 8.7]],
  ["Ribs", "chest", -1, [-13.6, -13, 1]],
  ["Costal cartilage", "cartilage", 1, [6.5, -21.5, 7.4]],
  ["Thoracic vertebrae", "chest", 0, [0, -6, -5.5]],
  ["Intervertebral discs", "chest", 0, [0, -7.6, -4.1]],
  ["Cervical vertebrae", "cervical", 0, [0, 0, 0]],
  ["Lumbar vertebrae", "lumbar", 0, [0, 0, 0]],
  ["Sacrum", "pelvis", 0, [0, 2, -9.6]],
  ["Coccyx", "pelvis", 0, [0, -6.8, -6.2]],
  ["Hip bone (pelvis)", "pelvis", -1, [-12.5, 10, 0]],
  ["Humerus", "humerus", 1, [15, 0, 0]],
  ["Radius", "radius", 1, [12, 1.35, 0]],
  ["Ulna", "ulna", 1, [12, -1.3, 0]],
  ["Femur", "femur", -1, [22, 1.5, 0]],
  ["Patella", "patella", -1, [41.3, 0, 3.4]],
  ["Tibia", "tibia", -1, [18, -0.4, 0]],
  ["Fibula", "fibula", -1, [18, 2.6, -0.8]],
  ["Tarsal bones", "foot", -1, [5.5, 4.2, 0.9]],
  ["Metatarsal bones", "foot", -1, [14.5, 2.7, -0.6]],
  ["Phalanges (toes)", "foot", -1, [20.2, 1.4, 0.4]],
];

/**
 * Coarse pose-hand label anchors: [structure, preferred side, local cm].
 * The pose hand uses the same five groups as the detailed 21-landmark hand
 * tracker so a hand viewed from far away keeps the same anatomy vocabulary.
 * Local frame: wrist origin, +x wrist→fingers, +y thumb side, +z palm front.
 */
const HAND_LABELS: readonly (readonly [string, -1 | 0 | 1, P3])[] = [
  ["Carpal bones (wrist)", 1, [1.1, 0, 0.9]],
  ["Metacarpal", 1, [5.4, 0, 1.05]],
  ["Proximal phalanx", 1, [10.5, -0.61, 0.35]],
  ["Middle phalanx", 1, [13.9, -0.63, 0.32]],
  ["Distal phalanx", 1, [16.3, -0.64, 0.3]],
];

/**
 * Full-body skeleton driven by the 33 MediaPipe pose landmarks: rib cage,
 * sternum, spine, shoulder girdle, pelvis, arm and leg bones, feet and a coarse
 * hand wherever the detailed hand tracker has no hand. Lives in the
 * orthographic (stage-pixel) scene shared with the hand bones.
 */
 export class BodyRig {
  private readonly makeMat: MaterialFactory;
  readonly group = new THREE.Group();
  readonly meshes: BoneMesh[] = [];
  readonly cartilageMeshes: BoneMesh[] = [];
  /** Procedural reference organs (not patient-specific), posed with the torso. */
  readonly organMeshes: OrganPart[] = [];
  /** CT/MRI-segmented patient organs; shown only when the study's registration gate passes. */
  readonly patientOrganMeshes: OrganPart[] = [];
  /** Dark soft-tissue silhouette + blue rim, matching the head's skin veil/outline. */
  readonly shellParts: BodyShellPart[] = [];

  private readonly chest: BoneMesh;
  private readonly cartilage: BoneMesh;
  private readonly pelvis: BoneMesh;
  private readonly lumbar: BoneMesh[] = [];
  private readonly cervical: BoneMesh[] = [];
  private readonly shellChest: ShellPair;
  private readonly shellPelvis: ShellPair;
  private readonly shellNeck: ShellPair;
  private readonly sides: Side[];
  private readonly shellGeos: BodyShellGeometries;

  private readonly smoother = new PoseSmoother();
  private readonly depth = new DepthFromLength();
  private readonly p: THREE.Vector3[] = Array.from({ length: 33 }, () => new THREE.Vector3());
  private vis: boolean[] = [];
  private visRaw: number[] = [];
  private unit = 0;
  private found = false;
  private lastT = 0;
  private jitterPx = 0;
  private hasPrevJoints = false;
  private readonly prevJoints = Array.from({ length: 33 }, () => new THREE.Vector3());
  private prevVisible: boolean[] = [];

  // Live torso frame + silhouette measurements used by the normalized organ space.
  private readonly shoulderMid = new THREE.Vector3();
  private readonly hipMid = new THREE.Vector3();
  private torsoLenPx = 0;
  private pelvisReady = false;
  private readonly chestQ = new THREE.Quaternion();
  private readonly pelvisQ = new THREE.Quaternion();
  private readonly organQ = new THREE.Quaternion();
  private readonly basisMat = new THREE.Matrix4();
  private readonly organOrigin = new THREE.Vector3();
  private readonly organX = new THREE.Vector3();
  private readonly organY = new THREE.Vector3();
  private readonly organZ = new THREE.Vector3();
  private silhouetteChestPx: number | null = null;
  private silhouetteWaistPx: number | null = null;
  private silhouetteSource: "mask" | "pose" = "pose";
  private habitusX = 1;
  private habitusY = 1;
  private habitusZ = 1;

  private readonly X = new THREE.Vector3(1, 0, 0);
  private readonly Y = new THREE.Vector3(0, 1, 0);
  private readonly Z = new THREE.Vector3(0, 0, 1);
  private readonly t1 = new THREE.Vector3();
  private readonly t2 = new THREE.Vector3();
  private readonly t3 = new THREE.Vector3();
  private readonly t4 = new THREE.Vector3();
  private readonly e1 = new THREE.Vector3();
  private readonly e2 = new THREE.Vector3();
  private readonly e3 = new THREE.Vector3();

  constructor(makeMat: MaterialFactory, geos: BodyGeometries = buildBodyGeometries()) {
    this.makeMat = makeMat;
    this.group.visible = false;
    const mk = (geo: THREE.BufferGeometry, xray = BONE_XRAY, solid = BONE_SOLID): BoneMesh => {
      const mesh = new THREE.Mesh(geo, makeMat(xray, solid));
      mesh.material.uniforms.uOrtho!.value = 1;
      // A small cortical fill makes procedural bones read as solid organic structures
      // like the dense head/hand meshes instead of hollow low-poly outlines.
      if (mesh.material.uniforms.uCore) mesh.material.uniforms.uCore.value = 0.085;
      mesh.renderOrder = 1;
      mesh.matrixAutoUpdate = false;
      mesh.frustumCulled = false;
      mesh.visible = false;
      this.group.add(mesh);
      this.meshes.push(mesh);
      return mesh;
    };
    this.shellGeos = buildBodyShellGeometries();
    const mkShell = (geo: THREE.BufferGeometry, kind: "veil" | "outline"): BoneMesh => {
      const color = kind === "veil" ? 0x04070d : 0x6fb6ff;
      const mesh = new THREE.Mesh(geo, kind === "veil" ? makeMat(color, color, 2) : makeMat(color, color, 0));
      mesh.material.uniforms.uOrtho!.value = 1;
      mesh.renderOrder = kind === "veil" ? -10 : 0;
      mesh.matrixAutoUpdate = false;
      mesh.frustumCulled = false;
      mesh.visible = false;
      this.group.add(mesh);
      this.shellParts.push({ kind, mesh });
      return mesh;
    };
    const shellPair = (geo: THREE.BufferGeometry, withOutline = true): ShellPair => {
      const veil = mkShell(geo, "veil");
      return { veil, outline: withOutline ? mkShell(geo, "outline") : veil };
    };
    this.shellChest = shellPair(this.shellGeos.torso);
    this.shellPelvis = shellPair(this.shellGeos.pelvis);
    this.shellNeck = shellPair(this.shellGeos.neck);
    this.pelvis = mk(geos.pelvis);
    this.chest = mk(geos.chest);
    this.cartilage = mk(geos.cartilage, 0x8fd3ff, 0xc9dde3);
    this.cartilageMeshes.push(this.cartilage);
    for (let i = 0; i < 5; i++) this.lumbar.push(mk(geos.vertebra));
    for (let i = 0; i < 7; i++) this.cervical.push(mk(geos.vertebra));
    const side = (sign: 1 | -1): Side => {
      const L = sign === 1;
      return {
        sign,
        shoulder: L ? POSE.leftShoulder : POSE.rightShoulder,
        elbow: L ? POSE.leftElbow : POSE.rightElbow,
        wrist: L ? POSE.leftWrist : POSE.rightWrist,
        pinky: L ? POSE.leftPinky : POSE.rightPinky,
        index: L ? POSE.leftIndex : POSE.rightIndex,
        thumb: L ? POSE.leftThumb : POSE.rightThumb,
        hip: L ? POSE.leftHip : POSE.rightHip,
        knee: L ? POSE.leftKnee : POSE.rightKnee,
        ankle: L ? POSE.leftAnkle : POSE.rightAnkle,
        heel: L ? POSE.leftHeel : POSE.rightHeel,
        toe: L ? POSE.leftFootIndex : POSE.rightFootIndex,
        humerus: mk(geos.humerus),
        radius: mk(geos.radius),
        ulna: mk(geos.ulna),
        hand: mk(geos.hand),
        femur: mk(geos.femur),
        patella: mk(geos.patella),
        tibia: mk(geos.tibia),
        fibula: mk(geos.fibula),
        foot: mk(geos.foot),
        shellUpperArm: shellPair(this.shellGeos.upperArm),
        shellForearm: shellPair(this.shellGeos.forearm),
        shellThigh: shellPair(this.shellGeos.thigh),
        shellShin: shellPair(this.shellGeos.shin),
        shellFoot: shellPair(this.shellGeos.foot),
        // The coarse hand keeps the dark hand-shaped veil but no extra blue glove rim;
        // its bone glow plus the hand veil outline match the detailed hand style.
        shellHand: shellPair(this.shellGeos.hand, false),
      };
    };
    this.sides = [side(1), side(-1)];

    const organGeos = buildOrganGeometries();
    for (const def of ORGANS) {
      const geo = organGeos[def.id];
      if (!geo) continue;
      const system = ORGAN_SYSTEMS[def.system];
      const mesh: BoneMesh = new THREE.Mesh(geo, makeMat(system.color, system.solidColor));
      mesh.material.uniforms.uOrtho!.value = 1;
      mesh.renderOrder = 2;
      mesh.matrixAutoUpdate = false;
      mesh.frustumCulled = false;
      mesh.visible = false;
      this.group.add(mesh);
      this.organMeshes.push({
        id: def.id,
        label: def.label,
        system: def.system,
        space: def.space,
        normalizedAnchor: def.normalizedAnchor,
        spineBlend: def.spineBlend,
        anchor: [0, 0, 0],
        mesh,
      });
    }
  }

  /** Replace the loaded patient-specific organ meshes (geometries become owned by the rig). */
  setPatientOrgans(organs: readonly PatientOrganInput[]): void {
    for (const old of this.patientOrganMeshes) {
      this.group.remove(old.mesh);
      old.mesh.geometry.dispose();
      old.mesh.material.dispose();
    }
    this.patientOrganMeshes.length = 0;
    for (const input of organs) {
      const system = ORGAN_SYSTEMS[input.system];
      const mesh: BoneMesh = new THREE.Mesh(input.geometry, this.makeMat(system.color, system.solidColor));
      mesh.material.uniforms.uOrtho!.value = 1;
      mesh.renderOrder = 2;
      mesh.matrixAutoUpdate = false;
      mesh.frustumCulled = false;
      mesh.visible = false;
      this.group.add(mesh);
      this.patientOrganMeshes.push({
        id: input.id,
        label: input.label,
        system: input.system,
        space: "chest",
        normalizedAnchor: [0, 0, 0],
        spineBlend: 0,
        anchor: input.anchor,
        mesh,
      });
    }
  }

  get isFound(): boolean {
    return this.found;
  }

  /** How much of the body is currently in the picture (head / upper / torso / full). */
  get coverage(): Coverage {
    return this.found ? bodyCoverage(this.vis) : "none";
  }

  /** True only when shoulders, hips and at least one ankle/foot are all in view. */
  get fullBody(): boolean {
    return this.coverage === "full";
  }

  /** True when the torso and hips are visible enough to place reference organs. */
  get torsoVisible(): boolean {
    const c = this.coverage;
    return c === "torso" || c === "full";
  }

  /** Pixels per centimetre of the tracked body (0 when not tracked). */
  get pxPerCm(): number {
    return this.found ? this.unit / REF.shoulderWidth : 0;
  }

  /** Smoothed landmark in stage pixels (y up), if visible. */
  point(i: number): THREE.Vector3 | null {
    return this.found && this.vis[i] ? this.p[i] : null;
  }

  get visibility(): readonly boolean[] {
    return this.vis;
  }

  /** VLM body-habitus calibration for the reference organ layout (1 = nominal). */
  setHabitusScale(x: number, y: number, z: number): void {
    const clean = (value: number) => (Number.isFinite(value) ? Math.min(1.25, Math.max(0.8, value)) : 1);
    this.habitusX = clean(x);
    this.habitusY = clean(y);
    this.habitusZ = clean(z);
  }

  reset(): void {
    this.smoother.reset();
    this.found = false;
    this.group.visible = false;
    this.silhouetteChestPx = null;
    this.silhouetteWaistPx = null;
    this.silhouetteSource = "pose";
    this.pelvisReady = false;
    this.jitterPx = 0;
    this.hasPrevJoints = false;
    this.prevVisible = [];
  }

  /** Smooth and repair the raw landmarks; returns false when no usable body is in view. */
  track(lms: readonly RawLandmark[] | null, tSec: number, W: number, H: number, mask?: MaskLike | null): boolean {
    if (!lms || lms.length < 33) {
      if (tSec - this.lastT > 0.3) this.reset();
      return this.found;
    }
    this.lastT = tSec;
    const sm = this.smoother.update(lms, tSec, W, H);
    this.vis = sm.visible;
    this.visRaw = sm.vis;
    const unit = bodyUnit(sm.pts, sm.visible);
    if (unit === null) {
      this.found = false;
      return false;
    }
    this.unit = unit;
    this.depth.apply(sm.pts, sm.visible, unit);
    sm.pts.forEach((q, i) => this.p[i].set(q[0], q[1], q[2]));
    this.found = true;
    // Static jitter: mean frame-to-frame displacement of stable pose anchors (px/frame).
    if (this.hasPrevJoints) {
      const anchors = [
        POSE.leftShoulder, POSE.rightShoulder, POSE.leftHip, POSE.rightHip,
        POSE.leftKnee, POSE.rightKnee, POSE.leftAnkle, POSE.rightAnkle,
      ];
      let sum = 0;
      let n = 0;
      for (const id of anchors) {
        if (!sm.visible[id] || !this.prevVisible[id]) continue;
        sum += Math.hypot(
          this.p[id].x - this.prevJoints[id].x,
          this.p[id].y - this.prevJoints[id].y,
        );
        n++;
      }
      this.jitterPx = n ? sum / n : 0;
    } else {
      this.jitterPx = 0;
    }
    for (let i = 0; i < 33; i++) this.prevJoints[i].copy(this.p[i]);
    this.prevVisible = sm.visible.slice();
    this.hasPrevJoints = true;
    // Measure the real torso silhouette when a person mask accompanies the pose.
    if (mask) {
      const norm = (i: number) => ({ x: sm.pts[i][0] / W, y: 1 - sm.pts[i][1] / H });
      const hipsVisible = sm.visible[POSE.leftHip] && sm.visible[POSE.rightHip];
      const measured = measureTorsoWidth(
        mask,
        {
          shoulderLeft: norm(POSE.leftShoulder),
          shoulderRight: norm(POSE.rightShoulder),
          hipLeft: hipsVisible ? norm(POSE.leftHip) : null,
          hipRight: hipsVisible ? norm(POSE.rightHip) : null,
        },
        W / H,
      );
      this.silhouetteChestPx = measured.chest === null || measured.chest <= 0 ? null : measured.chest * W;
      this.silhouetteWaistPx = measured.waist === null || measured.waist <= 0 ? null : measured.waist * W;
      this.silhouetteSource = this.silhouetteChestPx === null ? "pose" : "mask";
    } else {
      this.silhouetteChestPx = null;
      this.silhouetteWaistPx = null;
      this.silhouetteSource = "pose";
    }
    return true;
  }

  private place(mesh: BoneMesh, origin: THREE.Vector3): void {
    mesh.matrix.makeBasis(this.e1, this.e2, this.e3).setPosition(origin);
    mesh.matrixWorldNeedsUpdate = true;
    mesh.visible = true;
    mesh.userData.placed = true;
  }

  private placeShell(pair: ShellPair, matrix: THREE.Matrix4): void {
    for (const mesh of [pair.veil, pair.outline]) {
      mesh.matrix.copy(matrix);
      mesh.matrixWorldNeedsUpdate = true;
      mesh.visible = true;
      mesh.userData.placed = true;
    }
  }

  /** a − (a·u)u, normalised; falls back to `fallback` when a is (nearly) parallel to u. */
  private orth(out: THREE.Vector3, a: THREE.Vector3, u: THREE.Vector3, fallback: THREE.Vector3): THREE.Vector3 {
    out.copy(a).addScaledVector(u, -a.dot(u));
    if (out.lengthSq() < 1e-6 * Math.max(1, a.lengthSq())) {
      out.copy(fallback).addScaledVector(u, -fallback.dot(u));
      if (out.lengthSq() < 1e-9) out.set(0, 0, 1).addScaledVector(u, -u.z);
    }
    return out.normalize();
  }

  /** Place a bone that spans joints a→b, with `across` as its local +y direction. */
  private limb(mesh: BoneMesh, a: THREE.Vector3, b: THREE.Vector3, refLen: number, across: THREE.Vector3, sign: number, thick: number): void {
    const s = this.unit / REF.shoulderWidth;
    this.t1.subVectors(b, a);
    const len = Math.max(1e-3, this.t1.length());
    this.t1.divideScalar(len);
    this.orth(this.t2, across, this.t1, this.Z);
    const k = Math.min(1.8 * s, Math.max(0.25 * s, len / refLen));
    this.e1.copy(this.t1).multiplyScalar(k);
    this.e2.copy(this.t2).multiplyScalar(s * thick);
    this.e3.crossVectors(this.t1, this.t2).multiplyScalar(s * thick * sign);
    this.place(mesh, a);
  }

  /**
   * Pose every bone for this frame. `skullBase` is the top of the neck in stage
   * pixels (from the head model), `trackedWrists` the wrists the detailed hand
   * tracker already covers.
   */
  update(skullBase: THREE.Vector3 | null, trackedWrists: readonly THREE.Vector3[]): void {
    for (const m of this.meshes) {
      m.visible = false;
      m.userData.placed = false;
    }
    for (const o of this.organMeshes) {
      o.mesh.visible = false;
      o.mesh.userData.placed = false;
    }
    for (const o of this.patientOrganMeshes) {
      o.mesh.visible = false;
      o.mesh.userData.placed = false;
    }
    for (const part of this.shellParts) {
      part.mesh.visible = false;
      part.mesh.userData.placed = false;
    }
    this.group.visible = this.found;
    if (!this.found) return;
    const v = this.vis;
    const P = this.p;
    const s = this.unit / REF.shoulderWidth;
    const LS = POSE.leftShoulder;
    const RS = POSE.rightShoulder;
    const LH = POSE.leftHip;
    const RH = POSE.rightHip;
    const hips = v[LH] && v[RH];

    // Chest frame from the shoulders (and the hips for "up", when in view).
    const SM = this.t3.addVectors(P[LS], P[RS]).multiplyScalar(0.5);
    this.X.subVectors(P[LS], P[RS]).normalize();
    let sy = s;
    const up = this.t4;
    if (hips) {
      up.addVectors(P[LH], P[RH]).multiplyScalar(-0.5).add(SM);
      sy = Math.min(1.2 * s, Math.max(0.85 * s, up.length() / REF.torso));
    } else {
      up.set(-this.X.y, this.X.x, 0);
      if (up.y < 0) up.negate();
    }
    this.orth(this.Y, up, this.X, new THREE.Vector3(0, 1, 0));
    this.Z.crossVectors(this.X, this.Y).normalize();
    this.e1.copy(this.X).multiplyScalar(s);
    this.e2.copy(this.Y).multiplyScalar(sy);
    this.e3.copy(this.Z).multiplyScalar(s);
    this.place(this.chest, SM);
    this.shoulderMid.copy(SM);
    this.chestQ.setFromRotationMatrix(this.basisMat.makeBasis(this.X, this.Y, this.Z));
    this.pelvisReady = false;
    this.torsoLenPx = REF.torso * s;
    this.cartilage.matrix.copy(this.chest.matrix);
    this.cartilage.matrixWorldNeedsUpdate = true;
    this.cartilage.visible = true;
    this.cartilage.userData.placed = true;
    const chestM = this.chest.matrix;
    this.placeShell(this.shellChest, chestM);

    // Pelvis frame from the hips.
    let lateralLeg = this.X;
    if (hips) {
      const HM = new THREE.Vector3().addVectors(P[LH], P[RH]).multiplyScalar(0.5);
      const Xp = new THREE.Vector3().subVectors(P[LH], P[RH]);
      const hipW = Xp.length();
      Xp.normalize();
      const Yp = this.orth(new THREE.Vector3(), this.Y, Xp, this.Y);
      const Zp = new THREE.Vector3().crossVectors(Xp, Yp).normalize();
      const sp = Math.min(1.35 * s, Math.max(0.75 * s, hipW / REF.hipWidth));
      this.e1.copy(Xp).multiplyScalar(sp);
      this.e2.copy(Yp).multiplyScalar(sy);
      this.e3.copy(Zp).multiplyScalar(sp);
      this.place(this.pelvis, HM);
      this.placeShell(this.shellPelvis, this.pelvis.matrix);
      this.pelvisReady = true;
      this.hipMid.copy(HM);
      this.torsoLenPx = Math.max(0.5 * this.unit, this.shoulderMid.distanceTo(HM));
      this.pelvisQ.setFromRotationMatrix(this.basisMat.makeBasis(Xp, Yp, Zp));
      lateralLeg = Xp;

      // Lumbar spine: a lordotic curve from below T12 to the top of the sacrum.
      const a = new THREE.Vector3().fromArray(CHEST_SPINE_BOTTOM).applyMatrix4(chestM);
      const b = new THREE.Vector3().fromArray(PELVIS_SPINE_TOP).applyMatrix4(this.pelvis.matrix);
      const c = new THREE.Vector3().addVectors(a, b).multiplyScalar(0.5).addScaledVector(this.Z, 2.2 * s);
      this.spine(this.lumbar, a, c, b, 1.12 * s);
    }

    // Cervical spine: from the skull base down to C7.
    if (skullBase) {
      const b = new THREE.Vector3().fromArray(CHEST_NECK_BASE).applyMatrix4(chestM);
      const c = new THREE.Vector3().addVectors(skullBase, b).multiplyScalar(0.5).addScaledVector(this.Z, 1.0 * s);
      this.spine(this.cervical, skullBase, c, b, 0.72 * s);
      // Soft neck envelope bridges the head skin down to the shoulder shell.
      this.limb(this.shellNeck.veil, b, skullBase, 14, this.X, 1, 1);
      this.placeShell(this.shellNeck, this.shellNeck.veil.matrix);
    }

    for (const sd of this.sides) {
      const lateral = new THREE.Vector3().copy(this.X).multiplyScalar(sd.sign);
      // Upper arm: epicondyles lie on the elbow's flexion axis when the arm is bent.
      if (v[sd.shoulder] && v[sd.elbow]) {
        const across = lateral.clone();
        if (v[sd.wrist]) {
          const u = new THREE.Vector3().subVectors(P[sd.elbow], P[sd.shoulder]).normalize();
          const f = new THREE.Vector3().subVectors(P[sd.wrist], P[sd.elbow]).normalize();
          const n = new THREE.Vector3().crossVectors(u, f);
          const sin = n.length();
          if (sin > 0.25) across.copy(n.normalize()).lerp(lateral, Math.max(0, 0.6 - sin)).normalize();
        }
        this.limb(sd.humerus, P[sd.shoulder], P[sd.elbow], LIMB_REF.humerus, across, sd.sign, 1);
        this.placeShell(sd.shellUpperArm, sd.humerus.matrix);
      }
      // Forearm: the radius sits on the thumb side.
      if (v[sd.elbow] && v[sd.wrist]) {
        const across = v[sd.thumb] && v[sd.pinky]
          ? new THREE.Vector3().subVectors(P[sd.thumb], P[sd.pinky])
          : lateral.clone();
        this.limb(sd.radius, P[sd.elbow], P[sd.wrist], LIMB_REF.forearm, across, sd.sign, 1);
        sd.ulna.matrix.copy(sd.radius.matrix);
        sd.ulna.matrixWorldNeedsUpdate = true;
        sd.ulna.visible = true;
        sd.ulna.userData.placed = true;
        this.placeShell(sd.shellForearm, sd.radius.matrix);
      }
      // Coarse hand from the pose, only where the detailed hand tracker has nothing.
      // Match the nearest tracked wrist (so a detailed hand on one side never leaves
      // a duplicate pose hand drawn over it when the pose wrist is slightly off).
      if (v[sd.wrist] && v[sd.index] && v[sd.pinky]) {
        const w = P[sd.wrist];
        const otherWristId = sd.sign === 1 ? POSE.rightWrist : POSE.leftWrist;
        const otherWrist = v[otherWristId] ? P[otherWristId] : null;
        const covered = trackedWrists.some((q) => {
          const ownDist = q.distanceTo(w);
          if (ownDist > Math.max(0.75 * this.unit, 12)) return false;
          return !otherWrist || ownDist <= q.distanceTo(otherWrist) + 0.08 * this.unit;
        });
        if (!covered) {
          const knuckles = new THREE.Vector3().addVectors(P[sd.index], P[sd.pinky]).multiplyScalar(0.5);
          const across = v[sd.thumb]
            ? new THREE.Vector3().subVectors(P[sd.thumb], P[sd.pinky])
            : new THREE.Vector3().subVectors(P[sd.index], P[sd.pinky]);
          // Pose hand points sit near the knuckles; keep the palm within a sane size.
          const len = Math.min(1.3, Math.max(0.6, knuckles.distanceTo(w) / (LIMB_REF.hand * s)));
          const tip = knuckles.sub(w).normalize().multiplyScalar(len * LIMB_REF.hand * s).add(w);
          this.limb(sd.hand, w, tip, LIMB_REF.hand, across, sd.sign, 1);
          this.placeShell(sd.shellHand, sd.hand.matrix);
        }
      }
      // Legs: fibula on the lateral side, patella in front.
      const legLateral = new THREE.Vector3().copy(lateralLeg).multiplyScalar(sd.sign);
      if (v[sd.hip] && v[sd.knee]) {
        this.limb(sd.femur, P[sd.hip], P[sd.knee], LIMB_REF.femur, legLateral, sd.sign, 1);
        sd.patella.matrix.copy(sd.femur.matrix);
        sd.patella.matrixWorldNeedsUpdate = true;
        sd.patella.visible = true;
        sd.patella.userData.placed = true;
        this.placeShell(sd.shellThigh, sd.femur.matrix);
      }
      if (v[sd.knee] && v[sd.ankle]) {
        this.limb(sd.tibia, P[sd.knee], P[sd.ankle], LIMB_REF.shin, legLateral, sd.sign, 1);
        sd.fibula.matrix.copy(sd.tibia.matrix);
        sd.fibula.matrixWorldNeedsUpdate = true;
        sd.fibula.visible = true;
        sd.fibula.userData.placed = true;
        this.placeShell(sd.shellShin, sd.tibia.matrix);
      }
      if (v[sd.ankle] && v[sd.heel] && v[sd.toe]) {
        const fx = new THREE.Vector3().subVectors(P[sd.toe], P[sd.heel]);
        const flen = Math.max(1e-3, fx.length());
        fx.divideScalar(flen);
        const fy = this.orth(new THREE.Vector3(), new THREE.Vector3().subVectors(P[sd.ankle], P[sd.heel]), fx, this.Y);
        const fz = this.orth(new THREE.Vector3(), legLateral, fx, new THREE.Vector3().crossVectors(fx, fy));
        fz.addScaledVector(fy, -fz.dot(fy)).normalize();
        const k = Math.min(1.8 * s, Math.max(0.3 * s, flen / LIMB_REF.foot));
        this.e1.copy(fx).multiplyScalar(k);
        this.e2.copy(fy).multiplyScalar(s);
        this.e3.copy(fz).multiplyScalar(s);
        this.place(sd.foot, P[sd.heel]);
        this.placeShell(sd.shellFoot, sd.foot.matrix);
      }
    }

    // Reference organs live in normalized torso space: shoulder→hip Y, measured
    // silhouette width X, estimated depth Z, with chest↔pelvis orientation slerp.
    this.placeReferenceOrgans();
    // Patient organs live in chest-local coordinates (already registered from DICOM LPS).
    for (const o of this.patientOrganMeshes) {
      o.mesh.matrix.copy(chestM);
      o.mesh.matrixWorldNeedsUpdate = true;
      o.mesh.visible = true;
      o.mesh.userData.placed = true;
    }
  }

  /** Place reference organs in the live normalized torso space (no fixed cm anchors). */
  private placeReferenceOrgans(): void {
    const chestSilhouetteRatio =
      this.silhouetteChestPx !== null && this.unit > 0 ? this.silhouetteChestPx / (0.8 * this.unit) : 1;
    // Clamp outlier masks (arms merged with the torso, loose outerwear) to a sane body range.
    const maskRatio = Math.min(1.3, Math.max(0.7, chestSilhouetteRatio));
    const halfWidthPx = 0.5 * this.unit * maskRatio * this.habitusX;
    const torsoLenPx = Math.max(0.5 * this.unit, this.torsoLenPx * this.habitusY);
    const depthHalfPx =
      halfWidthPx * (TORSO_REF_NORM.halfDepthCm / TORSO_REF_NORM.halfWidthCm) * this.habitusZ;
    const scaleXZ = halfWidthPx / TORSO_REF_NORM.halfWidthCm;
    const scaleY = torsoLenPx / TORSO_REF_NORM.lengthCm;

    for (const o of this.organMeshes) {
      if (o.space === "pelvis" && !this.pelvisReady) continue;
      const [ax, ay, az] = o.normalizedAnchor;
      const blend = Math.min(1, Math.max(0, o.spineBlend));
      this.organQ.copy(this.chestQ);
      if (this.pelvisReady && blend > 0) this.organQ.slerp(this.pelvisQ, blend);
      this.organX.set(1, 0, 0).applyQuaternion(this.organQ);
      this.organY.set(0, 1, 0).applyQuaternion(this.organQ);
      this.organZ.set(0, 0, 1).applyQuaternion(this.organQ);

      // Spine position: interpolate shoulder→hip at normalized y (extrapolate gently outside 0..1).
      const y = Math.min(1.1, Math.max(-0.1, ay));
      if (this.pelvisReady) {
        this.organOrigin.copy(this.hipMid).sub(this.shoulderMid).multiplyScalar(y).add(this.shoulderMid);
      } else {
        this.organOrigin.copy(this.shoulderMid).addScaledVector(this.organY, -y * torsoLenPx);
      }
      this.organOrigin.addScaledVector(this.organX, ax * halfWidthPx);
      this.organOrigin.addScaledVector(this.organZ, az * depthHalfPx);

      this.e1.copy(this.organX).multiplyScalar(scaleXZ);
      this.e2.copy(this.organY).multiplyScalar(scaleY);
      this.e3.copy(this.organZ).multiplyScalar(scaleXZ);
      o.mesh.matrix.makeBasis(this.e1, this.e2, this.e3).setPosition(this.organOrigin);
      o.mesh.matrixWorldNeedsUpdate = true;
      o.mesh.visible = true;
      o.mesh.userData.placed = true;
    }
  }

  /** Vertebrae along a quadratic Bézier a→c→b, each oriented along the curve. */
  private spine(list: BoneMesh[], a: THREE.Vector3, c: THREE.Vector3, b: THREE.Vector3, scale: number): void {
    const n = list.length;
    const pos = new THREE.Vector3();
    const tan = new THREE.Vector3();
    for (let k = 0; k < n; k++) {
      const t = (k + 0.5) / n;
      const it = 1 - t;
      pos.set(0, 0, 0).addScaledVector(a, it * it).addScaledVector(c, 2 * it * t).addScaledVector(b, t * t);
      tan.set(0, 0, 0).addScaledVector(a, -2 * it).addScaledVector(c, 2 * (1 - 2 * t)).addScaledVector(b, 2 * t);
      // Curve runs top → bottom; the vertebra's +y points back up.
      this.e2.copy(tan).negate();
      if (this.e2.lengthSq() < 1e-9) this.e2.copy(this.Y);
      this.e2.normalize();
      this.orth(this.e1, this.X, this.e2, this.X);
      this.e3.crossVectors(this.e1, this.e2).normalize().multiplyScalar(scale);
      this.e1.multiplyScalar(scale);
      this.e2.multiplyScalar(scale);
      this.place(list[k], pos);
    }
  }

  /** Where the neck meets the skull, estimated from the ears when no head model is placed. */
  skullBaseFromPose(out: THREE.Vector3): THREE.Vector3 | null {
    if (!this.found) return null;
    const v = this.vis;
    const P = this.p;
    const s = this.unit / REF.shoulderWidth;
    if (v[POSE.leftEar] && v[POSE.rightEar]) out.addVectors(P[POSE.leftEar], P[POSE.rightEar]).multiplyScalar(0.5);
    else if (v[POSE.nose]) out.copy(P[POSE.nose]).addScaledVector(this.Z, -8 * s);
    else return null;
    return out.addScaledVector(this.Y, -4.5 * s);
  }

  /** Label anchors (unmirrored pixels, y up) for the structures currently drawn. */
  labelAnchors(): BodyLabelAnchor[] {
    if (!this.found) return [];
    const out: BodyLabelAnchor[] = [];
    const pick = (key: string, side: -1 | 0 | 1): BoneMesh | null => {
      if (key === "chest") return this.chest.visible ? this.chest : null;
      if (key === "cartilage") return this.cartilage.visible ? this.cartilage : null;
      if (key === "pelvis") return this.pelvis.visible ? this.pelvis : null;
      if (key === "lumbar") return this.lumbar[2].visible ? this.lumbar[2] : null;
      if (key === "cervical") return this.cervical[3].visible ? this.cervical[3] : null;
      const order = side === -1 ? [this.sides[1], this.sides[0]] : [this.sides[0], this.sides[1]];
      for (const sd of order) {
        const m = (sd as unknown as Record<string, BoneMesh>)[key];
        if (m?.visible) return m;
      }
      return null;
    };
    for (const [id, key, side, local] of LABELS) {
      const m = pick(key, side);
      if (!m) continue;
      out.push({ id, layer: "body", p: new THREE.Vector3(local[0], local[1], local[2]).applyMatrix4(m.matrix) });
    }
    for (const [id, side, local] of HAND_LABELS) {
      const m = pick("hand", side);
      if (!m) continue;
      out.push({ id, layer: "body", p: new THREE.Vector3(local[0], local[1], local[2]).applyMatrix4(m.matrix) });
    }
    for (const o of [...this.organMeshes, ...this.patientOrganMeshes]) {
      if (!o.mesh.visible) continue;
      const p = new THREE.Vector3(o.anchor[0], o.anchor[1], o.anchor[2]).applyMatrix4(o.mesh.matrix);
      out.push({ id: o.label, organId: o.id, layer: o.system, p });
    }
    return out;
  }

  metrics(headSource: BodyMetrics["headSource"]): BodyMetrics {
    const v = this.vis;
    const P = this.p;
    const visibleJoints = this.found ? v.filter(Boolean).length : 0;
    const coverage = this.found ? bodyCoverage(v) : "none";
    const arr = (q: THREE.Vector3): P3 => [q.x, q.y, q.z];
    const joint = (a: number, b: number, c: number) =>
      this.found && v[a] && v[b] && v[c] ? Math.round(angleDeg(arr(P[a]), arr(P[b]), arr(P[c]))) : null;
    const LS = POSE.leftShoulder;
    const RS = POSE.rightShoulder;
    const both = this.found && v[LS] && v[RS];
    const deg = (r: number) => Math.round((r * 180) / Math.PI);
    let lean: number | null = null;
    if (both && v[POSE.leftHip] && v[POSE.rightHip]) {
      const dx = (P[LS].x + P[RS].x - P[23].x - P[24].x) / 2;
      const dy = (P[LS].y + P[RS].y - P[23].y - P[24].y) / 2;
      lean = deg(Math.atan2(dx, dy));
    }
    const elbow = [joint(LS, POSE.leftElbow, POSE.leftWrist), joint(RS, POSE.rightElbow, POSE.rightWrist)] as [number | null, number | null];
    const knee = [joint(POSE.leftHip, POSE.leftKnee, POSE.leftAnkle), joint(POSE.rightHip, POSE.rightKnee, POSE.rightAnkle)] as [number | null, number | null];
    const coreIds = [
      POSE.leftShoulder, POSE.rightShoulder, POSE.leftElbow, POSE.rightElbow,
      POSE.leftWrist, POSE.rightWrist, POSE.leftHip, POSE.rightHip,
      POSE.leftKnee, POSE.rightKnee, POSE.leftAnkle, POSE.rightAnkle,
    ];
    const coreVis = coreIds.map((i) => (this.found ? this.visRaw[i] ?? 0 : 0));
    const visibility = coreVis.length ? coreVis.reduce((a, b) => a + b, 0) / coreVis.length : 0;
    const anatomical = this.found ? jointPlausibility([...elbow, ...knee]) : 0;
    const detection = {
      visibility: Number(visibility.toFixed(3)),
      reprojection: null as number | null,
      anatomical: Number(anatomical.toFixed(3)),
      score: detectionScore({ visibility, reprojection: null, anatomical }),
    };
    return {
      found: this.found,
      visibleJoints,
      coverage,
      headSource,
      shoulderTiltDeg: both ? deg(Math.atan2(P[LS].y - P[RS].y, P[LS].x - P[RS].x)) : null,
      torsoLeanDeg: lean,
      turnDeg: both ? deg(Math.atan2(P[LS].z - P[RS].z, Math.abs(P[LS].x - P[RS].x) + 1e-6)) : null,
      elbowDeg: elbow,
      kneeDeg: knee,
      pxPerCm: this.found ? Number(this.pxPerCm.toFixed(2)) : null,
      jitterPx: this.found ? Number(this.jitterPx.toFixed(3)) : 0,
      torsoWidthCm:
        this.found && this.silhouetteChestPx !== null && this.pxPerCm > 0
          ? Number((this.silhouetteChestPx / this.pxPerCm).toFixed(1))
          : null,
      waistWidthCm:
        this.found && this.silhouetteWaistPx !== null && this.pxPerCm > 0
          ? Number((this.silhouetteWaistPx / this.pxPerCm).toFixed(1))
          : null,
      torsoWidthSource: this.silhouetteSource,
      visibilityMean: this.found && this.visRaw.length ? Number((this.visRaw.reduce((a, b) => a + b, 0) / this.visRaw.length).toFixed(2)) : 0,
      detectionScore: detection.score,
      detection,
    };
  }

  /** Polyline silhouette of the tracked body, for the dark veil when no segmentation mask is available. */
  veilStrokes(): { width: number; pts: THREE.Vector3[] }[] {
    if (!this.found) return [];
    const v = this.vis;
    const P = this.p;
    const u = this.unit;
    const out: { width: number; pts: THREE.Vector3[] }[] = [];
    const chain = (ids: number[], width: number) => {
      const pts = ids.filter((i) => v[i]).map((i) => P[i]);
      if (pts.length >= 2) out.push({ width: width * u, pts });
    };
    chain([POSE.leftShoulder, POSE.leftElbow, POSE.leftWrist, POSE.leftIndex], 0.3);
    chain([POSE.rightShoulder, POSE.rightElbow, POSE.rightWrist, POSE.rightIndex], 0.3);
    chain([POSE.leftHip, POSE.leftKnee, POSE.leftAnkle, POSE.leftFootIndex], 0.4);
    chain([POSE.rightHip, POSE.rightKnee, POSE.rightAnkle, POSE.rightFootIndex], 0.4);
    return out;
  }

  /** Torso quad (shoulders and hips, or shoulders extended down when hips are out of view). */
  torsoPolygon(): THREE.Vector3[] | null {
    if (!this.found) return null;
    const v = this.vis;
    const P = this.p;
    const LS = P[POSE.leftShoulder];
    const RS = P[POSE.rightShoulder];
    const out = (a: THREE.Vector3, k: number) => a.clone().addScaledVector(this.X, k).setZ(0);
    if (v[POSE.leftHip] && v[POSE.rightHip]) {
      return [out(LS, 0.08 * this.unit), out(P[POSE.leftHip], 0.12 * this.unit), out(P[POSE.rightHip], -0.12 * this.unit), out(RS, -0.08 * this.unit)];
    }
    const down = this.Y.clone().multiplyScalar(-1.4 * this.unit);
    return [out(LS, 0.08 * this.unit), out(LS.clone().add(down), 0), out(RS.clone().add(down), 0), out(RS, -0.08 * this.unit)];
  }
}
