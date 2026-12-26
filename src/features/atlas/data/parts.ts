/** What a structure is made of, step by step, down to its smallest pieces; nothing it has is left out. */

import { foundIn, wordsOf } from "./match";
import { GENERIC_CLASS, type Atlas } from "./model";
import { foldVi } from "./vi";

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

// ---- searching within a structure's constituent parts ----

export interface PartSearchNode {
  id: number;
  part: Part;
  parent: PartSearchNode | null;
  children: PartSearchNode[];
  /** Display names from the root's child down to this node (for breadcrumb tooltips). */
  pathNames: string[];
  name: string;
  other: string;
}

export interface PartSearchIndex {
  root: PartSearchNode;
  nodes: PartSearchNode[];
}

export interface PartSearchResult {
  total: number;
  tops: PartSearchNode[];
  matched: Set<number>;
  ways: Set<number>;
  best: PartSearchNode | null;
}

/** Lazily index every reachable part under `whole` so search stays fast and strictly scoped to this structure. */
export function indexParts(
  atlas: Atlas,
  whole: Part,
  nameOf: (p: Part) => string,
  otherOf: (p: Part) => string,
): PartSearchIndex {
  const nodes: PartSearchNode[] = [];
  const walk = (part: Part, parent: PartSearchNode | null, way: ReadonlySet<number>): PartSearchNode => {
    const name = nameOf(part);
    const other = otherOf(part);
    const node: PartSearchNode = {
      id: nodes.length,
      part,
      parent,
      children: [],
      pathNames: parent ? [...parent.pathNames, name] : [],
      name,
      other,
    };
    nodes.push(node);
    const nextWay = new Set(way);
    if (part.ci >= 0) nextWay.add(part.ci);
    for (const kid of partsIn(atlas, part, nextWay)) {
      node.children.push(walk(kid, node, nextWay));
    }
    return node;
  };
  const root = walk(whole, null, new Set());
  return { root, nodes };
}

/**
 * Search within an indexed part tree using the same English/Vietnamese (accented or plain) matching and
 * outline grouping rules as the main sidebar structure tree.
 */
export function searchParts(atlas: Atlas, index: PartSearchIndex, query: string): PartSearchResult {
  const q = query.replace(/\s+/g, " ").trim();
  if (!q) return { total: 0, tops: [], matched: new Set(), ways: new Set(), best: null };

  const terms = wordsOf(q);
  if (!terms.length) return { total: 0, tops: [], matched: new Set(), ways: new Set(), best: null };
  const qFolded = foldVi(q.toLowerCase());

  const ranked = atlas.filter(q);
  const rankByCi = new Map<number, number>();
  ranked.forEach((ci, idx) => rankByCi.set(ci, idx));

  const matchesText = (text: string): boolean => {
    if (!text) return false;
    return terms.every((t) => foundIn(text, t).length > 0);
  };

  const isExact = (n: PartSearchNode): boolean =>
    foldVi(n.name.toLowerCase()) === qFolded || (n.other !== "" && foldVi(n.other.toLowerCase()) === qFolded);

  const scoreNode = (n: PartSearchNode): number | null => {
    if (n.part.ci >= 0) {
      const rank = rankByCi.get(n.part.ci);
      if (rank !== undefined) return rank;
      if (matchesText(n.name) || matchesText(n.other)) return 100_000 + n.name.length;
      return null;
    }
    if (matchesText(n.name) || matchesText(n.other)) {
      return (isExact(n) ? -1000 : 50_000) + n.name.length;
    }
    return null;
  };

  const scored: { node: PartSearchNode; score: number }[] = [];
  for (let i = 1; i < index.nodes.length; i++) {
    const node = index.nodes[i];
    const s = scoreNode(node);
    if (s !== null) scored.push({ node, score: s });
  }
  if (!scored.length) {
    const rootScore = scoreNode(index.root);
    if (rootScore !== null) scored.push({ node: index.root, score: rootScore });
  }
  if (!scored.length) return { total: 0, tops: [], matched: new Set(), ways: new Set(), best: null };

  scored.sort((a, b) => a.score - b.score || a.node.pathNames.length - b.node.pathNames.length || a.node.id - b.node.id);
  const hits = scored.map((s) => s.node);
  const matched = new Set(hits.map((h) => h.id));

  const hasMatchedAncestor = (n: PartSearchNode): boolean => {
    for (let p = n.parent; p && p !== index.root; p = p.parent) {
      if (matched.has(p.id)) return true;
    }
    return false;
  };

  const isTop = new Set<number>();
  for (const h of hits) {
    if (isExact(h) || !hasMatchedAncestor(h)) isTop.add(h.id);
  }

  const topsSet = new Set<PartSearchNode>();
  const ways = new Set<number>();
  for (const h of hits) {
    const chain: PartSearchNode[] = [];
    for (let cur: PartSearchNode | null = h; cur && (cur !== index.root || isTop.has(cur.id)); cur = cur.parent) {
      chain.unshift(cur);
      if (isTop.has(cur.id)) break;
    }
    const top = chain[0] ?? h;
    topsSet.add(top);
    for (let i = 0; i < chain.length - 1; i++) ways.add(chain[i].id);
  }

  return { total: hits.length, tops: [...topsSet], matched, ways, best: hits[0] ?? null };
}
