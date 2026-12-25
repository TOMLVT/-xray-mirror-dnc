// What the pointer brings out while a structure is apart: how bright each layer goes, and how it gets there.
import type { Rgb } from "../data/model";

/** How dark a layer goes: not at all, a little (an arrow ties it to the one pointed at), or fully. */
export const LIT = 0;
export const TIED = 0.4;
export const DARK = 1;

/** The darkness of each of `n` layers for the layer or the arrow pointed at (-1 for none). */
export function shades(n: number, links: readonly { from: number; to: number }[], layer: number, link: number): number[] {
  const l = links[link];
  return Array.from({ length: n }, (_, i) => {
    if (l) return i === l.from || i === l.to ? LIT : DARK;
    if (layer < 0 || i === layer) return LIT;
    return links.some((k) => (k.from === layer && k.to === i) || (k.to === layer && k.from === i)) ? TIED : DARK;
  });
}

/** A colour sunk into shadow by `dark` (0 to 1): greyer, and down to `floor` of its brightness. */
export function darken(c: Rgb, dark: number, floor: number): Rgb {
  const grey = c[0] * 0.3 + c[1] * 0.59 + c[2] * 0.11;
  return c.map((v) => (v + (grey - v) * 0.4 * dark) * (1 - (1 - floor) * dark)) as Rgb;
}

/** One step of `ms` towards a goal: fast at first, then settling, and safe to send elsewhere at any time. */
export function towards(now: number, goal: number, ms: number, tau: number): number {
  const v = goal + (now - goal) * Math.exp(-ms / tau);
  return Math.abs(v - goal) < 0.004 ? goal : v;
}
