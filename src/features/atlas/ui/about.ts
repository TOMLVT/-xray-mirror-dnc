/** What the checked reference says about a structure: picture, description, where it is from, and where to read on. */

import { el } from "../app/dom";
import { state, tr } from "../app/state";
import { findReference, loadReference, moreText, referenceLinks, referenceText } from "../data/reference";
import { viName } from "../data/vi";
import { ImageViewer } from "../imageViewer/imageViewer";

interface About {
  text: string;
  lang: string;
  /** Said when the text is about something larger. */
  about?: string;
  source?: string;
  more?: { title: string; text: string; lang: string };
  links?: { url: string; label: string }[];
  img?: { src: string; page: string; alt: string; credit: string; title: string };
}

export async function readAbout(ci: number): Promise<About> {
  const a = state.atlas!;
  const { locale } = state;
  const data = await loadReference().catch(() => null);
  const hit = data && findReference(data, a.concepts[ci].name);
  // A definition of exactly this structure (Z-Anatomy glossary, English) beats one of something larger.
  const def = a.glossaryOf(ci)?.def?.text;
  if (!hit?.exact && def) return { text: def, lang: "en", source: tr("wiki.glossary") };
  if (!hit) return { text: tr(data ? "wiki.none" : "wiki.offline"), lang: locale };
  const { article } = hit;
  const shown = referenceText(article, locale);
  const plain = (article.n ?? article.t).replace(/\s*\([^)]*\)/g, "");
  const vi = viName(plain.toLowerCase());
  const title = locale === "vi" && vi.complete ? vi.text : plain;
  const extra = moreText(article, locale);
  const { img } = article;
  return {
    ...shown,
    about: hit.exact ? undefined : tr("wiki.larger", { title }),
    source: tr((shown.lang === "vi" ? article.own : article.ownEn) ? "wiki.own" : shown.lang !== locale ? "wiki.fallbackEn" : "wiki.fromWikipedia"),
    more: extra ? { ...extra, title: tr(extra.lang === "vi" ? "wiki.more" : "wiki.moreEn") } : undefined,
    links: referenceLinks(hit, locale).map((l) => ({ url: l.url, label: l.kind === "wikipedia" ? tr("wiki.read", { title: l.title }) : tr(`wiki.${l.kind}`, { id: l.title }) })),
    img: img && { src: img.u, page: img.p, title, alt: tr("wiki.imageAlt", { title: article.t }), credit: tr("wiki.credit", { by: img.by || "Wikimedia Commons", licence: img.l }) },
  };
}

const ZOOM = '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="10.5" cy="10.5" r="7"/><path d="M15.7 15.7L21 21M10.5 7.5v6M7.5 10.5h6"/></svg>';

/** The same on the page (inside a `.wiki`); null while it is being looked up. `grown`: the picture has come. */
export function aboutNodes(x: About | null, grown?: () => void): HTMLElement[] {
  if (!x) return [el("p", { text: tr("wiki.loading") })];
  const out: HTMLElement[] = [];
  const { img, more } = x;
  if (img) {
    const pic = el("img", { alt: img.alt });
    const open = (): void => (state.viewer ??= new ImageViewer(tr)).open(img);
    const fig = el("figure", {}, [
      el("button", { type: "button", class: "wiki-zoom", title: tr("wiki.zoom"), "aria-label": tr("wiki.zoom"), html: ZOOM, onclick: open }),
      el("figcaption", {}, el("a", { href: img.page, target: "_blank", rel: "noopener", text: img.credit })),
    ]);
    fig.firstElementChild!.prepend(pic);
    fig.hidden = true;
    pic.addEventListener("load", () => {
      fig.hidden = false;
      grown?.();
    });
    pic.src = img.src;
    out.push(fig);
  }
  if (x.about) out.push(el("p", { class: "wiki-about", text: x.about }));
  out.push(el("p", { class: "wiki-text", lang: x.lang, text: x.text }));
  if (x.source) out.push(el("p", { class: "note", text: x.source }));
  if (x.links?.length) out.push(el("ul", { class: "wiki-links" }, x.links.map((l) => el("li", {}, el("a", { href: l.url, target: "_blank", rel: "noopener", text: l.label })))));
  if (more) {
    const box = el("details", { class: "wiki-more" }, [
      el("summary", { text: more.title }),
      el("p", { lang: more.lang, text: more.text }),
      el("p", { class: "note", text: tr("wiki.fromWikipedia") }),
    ]);
    // Vietnamese is read along with the text above; English is there for those who want it.
    box.open = more.lang === "vi";
    out.push(box);
  }
  return out;
}
