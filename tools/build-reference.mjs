#!/usr/bin/env node
// Builds public/atlas/reference.json: a checked description for every atlas structure.
//
//   node tools/build-reference.mjs [--cache <dir>] [--extra <index.json>[,<index.json>...]]
//   node tools/build-reference.mjs --extend     only add tools/reference/extra.mjs to the current file (offline)
//
// Looking structures up by name goes wrong ("radius" is a line in a circle, "atlas" a book of
// maps, "olive" a fruit), so an article is only used when Wikidata says it is an anatomical
// structure: its item carries an FMA, UBERON or Terminologia Anatomica (TA98) identifier.
// 1. the structure's own FMA / UBERON id; 2. its name, among anatomical articles only;
// 3. otherwise the structure it is part of or a kind of, marked so the page can say so.
// Texts come from Wikipedia (CC BY-SA); tools/reference/ holds the hand-checked decisions:
// titles.mjs (articles), texts.mjs (own Vietnamese texts) and images.json (reviewed pictures).
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { extendReference } from "./lib/extend-reference.mjs";
import { FAMILIES, LARGER, TITLES } from "./reference/titles.mjs";

const arg = (k) => {
  const i = process.argv.indexOf(`--${k}`);
  return i > 0 ? process.argv[i + 1] : undefined;
};
const optional = async (f, k) => (fs.existsSync(new URL(f, import.meta.url)) ? (await import(f))[k] : {});
const TEXTS = await optional("./reference/texts.mjs", "TEXTS");
const MORE = await optional("./reference/texts.mjs", "MORE");
const imageFile = new URL("./reference/images.json", import.meta.url);
/** Article title -> picture on Wikimedia Commons, each one looked at by hand. */
const IMAGES = fs.existsSync(imageFile) ? JSON.parse(fs.readFileSync(imageFile, "utf8")) : {};
const CACHE = arg("cache") ?? path.join(os.tmpdir(), "atlas-reference-cache");
const OUT = "public/atlas/reference.json";
const PACKAGED = ["public/atlas/bp3d43-lite/index.json", "public/atlas/hra-vhf-lite/index.json"].map((f) => JSON.parse(fs.readFileSync(f, "utf8")));
if (process.argv.includes("--extend")) {
  const data = JSON.parse(fs.readFileSync(OUT, "utf8"));
  const classes = extendReference(data, PACKAGED);
  fs.writeFileSync(OUT, JSON.stringify(data));
  console.log(`${data.articles.length} articles, ${Object.keys(data.names).length} names; described only as a class: ${classes.join("; ")}`);
  process.exit(0);
}
fs.mkdirSync(CACHE, { recursive: true });

// ---------- network, cached on disk ----------
const UA = "anatomy-atlas-build/1.0";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function request(url, init) {
  for (let t = 0; t < 6; t++) {
    const r = await fetch(url, { ...init, headers: { "User-Agent": UA, ...init?.headers } }).catch(() => null);
    if (r?.ok) return r;
    await sleep((Number(r?.headers.get("retry-after")) || 3 * (t + 1)) * 1000 + 1000);
  }
  throw new Error(`No answer from ${url}`);
}

function cached(name) {
  const f = path.join(CACHE, `${name}.json`);
  const data = fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, "utf8")) : {};
  return { data, save: () => fs.writeFileSync(f, JSON.stringify(data)) };
}

async function sparql(name, query) {
  const c = cached(name);
  if (!c.data.rows) {
    const r = await request(`https://query.wikidata.org/sparql?${new URLSearchParams({ query })}`, {
      headers: { Accept: "application/sparql-results+json" },
    });
    const { results } = await r.json();
    c.data.rows = results.bindings.map((b) => Object.fromEntries(Object.entries(b).map(([k, v]) => [k, v.value])));
    c.save();
  }
  return c.data.rows;
}

/** Runs a MediaWiki query for many titles, one polite request at a time; answers keyed by the title asked for. */
async function wiki(name, host, titles, size, params, pick) {
  const c = cached(name);
  const todo = [...new Set(titles)].filter((t) => !(t in c.data));
  for (let i = 0; i < todo.length; i += size) {
    const batch = todo.slice(i, i + size);
    const body = new URLSearchParams({ action: "query", format: "json", formatversion: "2", redirects: "1", titles: batch.join("|"), ...params });
    const { query } = await (await request(`https://${host}/w/api.php`, { method: "POST", body })).json();
    const next = Object.fromEntries([...(query.normalized ?? []), ...(query.redirects ?? [])].map((x) => [x.from, x]));
    const pages = Object.fromEntries(query.pages.map((p) => [p.title, p]));
    for (const t of batch) {
      let to = t;
      let section = false;
      for (let k = 0; next[to] && k < 5; k++) {
        section ||= Boolean(next[to].tofragment);
        to = next[to].to;
      }
      const p = pages[to];
      c.data[t] = p && !p.missing ? pick(p, section) : null;
    }
    c.save();
    await sleep(700);
  }
  return c.data;
}

// ---------- structures ----------
const lower = (s) => s.toLowerCase().replace(/\s+/g, " ").trim();
/** Same as baseName() in src/features/atlas/data/model.ts. */
const base = (s) => lower(lower(s).replace(/\b(left|right)\b/g, " ").replace(/\(\s*\)/g, ""));
const norm = (s) =>
  lower(
    s
      .toLowerCase()
      .replace(/\s*\([^)]*\)/g, "")
      .replace(/[-–]/g, "")
      .replace(/\bdisk\b/g, "disc")
      .replace(/\b(muscle|the|bone)\b/g, "")
      .replace(/ies\b/g, "y")
      .replace(/([a-z]{3})s\b/g, "$1"),
  );

const atlases = [...PACKAGED, ...(arg("extra")?.split(",") ?? []).map((f) => JSON.parse(fs.readFileSync(f, "utf8")))];

// ---------- anatomical articles, from Wikidata ----------
const PROPS = { fma: "P1402", uberon: "P1554", ta98: "P1323" };
const lists = await Promise.all(
  Object.entries(PROPS).map(([k, p]) =>
    sparql(
      `wd-${k}`,
      `SELECT ?q ?id ?en ?vi ?mesh WHERE { ?q wdt:${p} ?id . ?e schema:about ?q; schema:isPartOf <https://en.wikipedia.org/>; schema:name ?en .
       OPTIONAL { ?v schema:about ?q; schema:isPartOf <https://vi.wikipedia.org/>; schema:name ?vi } OPTIONAL { ?q wdt:P486 ?mesh } }`,
    ),
  ),
);
const anatomical = new Map(); // article title -> { q, vi, mesh, ta98, fma, uberon }
const byId = { fma: new Map(), uberon: new Map() };
const byNorm = new Map();
Object.keys(PROPS).forEach((k, i) => {
  for (const r of lists[i]) {
    const a = anatomical.get(r.en) ?? { q: r.q.split("/").pop() };
    anatomical.set(r.en, a);
    a.vi ??= r.vi;
    a.mesh ??= r.mesh;
    const id = r.id.replace(/^(FMA|UBERON):?/, "");
    a[k] ??= id;
    if (byId[k]) byId[k].set(id, (byId[k].get(id) ?? new Set()).add(r.en));
    const n = norm(r.en);
    byNorm.set(n, (byNorm.get(n) ?? new Set()).add(r.en));
  }
});

// ---------- plain titles: only for articles Wikidata calls anatomical ----------
const allNames = new Set();
for (const a of atlases) for (const c of a.concepts) if (!c.synthetic) allNames.add(base(c.name));
allNames.delete("");
const titles = await wiki(
  "titles",
  "en.wikipedia.org",
  [...allNames, ...Object.values(TITLES).filter(Boolean), ...FAMILIES.map((f) => f[1])],
  50,
  { prop: "pageprops", ppprop: "wikibase_item|disambiguation" },
  (p, section) => ({ t: p.title, q: p.pageprops?.wikibase_item, s: section, d: p.pageprops && "disambiguation" in p.pageprops }),
);

const only = (set) => (set?.size === 1 ? [...set][0] : undefined);

/** The article about exactly this name, or undefined. */
function byName(name) {
  const key = lower(name);
  const b = base(name);
  if (key in TITLES) return TITLES[key] ?? undefined;
  const match = (n) => {
    const hit = [...(byNorm.get(norm(n)) ?? [])].filter((t) => sameKind(n, t));
    return hit.find((t) => t.toLowerCase() === n) ?? only(new Set(hit));
  };
  // "left gastric artery" and "right gastric artery" are different vessels: try the full name first.
  if (key !== b) {
    const hit = match(key);
    if (hit) return hit;
  }
  if (b in TITLES) return TITLES[b] ?? undefined;
  const t = titles[b];
  const plain = t && !t.d && !t.s && anatomical.has(t.t) && sameKind(b, t.t) ? t.t : undefined;
  return match(b) ?? plain;
}

/** Wikidata sometimes files a vein under its artery's article: the kind of structure must agree. */
function sameKind(name, title) {
  const kind = (s) => /\b(arter|vein|nerve)/i.exec(s)?.[1].toLowerCase();
  const a = kind(name);
  const b = kind(title);
  return !a || !b || a === b;
}

function sameArticle(c) {
  const key = lower(c.name);
  const named = byName(c.name);
  if (key in TITLES) return named;
  const m = /^FMA(\d+)/.exec(c.id);
  const u = /^UBERON:(\d+)/.exec(c.id);
  const ids = m ? byId.fma.get(m[1]) : u ? byId.uberon.get(u[1]) : undefined;
  const fit = new Set([...(ids ?? [])].filter((t) => sameKind(key, t)));
  if (named && (fit.has(named) || base(key) in TITLES)) return named;
  if (base(key) in TITLES && key === base(key)) return named;
  return only(fit) ?? named;
}

// Too broad to say anything about one structure ("artery" for a small artery).
const BROAD =
  /^(human body|organ( \(biology\))?|organ system|anatomical .*|body cavity|tissue \(biology\)|artery|vein|nerve|muscle|bone|ligament|blood vessel|circulatory system|central nervous system|nervous system|muscular system|endocrine system|human skeleton|human head|torso|limb \(anatomy\)|(free )?(lower|upper) limb|abdomen|thorax|skeletal muscle|cartilage|connective tissue|body|cell .*|human back|neck|peripheral nervous system|gland|duct \(anatomy\)|membrane|parenchyma|cavity|human leg|forearm|foot|hand|arm|thigh|vascular .*|white matter|grey matter|irregular bone|(long|short|flat) bone|snout|animal)$/i;
/** Classes of the ontology itself, not things a learner looks up. */
const ABSTRACT = /\b(organ|entity|cluster|structure|compartment space|conduit space|body part|organ part)s?\b|\bof (neuraxis|telencephalon)$|^(zone|segment|region|subdivision|portion|set|cavity) of (artery|vein|muscle|tissue|continuity|arter\w+ \w+|cardinal .*|organ.*)$/;

const familyOf = (n) => FAMILIES.find(([re]) => re.test(n));
const useful = (t) => (t && !BROAD.test(t) ? t : undefined);

/** What the name itself says it belongs to: "trunk of facial artery" -> "facial artery". */
function namedParent(name) {
  let n = base(name);
  for (let k = 0; k < 4; k++) {
    const m = /^.*?\b(?:of|to) (.+)$/.exec(n);
    if (!m) return undefined;
    n = m[1].replace(/^(the|a|an) /, "");
    const t = byName(n) ?? familyOf(n)?.[1];
    if (t) return useful(t);
  }
  return undefined;
}

const names = new Map(); // name -> [title, exactly this?]
for (const a of atlases) {
  const own = a.concepts.map((c) => (c.synthetic ? undefined : sameArticle(c)));
  /** Nearest ancestor with an article of its own, going up level by level. */
  const up = (ci, key) => {
    let level = [ci];
    const seen = new Set(level);
    for (let k = 0; k < 6 && level.length; k++) {
      level = [...new Set(level.flatMap((x) => a.concepts[x][key]))].filter((x) => !seen.has(x) && seen.add(x));
      const hit = level.filter((x) => useful(own[x])).sort((x, y) => a.concepts[x].el.length - a.concepts[y].el.length)[0];
      if (hit !== undefined) return own[hit];
    }
    return undefined;
  };
  a.concepts.forEach((c, ci) => {
    const n = base(c.name);
    if (c.synthetic || !n) return;
    const fam = familyOf(n);
    const exact =
      n in TITLES || !fam ? !LARGER.test(n) && own[ci] : (fam[2] || norm(n) === norm(fam[1])) && fam[1];
    let hit;
    if (exact) hit = [exact, true];
    else {
      const section = titles[n]?.s && anatomical.has(titles[n].t) && sameKind(n, titles[n].t) ? titles[n].t : undefined;
      const t = (n in TITLES ? own[ci] : fam?.[1]) ?? own[ci] ?? useful(section) ?? (ABSTRACT.test(n) ? undefined : (namedParent(c.name) ?? up(ci, "ip") ?? up(ci, "pp")));
      if (!t) return;
      hit = [t, false];
    }
    for (const k of new Set([lower(c.name), n])) {
      const old = names.get(k);
      // The plain name serves both sides, so it never takes an article about one side only.
      if (k === n && k !== lower(c.name) && /^(left|right)\b/i.test(hit[0])) continue;
      if (!old || (!old[1] && hit[1])) names.set(k, hit);
    }
  });
}
// A sided name that says the same as the plain one is not worth storing.
for (const [k, v] of [...names]) {
  const b = names.get(base(k));
  if (k !== base(k) && b && (b[0] === v[0] || (b[1] && !v[1]))) names.delete(k);
}
if (process.argv.includes("--names")) {
  for (const [k, [t, same]] of [...names].sort()) console.log(`${k}\t${same ? "=" : "<"}\t${t}`);
  process.exit(0);
}

// ---------- texts ----------
const ANIMALS =
  /\b(insects?|crustaceans?|trilobites?|arthropods?|sloths?|manatees?|koalas?|cows?|cattle|sheep|goats?|pigs?|horses?|dogs?|cats?|rodents?|mice|rats?|rabbits?|bats?|whales?|birds?|fish(es)?|sharks?|reptiles?|amphibians?|frogs?|snakes?|ungulates?|quadrupeds?|quadrupedal|primates?|monkeys?|apes?|marsupials?|monotremes?|invertebrates?|worms?|wormlike|dinosaurs?|carnivor\w+|herbivor\w+|(other|many|most|some|all) (animals|mammals|vertebrates|species)|species of animals)\b|côn trùng|bò sát|lưỡng cư|linh trưởng|loài chim|\bchim\b|loài cá|cá sụn|cá mút đá|thú có túi|(các|nhiều|một số|hầu hết|tất cả) (các )?(loài |giống )?động vật|động vật khác|đơn vị đo/i;

/** Too general to follow the first sentence, unless it also speaks of humans. */
const GENERIC = /^(?!.*human).*\b(mammalian|tetrapods?|udders?|panda|vertebrates|mammals|zoology|gonochoric|animals)\b/i;

/** First sentences of an introduction, up to about `max` characters. */
function trim(text, max = 620, sentences = 0) {
  const clean = text
    .split("\n")
    .filter(Boolean)
    .join(" ")
    // The English name is already on the card.
    .replace(/\s*\((?:[^()]*[,;] )?tiếng (?:Anh|Pháp)\s*[:ː](?:[^()]|\([^()]*\))*\)/gi, "")
    .replace(/^\d+ (?=[A-Z])/, "")
    .replace(/\(\s*[;,]?\s*\)/g, "")
    .replace(/\(\s*[;,]\s*/g, "(")
    .replace(/\s+([,.;:])/g, "$1")
    .replace(/\s+/g, " ")
    .trim();
  const parts = [];
  for (const p of clean.match(/.+?[.!?]["”)]?(?=\s+[\p{Lu}\d"“(]|$)|.+$/gu) ?? [clean]) {
    // Not the end of a sentence: "lit.", "e.g.", "a. femoralis".
    if (parts.length && /\b(lit|e\.g|i\.e|cf|ca|vs|Gr|Lat|L|a|v|n|m|pl|sing|approx|Fig|No|St|Dr)\.$/.test(parts.at(-1))) parts[parts.length - 1] += p;
    else parts.push(p);
  }
  // This is a human atlas: skip sentences that turn to other animals.
  const human = parts.filter((p, i) => !(ANIMALS.test(p) || (i > 0 && GENERIC.test(p))) || (i === 0 && /human|người/i.test(p)));
  let out = "";
  for (const p of human.length ? human.slice(0, sentences || undefined) : parts.slice(0, 1)) {
    if (out && out.length + p.length > max) break;
    out += p;
  }
  return out.trim();
}

/** "the brain of mammals" -> "the brain": what is left is just as true of people. */
const aboutPeople = (s) =>
  s
    .replace(/^Ở động vật có vú, (.)/, (_, c) => c.toUpperCase())
    .replace(/ (của|trong|ở)( các)?( não)? động vật có (vú|xương sống)( phức tạp)?(, bao gồm cả con người)?(?! khác)/g, (_, _a, _b, brain) => (brain ? " của não" : ""));

const used = [...new Set([...names.values()].map((v) => v[0]))].sort();
const intro = { prop: "extracts|pageimages|pageprops", exintro: "1", explaintext: "1", exlimit: "20", piprop: "name", pilimit: "20", ppprop: "wikibase_item" };
const pickText = (p) => ({ t: p.title, x: p.extract ?? "", img: p.pageimage, q: p.pageprops?.wikibase_item });
const viTitle = (t) => anatomical.get(t)?.vi;
const [en, vi] = await Promise.all([
  wiki("en", "en.wikipedia.org", used, 20, intro, pickText),
  wiki("vi", "vi.wikipedia.org", used.map(viTitle).filter(Boolean), 20, intro, pickText),
]);

// ---------- pictures: only reviewed ones ----------
const picture = (t) => IMAGES[t] ?? IMAGES[en[t]?.t];
const files = [...new Set(used.map(picture).filter(Boolean))];
const info = await wiki(
  "images",
  "commons.wikimedia.org",
  files.map((f) => `File:${f}`),
  40,
  { prop: "imageinfo", iiprop: "url|extmetadata", iiurlwidth: "500", iiextmetadatafilter: "Artist|LicenseShortName" },
  (p) => {
    const i = p.imageinfo?.[0];
    const plain = (s) => (s ?? "").replace(/<[^>]*>/g, " ").replace(/&amp;/g, "&").replace(/&[a-z#0-9]+;/g, " ").replace(/\s+/g, " ").trim();
    return i && { u: i.thumburl, p: i.descriptionurl, by: plain(i.extmetadata?.Artist?.value).slice(0, 80), l: plain(i.extmetadata?.LicenseShortName?.value) };
  },
);

// Several names can redirect to one page: they share its entry, unless a text was written for the name.
const canonical = (t) => {
  if (TEXTS[t]) return t;
  const page = en[t]?.t ?? t;
  return used.includes(page) ? page : used.find((u) => !TEXTS[u] && (en[u]?.t ?? u) === page);
};
const kept = used.filter((t) => canonical(t) === t);
const articles = kept.map((t) => {
  const a = anatomical.get(t) ?? {};
  const v = viTitle(t) && vi[viTitle(t)];
  const own = TEXTS[t];
  const ownEn = own?.en ?? TEXTS[en[t]?.t]?.en;
  const img = picture(t) && info[`File:${picture(t)}`];
  if (img) img.u = img.u.replace(/\?utm_.*$/, "");
  return {
    t: en[t]?.t ?? t,
    en: ownEn ?? trim(en[t]?.x ?? ""),
    ...(ownEn ? { ownEn: 1 } : {}),
    ...(own?.vi ? { vi: own.vi, own: 1 } : v?.x && own?.vi !== null ? { vi: trim(v.x), vt: v.t } : {}),
    ...(own?.vi && v?.x && t in MORE ? { more: aboutPeople(trim(v.x, 480, MORE[t])), vt: v.t } : {}),
    ...(img ? { img } : {}),
    ...(a.mesh ? { mesh: a.mesh } : {}),
    ...(a.ta98 ? { ta98: a.ta98 } : {}),
  };
});
const at = new Map(used.map((t) => [t, kept.indexOf(canonical(t))]));
// Wikidata may name a page that has since become a redirect into an article about something else.
const moved = (t) => Boolean(!TEXTS[t] && en[t]?.q && anatomical.get(t) && en[t].q !== anatomical.get(t).q);
const out = {
  format: "atlas-reference/1",
  articles,
  // A number: the article about it. In brackets: about something larger, or a group it belongs to.
  names: Object.fromEntries([...names].sort((a, b) => (a[0] < b[0] ? -1 : 1)).map(([k, [t, same]]) => [k, same && !moved(t) ? at.get(t) : [at.get(t)]])),
};
extendReference(out, PACKAGED);
fs.writeFileSync(OUT, JSON.stringify(out));

const total = [...allNames];
const count = (r) => total.filter((n) => names.get(n)?.[1] === r).length;
console.log(
  `${total.length} names: ${count(true)} with their own article, ${count(false)} with a larger one, ${total.filter((n) => !names.has(n)).length} without; ` +
    `${articles.length} articles (${articles.filter((a) => a.vi).length} Vietnamese, ${articles.filter((a) => a.own).length} written here, ${articles.filter((a) => a.img).length} pictures); ${(fs.statSync(OUT).size / 1024).toFixed(0)} KB`,
);
