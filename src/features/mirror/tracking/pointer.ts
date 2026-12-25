/**
 * Layer-1 fingertip organ picking. Runs purely in the render loop (no LLM):
 * takes the visible organ label anchors and the hand landmarks, and returns the
 * OrganDef id whose screen-space anchor is nearest index fingertip 8.
 */

export interface PointerAnchor {
  organId?: string;
  /** Unmirrored stage pixels, y up (same space as BodyRig.labelAnchors). */
  x: number;
  y: number;
  layer: string;
}

export interface PointerHand {
  /** Normalized unmirrored tracker coordinates (x right, y down), hand landmark 8 = index tip. */
  x: number;
  y: number;
}

export function pickOrganAtTip(
  hands: readonly (readonly PointerHand[])[],
  anchors: readonly PointerAnchor[],
  width: number,
  height: number,
  allowLayer: (layer: string) => boolean,
  maxDist?: number,
): string | null {
  if (!hands.length || !anchors.length || !(width > 0) || !(height > 0)) return null;
  const limit = maxDist ?? 0.11 * Math.min(width, height);
  let best: string | null = null;
  let bestDist = limit;
  for (const hand of hands) {
    const tip = hand[8];
    if (!tip) continue;
    const tx = (1 - tip.x) * width;
    const ty = tip.y * height;
    for (const anchor of anchors) {
      if (!anchor.organId || !allowLayer(anchor.layer)) continue;
      const dist = Math.hypot(tx - (width - anchor.x), ty - (height - anchor.y));
      if (dist < bestDist) {
        bestDist = dist;
        best = anchor.organId;
      }
    }
  }
  return best;
}
