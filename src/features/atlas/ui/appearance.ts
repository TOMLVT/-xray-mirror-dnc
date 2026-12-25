/** Theme (light, dark, automatic), typeface and accent colour. */

import { $, $$ } from "../app/dom";
import { state, tr } from "../app/state";
import { ACCENT_CSS_KEY, ACCENT_KEY, FONT_KEY, store, THEME_KEY } from "../app/storage";
import { showBoardProps } from "../board/props";
import type { AtlasKey } from "../i18n";
import { movePill } from "./settingsDialog";

export type ThemePref = "light" | "dark" | "auto";
export const darkQuery = window.matchMedia("(prefers-color-scheme: dark)");
/** What the user chose: a fixed look, or "auto" to follow the operating system. */
export let themePref: ThemePref = ((): ThemePref => {
  const v = store.get(THEME_KEY);
  return v === "dark" || v === "auto" ? v : "light";
})();
export const resolveTheme = (p: ThemePref): "light" | "dark" => (p === "auto" ? (darkQuery.matches ? "dark" : "light") : p);

export function setThemePref(p: ThemePref): void {
  themePref = p;
  store.set(THEME_KEY, p);
  applyTheme(resolveTheme(p));
}

export function currentTheme(): "light" | "dark" {
  return document.documentElement.dataset.theme === "light" ? "light" : "dark";
}

export function applyThemeLabel(): void {
  const label = tr(currentTheme() === "dark" ? "theme.toLight" : "theme.toDark");
  $("#themeToggle").title = label;
  $("#themeToggle").setAttribute("aria-label", label);
}

export function applyTheme(theme: "light" | "dark"): void {
  document.documentElement.dataset.theme = theme;
  document.querySelector<HTMLMetaElement>('meta[name="theme-color"]')!.content = theme === "dark" ? "#2c2c2c" : "#ffffff";
  if (state.renderer) {
    state.renderer.background = theme === "dark" ? [0.1176, 0.1176, 0.1176] : [0.9608, 0.9608, 0.9608]; // --stage
    state.renderer.requestRender();
  }
  state.split?.repaint();
  applyThemeLabel();
  markThemeButtons();
  applyAccent(); // each accent has a tone per theme
  showBoardProps(); // the picture there lies on the colour of the stage
}
export type FontPref = "momo" | "google" | "roboto" | "system";
const FONT_PREFS: FontPref[] = ["momo", "google", "roboto", "system"];

function fontPref(): FontPref {
  const v = store.get(FONT_KEY) as FontPref | null;
  return v && FONT_PREFS.includes(v) ? v : "momo";
}

export function setFontPref(f: FontPref): void {
  store.set(FONT_KEY, f);
  if (f === "momo") delete document.documentElement.dataset.font;
  else document.documentElement.dataset.font = f;
  markFontButtons();
  if ($<HTMLDialogElement>("#settingsDialog").open) requestAnimationFrame(() => movePill(true));
  // Label widths change with the face, so let floating labels re-measure.
  state.renderer?.requestRender();
}

export function markFontButtons(): void {
  const cur = fontPref();
  for (const b of $$("[data-font-set]")) {
    const on = b.dataset.fontSet === cur;
    b.classList.toggle("on", on);
    b.setAttribute("aria-checked", String(on));
  }
}

const ACCENTS: { id: string; light: string; dark: string }[] = [
  { id: "blue", light: "#007AFF", dark: "#0A84FF" },
  { id: "orange", light: "#EA6A00", dark: "#FF9F0A" },
  { id: "pink", light: "#E5214A", dark: "#FF375F" },
  { id: "purple", light: "#9B45D0", dark: "#BF5AF2" },
  { id: "teal", light: "#0F8F86", dark: "#8CC7C1" },
  { id: "green", light: "#248A3D", dark: "#30D158" },
  { id: "cyan", light: "#0A84C6", dark: "#64D2FF" },
  { id: "graphite", light: "#5E6B7A", dark: "#98A2AE" },
];
const DEFAULT_ACCENT = "blue";

function accentPref(): string {
  const v = store.get(ACCENT_KEY);
  return v && (ACCENTS.some((a) => a.id === v) || /^#[0-9a-f]{6}$/i.test(v)) ? v : DEFAULT_ACCENT;
}

function hexRgb(hex: string): [number, number, number] {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}

/** Text on a filled accent: white, unless the accent is light enough that dark text reads better. */
function inkFor(hex: string): string {
  const lin = (c: number): number => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
  const [r, g, b] = hexRgb(hex).map(lin);
  const L = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  return 1.05 / (L + 0.05) >= 3 ? "#ffffff" : "#10202a";
}

function applyAccent(): void {
  const pref = accentPref();
  const a = ACCENTS.find((x) => x.id === pref);
  const light = a ? a.light : pref;
  const dark = a ? a.dark : pref;
  const film = currentTheme() === "dark" ? dark : light;
  const st = document.documentElement.style;
  st.setProperty("--film", film);
  st.setProperty("--film-ink", inkFor(film));
  st.setProperty("--film-strong", light);
  store.set(ACCENT_CSS_KEY, JSON.stringify({ light: { f: light, i: inkFor(light) }, dark: { f: dark, i: inkFor(dark) } }));
  if (state.renderer) {
    // The selected structure on the model takes the accent, lifted a little so it glows against the body.
    const [r, g, b] = hexRgb(film);
    const lift = currentTheme() === "dark" ? 0.25 : 0.05;
    state.renderer.selColor = [r + (1 - r) * lift, g + (1 - g) * lift, b + (1 - b) * lift];
    state.renderer.requestRender();
  }
  markAccentButtons();
}

export function setAccentPref(v: string): void {
  store.set(ACCENT_KEY, v);
  applyAccent();
}

function markAccentButtons(): void {
  const pref = accentPref();
  const custom = !ACCENTS.some((a) => a.id === pref);
  for (const b of $$("[data-accent]")) {
    const on = custom ? b.dataset.accent === "custom" : b.dataset.accent === pref;
    b.classList.toggle("on", on);
    b.setAttribute("aria-checked", String(on));
  }
  const swatch = $(".swatch-custom");
  if (custom) {
    swatch.style.setProperty("--sw-custom", pref);
    $<HTMLInputElement>("#accentCustom").value = pref.toLowerCase();
  } else swatch.style.removeProperty("--sw-custom");
  const name = custom ? `${tr("accent.custom")} · ${pref.toUpperCase()}` : tr(`accent.${pref}` as AtlasKey);
  $("#accentName").textContent = pref === DEFAULT_ACCENT ? `${name} · ${tr("set.default")}` : name;
}

/** The theme tiles in Settings show the saved choice (light, dark or automatic). */
export function markThemeButtons(): void {
  for (const b of $$("[data-theme-set]")) {
    const on = b.dataset.themeSet === themePref;
    b.classList.toggle("on", on);
    b.setAttribute("aria-checked", String(on));
  }
}

/** Fetch the optional typefaces in idle time so the Settings tiles never reflow on first open. */
export function warmFonts(): void {
  const go = (): void => {
    for (const fam of ["Google Sans", "Roboto"]) void document.fonts?.load(`500 30px "${fam}"`).catch(() => undefined);
  };
  if ("requestIdleCallback" in window) window.requestIdleCallback(go, { timeout: 4000 });
  else setTimeout(go, 2500);
}
