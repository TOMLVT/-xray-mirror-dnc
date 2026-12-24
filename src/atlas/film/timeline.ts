// Clinical films: the timeline. A film is a list of beats; everything on screen (vital signs, organ
// movement, captions) is a pure function of the time, so the same code plays, pauses and seeks.
import type { SourceId } from "./sources";

export interface Text {
  vi: string;
  en: string;
}

/** Values that change smoothly between beats. */
export type NumKey =
  | "hr"
  | "sys"
  | "rr"
  /** Right lung collapse, mediastinal shift, neck-vein distension, ischaemia, all 0..1. */
  | "collapse"
  | "shift"
  | "jvd"
  | "ischaemia"
  /** How much of each breath reaches the lungs, 0..1. */
  | "vent";

export type Ecg = "off" | "sinus" | "st";
export type DdxState = "open" | "unlikely" | "likely" | "confirmed";

/** A place on the body: a point in a structure's box (0..1 each way), its centre line, halfway between two places, a step (in metres) away from a place, or a rib space. */
export type Anchor =
  | { s: string; at: [number, number, number]; /** Stay put when the organ moves. */ still?: boolean }
  | { s: string; along: number }
  | { between: [Anchor, Anchor] }
  | { from: Anchor; by: [number, number, number] }
  | { ribs: [string, string]; line: "anteriorAxillary" | "midclavicular" };

export interface View {
  at: Anchor;
  /** Height of the picture in metres. */
  h: number;
  yaw: number;
  pitch: number;
  /** Seen as the operator sees it. */
  pov?: boolean;
  /** Hide everything above this point, to look down into the airway. */
  cutAbove?: Anchor;
  /** Draw surfaces, and only the structures of the lesson, instead of a radiograph. */
  solid?: boolean;
}

export interface Mark {
  at: Anchor;
  text: Text;
}

/** An instrument that follows a path through the body, tip last. */
export interface Instrument {
  kind: "ett" | "ngTube" | "needleFine" | "wire" | "catheter" | "blade";
  path: Anchor[];
  /** Seconds it takes to slide in from its outer end; without it the instrument is simply there. */
  slide?: number;
}

/** One step of the procedure, listed beside the picture with what it rests on. */
export interface Step {
  name: Text;
  /** What the sources say that makes this the right thing to do. */
  basis: Text;
  from: SourceId[];
}

export interface Beat {
  t: number;
  step?: Step;
  caption?: Text;
  num?: Partial<Record<NumKey, number>>;
  ecg?: Ecg;
  view?: View;
  /** Structures picked out in colour. */
  glow?: string[];
  /** A drawn instrument. */
  prop?: "none" | "needle" | "drain" | Instrument;
  ddx?: Record<string, DdxState>;
  /** Hold the picture here and point things out. */
  freeze?: { marks: Mark[]; note: Text };
}

export interface Choice {
  text: Text;
  right: boolean;
  feedback: Text;
}
export interface Question {
  ask: Text;
  choices: Choice[];
}

export interface Source {
  title: string;
  url: string;
}

export interface FilmCase {
  id: string;
  group: "procedure" | "diagnosis";
  title: Text;
  teaser: Text;
  /** Layers and structures shown; everything else is left out so the lesson stands out. */
  layers: string[];
  show: string[];
  /** Diagnoses weighed up during the film. */
  ddx?: { id: string; name: Text }[];
  beats: Beat[];
  end: number;
  points: Text[];
  caution?: Text;
  /** Sources only the caution uses. */
  cautionFrom?: SourceId[];
  recall: Question[];
  /** Structures worth opening in the atlas afterwards. */
  explore: string[];
}

const DEFAULTS: Record<NumKey, number> = { hr: 75, sys: 120, rr: 14, collapse: 0, shift: 0, jvd: 0, ischaemia: 0, vent: 1 };
export const NUM_KEYS = Object.keys(DEFAULTS) as NumKey[];

export function numAt(beats: Beat[], key: NumKey, t: number): number {
  let before: Beat | null = null;
  for (const b of beats) {
    const v = b.num?.[key];
    if (v === undefined) continue;
    if (b.t > t) {
      if (!before) return v;
      const v0 = before.num![key]!;
      return v0 + ((v - v0) * (t - before.t)) / (b.t - before.t);
    }
    before = b;
  }
  return before ? before.num![key]! : DEFAULTS[key];
}

type StepKey = "caption" | "ecg" | "view" | "glow" | "prop";
/** The beat that last set a property that switches from beat to beat. */
export function beatAt(beats: Beat[], key: StepKey, t: number): Beat | undefined {
  let v: Beat | undefined;
  for (const b of beats) if (b.t <= t && b[key] !== undefined) v = b;
  return v;
}
export const stepAt = <K extends StepKey>(beats: Beat[], key: K, t: number): Beat[K] | undefined => beatAt(beats, key, t)?.[key];

export function ddxAt(c: FilmCase, t: number): Record<string, DdxState> {
  const out: Record<string, DdxState> = {};
  for (const d of c.ddx ?? []) out[d.id] = "open";
  for (const b of c.beats) if (b.t <= t) Object.assign(out, b.ddx);
  return out;
}

/** Next freeze after `from`, up to and including `to`. */
export const nextFreeze = (beats: Beat[], from: number, to: number): Beat | null => beats.find((b) => b.freeze && b.t > from && b.t <= to) ?? null;

export interface TimedStep extends Step {
  start: number;
  end: number;
}
/** The steps of a film; each lasts until the next one starts. */
export function stepsOf(c: FilmCase): TimedStep[] {
  const starts = c.beats.filter((b) => b.step);
  return starts.map((b, i) => ({ ...b.step!, start: b.t, end: starts[i + 1]?.t ?? c.end }));
}
/** Every source of a film once, in order of first use. */
export const sourcesOf = (c: FilmCase): SourceId[] => [...new Set([...stepsOf(c).flatMap((s) => s.from), ...(c.cautionFrom ?? [])])];
/** Index of the step at a time. */
export const stepIndex = (steps: TimedStep[], t: number): number => Math.max(0, steps.findLastIndex((s) => s.start <= t));

/** Milliseconds to hold a freeze so its texts can be read. */
export const readingTime = (chars: number): number => Math.min(14000, Math.max(5000, chars * 45));

/** Film seconds that pass in one real second at speed 1×. */
export const PACE = 1.3;

/** The part of a line drawn so far, from its first point, for k from 0 to 1. */
export function partOf(p: [number, number][], k: number): [number, number][] {
  if (k >= 1 || p.length < 2) return p;
  const len = p.slice(1).map((q, i) => Math.hypot(q[0] - p[i][0], q[1] - p[i][1]));
  let left = Math.max(0, k) * len.reduce((a, b) => a + b, 0);
  const out = [p[0]];
  for (let i = 0; i < len.length; i++) {
    if (left < len[i]) {
      const f = len[i] ? left / len[i] : 0;
      out.push([p[i][0] + (p[i + 1][0] - p[i][0]) * f, p[i][1] + (p[i + 1][1] - p[i][1]) * f]);
      break;
    }
    out.push(p[i + 1]);
    left -= len[i];
  }
  return out;
}

/** Beats (or breaths) since the start of the film, for a rate that changes over time. */
export class Cycle {
  private readonly sum: number[] = [0];
  private static readonly STEP = 0.05;

  constructor(beats: Beat[], key: "hr" | "rr", end: number) {
    for (let t = 0; t <= end + 1; t += Cycle.STEP) this.sum.push(this.sum[this.sum.length - 1] + (numAt(beats, key, t) / 60) * Cycle.STEP);
  }

  at(t: number): number {
    const x = t / Cycle.STEP;
    const i = Math.min(this.sum.length - 2, Math.floor(x));
    return this.sum[i] + (this.sum[i + 1] - this.sum[i]) * Math.min(1, x - i);
  }
}
