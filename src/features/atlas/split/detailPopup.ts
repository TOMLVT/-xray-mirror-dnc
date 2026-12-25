// Apple iOS frosted-glass interactive 3D detail popup for inspecting any split anatomical layer.
import * as THREE from "three";
import type { Locale } from "@/types/common.types";
import { at, type AtlasKey } from "../i18n";
import { elementColor, type Atlas, type Rgb } from "../data/model";
import type { AtlasGeometry } from "../viewer/renderer";
import type { FlowLink } from "./flows";
import type { LinkKind } from "./links";
import type { Plan, PlanLayer } from "./plan";

export interface DetailPopupCallbacks {
  locale(): Locale;
  nameOf(ci: number): string;
  nameOfLayer(layer: PlanLayer): string;
  linkColor(kind: LinkKind): string;
  onOpenFull(layerIndex: number): void;
  onSelectConcept(ci: number): void;
  onComment(layerIndex: number, layerName: string): void;
}

interface MeshEntry {
  elIndex: number;
  conceptIndex: number;
  mesh: THREE.Mesh;
  baseColor: THREE.Color;
}

const ICON = {
  close: '<path d="M6 6l12 12M18 6L6 18"/>',
  prev: '<path d="M15 6l-6 6 6 6"/>',
  next: '<path d="M9 6l6 6-6 6"/>',
  rotate: '<path d="M21 12a9 9 0 1 1-2.64-6.36"/><path d="M21 3v6h-6"/>',
  xray: '<circle cx="12" cy="12" r="8.5"/><path d="M12 3.5v17M5 8.5c2.5 1.2 11.5 1.2 14 0M5 15.5c2.5-1.2 11.5-1.2 14 0"/>',
  wire: '<path d="M12 3l8 4.5v9L12 21l-8-4.5v-9L12 3z"/><path d="M12 12l8-4.5M12 12v9M12 12L4 7.5"/>',
  zoomIn: '<path d="M12 5v14M5 12h14"/>',
  zoomOut: '<path d="M5 12h14"/>',
  reset: '<path d="M4 12a8 8 0 1 0 2.4-5.7"/><path d="M4 4v4.5h4.5"/>',
  expand: '<path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/>',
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
  const vertMap = new Map<number, number>();
  const outPos: number[] = [];
  const outNor: number[] = [];
  const outIdx: number[] = [];
  const pSize = g.positionSize;
  const nSize = g.normalSize;
  const nScale = g.normals instanceof Int8Array ? 127 : 32767;
  const q = g.quant;

  for (let k = offset; k < offset + count; k++) {
    const vi = g.indices[k];
    let mapped = vertMap.get(vi);
    if (mapped === undefined) {
      mapped = outPos.length / 3;
      vertMap.set(vi, mapped);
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
  private dist = 2.6;
  private targetDist = 2.6;
  private autoRotate = false;
  private xray = false;
  private wireframe = false;
  private highlightedConcept = -1;

  private currentPlan: Plan | null = null;
  private currentAtlas: Atlas | null = null;
  private currentGeom: AtlasGeometry | null = null;
  private currentLinks: readonly FlowLink[] = [];
  private currentIndex = -1;

  private readonly onKeyDown = (e: KeyboardEvent): void => {
    if (!this.backdrop) return;
    if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      this.close();
    } else if (e.key === "ArrowLeft" || e.key === "[") {
      if (this.currentPlan && this.currentIndex >= 0) {
        e.preventDefault();
        const n = this.currentPlan.layers.length;
        this.switchTo((this.currentIndex - 1 + n) % n);
      }
    } else if (e.key === "ArrowRight" || e.key === "]") {
      if (this.currentPlan && this.currentIndex >= 0) {
        e.preventDefault();
        const n = this.currentPlan.layers.length;
        this.switchTo((this.currentIndex + 1) % n);
      }
    }
  };

  constructor(private readonly cb: DetailPopupCallbacks) {}

  get isOpen(): boolean {
    return this.backdrop !== null;
  }

  private tr(key: AtlasKey, vars?: Record<string, string | number>): string {
    return at(this.cb.locale(), key, vars);
  }

  open(plan: Plan, layerIndex: number, atlas: Atlas, geometry: AtlasGeometry, links: readonly FlowLink[]): void {
    this.currentPlan = plan;
    this.currentAtlas = atlas;
    this.currentGeom = geometry;
    this.currentLinks = links;
    this.currentIndex = layerIndex;
    this.highlightedConcept = -1;
    this.autoRotate = false;
    this.xray = false;
    this.wireframe = false;

    this.disposeViewer();
    if (!this.backdrop) {
      this.backdrop = createEl("div", "split-popup-backdrop");
      this.backdrop.addEventListener("pointerdown", (e) => {
        if (e.target === this.backdrop) this.close();
      });
      document.body.appendChild(this.backdrop);
      window.addEventListener("keydown", this.onKeyDown, true);
    }
    this.renderModal();
  }

  private switchTo(layerIndex: number): void {
    if (!this.currentPlan || !this.currentAtlas || !this.currentGeom) return;
    this.open(this.currentPlan, layerIndex, this.currentAtlas, this.currentGeom, this.currentLinks);
  }

  close(): void {
    this.disposeViewer();
    this.backdrop?.remove();
    this.backdrop = null;
    this.modal = null;
    this.currentPlan = null;
    this.currentIndex = -1;
    window.removeEventListener("keydown", this.onKeyDown, true);
  }

  private disposeViewer(): void {
    cancelAnimationFrame(this.raf);
    this.raf = 0;
    this.resizeObs?.disconnect();
    this.resizeObs = null;
    for (const item of this.entries) {
      item.mesh.geometry.dispose();
      (item.mesh.material as THREE.Material).dispose();
    }
    this.entries = [];
    this.renderer?.dispose();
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
    const otherLang = "text" in layer.label ? layer.label.text[locale === "vi" ? "en" : "vi"] : "";

    this.backdrop.textContent = "";
    const modal = createEl("div", "split-popup");
    modal.setAttribute("role", "dialog");
    modal.setAttribute("aria-modal", "true");
    modal.setAttribute("aria-label", layerName);
    this.modal = modal;

    // Header (draggable)
    const head = createEl("header", "split-popup-head");
    const titleWrap = createEl("div", "split-popup-title");
    const badge = createEl("span", "split-popup-num", String(this.currentIndex + 1));
    badge.style.setProperty("--c", rgbCss(layer.color));
    const headings = createEl("div", "split-popup-headings");
    const h2 = createEl("h2", "", layerName);
    const sub = createEl(
      "small",
      "",
      [otherLang, `${this.currentIndex + 1}/${plan.layers.length}`, this.tr("insp.parts", { n: layer.els.length })].filter(Boolean).join(" · "),
    );
    headings.append(h2, sub);
    titleWrap.append(badge, headings);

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
    nav.append(
      mkBtn("sp-icon-btn", ICON.prev, this.tr("split.prev"), () => this.switchTo((this.currentIndex - 1 + n) % n)),
      mkBtn("sp-icon-btn", ICON.next, this.tr("split.next"), () => this.switchTo((this.currentIndex + 1) % n)),
      mkBtn("sp-icon-btn close", ICON.close, this.tr("practice.close"), () => this.close()),
    );
    head.append(titleWrap, nav);
    this.enableHeaderDrag(head, modal);

    // Body: 3D viewer left + structured info right
    const body = createEl("div", "split-popup-body");

    // Left: interactive 3D stage
    const stageWrap = createEl("div", "split-popup-stage");
    const canvas = createEl("canvas", "split-popup-canvas");
    const hint = createEl("div", "split-popup-hint", this.tr("split.popupDragHint"));

    // View presets bar (top-left of 3D stage)
    const viewsBar = createEl("div", "split-popup-views");
    const viewPresets: [string, number, number, AtlasKey][] = [
      ["A", 0, 0.08, "view.front"],
      ["P", Math.PI, 0.08, "view.back"],
      ["L", Math.PI / 2, 0.08, "view.left"],
      ["R", -Math.PI / 2, 0.08, "view.right"],
    ];
    for (const [letter, y, p, key] of viewPresets) {
      const vb = createEl("button", "sp-view-pill", letter);
      vb.type = "button";
      vb.title = this.tr(key);
      vb.addEventListener("click", () => {
        this.targetYaw = y;
        this.targetPitch = p;
      });
      viewsBar.append(vb);
    }

    // Bottom 3D toolbar
    const toolsBar = createEl("div", "split-popup-tools");
    const btnAuto = mkBtn("sp-tool-btn", ICON.rotate, this.tr("split.popupAutoRotate"), () => {
      this.autoRotate = !this.autoRotate;
      btnAuto.classList.toggle("on", this.autoRotate);
    });
    const btnXray = mkBtn("sp-tool-btn", ICON.xray, this.tr("tool.xray"), () => {
      this.xray = !this.xray;
      btnXray.classList.toggle("on", this.xray);
      this.updateMaterials();
    });
    const btnWire = mkBtn("sp-tool-btn", ICON.wire, this.tr("split.popupWireframe"), () => {
      this.wireframe = !this.wireframe;
      btnWire.classList.toggle("on", this.wireframe);
      this.updateMaterials();
    });
    const btnZoomOut = mkBtn("sp-tool-btn", ICON.zoomOut, this.tr("zoom.out"), () => {
      this.targetDist = Math.min(5.2, this.targetDist * 1.2);
    });
    const btnZoomIn = mkBtn("sp-tool-btn", ICON.zoomIn, this.tr("zoom.in"), () => {
      this.targetDist = Math.max(1.1, this.targetDist / 1.2);
    });
    const btnReset = mkBtn("sp-tool-btn", ICON.reset, this.tr("tool.reset"), () => {
      this.targetYaw = 0.4;
      this.targetPitch = 0.16;
      this.targetDist = 2.6;
      this.highlightedConcept = -1;
      this.updateMaterials();
      this.syncPartButtons();
    });
    toolsBar.append(btnAuto, btnXray, btnWire, btnZoomOut, btnZoomIn, btnReset);
    stageWrap.append(canvas, viewsBar, hint, toolsBar);

    // Right: anatomical notes, connected flows, constituent parts, actions
    const info = createEl("div", "split-popup-info");

    if (layer.note) {
      const sec = createEl("section", "sp-sec");
      sec.append(createEl("h3", "", this.tr("split.popupNotes")), createEl("p", "sp-note-text", layer.note[locale]));
      info.append(sec);
    }

    // Connected flows
    const relatedFlows = this.currentLinks.filter((l) => l.from === this.currentIndex || l.to === this.currentIndex);
    if (relatedFlows.length) {
      const sec = createEl("section", "sp-sec");
      sec.append(createEl("h3", "", this.tr("split.links")));
      const ul = createEl("ul", "sp-flow-list");
      for (const fl of relatedFlows) {
        const li = createEl("li");
        li.style.setProperty("--k", this.cb.linkColor(fl.kind));
        const fromName = this.cb.nameOfLayer(plan.layers[fl.from]);
        const toName = this.cb.nameOfLayer(plan.layers[fl.to]);
        li.append(createEl("b", "", `${fromName} → ${toName}`), createEl("span", "", fl.text[locale]));
        ul.append(li);
      }
      sec.append(ul);
      info.append(sec);
    }

    // Constituent sub-structures
    const conceptCounts = new Map<number, number>();
    for (const e of layer.els) {
      const ci = atlas.conceptOf(e);
      conceptCounts.set(ci, (conceptCounts.get(ci) ?? 0) + 1);
    }
    const parts = [...conceptCounts.entries()].sort((a, b) => b[1] - a[1]);
    if (parts.length) {
      const sec = createEl("section", "sp-sec sp-sec-parts");
      sec.append(createEl("h3", "", `${this.tr("split.popupParts")} (${parts.length})`));
      const list = createEl("div", "sp-parts-list");
      for (const [ci] of parts) {
        const chip = createEl("button", "sp-part-chip", this.cb.nameOf(ci));
        chip.type = "button";
        chip.dataset.ci = String(ci);
        chip.addEventListener("click", () => {
          this.highlightedConcept = this.highlightedConcept === ci ? -1 : ci;
          this.updateMaterials();
          this.syncPartButtons();
          this.cb.onSelectConcept(ci);
        });
        list.append(chip);
      }
      sec.append(list);
      info.append(sec);
    }

    // Footer actions
    const actions = createEl("div", "split-popup-actions");
    const btnFull = createEl("button", "sp-action-btn primary");
    btnFull.type = "button";
    btnFull.innerHTML = `${svg(ICON.expand)}<span>${this.tr("split.popupFullView")}</span>`;
    btnFull.addEventListener("click", () => {
      const idx = this.currentIndex;
      this.close();
      this.cb.onOpenFull(idx);
    });
    const btnComment = createEl("button", "sp-action-btn");
    btnComment.type = "button";
    btnComment.innerHTML = `${svg(ICON.comment)}<span>${this.tr("comments.addForLayer")}</span>`;
    btnComment.addEventListener("click", () => {
      const idx = this.currentIndex;
      this.close();
      this.cb.onComment(idx, layerName);
    });
    actions.append(btnFull, btnComment);
    info.append(actions);

    body.append(stageWrap, info);
    modal.append(head, body);
    this.backdrop.append(modal);

    this.initViewer(canvas, stageWrap, plan, layer, atlas, this.currentGeom);
  }

  private syncPartButtons(): void {
    if (!this.modal) return;
    for (const b of this.modal.querySelectorAll<HTMLButtonElement>(".sp-part-chip")) {
      b.classList.toggle("on", Number(b.dataset.ci) === this.highlightedConcept);
    }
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

    this.entries = [];
    for (const elIndex of layer.els) {
      const m = atlas.elements[elIndex];
      const geo = buildElementGeometry(geometry, m.o, m.n, center);
      const col = plan.colors.get(elIndex) ?? elementColor(atlas, elIndex);
      const baseColor = new THREE.Color(col[0], col[1], col[2]);
      const mat = new THREE.MeshStandardMaterial({
        color: baseColor.clone(),
        roughness: 0.44,
        metalness: 0.06,
        side: THREE.DoubleSide,
      });
      const mesh = new THREE.Mesh(geo, mat);
      group.add(mesh);
      this.entries.push({ elIndex, conceptIndex: atlas.conceptOf(elIndex), mesh, baseColor });
    }

    this.yaw = this.targetYaw = 0.4;
    this.pitch = this.targetPitch = 0.16;
    this.dist = this.targetDist = 2.6;

    // Orbit, zoom, and raycast picking on the mini-canvas
    const raycaster = new THREE.Raycaster();
    let pointer: { x: number; y: number; moved: boolean } | null = null;

    canvas.addEventListener("pointerdown", (e) => {
      if (e.button !== 0) return;
      canvas.setPointerCapture(e.pointerId);
      pointer = { x: e.clientX, y: e.clientY, moved: false };
    });
    canvas.addEventListener("pointermove", (e) => {
      if (!pointer) return;
      const dx = e.clientX - pointer.x;
      const dy = e.clientY - pointer.y;
      if (!pointer.moved && Math.hypot(dx, dy) > 3) pointer.moved = true;
      if (pointer.moved) {
        this.targetYaw -= dx * 0.009;
        this.targetPitch = Math.max(-1.42, Math.min(1.42, this.targetPitch + dy * 0.009));
        pointer.x = e.clientX;
        pointer.y = e.clientY;
      }
    });
    const endPointer = (e: PointerEvent): void => {
      if (!pointer) return;
      const wasClick = !pointer.moved;
      pointer = null;
      if (wasClick && this.camera && this.entries.length) {
        const rect = canvas.getBoundingClientRect();
        const ndc = new THREE.Vector2(
          ((e.clientX - rect.left) / Math.max(1, rect.width)) * 2 - 1,
          -((e.clientY - rect.top) / Math.max(1, rect.height)) * 2 + 1,
        );
        raycaster.setFromCamera(ndc, this.camera);
        const hits = raycaster.intersectObjects(this.entries.map((x) => x.mesh), false);
        if (hits.length) {
          const entry = this.entries.find((x) => x.mesh === hits[0].object);
          if (entry) {
            this.highlightedConcept = this.highlightedConcept === entry.conceptIndex ? -1 : entry.conceptIndex;
            this.updateMaterials();
            this.syncPartButtons();
            this.cb.onSelectConcept(entry.conceptIndex);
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
        this.targetDist = Math.max(1.1, Math.min(5.2, this.targetDist * Math.exp(e.deltaY * 0.0012)));
      },
      { passive: false },
    );

    const resize = (): void => {
      const w = Math.max(1, container.clientWidth);
      const h = Math.max(1, container.clientHeight);
      renderer.setSize(w, h, false);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
    };
    resize();
    this.resizeObs = new ResizeObserver(resize);
    this.resizeObs.observe(container);

    const tick = (): void => {
      if (!this.renderer || !this.scene || !this.camera) return;
      if (this.autoRotate) this.targetYaw += 0.008;
      this.yaw += (this.targetYaw - this.yaw) * 0.16;
      this.pitch += (this.targetPitch - this.pitch) * 0.16;
      this.dist += (this.targetDist - this.dist) * 0.16;

      const cp = Math.cos(this.pitch);
      this.camera.position.set(
        this.dist * cp * Math.sin(this.yaw),
        this.dist * Math.sin(this.pitch),
        this.dist * cp * Math.cos(this.yaw),
      );
      this.camera.lookAt(0, 0, 0);
      this.renderer.render(this.scene, this.camera);
      this.raf = requestAnimationFrame(tick);
    };
    tick();
  }

  private updateMaterials(): void {
    const hi = this.highlightedConcept;
    for (const item of this.entries) {
      const mat = item.mesh.material as THREE.MeshStandardMaterial;
      const isLit = hi < 0 || item.conceptIndex === hi;
      mat.wireframe = this.wireframe;
      if (this.xray) {
        mat.transparent = true;
        mat.opacity = isLit ? 0.42 : 0.12;
        mat.depthWrite = false;
      } else if (hi >= 0 && !isLit) {
        mat.transparent = true;
        mat.opacity = 0.22;
        mat.depthWrite = false;
      } else {
        mat.transparent = false;
        mat.opacity = 1;
        mat.depthWrite = true;
      }
      mat.color.copy(item.baseColor);
      if (hi >= 0 && isLit) mat.emissive.copy(item.baseColor).multiplyScalar(0.18);
      else mat.emissive.setHex(0x000000);
      mat.needsUpdate = true;
    }
  }
}
