// Fills the gaps of public/atlas/reference.json from tools/reference/extra.mjs, so that every structure
// of the packaged atlases says something true about itself, what it belongs to, or what kind of group it is.
import { NAMES, OWN, PATTERNS } from "../reference/extra.mjs";

const lower = (s) => s.toLowerCase().replace(/\s+/g, " ").trim();
const base = (s) => lower(lower(s).replace(/\b(left|right)\b/g, " ").replace(/\(\s*\)/g, ""));

/** Adds the texts and names in place; can be run again on its own result. Returns the names filed as mere classes. */
export function extendReference(data, atlases) {
  const at = new Map();
  data.articles.forEach((a, i) => at.set(a.n ? `own:${a.n}` : a.t, i));
  const find = (key) => {
    const own = OWN[key];
    const id = own ? `own:${key}` : key;
    if (own) {
      const img = data.articles.find((a) => a.t === own.page && a.img && !a.n)?.img;
      const article = { t: own.page, n: key, en: own.en, ownEn: 1, vi: own.vi, own: 1, ...(own.gray ? { gray: own.gray } : {}), ...(img ? { img } : {}) };
      if (at.has(id)) data.articles[at.get(id)] = article;
      else at.set(id, data.articles.push(article) - 1);
    } else if (!at.has(id)) throw new Error(`extra.mjs: there is no article "${key}"`);
    return at.get(id);
  };
  const classes = new Set();
  const names = new Map(Object.entries(data.names));
  for (const c of atlases.flatMap((a) => a.concepts)) {
    const n = base(c.name);
    if (c.synthetic || !n) continue;
    const listed = Object.hasOwn(NAMES, n) ? NAMES[n] : undefined;
    const known = names.has(n) || names.has(lower(c.name));
    const old = names.get(n);
    // Filed as a class or by a pattern in an earlier run: decide again.
    const redo = Array.isArray(old) ? data.articles[old[0]]?.n : data.articles[old]?.n === "fma class";
    if (!listed && known && !redo && !PATTERNS[0][0].test(n)) continue;
    const [key, exact] = listed ?? [PATTERNS.find(([re]) => re.test(n))?.[1] ?? "fma class", false];
    if (key === "fma class") classes.add(n);
    const i = find(key);
    if (lower(c.name) !== n) names.delete(lower(c.name));
    names.set(n, exact || key === "fma class" ? i : [i]);
  }
  data.names = Object.fromEntries([...names].sort((a, b) => (a[0] < b[0] ? -1 : 1)));
  return [...classes].sort();
}
