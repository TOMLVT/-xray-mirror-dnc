// Apple iOS frosted-glass interactive 3D detail popup for inspecting any split anatomical layer.
import * as THREE from "three";
import type { Locale } from "@/types/common.types";
import { at, type AtlasKey } from "../i18n";
import { elementColor, type Atlas, type Rgb } from "../data/model";
import { partsIn, type Part } from "../data/parts";
import type { AtlasGeometry, Camera } from "../viewer/renderer";
import { cameraBasis } from "../viewer/renderer";
import {
  cardRect,
  chooseFlowPorts,
  clearSavedFlows,
  cubicFlowPath,
  defaultFlowLinks,
  loadFlows,
  makeFlowId,
  nearestPort,
  PORT_SIDES,
  portPoint,
  previewFlowPath,
  saveFlows,
  spreadFlowLabels,
  type CardRect,
  type FlowLink,
  type PortSide,
} from "./flows";
import { LINK_COLOR, TISSUE_LINKS, type LinkKind } from "./links";
import { PartTree } from "./partTree";
import { planFor, type Plan, type PlanLayer } from "./plan";
import {
  type ApartView,
  type DragAxis,
  filterAxisDrag,
  orbitPopupCamera,
  panPopupCamera,
  resolvePopupWheel,
  shortestYaw,
  zoomApartViewAt,
  zoomPopupCameraAt,
} from "./popupControls";

/** What a panel can do with the picture beside it. */
export interface InfoActions {
  /** Light these meshes up; null to go back to the part that is chosen. */
  light(els: readonly number[] | null): void;
  /** How to go to a structure, or null when it is not in the one shown. */
  goTo(ci: number): (() => void) | null;
}
/** What is written beside the structure. */
export interface DetailPanels {
  otherName(ci: number): string;
  catName(cat: string): string;
  info(part: Part, name: string, act: InfoActions, contextCi?: number): HTMLElement;
  place(part: Part, name: string, contextCi?: number): HTMLElement;
  comments?(host: HTMLElement | null, subject?: string): void;
}
type TabId = "info" | "place" | "parts" | "comments";

export interface DetailPopupCallbacks {
  locale(): Locale;
  nameOf(ci: number): string;
  nameOfLayer(layer: PlanLayer): string;
  linkColor(kind: LinkKind): string;
  panels: DetailPanels;
  /** The layer on its own on the page; left out where there are no layers to show. */
  onOpenFull?(layerIndex: number): void;
  /** Show the part chosen in the body itself; -1 for the whole. */
  onSeeInBody?(ci: number): void;
  onSelectConcept(ci: number): void;
  onComment(layerIndex: number, layerName: string): void;
}

interface MeshEntry {
  elIndex: number;
  mesh: THREE.Mesh;
  baseColor: THREE.Color;
  solidMat: THREE.MeshStandardMaterial;
  filmMat?: THREE.ShaderMaterial;
}

interface BodyMeshEntry {
  mesh: THREE.Mesh;
  baseColor: THREE.Color;
  solidMat: THREE.MeshStandardMaterial;
  filmMat?: THREE.ShaderMaterial;
  filmGain: number;
}

type LookMode = "basic" | "xray" | "film";

const FILM_VS = `
varying vec3 vNormalView;
varying vec3 vViewDir;
void main() {
  vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
  vNormalView = normalize(normalMatrix * normal);
  vViewDir = normalize(-mvPos.xyz);
  gl_Position = projectionMatrix * mvPos;
}`;

const FILM_FS = `
uniform vec3 uColor;
uniform float uGain;
uniform float uSel;
varying vec3 vNormalView;
varying vec3 vViewDir;
void main() {
  vec3 N = normalize(vNormalView);
  vec3 V = normalize(vViewDir);
  float f = 1.0 - abs(dot(N, V));
  float glow = (0.05 + 0.85 * pow(f, 2.4)) * uGain;
  vec3 tint = mix(vec3(0.70, 0.86, 1.0), uColor, 0.28);
  vec3 c = tint * glow;
  vec3 selColor = vec3(0.28, 0.72, 1.0);
  c = mix(c, selColor * (0.35 + f) * uGain, uSel * 0.85);
  gl_FragColor = vec4(c, 1.0);
}`;

function createFilmMaterial(color: THREE.Color, gain: number): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    vertexShader: FILM_VS,
    fragmentShader: FILM_FS,
    uniforms: {
      uColor: { value: color.clone() },
      uGain: { value: gain },
      uSel: { value: 0 },
    },
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
  });
}

const ICON = {
  close: '<path d="M6 6l12 12M18 6L6 18"/>',
  prev: '<path d="M15 6l-6 6 6 6"/>',
  next: '<path d="M9 6l6 6-6 6"/>',
  rotate: '<path d="M21 12a9 9 0 1 1-2.64-6.36"/><path d="M21 3v6h-6"/>',
  basic: '<circle cx="12" cy="4.5" r="2"/><path d="M8 8.5h8l-1 6h-1.5L13 21h-2l-.5-6.5H9z"/>',
  xray: '<circle cx="12" cy="12" r="8.5"/><path d="M12 3.5v17M5 8.5c2.5 1.2 11.5 1.2 14 0M5 15.5c2.5-1.2 11.5-1.2 14 0"/>',
  film: '<rect x="4" y="3" width="16" height="18" rx="2"/><path d="M8 3v18M16 3v18M4 8h4M4 13h4M4 18h4M16 8h4M16 13h4M16 18h4"/>',
  zoomIn: '<path d="M12 5v14M5 12h14"/>',
  zoomOut: '<path d="M5 12h14"/>',
  reset: '<path d="M4 12a8 8 0 1 0 2.4-5.7"/><path d="M4 4v4.5h4.5"/>',
  expand: '<path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/>',
  apart: '<path d="M9.5 9.5L4 4M4 8.5V4h4.5M14.5 14.5L20 20M20 15.5V20h-4.5M14.5 9.5L20 4M15.5 4H20v4.5M9.5 14.5L4 20M8.5 20H4v-4.5"/>',
  inspect: '<path d="M15 3h6v6M9 21H3v-6M21 3l-7 7M3 21l7-7"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v5.5M12 7.6v.1"/>',
  body: '<circle cx="12" cy="6.6" r="1.6"/><path d="M9 10h6l-.8 4.2h-1l-.4 4h-1.6l-.4-4h-1z"/><path d="M3.5 7.5v-4h4M20.5 7.5v-4h-4M3.5 16.5v4h4M20.5 16.5v4h-4"/>',
  parts: '<rect x="3" y="3" width="7" height="5" rx="1.4"/><rect x="14" y="9.5" width="7" height="5" rx="1.4"/><rect x="14" y="16.5" width="7" height="5" rx="1.4"/><path d="M6.5 8v9.5a1.5 1.5 0 0 0 1.5 1.5h6M6.5 12H14"/>',
  search: '<circle cx="11" cy="11" r="6.5"/><path d="M16 16l4.5 4.5"/>',
  comment: '<path d="M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5z"/>',
};

const svg = (path: string): string => `<svg viewBox="0 0 24 24" aria-hidden="true">${path}</svg>`;
const rgbCss = (c: Rgb): string => `rgb(${c.map((v) => Math.round(v * 255)).join(",")})`;
const SVG_NS = "http://www.w3.org/2000/svg";
const POPUP_SPLIT_KEY = "xr_atlas_popup_split_v1";
const MIN_STAGE_W = 280;
const MIN_INFO_W = 280;

const TURN_SVG = '<path d="M20 11a8.2 8.2 0 0 0-14.6-3.6M4 13a8.2 8.2 0 0 0 14.6 3.6"/><path d="M5 3.4v4.2h4.2M19 20.6v-4.2h-4.2"/>';
const TURN_CURSOR = `url("data:image/svg+xml,${encodeURIComponent(
  `<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke-linecap="round" stroke-linejoin="round"><g stroke="#fff" stroke-width="4.4">${TURN_SVG}</g><g stroke="#1e1e1e" stroke-width="1.9">${TURN_SVG}</g></svg>`,
)}") 12 12, grab`;

function createEl<K extends keyof HTMLElementTagNameMap>(tag: K, cls = "", text = ""): HTMLElementTagNameMap[K] {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text) n.textContent = text;
  return n;
}

/** Decode a single atlas element into a Three.js BufferGeometry centred around `origin`. */
function buildElementGeometry(
  g: AtlasGeometry,
  offset: number,
  count: number,
  origin: [number, number, number],
): THREE.BufferGeometry {
  // Meshes keep their vertices close together, so a plain list from the first one on is enough to find them again.
  let low = Infinity;
  let high = -1;
  for (let k = offset; k < offset + count; k++) {
    const v = g.indices[k];
    if (v < low) low = v;
    if (v > high) high = v;
  }
  const known = new Int32Array(Math.max(0, high - low + 1)).fill(-1);
  const outPos: number[] = [];
  const outNor: number[] = [];
  const outIdx: number[] = [];
  const pSize = g.positionSize;
  const nSize = g.normalSize;
  const nScale = g.normals instanceof Int8Array ? 127 : 32767;
  const q = g.quant;

  for (let k = offset; k < offset + count; k++) {
    const vi = g.indices[k];
    let mapped = known[vi - low];
    if (mapped < 0) {
      mapped = outPos.length / 3;
      known[vi - low] = mapped;
      const pv = vi * pSize;
      const px = q ? q.min[0] + (g.positions[pv] / 65535) * q.extent[0] : g.positions[pv];
      const py = q ? q.min[1] + (g.positions[pv + 1] / 65535) * q.extent[1] : g.positions[pv + 1];
      const pz = q ? q.min[2] + (g.positions[pv + 2] / 65535) * q.extent[2] : g.positions[pv + 2];
      outPos.push(px - origin[0], py - origin[1], pz - origin[2]);

      const nv = vi * nSize;
      outNor.push(g.normals[nv] / nScale, g.normals[nv + 1] / nScale, g.normals[nv + 2] / nScale);
    }
    outIdx.push(mapped);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(outPos, 3));
  geo.setAttribute("normal", new THREE.Float32BufferAttribute(outNor, 3));
  geo.setIndex(outIdx);
  return geo;
}

/** Merge several atlas elements into one BufferGeometry for fast translucent body context rendering. */
function buildMergedGeometry(
  atlas: Atlas,
  g: AtlasGeometry,
  els: readonly number[],
  origin: [number, number, number],
): THREE.BufferGeometry | null {
  if (!els.length) return null;
  let totalVerts = 0;
  let totalIdx = 0;
  const pSize = g.positionSize;
  const nSize = g.normalSize;
  const nScale = g.normals instanceof Int8Array ? 127 : 32767;
  const q = g.quant;
  const outPos: number[] = [];
  const outNor: number[] = [];
  const outIdx: number[] = [];

  for (const ei of els) {
    const { o, n } = atlas.elements[ei];
    let low = Infinity;
    let high = -1;
    for (let k = o; k < o + n; k++) {
      const v = g.indices[k];
      if (v < low) low = v;
      if (v > high) high = v;
    }
    const known = new Int32Array(Math.max(0, high - low + 1)).fill(-1);
    for (let k = o; k < o + n; k++) {
      const vi = g.indices[k];
      let mapped = known[vi - low];
      if (mapped < 0) {
        mapped = totalVerts++;
        known[vi - low] = mapped;
        const pv = vi * pSize;
        const px = q ? q.min[0] + (g.positions[pv] / 65535) * q.extent[0] : g.positions[pv];
        const py = q ? q.min[1] + (g.positions[pv + 1] / 65535) * q.extent[1] : g.positions[pv + 1];
        const pz = q ? q.min[2] + (g.positions[pv + 2] / 65535) * q.extent[2] : g.positions[pv + 2];
        outPos.push(px - origin[0], py - origin[1], pz - origin[2]);
        const nv = vi * nSize;
        outNor.push(g.normals[nv] / nScale, g.normals[nv + 1] / nScale, g.normals[nv + 2] / nScale);
      }
      outIdx.push(mapped);
      totalIdx++;
    }
  }
  if (!totalIdx) return null;
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(outPos, 3));
  geo.setAttribute("normal", new THREE.Float32BufferAttribute(outNor, 3));
  geo.setIndex(outIdx);
  return geo;
}

export class SplitDetailPopup {
  private backdrop: HTMLElement | null = null;
  private modal: HTMLElement | null = null;
  private infoWidthRatio: number | null = (() => {
    try {
      const v = Number(localStorage.getItem(POPUP_SPLIT_KEY));
      return Number.isFinite(v) && v >= 0.15 && v <= 0.85 ? v : null;
    } catch {
      return null;
    }
  })();
  private renderer: THREE.WebGLRenderer | null = null;
  private scene: THREE.Scene | null = null;
  private camera: THREE.PerspectiveCamera | null = null;
  private entries: MeshEntry[] = [];
  private raf = 0;
  private resizeObs: ResizeObserver | null = null;
  private bodyResizeObs: ResizeObserver | null = null;

  private yaw = 0.4;
  private pitch = 0.16;
  private targetYaw = 0.4;
  private targetPitch = 0.16;
  /** How far off the whole is seen best, with room for the buttons above and below. */
  private home = 3;
  private dist = 3;
  private targetDist = 3;
  /** What is looked at, measured from the middle of the whole. */
  private readonly look = new THREE.Vector3();
  private readonly targetLook = new THREE.Vector3();
  /** Where a part lies in the picture and how large it is there. */
  private placeOf: ((els: readonly number[]) => { at: THREE.Vector3; size: number } | null) | null = null;
  private autoRotate = false;
  private lookMode: LookMode = "basic";
  private inBody = false;
  private apart = false;
  private apartIndex = -1;
  private apartTimer = 0;
  private apartView: ApartView = { tx: 0, ty: 0, zoom: 1 };
  private apartPanEl: HTMLElement | null = null;
  private apartCardOffsets: { el: HTMLElement; x: number; y: number }[] = [];
  private apartRedrawFlows: (() => void) | null = null;
  private apartCloseEditor: (() => void) | null = null;
  private splitStageEl: HTMLElement | null = null;
  private splitRenderThumbs: (() => void) | null = null;
  private stageWrapEl: HTMLElement | null = null;
  private btnAutoEl: HTMLButtonElement | null = null;
  private hoverTipEl: HTMLElement | null = null;
  private hoverTimer = 0;
  private spacePan = false;
  private keepCameraOnPick = false;
  private setLookModeFn: ((mode: LookMode) => void) | null = null;
  private resetViewFn: (() => void) | null = null;
  private setViewPresetFn: ((yaw: number, pitch: number) => void) | null = null;
  private bodyGroup: THREE.Group | null = null;
  private bodyMeshes: BodyMeshEntry[] = [];
  private ensureBody: (() => void) | null = null;
  private bodyFrameDist = 8;
  private bodyMaxDist = 12;
  /** The meshes that stand out; null when none is chosen. */
  private lit: ReadonlySet<number> | null = null;
  private tab: TabId = "info";
  private chosen: { part: Part; whole: boolean } | null = null;
  private tree: PartTree | null = null;
  private clearPartsSearch: (() => boolean) | null = null;
  private partsSearchTimer = 0;
  private showPart: (() => void) | null = null;
  private focusBefore: HTMLElement | null = null;

  private currentPlan: Plan | null = null;
  private currentAtlas: Atlas | null = null;
  private currentGeom: AtlasGeometry | null = null;
  private currentLinks: readonly FlowLink[] = [];
  private currentIndex = -1;

  private readonly onKeyDown = (e: KeyboardEvent): void => {
    // A picture opened from here lies on top and has its own keys.
    if (!this.backdrop || document.querySelector("dialog[open]")) return;
    const at = e.target as Element | null;
    const inText = Boolean(at?.closest?.("input, textarea, [contenteditable]"));
    if (e.key !== "Escape" && (inText || at?.closest?.('[role="tree"], [role="tablist"], .sp-place-tools'))) return;
    if (e.key === "Tab") {
      this.keepFocus(e);
      return;
    }
    if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      if (this.stageWrapEl?.querySelector(".split-flow-editor")) {
        this.apartCloseEditor?.();
        return;
      }
      if (this.tab === "parts" && this.clearPartsSearch?.()) {
        return;
      }
      this.close();
      return;
    }
    if ((e.code === "Space" || e.key === " ") && !at?.closest?.("button, a[href], summary")) {
      e.preventDefault();
      this.setSpacePan(true);
      return;
    }
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const k = e.key;
    if (k === "[" || (k === "ArrowLeft" && this.currentPlan && this.currentPlan.layers.length > 1)) {
      if (this.currentPlan && this.currentIndex >= 0 && this.currentPlan.layers.length > 1) {
        e.preventDefault();
        const n = this.currentPlan.layers.length;
        this.switchTo((this.currentIndex - 1 + n) % n);
      }
    } else if (k === "]" || (k === "ArrowRight" && this.currentPlan && this.currentPlan.layers.length > 1)) {
      if (this.currentPlan && this.currentIndex >= 0 && this.currentPlan.layers.length > 1) {
        e.preventDefault();
        const n = this.currentPlan.layers.length;
        this.switchTo((this.currentIndex + 1) % n);
      }
    } else if (k === "+" || k === "=") {
      e.preventDefault();
      this.zoom(1 / 1.2);
    } else if (k === "-" || k === "_") {
      e.preventDefault();
      this.zoom(1.2);
    } else if (k === "0") {
      e.preventDefault();
      this.resetViewFn?.();
    } else if (!this.apart && k >= "1" && k <= "4") {
      e.preventDefault();
      const yaws = [0, Math.PI, Math.PI / 2, -Math.PI / 2];
      this.setViewPresetFn?.(yaws[Number(k) - 1], 0.08);
    } else if (k === "x" || k === "X") {
      e.preventDefault();
      this.setLookModeFn?.(this.lookMode === "xray" ? "basic" : "xray");
    } else if (k === "r" || k === "R") {
      e.preventDefault();
      this.setLookModeFn?.(this.lookMode === "film" ? "basic" : "film");
    } else if (!this.apart && (k === "ArrowLeft" || k === "ArrowRight")) {
      e.preventDefault();
      this.setAutoRotate(false);
      this.targetYaw += k === "ArrowLeft" ? 0.24 : -0.24;
    } else if (!this.apart && (k === "ArrowUp" || k === "ArrowDown")) {
      e.preventDefault();
      this.panByPx(0, k === "ArrowUp" ? 40 : -40, false);
    }
  };

  private readonly onKeyUp = (e: KeyboardEvent): void => {
    if (e.code === "Space" || e.key === " ") this.setSpacePan(false);
  };

  private readonly onWindowBlur = (): void => {
    this.setSpacePan(false);
  };

  constructor(private readonly cb: DetailPopupCallbacks) {}

  /** Tab goes round inside the popup. */
  private keepFocus(e: KeyboardEvent): void {
    const all = [...this.modal!.querySelectorAll<HTMLElement>("button, input, a[href], summary, [tabindex='0']")].filter((n) => n.tabIndex >= 0 && n.checkVisibility({ visibilityProperty: true }));
    const at = document.activeElement;
    const [first, last] = [all[0], all[all.length - 1]];
    if (!first || (this.modal!.contains(at) && at !== (e.shiftKey ? first : last) && !(e.shiftKey && at === this.modal))) return;
    e.preventDefault();
    (e.shiftKey ? last : first).focus();
  }

  get isOpen(): boolean {
    return this.backdrop !== null;
  }

  private tr(key: AtlasKey, vars?: Record<string, string | number>): string {
    return at(this.cb.locale(), key, vars);
  }

  open(plan: Plan, layerIndex: number, atlas: Atlas, geometry: AtlasGeometry, links: readonly FlowLink[], opts?: { inBody?: boolean }): void {
    this.currentPlan = plan;
    this.currentAtlas = atlas;
    this.currentGeom = geometry;
    this.currentLinks = links;
    this.currentIndex = layerIndex;
    this.lit = null;
    this.autoRotate = false;
    this.lookMode = "basic";

    this.disposeViewer();
    this.inBody = Boolean(opts?.inBody);
    if (!this.backdrop) {
      this.backdrop = createEl("div", "split-popup-backdrop");
      this.backdrop.addEventListener("pointerdown", (e) => {
        if (e.target === this.backdrop) this.close();
      });
      // The page behind does not hear the keys pressed here.
      this.backdrop.addEventListener("keydown", (e) => e.stopPropagation());
      this.focusBefore = document.activeElement as HTMLElement | null;
      document.body.appendChild(this.backdrop);
      window.addEventListener("keydown", this.onKeyDown, true);
      window.addEventListener("keyup", this.onKeyUp, true);
      window.addEventListener("blur", this.onWindowBlur);
    }
    this.renderModal();
    this.modal?.focus({ preventScroll: true });
  }

  private switchTo(layerIndex: number): void {
    if (!this.currentPlan || !this.currentAtlas || !this.currentGeom) return;
    this.open(this.currentPlan, layerIndex, this.currentAtlas, this.currentGeom, this.currentLinks);
  }

  close(): void {
    this.cb.panels.comments?.(null);
    this.disposeViewer();
    this.backdrop?.remove();
    this.backdrop = null;
    this.modal = null;
    this.tree = null;
    this.chosen = null;
    this.showPart = null;
    this.currentPlan = null;
    this.currentIndex = -1;
    this.focusBefore?.focus?.({ preventScroll: true });
    this.focusBefore = null;
    this.setSpacePan(false);
    window.removeEventListener("keydown", this.onKeyDown, true);
    window.removeEventListener("keyup", this.onKeyUp, true);
    window.removeEventListener("blur", this.onWindowBlur);
  }

  private setAutoRotate(on: boolean): void {
    this.autoRotate = on;
    this.btnAutoEl?.classList.toggle("on", on);
    this.btnAutoEl?.setAttribute("aria-pressed", String(on));
  }

  private setSpacePan(on: boolean): void {
    if (this.spacePan === on) return;
    this.spacePan = on;
    this.stageWrapEl?.classList.toggle("panning", on);
    if (on) this.hideHoverTip();
  }

  private hideHoverTip(): void {
    clearTimeout(this.hoverTimer);
    this.hoverTimer = 0;
    if (this.hoverTipEl) this.hoverTipEl.hidden = true;
  }

  private disposeViewer(): void {
    cancelAnimationFrame(this.raf);
    this.raf = 0;
    this.resizeObs?.disconnect();
    this.resizeObs = null;
    this.bodyResizeObs?.disconnect();
    this.bodyResizeObs = null;
    clearTimeout(this.apartTimer);
    this.apartTimer = 0;
    clearTimeout(this.partsSearchTimer);
    this.partsSearchTimer = 0;
    this.clearPartsSearch = null;
    this.hideHoverTip();
    this.apartCloseEditor?.();
    this.apartCloseEditor = null;
    this.apartRedrawFlows = null;
    this.splitStageEl = null;
    this.apartPanEl = null;
    this.apartCardOffsets = [];
    this.apartView = { tx: 0, ty: 0, zoom: 1 };
    this.splitRenderThumbs = null;
    this.stageWrapEl = null;
    this.btnAutoEl = null;
    this.hoverTipEl = null;
    this.setLookModeFn = null;
    this.resetViewFn = null;
    this.setViewPresetFn = null;
    this.apart = false;
    this.apartIndex = -1;
    for (const item of this.entries) {
      item.mesh.geometry.dispose();
      item.solidMat.dispose();
      item.filmMat?.dispose();
    }
    this.entries = [];
    for (const item of this.bodyMeshes) {
      item.mesh.geometry.dispose();
      item.solidMat.dispose();
      item.filmMat?.dispose();
    }
    this.bodyMeshes = [];
    this.bodyGroup = null;
    this.ensureBody = null;
    this.inBody = false;
    this.placeOf = null;
    this.renderer?.dispose();
    this.renderer?.forceContextLoss(); // a browser keeps only so many of them, and the page needs its own
    this.renderer = null;
    this.scene = null;
    this.camera = null;
  }

  private renderModal(): void {
    if (!this.backdrop || !this.currentPlan || !this.currentAtlas || !this.currentGeom) return;
    const plan = this.currentPlan;
    const layer = plan.layers[this.currentIndex];
    const atlas = this.currentAtlas;
    const locale = this.cb.locale();
    const layerName = this.cb.nameOfLayer(layer);
    // A layer that is a single structure of the atlas is told about as that one.
    const first = atlas.conceptOf(layer.els[0]);
    const own = "concept" in layer.label ? layer.label.concept : layer.els.every((e) => atlas.conceptOf(e) === first) ? first : -1;
    const contextCi = own >= 0 ? own : plan.ci;
    const otherLang = "text" in layer.label ? layer.label.text[locale === "vi" ? "en" : "vi"] : own >= 0 ? this.cb.panels.otherName(own) : "";
    const many = plan.layers.length > 1;
    const parentName = many && own < 0 && plan.ci >= 0 ? this.cb.nameOf(plan.ci) : "";

    this.backdrop.textContent = "";
    const modal = createEl("div", "split-popup");
    modal.setAttribute("role", "dialog");
    modal.setAttribute("aria-modal", "true");
    modal.setAttribute("aria-label", parentName && parentName !== layerName ? `${layerName} · ${parentName}` : layerName);
    modal.tabIndex = -1;
    this.modal = modal;

    // Header (draggable)
    const head = createEl("header", "split-popup-head");
    const titleWrap = createEl("div", "split-popup-title");
    if (many) {
      const badge = createEl("span", "split-popup-num", String(this.currentIndex + 1));
      badge.style.setProperty("--c", rgbCss(layer.color));
      titleWrap.append(badge);
    }
    const headings = createEl("div", "split-popup-headings");
    const baseTitle = otherLang && otherLang !== layerName ? `${layerName} (${otherLang})` : layerName;
    const h2 = createEl("h2", "", parentName && parentName !== layerName ? `${baseTitle} · ${parentName}` : baseTitle);
    headings.append(h2);
    titleWrap.append(headings);

    const nav = createEl("div", "split-popup-nav");
    const mkBtn = (cls: string, iconPath: string, title: string, onClick: () => void): HTMLButtonElement => {
      const b = createEl("button", cls);
      b.type = "button";
      b.innerHTML = svg(iconPath);
      b.title = title;
      b.setAttribute("aria-label", title);
      b.addEventListener("click", onClick);
      return b;
    };
    const n = plan.layers.length;
    if (many) nav.append(
      mkBtn("sp-icon-btn", ICON.prev, this.tr("split.prev"), () => this.switchTo((this.currentIndex - 1 + n) % n)),
      mkBtn("sp-icon-btn", ICON.next, this.tr("split.next"), () => this.switchTo((this.currentIndex + 1) % n)),
    );
    nav.append(mkBtn("sp-icon-btn close", ICON.close, this.tr("practice.close"), () => this.close()));
    head.append(titleWrap, nav);
    this.enableHeaderDrag(head, modal);

    // Body: 3D viewer left + structured info right
    const body = createEl("div", "split-popup-body");

    // Left: interactive 3D stage
    const stageWrap = createEl("div", "split-popup-stage");
    this.stageWrapEl = stageWrap;
    stageWrap.classList.toggle("panning", this.spacePan);
    const canvas = createEl("canvas", "split-popup-canvas");
    const hint = createEl("div", "split-popup-hint", this.tr("split.popupDragHint"));
    const hoverTip = createEl("div", "hover-tip sp-hover-tip");
    hoverTip.hidden = true;
    this.hoverTipEl = hoverTip;

    // View presets positioned on the 4 edges of the 3D stage
    const viewsBar = createEl("div", "split-popup-views");
    const viewPresets: [string, string, number, number, AtlasKey][] = [
      ["A", "pos-top", 0, 0.08, "view.front"],
      ["P", "pos-bottom", Math.PI, 0.08, "view.back"],
      ["L", "pos-left", Math.PI / 2, 0.08, "view.left"],
      ["R", "pos-right", -Math.PI / 2, 0.08, "view.right"],
    ];
    this.setViewPresetFn = (y: number, p: number) => {
      this.setAutoRotate(false);
      this.targetYaw = shortestYaw(this.yaw, y);
      this.targetPitch = p;
    };
    for (const [letter, pos, y, p, key] of viewPresets) {
      const vb = createEl("button", `sp-view-pill ${pos}`, letter);
      vb.type = "button";
      const label = this.tr(key);
      vb.title = label;
      vb.setAttribute("aria-label", label);
      vb.addEventListener("click", () => this.setViewPresetFn?.(y, p));
      viewsBar.append(vb);
    }

    // Bottom 3D toolbar
    const toolsBar = createEl("div", "split-popup-tools");
    const mkSep = (): HTMLSpanElement => {
      const s = createEl("span", "sp-tool-sep");
      s.setAttribute("aria-hidden", "true");
      return s;
    };
    const btnAuto = mkBtn("sp-tool-btn", ICON.rotate, this.tr("split.popupAutoRotate"), () => {
      this.setAutoRotate(!this.autoRotate);
    });
    btnAuto.setAttribute("aria-pressed", "false");
    this.btnAutoEl = btnAuto;
    const lookSpecs: readonly [LookMode, string, AtlasKey][] = [
      ["basic", ICON.basic, "vm.basic"],
      ["xray", ICON.xray, "tool.xray"],
      ["film", ICON.film, "tool.film"],
    ];
    const lookBtns: [LookMode, HTMLButtonElement][] = [];
    const syncLooks = (): void => {
      for (const [m, b] of lookBtns) {
        const on = this.lookMode === m;
        b.classList.toggle("on", on);
        b.setAttribute("aria-pressed", String(on));
      }
      stageWrap.classList.toggle("film", this.lookMode === "film");
    };
    const setLookMode = (mode: LookMode): void => {
      if (this.lookMode === mode) return;
      this.lookMode = mode;
      syncLooks();
      this.updateMaterials();
      if (this.apart) this.splitRenderThumbs?.();
    };
    this.setLookModeFn = setLookMode;
    const lookSeg = createEl("div", "sp-tool-seg");
    lookSeg.setAttribute("role", "group");
    lookSeg.setAttribute("aria-label", this.tr("vm.title"));
    for (const [mode, iconPath, key] of lookSpecs) {
      const b = mkBtn("sp-tool-btn", iconPath, this.tr(key), () => setLookMode(mode));
      lookBtns.push([mode, b]);
      lookSeg.append(b);
    }
    syncLooks();
    const btnZoomOut = mkBtn("sp-tool-btn", ICON.zoomOut, this.tr("zoom.out"), () => {
      this.zoom(1.2);
    });
    const btnZoomIn = mkBtn("sp-tool-btn", ICON.zoomIn, this.tr("zoom.in"), () => {
      this.zoom(1 / 1.2);
    });
    const resetView = (): void => {
      if (this.apart) {
        this.resetApartView(true);
        return;
      }
      this.setAutoRotate(false);
      if (this.inBody) {
        this.targetYaw = shortestYaw(this.yaw, 0);
        this.targetPitch = 0.08;
        this.targetLook.set(0, 0, 0);
        this.targetDist = this.bodyFrameDist;
        return;
      }
      this.targetYaw = shortestYaw(this.yaw, 0.4);
      this.targetPitch = 0.16;
      this.tree?.reset();
      this.lookAt(null);
    };
    this.resetViewFn = resetView;
    const btnReset = mkBtn("sp-tool-btn", ICON.reset, this.tr("tool.reset"), resetView);
    toolsBar.append(btnAuto, mkSep(), lookSeg, mkSep(), btnZoomOut, btnZoomIn, btnReset);
    const whole: Part = { ci: own, cat: "cat" in layer.label ? layer.label.cat : null, els: layer.els };
    const subPlan = this.subPlanFor(atlas, whole, plan);
    let btnApart: HTMLButtonElement | null = null;
    const setApart = (on: boolean): void => {
      if (!subPlan || this.apart === on) return;
      this.apart = on;
      clearTimeout(this.apartTimer);
      btnApart?.classList.toggle("on", on);
      btnApart?.setAttribute("aria-pressed", String(on));
      if (btnApart) {
        const lbl = this.tr(on ? "split.join" : "split.open");
        btnApart.title = lbl;
        btnApart.setAttribute("aria-label", lbl);
      }
      if (on) {
        this.hideHoverTip();
        if (this.inBody) {
          this.inBody = false;
          btnBody.classList.remove("on");
          btnBody.setAttribute("aria-pressed", "false");
          if (this.bodyGroup) this.bodyGroup.visible = false;
        }
        if (!this.splitStageEl) this.buildSplitStage(stageWrap, subPlan, atlas);
        this.resetApartView(false);
        const wrap = this.splitStageEl!;
        wrap.hidden = false;
        wrap.classList.remove("leaving", "shown");
        wrap.classList.add("entering");
        stageWrap.classList.add("is-apart");
        viewsBar.hidden = true;
        hint.hidden = true;
        this.splitRenderThumbs?.();
        // Position each card's origin at the stage centre, then animate outward smoothly.
        const sbox = wrap.getBoundingClientRect();
        const cx = sbox.left + sbox.width / 2;
        const cy = sbox.top + sbox.height / 2;
        wrap.querySelectorAll<HTMLElement>(".sp-split-card").forEach((c, i) => {
          const r = c.getBoundingClientRect();
          c.style.setProperty("--dx", `${(cx - (r.left + r.width / 2)).toFixed(1)}px`);
          c.style.setProperty("--dy", `${(cy - (r.top + r.height / 2)).toFixed(1)}px`);
          c.style.setProperty("--i", String(i));
        });
        void wrap.offsetWidth;
        wrap.classList.remove("entering");
        wrap.classList.add("shown");
        requestAnimationFrame(() => this.apartRedrawFlows?.());
      } else {
        this.apartCloseEditor?.();
        const wrap = this.splitStageEl;
        stageWrap.classList.remove("is-apart");
        viewsBar.hidden = false;
        hint.hidden = false;
        this.apartIndex = -1;
        this.lit = this.chosen && !this.chosen.whole ? new Set(this.chosen.part.els) : null;
        this.updateMaterials();
        if (wrap) {
          wrap.classList.remove("shown", "entering");
          wrap.classList.add("leaving");
          this.apartTimer = window.setTimeout(() => {
            if (!this.apart && this.splitStageEl === wrap) {
              wrap.hidden = true;
              wrap.classList.remove("leaving");
            }
          }, 230);
        }
      }
    };

    const btnBody = mkBtn("sp-tool-btn", ICON.body, this.tr("body.see"), () => {
      if (this.apart) setApart(false);
      this.inBody = !this.inBody;
      btnBody.classList.toggle("on", this.inBody);
      btnBody.setAttribute("aria-pressed", String(this.inBody));
      if (this.inBody) {
        this.ensureBody?.();
        if (this.bodyGroup) this.bodyGroup.visible = true;
        this.updateMaterials();
        this.targetYaw = shortestYaw(this.yaw, 0);
        this.targetPitch = 0.08;
        this.targetLook.set(0, 0, 0);
        this.targetDist = this.bodyFrameDist;
      } else {
        if (this.bodyGroup) this.bodyGroup.visible = false;
        this.lookAt(this.chosen && !this.chosen.whole ? this.chosen.part.els : null);
      }
    });
    btnBody.classList.toggle("on", this.inBody);
    btnBody.setAttribute("aria-pressed", String(this.inBody));
    toolsBar.append(mkSep(), btnBody);
    if (subPlan) {
      btnApart = mkBtn("sp-tool-btn", ICON.apart, this.tr("split.open"), () => setApart(!this.apart));
      btnApart.setAttribute("aria-pressed", "false");
      toolsBar.append(btnApart);
    }
    const { onOpenFull } = this.cb;
    if (onOpenFull) {
      const btnFull = mkBtn("sp-tool-btn", ICON.expand, this.tr("split.popupFullView"), () => {
        const idx = this.currentIndex;
        this.close();
        onOpenFull(idx);
      });
      toolsBar.append(btnFull);
    }
    stageWrap.append(canvas, viewsBar, hint, hoverTip, toolsBar);

    // Right: tabs for info, place in body, constituent parts (with live search), and notes
    const info = createEl("div", "split-popup-info");
    const fmtNum = (val: number): string => val.toLocaleString(locale === "vi" ? "vi-VN" : "en-US");
    const nameOfPart = (p: Part): string => (p.ci >= 0 ? this.cb.nameOf(p.ci) : p === whole ? layerName : this.cb.panels.catName(p.cat ?? ""));
    const tree = new PartTree(
      atlas,
      whole,
      {
        nameOf: nameOfPart,
        otherOf: (p) => (p.ci >= 0 ? this.cb.panels.otherName(p.ci) : ""),
        countTitle: (k) => this.tr("tree.parts", { n: fmtNum(k) }),
        foundText: (total, topCount, max) =>
          !total
            ? this.tr("search.none")
            : topCount > max
              ? this.tr("search.foundMost", { n: fmtNum(total), m: fmtNum(max) })
              : this.tr("search.found", { n: fmtNum(total) }),
        label: this.tr("split.popupParts"),
      },
      (part, all) => {
        this.chosen = { part, whole: all };
        this.lit = all ? null : new Set(part.els);
        this.updateMaterials();
        if (!this.keepCameraOnPick) this.lookAt(all ? null : part.els);
        this.showPart?.();
        if (!all && part.ci >= 0) this.cb.onSelectConcept(part.ci);
      },
    );
    this.tree = tree;
    this.chosen = { part: whole, whole: true };

    const tabs = createEl("div", "sp-tabs");
    tabs.setAttribute("role", "tablist");
    const pane = createEl("div", "sp-pane");
    pane.setAttribute("role", "tabpanel");
    pane.id = "spPane";

    const parts = createEl("section", "sp-sec sp-parts");
    const searchWrap = createEl("div", "sp-parts-head");
    const searchField = createEl("div", "sp-parts-search");
    const searchIcon = createEl("span", "search-ic");
    searchIcon.innerHTML = svg(ICON.search);
    searchIcon.setAttribute("aria-hidden", "true");
    const searchInput = createEl("input") as HTMLInputElement;
    searchInput.type = "search";
    searchInput.autocomplete = "off";
    searchInput.spellcheck = false;
    searchInput.placeholder = this.tr("search.placeholder");
    searchInput.setAttribute("aria-label", this.tr("search.placeholder"));
    const searchClear = createEl("button", "search-clear") as HTMLButtonElement;
    searchClear.type = "button";
    searchClear.hidden = true;
    searchClear.innerHTML = svg(ICON.close);
    searchClear.title = this.tr("search.clear");
    searchClear.setAttribute("aria-label", this.tr("search.clear"));
    searchField.append(searchIcon, searchInput, searchClear);
    searchWrap.append(searchField);

    const syncPartsSearch = (): void => {
      clearTimeout(this.partsSearchTimer);
      this.partsSearchTimer = 0;
      searchClear.hidden = !searchInput.value;
      tree.filter(searchInput.value);
    };
    const clearSearch = (focusInput = false): boolean => {
      if (!searchInput.value && !tree.hasQuery) return false;
      searchInput.value = "";
      syncPartsSearch();
      if (focusInput) searchInput.focus({ preventScroll: true });
      return true;
    };
    this.clearPartsSearch = () => clearSearch(false);

    searchInput.addEventListener("input", () => {
      searchClear.hidden = !searchInput.value;
      clearTimeout(this.partsSearchTimer);
      this.partsSearchTimer = window.setTimeout(syncPartsSearch, searchInput.value ? 70 : 0);
    });
    searchClear.addEventListener("click", () => clearSearch(true));
    searchInput.addEventListener("keydown", (e) => {
      if (e.isComposing) return;
      if (e.key === "ArrowDown") {
        e.preventDefault();
        syncPartsSearch();
        tree.enterFromSearch();
      } else if (e.key === "Enter") {
        e.preventDefault();
        syncPartsSearch();
        tree.selectBest();
      } else if (e.key === "Escape") {
        if (clearSearch(false)) {
          e.preventDefault();
          e.stopPropagation();
        }
      }
    });

    const partsScroll = createEl("div", "sp-parts-scroll");
    partsScroll.append(tree.foundNote, tree.node);
    parts.append(searchWrap, partsScroll);
    const about = createEl("div", "sp-about-box");
    const commentsBox = createEl("section", "comments-panel sp-comments");
    commentsBox.hidden = true;
    pane.append(parts, about, commentsBox);

    if (tree.empty && this.tab === "parts") this.tab = "info";
    if (!this.cb.panels.comments && this.tab === "comments") this.tab = "info";

    this.showPart = () => {
      const { part, whole: all } = this.chosen!;
      const name = nameOfPart(part);
      const isParts = this.tab === "parts" && !tree.empty;
      const isComments = this.tab === "comments" && Boolean(this.cb.panels.comments);
      parts.hidden = !isParts;
      about.hidden = isParts || isComments;
      commentsBox.hidden = !isComments;
      pane.classList.toggle("place", this.tab === "place");
      pane.classList.toggle("parts", isParts);
      pane.classList.toggle("comments", isComments);
      if (isComments) {
        this.cb.panels.comments?.(commentsBox, name);
        return;
      }
      this.cb.panels.comments?.(null);
      if (isParts) return;
      const kids: HTMLElement[] = [];
      const fallbackCi = part.ci >= 0 ? part.ci : contextCi;
      if (this.tab === "place") kids.push(this.cb.panels.place(part, name, fallbackCi));
      else {
        kids.push(
          this.cb.panels.info(
            part,
            name,
            {
              light: (els) => {
                if (els && this.currentPlan && this.currentPlan.layers.length > 1) {
                  const entrySet = new Set(this.entries.map((x) => x.elIndex));
                  if (!els.some((e) => entrySet.has(e))) {
                    const targetIdx = this.currentPlan.layers.findIndex((l) => l.els.length === els.length && l.els[0] === els[0]);
                    if (targetIdx >= 0 && targetIdx !== this.currentIndex) {
                      this.switchTo(targetIdx);
                      return;
                    }
                  }
                }
                this.lit = els ? new Set(els) : this.chosen!.whole ? null : new Set(this.chosen!.part.els);
                this.updateMaterials();
                this.lookAt(els ?? (this.chosen!.whole ? null : this.chosen!.part.els));
              },
              goTo: (ci) => (tree.holds(ci) ? () => tree.goTo(ci) : null),
            },
            fallbackCi,
          ),
        );
        if (all) kids.unshift(...this.layerNotes(plan, layer, locale));
      }
      about.replaceChildren(...kids);
      pane.scrollTop = 0;
    };
    const ids: [TabId, string, AtlasKey][] = [
      ["info", ICON.info, "board.about"],
      ["place", ICON.body, "body.where"],
      ...(!tree.empty ? ([["parts", ICON.parts, "split.popupParts"]] as [TabId, string, AtlasKey][]) : []),
      ...(this.cb.panels.comments ? ([["comments", ICON.comment, "comments.addForLayer"]] as [TabId, string, AtlasKey][]) : []),
    ];
    const buttons = ids.map(([id, iconPath, key]) => {
      const b = createEl("button", "sp-tab");
      b.type = "button";
      b.innerHTML = `${svg(iconPath)}<span>${this.tr(key)}</span>`;
      b.setAttribute("role", "tab");
      b.setAttribute("aria-controls", pane.id);
      b.addEventListener("click", () => {
        b.scrollIntoView({ block: "nearest", inline: "nearest", behavior: "smooth" });
        if (this.tab === id) return;
        this.tab = id;
        syncTabs();
        this.showPart?.();
        pane.scrollTop = 0;
      });
      return b;
    });
    const syncTabs = (): void =>
      buttons.forEach((b, i) => {
        const on = ids[i][0] === this.tab;
        b.classList.toggle("on", on);
        b.setAttribute("aria-selected", String(on));
        b.tabIndex = on ? 0 : -1;
      });
    tabs.addEventListener("keydown", (e) => {
      if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
      e.preventDefault();
      const i = ids.findIndex(([id]) => id === this.tab);
      const step = e.key === "ArrowRight" ? 1 : -1;
      const next = buttons[(i + step + buttons.length) % buttons.length];
      next.click();
      next.focus();
    });
    syncTabs();
    tabs.append(...buttons);
    if (!this.cb.panels.comments) {
      const btnComment = createEl("button", "sp-tab");
      btnComment.type = "button";
      btnComment.innerHTML = `${svg(ICON.comment)}<span>${this.tr("comments.addForLayer")}</span>`;
      btnComment.addEventListener("click", () => {
        const idx = this.currentIndex;
        this.close();
        this.cb.onComment(idx, layerName);
      });
      tabs.append(btnComment);
    }
    info.append(tabs, pane);
    this.bindTabsDragScroll(tabs);

    const resizer = createEl("div", "sp-resizer");
    resizer.setAttribute("role", "separator");
    resizer.setAttribute("aria-orientation", "vertical");
    resizer.tabIndex = 0;
    const resizeHint = this.tr("insp.resize");
    resizer.title = resizeHint;
    resizer.setAttribute("aria-label", resizeHint);
    const grip = createEl("span", "resizer-grip");
    grip.setAttribute("aria-hidden", "true");
    grip.innerHTML = '<svg viewBox="0 0 16 24" aria-hidden="true"><path d="M8 5.5v13M4.8 9.2L2 12l2.8 2.8M11.2 9.2L14 12l-2.8 2.8"/></svg>';
    resizer.append(grip);

    body.append(stageWrap, resizer, info);
    modal.append(head, body);
    this.backdrop.append(modal);
    this.bindBodyResizer(body, info, resizer, modal);

    this.initViewer(canvas, stageWrap, plan, layer, atlas, this.currentGeom);
    if (this.inBody) {
      this.ensureBody?.();
      if (this.bodyGroup) this.bodyGroup.visible = true;
      this.updateMaterials();
      this.yaw = this.targetYaw = 0;
      this.pitch = this.targetPitch = 0.08;
      this.look.set(0, 0, 0);
      this.targetLook.set(0, 0, 0);
      this.dist = this.targetDist = this.bodyFrameDist;
    }
    this.showPart();
  }

  /** Enable click-and-drag and mouse-wheel horizontal scrolling on the popup tab bar without a visible scrollbar. */
  private bindTabsDragScroll(tabs: HTMLElement): void {
    let drag: { id: number; startX: number; scroll0: number; moved: boolean } | null = null;
    let suppressClick = false;

    tabs.addEventListener("pointerdown", (e) => {
      if (e.button !== 0 || e.pointerType === "touch") return;
      if (tabs.scrollWidth <= tabs.clientWidth + 1) return;
      drag = { id: e.pointerId, startX: e.clientX, scroll0: tabs.scrollLeft, moved: false };
    });

    tabs.addEventListener("pointermove", (e) => {
      if (!drag || e.pointerId !== drag.id) return;
      const dx = e.clientX - drag.startX;
      if (!drag.moved) {
        if (Math.abs(dx) < 4) return;
        drag.moved = true;
        tabs.classList.add("dragging");
        try {
          tabs.setPointerCapture(e.pointerId);
        } catch {
          /* ignore */
        }
      }
      tabs.scrollLeft = drag.scroll0 - dx;
    });

    const end = (e: PointerEvent): void => {
      if (!drag || e.pointerId !== drag.id) return;
      const wasMoved = drag.moved;
      drag = null;
      tabs.classList.remove("dragging");
      if (wasMoved) {
        suppressClick = true;
        window.setTimeout(() => {
          suppressClick = false;
        }, 0);
      }
    };
    tabs.addEventListener("pointerup", end);
    tabs.addEventListener("pointercancel", end);
    tabs.addEventListener(
      "click",
      (e) => {
        if (!suppressClick) return;
        suppressClick = false;
        e.preventDefault();
        e.stopPropagation();
      },
      true,
    );

    tabs.addEventListener(
      "wheel",
      (e) => {
        if (tabs.scrollWidth <= tabs.clientWidth + 1) return;
        const delta = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY;
        if (Math.abs(delta) < 0.5) return;
        e.preventDefault();
        tabs.scrollLeft += delta;
      },
      { passive: false },
    );
  }

  /** Enable dragging the divider between the 3D stage and info panel to resize both sides freely. */
  private bindBodyResizer(body: HTMLElement, info: HTMLElement, handle: HTMLElement, modal: HTMLElement): void {
    const bounds = (): { total: number; min: number; max: number } => {
      const total = body.getBoundingClientRect().width;
      const max = Math.max(MIN_INFO_W, Math.round(total - MIN_STAGE_W));
      return { total, min: MIN_INFO_W, max };
    };
    const saveRatio = (ratio: number | null): void => {
      this.infoWidthRatio = ratio;
      try {
        if (ratio === null) localStorage.removeItem(POPUP_SPLIT_KEY);
        else localStorage.setItem(POPUP_SPLIT_KEY, ratio.toFixed(4));
      } catch {
        /* ignore storage errors */
      }
    };
    const applyWidth = (px: number | null, persist = true): void => {
      if (px === null) {
        body.style.removeProperty("--sp-info-w");
        handle.removeAttribute("aria-valuenow");
        if (persist) saveRatio(null);
        return;
      }
      const { total, min, max } = bounds();
      if (total <= 0) return;
      const clamped = Math.round(Math.max(min, Math.min(max, px)));
      body.style.setProperty("--sp-info-w", `${clamped}px`);
      handle.setAttribute("aria-valuenow", String(clamped));
      handle.setAttribute("aria-valuemin", String(min));
      handle.setAttribute("aria-valuemax", String(max));
      if (persist) saveRatio(clamped / total);
    };
    const syncSaved = (): void => {
      if (this.infoWidthRatio === null) return;
      const { total } = bounds();
      if (total > MIN_STAGE_W + MIN_INFO_W) applyWidth(total * this.infoWidthRatio, false);
    };
    requestAnimationFrame(syncSaved);
    this.bodyResizeObs?.disconnect();
    this.bodyResizeObs = new ResizeObserver(() => {
      if (!drag) syncSaved();
    });
    this.bodyResizeObs.observe(body);

    let drag: { x: number; w: number } | null = null;
    handle.addEventListener("pointerdown", (e) => {
      if (e.button !== 0) return;
      e.preventDefault();
      e.stopPropagation();
      handle.setPointerCapture(e.pointerId);
      drag = { x: e.clientX, w: info.getBoundingClientRect().width };
      handle.classList.add("active");
      modal.classList.add("resizing");
    });
    handle.addEventListener("pointermove", (e) => {
      if (!drag) return;
      // Dragging left widens the right info panel; dragging right widens the 3D stage.
      applyWidth(drag.w - (e.clientX - drag.x), false);
    });
    const end = (): void => {
      if (!drag) return;
      drag = null;
      handle.classList.remove("active");
      modal.classList.remove("resizing");
      applyWidth(info.getBoundingClientRect().width, true);
    };
    handle.addEventListener("pointerup", end);
    handle.addEventListener("pointercancel", end);
    handle.addEventListener("dblclick", () => applyWidth(null, true));
    handle.addEventListener("keydown", (e) => {
      const step = e.shiftKey ? 60 : 24;
      const w = info.getBoundingClientRect().width;
      const { min, max } = bounds();
      if (e.key === "ArrowLeft") applyWidth(w + step, true);
      else if (e.key === "ArrowRight") applyWidth(w - step, true);
      else if (e.key === "Home") applyWidth(min, true);
      else if (e.key === "End") applyWidth(max, true);
      else if (e.key === "Enter" || e.key === "0") applyWidth(null, true);
      else return;
      e.preventDefault();
      e.stopPropagation();
    });
  }

  /** What is written for a layer of a structure taken apart: its note, and how it works with the others. */
  private layerNotes(plan: Plan, layer: PlanLayer, locale: Locale): HTMLElement[] {
    const out: HTMLElement[] = [];
    if (layer.note) {
      const sec = createEl("section", "sp-sec");
      sec.append(createEl("h3", "", this.tr("split.popupNotes")), createEl("p", "sp-note-text", layer.note[locale]));
      out.push(sec);
    }
    const flows = this.currentLinks.filter((l) => l.from === this.currentIndex || l.to === this.currentIndex);
    if (flows.length) {
      const sec = createEl("section", "sp-sec");
      sec.append(createEl("h3", "", this.tr("split.links")));
      const ul = createEl("ul", "split-links");
      for (const fl of flows) {
        const li = createEl("li");
        li.style.setProperty("--k", this.cb.linkColor(fl.kind));
        li.append(createEl("b", "", `${this.cb.nameOfLayer(plan.layers[fl.from])} → ${this.cb.nameOfLayer(plan.layers[fl.to])}`), createEl("span", "d", fl.text[locale]));
        ul.append(li);
      }
      sec.append(ul);
      out.push(sec);
    }
    return out;
  }

  private distBounds(): [number, number] {
    const minD = Math.max(0.08, this.home * 0.03);
    const maxD = this.inBody ? this.bodyMaxDist : this.home * 6;
    return [minD, maxD];
  }

  private cameraSnapshot(useTarget: boolean): Camera {
    const t = useTarget ? this.targetLook : this.look;
    return {
      yaw: useTarget ? this.targetYaw : this.yaw,
      pitch: useTarget ? this.targetPitch : this.pitch,
      dist: useTarget ? this.targetDist : this.dist,
      target: [t.x, t.y, t.z],
      fov: THREE.MathUtils.degToRad(this.camera?.fov ?? 32),
    };
  }

  private snapTargetsToCurrent(): void {
    this.targetYaw = this.yaw;
    this.targetPitch = this.pitch;
    this.targetDist = this.dist;
    this.targetLook.copy(this.look);
  }

  private applyApartTransform(animate = false): void {
    if (!this.apartPanEl) return;
    this.apartPanEl.classList.toggle("smooth", animate);
    const { tx, ty, zoom } = this.apartView;
    this.apartPanEl.style.transform = `translate(${tx.toFixed(2)}px, ${ty.toFixed(2)}px) scale(${zoom.toFixed(4)})`;
  }

  private resetApartView(animate: boolean): void {
    this.apartCloseEditor?.();
    this.apartView = { tx: 0, ty: 0, zoom: 1 };
    for (const c of this.apartCardOffsets) {
      c.x = 0;
      c.y = 0;
      c.el.style.setProperty("--ox", "0px");
      c.el.style.setProperty("--oy", "0px");
    }
    this.applyApartTransform(animate);
    this.apartRedrawFlows?.();
  }

  private zoom(k: number): void {
    if (this.apart) {
      this.apartView = zoomApartViewAt(this.apartView, 1 / k, 0, 0);
      this.applyApartTransform(true);
      return;
    }
    const [minD, maxD] = this.distBounds();
    this.targetDist = Math.max(minD, Math.min(maxD, this.targetDist * k));
  }

  private zoomAtClient(factor: number, clientX: number, clientY: number, immediate = false): void {
    if (!this.camera || !this.stageWrapEl) return;
    const rect = this.stageWrapEl.getBoundingClientRect();
    const ox = clientX - rect.left - rect.width / 2;
    const oy = clientY - rect.top - rect.height / 2;
    const [minD, maxD] = this.distBounds();
    if (immediate) {
      const next = zoomPopupCameraAt(this.cameraSnapshot(false), factor, ox, oy, Math.max(1, rect.height), minD, maxD);
      this.dist = this.targetDist = next.dist;
      this.look.set(next.target[0], next.target[1], next.target[2]);
      this.targetLook.copy(this.look);
      return;
    }
    if (Math.abs(this.yaw - this.targetYaw) > 1e-4 || Math.abs(this.pitch - this.targetPitch) > 1e-4) {
      this.targetYaw = this.yaw;
      this.targetPitch = this.pitch;
    }
    const next = zoomPopupCameraAt(this.cameraSnapshot(true), factor, ox, oy, Math.max(1, rect.height), minD, maxD);
    this.targetDist = next.dist;
    this.targetLook.set(next.target[0], next.target[1], next.target[2]);
  }

  private panByPx(dx: number, dy: number, immediate = true): void {
    if (!this.camera || !this.stageWrapEl) return;
    const h = Math.max(1, this.stageWrapEl.clientHeight);
    const base = this.cameraSnapshot(!immediate);
    const next = panPopupCamera(base, dx, dy, h);
    const ddx = next[0] - base.target[0];
    const ddy = next[1] - base.target[1];
    const ddz = next[2] - base.target[2];
    if (immediate) {
      this.look.x += ddx;
      this.look.y += ddy;
      this.look.z += ddz;
      this.targetLook.x += ddx;
      this.targetLook.y += ddy;
      this.targetLook.z += ddz;
    } else {
      this.targetLook.set(next[0], next[1], next[2]);
    }
  }

  private fitCurrentView(): void {
    this.targetLook.set(0, 0, 0);
    this.targetDist = this.inBody ? this.bodyFrameDist : this.home;
  }

  /** Go up to these meshes, or back to where the whole is seen. */
  private lookAt(els: readonly number[] | null): void {
    const p = els && this.placeOf?.(els);
    if (p) this.targetLook.copy(p.at);
    else this.targetLook.set(0, 0, 0);
    this.targetDist = p ? Math.max(this.home * 0.16, Math.min(this.home, this.home * p.size * 1.7)) : this.home;
  }

  private enableHeaderDrag(head: HTMLElement, modal: HTMLElement): void {
    let drag: { x: number; y: number; tx: number; ty: number } | null = null;
    let offset = { x: 0, y: 0 };
    head.addEventListener("pointerdown", (e) => {
      if ((e.target as HTMLElement).closest("button")) return;
      head.setPointerCapture(e.pointerId);
      drag = { x: e.clientX, y: e.clientY, tx: offset.x, ty: offset.y };
    });
    head.addEventListener("pointermove", (e) => {
      if (!drag) return;
      offset = { x: drag.tx + (e.clientX - drag.x), y: drag.ty + (e.clientY - drag.y) };
      modal.style.transform = `translate(${offset.x}px, ${offset.y}px)`;
    });
    const end = (): void => {
      drag = null;
    };
    head.addEventListener("pointerup", end);
    head.addEventListener("pointercancel", end);
  }

  private initViewer(
    canvas: HTMLCanvasElement,
    container: HTMLElement,
    plan: Plan,
    layer: PlanLayer,
    atlas: Atlas,
    geometry: AtlasGeometry,
  ): void {
    const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: "high-performance" });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer = renderer;

    const scene = new THREE.Scene();
    this.scene = scene;

    const camera = new THREE.PerspectiveCamera(32, 1, 0.05, 40);
    this.camera = camera;

    // Clean 3-point Apple studio lighting
    scene.add(new THREE.HemisphereLight(0xf6f9ff, 0x8a95a6, 0.95));
    const key = new THREE.DirectionalLight(0xffffff, 1.15);
    key.position.set(2.5, 3.2, 4.0);
    scene.add(key);
    const fill = new THREE.DirectionalLight(0xdbeafe, 0.48);
    fill.position.set(-3.2, 1.0, 2.0);
    scene.add(fill);
    const rim = new THREE.DirectionalLight(0xffffff, 0.45);
    rim.position.set(0, 2.0, -3.5);
    scene.add(rim);

    const group = new THREE.Group();
    scene.add(group);

    const bbox = atlas.bbox(layer.els);
    const center: [number, number, number] = bbox
      ? [(bbox[0] + bbox[3]) / 2, (bbox[1] + bbox[4]) / 2, (bbox[2] + bbox[5]) / 2]
      : [0, 0, 0];
    const maxExtent = bbox ? Math.max(bbox[3] - bbox[0], bbox[4] - bbox[1], bbox[5] - bbox[2], 0.01) : 0.1;
    const normScale = 1.35 / maxExtent;
    group.scale.setScalar(normScale);

    const wholeBbox = atlas.index.bbox;
    const wholeExtent = Math.max(wholeBbox[3] - wholeBbox[0], wholeBbox[4] - wholeBbox[1], wholeBbox[5] - wholeBbox[2], maxExtent);
    const wholeSpan = wholeExtent * normScale;
    camera.far = Math.max(40, wholeSpan * 6);
    camera.updateProjectionMatrix();

    const ownSet = new Set(layer.els);
    this.ensureBody = () => {
      if (this.bodyGroup) return;
      const bg = new THREE.Group();
      const skinEls: number[] = [];
      const boneEls: number[] = [];
      atlas.elements.forEach((e, i) => {
        if (ownSet.has(i)) return;
        if (e.t === "skin") skinEls.push(i);
        else if (e.t === "bone" || e.t === "cartilage") boneEls.push(i);
      });
      const addLayer = (els: number[], color: number, opacity: number, filmGain: number): void => {
        const geo = buildMergedGeometry(atlas, geometry, els, center);
        if (!geo) return;
        const baseColor = new THREE.Color(color);
        const solidMat = new THREE.MeshStandardMaterial({
          color: baseColor.clone(),
          roughness: 0.78,
          metalness: 0.02,
          transparent: true,
          opacity,
          depthWrite: false,
          side: THREE.FrontSide,
        });
        const mesh = new THREE.Mesh(geo, solidMat);
        mesh.renderOrder = -1;
        bg.add(mesh);
        this.bodyMeshes.push({ mesh, baseColor, solidMat, filmGain });
      };
      addLayer(boneEls, 0xb8c4d4, 0.24, 0.35);
      addLayer(skinEls, 0xd9bda1, 0.14, 0.16);
      group.add(bg);
      this.bodyGroup = bg;
    };

    this.entries = [];
    for (const elIndex of layer.els) {
      const m = atlas.elements[elIndex];
      const geo = buildElementGeometry(geometry, m.o, m.n, center);
      geo.computeBoundingSphere();
      const col = plan.colors.get(elIndex) ?? elementColor(atlas, elIndex);
      const baseColor = new THREE.Color(col[0], col[1], col[2]);
      const solidMat = new THREE.MeshStandardMaterial({
        color: baseColor.clone(),
        roughness: 0.44,
        metalness: 0.06,
        side: THREE.DoubleSide,
      });
      const mesh = new THREE.Mesh(geo, solidMat);
      group.add(mesh);
      this.entries.push({ elIndex, mesh, baseColor, solidMat });
    }

    const modelBox = bbox
      ? new THREE.Box3(
          new THREE.Vector3((bbox[0] - center[0]) * normScale, (bbox[1] - center[1]) * normScale, (bbox[2] - center[2]) * normScale),
          new THREE.Vector3((bbox[3] - center[0]) * normScale, (bbox[4] - center[1]) * normScale, (bbox[5] - center[2]) * normScale),
        )
      : new THREE.Box3(new THREE.Vector3(-0.7, -0.7, -0.7), new THREE.Vector3(0.7, 0.7, 0.7));
    const bodyBox = new THREE.Box3(
      new THREE.Vector3((wholeBbox[0] - center[0]) * normScale, (wholeBbox[1] - center[1]) * normScale, (wholeBbox[2] - center[2]) * normScale),
      new THREE.Vector3((wholeBbox[3] - center[0]) * normScale, (wholeBbox[4] - center[1]) * normScale, (wholeBbox[5] - center[2]) * normScale),
    );

    this.yaw = this.targetYaw = 0.4;
    this.pitch = this.targetPitch = 0.16;
    this.look.set(0, 0, 0);
    this.targetLook.set(0, 0, 0);
    this.placeOf = (els) => {
      const b = atlas.bbox(els);
      if (!b) return null;
      const at = new THREE.Vector3((b[0] + b[3]) / 2 - center[0], (b[1] + b[4]) / 2 - center[1], (b[2] + b[5]) / 2 - center[2]).multiplyScalar(normScale);
      return { at, size: Math.max(b[3] - b[0], b[4] - b[1], b[5] - b[2]) / maxExtent };
    };

    // Synchronized with outside stageInput.ts & board/input.ts:
    // - Left-drag on model: axis-locked 3D orbit around grabbed height (unlocks past 36px)
    // - Left-drag on empty space / Middle-drag / Ctrl+drag / Space+drag: pan freely in any direction
    // - Right-drag / Shift+drag: free 2-axis 3D orbit anywhere
    // - Wheel: zoom toward mouse pointer (Ctrl/Cmd+wheel trackpad pinch, Shift+wheel horizontal pan)
    // - Two-finger touch: pan + pinch-zoom at midpoint
    // - Single click: select mesh / clear selection on empty space; double-click/tap: focus mesh / fit view on empty space
    const raycaster = new THREE.Raycaster();
    const layerMeshes = this.entries.map((x) => x.mesh);
    const activeBox = (): THREE.Box3 => (this.inBody && this.bodyGroup?.visible ? bodyBox : modelBox);
    const hitTargets = (clientX: number, clientY: number, includeBody: boolean): THREE.Intersection[] => {
      if (!this.camera) return [];
      const rect = canvas.getBoundingClientRect();
      const ndc = new THREE.Vector2(
        ((clientX - rect.left) / Math.max(1, rect.width)) * 2 - 1,
        -((clientY - rect.top) / Math.max(1, rect.height)) * 2 + 1,
      );
      raycaster.setFromCamera(ndc, this.camera);
      const box = includeBody ? activeBox() : modelBox;
      if (!raycaster.ray.intersectsBox(box)) return [];
      if (layerMeshes.length) {
        const hits = raycaster.intersectObjects(layerMeshes, false);
        if (hits.length) return hits;
      }
      if (includeBody && this.inBody && this.bodyGroup?.visible && this.bodyMeshes.length) {
        return raycaster.intersectObjects(this.bodyMeshes.map((x) => x.mesh), false);
      }
      return [];
    };

    const pivotAt = (clientY: number): [number, number, number] | null => {
      if (!this.camera) return null;
      const box = activeBox();
      const mid = box.getCenter(new THREE.Vector3());
      const proj = mid.clone().project(this.camera);
      if (proj.z > 1) return [mid.x, mid.y, mid.z];
      const rect = canvas.getBoundingClientRect();
      const midScreenY = ((1 - proj.y) * 0.5) * rect.height;
      const upPx = midScreenY - (clientY - rect.top);
      const eye = this.camera.position;
      const { forward } = cameraBasis(this.yaw, this.pitch);
      const depth = Math.max(0.05, (mid.x - eye.x) * forward[0] + (mid.y - eye.y) * forward[1] + (mid.z - eye.z) * forward[2]);
      const worldPerPx = (2 * depth * Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2))) / Math.max(1, rect.height);
      const y = Math.max(box.min.y, Math.min(box.max.y, mid.y + (upPx * worldPerPx) / Math.max(0.3, Math.cos(this.pitch))));
      return [mid.x, y, mid.z];
    };

    const pointers = new Map<number, { x: number; y: number }>();
    const pinchState = (): { dist: number; mx: number; my: number } => {
      const [a, b] = [...pointers.values()];
      return { dist: Math.hypot(a.x - b.x, a.y - b.y), mx: (a.x + b.x) / 2, my: (a.y + b.y) / 2 };
    };
    let pinch: { dist: number; mx: number; my: number } | null = null;
    let drag: {
      x: number;
      y: number;
      moved: boolean;
      mode: "orbit" | "pan";
      tilt: boolean;
      btn: number;
      axis: DragAxis;
      sumX: number;
      sumY: number;
      about: [number, number, number] | null;
    } | null = null;
    let lastClick = { t: 0, x: 0, y: 0, elIndex: -2 };
    let hoverAt = { x: 0, y: 0 };

    canvas.addEventListener("contextmenu", (e) => e.preventDefault());
    canvas.addEventListener("pointerdown", (e) => {
      if (e.button !== 0 && e.button !== 1 && e.button !== 2) return;
      if (e.button === 1) e.preventDefault();
      canvas.setPointerCapture(e.pointerId);
      pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      this.hideHoverTip();
      if (pointers.size === 2) {
        this.snapTargetsToCurrent();
        pinch = pinchState();
        if (drag) drag.moved = true;
        return;
      }
      if (pointers.size > 2) return;
      const forcePan = e.button === 1 || (e.button === 0 && (this.spacePan || e.ctrlKey || e.metaKey));
      const forceOrbit = e.button === 2 || (e.button === 0 && e.shiftKey);
      const onModel = !forcePan && !forceOrbit && hitTargets(e.clientX, e.clientY, true).length > 0;
      const mode: "orbit" | "pan" = forcePan ? "pan" : forceOrbit || onModel ? "orbit" : "pan";
      drag = {
        x: e.clientX,
        y: e.clientY,
        moved: false,
        mode,
        tilt: forceOrbit,
        btn: e.button,
        axis: null,
        sumX: 0,
        sumY: 0,
        about: onModel ? pivotAt(e.clientY) : null,
      };
    });

    canvas.addEventListener("pointermove", (e) => {
      if (pointers.has(e.pointerId)) pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (pinch && pointers.size >= 2) {
        const cur = pinchState();
        this.panByPx(cur.mx - pinch.mx, cur.my - pinch.my, true);
        if (cur.dist > 0 && pinch.dist > 0) this.zoomAtClient(pinch.dist / cur.dist, cur.mx, cur.my, true);
        pinch = cur;
        return;
      }
      if (drag) {
        const dx = e.clientX - drag.x;
        const dy = e.clientY - drag.y;
        const slop = e.pointerType === "touch" ? 8 : 3;
        if (!drag.moved) {
          if (Math.hypot(dx, dy) < slop) return;
          drag.moved = true;
          this.snapTargetsToCurrent();
          if (drag.mode === "orbit") this.setAutoRotate(false);
          canvas.classList.add("dragging");
          canvas.style.cursor = drag.mode === "orbit" ? TURN_CURSOR : "";
        }
        drag.x = e.clientX;
        drag.y = e.clientY;
        if (drag.mode === "pan") {
          this.panByPx(dx, dy, true);
        } else {
          const step = drag.tilt ? { dx, dy } : filterAxisDrag(drag, dx, dy);
          const next = orbitPopupCamera(this.cameraSnapshot(false), step.dx, step.dy, drag.about);
          this.yaw = this.targetYaw = next.yaw;
          this.pitch = this.targetPitch = next.pitch;
          this.look.set(next.target[0], next.target[1], next.target[2]);
          this.targetLook.copy(this.look);
        }
        return;
      }
      if (e.pointerType === "touch" || this.apart) return;
      hoverAt = { x: e.clientX, y: e.clientY };
      clearTimeout(this.hoverTimer);
      const delay = this.entries.length > 400 ? 140 : 60;
      this.hoverTimer = window.setTimeout(() => {
        this.hoverTimer = 0;
        if (drag || pointers.size > 0 || this.apart || !this.camera) return;
        if (this.spacePan) {
          canvas.style.cursor = "";
          if (this.hoverTipEl) this.hoverTipEl.hidden = true;
          return;
        }
        const hits = hitTargets(hoverAt.x, hoverAt.y, false);
        const entry = hits.length ? this.entries.find((x) => x.mesh === hits[0].object) : undefined;
        if (entry) {
          canvas.style.cursor = TURN_CURSOR;
          if (this.hoverTipEl) {
            const ci = atlas.conceptOf(entry.elIndex);
            const primary = this.cb.nameOf(ci);
            const other = this.cb.panels.otherName(ci);
            this.hoverTipEl.textContent = other && other !== primary ? `${primary} (${other})` : primary;
            const rect = container.getBoundingClientRect();
            const lx = Math.min(Math.max(8, hoverAt.x - rect.left), Math.max(8, rect.width - 180));
            const ly = Math.min(Math.max(8, hoverAt.y - rect.top), Math.max(8, rect.height - 44));
            this.hoverTipEl.style.left = `${lx}px`;
            this.hoverTipEl.style.top = `${ly}px`;
            this.hoverTipEl.hidden = false;
          }
        } else {
          canvas.style.cursor = "";
          if (this.hoverTipEl) this.hoverTipEl.hidden = true;
        }
      }, delay);
    });

    canvas.addEventListener("pointerleave", () => {
      this.hideHoverTip();
      if (!drag) canvas.style.cursor = "";
    });

    const endPointer = (e: PointerEvent): void => {
      pointers.delete(e.pointerId);
      if (pointers.size < 2) pinch = null;
      if (pointers.size > 0) return;
      canvas.classList.remove("dragging");
      canvas.style.cursor = "";
      if (!drag) return;
      const wasClick = e.type === "pointerup" && !drag.moved && drag.btn === 0 && !this.spacePan;
      drag = null;
      if (!wasClick || !this.camera) return;
      const hits = hitTargets(e.clientX, e.clientY, false);
      const entry = hits.length ? this.entries.find((x) => x.mesh === hits[0].object) : undefined;
      const elIndex = entry ? entry.elIndex : -1;
      const now = performance.now();
      const slop = e.pointerType === "touch" ? 30 : 12;
      const isDbl =
        now - lastClick.t < 340 &&
        Math.hypot(e.clientX - lastClick.x, e.clientY - lastClick.y) < slop &&
        lastClick.elIndex === elIndex;
      lastClick = isDbl ? { t: 0, x: 0, y: 0, elIndex: -2 } : { t: now, x: e.clientX, y: e.clientY, elIndex };
      if (isDbl) {
        if (entry) {
          if (!this.chosen || this.chosen.whole || !this.chosen.part.els.includes(entry.elIndex)) {
            this.tree?.pickMesh(entry.elIndex);
          }
          this.lookAt(this.chosen && !this.chosen.whole ? this.chosen.part.els : [entry.elIndex]);
        } else {
          this.fitCurrentView();
        }
        return;
      }
      if (entry) {
        this.tree?.pickMesh(entry.elIndex);
      } else if ((this.chosen && !this.chosen.whole) || this.lit !== null) {
        this.keepCameraOnPick = true;
        try {
          if (this.chosen && !this.chosen.whole) this.tree?.reset();
          else {
            this.lit = null;
            this.updateMaterials();
          }
        } finally {
          this.keepCameraOnPick = false;
        }
      }
    };
    canvas.addEventListener("pointerup", endPointer);
    canvas.addEventListener("pointercancel", endPointer);
    canvas.addEventListener(
      "wheel",
      (e) => {
        e.preventDefault();
        this.hideHoverTip();
        const action = resolvePopupWheel(e);
        if (action.kind === "pan") {
          this.panByPx(action.dx, action.dy, false);
        } else {
          this.zoomAtClient(action.factor, e.clientX, e.clientY, false);
        }
      },
      { passive: false },
    );

    const resize = (): void => {
      const w = Math.max(1, container.clientWidth);
      const h = Math.max(1, container.clientHeight);
      renderer.setSize(w, h, false);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      const was = this.home;
      this.home = 3 / Math.min(1, camera.aspect);
      const wholeDist = this.home * (wholeExtent / maxExtent) * 0.95;
      this.bodyFrameDist = Math.min(wholeDist, this.home * 2.8);
      this.bodyMaxDist = Math.max(this.home * 6, wholeDist * 1.6);
      if (this.targetDist === was) this.targetDist = this.home;
      if (this.apart) this.apartRedrawFlows?.();
    };
    resize();
    this.dist = this.targetDist = this.home;
    this.resizeObs = new ResizeObserver(resize);
    this.resizeObs.observe(container);

    const tick = (): void => {
      if (!this.renderer || !this.scene || !this.camera) return;
      if (this.autoRotate) this.targetYaw += 0.008;
      this.yaw += (this.targetYaw - this.yaw) * 0.2;
      this.pitch += (this.targetPitch - this.pitch) * 0.2;
      this.dist += (this.targetDist - this.dist) * 0.22;
      this.look.lerp(this.targetLook, 0.22);

      const desiredNear = Math.max(0.002, Math.min(0.05, this.dist * 0.05));
      if (Math.abs(this.camera.near - desiredNear) > desiredNear * 0.15) {
        this.camera.near = desiredNear;
        this.camera.updateProjectionMatrix();
      }

      const cp = Math.cos(this.pitch);
      this.camera.position.set(
        this.dist * cp * Math.sin(this.yaw),
        this.dist * Math.sin(this.pitch),
        this.dist * cp * Math.cos(this.yaw),
      ).add(this.look);
      this.camera.lookAt(this.look);
      this.renderer.render(this.scene, this.camera);
      this.raf = requestAnimationFrame(tick);
    };
    tick();
  }

  private updateMaterials(): void {
    const { lit, lookMode } = this;
    const isFilm = lookMode === "film";
    const isXray = lookMode === "xray";
    for (const item of this.entries) {
      const isLit = !lit || lit.has(item.elIndex);
      if (isFilm) {
        item.filmMat ??= createFilmMaterial(item.baseColor, 0.85);
        item.filmMat.uniforms.uGain.value = lit ? (isLit ? 1.15 : 0.22) : 0.85;
        item.filmMat.uniforms.uSel.value = lit && isLit ? 0.65 : 0;
        item.mesh.material = item.filmMat;
        continue;
      }
      const mat = item.solidMat;
      item.mesh.material = mat;
      if (isXray) {
        mat.transparent = true;
        mat.opacity = isLit ? 0.42 : 0.12;
        mat.depthWrite = false;
      } else if (!isLit) {
        mat.transparent = true;
        mat.opacity = 0.1;
        mat.depthWrite = false;
      } else {
        mat.transparent = false;
        mat.opacity = 1;
        mat.depthWrite = true;
      }
      mat.color.copy(item.baseColor);
      if (lit && isLit) mat.emissive.copy(item.baseColor).multiplyScalar(0.18);
      else mat.emissive.setHex(0x000000);
      mat.needsUpdate = true;
    }
    for (const item of this.bodyMeshes) {
      if (isFilm) {
        item.filmMat ??= createFilmMaterial(item.baseColor, item.filmGain);
        item.mesh.material = item.filmMat;
      } else {
        item.mesh.material = item.solidMat;
      }
    }
  }

  /** Build a split plan for the currently shown structure or layer (supporting recursive splitting). */
  private subPlanFor(atlas: Atlas, whole: Part, current: Plan): Plan | null {
    if (whole.els.length < 2) return null;
    if (whole.ci >= 0) {
      const recipePlan = planFor(atlas, whole.ci);
      if (recipePlan && recipePlan.layers.length >= 2 && (current.layers.length <= 1 || current.ci !== whole.ci)) {
        return recipePlan;
      }
    }
    const kids = partsIn(atlas, whole);
    if (kids.length < 2) return null;
    const layers: PlanLayer[] = kids.map((p, i) => ({
      id: p.ci >= 0 ? `c_${p.ci}` : (p.cat ?? `g_${i}`),
      label: p.ci >= 0 ? { concept: p.ci } : { cat: p.cat ?? "" },
      note: null,
      els: p.els,
      color: elementColor(atlas, p.els[0]),
    }));
    const atId = (id: string): number => layers.findIndex((l) => l.id === id);
    const hasRegionTissues =
      layers.some((l) => ["skin", "fascia", "muscle"].includes(l.id)) &&
      layers.some((l) => l.id === "bone" || l.id === "organ");
    const links = hasRegionTissues
      ? TISSUE_LINKS.map(({ from, to, kind, text }) => ({ from: atId(from), to: atId(to), kind, text })).filter((l) => l.from >= 0 && l.to >= 0)
      : [];
    return {
      ci: whole.ci >= 0 ? whole.ci : current.ci,
      order: hasRegionTissues ? "depth" : "region",
      layers,
      links,
      sources: [],
      strays: [],
      colors: new Map(current.colors),
    };
  }

  private buildSplitStage(stageWrap: HTMLElement, subPlan: Plan, atlas: Atlas): void {
    const wrap = createEl("div", "sp-split-stage");
    wrap.hidden = true;
    const panLayer = createEl("div", "sp-split-pan");
    const grid = createEl("div", "sp-split-grid");
    const cols = subPlan.layers.length <= 4 ? 2 : 3;
    grid.style.setProperty("--cols", String(cols));

    const flowSvg = document.createElementNS(SVG_NS, "svg");
    flowSvg.setAttribute("class", "sp-split-flows split-lines");
    flowSvg.setAttribute("aria-hidden", "true");
    const previewLine = document.createElementNS(SVG_NS, "path");
    previewLine.setAttribute("class", "split-flow-preview");
    const previewHead = document.createElementNS(SVG_NS, "path");
    previewHead.setAttribute("class", "split-flow-preview-head");
    previewLine.style.display = previewHead.style.display = "none";
    flowSvg.append(previewLine, previewHead);
    const flowLabelsEl = createEl("div", "sp-split-flow-labels");

    const planKey = `${subPlan.ci}:${subPlan.layers.map((l) => l.id).join(",")}`;
    const loaded = loadFlows(planKey, subPlan.links, subPlan.layers.length);
    let flowLinks: FlowLink[] = loaded.links;
    let flowsCustomized = loaded.customized;
    if (flowLinks.length) grid.classList.add("has-flows");

    const cards: HTMLElement[] = [];
    const cardPorts: Record<PortSide, HTMLButtonElement>[] = [];
    const thumbs: HTMLCanvasElement[] = [];
    this.apartCardOffsets = [];
    this.apartPanEl = panLayer;
    this.apartView = { tx: 0, ty: 0, zoom: 1 };

    let hoverCard = -1;
    let hoverFlow = -1;
    let flowEditor: HTMLElement | null = null;
    let connecting: {
      from: number;
      fromPort: PortSide;
      pointerId: number;
      target: number;
      targetPort?: PortSide;
    } | null = null;

    interface ApartFlowNode {
      el: HTMLButtonElement;
      line: SVGPathElement;
      hit: SVGPathElement;
      head: SVGPathElement;
    }
    let flowNodes: ApartFlowNode[] = [];

    const closeFlowEditor = (): void => {
      flowEditor?.remove();
      flowEditor = null;
    };
    this.apartCloseEditor = closeFlowEditor;

    const linkColorOf = (kind: LinkKind): string => LINK_COLOR[kind] ?? this.cb.linkColor(kind);

    const cardRectsInPan = (): (CardRect | null)[] =>
      this.apartCardOffsets.map((c) => {
        const w = c.el.offsetWidth;
        const h = c.el.offsetHeight;
        if (!w || !h) return null;
        const l = c.el.offsetLeft + c.x;
        const t = c.el.offsetTop + c.y;
        return cardRect(l, t, l + w, t + h);
      });

    const syncHighlight = (): void => {
      const focusCard = hoverCard >= 0 ? hoverCard : this.apartIndex;
      const any = hoverFlow >= 0 || focusCard >= 0;
      const tiedCards = new Set<number>();
      if (focusCard >= 0) tiedCards.add(focusCard);
      if (hoverFlow >= 0 && flowLinks[hoverFlow]) {
        tiedCards.add(flowLinks[hoverFlow].from);
        tiedCards.add(flowLinks[hoverFlow].to);
      }
      flowNodes.forEach((v, i) => {
        const fl = flowLinks[i];
        if (!fl) return;
        const on = hoverFlow === i || (focusCard >= 0 && (fl.from === focusCard || fl.to === focusCard));
        if (on) {
          tiedCards.add(fl.from);
          tiedCards.add(fl.to);
        }
        const quiet = any && !on;
        for (const n of [v.el, v.line, v.head]) {
          n.classList.toggle("on", on);
          n.classList.toggle("quiet", quiet);
        }
      });
      cards.forEach((c, i) => {
        c.classList.toggle("on", this.apartIndex === i);
        c.classList.toggle("flow-linked", any && tiedCards.has(i) && this.apartIndex !== i);
        c.classList.toggle("quiet", any && !tiedCards.has(i));
      });
    };

    const drawApartFlows = (): void => {
      if (!flowNodes.length) return;
      const rects = cardRectsInPan();
      const active = flowLinks
        .map((fl, i) => ({ fl, i, fromRect: rects[fl.from], toRect: rects[fl.to] }))
        .filter((x): x is { fl: FlowLink; i: number; fromRect: CardRect; toRect: CardRect } => Boolean(x.fromRect && x.toRect));

      for (const v of flowNodes) {
        v.el.hidden = true;
        v.line.style.display = v.hit.style.display = v.head.style.display = "none";
      }
      if (!active.length) return;

      const chosen = active.map((x) => ({
        ...x,
        ...chooseFlowPorts(x.fromRect, x.toRect, rects, x.fl.fromPort, x.fl.toPort),
      }));
      const edgeSlots = new Map<string, number[]>();
      chosen.forEach((c, idx) => {
        const k1 = `${c.fl.from}:${c.fromPort}`;
        const k2 = `${c.fl.to}:${c.toPort}`;
        edgeSlots.set(k1, [...(edgeSlots.get(k1) ?? []), idx * 2]);
        edgeSlots.set(k2, [...(edgeSlots.get(k2) ?? []), idx * 2 + 1]);
      });
      const slotOffset = (key: string, token: number): number => {
        const arr = edgeSlots.get(key);
        if (!arr || arr.length <= 1) return 0;
        const pos = arr.indexOf(token);
        return (pos - (arr.length - 1) / 2) * 18;
      };

      const mids: [number, number][] = [];
      const sizes: { w: number; h: number }[] = [];
      const visibleIndices: number[] = [];

      let minX = Infinity;
      let minY = Infinity;
      let maxX = -Infinity;
      let maxY = -Infinity;
      for (const r of rects) {
        if (!r) continue;
        minX = Math.min(minX, r.l);
        minY = Math.min(minY, r.t);
        maxX = Math.max(maxX, r.r);
        maxY = Math.max(maxY, r.b);
      }

      chosen.forEach((c, idx) => {
        const v = flowNodes[c.i];
        if (!v) return;
        const a = portPoint(c.fromRect, c.fromPort, slotOffset(`${c.fl.from}:${c.fromPort}`, idx * 2));
        const b = portPoint(c.toRect, c.toPort, slotOffset(`${c.fl.to}:${c.toPort}`, idx * 2 + 1));
        const flow = cubicFlowPath(a, c.fromPort, b, c.toPort);
        v.line.style.display = v.hit.style.display = v.head.style.display = "";
        v.line.setAttribute("d", flow.line);
        v.hit.setAttribute("d", flow.line);
        v.head.setAttribute("d", flow.head);
        v.line.classList.toggle("solid", c.fl.dashed === false);
        v.el.hidden = false;
        const w = Math.max(40, v.el.offsetWidth);
        const h = Math.max(20, v.el.offsetHeight);
        mids.push(flow.mid);
        sizes.push({ w, h });
        visibleIndices.push(c.i);
      });

      const placed = spreadFlowLabels(mids, sizes, [minX - 60, minY - 60, maxX + 60, maxY + 60]);
      visibleIndices.forEach((linkIdx, pos) => {
        const v = flowNodes[linkIdx];
        const [x, y] = placed[pos];
        v.el.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px) translate(-50%, -50%)`;
      });
    };
    this.apartRedrawFlows = drawApartFlows;

    const persistApartFlows = (): void => {
      flowsCustomized = true;
      saveFlows(planKey, flowLinks);
      grid.classList.toggle("has-flows", flowLinks.length > 0);
    };

    const openFlowEditor = (index: number): void => {
      closeFlowEditor();
      const fl = flowLinks[index];
      const lv = flowNodes[index];
      if (!fl || !lv) return;

      const pop = createEl("div", "split-flow-editor");
      pop.setAttribute("role", "dialog");
      pop.addEventListener("pointerdown", (e) => e.stopPropagation());
      pop.addEventListener("wheel", (e) => e.stopPropagation());

      const head = createEl("div", "sfe-head");
      const routeText = `${this.cb.nameOfLayer(subPlan.layers[fl.from])} → ${this.cb.nameOfLayer(subPlan.layers[fl.to])}`;
      head.append(createEl("b", "", routeText));
      const closeBtn = createEl("button", "sfe-x", "×");
      closeBtn.type = "button";
      closeBtn.title = this.tr("practice.close");
      closeBtn.addEventListener("click", closeFlowEditor);
      head.append(closeBtn);

      const locale = this.cb.locale();
      const input = createEl("input", "sfe-input");
      input.type = "text";
      input.value = fl.text[locale];
      input.placeholder = this.tr("split.flowLabelPh");
      const commitText = (): void => {
        const val = input.value.trim();
        if (!val) return;
        fl.text = { ...fl.text, [locale]: val };
        lv.el.textContent = val;
        persistApartFlows();
        drawApartFlows();
      };
      input.addEventListener("input", commitText);
      input.addEventListener("keydown", (e) => {
        e.stopPropagation();
        if (e.key === "Enter") {
          e.preventDefault();
          commitText();
          closeFlowEditor();
        } else if (e.key === "Escape") {
          e.preventDefault();
          closeFlowEditor();
        }
      });

      const kinds = createEl("div", "sfe-kinds");
      for (const kind of Object.keys(LINK_COLOR) as LinkKind[]) {
        const sw = createEl("button", "sfe-swatch");
        sw.type = "button";
        sw.style.setProperty("--k", LINK_COLOR[kind]);
        sw.classList.toggle("on", fl.kind === kind);
        sw.title = kind;
        sw.addEventListener("click", () => {
          fl.kind = kind;
          for (const n of [lv.line, lv.head, lv.el]) n.style.setProperty("--k", LINK_COLOR[kind]);
          for (const b of kinds.querySelectorAll("button")) b.classList.toggle("on", b === sw);
          persistApartFlows();
        });
        kinds.append(sw);
      }

      const row = createEl("div", "sfe-actions");
      const btnFlip = createEl("button", "sfe-btn", this.tr("split.flowFlip"));
      btnFlip.type = "button";
      btnFlip.addEventListener("click", () => {
        [fl.from, fl.to] = [fl.to, fl.from];
        [fl.fromPort, fl.toPort] = [fl.toPort, fl.fromPort];
        persistApartFlows();
        rebuildFlowNodes();
        drawApartFlows();
        openFlowEditor(index);
      });

      const btnDash = createEl("button", "sfe-btn", fl.dashed !== false ? this.tr("split.flowSolid") : this.tr("split.flowDashed"));
      btnDash.type = "button";
      btnDash.addEventListener("click", () => {
        fl.dashed = fl.dashed === false;
        lv.line.classList.toggle("solid", fl.dashed === false);
        btnDash.textContent = fl.dashed !== false ? this.tr("split.flowSolid") : this.tr("split.flowDashed");
        persistApartFlows();
      });

      const btnDel = createEl("button", "sfe-btn danger", this.tr("practice.delete"));
      btnDel.type = "button";
      btnDel.addEventListener("click", () => {
        flowLinks.splice(index, 1);
        closeFlowEditor();
        persistApartFlows();
        rebuildFlowNodes();
        drawApartFlows();
      });

      row.append(btnFlip, btnDash, btnDel);
      if (flowsCustomized) {
        const btnReset = createEl("button", "sfe-btn", this.tr("split.flowReset"));
        btnReset.type = "button";
        btnReset.addEventListener("click", () => {
          closeFlowEditor();
          clearSavedFlows(planKey);
          flowLinks = defaultFlowLinks(subPlan.links);
          flowsCustomized = false;
          grid.classList.toggle("has-flows", flowLinks.length > 0);
          rebuildFlowNodes();
          drawApartFlows();
        });
        row.append(btnReset);
      }

      pop.append(head, input, kinds, row);
      stageWrap.append(pop);
      flowEditor = pop;

      const stageRect = stageWrap.getBoundingClientRect();
      const pillRect = lv.el.getBoundingClientRect();
      const pw = pop.offsetWidth || 274;
      const ph = pop.offsetHeight || 160;
      const px = Math.max(12, Math.min(stageRect.width - pw - 12, pillRect.left - stageRect.left + pillRect.width / 2 - pw / 2));
      const py =
        pillRect.bottom - stageRect.top + 10 + ph < stageRect.height - 66
          ? pillRect.bottom - stageRect.top + 10
          : Math.max(12, pillRect.top - stageRect.top - ph - 10);
      pop.style.left = `${px}px`;
      pop.style.top = `${py}px`;
      requestAnimationFrame(() => input.focus());
    };

    const rebuildFlowNodes = (): void => {
      for (const n of flowNodes) {
        n.el.remove();
        n.line.remove();
        n.hit.remove();
        n.head.remove();
      }
      flowNodes = [];
      const locale = this.cb.locale();
      flowLinks.forEach((fl, i) => {
        const line = document.createElementNS(SVG_NS, "path");
        const hit = document.createElementNS(SVG_NS, "path");
        const head = document.createElementNS(SVG_NS, "path");
        line.setAttribute("class", fl.dashed === false ? "split-flow solid" : "split-flow");
        hit.setAttribute("class", "split-flow-hit");
        head.setAttribute("class", "split-head-mark");
        const b = createEl("button", "split-link sp-split-link", fl.text[locale]);
        b.type = "button";
        b.title = `${this.cb.nameOfLayer(subPlan.layers[fl.from])} → ${this.cb.nameOfLayer(subPlan.layers[fl.to])}`;
        const col = linkColorOf(fl.kind);
        for (const n of [line, head, b]) n.style.setProperty("--k", col);
        const setOver = (on: boolean): void => {
          hoverFlow = on ? i : -1;
          syncHighlight();
        };
        for (const target of [b, hit]) {
          target.addEventListener("pointerenter", () => setOver(true));
          target.addEventListener("pointerleave", () => setOver(false));
          target.addEventListener("pointerdown", (e) => e.stopPropagation());
          target.addEventListener("click", (e) => {
            e.stopPropagation();
            openFlowEditor(i);
          });
        }
        flowSvg.insertBefore(line, previewLine);
        flowSvg.insertBefore(hit, previewLine);
        flowSvg.insertBefore(head, previewLine);
        flowLabelsEl.append(b);
        flowNodes.push({ el: b, line, hit, head });
      });
      syncHighlight();
    };

    const clientToPan = (clientX: number, clientY: number): [number, number] => {
      const r = panLayer.getBoundingClientRect();
      const z = Math.max(0.01, this.apartView.zoom);
      return [(clientX - r.left) / z, (clientY - r.top) / z];
    };

    const cancelConnect = (): void => {
      connecting = null;
      wrap.classList.remove("connecting");
      previewLine.style.display = previewHead.style.display = "none";
      cards.forEach((c, k) => {
        c.classList.remove("connect-source", "drop-target");
        for (const s of PORT_SIDES) cardPorts[k]?.[s]?.classList.remove("snap");
      });
    };

    const startConnect = (e: PointerEvent, from: number, fromPort: PortSide): void => {
      if (e.button !== 0) return;
      e.preventDefault();
      e.stopPropagation();
      closeFlowEditor();
      const portBtn = cardPorts[from]?.[fromPort];
      if (!portBtn) return;
      portBtn.setPointerCapture(e.pointerId);
      connecting = { from, fromPort, pointerId: e.pointerId, target: -1 };
      wrap.classList.add("connecting");
      cards[from].classList.add("connect-source");

      const updatePreview = (clientX: number, clientY: number): void => {
        if (!connecting) return;
        const rects = cardRectsInPan();
        const srcRect = rects[from];
        if (!srcRect) return;
        const [x, y] = clientToPan(clientX, clientY);
        const a = portPoint(srcRect, fromPort);
        let target = -1;
        let targetPort: PortSide | undefined;
        let snapPt: [number, number] = [x, y];
        for (let k = 0; k < rects.length; k++) {
          if (k === from) continue;
          const cr = rects[k];
          if (!cr) continue;
          const pad = 16;
          if (x >= cr.l - pad && x <= cr.r + pad && y >= cr.t - pad && y <= cr.b + pad) {
            const near = nearestPort(cr, x, y);
            target = k;
            targetPort = near.side;
            snapPt = near.point;
            break;
          }
        }
        connecting.target = target;
        connecting.targetPort = targetPort;
        cards.forEach((c, k) => {
          c.classList.toggle("drop-target", k === target);
          for (const s of PORT_SIDES) cardPorts[k]?.[s]?.classList.toggle("snap", k === target && s === targetPort);
        });
        const prev = previewFlowPath(a, fromPort, snapPt, targetPort);
        previewLine.style.display = previewHead.style.display = "";
        previewLine.setAttribute("d", prev.line);
        previewHead.setAttribute("d", prev.head);
      };

      const onMove = (ev: PointerEvent): void => {
        if (connecting?.pointerId !== ev.pointerId) return;
        updatePreview(ev.clientX, ev.clientY);
      };
      const onEnd = (ev: PointerEvent): void => {
        if (connecting?.pointerId !== ev.pointerId) return;
        portBtn.removeEventListener("pointermove", onMove);
        portBtn.removeEventListener("pointerup", onEnd);
        portBtn.removeEventListener("pointercancel", onEnd);
        const { target, targetPort } = connecting;
        cancelConnect();
        if (ev.type === "pointerup" && target >= 0 && target !== from) {
          const defaultLabel = `${this.cb.nameOfLayer(subPlan.layers[from])} → ${this.cb.nameOfLayer(subPlan.layers[target])}`;
          flowLinks.push({
            id: makeFlowId(),
            from,
            to: target,
            fromPort,
            toPort: targetPort,
            kind: "oxy",
            text: { vi: defaultLabel, en: defaultLabel },
            dashed: true,
            custom: true,
          });
          persistApartFlows();
          rebuildFlowNodes();
          drawApartFlows();
          openFlowEditor(flowLinks.length - 1);
        }
      };
      portBtn.addEventListener("pointermove", onMove);
      portBtn.addEventListener("pointerup", onEnd);
      portBtn.addEventListener("pointercancel", onEnd);
      updatePreview(e.clientX, e.clientY);
    };

    subPlan.layers.forEach((layer, idx) => {
      const card = createEl("div", "sp-split-card");
      card.dataset.cardIdx = String(idx);
      card.style.setProperty("--c", rgbCss(layer.color));
      const layerTitle = this.cb.nameOfLayer(layer);
      card.title = layerTitle;
      card.setAttribute("aria-label", layerTitle);
      const thumb = createEl("canvas", "sp-split-thumb");
      thumb.width = 320;
      thumb.height = 240;
      thumbs.push(thumb);

      const inspectBtn = createEl("button", "sp-split-inspect");
      inspectBtn.type = "button";
      inspectBtn.innerHTML = svg(ICON.inspect);
      const inspectLabel = this.tr("clone.inspect");
      inspectBtn.title = inspectLabel;
      inspectBtn.setAttribute("aria-label", inspectLabel);
      inspectBtn.addEventListener("click", (e) => {
        e.stopPropagation();
        if (!this.currentGeom) return;
        this.open(subPlan, idx, atlas, this.currentGeom, flowLinks);
      });

      const ports = {} as Record<PortSide, HTMLButtonElement>;
      for (const side of PORT_SIDES) {
        const port = createEl("button", `split-port ${side}`);
        port.type = "button";
        port.dataset.side = side;
        port.title = this.tr("split.flowConnectHint");
        port.setAttribute("aria-label", this.tr("split.flowConnectHint"));
        port.addEventListener("pointerdown", (e) => startConnect(e, idx, side));
        card.append(port);
        ports[side] = port;
      }
      cardPorts.push(ports);

      card.addEventListener("pointerenter", () => {
        if (connecting) return;
        hoverCard = idx;
        syncHighlight();
      });
      card.addEventListener("pointerleave", () => {
        if (connecting) return;
        if (hoverCard === idx) {
          hoverCard = -1;
          syncHighlight();
        }
      });

      card.append(thumb, inspectBtn);
      cards.push(card);
      this.apartCardOffsets.push({ el: card, x: 0, y: 0 });
      grid.append(card);
    });

    panLayer.append(grid, flowSvg, flowLabelsEl);
    wrap.append(panLayer);
    stageWrap.insertBefore(wrap, stageWrap.querySelector(".split-popup-tools"));
    this.splitStageEl = wrap;
    rebuildFlowNodes();

    // Board-synchronized interactions for the exploded cards stage:
    // - Drag empty space / Middle-drag / Ctrl+drag / Space+drag: pan freely
    // - Drag a card: move card freely (flow arrows re-route live)
    // - Wheel: zoom toward cursor (Ctrl/Cmd+wheel trackpad pinch, Shift+wheel horizontal pan)
    // - Two-finger touch: pan + pinch-zoom at midpoint
    // - Click / double-click card: select / inspect; click / double-click empty space: deselect / reset view
    const apartPointers = new Map<number, { x: number; y: number }>();
    const apartPinchNow = (): { dist: number; mx: number; my: number } => {
      const [a, b] = [...apartPointers.values()];
      return { dist: Math.hypot(a.x - b.x, a.y - b.y), mx: (a.x + b.x) / 2, my: (a.y + b.y) / 2 };
    };
    let apartPinch: { dist: number; mx: number; my: number } | null = null;
    let apartDrag: { x: number; y: number; moved: boolean; cardIdx: number; btn: number } | null = null;
    let apartLastTap = { t: 0, x: 0, y: 0, cardIdx: -2 };

    wrap.addEventListener("contextmenu", (e) => e.preventDefault());
    wrap.addEventListener("pointerdown", (e) => {
      const target = e.target as HTMLElement;
      if (target.closest(".sp-split-inspect, .split-port, .sp-split-link, .split-flow-hit")) return;
      if (e.button !== 0 && e.button !== 1) return;
      if (e.button === 1) e.preventDefault();
      closeFlowEditor();
      wrap.setPointerCapture(e.pointerId);
      apartPointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (apartPointers.size === 2) {
        if (apartDrag && apartDrag.cardIdx >= 0) this.apartCardOffsets[apartDrag.cardIdx]?.el.classList.remove("dragging");
        apartDrag = null;
        apartPinch = apartPinchNow();
        return;
      }
      if (apartPointers.size > 2) return;
      const forcePan = e.button === 1 || this.spacePan || e.ctrlKey || e.metaKey;
      const cardEl = forcePan ? null : target.closest<HTMLElement>(".sp-split-card");
      const cardIdx = cardEl ? Number(cardEl.dataset.cardIdx ?? -1) : -1;
      apartDrag = { x: e.clientX, y: e.clientY, moved: false, cardIdx, btn: e.button };
    });

    wrap.addEventListener("pointermove", (e) => {
      if (!apartPointers.has(e.pointerId)) return;
      apartPointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (apartPinch && apartPointers.size >= 2) {
        const cur = apartPinchNow();
        this.apartView.tx += cur.mx - apartPinch.mx;
        this.apartView.ty += cur.my - apartPinch.my;
        if (cur.dist > 0 && apartPinch.dist > 0) {
          const rect = wrap.getBoundingClientRect();
          this.apartView = zoomApartViewAt(
            this.apartView,
            cur.dist / apartPinch.dist,
            cur.mx - rect.left - rect.width / 2,
            cur.my - rect.top - rect.height / 2,
          );
        }
        this.applyApartTransform(false);
        apartPinch = cur;
        return;
      }
      if (!apartDrag) return;
      const dx = e.clientX - apartDrag.x;
      const dy = e.clientY - apartDrag.y;
      const slop = e.pointerType === "touch" ? 8 : 3;
      if (!apartDrag.moved) {
        if (Math.hypot(dx, dy) < slop) return;
        apartDrag.moved = true;
        wrap.classList.add("dragging");
        if (apartDrag.cardIdx >= 0) {
          this.apartCardOffsets[apartDrag.cardIdx]?.el.classList.add("dragging");
        }
      }
      apartDrag.x = e.clientX;
      apartDrag.y = e.clientY;
      if (apartDrag.cardIdx >= 0) {
        const c = this.apartCardOffsets[apartDrag.cardIdx];
        if (c) {
          c.x += dx / this.apartView.zoom;
          c.y += dy / this.apartView.zoom;
          c.el.style.setProperty("--ox", `${c.x.toFixed(1)}px`);
          c.el.style.setProperty("--oy", `${c.y.toFixed(1)}px`);
          drawApartFlows();
        }
      } else {
        this.apartView.tx += dx;
        this.apartView.ty += dy;
        this.applyApartTransform(false);
      }
    });

    const endApartPointer = (e: PointerEvent): void => {
      apartPointers.delete(e.pointerId);
      if (apartPointers.size < 2) apartPinch = null;
      if (apartPointers.size > 0) return;
      wrap.classList.remove("dragging");
      if (!apartDrag) return;
      const prev = apartDrag;
      apartDrag = null;
      if (prev.cardIdx >= 0) this.apartCardOffsets[prev.cardIdx]?.el.classList.remove("dragging");
      if (e.type !== "pointerup" || prev.moved || prev.btn !== 0) return;
      const now = performance.now();
      const slop = e.pointerType === "touch" ? 30 : 12;
      const isDbl =
        now - apartLastTap.t < 340 &&
        Math.hypot(e.clientX - apartLastTap.x, e.clientY - apartLastTap.y) < slop &&
        apartLastTap.cardIdx === prev.cardIdx;
      apartLastTap = isDbl ? { t: 0, x: 0, y: 0, cardIdx: -2 } : { t: now, x: e.clientX, y: e.clientY, cardIdx: prev.cardIdx };
      if (isDbl) {
        if (prev.cardIdx >= 0 && this.currentGeom) {
          this.open(subPlan, prev.cardIdx, atlas, this.currentGeom, flowLinks);
        } else {
          this.resetApartView(true);
        }
        return;
      }
      if (prev.cardIdx >= 0) {
        this.apartIndex = this.apartIndex === prev.cardIdx ? -1 : prev.cardIdx;
      } else {
        this.apartIndex = -1;
      }
      syncHighlight();
    };
    wrap.addEventListener("pointerup", endApartPointer);
    wrap.addEventListener("pointercancel", endApartPointer);
    wrap.addEventListener(
      "wheel",
      (e) => {
        e.preventDefault();
        closeFlowEditor();
        const action = resolvePopupWheel(e);
        if (action.kind === "pan") {
          this.apartView.tx += action.dx;
          this.apartView.ty += action.dy;
        } else {
          const rect = wrap.getBoundingClientRect();
          this.apartView = zoomApartViewAt(
            this.apartView,
            1 / action.factor,
            e.clientX - rect.left - rect.width / 2,
            e.clientY - rect.top - rect.height / 2,
          );
        }
        this.applyApartTransform(false);
      },
      { passive: false },
    );

    this.splitRenderThumbs = () => {
      if (!this.renderer || !this.scene || !this.camera || !this.entries.length) return;
      const renderer = this.renderer;
      const scene = this.scene;
      const camera = this.camera;
      const prevW = stageWrap.clientWidth || 400;
      const prevH = stageWrap.clientHeight || 400;
      const prevBodyVis = this.bodyGroup?.visible ?? false;
      if (this.bodyGroup) this.bodyGroup.visible = false;

      const W = 320;
      const H = 240;
      renderer.setSize(W, H, false);
      camera.aspect = W / H;
      camera.updateProjectionMatrix();

      const savedVis = this.entries.map((e) => e.mesh.visible);
      const savedColors = this.entries.map((e) => e.baseColor.clone());
      const prevLit = this.lit;
      this.lit = null;

      subPlan.layers.forEach((layer, idx) => {
        const elSet = new Set(layer.els);
        for (const item of this.entries) {
          const on = elSet.has(item.elIndex);
          item.mesh.visible = on;
          if (on) {
            const c = subPlan.colors.get(item.elIndex);
            if (c) item.baseColor.setRGB(c[0], c[1], c[2]);
          }
        }
        this.updateMaterials();
        const p = this.placeOf?.(layer.els);
        const at = p?.at ?? new THREE.Vector3(0, 0, 0);
        const d = Math.max(0.75, 2.35 * (p?.size ?? 1));
        const yaw = 0.25;
        const pitch = 0.12;
        const cp = Math.cos(pitch);
        camera.position.set(d * cp * Math.sin(yaw), d * Math.sin(pitch), d * cp * Math.cos(yaw)).add(at);
        camera.lookAt(at);
        renderer.render(scene, camera);

        const ctx = thumbs[idx].getContext("2d");
        if (ctx) {
          ctx.clearRect(0, 0, W, H);
          ctx.drawImage(renderer.domElement, 0, 0, W, H);
        }
      });

      this.entries.forEach((item, i) => {
        item.mesh.visible = savedVis[i];
        item.baseColor.copy(savedColors[i]);
      });
      this.lit = prevLit;
      this.updateMaterials();
      if (this.bodyGroup) this.bodyGroup.visible = prevBodyVis;
      renderer.setSize(Math.max(1, prevW), Math.max(1, prevH), false);
      camera.aspect = Math.max(1, prevW) / Math.max(1, prevH);
      camera.updateProjectionMatrix();
    };
  }
}
