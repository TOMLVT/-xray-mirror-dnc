#!/usr/bin/env node
// Builds the BodyParts3D catalogue (public/atlas/bp3d-catalog/) shown by the "BodyParts3D catalogue" page of the
// atlas, from the answers of the source site's own endpoints (https://lifesciencedb.jp/bp3d/).
//
//   node tools/build-bp3d-catalog.mjs --raw <cache dir> [--out public/atlas/bp3d-catalog] [--only 4.3,heart5.0i]
//
// Answers are kept in the cache dir, so a second run asks the site for nothing. Nothing is corrected or guessed here:
// names, ids, volumes, boxes, densities and the "unique" flag are what the site returns. The build stops when the
// site's own segment table (counts by body segment and volume) cannot be reproduced from the packed data.
import fs from "node:fs";
import path from "node:path";
import { SEGMENTS, VOLUMES, segmentOf, volumeOf } from "../src/features/atlas/catalog/rules.mjs";

const args = {};
for (let i = 2; i < process.argv.length; i += 2) args[process.argv[i].slice(2)] = process.argv[i + 1];
if (!args.raw) {
  console.error("usage: node tools/build-bp3d-catalog.mjs --raw <cache dir> [--out <dir>] [--only <versions>]");
  process.exit(2);
}
const RAW = args.raw;
const OUT = args.out ?? "public/atlas/bp3d-catalog";
const SITE = "https://lifesciencedb.jp/bp3d/";
const REPO = "https://api.github.com/repos/Kevin-Mattheus-Moerman/BodyParts3D/git/trees/HEAD?recursive=1";
/** The site's numbers for its two ways of organising FMA concepts. */
const TREES = { isa: 3, partof: 4 };
/** The site's system filters, in the order used by `system` below (0: in none of them). */
const GROUPS = ["FMA5018", "FMA5022", "FMA3710", "other.obo"];

fs.mkdirSync(RAW, { recursive: true });
fs.mkdirSync(OUT, { recursive: true });

async function cached(name, get) {
  const f = path.join(RAW, `${name}.json`);
  if (fs.existsSync(f)) return JSON.parse(fs.readFileSync(f, "utf8"));
  console.log(`  asking for ${name}`);
  const data = await get();
  fs.writeFileSync(f, JSON.stringify(data));
  return data;
}
async function post(cgi, params) {
  const r = await fetch(SITE + cgi, { method: "POST", body: new URLSearchParams(params), signal: AbortSignal.timeout(500_000) });
  if (!r.ok) throw new Error(`${cgi}: ${r.status}`);
  return r.json();
}
const asked = (v, t) => ({
  lng: "en", version: v.tgi_version, t_type: t, bul_id: t, cb_id: v.cb_id, ci_id: v.ci_id, md_id: v.md_id, mr_id: v.mr_id, mv_id: v.mv_id,
});
const bound = (x) => x ?? null;
const siteSegments = JSON.stringify([
  ...SEGMENTS.map((s) => ({ disp: s.id, value: s.id, zmin: bound(s.min), zmax: bound(s.max) })),
  { disp: "HUL", value: "HUL", zmin: "[1431.1,914.2,null]", zmax: "[null,1431.1,914.2]" },
  { disp: "ANY", value: "ANY", zmin: null, zmax: null },
]);
// The site only counts a column it knows by this name.
const COLUMNS = ["inf-01", "01-1", "1-10", "10-100", "100-inf"];
const siteVolumes = JSON.stringify([
  ...VOLUMES.map((c, i) => ({ disp: COLUMNS[i], value: COLUMNS[i], min: bound(c.min), max: bound(c.max) })),
  { disp: "any", value: "any", min: null, max: null },
]);

/** The site's own table: rows H, U, L, HUL, ANY; columns the five volumes and "any". */
async function siteTable(v, t, group) {
  const d = await cached(`table_${v.tgi_version}_${t}_${group || "all"}`, () =>
    post("get-zrange-object.cgi", { ...asked(v, t), position: "front", sorttype: "volume", filter: group, segments: siteSegments, cuboid_volumes: siteVolumes, primitive: "false" }));
  const row = (s) => d.segments.find((x) => x.value === s).totals.map((x) => x.total);
  return { ids: d.records, table: ["H", "U", "L", "HUL", "ANY"].map(row) };
}

async function details(v, t, ids) {
  return cached(`full_${v.tgi_version}_${t}`, async () => {
    const ask = async (unique, list) =>
      (await post("get-contents.cgi", { ...asked(v, t), position: "front", sorttype: "volume", degenerate_same_shape_icons: String(unique), fma_ids: JSON.stringify(list) })).images;
    const uniq = await ask(true, ids);
    const have = new Set(uniq.map((r) => r.f_id));
    const rest = ids.filter((i) => !have.has(i));
    return { uniq, other: rest.length ? await ask(false, rest) : [] };
  });
}

/** [3,4,5,9] -> [3,3,9,1]: start and length of each run. */
function runs(list) {
  const out = [];
  for (const x of [...list].sort((a, b) => a - b)) {
    if (out.length && out.at(-2) + out.at(-1) === x) out[out.length - 1]++;
    else out.push(x, 1);
  }
  return out;
}
const natural = new Intl.Collator("en", { numeric: true }).compare;
const text = (s) => (typeof s === "string" ? s.replace(/\s+/g, " ").trim() : "") || undefined;

async function build(v, tree) {
  const t = TREES[tree];
  const name = `${v.tgi_version}/${tree}`;
  const list = await cached(`list_${v.tgi_version}_${t}`, () => post("get-contents-list.cgi", { ...asked(v, t), start: 0, limit: 20000 }));
  const ids = list.records.map((r) => r.f_id);
  const full = await details(v, t, ids);
  const uniq = new Set(full.uniq.map((r) => r.f_id));
  const recs = new Map([...full.uniq, ...full.other].map((r) => [r.f_id, r]));
  if (recs.size !== ids.length || !ids.every((i) => recs.has(i))) throw new Error(`${name}: ${ids.length} concepts listed, ${recs.size} described`);

  const system = new Map();
  const tables = { all: (await siteTable(v, t, "")).table };
  for (const [i, g] of GROUPS.entries()) {
    const s = await siteTable(v, t, g);
    tables[g] = s.table;
    for (const id of s.ids) {
      if (system.has(id)) throw new Error(`${name}: ${id} is in two systems`);
      system.set(id, i + 1);
    }
  }

  const elements = [...new Set([...recs.values()].flatMap((r) => r.used_parts.split(",")))].sort(natural);
  const at = new Map(elements.map((e, i) => [e, i]));
  const shapes = [];
  const shapeOf = new Map();
  let noPicture = 0;
  const rows = [...recs.values()]
    .sort((a, b) => b.volume - a.volume || natural(a.f_id, b.f_id))
    .map((r) => {
      const parts = runs(r.used_parts.split(",").map((e) => at.get(e)));
      const key = parts.join();
      if (!shapeOf.has(key)) shapeOf.set(key, shapes.push(parts) - 1);
      const n = r.f_id.slice(3);
      const src = r.src?.replace(/\?.*/, "") ?? "";
      const picture = src === `bp3d_images/${v.tgi_renderer_version}/${t}/FMA/${n.slice(0, 2)}/${n.slice(2, 4)}/${r.f_id}_front_120x120.png`;
      if (!picture) noPicture++;
      if (!/^FMA\d+(-[A-Z])?$/.test(r.f_id) || !/^BP\d+$/.test(r.b_id)) throw new Error(`${name}: unexpected id ${r.f_id} ${r.b_id}`);
      const more = { ta: text(r.taid), la: text(r.name_l), ja: text(r.name_j), syn: text(r.syn_e), def: text(r.def_e), space: r.physical?.startsWith("immaterial") ? 1 : undefined, nopic: picture ? undefined : 1 };
      return [
        /^\d+$/.test(n) ? Number(n) : n, Number(r.b_id.slice(2)), text(r.name_e), system.get(r.f_id) ?? 0, r.volume,
        [r.xmin, r.xmax, r.ymin, r.ymax, r.zmin, r.zmax], r.density, r.density_ends_num, r.primitive ? 1 : 0,
        shapeOf.get(key), uniq.has(r.f_id) ? 1 : 0, ...(Object.values(more).some((x) => x !== undefined) ? [more] : []),
      ];
    });

  // Every shape must have exactly one concept the site keeps when "Show only Unique models" is on.
  const kept = new Array(shapes.length).fill(0);
  for (const r of rows) kept[r[9]] += r[10];
  if (kept.some((k) => k !== 1)) throw new Error(`${name}: "unique" is not one concept per shape`);
  for (const [i, g] of ["all", ...GROUPS].entries()) {
    const mine = Array.from({ length: 5 }, () => new Array(6).fill(0));
    for (const r of rows) {
      if (i && r[3] !== i) continue;
      const s = { H: 0, U: 1, L: 2, "": 3 }[segmentOf(r[5][4], r[5][5])];
      for (const y of [s, 4]) for (const x of [volumeOf(r[4]), 5]) mine[y][x]++;
    }
    if (JSON.stringify(mine) !== JSON.stringify(tables[g])) throw new Error(`${name} ${g}: table differs\n${JSON.stringify(mine)}\n${JSON.stringify(tables[g])}`);
  }
  const out = { format: "bp3d-catalog/1", version: v.tgi_version, tree, elements, shapes, rows };
  const file = `${v.tgi_version}.${tree}.json`;
  const body = JSON.stringify(out);
  fs.writeFileSync(path.join(OUT, file), body);
  console.log(`${name}: ${rows.length} concepts, ${shapes.length} shapes, ${elements.length} meshes, ${noPicture} without a picture, ${(body.length / 1024).toFixed(0)} KB; tables match`);
  return { file, count: rows.length, table: tables.all };
}

const versions = (await cached("versions", async () => (await post("get-version.cgi", {})).records)).filter((v) => !args.only || args.only.split(",").includes(v.tgi_version));
const entries = [];
for (const v of versions) {
  entries.push({
    id: v.tgi_version,
    objects: v.tgi_objects_set,
    fma: v.tgi_tree_version.replace(/^FMA/, ""),
    pictures: v.tgi_renderer_version,
    ...(v.tgi_comment ? { note: v.tgi_comment } : {}),
    isa: await build(v, "isa"),
    partof: await build(v, "partof"),
  });
}
const repo = await cached("stl-repo", async () => (await fetch(REPO)).json());
const stl = repo.tree.flatMap((x) => /\/stl\/FMA(\d+)\.stl$/.exec(x.path)?.[1] ?? []).map(Number).sort((a, b) => a - b);
fs.writeFileSync(
  path.join(OUT, "index.json"),
  JSON.stringify({ format: "bp3d-catalog-index/1", source: SITE, taken: args.date ?? new Date().toISOString().slice(0, 10), versions: entries, stl }),
);
console.log(`${entries.length} versions, ${stl.length} STL files in the GitHub copy`);
