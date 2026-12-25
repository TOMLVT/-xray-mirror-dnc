/** What a structure is made of, step by step, down to its smallest pieces; nothing it has is left out. */

import { GENERIC_CLASS, type Atlas } from "./model";

export interface Part {
  /** The structure, or -1 for a group that has no name of its own in the atlas. */
  ci: number;
  /** For such a group: the layer its pieces are of, or null. */
  cat: string | null;
  els: number[];
  /** Structures that lie in it, although the atlas lists them beside it. */
  also?: number[];
}

/** More loose pieces than this are gathered by what they are (arteries, veins …). */
const LOOSE = 8;

/** All the groups a structure is in, at any distance. */
function above(atlas: Atlas, ci: number): Set<number> {
  const seen = new Set<number>();
  const next = [ci];
  for (let c = next.pop(); c !== undefined; c = next.pop()) {
    for (const p of atlas.parents(c, "partof")) {
      if (seen.has(p) || p === ci) continue;
      seen.add(p);
      next.push(p);
    }
  }
  return seen;
}

/** Out of these, the ones that are not already found inside another one. */
function outermost(atlas: Atlas, list: number[]): number[] {
  const left = new Set(list);
  for (const c of [...list].sort((a, b) => atlas.concepts[a].el.length - atlas.concepts[b].el.length)) {
    for (const p of above(atlas, c)) {
      if (!left.has(p)) continue;
      left.delete(c);
      break;
    }
  }
  return [...left];
}

/**
 * The atlas lists the tree of a set of vessels beside the system that has all its meshes (the systemic arterial tree
 * beside the systemic arterial system): it goes into that one. A larger one that is only a "zone" of what is there anyway is left out instead.
 */
function nest(atlas: Atlas, parts: Part[]): Part[] {
  const sets = new Map(parts.map((p) => [p, new Set(p.els)]));
  const within = (a: Part, b: Part): boolean => a.els.length < b.els.length && a.els.every((e) => sets.get(b)!.has(e));
  let left = parts.filter((p) => {
    if (!GENERIC_CLASS.test(atlas.concepts[p.ci].name.toLowerCase())) return true;
    return new Set(parts.filter((k) => within(k, p)).flatMap((k) => k.els)).size < p.els.length;
  });
  const trees = left.filter((p) => /\btree$/i.test(atlas.concepts[p.ci].name));
  for (const p of trees.sort((a, b) => a.els.length - b.els.length)) {
    const into = left.filter((k) => within(p, k)).sort((a, b) => a.els.length - b.els.length)[0];
    if (!into) continue;
    into.also = [...(into.also ?? []), p.ci, ...(p.also ?? [])];
    left = left.filter((k) => k !== p);
  }
  return left;
}

/** The parts one step down. `way` holds the structures passed on the way here, so that no loop goes on for ever. */
export function partsIn(atlas: Atlas, of: Part, way: ReadonlySet<number> = new Set()): Part[] {
  if (of.els.length < 2) return [];
  const inside = new Set(of.els);
  const passed = new Set(way);
  let kids: number[] = [];
  if (of.ci >= 0) {
    passed.add(of.ci);
    kids = [...atlas.concepts[of.ci].pc, ...(of.also ?? [])].filter((k) => !passed.has(k) && atlas.concepts[k].el.some((e) => inside.has(e)));
  } else if (of.cat === null) {
    // A layer is no structure of the atlas: it is made of whatever lies in it whole.
    kids = atlas.concepts.flatMap((c, i) => (!c.synthetic && c.el.length && c.el.every((e) => inside.has(e)) ? [i] : []));
  }
  const parts = nest(atlas, atlas.sortByName(outermost(atlas, [...new Set(kids)])).map((ci): Part => ({ ci, cat: null, els: atlas.concepts[ci].el.filter((e) => inside.has(e)) })));

  const held = new Set(parts.flatMap((p) => p.els));
  const loose = new Map<number, number[]>();
  for (const e of of.els) {
    const c = atlas.conceptOf(e);
    if (held.has(e) || c === of.ci) continue;
    loose.set(c, [...(loose.get(c) ?? []), e]);
  }
  const single = atlas.sortByName([...loose.keys()]).map((ci): Part => ({ ci, cat: null, els: loose.get(ci)! }));
  if (of.cat === null && parts.length && single.length > LOOSE) {
    const groups = new Map<string, number[]>();
    for (const e of single.flatMap((p) => p.els)) groups.set(atlas.elements[e].t, [...(groups.get(atlas.elements[e].t) ?? []), e]);
    for (const [cat, els] of groups) parts.push({ ci: -1, cat, els });
  } else parts.push(...single);

  // A single part that is all of it says nothing new: go on to what is in that one.
  if (parts.length === 1 && parts[0].els.length === of.els.length) return partsIn(atlas, parts[0], passed);
  return parts;
}
