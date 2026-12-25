/** Small DOM helpers. */

import type { Rgb } from "../data/model";

export const $ = <T extends HTMLElement = HTMLElement>(s: string): T => {
  const n = document.querySelector<T>(s);
  if (!n) throw new Error(`Missing element ${s}`);
  return n;
};
export const $$ = <T extends HTMLElement = HTMLElement>(s: string): T[] => [...document.querySelectorAll<T>(s)];

type Attrs = Record<string, string | ((ev: Event) => void)>;
export function el<K extends keyof HTMLElementTagNameMap>(tag: K, attrs: Attrs = {}, kids: (Node | null)[] | Node | null = []): HTMLElementTagNameMap[K] {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (typeof v === "function") n.addEventListener(k.slice(2), v);
    else if (k === "class") n.className = v;
    else if (k === "text") n.textContent = v;
    else if (k === "html") n.innerHTML = v;
    else n.setAttribute(k, v);
  }
  for (const c of ([] as (Node | null)[]).concat(kids)) if (c) n.appendChild(c);
  return n;
}
/** Some systems open the browser's menu when the right button is let go after a drag, over whatever is there by then. */
export function noMenu(): void {
  const stop = (e: Event): void => e.preventDefault();
  window.addEventListener("contextmenu", stop, true);
  window.setTimeout(() => window.removeEventListener("contextmenu", stop, true), 100);
}
export const cssColor = (rgb: Rgb): string => `rgb(${rgb.map((v) => Math.round(v * 255)).join(",")})`;
