/** A structure's name in the interface language and in the other one. */

import { mirrorNameVi } from "@/utils/mirrorLink";
import { state } from "../app/state";

/** Best Vietnamese name for a concept: the mirror's own, else a fully translated built one. */
export function viLabel(ci: number): string {
  if (!state.atlas) return "";
  return mirrorNameVi(state.atlas.concepts[ci].name) || state.atlas.viDisplayName(ci);
}

/** A concept's name in the interface language (English when no Vietnamese one is known). */
export function nameOf(ci: number): string {
  return (state.locale === "vi" && viLabel(ci)) || state.atlas!.displayName(ci);
}

/** The name in the other language, or "" when there is none or it says the same. */
export function otherName(ci: number): string {
  const other = state.locale === "vi" ? state.atlas!.displayName(ci) : viLabel(ci);
  return other && other !== nameOf(ci) ? other : "";
}

/** "Tim · Heart" in Vietnamese, "Heart" in English. */
export function bothNames(ci: number): string {
  const other = state.locale === "vi" ? otherName(ci) : "";
  return other ? `${nameOf(ci)} · ${other}` : nameOf(ci);
}
