/** Browser storage that never throws, and the keys the atlas keeps things under. */

export const storage: Storage | null = (() => {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
})();

export const store = {
  get: (k: string): string | null => {
    try {
      return storage?.getItem(k) ?? null;
    } catch {
      return null;
    }
  },
  set: (k: string, v: string): void => {
    try {
      storage?.setItem(k, v);
    } catch {
      /* storage blocked */
    }
  },
};

/** This tab only, but kept across reloads. */
export const tabStore = {
  get: (k: string): string | null => {
    try {
      return window.sessionStorage.getItem(k);
    } catch {
      return null;
    }
  },
  set: (k: string, v: string): void => {
    try {
      window.sessionStorage.setItem(k, v);
    } catch {
      /* storage blocked or full */
    }
  },
};

export const SOURCE_KEY = "xr_atlas_source";
/** The last atlas shown for each sex, so switching back returns to it. */
export const SEX_SOURCE_KEY = "xr_atlas_source_";
/** What was being looked at, per atlas (see session.ts). */
export const SESSION_KEY = "xr_atlas_session_";
export const AI_KEY = "xr_atlas_ai";
export const THEME_KEY = "xr_atlas_theme";
export const BEST_KEY = "xr_atlas_quiz_best";
export const VIEW_KEY = "xr_atlas_view2"; // "2": Basic became the default; earlier saved views start over
export const ARRANGE_KEY = "xr_atlas_layers"; // how the layers of a structure are laid out
export const LAYER_LIST_KEY = "xr_atlas_layer_list"; // "shut": the list of layers in the panel stays folded
export const INSP_KEY = "xr_atlas_insp_w";
export const SIDE_KEY = "xr_atlas_side_w";
export const MINI_KEY = "xr_atlas_side_mini";
export const INSP_MINI_KEY = "xr_atlas_insp_mini";
/** The sidebar page that is open, for a reload of this tab; atlas.html reads it (and MINI_KEY) before first paint. */
export const PAGE_KEY = "xr_atlas_side_page";
/** Expanded branches and scroll of the structure tree, per atlas source. */
export const TREE_STATE_KEY = "xr_atlas_tree_";
/** "comments" while they are open in the right panel, for a reload of this tab. */
export const RIGHT_KEY = "xr_atlas_right_page";

export const FONT_KEY = "xr_atlas_font";

export const ACCENT_KEY = "xr_atlas_accent";
export const ACCENT_CSS_KEY = "xr_atlas_accent_css"; // resolved colours, applied by the inline <head> script before first paint
