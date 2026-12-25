import type { Vec2 } from "@/types/common.types";

export interface ScreenFitState {
  scale: number;
  x: number;
  y: number;
}

export function initialScreenFit(): ScreenFitState {
  return { scale: 1, x: 0, y: 0 };
}

/**
 * MediaPipe may hand back the facial transformation matrix transposed
 * depending on platform. Detect it from the translation components.
 */
export function needsTranspose(elements: ArrayLike<number>, epsilon = 1e-6): boolean {
  const translationIsZero =
    Math.abs(elements[12]) + Math.abs(elements[13]) + Math.abs(elements[14]) < epsilon;
  const translationIsRow =
    Math.abs(elements[3]) + Math.abs(elements[7]) + Math.abs(elements[11]) > 1e-3;
  return translationIsZero && translationIsRow;
}

/**
 * Smoothly fit the projected anatomy to the tracked face landmarks on screen.
 * `modelNdc` are the anatomy fit points projected through the base camera
 * (NDC); `targetNdc` are the tracker landmarks in NDC (y up).
 */
export function updateScreenFit(
  state: ScreenFitState,
  modelNdc: readonly Vec2[],
  targetNdc: readonly Vec2[],
  clampScale: readonly [number, number] = [0.6, 1.6],
): ScreenFitState {
  const n = Math.min(modelNdc.length, targetNdc.length);
  if (n < 2) return { ...state };

  let pmx = 0;
  let pmy = 0;
  let qmx = 0;
  let qmy = 0;
  for (let i = 0; i < n; i++) {
    pmx += modelNdc[i][0];
    pmy += modelNdc[i][1];
    qmx += targetNdc[i][0];
    qmy += targetNdc[i][1];
  }
  pmx /= n;
  pmy /= n;
  qmx /= n;
  qmy /= n;

  let num = 0;
  let den = 0;
  for (let i = 0; i < n; i++) {
    const ax = modelNdc[i][0] - pmx;
    const ay = modelNdc[i][1] - pmy;
    num += ax * (targetNdc[i][0] - qmx) + ay * (targetNdc[i][1] - qmy);
    den += ax * ax + ay * ay;
  }
  const targetScale = Math.min(clampScale[1], Math.max(clampScale[0], den > 1e-9 ? num / den : 1));
  const scale = state.scale + (targetScale - state.scale) * 0.5;
  const x = state.x + (qmx - scale * pmx - state.x) * 0.7;
  const y = state.y + (qmy - scale * pmy - state.y) * 0.7;
  return { scale, x, y };
}
