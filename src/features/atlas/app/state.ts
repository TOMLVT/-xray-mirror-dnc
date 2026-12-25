/** What the whole atlas page shares. Anything only one module needs stays in that module. */

import { STORAGE_KEY, loadSettings } from "@/services/settings";
import type { Locale, Settings } from "@/types/common.types";
import type { CatalogView } from "../catalog/view";
import type { LoadedAtlas } from "../data/loader";
import type { Atlas } from "../data/model";
import type { FilmPlayer } from "../film/player";
import { at, categoryLabel, type AtlasKey } from "../i18n";
import type { ImageViewer } from "../imageViewer/imageViewer";
import type { SplitView } from "../split/view";
import type { AtlasRenderer } from "../viewer/renderer";
import { storage } from "./storage";
import type { PracticeFile } from "../practice/model";

export type Mode = "explore" | "quiz" | "film" | "catalog" | "home";

interface AtlasState {
  settings: Settings;
  locale: Locale;
  mode: Mode;

  // Made once by boot() in main.ts; what runs before that checks for them.
  renderer: AtlasRenderer;
  split: SplitView;
  films: FilmPlayer;
  catalog: CatalogView;
  /** Full-screen picture viewer, made when the first picture is opened. */
  viewer: ImageViewer | null;

  /** The practice file being worked on; null while exploring freely. */
  file: PracticeFile | null;

  atlas: Atlas | null;
  loaded: LoadedAtlas | null;
  catOn: Record<string, boolean>;
  userHidden: Uint8Array<ArrayBuffer>;
  selection: number;
  /** The camera is framed on the selection, so "Focus" now zooms back out. */
  focused: boolean;
  /** What was visible before "Isolate", so the same button can bring it back. */
  isolateSnap: { hidden: Uint8Array; cat: Record<string, boolean> } | null;
  /** The structure "Isolate" left on screen, and whether its layers were put back together by hand. */
  isolated: number;
  splitDismissed: boolean;

  /** Scroll position to return to once the description and its picture have loaded. */
  pendingScroll: number | null;
  /** The place in the catalogue a link or a reload asks for ("" for wherever it was), until the atlas is there. */
  pendingCatalog: string | null;
}

const settings = loadSettings(storage);

const initial: Omit<AtlasState, "renderer" | "split" | "films" | "catalog"> = {
  settings,
  // The atlas opens in Vietnamese unless the user has already chosen a language (here or in the mirror).
  locale: storage?.getItem(STORAGE_KEY) ? settings.locale : "vi",
  mode: "explore",
  viewer: null,
  file: null,
  atlas: null,
  loaded: null,
  catOn: {},
  userHidden: new Uint8Array(0),
  selection: -1,
  focused: false,
  isolateSnap: null,
  isolated: -1,
  splitDismissed: false,
  pendingScroll: null,
  pendingCatalog: null,
};

export const state = initial as AtlasState;

export const fmt = (n: number): string => n.toLocaleString(state.locale === "vi" ? "vi-VN" : "en-US");
export const tr = (key: AtlasKey, vars?: Record<string, string | number>): string => at(state.locale, key, vars);
export const catName = (k: string): string => categoryLabel(state.locale, k, state.atlas?.categories[k]?.label ?? k);
export const isNarrow = (): boolean => window.matchMedia("(max-width: 900px)").matches;
