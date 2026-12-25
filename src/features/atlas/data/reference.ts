// Checked descriptions for atlas structures (public/atlas/reference.json, built and reviewed with
// tools/build-reference.mjs). Structures are matched by anatomical identifier at build time, never
// by a live name search: "radius" or "atlas" on Wikipedia are not bones.
import type { Locale } from "@/types/common.types";
import { baseName } from "./model";

export interface ReferenceArticle {
  /** English Wikipedia title. */
  t: string;
  /** What a text written for this atlas is about, when that is not the subject of the page `t`. */
  n?: string;
  /** Page of Gray's Anatomy (1918) the text is based on. */
  gray?: number;
  en: string;
  vi?: string;
  /** The Vietnamese text was written for this atlas (otherwise it is from the article `vt`). */
  own?: 1;
  /** The English text was written for this atlas. */
  ownEn?: 1;
  vt?: string;
  /** Checked Vietnamese Wikipedia text, shown below the one written for this atlas. */
  more?: string;
  /** Reviewed picture: thumbnail, page on Wikimedia Commons, author, licence. */
  img?: { u: string; p: string; by: string; l: string };
  mesh?: string;
  ta98?: string;
}

export interface ReferenceData {
  format: string;
  articles: ReferenceArticle[];
  /** Structure name -> article about it; in brackets, about something larger or its group. */
  names: Record<string, number | [number]>;
}

export interface ReferenceHit {
  article: ReferenceArticle;
  /** The article is about exactly this structure. */
  exact: boolean;
}

export interface ReferenceLink {
  kind: "wikipedia" | "gray" | "mesh" | "ta98";
  url: string;
  title: string;
}

/** The checked article for a structure name such as "left gastric artery", if there is one. */
export function findReference(data: ReferenceData, name: string): ReferenceHit | null {
  const full = name.toLowerCase().replace(/\s+/g, " ").trim();
  // Left and right can be different structures (gastric arteries, lungs): the full name comes first.
  const v = [full, baseName(name)].map((k) => (Object.hasOwn(data.names, k) ? data.names[k] : undefined)).find((x) => x !== undefined);
  if (v === undefined) return null;
  const article = data.articles[typeof v === "number" ? v : v[0]];
  return article ? { article, exact: typeof v === "number" } : null;
}

/** Description in the reader's language, or the English one when no Vietnamese text exists. */
export function referenceText(a: ReferenceArticle, locale: Locale): { text: string; lang: Locale } {
  return locale === "vi" && a.vi ? { text: a.vi, lang: "vi" } : { text: a.en, lang: "en" };
}

/** The Wikipedia text that goes with a text written for this atlas: Vietnamese, else English. */
export function moreText(a: ReferenceArticle, locale: Locale): { text: string; lang: Locale } | null {
  if (locale !== "vi" || !a.own) return null;
  if (a.more) return { text: a.more, lang: "vi" };
  return a.ownEn ? null : { text: a.en, lang: "en" };
}

/** Where to check or read more. Identifiers only belong to the structure the article is about. */
export function referenceLinks({ article: a, exact }: ReferenceHit, locale: Locale): ReferenceLink[] {
  const wiki = (lang: Locale, title: string): ReferenceLink => ({
    kind: "wikipedia",
    url: `https://${lang}.wikipedia.org/wiki/${encodeURIComponent(title.replace(/ /g, "_"))}`,
    title,
  });
  const out = locale === "vi" && a.vt ? [wiki("vi", a.vt)] : [];
  if (!out.length || a.own) out.push(wiki("en", a.t));
  if (a.gray) out.push({ kind: "gray", url: `https://archive.org/details/anatomyofhumanbo00grayrich/page/${a.gray}/mode/1up`, title: String(a.gray) });
  if (exact && a.mesh) out.push({ kind: "mesh", url: `https://meshb.nlm.nih.gov/record/ui?ui=${a.mesh}`, title: a.mesh });
  if (exact && a.ta98) {
    const code = a.ta98.replace(/^A/, "");
    out.push({
      kind: "ta98",
      url: `https://ifaa.unifr.ch/Public/EntryPage/TA98%20Tree/Entity%20TA98%20EN/${code}%20Entity%20TA98%20EN.htm`,
      title: a.ta98,
    });
  }
  return out;
}

let pending: Promise<ReferenceData> | null = null;

/** Loads the descriptions once; they ship with the app and work offline. */
export function loadReference(): Promise<ReferenceData> {
  pending ??= fetch("./atlas/reference.json", { cache: "no-cache" }).then((r) => {
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    return r.json() as Promise<ReferenceData>;
  });
  pending.catch(() => (pending = null));
  return pending;
}
