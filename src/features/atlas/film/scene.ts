// Clinical films: what happens inside the body. Turns the film's values (lung collapse, mediastinal
// shift, heart rate ...) into movement and colour of the atlas meshes, and finds places on them.
import type { Atlas, Rgb } from "../data/model";
import type { AtlasGeometry, ElementFx } from "../viewer/renderer";
import { STRUCTURES } from "./cases";
import { type Anchor, type Ecg, type FilmCase, type NumKey } from "./timeline";

export type Vec3 = [number, number, number];

const COLOURS: Record<string, Rgb> = {
  heart: [1, 0.36, 0.36],
  rightCoronary: [1, 0.25, 0.2],
  aorta: [1, 0.3, 0.3],
  lungRight: [0.35, 0.8, 1],
  lungLeft: [0.35, 0.8, 1],
  trachea: [0.4, 0.95, 0.85],
  oesophagus: [1, 0.62, 0.25],
  stomach: [1, 0.62, 0.25],
  neckVeins: [0.45, 0.55, 1],
  cavaSuperior: [0.45, 0.55, 1],
  cavaInferior: [0.45, 0.55, 1],
  diaphragm: [0.8, 0.5, 0.95],
  epiglottis: [1, 0.55, 0.7],
  vocalFolds: [1, 0.95, 0.6],
  rib4: [1, 0.85, 0.35],
  rib5: [1, 0.85, 0.35],
  rightBronchus: [0.4, 0.95, 0.85],
  leftBronchus: [0.4, 0.95, 0.85],
  rightJugular: [0.35, 0.5, 1],
  rightCarotid: [1, 0.3, 0.3],
  thyroidCartilage: [0.5, 0.8, 1],
  cricoid: [0.4, 0.95, 0.7],
  thyroidGland: [0.85, 0.45, 0.4],
  spinalCord: [1, 0.85, 0.3],
  caudaEquina: [1, 0.95, 0.6],
  l3: [0.45, 0.85, 1],
  l4: [0.45, 0.85, 1],
  hipBones: [0.8, 0.7, 1],
};
/** Light adds up through a structure made of many meshes (a lung has hundreds), so those glow less each. */
const dimmer = (meshes: number): number => 1 / Math.max(1, Math.sqrt(meshes));
/** Landmarks that keep a hint of their colour even when the lesson is elsewhere. */
const ALWAYS_TINTED = new Set(["heart", "aorta", "lungRight", "lungLeft", "cavaSuperior", "cavaInferior", "neckVeins", "rightJugular", "rightCarotid", "spinalCord", "caudaEquina"]);
/** Broad smooth surfaces fill the picture with light: hold them back. */
const HOLD: Record<string, number> = { heart: 1.5, diaphragm: 0.22, stomach: 0.4, trachea: 0.5, oesophagus: 0.6, l1: 0.45, l2: 0.45, l3: 0.4, l4: 0.4, l5: 0.45, hipBones: 0.3, sacrum: 0.4, spinalCord: 1.6, caudaEquina: 0.6 };
const BONES = { l1: 1, l2: 1, l3: 1, l4: 1, l5: 1, hipBones: 1, sacrum: 1 };
const ISCHAEMIC: Rgb = [1, 0.2, 0.05];

/** Meshes of a structure in this atlas; empty when the atlas does not have it. */
export function resolve(atlas: Atlas, key: string): number[] {
  const out = new Set<number>();
  for (const entry of STRUCTURES[key] ?? []) {
    const ci = conceptOf(atlas, entry);
    if (ci >= 0) for (const e of atlas.concepts[ci].el) out.add(e);
  }
  return [...out];
}
const conceptOf = (atlas: Atlas, entry: string): number => entry.split(" ").map((id) => atlas.findById(id)).find((i) => i >= 0) ?? -1;
/** The atlas concept to open for a structure, or -1. */
export const conceptFor = (atlas: Atlas, key: string): number => conceptOf(atlas, STRUCTURES[key]?.[0] ?? "");

export interface SceneState {
  num: Record<NumKey, number>;
  ecg: Ecg;
  glow: string[];
  /** Heartbeats and breaths so far. */
  beats: number;
  breaths: number;
  t: number;
}

const rest = (): ElementFx => ({
  pivot: [0, 0, 0],
  scale: 1,
  shift: [0, 0, 0],
  shear: 0,
  inflate: 0,
  tint: [1, 1, 1],
  tintAmount: 0,
  spot: [0, 0, 0, 0],
  boost: 1.5,
  flow: 0,
});

/** A mesh point after an effect, matching the vertex shader. */
export function moved(p: Vec3, f: ElementFx): Vec3 {
  const bend = f.shear > 0 ? Math.max(0, Math.min(1, (f.pivot[1] - p[1]) / f.shear)) : 1;
  return [0, 1, 2].map((a) => f.pivot[a] + (p[a] - f.pivot[a]) * f.scale + f.shift[a] * bend) as Vec3;
}

export class Scene {
  private readonly els = new Map<string, number[]>();
  private readonly boxes = new Map<string, number[] | null>();
  private readonly found = new Map<string, Vec3 | null>();
  readonly fx: (ElementFx | undefined)[];
  /** Meshes on show, and the same without the surrounding layers, for looking into the throat. */
  readonly visible: Uint8Array;
  readonly bare: Uint8Array;
  private readonly fxOf = new Map<string, ElementFx>();

  constructor(
    private readonly atlas: Atlas,
    private readonly geo: AtlasGeometry,
    film: FilmCase,
  ) {
    const n = atlas.elements.length;
    this.fx = new Array<ElementFx | undefined>(n);
    this.visible = new Uint8Array(n);
    this.bare = new Uint8Array(n);
    const layers = new Set(film.layers);
    atlas.elements.forEach((e, i) => (this.visible[i] = layers.has(e.t) ? 1 : 0));
    // Later entries win where two structures share meshes (the coronary arteries are part of the heart).
    for (const key of [...film.show, "rib4", "rib5"]) {
      const f = rest();
      this.fxOf.set(key, f);
      for (const e of this.meshes(key)) {
        this.fx[e] = f;
        this.visible[e] = 1;
        if (film.show.includes(key)) this.bare[e] = 1;
      }
    }
  }

  meshes(key: string): number[] {
    let v = this.els.get(key);
    if (!v) this.els.set(key, (v = resolve(this.atlas, key)));
    return v;
  }

  private box(key: string): number[] | null {
    if (!this.boxes.has(key)) this.boxes.set(key, this.atlas.bbox(this.meshes(key)));
    return this.boxes.get(key)!;
  }

  private inBox(key: string, at: Vec3): Vec3 | null {
    const b = this.box(key);
    return b && ([0, 1, 2].map((a) => b[a] + (b[a + 3] - b[a]) * at[a]) as Vec3);
  }

  // ---- places ----

  private points(key: string): Vec3[] {
    const { positions: p, positionSize: size, indices, quant } = this.geo;
    const seen = new Set<number>();
    const out: Vec3[] = [];
    const unit = p instanceof Uint16Array ? 1 / 65535 : 1;
    for (const e of this.meshes(key)) {
      const { o, n } = this.atlas.elements[e];
      for (let i = o; i < o + n; i++) {
        const v = indices[i];
        if (seen.has(v)) continue;
        seen.add(v);
        out.push([0, 1, 2].map((a) => (quant?.min[a] ?? 0) + p[v * size + a] * unit * (quant?.extent[a] ?? 1)) as Vec3);
      }
    }
    return out;
  }

  /** Where an anchor is at rest. */
  private find(a: Anchor): Vec3 | null {
    if ("at" in a) return this.inBox(a.s, a.at);
    if ("between" in a || "from" in a) return null; // place() works these out from their parts
    if ("along" in a) {
      const b = this.box(a.s);
      if (!b) return null;
      const y = b[1] + (b[4] - b[1]) * a.along;
      const pts = this.points(a.s);
      // Widen the slice until it holds something: simplified meshes have few vertices.
      for (let half = 0.004; half < 0.2; half *= 1.6) {
        const near = pts.filter((p) => Math.abs(p[1] - y) < half);
        if (near.length >= 6) return mean(near);
      }
      return null;
    }
    const ribs = a.ribs.map((r) => this.ribPoint(r, a.line));
    return ribs[0] && ribs[1] ? mean([ribs[0], ribs[1]]) : null;
  }

  /** Outer face of a right rib where it crosses a line on the chest wall. */
  private ribPoint(key: string, line: "anteriorAxillary" | "midclavicular"): Vec3 | null {
    const b = this.box(key);
    if (!b) return null;
    const midZ = (b[2] + b[5]) / 2;
    const pts = this.points(key);
    let near: Vec3[];
    if (line === "midclavicular") {
      const x = this.inBox("clavicleRight", [0.5, 0.5, 0.5])?.[0] ?? b[0] * 0.55;
      near = pts.filter((p) => Math.abs(p[0] - x) < 0.01 && p[2] > midZ);
    } else {
      // The anterior axillary line lies about 30 degrees in front of the side of the chest.
      near = pts.filter((p) => p[0] < 0 && Math.abs(Math.atan2(p[2] - midZ, -p[0]) - Math.PI / 6) < 0.16);
    }
    return near.length ? mean(near) : null;
  }

  /** Where an anchor is now, following the organ it belongs to. */
  place(a: Anchor): Vec3 | null {
    if ("from" in a) {
      const p = this.place(a.from);
      return p && ([0, 1, 2].map((i) => p[i] + a.by[i]) as Vec3);
    }
    if ("between" in a) {
      const [p, q] = a.between.map((x) => this.place(x));
      return p && q ? mean([p, q]) : null;
    }
    const key = JSON.stringify(a);
    if (!this.found.has(key)) this.found.set(key, this.find(a));
    const p = this.found.get(key)!;
    if (!p || !("s" in a) || ("still" in a && a.still)) return p;
    const f = this.fxOf.get(a.s) ?? (a.s === "neckVeinRight" ? this.fxOf.get("neckVeins") : undefined);
    return f ? moved(p, f) : p;
  }

  // ---- the body, moment by moment ----

  update(s: SceneState): void {
    const { num } = s;
    const glow = new Set(s.glow);
    for (const [key, f] of this.fxOf) {
      Object.assign(f, rest());
      const many = dimmer(this.meshes(key).length);
      f.tint = COLOURS[key] ?? [0.6, 0.9, 1];
      f.tintAmount = glow.has(key) ? 0.9 : ALWAYS_TINTED.has(key) ? 0.35 : 0;
      f.boost = glow.has(key) ? 1.1 * many * (HOLD[key] ?? 1) : ALWAYS_TINTED.has(key) ? 0.8 * many : key in BONES ? HOLD[key] : 1;
    }
    const set = (key: string, change: Partial<ElementFx>): void => {
      const f = this.fxOf.get(key);
      if (f) Object.assign(f, change);
    };

    // Lungs: each breath swells them about the hilum; the right one can collapse onto it.
    const breath = (0.5 - 0.5 * Math.cos(2 * Math.PI * s.breaths)) * num.vent * 0.05;
    set("lungRight", { pivot: this.inBox("lungRight", [0.78, 0.55, 0.45]) ?? [0, 0, 0], scale: (1 - 0.52 * num.collapse) * (1 + breath * (1 - num.collapse)) });
    set("lungLeft", { pivot: this.inBox("lungLeft", [0.22, 0.55, 0.45]) ?? [0, 0, 0], scale: (1 + breath) * (1 - 0.1 * num.shift), shift: [0.014 * num.shift, 0, 0] });

    // Heart: squeezes just after the R wave.
    const x = s.beats - Math.floor(s.beats);
    const squeeze = Math.exp(-(((x - 0.46) / 0.11) ** 2)) * 0.075;
    const heart = { pivot: this.inBox("heart", [0.5, 0.5, 0.5]) ?? ([0, 0, 0] as Vec3), scale: 1 - squeeze, shift: [0.03 * num.shift, 0, 0] as Vec3 };
    set("heart", heart);
    set("rightCoronary", heart);

    // Starved muscle on the underside of the heart. Shown together with the artery.
    if (glow.has("rightCoronary") && num.ischaemia > 0.02) {
      const p = this.inBox("heart", [0.58, 0.1, 0.5]);
      if (p) set("heart", { tint: ISCHAEMIC, tintAmount: Math.min(1, 0.45 + num.ischaemia), spot: [...p, 0.03 + 0.035 * num.ischaemia], boost: 2.4 * dimmer(this.meshes("heart").length) });
    }

    // Blood: pulses run out along the arteries and back along the great veins, one per beat.
    const great = { shift: [0.018 * num.shift, 0, 0] as Vec3 };
    set("aorta", { ...great, flow: 1 });
    set("cavaSuperior", { ...great, flow: -1, inflate: -0.003 * num.shift });
    set("cavaInferior", { ...great, flow: -1, inflate: -0.003 * num.shift });
    set("rightCoronary", { flow: num.ischaemia < 0.4 && s.ecg === "sinus" ? 1 : 0 });
    set("rightCarotid", { flow: 1 });
    set("rightJugular", { flow: -1 });
    set("neckVeins", { inflate: 0.0035 * num.jvd });

    const tr = this.box("trachea");
    if (tr) set("trachea", { pivot: [(tr[0] + tr[3]) / 2, tr[4], (tr[2] + tr[5]) / 2], shear: tr[4] - tr[1], shift: [0.02 * num.shift, 0, 0] });
  }

  /** Centre of the heart: where the blood pulses start. */
  heartCentre(): Vec3 {
    return this.place({ s: "heart", at: [0.5, 0.5, 0.5] }) ?? [0, 0, 0];
  }

  /** A needle or drain through the chest wall: [outside end, tip]. */
  needle(length: number, inside: number): Vec3[] {
    const p = this.place({ ribs: ["rib4", "rib5"], line: "anteriorAxillary" });
    if (!p) return [];
    const r = Math.hypot(p[0], p[2]) || 1;
    const out: Vec3 = [p[0] / r, 0, p[2] / r];
    const at = (d: number): Vec3 => [p[0] + out[0] * d, p[1], p[2] + out[2] * d];
    return [at(length), at(-inside)];
  }
}

const mean = (ps: Vec3[]): Vec3 => [0, 1, 2].map((a) => ps.reduce((s, p) => s + p[a], 0) / ps.length) as Vec3;

export interface Label {
  x: number;
  y: number;
  side: "left" | "right";
  top: number;
}

/** Put labels in a column on the side their point is on, in the points' order, without overlaps. */
export function layoutLabels(points: { x: number; y: number; height: number }[], width: number, top: { left: number; right: number }, bottom: number, gap = 10): Label[] {
  const out: Label[] = points.map((p) => ({ x: p.x, y: p.y, side: p.x < width / 2 ? "left" : "right", top: 0 }));
  for (const side of ["left", "right"] as const) {
    const col = out.map((l, i) => ({ l, h: points[i].height })).filter((c) => c.l.side === side).sort((a, b) => a.l.y - b.l.y);
    let y = top[side];
    for (const c of col) {
      c.l.top = Math.max(y, c.l.y - c.h / 2);
      y = c.l.top + c.h + gap;
    }
    // Too low: push the column up from the bottom.
    let limit = bottom;
    for (const c of col.reverse()) {
      if (c.l.top + c.h > limit) c.l.top = Math.max(top[side], limit - c.h);
      limit = c.l.top - gap;
    }
  }
  return out;
}
