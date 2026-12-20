// Short encyclopaedic summary for a structure from Wikipedia (CC BY-SA text,
// attributed with a link). In Vietnamese the English article's language link
// is followed to vi.wikipedia.org when such an article exists.
import type { Locale } from "../core/types";
import { baseName } from "./model";

export interface WikiSummary {
  title: string;
  extract: string;
  url: string;
  thumb?: string;
  lang: "en" | "vi";
}

interface WikiPage {
  title: string;
  extract?: string;
  fullurl?: string;
  missing?: string;
  pageprops?: Record<string, string>;
  thumbnail?: { source: string };
  langlinks?: { lang: string; "*"?: string; title?: string }[];
}

const cache = new Map<string, Promise<WikiSummary | null>>();

async function wikiFetch(lang: "en" | "vi", params: Record<string, string>): Promise<WikiPage | null> {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), 9000);
  try {
    const qs = new URLSearchParams({
      action: "query",
      format: "json",
      origin: "*",
      redirects: "1",
      prop: "extracts|pageimages|pageprops|info|langlinks",
      inprop: "url",
      lllang: "vi",
      exintro: "1",
      explaintext: "1",
      exsentences: "4",
      pithumbsize: "360",
      ...params,
    });
    const res = await fetch(`https://${lang}.wikipedia.org/w/api.php?${qs}`, { signal: ctl.signal });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = (await res.json()) as { query?: { pages?: Record<string, WikiPage> } };
    const pages = Object.values(data.query?.pages ?? {});
    return pages.find((p) => p.missing === undefined && !(p.pageprops && "disambiguation" in p.pageprops) && p.extract) ?? null;
  } finally {
    clearTimeout(timer);
  }
}

function toSummary(page: WikiPage, lang: "en" | "vi"): WikiSummary {
  return { title: page.title, extract: page.extract ?? "", url: page.fullurl ?? "", thumb: page.thumbnail?.source, lang };
}

export function wikiSummary(name: string, locale: Locale): Promise<WikiSummary | null> {
  const q = baseName(name);
  if (!q) return Promise.resolve(null);
  const key = `${locale}:${q}`;
  const hit = cache.get(key);
  if (hit) return hit;
  const job = (async (): Promise<WikiSummary | null> => {
    let page = await wikiFetch("en", { titles: q });
    if (!page) page = await wikiFetch("en", { generator: "search", gsrlimit: "1", gsrsearch: `${q} anatomy` });
    if (!page) return null;
    if (locale === "vi") {
      const link = page.langlinks?.find((l) => l.lang === "vi");
      const viTitle = link?.["*"] ?? link?.title;
      if (viTitle) {
        const vi = await wikiFetch("vi", { titles: viTitle }).catch(() => null);
        if (vi) return { ...toSummary(vi, "vi"), thumb: vi.thumbnail?.source ?? page.thumbnail?.source };
      }
    }
    return toSummary(page, "en");
  })();
  cache.set(key, job);
  job.catch(() => cache.delete(key));
  return job;
}
