// Works out how a structure comes apart: which meshes form which layer, and in what order.
import { baseName, type Atlas, type Rgb } from "../data/model";
import { LINKS, TISSUE_LINKS, type LinkKind, type LinkSpec } from "./links";
import { RECIPES, TISSUES, WALLS, type Bi, type Order, type Recipe, type WallText } from "./recipes";
import type { SplitSource } from "./sources";

export interface PlanLayer {
  id: string;
  /** Where the name comes from: written out, a tissue of the atlas, or a structure. */
  label: { text: Bi } | { cat: string } | { concept: number };
  note: Bi | null;
  els: number[];
  color: Rgb;
}

/** An arrow from one layer to another, by their places in the plan. */
export interface PlanLink {
  from: number;
  to: number;
  kind: LinkKind;
  text: Bi;
}

export interface Plan {
  ci: number;
  order: Order;
  layers: PlanLayer[];
  links: PlanLink[];
  sources: SplitSource[];
  /** Meshes the source files under this structure although they lie on the other side of the body. */
  strays: number[];
  /** Mesh colours that differ from the atlas ones. */
  colors: Map<number, Rgb>;
}

/** More pieces than this would be too small to read. */
export const MAX_LAYERS = 12;
const OTHER: Bi = { vi: "Phần khác", en: "Other parts" };
const GREY: Rgb = [0.66, 0.68, 0.7];

const elementName = (atlas: Atlas, e: number): string => atlas.concepts[atlas.elements[e].c].name.toLowerCase();

/** The arrows whose two ends are both among these layers. */
function linksOf(layers: PlanLayer[], specs: LinkSpec[] = []): PlanLink[] {
  const at = (id: string): number => layers.findIndex((l) => l.id === id);
  return specs.map(({ from, to, kind, text }) => ({ from: at(from), to: at(to), kind, text })).filter((l) => l.from >= 0 && l.to >= 0);
}

/**
 * Meshes the source files under a structure that should be left out when pulling it apart:
 * - FJ2409, a coarser duplicate of FJ2822 (liver segment VI) overlapping it almost identically;
 * - copies of right finger/toe bones lying on the other side of the body (unpatched BodyParts3D 4.3).
 */
export function straysOf(atlas: Atlas, ci: number): number[] {
  const { name, el } = atlas.concepts[ci];
  const out: number[] = [];
  if (el.length >= 2) {
    const dup = el.find((e) => atlas.elements[e].k === "FJ2409");
    if (dup !== undefined && el.some((e) => atlas.elements[e].k === "FJ2822")) out.push(dup);
  }
  if (!/\b(left|right)\b/i.test(name) || el.length < 3) return out;
  const x = (e: number): number => (atlas.elements[e].b[0] + atlas.elements[e].b[3]) / 2;
  const mid = el.map(x).sort((a, b) => a - b)[el.length >> 1];
  for (const e of el) if (Math.abs(x(e)) > 0.06 && Math.sign(x(e)) !== Math.sign(mid) && !out.includes(e)) out.push(e);
  return out;
}

function byRecipe(atlas: Atlas, ci: number, els: number[], r: Recipe): Plan | null {
  const colors = new Map<number, Rgb>();
  const layers: PlanLayer[] = r.layers.map((l) => ({ id: l.id, label: { text: l.name }, note: l.note, els: [], color: l.color }));
  const rest: number[] = [];
  for (const e of els) {
    const name = elementName(atlas, e);
    const i = r.layers.findIndex((l) => l.match.test(name) && !l.not?.test(name));
    if (i < 0) {
      rest.push(e);
      continue;
    }
    layers[i].els.push(e);
    colors.set(e, r.layers[i].tints?.find(([re]) => re.test(name))?.[1] ?? r.layers[i].color);
  }
  const found = layers.filter((l) => l.els.length);
  if (found.length < 2) return null;
  if (rest.length) {
    found.push({ id: "other", label: { text: OTHER }, note: null, els: rest, color: GREY });
  }
  return { ci, order: r.order, layers: found, links: linksOf(found, LINKS[r.id]), sources: r.sources, strays: [], colors };
}

function byTissue(atlas: Atlas, els: number[]): PlanLayer[] {
  return TISSUES.map(({ cat, note }) => ({
    id: cat,
    label: { cat },
    note,
    els: els.filter((e) => atlas.elements[e].t === cat),
    color: atlas.categories[cat]?.color ?? GREY,
  })).filter((l) => l.els.length);
}

/** The structure's own parts, each mesh going to the smallest part that holds it, from head to feet. */
function byPart(atlas: Atlas, ci: number, els: number[]): PlanLayer[] {
  const inside = new Set(els);
  const parts = new Map<number, number[]>();
  const kids = atlas.concepts[ci].pc
    .filter((k) => k !== ci && atlas.concepts[k].el.length && atlas.concepts[k].el.length < els.length)
    .sort((a, b) => atlas.concepts[a].el.length - atlas.concepts[b].el.length);
  const taken = new Set<number>();
  for (const k of kids) {
    const own = atlas.concepts[k].el.filter((e) => inside.has(e) && !taken.has(e));
    own.forEach((e) => taken.add(e));
    if (own.length) parts.set(k, own);
  }
  for (const e of els) {
    if (taken.has(e)) continue;
    const c = atlas.conceptOf(e);
    parts.set(c, [...(parts.get(c) ?? []), e]);
  }
  const height = (l: number[]): number => {
    const b = atlas.bbox(l)!;
    return b[1] + b[4];
  };
  return [...parts]
    .sort((a, b) => height(b[1]) - height(a[1]))
    .map(([k, own]) => ({ id: atlas.concepts[k].id, label: { concept: k }, note: null, els: own, color: atlas.categories[atlas.elements[own[0]].t]?.color ?? GREY }));
}

/** How a structure comes apart, or null when it is a single piece (or too many to lay out). */
export function planFor(atlas: Atlas, ci: number): Plan | null {
  const c = atlas.concepts[ci];
  if (!c || c.el.length < 2) return null;
  const strays = straysOf(atlas, ci);
  const plan = layersOf(atlas, ci, strays.length ? c.el.filter((e) => !strays.includes(e)) : c.el);
  return plan && { ...plan, strays };
}

function layersOf(atlas: Atlas, ci: number, els: number[]): Plan | null {
  const c = atlas.concepts[ci];
  const name = baseName(c.name);
  for (const r of RECIPES) {
    if (!r.applies.test(name)) continue;
    const plan = byRecipe(atlas, ci, els, r);
    if (plan) return plan;
  }
  const tissues = byTissue(atlas, els);
  // Only a region of the body has an outside and an inside in this sense; a set of vessels does not.
  const region = tissues.some((l) => ["skin", "fascia", "muscle"].includes(l.id)) && tissues.some((l) => l.id === "bone" || l.id === "organ");
  const tissuePlan: Plan = { ci, order: region ? "depth" : "kind", layers: tissues, links: region ? linksOf(tissues, TISSUE_LINKS) : [], sources: region ? ["skin", "muscle"] : [], strays: [], colors: new Map() };
  if (tissues.length >= 3) return tissuePlan;
  const parts = byPart(atlas, ci, els);
  if (parts.length >= 2 && parts.length <= MAX_LAYERS) return { ci, order: "region", layers: parts, links: [], sources: [], strays: [], colors: new Map() };
  return tissues.length === 2 ? tissuePlan : null;
}

/** Layers to describe in words when the atlas has the organ as one solid mesh. */
export function wallFor(atlas: Atlas, ci: number): WallText | null {
  const name = baseName(atlas.concepts[ci].name);
  return WALLS.find((w) => w.applies.test(name)) ?? null;
}
