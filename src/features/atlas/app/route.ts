/**
 * Coarse page-level route identity for atlas URL hashes.
 * Transitions between different route keys push a new browser history entry so Back/Forward arrows work;
 * updates within the same key (e.g. picking another card inside Catalog or another organ in Explore)
 * replace in place so Back returns directly to the previous page/view.
 */

import { DEFAULT_SOURCE } from "../data/loader";

export function routeKeyOf(p: URLSearchParams): string {
  if (p.has("files")) return `home:${p.get("files") || "recent"}`;
  const scope = p.has("file")
    ? `file:${p.get("file")}${p.get("page") ? `:${p.get("page")}` : ""}`
    : `atlas:${p.get("atlas") || DEFAULT_SOURCE}`;
  if (p.has("catalog")) return `${scope}|catalog`;
  if (p.has("film")) return `${scope}|film:${p.get("film") || ""}`;
  if (p.has("quiz")) return `${scope}|quiz`;
  return `${scope}|explore`;
}

/** Decide whether navigating from `prevKey` to `nextKey` should push a new history entry or replace in place. */
export function shouldPushRoute(prevKey: string | null, nextKey: string): boolean {
  return prevKey !== null && prevKey !== nextKey;
}
