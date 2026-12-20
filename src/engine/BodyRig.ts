import * as THREE from "three";
import { ORGAN_SYSTEMS, ORGANS, type OrganSystemKey } from "../core/organs";
import type { BodyMetrics } from "../core/types";
import {
  angleDeg,
  bodyCoverage,
  bodyUnit,
  DepthFromLength,
  POSE,
  PoseSmoother,
  REF,
  type P3,
  type RawLandmark,
} from "./bodyMath";
import {
  buildBodyGeometries,
  CHEST_NECK_BASE,
  CHEST_SPINE_BOTTOM,
  LIMB_REF,
  PELVIS_SPINE_TOP,
  type BodyGeometries,
} from "./bodyGeometry";
import { buildOrganGeometries } from "./organGeometry";

type Mat = THREE.ShaderMaterial;
type BoneMesh = THREE.Mesh<THREE.BufferGeometry, Mat>;
export type MaterialFactory = (xray: THREE.ColorRepresentation, solid: THREE.ColorRepresentation) => Mat;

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
}

export interface BodyLabelAnchor {
  id: string;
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
  space: "chest" | "pelvis";
  /** Label anchor in the organ's torso-local centimetres. */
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
  ["Cervical vertebrae", "cervical", 0, [0, 0, 0]],
  ["Lumbar vertebrae", "lumbar", 0, [0, 0, 0]],
  ["Sacrum", "pelvis", 0, [0, 2, -9.6]],
  ["Hip bone (pelvis)", "pelvis", -1, [-12.5, 10, 0]],
  ["Humerus", "humerus", 1, [15, 0, 0]],
  ["Radius", "radius", 1, [12, 1.35, 0]],
  ["Ulna", "ulna", 1, [12, -1.3, 0]],
  ["Femur", "femur", -1, [22, 1.5, 0]],
  ["Patella", "patella", -1, [41.3, 0, 3.4]],
  ["Tibia", "tibia", -1, [18, -0.4, 0]],
  ["Fibula", "fibula", -1, [18, 2.6, -0.8]],
  ["Foot bones (tarsals & metatarsals)", "foot", -1, [12, 3, 0]],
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

  private readonly chest: BoneMesh;
  private readonly cartilage: BoneMesh;
  private readonly pelvis: BoneMesh;
  private readonly lumbar: BoneMesh[] = [];
  private readonly cervical: BoneMesh[] = [];
  private readonly sides: Side[];

  private readonly smoother = new PoseSmoother();
  private readonly depth = new DepthFromLength();
  private readonly p: THREE.Vector3[] = Array.from({ length: 33 }, () => new THREE.Vector3());
  private vis: boolean[] = [];
  private visRaw: number[] = [];
  private unit = 0;
  private found = false;
  private lastT = 0;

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
      mesh.matrixAutoUpdate = false;
      mesh.frustumCulled = false;
      mesh.visible = false;
      this.group.add(mesh);
      this.meshes.push(mesh);
      return mesh;
    };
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
      mesh.matrixAutoUpdate = false;
      mesh.frustumCulled = false;
      mesh.visible = false;
      this.group.add(mesh);
      this.organMeshes.push({
        id: def.id,
        label: def.label,
        system: def.system,
        space: def.space,
        anchor: def.anchor,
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
      mesh.matrixAutoUpdate = false;
      mesh.frustumCulled = false;
      mesh.visible = false;
      this.group.add(mesh);
      this.patientOrganMeshes.push({
        id: input.id,
        label: input.label,
        system: input.system,
        space: "chest",
        anchor: input.anchor,
        mesh,
      });
    }
  }

  get isFound(): boolean {
    return this.found;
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

  reset(): void {
    this.smoother.reset();
    this.found = false;
    this.group.visible = false;
  }

  /** Smooth and repair the raw landmarks; returns false when no usable body is in view. */
  track(lms: readonly RawLandmark[] | null, tSec: number, W: number, H: number): boolean {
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
    return true;
  }

  private place(mesh: BoneMesh, origin: THREE.Vector3): void {
    mesh.matrix.makeBasis(this.e1, this.e2, this.e3).setPosition(origin);
    mesh.matrixWorldNeedsUpdate = true;
    mesh.visible = true;
    mesh.userData.placed = true;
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
    this.cartilage.matrix.copy(this.chest.matrix);
    this.cartilage.matrixWorldNeedsUpdate = true;
    this.cartilage.visible = true;
    const chestM = this.chest.matrix;

    // Pelvis frame from the hips.
    let lateralLeg = this.X;
    let pelvisReady = false;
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
      pelvisReady = true;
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
      this.spine(this.cervical, skullBase, c, b, 0.62 * s);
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
      }
      // Coarse hand from the pose, only where the detailed hand tracker has nothing.
      if (v[sd.wrist] && v[sd.index] && v[sd.pinky]) {
        const w = P[sd.wrist];
        const covered = trackedWrists.some((q) => q.distanceTo(w) < 0.45 * this.unit);
        if (!covered) {
          const knuckles = new THREE.Vector3().addVectors(P[sd.index], P[sd.pinky]).multiplyScalar(0.5);
          const across = v[sd.thumb]
            ? new THREE.Vector3().subVectors(P[sd.thumb], P[sd.pinky])
            : new THREE.Vector3().subVectors(P[sd.index], P[sd.pinky]);
          // Pose hand points sit near the knuckles; keep the palm within a sane size.
          const len = Math.min(1.3, Math.max(0.6, knuckles.distanceTo(w) / (LIMB_REF.hand * s)));
          const tip = knuckles.sub(w).normalize().multiplyScalar(len * LIMB_REF.hand * s).add(w);
          this.limb(sd.hand, w, tip, LIMB_REF.hand, across, sd.sign, 1);
        }
      }
      // Legs: fibula on the lateral side, patella in front.
      const legLateral = new THREE.Vector3().copy(lateralLeg).multiplyScalar(sd.sign);
      if (v[sd.hip] && v[sd.knee]) {
        this.limb(sd.femur, P[sd.hip], P[sd.knee], LIMB_REF.femur, legLateral, sd.sign, 1);
        sd.patella.matrix.copy(sd.femur.matrix);
        sd.patella.matrixWorldNeedsUpdate = true;
        sd.patella.visible = true;
      }
      if (v[sd.knee] && v[sd.ankle]) {
        this.limb(sd.tibia, P[sd.knee], P[sd.ankle], LIMB_REF.shin, legLateral, sd.sign, 1);
        sd.fibula.matrix.copy(sd.tibia.matrix);
        sd.fibula.matrixWorldNeedsUpdate = true;
        sd.fibula.visible = true;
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
      }
    }

    // Reference organs ride the same torso frames as the skeleton; the bladder needs the pelvis.
    for (const o of this.organMeshes) {
      const parent = o.space === "pelvis" ? (pelvisReady ? this.pelvis.matrix : null) : this.chest.matrix;
      if (!parent) continue;
      o.mesh.matrix.copy(parent);
      o.mesh.matrixWorldNeedsUpdate = true;
      o.mesh.visible = true;
      o.mesh.userData.placed = true;
    }
    // Patient organs live in chest-local coordinates (already registered from DICOM LPS).
    for (const o of this.patientOrganMeshes) {
      o.mesh.matrix.copy(chestM);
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
    for (const o of [...this.organMeshes, ...this.patientOrganMeshes]) {
      if (!o.mesh.visible) continue;
      const p = new THREE.Vector3(o.anchor[0], o.anchor[1], o.anchor[2]).applyMatrix4(o.mesh.matrix);
      out.push({ id: o.label, layer: o.system, p });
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
    return {
      found: this.found,
      visibleJoints,
      coverage,
      headSource,
      shoulderTiltDeg: both ? deg(Math.atan2(P[LS].y - P[RS].y, P[LS].x - P[RS].x)) : null,
      torsoLeanDeg: lean,
      turnDeg: both ? deg(Math.atan2(P[LS].z - P[RS].z, Math.abs(P[LS].x - P[RS].x) + 1e-6)) : null,
      elbowDeg: [joint(LS, POSE.leftElbow, POSE.leftWrist), joint(RS, POSE.rightElbow, POSE.rightWrist)],
      kneeDeg: [joint(POSE.leftHip, POSE.leftKnee, POSE.leftAnkle), joint(POSE.rightHip, POSE.rightKnee, POSE.rightAnkle)],
      pxPerCm: this.found ? Number(this.pxPerCm.toFixed(2)) : null,
      visibilityMean: this.found && this.visRaw.length ? Number((this.visRaw.reduce((a, b) => a + b, 0) / this.visRaw.length).toFixed(2)) : 0,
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
