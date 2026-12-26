// Apple iOS frosted-glass interactive 3D detail popup for inspecting any split anatomical layer.
import * as THREE from "three";
import type { Locale } from "@/types/common.types";
import { at, type AtlasKey } from "../i18n";
import { elementColor, type Atlas, type Rgb } from "../data/model";
import { partsIn, type Part } from "../data/parts";
import type { AtlasGeometry } from "../viewer/renderer";
import type { FlowLink } from "./flows";
import type { LinkKind } from "./links";
import { PartTree } from "./partTree";
import { planFor, type Plan, type PlanLayer } from "./plan";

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
  info(part: Part, name: string, act: InfoActions): HTMLElement;
  place(part: Part, name: string): HTMLElement;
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
  comment: '<path d="M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5z"/>',
};

const svg = (path: string): string => `<svg viewBox="0 0 24 24" aria-hidden="true">${path}</svg>`;
const rgbCss = (c: Rgb): string => `rgb(${c.map((v) => Math.round(v * 255)).join(",")})`;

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
  private renderer: THREE.WebGLRenderer | null = null;
  private scene: THREE.Scene | null = null;
  private camera: THREE.PerspectiveCamera | null = null;
  private entries: MeshEntry[] = [];
  private raf = 0;
  private resizeObs: ResizeObserver | null = null;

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
  private splitStageEl: HTMLElement | null = null;
  private splitRenderThumbs: (() => void) | null = null;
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
    if (e.key !== "Escape" && at?.closest?.('[role="tree"], [role="tablist"], .sp-place-tools, input, textarea, [contenteditable]')) return;
    if (e.key === "Tab") this.keepFocus(e);
    else if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      this.close();
    } else if (e.key === "ArrowLeft" || e.key === "[") {
      if (this.currentPlan && this.currentIndex >= 0 && this.currentPlan.layers.length > 1) {
        e.preventDefault();
        const n = this.currentPlan.layers.length;
        this.switchTo((this.currentIndex - 1 + n) % n);
      }
    } else if (e.key === "ArrowRight" || e.key === "]") {
      if (this.currentPlan && this.currentIndex >= 0 && this.currentPlan.layers.length > 1) {
        e.preventDefault();
        const n = this.currentPlan.layers.length;
        this.switchTo((this.currentIndex + 1) % n);
      }
    }
  };

  constructor(private readonly cb: DetailPopupCallbacks) {}

  /** Tab goes round inside the popup. */
  private keepFocus(e: KeyboardEvent): void {
    const all = [...this.modal!.querySelectorAll<HTMLElement>("button, a[href], summary, [tabindex='0']")].filter((n) => n.tabIndex >= 0 && n.checkVisibility({ visibilityProperty: true }));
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
    window.removeEventListener("keydown", this.onKeyDown, true);
  }

  private disposeViewer(): void {
    cancelAnimationFrame(this.raf);
    this.raf = 0;
    this.resizeObs?.disconnect();
    this.resizeObs = null;
    clearTimeout(this.apartTimer);
    this.apartTimer = 0;
    this.splitStageEl = null;
    this.splitRenderThumbs = null;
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
    const otherLang = "text" in layer.label ? layer.label.text[locale === "vi" ? "en" : "vi"] : own >= 0 ? this.cb.panels.otherName(own) : "";
    const many = plan.layers.length > 1;

    this.backdrop.textContent = "";
    const modal = createEl("div", "split-popup");
    modal.setAttribute("role", "dialog");
    modal.setAttribute("aria-modal", "true");
    modal.setAttribute("aria-label", layerName);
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
    const h2 = createEl("h2", "", otherLang && otherLang !== layerName ? `${layerName} (${otherLang})` : layerName);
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
    const canvas = createEl("canvas", "split-popup-canvas");
    const hint = createEl("div", "split-popup-hint", this.tr("split.popupDragHint"));

    // View presets positioned on the 4 edges of the 3D stage
    const viewsBar = createEl("div", "split-popup-views");
    const viewPresets: [string, string, number, number, AtlasKey][] = [
      ["A", "pos-top", 0, 0.08, "view.front"],
      ["P", "pos-bottom", Math.PI, 0.08, "view.back"],
      ["L", "pos-left", Math.PI / 2, 0.08, "view.left"],
      ["R", "pos-right", -Math.PI / 2, 0.08, "view.right"],
    ];
    for (const [letter, pos, y, p, key] of viewPresets) {
      const vb = createEl("button", `sp-view-pill ${pos}`, letter);
      vb.type = "button";
      const label = this.tr(key);
      vb.title = label;
      vb.setAttribute("aria-label", label);
      vb.addEventListener("click", () => {
        this.targetYaw = y;
        this.targetPitch = p;
      });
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
      this.autoRotate = !this.autoRotate;
      btnAuto.classList.toggle("on", this.autoRotate);
    });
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
    const lookSeg = createEl("div", "sp-tool-seg");
    lookSeg.setAttribute("role", "group");
    lookSeg.setAttribute("aria-label", this.tr("vm.title"));
    for (const [mode, iconPath, key] of lookSpecs) {
      const b = mkBtn("sp-tool-btn", iconPath, this.tr(key), () => {
        if (this.lookMode === mode) return;
        this.lookMode = mode;
        syncLooks();
        this.updateMaterials();
        if (this.apart) this.splitRenderThumbs?.();
      });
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
    const btnReset = mkBtn("sp-tool-btn", ICON.reset, this.tr("tool.reset"), () => {
      if (this.inBody) {
        this.targetYaw = 0;
        this.targetPitch = 0.08;
        this.targetLook.set(0, 0, 0);
        this.targetDist = this.bodyFrameDist;
        return;
      }
      this.targetYaw = 0.4;
      this.targetPitch = 0.16;
      this.tree?.reset();
      this.lookAt(null);
    });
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
        if (this.inBody) {
          this.inBody = false;
          btnBody.classList.remove("on");
          btnBody.setAttribute("aria-pressed", "false");
          if (this.bodyGroup) this.bodyGroup.visible = false;
        }
        if (!this.splitStageEl) this.buildSplitStage(stageWrap, subPlan, atlas);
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
      } else {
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
        this.targetYaw = 0;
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
    stageWrap.append(canvas, viewsBar, hint, toolsBar);

    // Right: two tabs, what there is to know about the part chosen and where it lies
    const info = createEl("div", "split-popup-info");
    const nameOfPart = (p: Part): string => (p.ci >= 0 ? this.cb.nameOf(p.ci) : p === whole ? layerName : this.cb.panels.catName(p.cat ?? ""));
    const tree = new PartTree(
      atlas,
      whole,
      { nameOf: nameOfPart, otherOf: (p) => (p.ci >= 0 ? this.cb.panels.otherName(p.ci) : ""), countTitle: (k) => this.tr("tree.parts", { n: k }), label: this.tr("split.popupParts") },
      (part, all) => {
        this.chosen = { part, whole: all };
        this.lit = all ? null : new Set(part.els);
        this.updateMaterials();
        this.lookAt(all ? null : part.els);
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
    parts.append(tree.node);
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
      if (this.tab === "place") kids.push(this.cb.panels.place(part, name));
      else {
        kids.push(
          this.cb.panels.info(part, name, {
            light: (els) => {
              this.lit = els ? new Set(els) : this.chosen!.whole ? null : new Set(this.chosen!.part.els);
              this.updateMaterials();
              this.lookAt(els ?? (this.chosen!.whole ? null : this.chosen!.part.els));
            },
            goTo: (ci) => (tree.holds(ci) ? () => tree.goTo(ci) : null),
          }),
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

    body.append(stageWrap, info);
    modal.append(head, body);
    this.backdrop.append(modal);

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

  private zoom(k: number): void {
    const maxD = this.inBody ? this.bodyMaxDist : this.home * 2;
    this.targetDist = Math.max(0.3, Math.min(maxD, this.targetDist * k));
  }
  /** Go up to these meshes, or back to where the whole is seen. */
  private lookAt(els: readonly number[] | null): void {
    const p = els && this.placeOf?.(els);
    if (p) this.targetLook.copy(p.at);
    else this.targetLook.set(0, 0, 0);
    this.targetDist = p ? Math.max(this.home * 0.28, Math.min(this.home, this.home * p.size * 1.7)) : this.home;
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

    // Orbit (on model / right-drag / Shift-drag), pan (on empty space / middle-drag / Ctrl-drag), zoom, and picking
    const raycaster = new THREE.Raycaster();
    const panRight = new THREE.Vector3();
    const panUp = new THREE.Vector3();
    const hitTargets = (clientX: number, clientY: number, includeBody: boolean): THREE.Intersection[] => {
      if (!this.camera) return [];
      const targets: THREE.Object3D[] = this.entries.map((x) => x.mesh);
      if (includeBody && this.inBody && this.bodyGroup?.visible) targets.push(...this.bodyMeshes.map((x) => x.mesh));
      if (!targets.length) return [];
      const rect = canvas.getBoundingClientRect();
      const ndc = new THREE.Vector2(
        ((clientX - rect.left) / Math.max(1, rect.width)) * 2 - 1,
        -((clientY - rect.top) / Math.max(1, rect.height)) * 2 + 1,
      );
      raycaster.setFromCamera(ndc, this.camera);
      return raycaster.intersectObjects(targets, false);
    };

    let pointer: { x: number; y: number; moved: boolean; mode: "orbit" | "pan"; btn: number } | null = null;

    canvas.addEventListener("contextmenu", (e) => e.preventDefault());
    canvas.addEventListener("pointerdown", (e) => {
      if (e.button !== 0 && e.button !== 1 && e.button !== 2) return;
      if (e.button === 1) e.preventDefault();
      canvas.setPointerCapture(e.pointerId);
      const forcePan = e.button === 1 || (e.button === 0 && (e.ctrlKey || e.metaKey));
      const forceOrbit = e.button === 2 || (e.button === 0 && e.shiftKey);
      const mode: "orbit" | "pan" = forcePan ? "pan" : forceOrbit ? "orbit" : hitTargets(e.clientX, e.clientY, true).length > 0 ? "orbit" : "pan";
      pointer = { x: e.clientX, y: e.clientY, moved: false, mode, btn: e.button };
    });
    canvas.addEventListener("pointermove", (e) => {
      if (!pointer) return;
      const dx = e.clientX - pointer.x;
      const dy = e.clientY - pointer.y;
      if (!pointer.moved && Math.hypot(dx, dy) > 3) pointer.moved = true;
      if (pointer.moved) {
        if (pointer.mode === "pan" && this.camera) {
          const h = Math.max(1, canvas.clientHeight);
          const worldPerPx = (2 * this.dist * Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2))) / h;
          panRight.setFromMatrixColumn(this.camera.matrixWorld, 0);
          panUp.setFromMatrixColumn(this.camera.matrixWorld, 1);
          this.targetLook.addScaledVector(panRight, -dx * worldPerPx).addScaledVector(panUp, dy * worldPerPx);
        } else {
          this.targetYaw -= dx * 0.009;
          this.targetPitch = Math.max(-1.42, Math.min(1.42, this.targetPitch + dy * 0.009));
        }
        pointer.x = e.clientX;
        pointer.y = e.clientY;
      }
    });
    const endPointer = (e: PointerEvent): void => {
      if (!pointer) return;
      const wasClick = !pointer.moved && pointer.btn === 0;
      pointer = null;
      if (wasClick && this.camera && this.entries.length) {
        const hits = hitTargets(e.clientX, e.clientY, false);
        if (hits.length) {
          const entry = this.entries.find((x) => x.mesh === hits[0].object);
          if (entry) {
            this.tree?.pickMesh(entry.elIndex);
          }
        }
      }
    };
    canvas.addEventListener("pointerup", endPointer);
    canvas.addEventListener("pointercancel", endPointer);
    canvas.addEventListener(
      "wheel",
      (e) => {
        e.preventDefault();
        this.zoom(Math.exp(e.deltaY * 0.0012));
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
      this.bodyMaxDist = Math.max(this.home * 2, wholeDist * 1.25);
      if (this.targetDist === was) this.targetDist = this.home;
    };
    resize();
    this.dist = this.targetDist = this.home;
    this.resizeObs = new ResizeObserver(resize);
    this.resizeObs.observe(container);

    const tick = (): void => {
      if (!this.renderer || !this.scene || !this.camera) return;
      if (this.autoRotate) this.targetYaw += 0.008;
      this.yaw += (this.targetYaw - this.yaw) * 0.16;
      this.pitch += (this.targetPitch - this.pitch) * 0.16;
      this.dist += (this.targetDist - this.dist) * 0.16;
      this.look.lerp(this.targetLook, 0.16);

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
      id: p.ci >= 0 ? `c_${p.ci}` : `g_${p.cat ?? i}`,
      label: p.ci >= 0 ? { concept: p.ci } : { cat: p.cat ?? "" },
      note: null,
      els: p.els,
      color: elementColor(atlas, p.els[0]),
    }));
    return {
      ci: whole.ci,
      order: "depth",
      layers,
      links: [],
      sources: [],
      strays: [],
      colors: new Map(current.colors),
    };
  }

  private buildSplitStage(stageWrap: HTMLElement, subPlan: Plan, atlas: Atlas): void {
    const wrap = createEl("div", "sp-split-stage");
    wrap.hidden = true;
    const grid = createEl("div", "sp-split-grid");
    const cols = subPlan.layers.length <= 4 ? 2 : 3;
    grid.style.setProperty("--cols", String(cols));

    const cards: HTMLElement[] = [];
    const thumbs: HTMLCanvasElement[] = [];
    const flowLinks: FlowLink[] = subPlan.links.map((l, i) => ({ ...l, id: `sp_${i}` }));

    const syncSelectedCard = (): void => {
      cards.forEach((c, i) => c.classList.toggle("on", this.apartIndex === i));
    };

    subPlan.layers.forEach((layer, idx) => {
      const card = createEl("div", "sp-split-card");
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

      card.append(thumb, inspectBtn);
      card.addEventListener("click", () => {
        this.apartIndex = this.apartIndex === idx ? -1 : idx;
        syncSelectedCard();
      });
      card.addEventListener("dblclick", () => {
        if (!this.currentGeom) return;
        this.open(subPlan, idx, atlas, this.currentGeom, flowLinks);
      });
      cards.push(card);
      grid.append(card);
    });

    wrap.append(grid);
    stageWrap.insertBefore(wrap, stageWrap.querySelector(".split-popup-tools"));
    this.splitStageEl = wrap;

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
