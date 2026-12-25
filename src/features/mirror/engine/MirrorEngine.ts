import * as THREE from "three";
import type { AnatomyMeta, LayerKey, Locale, Settings, TrackingMetrics, Vec2, VlmCalibration } from "@/types/common.types";
import type { ViewTransform } from "./viewZoom";
import { bodyRigWanted, LAYER_KEYS } from "@/services/settings";
import { structureName } from "@/constants/anatomy";
import { t } from "../i18n";
import { ORGAN_SYSTEMS, ORGAN_SYSTEM_KEYS } from "@/constants/organs";
import { BONES, FRAG, HAND_CONNECTIONS, VERT } from "./shaders";
import { bodyDetection } from "../tracking/detection";
import { pickOrganAtTip } from "../tracking/pointer";
import { initialScreenFit, needsTranspose, updateScreenFit, type ScreenFitState } from "./fit";
import type { AnatomyGeometries } from "./anatomyLoader";
import { BodyRig } from "./BodyRig";
import { fitSimilarity, HEAD_POSE_POINTS, POSE, POSE_CONNECTIONS, type P3, type RawLandmark } from "./bodyMath";
import type { BodyMetrics, OrganTelemetry } from "@/types/common.types";
import {
  containmentRate,
  organConfidence,
  torsoMaskIoU,
  type NormPoint,
} from "@/services/telemetry";
import type { BodyInput, BodyMask } from "./mask";
import {
  loadPatientStudyFromFiles,
  loadPatientStudyFromUrl,
  type LoadedPatientStudy,
} from "../patient/patientLoader";

export type { BodyInput, BodyMask } from "./mask";

export interface Landmark {
  x: number;
  y: number;
  z?: number;
}

export interface EngineCanvases {
  stage: HTMLElement;
  gl: HTMLCanvasElement;
  shade: HTMLCanvasElement;
  hud: HTMLCanvasElement;
}

export interface EngineOptions {
  canvases: EngineCanvases;
  meta: AnatomyMeta;
  geometries: AnatomyGeometries;
  locale: Locale;
  getSettings: () => Settings;
  onMetrics?: (metrics: TrackingMetrics) => void;
}

interface MeshInfo {
  mesh: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
  layer: string;
  fixedMode?: number;
}

interface HandRig {
  group: THREE.Group;
  palm: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
  bones: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>[];
  pts: THREE.Vector3[] | null;
  /** Timestamp (seconds) of the last hand update, for frame-rate-independent smoothing. */
  lastT: number;
}

interface LabelState {
  side: "left" | "right";
  y: number | null;
  seen: number;
  wy?: number;
  rank?: number;
  rankSide?: string;
}

interface LabelItem {
  id: string;
  text: string;
  color: string;
  ax: number;
  ay: number;
  facing?: number;
  st?: LabelState;
  ty?: number;
}

interface LensInfo {
  cx: number;
  cy: number;
  r: number;
  feather: number;
}

interface ScreenLens {
  x: number;
  y: number;
  r: number;
}

const LABEL_COLOR: Record<string, string> = {
  skull: "#d9f0ff",
  brain: "#ffc2d6",
  muscles: "#ffb3aa",
  eyes: "#fff3a8",
  hands: "#d9f0ff",
  body: "#cfe8ff",
};
for (const key of ORGAN_SYSTEM_KEYS) LABEL_COLOR[key] = ORGAN_SYSTEMS[key].color;

/** Additive gain for the larger organ surfaces so they don't wash out the bones. */
const ORGAN_XRAY_GAIN = 0.9;
/** Shared dark soft-tissue veil color/opacity and blue rim used by head, body shell and hands. */
const VEIL_COLOR = 0x04070d;
const OUTLINE_COLOR = 0x6fb6ff;
const VEIL_ALPHA = 0.92;
const BODY_SHELL_ALPHA = 0.91;
const LIVE_MASK_EXTRA = 0.25;

const XRAY_GAIN: Record<string, number> = {
  outline: 0.55,
  muscles: 0.5,
  cerebrum: 0.36,
  hindbrain: 0.6,
  eyes: 0.9,
};

const HEAD_CENTER: [number, number, number] = [0, 3.2, -4.8];
/** Head-local point just below the foramen magnum, where the cervical spine starts. */
const SKULL_BASE: [number, number, number] = [0, -5.6, -4.4];

const HAND_LABEL_DEFS: readonly (readonly [string, number, number, number])[] = [
  ["Distal phalanx", 11, 12, 0.5],
  ["Middle phalanx", 10, 11, 0.5],
  ["Proximal phalanx", 9, 10, 0.5],
  ["Metacarpal", 0, 9, 0.62],
  ["Carpal bones (wrist)", 0, 9, 0.1],
];

/**
 * Renders the tracked anatomy over the camera picture: head model, hand
 * skeletons, X-ray lens mask, HUD labels and tracking readout.
 * Ported from the single-file X-Ray Mirror reference implementation.
 */
export class MirrorEngine {
  readonly meta: AnatomyMeta;
  private readonly canvases: EngineCanvases;
  private readonly getSettings: () => Settings;
  private readonly onMetrics: ((metrics: TrackingMetrics) => void) | undefined;
  private locale: Locale;
  private patientStudy: LoadedPatientStudy | null = null;

  private renderer!: THREE.WebGLRenderer;
  private headScene!: THREE.Scene;
  private handScene!: THREE.Scene;
  private cam!: THREE.PerspectiveCamera;
  private ortho!: THREE.OrthographicCamera;
  private headGroup!: THREE.Group;
  private jawPivot!: THREE.Group;
  private baseProj = new THREE.Matrix4();
  private W = 640;
  private view: ViewTransform = { scale: 1, x: 0, y: 0 };
  /** Backing-store pixels per CSS pixel for the 2D layers (HiDPI). */
  private pr = 1;
  private zoomProj = new THREE.Matrix4();
  private savedProj = new THREE.Matrix4();
  /** User orbit (radians): yaw turns the anatomy left/right, pitch tips it forward/back. */
  private orbitYaw = 0;
  private orbitPitch = 0;
  /** Orbit about the body centre (hand scene, stage pixels) and the head centre (head scene). */
  private orbitHand = new THREE.Matrix4();
  private orbitHead = new THREE.Matrix4();
  private orbitTmp = new THREE.Matrix4();
  private orbitPivot = new THREE.Vector3();
  private H = 480;

  private readonly meshes: Record<string, MeshInfo> = {};
  private readonly handRigs: HandRig[] = [];
  private bodyRig!: BodyRig;
  /** Copy of the head model in the stage-pixel scene, placed from the body pose when the face mesh is lost (far away). */
  private poseHeadGroup!: THREE.Group;
  private poseJawPivot!: THREE.Group;
  private readonly poseHeadMeshes: Record<string, THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>> = {};
  private readonly poseHead = {
    on: false,
    pos: new THREE.Vector3(),
    quat: new THREE.Quaternion(),
    scale: 1,
    missed: 0,
  };
  private headSource: BodyMetrics["headSource"] = "none";
  private maskCanvas: HTMLCanvasElement | null = null;
  private maskImage: ImageData | null = null;
  private readonly fitIds: number[];

  private readonly head = {
    found: false,
    pos: new THREE.Vector3(),
    quat: new THREE.Quaternion(),
    scl: new THREE.Vector3(1, 1, 1),
    jaw: 0,
    fit: initialScreenFit() as ScreenFitState,
    fitErrorPx: null as number | null,
  };
  private readonly organBoxes = new WeakMap<THREE.BufferGeometry, THREE.Box3>();

  private readonly tmpM = new THREE.Matrix4();
  private readonly tmpP = new THREE.Vector3();
  private readonly tmpQ = new THREE.Quaternion();
  private readonly tmpS = new THREE.Vector3();
  private readonly tmpV = new THREE.Vector3();
  private readonly fitM = new THREE.Matrix4();
  private readonly corr = new THREE.Matrix4();
  private readonly jawM = new THREE.Matrix4();

  private readonly vA = new THREE.Vector3();
  private readonly vB = new THREE.Vector3();
  private readonly vC = new THREE.Vector3();
  private readonly e1 = new THREE.Vector3();
  private readonly e2 = new THREE.Vector3();
  private readonly e3 = new THREE.Vector3();
  private readonly hm = new THREE.Matrix4();
  private readonly lp = new THREE.Vector3();
  private readonly labelM = new THREE.Matrix4();
  private readonly ln = new THREE.Vector3();
  private readonly lc = new THREE.Vector3();

  private readonly clipState = { on: 0, x: 1, y: 0, w: 0 };
  private readonly labelState: Record<string, LabelState> = {};
  private frameNo = 0;
  private headSplit = 0;
  private pointer: { x: number; y: number } | null = null;
  private frames = 0;
  private fps = 0;
  private fpsAt = 0;
  private dataAt = 0;
  private lastLens: LensInfo | null = null;
  private veilScratch: HTMLCanvasElement | null = null;
  private lastBodyMask: BodyMask | null = null;
  private vlmCalibration: VlmCalibration | null = null;

  constructor(options: EngineOptions) {
    this.meta = options.meta;
    this.canvases = options.canvases;
    this.getSettings = options.getSettings;
    this.onMetrics = options.onMetrics;
    this.locale = options.locale;
    this.fitIds = Object.keys(options.meta.fit).map(Number);

    this.buildScene(options.geometries);
    this.canvases.stage.addEventListener("pointermove", (event) => {
      const rect = this.canvases.stage.getBoundingClientRect();
      // The canvases may be zoomed/panned by the stage view; map back to canvas pixels.
      const v = this.view;
      this.pointer = { x: (event.clientX - rect.left - v.x) / v.scale, y: (event.clientY - rect.top - v.y) / v.scale };
    });
    this.canvases.stage.addEventListener("pointerleave", () => {
      this.pointer = null;
    });
  }

  /** Rotate the anatomy freely (radians); yaw wraps the full 360°. */
  setOrbit(yaw: number, pitch: number): void {
    this.orbitYaw = yaw;
    this.orbitPitch = pitch;
  }

  private get orbiting(): boolean {
    return this.orbitYaw !== 0 || this.orbitPitch !== 0;
  }

  private orbitAbout(out: THREE.Matrix4, pivot: THREE.Vector3): void {
    out.makeTranslation(pivot.x, pivot.y, pivot.z);
    out.multiply(this.orbitTmp.makeRotationX(this.orbitPitch));
    out.multiply(this.orbitTmp.makeRotationY(this.orbitYaw));
    out.multiply(this.orbitTmp.makeTranslation(-pivot.x, -pivot.y, -pivot.z));
  }

  /** Build this frame's orbit matrices and apply them to both scenes. */
  private updateOrbit(): void {
    if (!this.orbiting) {
      this.orbitHand.identity();
      this.orbitHead.identity();
    } else {
      // Body: centre of the tracked shoulders and hips; otherwise the stage centre.
      const p = this.orbitPivot.set(0, 0, 0);
      let n = 0;
      for (const i of [POSE.leftShoulder, POSE.rightShoulder, POSE.leftHip, POSE.rightHip]) {
        const q = this.bodyRig.point(i);
        if (q) {
          p.add(q);
          n++;
        }
      }
      if (n) p.divideScalar(n);
      else if (this.poseHeadGroup.visible) p.fromArray(HEAD_CENTER).applyMatrix4(this.poseHeadGroup.matrix);
      else p.set(this.W / 2, this.H / 2, 0);
      this.orbitAbout(this.orbitHand, p);
      // Head (live face mesh, camera space): spin about the skull centre.
      this.orbitAbout(this.orbitHead, this.orbitPivot.fromArray(HEAD_CENTER).applyMatrix4(this.headGroup.matrix));
    }
    for (const [scene, m] of [
      [this.handScene, this.orbitHand],
      [this.headScene, this.orbitHead],
    ] as const) {
      scene.matrixAutoUpdate = false;
      scene.matrix.copy(m);
      scene.matrixWorldNeedsUpdate = true;
    }
  }

  /** Screen-space zoom/pan applied to the canvases by CSS (used to map the mouse pointer). */
  setViewTransform(view: ViewTransform): void {
    this.view = view;
  }

  private buildScene(geos: AnatomyGeometries): void {
    this.renderer = new THREE.WebGLRenderer({
      canvas: this.canvases.gl,
      alpha: true,
      antialias: true,
      preserveDrawingBuffer: true,
    });
    this.renderer.setClearColor(0x000000, 0);
    this.renderer.autoClear = false;
    this.headScene = new THREE.Scene();
    this.handScene = new THREE.Scene();

    // MediaPipe places the face for a camera with a 63 degree vertical field of view.
    this.cam = new THREE.PerspectiveCamera(63, this.W / this.H, 1, 10000);
    this.ortho = new THREE.OrthographicCamera(0, this.W, this.H, 0, -5000, 5000);
    this.baseProj.copy(this.cam.projectionMatrix);

    this.headGroup = new THREE.Group();
    this.headGroup.matrixAutoUpdate = false;
    this.headGroup.visible = false;
    this.headScene.add(this.headGroup);

    this.jawPivot = new THREE.Group();
    this.jawPivot.position.fromArray(this.meta.jawPivot);
    this.headGroup.add(this.jawPivot);

    this.addMesh("veil", geos.skin!, "veil", VEIL_COLOR, VEIL_COLOR, -10, undefined, 2).material.uniforms.uFade!.value = 1;
    this.addMesh("outline", geos.skin!, "outline", OUTLINE_COLOR, OUTLINE_COLOR, 1, undefined, 0).material.uniforms.uFade!.value = 1;
    this.addMesh("muscles", geos.muscles!, "muscles", 0xff6b5e, 0xb5453c, 2);
    this.addMesh("cranium", geos.cranium!, "skull", 0xbfe3ff, 0xe9e2cf, 3);
    const jaw = this.addMesh("jaw", geos.jaw!, "skull", 0xbfe3ff, 0xe9e2cf, 3, this.jawPivot);
    jaw.position.fromArray(this.meta.jawPivot).multiplyScalar(-1);
    this.addMesh("eyes", geos.eyes!, "eyes", 0xfff3a8, 0xf4f4ee, 4);
    this.addMesh("cerebrum", geos.cerebrum!, "brain", 0xff9fc0, 0xe2a39d, 5);
    this.addMesh("hindbrain", geos.hindbrain!, "brain", 0xffc37a, 0xd6ad84, 5);

    this.bodyRig = new BodyRig((xray, solid) => this.makeMat(xray, solid));
    this.handScene.add(this.bodyRig.group);
    this.buildPoseHead();

    for (let h = 0; h < 2; h++) {
      const group = new THREE.Group();
      group.visible = false;
      this.handScene.add(group);
      const mk = (geo: THREE.BufferGeometry) => {
        const mesh = new THREE.Mesh(geo, this.makeMat(0xd9f0ff, 0xe9e2cf));
        mesh.material.uniforms.uOrtho!.value = 1;
        mesh.matrixAutoUpdate = false;
        mesh.frustumCulled = false;
        group.add(mesh);
        return mesh;
      };
      this.handRigs.push({
        group,
        palm: mk(geos.hand_palm!),
        bones: BONES.map(([a, b]) => mk(geos[`hand_b_${a}_${b}`]!)),
        pts: null,
        lastT: -1,
      });
    }

    this.applyStyle();
  }

  private buildPoseHead(): void {
    this.poseHeadGroup = new THREE.Group();
    this.poseHeadGroup.matrixAutoUpdate = false;
    this.poseHeadGroup.visible = false;
    this.handScene.add(this.poseHeadGroup);
    this.poseJawPivot = new THREE.Group();
    this.poseJawPivot.position.copy(this.jawPivot.position);
    this.poseHeadGroup.add(this.poseJawPivot);
    for (const key in this.meshes) {
      const src = this.meshes[key].mesh;
      const mat = src.material.clone();
      mat.uniforms.uOrtho!.value = 1;
      const mesh = new THREE.Mesh(src.geometry, mat);
      mesh.renderOrder = src.renderOrder;
      mesh.frustumCulled = false;
      mesh.position.copy(src.position);
      (src.parent === this.jawPivot ? this.poseJawPivot : this.poseHeadGroup).add(mesh);
      this.poseHeadMeshes[key] = mesh;
    }
  }

  /** Mirror the primary head's per-layer state onto the pose-placed copy. */
  private syncPoseHead(): void {
    this.poseJawPivot.rotation.x = this.jawPivot.rotation.x;
    for (const key in this.poseHeadMeshes) {
      const src = this.meshes[key].mesh;
      const dst = this.poseHeadMeshes[key];
      dst.visible = src.visible;
      const su = src.material.uniforms;
      const du = dst.material.uniforms;
      for (const name of ["uGain", "uOpacity", "uClipOn", "uFeather", "uCutSoft", "uMode", "uFade", "uCore"]) du[name]!.value = su[name]!.value;
      (du.uClip!.value as THREE.Vector4).copy(su.uClip!.value as THREE.Vector4);
      (du.uToHead!.value as THREE.Matrix4).copy(su.uToHead!.value as THREE.Matrix4);
      const sm = src.material;
      const dm = dst.material;
      if (dm.blending !== sm.blending || dm.depthTest !== sm.depthTest || dm.depthWrite !== sm.depthWrite) {
        dm.blending = sm.blending;
        dm.depthTest = sm.depthTest;
        dm.depthWrite = sm.depthWrite;
        dm.needsUpdate = true;
      }
    }
  }

  private addMesh(
    name: string,
    geo: THREE.BufferGeometry,
    layer: string,
    xray: number,
    solid: number,
    order: number,
    parent?: THREE.Object3D,
    mode?: number,
  ): THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial> {
    const mesh = new THREE.Mesh(geo, this.makeMat(xray, solid, mode));
    mesh.renderOrder = order;
    mesh.frustumCulled = false;
    (parent ?? this.headGroup).add(mesh);
    this.meshes[name] = { mesh, layer, fixedMode: mode };
    return mesh;
  }

  private makeMat(xray: THREE.ColorRepresentation, solid: THREE.ColorRepresentation, mode = 0): THREE.ShaderMaterial {
    return new THREE.ShaderMaterial({
      uniforms: {
        uColor: { value: new THREE.Color(xray) },
        uSolidColor: { value: new THREE.Color(solid) },
        uOpacity: { value: 1 },
        uGain: { value: 1 },
        uMode: { value: mode },
        uOrtho: { value: 0 },
        uFade: { value: 0 },
        uCore: { value: 0.035 },
        uFeather: { value: 0 },
        uCutSoft: { value: 0 },
        uClipOn: { value: 0 },
        uClip: { value: new THREE.Vector4(1, 0, 0, 0) },
        uToHead: { value: new THREE.Matrix4() },
      },
      vertexShader: VERT,
      fragmentShader: FRAG,
      side: THREE.DoubleSide,
      transparent: true,
      depthTest: false,
      depthWrite: false,
      blending: mode === 2 ? THREE.NormalBlending : THREE.AdditiveBlending,
    });
  }

  private eachMat(fn: (mat: THREE.ShaderMaterial, info: { layer: string; fixedMode?: number }) => void): void {
    for (const key in this.meshes) {
      const info = this.meshes[key];
      fn(info.mesh.material, info);
    }
    for (const rig of this.handRigs) {
      fn(rig.palm.material, { layer: "hands" });
      for (const bone of rig.bones) fn(bone.material, { layer: "hands" });
    }
    for (const mesh of this.bodyRig?.meshes ?? []) fn(mesh.material, { layer: "body" });
    for (const organ of this.bodyRig?.organMeshes ?? []) fn(organ.mesh.material, { layer: organ.system });
    for (const organ of this.bodyRig?.patientOrganMeshes ?? []) fn(organ.mesh.material, { layer: organ.system });
  }

  private applyStyle(): void {
    if (!this.renderer) return;
    const solid = this.getSettings().style === "solid";
    this.eachMat((mat, info) => {
      if (info.fixedMode !== undefined) return;
      mat.uniforms.uMode!.value = solid ? 1 : 0;
      mat.blending = solid ? THREE.NormalBlending : THREE.AdditiveBlending;
      mat.depthTest = solid;
      mat.depthWrite = solid;
      mat.needsUpdate = true;
    });
  }

  /** Re-apply style and camera state after settings changed. */
  refresh(): void {
    this.applyStyle();
    this.applyLayers();
  }

  /** Apply validated VLM habitus calibration to the reference organ layout (null resets to 1:1). */
  setVlmCalibration(calibration: VlmCalibration | null): void {
    this.vlmCalibration = calibration;
    const scale = calibration?.torsoScaleAdjustment;
    if (scale) this.bodyRig.setHabitusScale(scale.scaleX, scale.scaleY, scale.scaleZ);
    else this.bodyRig.setHabitusScale(1, 1, 1);
  }

  get currentVlmCalibration(): VlmCalibration | null {
    return this.vlmCalibration;
  }

  setLocale(locale: Locale): void {
    this.locale = locale;
  }

  resize(width: number, height: number): void {
    this.W = Math.max(2, Math.round(width));
    this.H = Math.max(2, Math.round(height));
    if (this.renderer) {
      this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
      this.renderer.setSize(this.W, this.H, false);
      this.cam.aspect = this.W / this.H;
      this.cam.updateProjectionMatrix();
      this.baseProj.copy(this.cam.projectionMatrix);
      this.ortho.right = this.W;
      this.ortho.top = this.H;
      this.ortho.updateProjectionMatrix();
    }
    this.pr = Math.min(window.devicePixelRatio || 1, 2);
    for (const canvas of [this.canvases.shade, this.canvases.hud]) {
      canvas.width = Math.round(this.W * this.pr);
      canvas.height = Math.round(this.H * this.pr);
    }
  }

  /**
   * Zoom/pan is rendered, not stretched by CSS: every layer is redrawn at full
   * resolution through this transform, so bones and labels stay sharp when zoomed.
   * `mirrored` layers (gl, shade) are flipped by CSS, so their pan runs the other way.
   */
  private layerOffsetX(mirrored: boolean): number {
    const v = this.view;
    return mirrored ? this.W - v.scale * this.W - v.x : v.x;
  }

  /** Clear a 2D layer and set it up to draw in content CSS pixels with the current zoom. */
  private beginLayer(g: CanvasRenderingContext2D, mirrored: boolean): void {
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.clearRect(0, 0, g.canvas.width, g.canvas.height);
    const k = this.pr * this.view.scale;
    g.setTransform(k, 0, 0, k, this.pr * this.layerOffsetX(mirrored), this.pr * this.view.y);
  }

  /** Scratch canvas matching the shade layer's backing store and zoom transform. */
  private prepScratch(): { sc: HTMLCanvasElement; s: CanvasRenderingContext2D } {
    const sc = this.veilScratch ?? (this.veilScratch = document.createElement("canvas"));
    const shade = this.canvases.shade;
    if (sc.width !== shade.width || sc.height !== shade.height) {
      sc.width = shade.width;
      sc.height = shade.height;
    }
    const s = sc.getContext("2d")!;
    this.beginLayer(s, true);
    return { sc, s };
  }

  /** Blur radii are applied in backing pixels, so scale them with HiDPI and zoom. */
  private get blurScale(): number {
    return this.pr * this.view.scale;
  }

  private renderZoomed(scene: THREE.Scene, camera: THREE.Camera): void {
    const v = this.view;
    if (v.scale === 1 && v.x === 0 && v.y === 0) {
      this.renderer.render(scene, camera);
      return;
    }
    // Clip-space zoom for the CSS-mirrored GL canvas: x' = s·x + bx·w, y' = s·y + by·w.
    const s = v.scale;
    const bx = 1 - s - (2 * v.x) / this.W;
    const by = 1 - s - (2 * v.y) / this.H;
    this.zoomProj.set(s, 0, 0, bx, 0, s, 0, by, 0, 0, 1, 0, 0, 0, 0, 1);
    this.savedProj.copy(camera.projectionMatrix);
    camera.projectionMatrix.premultiply(this.zoomProj);
    this.renderer.render(scene, camera);
    camera.projectionMatrix.copy(this.savedProj);
  }

  get width(): number {
    return this.W;
  }

  get height(): number {
    return this.H;
  }

  get headFound(): boolean {
    return this.head.found;
  }

  get bodyFound(): boolean {
    return this.bodyRig.isFound;
  }

  /** "face" when the detailed face mesh drives the skull, "pose" when the body pose does (far away). */
  get headMode(): BodyMetrics["headSource"] {
    return this.headSource;
  }

  get bodyCoverage(): BodyMetrics["coverage"] {
    return this.bodyRig.isFound ? this.bodyRig.metrics(this.headSource).coverage : "none";
  }

  /** Load a patient-specific CT/MRI study from a manifest URL or picked files, then mount its organs. */
  async loadPatientStudy(source: { url: string } | { files: File[] | FileList }): Promise<LoadedPatientStudy> {
    const study = "url" in source
      ? await loadPatientStudyFromUrl(source.url)
      : await loadPatientStudyFromFiles(source.files);
    this.setPatientStudy(study);
    return study;
  }

  setPatientStudy(study: LoadedPatientStudy | null): void {
    if (this.patientStudy === study) {
      this.refresh();
      return;
    }
    this.patientStudy = study;
    const organs = study
      ? study.organs.map((organ) => ({
          id: organ.id,
          label: organ.label,
          system: organ.system,
          geometry: organ.geometry,
          anchor: organ.anchor,
        }))
      : [];
    this.bodyRig.setPatientOrgans(organs);
    this.refresh();
  }

  clearPatientStudy(): void {
    this.setPatientStudy(null);
  }

  getPatientStudy(): LoadedPatientStudy | null {
    return this.patientStudy;
  }

  // ------------------------------ head tracking ------------------------------

  updateHead(matrixData: number[], lms: readonly (Landmark | undefined)[], jawOpen: number): void {
    const S = this.getSettings();
    this.tmpM.fromArray(matrixData);
    if (needsTranspose(this.tmpM.elements)) this.tmpM.transpose();
    this.tmpM.decompose(this.tmpP, this.tmpQ, this.tmpS);

    if (!this.head.found) {
      this.head.pos.copy(this.tmpP);
      this.head.quat.copy(this.tmpQ);
      this.head.scl.copy(this.tmpS);
      this.head.fit = initialScreenFit();
    } else {
      this.head.pos.lerp(this.tmpP, 0.6);
      this.head.quat.slerp(this.tmpQ, 0.55);
      this.head.scl.lerp(this.tmpS, 0.5);
    }
    this.head.found = true;
    this.head.jaw += (jawOpen - this.head.jaw) * 0.6;
    this.tmpM.compose(this.head.pos, this.head.quat, this.head.scl); // smoothed pose

    // Pin the model to the face on screen: compare where key face points land with where the tracker saw them.
    const P: Vec2[] = [];
    const Q: Vec2[] = [];
    for (const id of this.fitIds) {
      this.tmpV.fromArray(this.meta.fit[String(id)]).applyMatrix4(this.tmpM).applyMatrix4(this.baseProj);
      const q = lms[id];
      if (!q) continue;
      P.push([this.tmpV.x, this.tmpV.y]);
      Q.push([q.x * 2 - 1, 1 - q.y * 2]);
    }
    this.head.fit = updateScreenFit(this.head.fit, P, Q);
    const { scale, x, y } = this.head.fit;
    // Reprojection error: residual (stage px) between the model fit points projected
    // through the smoothed screen fit and the measured 2D face landmarks.
    let fitErr = 0;
    let fitN = 0;
    for (let i = 0; i < P.length; i++) {
      const dx = (scale * P[i][0] + x - Q[i][0]) * (this.W / 2);
      const dy = (scale * P[i][1] + y - Q[i][1]) * (this.H / 2);
      fitErr += dx * dx + dy * dy;
      fitN++;
    }
    this.head.fitErrorPx = fitN ? Math.sqrt(fitErr / fitN) : null;
    this.corr.set(scale, 0, 0, x, 0, scale, 0, y, 0, 0, 1, 0, 0, 0, 0, 1);
    this.cam.projectionMatrix.copy(this.baseProj).premultiply(this.corr);
    this.cam.projectionMatrixInverse.copy(this.cam.projectionMatrix).invert();

    // Manual fit: overall size, per-axis stretch and position (local +x is your left, so the mirror view flips it).
    this.fitM.makeScale(S.fs * S.fw, S.fs * S.fh, S.fs * S.fd).setPosition(-S.fx, S.fy, S.fz);
    this.headGroup.matrix.copy(this.tmpM).multiply(this.fitM);
    this.headGroup.matrixWorldNeedsUpdate = true;
    this.headGroup.visible = true;
    this.jawPivot.rotation.x = Math.min(1, Math.max(0, this.head.jaw)) * 0.36;
  }

  clearHead(): void {
    this.head.found = false;
    this.head.fitErrorPx = null;
  }

  private applyLayers(): void {
    const S = this.getSettings();
    const reveal = S.reveal;
    let clipOn = 0;
    let cx = 1;
    let cy = 0;
    const cz = 0;
    let cw = 0;
    if (reveal === "left") {
      clipOn = 1;
      cx = 1;
      cw = (S.cut - 0.5) * 16; // your left = +x
    }
    if (reveal === "right") {
      clipOn = 1;
      cx = -1;
      cw = (S.cut - 0.5) * 16;
    }
    if (reveal === "top") {
      clipOn = 1;
      cx = 0;
      cy = 1;
      cw = -9 + (1 - S.cut) * 22;
    }
    if (reveal === "bottom") {
      clipOn = 1;
      cx = 0;
      cy = -1;
      cw = -(-9 + S.cut * 22);
    }
    this.clipState.on = clipOn;
    this.clipState.x = cx;
    this.clipState.y = cy;
    this.clipState.w = cw;

    this.jawPivot.updateMatrix();
    const jawInfo = this.meshes.jaw!;
    jawInfo.mesh.updateMatrix();
    this.jawM.copy(this.jawPivot.matrix).multiply(jawInfo.mesh.matrix);

    const heavy = (S.skull ? 1 : 0) + (S.brain ? 1 : 0) + (S.muscles ? 1 : 0);
    const share = 1 / (0.4 + 0.6 * Math.max(1, heavy)); // several glowing layers at once would wash out to white
    for (const key in this.meshes) {
      const { mesh, layer } = this.meshes[key];
      const u = mesh.material.uniforms;
      mesh.visible = layer === "veil" ? true : Boolean(S[layer as LayerKey]);
      // X-ray light adds up, so layers with many overlapping surfaces get a lower share.
      u.uGain!.value =
        S.style === "solid" && key !== "outline"
          ? Math.min(1.25, 0.6 + 0.4 * S.bright)
          : S.bright * (XRAY_GAIN[key] || 1) * (layer === "outline" ? 1 : share);
      u.uOpacity!.value = layer === "veil" ? (1 - S.real) * VEIL_ALPHA : 1;
      u.uClipOn!.value = clipOn;
      u.uClip!.value.set(cx, cy, cz, cw);
      u.uFeather!.value = S.feather * 0.75;
      u.uCutSoft!.value = S.feather * 5; // outline softness, and up to 5 cm of fade at a cut
      if (key === "jaw") {
        u.uToHead!.value.copy(this.jawPivot.matrix).multiply(mesh.matrix);
      } else {
        u.uToHead!.value.identity();
      }
    }
    // Body-rig visibility is applied here too, so settings toggles take effect without a new pose frame.
    // Each bone and shell is shown when its own joint segment is tracked, so the rib cage,
    // spine and arms appear in an upper-body framing and pelvis/legs join as they enter view.
    // Reference organs appear once hips are visible. Patient organs replace reference organs
    // only after an independent check landmark passes the TRE gate.
    if (this.bodyRig?.group.visible) {
      const patientActive = S.organSource === "patient" && Boolean(this.patientStudy?.overlayAllowed);
      const referenceActive = S.organSource === "reference";
      const torsoVisible = this.bodyRig.torsoVisible;
      for (const m of this.bodyRig.meshes) m.visible = Boolean(m.userData.placed) && S.body;
      for (const o of this.bodyRig.organMeshes) {
        o.mesh.visible = Boolean(o.mesh.userData.placed) && referenceActive && Boolean(S[o.system]) && torsoVisible;
      }
      for (const o of this.bodyRig.patientOrganMeshes) {
        o.mesh.visible = Boolean(o.mesh.userData.placed) && patientActive && Boolean(S[o.system]) && torsoVisible;
      }
      // Unified body silhouette: dark veil + blue rim in the same pass as the head skin.
      for (const part of this.bodyRig.shellParts) {
        const placed = Boolean(part.mesh.userData.placed);
        const visible = placed && (part.kind === "veil" || S.outline);
        part.mesh.visible = visible;
        const u = part.mesh.material.uniforms;
        u.uOrtho!.value = 1;
        u.uClipOn!.value = 0;
        u.uFeather!.value = part.kind === "outline" ? S.feather * 0.75 : 0;
        if (part.kind === "veil") {
          u.uGain!.value = 1;
          u.uOpacity!.value = (1 - S.real) * BODY_SHELL_ALPHA;
        } else {
          u.uGain!.value = S.bright * (XRAY_GAIN.outline || 0.55);
          u.uOpacity!.value = 1;
        }
      }
    }
  }

  // ------------------------------ hands ------------------------------

  private updateHand(rig: HandRig, lms: readonly Landmark[], isRight: boolean, nowSec: number): void {
    // Tracker coordinates -> stage pixels, with depth scaled like x (closer to the camera = larger z).
    if (!rig.pts) rig.pts = lms.map(() => new THREE.Vector3());
    const fresh = !rig.group.visible || rig.lastT < 0;
    // Time-based smoothing: 0.65 per frame at 60 Hz, but converges on slow frames so the
    // rig stays glued to the wrist, veil and tracking points instead of lagging behind.
    const dt = Math.min(0.5, Math.max(0, nowSec - rig.lastT));
    const alpha = fresh ? 1 : 1 - Math.exp(-dt * 63);
    rig.lastT = nowSec;
    lms.forEach((p, i) => {
      this.tmpV.set(p.x * this.W, (1 - p.y) * this.H, -(p.z ?? 0) * this.W);
      if (fresh) rig.pts![i].copy(this.tmpV);
      else rig.pts![i].lerp(this.tmpV, alpha);
    });
    const P = rig.pts!;
    const sign = isRight ? 1 : -1;

    // Palm block (wrist bones + the four finger metacarpals) follows wrist, index knuckle and little-finger knuckle.
    this.e1.subVectors(P[5], P[0]);
    this.e2.subVectors(P[17], P[0]);
    this.e3.crossVectors(this.e1, this.e2)
      .normalize()
      .multiplyScalar(sign * Math.sqrt(this.e1.length() * this.e2.length()));
    rig.palm.matrix.makeBasis(this.e1, this.e2, this.e3).setPosition(P[0]);
    rig.palm.matrixWorldNeedsUpdate = true;

    // Every finger bone spans two tracked joints; its roll comes from the line across the knuckles.
    this.vC.subVectors(P[17], P[5]).normalize();
    BONES.forEach(([a, b], i) => {
      this.vA.subVectors(P[b], P[a]);
      let len = this.vA.length();
      if (len < 1e-6) len = 1e-6;
      this.vA.divideScalar(len);
      this.vB.copy(this.vC).addScaledVector(this.vA, -this.vC.dot(this.vA));
      if (this.vB.lengthSq() < 1e-6) this.vB.set(1, 0, 0);
      this.vB.normalize();
      this.e3.crossVectors(this.vA, this.vB).multiplyScalar(sign);
      const L = len * (b % 4 === 0 ? 0.8 : 1); // fingertip points sit past the end of the bone
      this.hm
        .makeBasis(this.e1.copy(this.vA).multiplyScalar(L), this.e2.copy(this.vB).multiplyScalar(L), this.e3.multiplyScalar(L))
        .setPosition(P[a]);
      rig.bones[i].matrix.copy(this.hm);
      rig.bones[i].matrixWorldNeedsUpdate = true;
    });
    rig.group.visible = true;
  }

  /** The dark "veil" that hides the real hand so the bones read clearly. */
  private drawHandVeil(g: CanvasRenderingContext2D, pts: readonly THREE.Vector3[], alpha: number): void {
    const px = (i: number) => pts[i].x;
    const py = (i: number) => this.H - pts[i].y;
    const d = Math.hypot(px(5) - px(17), py(5) - py(17)) || 1;
    const path = new Path2D();
    [0, 1, 2, 5, 9, 13, 17].forEach((i, k) => (k ? path.lineTo(px(i), py(i)) : path.moveTo(px(i), py(i))));
    path.closePath();
    const fingers = new Path2D();
    for (const c of [[1, 2, 3, 4], [5, 6, 7, 8], [9, 10, 11, 12], [13, 14, 15, 16], [17, 18, 19, 20]]) {
      c.forEach((i, k) => (k ? fingers.lineTo(px(i), py(i)) : fingers.moveTo(px(i), py(i))));
    }
    // Draw opaque on a scratch canvas first so overlapping strokes do not darken twice.
    const { sc, s } = this.prepScratch();
    s.fillStyle = s.strokeStyle = "#04070d";
    s.lineJoin = s.lineCap = "round";
    s.lineWidth = d * 0.34;
    s.fill(path);
    s.stroke(path);
    s.lineWidth = d * 0.36;
    s.stroke(fingers);

    const blur = this.getSettings().feather * d * 0.22 * this.blurScale; // soften the hand's dark outline by the same setting
    // Blue rim outside the dark silhouette, matching the head and body shell outline.
    g.save();
    g.strokeStyle = "#6fb6ff";
    g.lineJoin = "round";
    g.lineCap = "round";
    g.globalAlpha = alpha * 0.42;
    g.filter = blur > 0.5 ? `blur(${blur.toFixed(1)}px)` : "none";
    g.lineWidth = d * 0.44;
    g.stroke(path);
    g.stroke(fingers);
    g.filter = "none";
    g.globalAlpha = alpha;
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.drawImage(sc, 0, 0);
    g.restore();
  }

  // ------------------------------ labels ------------------------------

  private toScreen(v: THREE.Vector3): { x: number; y: number } {
    // Head/view-space point -> heads-up layer pixels (mirrored like the picture).
    this.lc.copy(v).applyMatrix4(this.cam.projectionMatrix);
    return { x: this.W - ((this.lc.x + 1) / 2) * this.W, y: ((1 - this.lc.y) / 2) * this.H };
  }

  private collectHeadLabels(lens: ScreenLens | null, M: THREE.Matrix4, ortho: boolean): LabelItem[] {
    const S = this.getSettings();
    const out: LabelItem[] = [];
    const solid = S.style === "solid";
    for (const label of this.meta.labels) {
      const layer = label.layer as LayerKey;
      if (!S[layer]) continue;
      if (solid && S.muscles && (layer === "skull" || layer === "brain")) continue; // hidden under the muscles
      if (solid && S.skull && layer === "brain") continue; // hidden inside the skull
      let best: LabelItem | null = null;
      for (const p of label.pts) {
        this.lp.fromArray(p);
        if (label.jaw) this.lp.applyMatrix4(this.jawM);
        if (this.clipState.on && this.clipState.x * this.lp.x + this.clipState.y * this.lp.y < this.clipState.w) continue;
        this.ln.set(this.lp.x - HEAD_CENTER[0], this.lp.y - HEAD_CENTER[1], this.lp.z - HEAD_CENTER[2]).transformDirection(M);
        this.lp.applyMatrix4(M);
        const facing = ortho
          ? this.ln.z
          : -(this.ln.x * this.lp.x + this.ln.y * this.lp.y + this.ln.z * this.lp.z) / (this.lp.length() || 1);
        if (solid && facing < 0.12) continue; // on the far side
        const s = ortho ? { x: this.W - this.lp.x, y: this.H - this.lp.y } : this.toScreen(this.lp);
        if (lens && Math.hypot(s.x - lens.x, s.y - lens.y) > lens.r) continue;
        if (!best || facing > (best.facing ?? -Infinity)) {
          best = {
            id: label.t,
            text: structureName(label.t, this.locale),
            color: LABEL_COLOR[layer] ?? "#d9f0ff",
            ax: s.x,
            ay: s.y,
            facing,
          };
        }
      }
      if (best) out.push(best);
    }
    return out;
  }

  private layoutLabels(
    g: CanvasRenderingContext2D,
    items: LabelItem[],
    cx: number,
    halfWidth: number,
    key: string,
    splitX = cx,
  ): void {
    // Lay labels out in screen pixels (drawLabels draws without the zoom), so text keeps
    // its normal size and stays sharp at any zoom; anchors and columns follow the view.
    const v = this.view;
    if (v.scale !== 1 || v.x !== 0 || v.y !== 0) {
      items = items
        .map((it) => ({ ...it, ax: it.ax * v.scale + v.x, ay: it.ay * v.scale + v.y }))
        .filter((it) => it.ax > 0 && it.ax < this.W && it.ay > 0 && it.ay < this.H);
      cx = cx * v.scale + v.x;
      splitX = splitX * v.scale + v.x;
      halfWidth *= v.scale;
    }
    // Two columns beside the subject; each label joins the column on its own side, then they are spread so none overlap.
    const cols: { left: LabelItem[]; right: LabelItem[] } = { left: [], right: [] };
    for (const it of items) {
      const st =
        this.labelState[key + it.id] ??
        (this.labelState[key + it.id] = { side: it.ax < splitX ? "left" : "right", y: null, seen: 0 });
      if (st.side === "left" && it.ax > splitX + halfWidth * 0.15) st.side = "right";
      else if (st.side === "right" && it.ax < splitX - halfWidth * 0.15) st.side = "left";
      it.st = st;
      cols[st.side].push(it);
    }
    g.font = "600 12.5px system-ui,-apple-system,Segoe UI,Roboto,sans-serif";
    g.textBaseline = "middle";
    g.lineJoin = "round";
    for (const side of ["left", "right"] as const) {
      const list = cols[side];
      const gap = 18;
      // Smooth each label's wanted height, and keep last frame's order unless two labels are clearly the other way round,
      // so labels neither overlap nor flicker between slots.
      for (const it of list) {
        const st = it.st!;
        if (st.wy === undefined || this.frameNo - st.seen > 3) {
          st.wy = it.ay;
          st.rank = undefined;
        } else {
          st.wy += (it.ay - st.wy) * 0.5;
        }
        st.seen = this.frameNo;
      }
      list.sort((p, q) => {
        const ps = p.st!;
        const qs = q.st!;
        const unordered =
          ps.rank === undefined || qs.rank === undefined || ps.side !== ps.rankSide || qs.side !== qs.rankSide;
        return unordered ? (ps.wy ?? 0) - (qs.wy ?? 0) : (ps.rank ?? 0) - (qs.rank ?? 0);
      });
      for (let swapped = true, guard = 0; swapped && guard < 40; guard++) {
        swapped = false;
        for (let i = 0; i + 1 < list.length; i++) {
          if ((list[i].st!.wy ?? 0) > (list[i + 1].st!.wy ?? 0) + 7) {
            const tmp = list[i];
            list[i] = list[i + 1];
            list[i + 1] = tmp;
            swapped = true;
          }
        }
      }
      list.forEach((it, i) => {
        it.st!.rank = i;
        it.st!.rankSide = side;
      });
      let prev = -1e9;
      for (const it of list) {
        it.ty = Math.max(it.st!.wy ?? 0, prev + gap);
        prev = it.ty;
      }
      const over = (prev ?? 0) - (this.H - 12);
      if (over > 0) for (const it of list) it.ty = (it.ty ?? 0) - over; // keep the stack on screen
      const columnTx = side === "left" ? Math.max(8, cx - halfWidth - 22) : Math.min(this.W - 8, cx + halfWidth + 22);
      for (const it of list) {
        const y = it.ty ?? it.ay;
        // Keep the whole label text inside the stage instead of letting it run off the edge.
        const textWidth = g.measureText(it.text).width;
        const tx = side === "left" ? Math.max(columnTx, 8 + textWidth) : Math.min(columnTx, this.W - 8 - textWidth);
        g.strokeStyle = it.color;
        g.globalAlpha = 0.75;
        g.lineWidth = 1;
        g.beginPath();
        g.moveTo(it.ax, it.ay);
        g.lineTo(tx + (side === "left" ? 5 : -5), y);
        g.stroke();
        g.globalAlpha = 1;
        g.fillStyle = it.color;
        g.beginPath();
        g.arc(it.ax, it.ay, 2.6, 0, 6.3);
        g.fill();
        g.textAlign = side === "left" ? "right" : "left";
        g.strokeStyle = "rgba(4,7,13,.9)";
        g.lineWidth = 3.5;
        g.strokeText(it.text, tx, y);
        g.fillText(it.text, tx, y);
      }
    }
  }

  /**
   * L and R in the top corners. In a mirror the subject's left is on the left of the screen, the reverse
   * of a film, so the picture (and any snapshot of it) has to say so. They swap when the body is seen
   * from behind and go away in profile, where neither side is left or right.
   */
  private drawSideMarks(g: CanvasRenderingContext2D): void {
    const L = this.bodyRig.point(POSE.leftShoulder);
    const R = this.bodyRig.point(POSE.rightShoulder);
    let facing = Math.cos(this.orbitYaw);
    if (L && R) {
      const lx = this.lp.copy(L).applyMatrix4(this.orbitHand).x;
      const rx = this.lp.copy(R).applyMatrix4(this.orbitHand).x;
      facing = (lx - rx) / Math.max(1, 38 * this.bodyRig.pxPerCm);
    }
    if (Math.abs(facing) < 0.25) return;
    const leftFirst = facing > 0;
    const face = "system-ui,-apple-system,Segoe UI,Roboto,sans-serif";
    g.save();
    g.setTransform(this.pr, 0, 0, this.pr, 0, 0);
    g.textBaseline = "top";
    g.fillStyle = "#fff";
    g.shadowColor = "rgba(0,0,0,.85)";
    g.shadowBlur = 6;
    for (const atLeft of [true, false]) {
      const isLeft = atLeft === leftFirst;
      const x = atLeft ? 16 : this.W - 16;
      g.textAlign = atLeft ? "left" : "right";
      g.font = `700 28px ${face}`;
      g.fillText(isLeft ? "L" : "R", x, 62);
      if (this.W < 560) continue; // on a phone the label columns need the room under the letters
      g.font = `600 13px ${face}`;
      g.fillText(t(this.locale, isLeft ? "side.left" : "side.right"), x, 94);
    }
    g.restore();
  }

  private drawLabels(g: CanvasRenderingContext2D, lens: ScreenLens | null): void {
    this.frameNo++;
    let hx = this.W / 2;
    let halfW = this.W * 0.16;
    let headItems: LabelItem[] = [];
    const poseHead = !this.head.found && this.poseHeadGroup.visible;
    if ((this.head.found && this.headGroup.visible) || poseHead) {
      const S = this.getSettings();
      let items: LabelItem[];
      if (poseHead) {
        const M = this.labelM.multiplyMatrices(this.orbitHand, this.poseHeadGroup.matrix);
        this.lp.fromArray(HEAD_CENTER).applyMatrix4(M);
        hx = this.W - this.lp.x;
        halfW = 10.5 * this.poseHead.scale * S.fs * S.fw;
        items = this.collectHeadLabels(lens, M, true);
      } else {
        const M = this.labelM.multiplyMatrices(this.orbitHead, this.headGroup.matrix);
        this.lp.fromArray(HEAD_CENTER).applyMatrix4(M);
        const c = this.toScreen(this.lp);
        this.lp.x += 10.5 * S.fs * S.fw;
        const e = this.toScreen(this.lp);
        hx = c.x;
        halfW = Math.abs(e.x - c.x);
        items = this.collectHeadLabels(lens, M, false);
      }
      // When the head is turned most points sit on one side, so split nearer the middle of the points to balance columns.
      const xs = items.map((it) => it.ax).sort((a, b) => a - b);
      const med = xs.length ? xs[xs.length >> 1] : hx;
      this.headSplit += ((hx + med) / 2 - this.headSplit) * 0.2;
      headItems = items;
    }
    const handLayouts: { items: LabelItem[]; cx: number; half: number; key: string }[] = [];
    if (this.getSettings().hands) {
      this.handRigs.forEach((rig, i) => {
        if (!rig.group.visible || !rig.pts) return;
        const P = this.orbiting ? rig.pts.map((p) => p.clone().applyMatrix4(this.orbitHand)) : rig.pts;
        const at = (a: number, b: number, k: number) => ({
          ax: this.W - (P[a].x + (P[b].x - P[a].x) * k),
          ay: this.H - (P[a].y + (P[b].y - P[a].y) * k),
        });
        const items: LabelItem[] = HAND_LABEL_DEFS.map(([id, a, b, k]) => ({
          id,
          text: structureName(id, this.locale),
          color: LABEL_COLOR.hands,
          ...at(a, b, k),
        })).filter((it) => !lens || Math.hypot(it.ax - lens.x, it.ay - lens.y) <= lens.r);
        let lo = 1e9;
        let hi = -1e9;
        for (const p of P) {
          lo = Math.min(lo, this.W - p.x);
          hi = Math.max(hi, this.W - p.x);
        }
        // Put all of a hand's labels on its outer side, away from the head.
        const mid = (lo + hi) / 2;
        const outerRight = mid > hx;
        const far = outerRight ? lo - 1e4 : hi + 1e4;
        handLayouts.push({ items, cx: far, half: outerRight ? hi - far : far - lo, key: `hand${i}:` });
      });
    }
    // With a body in view everything shares the body's two columns, so no two stacks overlap.
    const extra = [...headItems, ...handLayouts.flatMap((h) => h.items)];
    if (this.drawBodyLabels(g, lens, extra)) return;
    if (headItems.length) this.layoutLabels(g, headItems, hx, halfW, "h:", this.headSplit);
    for (const h of handLayouts) this.layoutLabels(g, h.items, h.cx, h.half, h.key);
  }

  /** Body labels in two columns beside the body; head and hand labels join the same columns so the stacks never overlap. */
  private drawBodyLabels(g: CanvasRenderingContext2D, lens: ScreenLens | null, extra: LabelItem[]): boolean {
    const S = this.getSettings();
    if (!S.body && !ORGAN_SYSTEM_KEYS.some((key) => S[key])) return false;
    if (!this.bodyRig.isFound) return false;
    const L = this.bodyRig.point(POSE.leftShoulder);
    const R = this.bodyRig.point(POSE.rightShoulder);
    if (!L || !R) return false;
    const items: LabelItem[] = this.bodyRig
      .labelAnchors()
      .filter((a) => (a.layer === "body" ? S.body : Boolean(S[a.layer as LayerKey])))
      .map((a) => ({
        id: a.id,
        text: structureName(a.id, this.locale),
        color: LABEL_COLOR[a.layer] ?? "#d9f0ff",
        ...(() => {
          const p = a.p.applyMatrix4(this.orbitHand);
          return { ax: this.W - p.x, ay: this.H - p.y };
        })(),
      }))
      .filter((it) => it.ax > 0 && it.ax < this.W && it.ay > 0 && it.ay < this.H)
      .filter((it) => !lens || Math.hypot(it.ax - lens.x, it.ay - lens.y) <= lens.r);
    if (!items.length) return false;
    const Lr = this.lp.copy(L).applyMatrix4(this.orbitHand);
    const lx = Lr.x;
    const Rr = this.lp.copy(R).applyMatrix4(this.orbitHand);
    const cx = this.W - (lx + Rr.x) / 2;
    const half = Math.abs(lx - Rr.x) / 2 + 0.35 * this.bodyRig.pxPerCm * 38;
    this.layoutLabels(g, [...extra, ...items], cx, half, "b:");
    return true;
  }

  // ------------------------------ body ------------------------------

  /**
   * Place the head model from the body pose's face points (Horn similarity fit)
   * when the face mesh is not available, e.g. standing back for a full-body view.
   */
  private updatePoseHead(): void {
    const S = this.getSettings();
    if (this.head.found || !this.bodyRig.isFound) {
      this.poseHead.on = false;
      this.poseHeadGroup.visible = false;
      return;
    }
    const src: P3[] = [];
    const dst: P3[] = [];
    const w: number[] = [];
    for (const [id, local] of HEAD_POSE_POINTS) {
      const q = this.bodyRig.point(id);
      if (!q) continue;
      src.push(local as P3);
      dst.push([q.x, q.y, q.z]);
      w.push(id === POSE.leftEar || id === POSE.rightEar ? 0.6 : 1);
    }
    const pxPerCm = this.bodyRig.pxPerCm;
    const fit = src.length >= 5 && this.bodyRig.point(POSE.nose) ? fitSimilarity(src, dst, w) : null;
    const ok = fit && pxPerCm > 0 && fit.scale > 0.45 * pxPerCm && fit.scale < 2.2 * pxPerCm && fit.rms < 2.5 * fit.scale;
    if (!ok) {
      if (++this.poseHead.missed > 8) {
        this.poseHead.on = false;
        this.poseHeadGroup.visible = false;
      }
      return;
    }
    this.poseHead.missed = 0;
    const R = fit.R;
    this.tmpM.set(R[0], R[1], R[2], 0, R[3], R[4], R[5], 0, R[6], R[7], R[8], 0, 0, 0, 0, 1);
    this.tmpQ.setFromRotationMatrix(this.tmpM);
    this.tmpP.set(fit.t[0], fit.t[1], fit.t[2]);
    // The face-mesh head model is a bit bigger than the fit points imply on a far, small face: keep the body's scale in the loop.
    const scale = 0.5 * fit.scale + 0.5 * pxPerCm;
    if (!this.poseHead.on) {
      this.poseHead.pos.copy(this.tmpP);
      this.poseHead.quat.copy(this.tmpQ);
      this.poseHead.scale = scale;
    } else {
      this.poseHead.pos.lerp(this.tmpP, 0.45);
      this.poseHead.quat.slerp(this.tmpQ, 0.35);
      this.poseHead.scale += (scale - this.poseHead.scale) * 0.35;
    }
    this.poseHead.on = true;
    this.tmpS.setScalar(this.poseHead.scale);
    this.fitM.makeScale(S.fs * S.fw, S.fs * S.fh, S.fs * S.fd).setPosition(-S.fx, S.fy, S.fz);
    this.poseHeadGroup.matrix.compose(this.poseHead.pos, this.poseHead.quat, this.tmpS).multiply(this.fitM);
    this.poseHeadGroup.matrixWorldNeedsUpdate = true;
    this.poseHeadGroup.visible = true;
  }

  /** Top of the neck in stage pixels (y up), from whichever head model is placed. */
  private skullBase(out: THREE.Vector3): THREE.Vector3 | null {
    if (this.head.found && this.headGroup.visible) {
      this.lc.fromArray(SKULL_BASE).applyMatrix4(this.headGroup.matrix).applyMatrix4(this.cam.projectionMatrix);
      const nose = this.bodyRig.point(POSE.nose);
      const sh = this.bodyRig.point(POSE.leftShoulder);
      return out.set(((this.lc.x + 1) / 2) * this.W, ((this.lc.y + 1) / 2) * this.H, nose?.z ?? sh?.z ?? 0);
    }
    if (this.poseHead.on) return out.fromArray(SKULL_BASE).applyMatrix4(this.poseHeadGroup.matrix);
    return this.bodyRig.skullBaseFromPose(out);
  }

  /** Dark silhouette that hides the real body so the bones read clearly: segmentation mask, or capsules from the pose. */
  private drawBodyVeil(g: CanvasRenderingContext2D, mask: BodyMask | null | undefined, alpha: number): void {
    const feather = this.getSettings().feather;
    const unit = this.bodyRig.pxPerCm * 38;
    if (mask && mask.width > 1 && mask.height > 1) {
      const mc = this.maskCanvas ?? (this.maskCanvas = document.createElement("canvas"));
      if (mc.width !== mask.width || mc.height !== mask.height) {
        mc.width = mask.width;
        mc.height = mask.height;
        this.maskImage = null;
      }
      const mg = mc.getContext("2d")!;
      const img = this.maskImage ?? (this.maskImage = mg.createImageData(mask.width, mask.height));
      const d = img.data;
      for (let i = 0, n = mask.data.length; i < n; i++) {
        const a = Math.min(1, Math.max(0, (mask.data[i] - 0.3) / 0.4));
        const k = i * 4;
        d[k] = 4;
        d[k + 1] = 7;
        d[k + 2] = 13;
        d[k + 3] = a * 255;
      }
      mg.putImageData(img, 0, 0);
      const blur = (1.5 + feather * unit * 0.06) * this.blurScale;
      g.filter = `blur(${blur.toFixed(1)}px)`;
      g.globalAlpha = alpha;
      g.imageSmoothingEnabled = true;
      g.drawImage(mc, 0, 0, this.W, this.H);
      g.globalAlpha = 1;
      g.filter = "none";
      return;
    }
    // No mask (demo, or the tracker returned none): capsules along the limbs plus the torso.
    const { sc, s } = this.prepScratch();
    s.fillStyle = s.strokeStyle = "#04070d";
    s.lineJoin = s.lineCap = "round";
    const torso = this.bodyRig.torsoPolygon();
    if (torso) {
      s.beginPath();
      torso.forEach((p, k) => (k ? s.lineTo(p.x, this.H - p.y) : s.moveTo(p.x, this.H - p.y)));
      s.closePath();
      s.lineWidth = unit * 0.25;
      s.fill();
      s.stroke();
    }
    for (const stroke of this.bodyRig.veilStrokes()) {
      s.lineWidth = stroke.width;
      s.beginPath();
      stroke.pts.forEach((p, k) => (k ? s.lineTo(p.x, this.H - p.y) : s.moveTo(p.x, this.H - p.y)));
      s.stroke();
    }
    const blur = feather * unit * 0.08 * this.blurScale;
    g.save();
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.filter = blur > 0.5 ? `blur(${blur.toFixed(1)}px)` : "none";
    g.globalAlpha = alpha;
    g.drawImage(sc, 0, 0);
    g.restore();
  }

  // ------------------------------ per-frame update ------------------------------

  renderFrame(
    now: number,
    faceLms: readonly Landmark[] | null,
    hands: readonly (readonly Landmark[])[],
    sides: readonly boolean[],
    body: BodyInput | null = null,
  ): void {
    const S = this.getSettings();
    const sg = this.canvases.shade.getContext("2d")!;
    this.beginLayer(sg, true);

    // Body first: the head fallback and the neck depend on it, and its veil goes under the hand veil.
    const rigWanted = bodyRigWanted(S);
    if (rigWanted && body) this.bodyRig.track(body.lms, now / 1000, this.W, this.H, body.torsoMask ?? body.mask ?? null);
    else this.bodyRig.reset();
    if (!this.head.found) this.headGroup.visible = false;
    this.updatePoseHead();
    this.headSource = this.head.found ? "face" : this.poseHead.on ? "pose" : "none";

    const trackedWrists: THREE.Vector3[] = [];
    this.handRigs.forEach((rig, i) => {
      const lms = hands[i];
      if (lms && S.hands) {
        this.updateHand(rig, lms, Boolean(sides[i]), now / 1000);
        trackedWrists.push(rig.pts![0]);
      } else {
        rig.group.visible = false;
        rig.lastT = -1;
      }
    });

    if (rigWanted && this.bodyRig.isFound) {
      const base = this.skullBase(this.vA);
      this.bodyRig.update(base, trackedWrists);
      for (const m of this.bodyRig.meshes) m.visible = m.visible && S.body;
      for (const o of this.bodyRig.organMeshes) o.mesh.visible = o.mesh.visible && Boolean(S[o.system]) && this.bodyRig.torsoVisible;
      // The 3D soft-tissue shell carries the primary dark silhouette for whichever
      // segments are tracked (upper body, torso or full body); a live segmentation
      // mask refines its real-world edge if the tracker supplies one.
      const hasShell = this.bodyRig.shellParts.some((part) => part.mesh.userData.placed);
      if (body?.mask) this.drawBodyVeil(sg, body.mask, (1 - S.real) * LIVE_MASK_EXTRA);
      else if (!hasShell) this.drawBodyVeil(sg, null, (1 - S.real) * VEIL_ALPHA);
      const solid = S.style === "solid";
      const solidGain = Math.min(1.25, 0.6 + 0.4 * S.bright);
      for (const m of this.bodyRig.meshes) {
        const cart = this.bodyRig.cartilageMeshes.includes(m);
        m.material.uniforms.uGain!.value = solid ? solidGain : S.bright * (cart ? 0.6 : 1.0);
        m.material.uniforms.uFeather!.value = S.feather * 0.75;
      }
      for (const o of this.bodyRig.organMeshes) {
        o.mesh.material.uniforms.uGain!.value = solid ? solidGain : S.bright * ORGAN_XRAY_GAIN;
        o.mesh.material.uniforms.uFeather!.value = S.feather * 0.75;
      }
      for (const o of this.bodyRig.patientOrganMeshes) {
        o.mesh.material.uniforms.uGain!.value = solid ? solidGain : S.bright * ORGAN_XRAY_GAIN;
        o.mesh.material.uniforms.uFeather!.value = S.feather * 0.75;
      }
    } else {
      this.bodyRig.update(null, trackedWrists);
    }
    this.lastBodyMask = body?.mask ?? null;

    this.handRigs.forEach((rig, i) => {
      const lms = hands[i];
      if (!lms || !S.hands || !rig.pts) return;
      this.drawHandVeil(sg, rig.pts, (1 - S.real) * VEIL_ALPHA);
      const handGain = S.style === "solid" ? Math.min(1.25, 0.6 + 0.4 * S.bright) : S.bright * 1.15;
      for (const m of rig.bones) {
        m.material.uniforms.uGain!.value = handGain;
        m.material.uniforms.uFeather!.value = S.feather * 0.75;
        m.material.uniforms.uCore!.value = 0.035;
      }
      // The palm is one dense mesh containing all carpal/metacarpal surfaces. Under
      // additive X-ray blending those surfaces stack on the same pixels, so the
      // usual cortical fill turns the palm into an opaque white blade. Keep the
      // palm translucent and rim-lit with a much lower gain so individual bones stay legible.
      rig.palm.material.uniforms.uGain!.value = S.style === "solid" ? handGain : S.bright * 0.42;
      rig.palm.material.uniforms.uOpacity!.value = S.style === "solid" ? 1 : 0.55;
      rig.palm.material.uniforms.uFeather!.value = S.feather * 0.75;
      rig.palm.material.uniforms.uCore!.value = 0.003;
    });
    this.applyLayers();
    this.syncPoseHead();
    if (!this.poseHead.on) this.poseHeadGroup.visible = false;
    this.updateOrbit();
    // The flat body/hand veil cannot turn with the 3D model; drop it while the view is rotated.
    if (this.orbiting) this.beginLayer(sg, true);

    // X-ray lens: a round window; outside it you see the plain camera picture.
    let mask = "none";
    let lens: ScreenLens | null = null;
    let lensInfo: LensInfo | null = null;
    if (S.reveal === "lens") {
      const rad = (0.07 + 0.38 * S.cut) * this.W;
      let cx: number;
      let cy: number; // in the canvas's own (unmirrored) pixel space
      const poseTip = this.bodyRig.point(POSE.rightIndex) ?? this.bodyRig.point(POSE.leftIndex);
      if (hands[0]) {
        cx = hands[0][8].x * this.W;
        cy = hands[0][8].y * this.H;
      } else if (this.pointer) {
        cx = this.W - this.pointer.x;
        cy = this.pointer.y;
      } else if (poseTip) {
        cx = poseTip.x;
        cy = this.H - poseTip.y;
      } else if (faceLms) {
        cx = faceLms[1].x * this.W;
        cy = faceLms[1].y * this.H;
      } else {
        cx = this.W / 2;
        cy = this.H / 2;
      }
      lens = { x: this.W - cx, y: cy, r: rad };
      // The CSS mask lives in the zoomed canvas element's own (unmirrored) pixels.
      const zs = this.view.scale;
      const zx = zs * cx + this.layerOffsetX(true);
      const zy = zs * cy + this.view.y;
      const zr = zs * rad;
      mask = `radial-gradient(circle ${zr.toFixed(1)}px at ${zx.toFixed(1)}px ${zy.toFixed(1)}px, #000 ${(98 - 78 * S.feather).toFixed(0)}%, transparent 100%)`;
      lensInfo = { cx: zx, cy: zy, r: zr, feather: S.feather };
    }
    this.lastLens = lensInfo;
    for (const id of ["gl", "shade"] as const) {
      const st = this.canvases[id].style;
      st.setProperty("mask-image", mask);
      st.setProperty("-webkit-mask-image", mask);
    }

    this.renderer.clear();
    this.renderZoomed(this.headScene, this.cam);
    this.renderer.clearDepth();
    this.renderZoomed(this.handScene, this.ortho);

    // Heads-up layer: lens ring, and the tracking points when switched on.
    const g = this.canvases.hud.getContext("2d")!;
    this.beginLayer(g, false);
    if (lens) {
      g.strokeStyle = "rgba(127,209,255,.8)";
      g.lineWidth = 2;
      g.beginPath();
      g.arc(lens.x, lens.y, lens.r, 0, 6.3);
      g.stroke();
    }
    this.drawSideMarks(g);
    if (S.labels) {
      g.save();
      g.setTransform(this.pr, 0, 0, this.pr, 0, 0); // labels are laid out in screen pixels
      this.drawLabels(g, lens);
      g.restore();
    }
    if (S.showdata) {
      if (faceLms) {
        g.fillStyle = "rgba(127,255,170,.85)";
        for (const p of faceLms) g.fillRect((1 - p.x) * this.W - 1, p.y * this.H - 1, 2, 2);
      }
      if (this.bodyRig.isFound) {
        // Smoothed pose skeleton (what the bones are fitted to).
        const vis = this.bodyRig.visibility;
        g.strokeStyle = "rgba(120,200,255,.85)";
        g.fillStyle = "#78c8ff";
        g.lineWidth = 2;
        for (const [a, b] of POSE_CONNECTIONS) {
          const pa = this.bodyRig.point(a);
          const pb = this.bodyRig.point(b);
          if (!pa || !pb) continue;
          g.beginPath();
          g.moveTo(this.W - pa.x, this.H - pa.y);
          g.lineTo(this.W - pb.x, this.H - pb.y);
          g.stroke();
        }
        for (let i = 0; i < vis.length; i++) {
          const p = this.bodyRig.point(i);
          if (!p) continue;
          g.beginPath();
          g.arc(this.W - p.x, this.H - p.y, 3.2, 0, 6.3);
          g.fill();
        }
      }
      g.strokeStyle = "rgba(255,183,3,.9)";
      g.fillStyle = "#ffb703";
      g.lineWidth = 1.5;
      hands.forEach((lms, i) => {
        const rig = this.handRigs[i];
        const pts = rig?.group.visible && rig.pts ? rig.pts : null;
        for (const c of HAND_CONNECTIONS) {
          g.beginPath();
          c.forEach((idx, k) => {
            const x = pts ? this.W - pts[idx].x : (1 - lms[idx].x) * this.W;
            const y = pts ? this.H - pts[idx].y : lms[idx].y * this.H;
            if (k) g.lineTo(x, y);
            else g.moveTo(x, y);
          });
          g.stroke();
        }
        if (pts) {
          for (const p of pts) {
            g.beginPath();
            g.arc(this.W - p.x, this.H - p.y, 3, 0, 6.3);
            g.fill();
          }
        } else {
          for (const p of lms) {
            g.beginPath();
            g.arc((1 - p.x) * this.W, p.y * this.H, 3, 0, 6.3);
            g.fill();
          }
        }
      });
    }

    this.frames++;
    if (now - this.fpsAt >= 1000) {
      this.fps = Math.round((this.frames * 1000) / (now - this.fpsAt));
      this.frames = 0;
      this.fpsAt = now;
    }
    if (this.onMetrics && now - this.dataAt > 120) {
      this.dataAt = now;
      this.onMetrics(this.buildMetrics(faceLms, hands, sides));
    }
  }

  private buildMetrics(
    faceLms: readonly Landmark[] | null,
    hands: readonly (readonly Landmark[])[],
    sides: readonly boolean[],
  ): TrackingMetrics {
    const S = this.getSettings();
    const euler = new THREE.Euler().setFromQuaternion(this.head.quat, "YXZ");
    const toDeg = (rad: number) => Math.round(rad * 57.2958);
    const tip = hands[0]?.[8];
    const body = this.bodyRig.metrics(this.headSource);
    if (body.found) {
      // Reprojection consistency: projected joints and limb midpoints should sit inside the live person mask.
      const coreIds = [
        POSE.leftShoulder, POSE.rightShoulder, POSE.leftElbow, POSE.rightElbow,
        POSE.leftWrist, POSE.rightWrist, POSE.leftHip, POSE.rightHip,
        POSE.leftKnee, POSE.rightKnee, POSE.leftAnkle, POSE.rightAnkle,
      ];
      const chains: readonly (readonly [number, number])[] = [
        [POSE.leftShoulder, POSE.leftElbow], [POSE.leftElbow, POSE.leftWrist],
        [POSE.rightShoulder, POSE.rightElbow], [POSE.rightElbow, POSE.rightWrist],
        [POSE.leftShoulder, POSE.leftHip], [POSE.rightShoulder, POSE.rightHip],
        [POSE.leftHip, POSE.leftKnee], [POSE.leftKnee, POSE.leftAnkle],
        [POSE.rightHip, POSE.rightKnee], [POSE.rightKnee, POSE.rightAnkle],
      ];
      const points: { x: number; y: number }[] = [];
      for (const id of coreIds) {
        const p = this.bodyRig.point(id);
        if (p) points.push({ x: p.x / this.W, y: 1 - p.y / this.H });
      }
      for (const [a, b] of chains) {
        const pa = this.bodyRig.point(a);
        const pb = this.bodyRig.point(b);
        if (pa && pb) {
          points.push({ x: (pa.x + pb.x) / (2 * this.W), y: 1 - (pa.y + pb.y) / (2 * this.H) });
        }
      }
      const detection = bodyDetection({
        visibility: body.detection.visibility,
        points,
        mask: this.lastBodyMask,
        angles: [...body.elbowDeg, ...body.kneeDeg],
      });
      body.detection = {
        visibility: detection.visibility,
        reprojection: detection.reprojection,
        anatomical: detection.anatomical,
      };
      body.detectionScore = detection.score;
    }
    const pointerOrgan = this.pointerOrganAt(hands);
    const organMetrics = body.found ? this.collectOrganTelemetry(body) : { organScores: {}, containment: null, iou: null };
    return {
      faceFound: this.head.found,
      facePointCount: faceLms?.length ?? 0,
      distanceCm: Math.round(-this.head.pos.z),
      yawDeg: toDeg(euler.y),
      pitchDeg: toDeg(euler.x),
      rollDeg: toDeg(euler.z),
      jawOpen: this.head.jaw,
      fitScale: this.head.fit.scale,
      fitX: this.head.fit.x,
      fitY: this.head.fit.y,
      hands: hands.map((_, i) => (sides[i] ? "right" : "left")),
      indexTip: tip ? [1 - tip.x, tip.y] : null,
      layers: LAYER_KEYS.filter((key) => S[key]),
      fps: this.fps,
      body,
      pointerOrgan,
      reprojectionErrorPx: this.head.fitErrorPx === null ? null : Number(this.head.fitErrorPx.toFixed(2)),
      torsoContainmentRate: organMetrics.containment,
      torsoIoU: organMetrics.iou,
      organScores: organMetrics.organScores,
    };
  }

  /** Per-organ confidence, mask containment and torso-mask IoU for analytics telemetry. */
  private collectOrganTelemetry(body: BodyMetrics): {
    organScores: Record<string, OrganTelemetry>;
    containment: number | null;
    iou: number | null;
  } {
    const mask = this.lastBodyMask;
    const W = this.W;
    const H = this.H;
    const toNorm = (v: THREE.Vector3): NormPoint => ({ x: v.x / W, y: 1 - v.y / H });
    const organScores: Record<string, OrganTelemetry> = {};
    const containedValues: number[] = [];
    const parts = [...this.bodyRig.organMeshes, ...this.bodyRig.patientOrganMeshes];
    for (const part of parts) {
      const geo = part.mesh.geometry;
      let box = this.organBoxes.get(geo);
      if (!box) {
        if (!geo.boundingBox) geo.computeBoundingBox();
        box = geo.boundingBox?.clone() ?? new THREE.Box3(new THREE.Vector3(-1, -1, -1), new THREE.Vector3(1, 1, 1));
        this.organBoxes.set(geo, box);
      }
      const centre = box.getCenter(new THREE.Vector3());
      const size = box.getSize(new THREE.Vector3());
      const samples: NormPoint[] = [];
      for (const sx of [-0.42, 0, 0.42]) {
        for (const sy of [-0.42, 0, 0.42]) {
          for (const sz of [-0.42, 0, 0.42]) {
            const p = new THREE.Vector3(
              centre.x + sx * size.x,
              centre.y + sy * size.y,
              centre.z + sz * size.z,
            ).applyMatrix4(part.mesh.matrix);
            samples.push(toNorm(p));
          }
        }
      }
      const contained = containmentRate(samples, mask ?? null);
      const anchorPoint = toNorm(new THREE.Vector3(part.anchor[0], part.anchor[1], part.anchor[2]).applyMatrix4(part.mesh.matrix));
      const inBounds =
        Number.isFinite(anchorPoint.x) &&
        Number.isFinite(anchorPoint.y) &&
        anchorPoint.x >= 0 &&
        anchorPoint.x <= 1 &&
        anchorPoint.y >= 0 &&
        anchorPoint.y <= 1;
      const isOccluded = mask ? contained !== null && contained < 50 : false;
      const confidence = organConfidence(
        body.detection.visibility,
        body.detection.reprojection,
        contained === null ? null : contained / 100,
      );
      if (contained !== null) containedValues.push(contained);
      organScores[part.id] = {
        confidence: Number(confidence.toFixed(3)),
        isOccluded,
        inBounds,
        containment: contained === null ? null : Number(contained.toFixed(1)),
        system: part.system,
      };
    }
    const containment = containedValues.length
      ? Number((containedValues.reduce((a, b) => a + b, 0) / containedValues.length).toFixed(1))
      : null;
    const torso = this.bodyRig.torsoPolygon();
    const poly = torso ? torso.map((p) => ({ x: p.x / W, y: 1 - p.y / H })) : null;
    const iouRaw = poly ? torsoMaskIoU(poly, mask ?? null) : null;
    return {
      organScores,
      containment,
      iou: iouRaw === null ? null : Number(iouRaw.toFixed(3)),
    };
  }

  /** Layer-1 organ picking: OrganDef id whose visible anchor is nearest a hand's index fingertip. */
  private pointerOrganAt(hands: readonly (readonly Landmark[])[]): string | null {
    if (!hands.length || !this.bodyRig.isFound) return null;
    const S = this.getSettings();
    const anchors = this.bodyRig
      .labelAnchors()
      .filter((a) => Boolean(a.organId))
      .map((a) => ({ organId: a.organId, x: a.p.x, y: a.p.y, layer: a.layer }));
    return pickOrganAtTip(
      hands,
      anchors,
      this.W,
      this.H,
      (layer) => Boolean(S[layer as keyof Settings]),
    );
  }

  // ------------------------------ demo & capture ------------------------------

  /**
   * Built-in test scene, no camera: a whole standing figure about two metres
   * away — waving left arm, swaying, turning — driving the head, the body pose
   * and the dataset's own hand exactly as the live trackers would.
   */
  demoFrame(tSec: number, far = false): void {
    const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
    const D = 215;
    // The demo body faces the viewer and stays centred: turning only happens when the user drags.
    const yaw = 0;
    const hipMid = V(0, -22, -D);
    const turn = new THREE.Matrix4().makeRotationY(yaw);
    const at = (x: number, y: number, z: number) => V(x, y, z).applyMatrix4(turn).add(hipMid);
    const J: THREE.Vector3[] = Array.from({ length: 33 }, () => new THREE.Vector3());
    J[POSE.leftShoulder] = at(19, 50, 0);
    J[POSE.rightShoulder] = at(-19, 50, 0);
    J[POSE.leftHip] = at(10, 0, 0);
    J[POSE.rightHip] = at(-10, 0, 0);

    // Left arm waves overhead; right arm hangs and swings a little, elbow slightly bent.
    const wave = Math.sin(tSec * 2.2);
    const a = 2.25 + 0.25 * wave;
    const b = a + 0.55 + 0.35 * wave;
    const upL = V(Math.sin(a), -Math.cos(a), 0.12).normalize().applyMatrix4(turn);
    const foreL = V(Math.sin(b), -Math.cos(b), 0.2).normalize().applyMatrix4(turn);
    J[POSE.leftElbow] = J[POSE.leftShoulder].clone().addScaledVector(upL, 30);
    J[POSE.leftWrist] = J[POSE.leftElbow].clone().addScaledVector(foreL, 25);
    const swing = 0.12 * Math.sin(tSec * 1.1);
    const upR = V(-0.18, -1, swing).normalize().applyMatrix4(turn);
    const foreR = V(-0.12, -0.85, 0.45 + swing).normalize().applyMatrix4(turn);
    J[POSE.rightElbow] = J[POSE.rightShoulder].clone().addScaledVector(upR, 30);
    J[POSE.rightWrist] = J[POSE.rightElbow].clone().addScaledVector(foreR, 25);
    for (const [w, e, idx, pinky, thumb, sign] of [
      [POSE.leftWrist, POSE.leftElbow, POSE.leftIndex, POSE.leftPinky, POSE.leftThumb, 1],
      [POSE.rightWrist, POSE.rightElbow, POSE.rightIndex, POSE.rightPinky, POSE.rightThumb, -1],
    ] as const) {
      const dir = J[w].clone().sub(J[e]).normalize();
      const across = V(0, 0, 1).cross(dir).normalize().multiplyScalar(sign);
      J[idx] = J[w].clone().addScaledVector(dir, 8.5).addScaledVector(across, -1.8);
      J[pinky] = J[w].clone().addScaledVector(dir, 7.5).addScaledVector(across, 2.6);
      J[thumb] = J[w].clone().addScaledVector(dir, 4).addScaledVector(across, -3.8);
    }

    // Legs: weight shifts, right knee bends a little.
    const bend = 0.5 + 0.5 * Math.sin(tSec * 0.9);
    for (const [hip, knee, ankle, heel, toe, sign, k] of [
      [POSE.leftHip, POSE.leftKnee, POSE.leftAnkle, POSE.leftHeel, POSE.leftFootIndex, 1, 0],
      [POSE.rightHip, POSE.rightKnee, POSE.rightAnkle, POSE.rightHeel, POSE.rightFootIndex, -1, bend],
    ] as const) {
      J[knee] = J[hip].clone().add(V(sign * 1.5, -43 * Math.cos(0.35 * k), 43 * Math.sin(0.35 * k)).applyMatrix4(turn));
      J[ankle] = J[knee].clone().add(V(sign * 0.5, -40 * Math.cos(0.3 * k), -40 * Math.sin(0.3 * k)).applyMatrix4(turn));
      J[heel] = J[ankle].clone().add(V(0, -6.5, -4.5).applyMatrix4(turn));
      J[toe] = J[ankle].clone().add(V(sign * 2.5, -8, 15).applyMatrix4(turn));
    }

    // Head on top of the neck, turning a little more than the body.
    const neck = J[POSE.leftShoulder].clone().add(J[POSE.rightShoulder]).multiplyScalar(0.5);
    const m = new THREE.Matrix4().makeRotationFromEuler(
      new THREE.Euler(-0.05 + 0.05 * Math.sin(tSec * 0.7), yaw, 0.05 * Math.sin(tSec * 0.6), "YXZ"),
    );
    m.setPosition(neck.clone().add(V(0, 23, 3).applyMatrix4(turn)));
    for (const [id, local] of HEAD_POSE_POINTS) J[id] = V(local[0], local[1], local[2]).applyMatrix4(m);
    J[POSE.leftEye] = J[POSE.leftEyeInner].clone().lerp(J[POSE.leftEyeOuter], 0.5);
    J[POSE.rightEye] = J[POSE.rightEyeInner].clone().lerp(J[POSE.rightEyeOuter], 0.5);

    // Project like the camera: normalized picture coordinates, depth relative to the hips in picture widths.
    const pxPerCm = this.H / 2 / (D * Math.tan((31.5 * Math.PI) / 180));
    const toLm = (v: THREE.Vector3): RawLandmark => {
      const n = v.clone().applyMatrix4(this.baseProj);
      return { x: (n.x + 1) / 2, y: (1 - n.y) / 2, z: (-(v.z - hipMid.z) * pxPerCm) / this.W, visibility: 0.98 };
    };
    const poseLms = J.map(toLm);

    const faceLms: (Landmark | undefined)[] = [];
    for (const id of this.fitIds) {
      const v = new THREE.Vector3().fromArray(this.meta.fit[String(id)]).applyMatrix4(m).applyMatrix4(this.baseProj);
      faceLms[id] = { x: (v.x + 1) / 2, y: (1 - v.y) / 2, z: 0 };
    }
    // `far`: pretend the face is too small for the face mesh, so the skull must follow the body pose.
    if (far) this.clearHead();
    else this.updateHead(m.elements, faceLms, 0.5 + 0.5 * Math.sin(tSec * 1.3));

    // The dataset's own right hand, rigged onto the waving wrist along the forearm.
    const base = this.meta.demoHand;
    const wristLm = poseLms[POSE.leftWrist];
    const elbowLm = poseLms[POSE.leftElbow];
    const fdx = (wristLm.x - elbowLm.x) * this.W;
    const fdy = (wristLm.y - elbowLm.y) * this.H;
    const handLen = Math.hypot(base[9][0] - base[0][0], base[9][2] - base[0][2]) || 1;
    const k = (9.5 * pxPerCm) / handLen;
    const rot = Math.atan2(fdx, -fdy); // dataset fingers point up the picture
    const cr = Math.cos(rot);
    const sr = Math.sin(rot);
    const hand: Landmark[] = base.map((p) => {
      const dx = -(p[0] - base[0][0]) * k;
      const dy = (p[2] - base[0][2]) * k;
      return {
        x: wristLm.x + (dx * cr - dy * sr) / this.W,
        y: wristLm.y + (dx * sr + dy * cr) / this.H,
        z: ((p[1] - base[0][1]) * k) / this.W,
      };
    });
    this.renderFrame(
      tSec * 1000,
      far ? null : this.fitIds.map((id) => faceLms[id]!),
      [hand],
      [true],
      { lms: poseLms, mask: null },
    );
  }

  /** Flatten the current frame into a canvas: camera picture + 3D overlay + HUD. */
  private composeFrame(video: HTMLVideoElement | null): HTMLCanvasElement {
    const W = this.W;
    const H = this.H;
    const pr = this.pr;
    const c = document.createElement("canvas");
    c.width = Math.round(W * pr);
    c.height = Math.round(H * pr);
    const g = c.getContext("2d");
    if (!g) throw new Error("2D canvas unavailable");
    g.scale(pr, pr);

    g.fillStyle = "#080c14";
    g.fillRect(0, 0, W, H);
    if (video && video.videoWidth > 0 && video.videoHeight > 0) {
      const vr = video.videoWidth / video.videoHeight;
      const r = W / H;
      let sw = video.videoWidth;
      let sh = video.videoHeight;
      let sx = 0;
      let sy = 0;
      if (vr > r) {
        sw = video.videoHeight * r;
        sx = (video.videoWidth - sw) / 2;
      } else {
        sh = video.videoWidth / r;
        sy = (video.videoHeight - sh) / 2;
      }
      g.save();
      // The camera picture is zoomed by CSS on screen; bake the same view into the snapshot.
      g.translate(this.view.x, this.view.y);
      g.scale(this.view.scale, this.view.scale);
      g.translate(W, 0);
      g.scale(-1, 1);
      g.drawImage(video, sx, sy, sw, sh, 0, 0, W, H);
      g.restore();
    }

    // Overlay canvases are CSS-mirrored on screen; mirror them the same way, baking the lens mask if active.
    const layer = document.createElement("canvas");
    layer.width = c.width;
    layer.height = c.height;
    const lg = layer.getContext("2d");
    if (!lg) throw new Error("2D canvas unavailable");
    lg.scale(pr, pr);
    lg.drawImage(this.canvases.shade, 0, 0, W, H);
    lg.drawImage(this.canvases.gl, 0, 0, W, H);
    const lens = this.lastLens;
    if (lens) {
      const grad = lg.createRadialGradient(lens.cx, lens.cy, 0, lens.cx, lens.cy, lens.r);
      const stop = Math.max(0, Math.min(1, (98 - 78 * lens.feather) / 100));
      grad.addColorStop(stop, "rgba(0,0,0,1)");
      grad.addColorStop(1, "rgba(0,0,0,0)");
      lg.globalCompositeOperation = "destination-in";
      lg.fillStyle = grad;
      lg.fillRect(0, 0, W, H);
    }
    g.save();
    g.translate(W, 0);
    g.scale(-1, 1);
    g.drawImage(layer, 0, 0, W, H);
    g.restore();
    g.drawImage(this.canvases.hud, 0, 0, W, H);
    return c;
  }

  /** Flatten the current frame into a PNG: camera picture + 3D overlay + HUD. */
  async capture(video: HTMLVideoElement | null): Promise<Blob> {
    const canvas = this.composeFrame(video);
    const { promise, resolve, reject } = Promise.withResolvers<Blob>();
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error("toBlob failed"))), "image/png");
    return promise;
  }

  /** Downscaled JPEG data URL of the current frame, for the AI vision model. */
  async captureDataUrl(video: HTMLVideoElement | null, maxWidth = 1024, quality = 0.85): Promise<string> {
    const full = this.composeFrame(video);
    let source: HTMLCanvasElement = full;
    if (full.width > maxWidth) {
      const scaled = document.createElement("canvas");
      scaled.width = maxWidth;
      scaled.height = Math.max(1, Math.round((full.height * maxWidth) / full.width));
      const sg = scaled.getContext("2d");
      if (!sg) throw new Error("2D canvas unavailable");
      sg.drawImage(full, 0, 0, scaled.width, scaled.height);
      source = scaled;
    }
    const { promise, resolve, reject } = Promise.withResolvers<Blob>();
    source.toBlob((blob) => (blob ? resolve(blob) : reject(new Error("toBlob failed"))), "image/jpeg", quality);
    const blob = await promise;
    const bytes = new Uint8Array(await blob.arrayBuffer());
    let binary = "";
    const chunk = 0x8000;
    for (let i = 0; i < bytes.length; i += chunk) {
      binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
    }
    return `data:image/jpeg;base64,${btoa(binary)}`;
  }
}
