/** How the words of a query are found in names, in English or Vietnamese, with or without accents. */

import { foldVi } from "./vi";

const MARK = /[\u0300-\u036f]/;
/** Accents taken apart, and "tuỵ" written as "tụy": both ways of placing a tone are in use. */
const open = (s: string): string => s.toLowerCase().normalize("NFD").replace(/(oa|oe|(?<!q)uy)([\u0300\u0301\u0303\u0309\u0323])(?![a-z])/g, (_, two: string, tone: string) => two[0] + tone + two[1]);

export const wordsOf = (s: string): string[] => s.normalize("NFC").match(/[\p{L}\p{N}]+/gu) ?? [];
/** Typed with accents, so that it only means words that have them: "tụy" is not "tuyến". */
export const isAccented = (term: string): boolean => foldVi(term) !== term.toLowerCase();

/** A word starts with a term, accents and all. */
export function startsExactly(word: string, term: string): boolean {
  const [w, t] = [open(word), open(term)];
  return w.startsWith(t) && !MARK.test(w[t.length] ?? "");
}

/** The parts of a name that a query was found in, from one place up to another. */
export function foundIn(name: string, query: string): [number, number][] {
  const text = name.normalize("NFC");
  const words = [...text.matchAll(/[\p{L}\p{N}]+/gu)].map((m) => ({ at: m.index, word: m[0], plain: foldVi(m[0]) }));
  const out: [number, number][] = [];
  for (const term of wordsOf(query)) {
    const plain = foldVi(term);
    let hits = isAccented(term) ? words.filter((w) => startsExactly(w.word, term)) : [];
    if (!hits.length) hits = words.filter((w) => w.plain.startsWith(plain));
    for (const w of hits) out.push([w.at, w.at + plain.length]);
    // Long parts are found inside a word too: "carotid" in "thyrocarotid".
    if (!hits.length && plain.length >= 4) for (const w of words) if (w.plain.includes(plain)) out.push([w.at + w.plain.indexOf(plain), w.at + w.plain.indexOf(plain) + plain.length]);
  }
  out.sort((a, b) => a[0] - b[0] || b[1] - a[1]);
  const joined: [number, number][] = [];
  for (const [a, b] of out) {
    const last = joined.at(-1);
    if (last && a <= last[1]) last[1] = Math.max(last[1], b);
    else joined.push([a, b]);
  }
  return joined;
}
