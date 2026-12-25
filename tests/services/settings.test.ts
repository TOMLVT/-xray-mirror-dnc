import { describe, expect, it } from "vitest";
import {
  applyPreset,
  DEFAULTS,
  loadSettings,
  NUMERIC_RANGES,
  resetFit,
  sanitizeSettings,
  saveSettings,
  STORAGE_KEY,
} from "@/services/settings";
import type { Settings } from "@/types/common.types";

function memoryStorage(initial: Record<string, string> = {}) {
  const data = new Map(Object.entries(initial));
  return {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => void data.set(key, value),
    dump: () => data,
  };
}

describe("sanitizeSettings", () => {
  it("returns defaults for missing or malformed input", () => {
    expect(sanitizeSettings(null, "en")).toEqual({ ...DEFAULTS, locale: "en" });
    expect(sanitizeSettings("junk", "vi")).toEqual({ ...DEFAULTS, locale: "vi" });
    expect(sanitizeSettings(42, "en")).toEqual({ ...DEFAULTS, locale: "en" });
  });

  it("clamps every numeric field to its slider range", () => {
    const maxed = sanitizeSettings(
      Object.fromEntries(Object.keys(NUMERIC_RANGES).map((key) => [key, Number.MAX_VALUE])),
      "en",
    );
    for (const [key, [, max]] of Object.entries(NUMERIC_RANGES)) {
      expect(maxed[key as keyof Settings]).toBe(max);
    }
    const bottomed = sanitizeSettings(
      Object.fromEntries(Object.keys(NUMERIC_RANGES).map((key) => [key, -Number.MAX_VALUE])),
      "en",
    );
    for (const [key, [min]] of Object.entries(NUMERIC_RANGES)) {
      expect(bottomed[key as keyof Settings]).toBe(min);
    }
  });

  it("rejects non-finite numbers and unknown enum values", () => {
    const out = sanitizeSettings(
      { bright: Number.NaN, real: Infinity, fs: "1.2", style: "neon", reveal: "sideways", locale: "fr" },
      "en",
    );
    expect(out.bright).toBe(DEFAULTS.bright);
    expect(out.real).toBe(DEFAULTS.real);
    expect(out.fs).toBe(DEFAULTS.fs);
    expect(out.style).toBe("xray");
    expect(out.reveal).toBe("whole");
    expect(out.locale).toBe("en");
  });

  it("keeps valid stored values including booleans and locale", () => {
    const out = sanitizeSettings(
      {
        skull: false,
        brain: true,
        muscles: true,
        eyes: false,
        outline: false,
        hands: false,
        labels: true,
        showdata: true,
        style: "solid",
        reveal: "lens",
        bright: 1.7,
        real: 0.5,
        feather: 0.4,
        cut: 0.25,
        fs: 1.2,
        fx: -2,
        locale: "vi",
      },
      "en",
    );
    expect(out).toMatchObject({
      skull: false,
      brain: true,
      muscles: true,
      eyes: false,
      outline: false,
      hands: false,
      labels: true,
      showdata: true,
      style: "solid",
      reveal: "lens",
      bright: 1.7,
      real: 0.5,
      feather: 0.4,
      cut: 0.25,
      fs: 1.2,
      fx: -2,
      locale: "vi",
    });
  });
});

describe("settings persistence", () => {
  it("round-trips through storage", () => {
    const storage = memoryStorage();
    const settings: Settings = { ...DEFAULTS, locale: "en", brain: true, style: "solid", fx: 1.5 };
    saveSettings(storage, settings);
    expect(storage.dump().has(STORAGE_KEY)).toBe(true);
    expect(loadSettings(storage)).toEqual(settings);
  });

  it("falls back to defaults on corrupt JSON and tolerates failing storage", () => {
    const corrupt = memoryStorage({ [STORAGE_KEY]: "{not json" });
    expect(loadSettings(corrupt)).toEqual({ ...DEFAULTS, locale: expect.any(String) });
    const throwing = {
      getItem: () => {
        throw new Error("blocked");
      },
      setItem: () => {
        throw new Error("blocked");
      },
    };
    expect(() => saveSettings(throwing, DEFAULTS)).not.toThrow();
    expect(loadSettings(throwing)).toEqual({ ...DEFAULTS, locale: expect.any(String) });
  });
});

describe("presets and fit reset", () => {
  const base: Settings = { ...DEFAULTS, locale: "en", labels: true, hands: false, style: "solid" };

  it("skull preset enables skull, eyes, outline and keeps hands and labels untouched", () => {
    const out = applyPreset(base, "skull");
    expect(out.skull).toBe(true);
    expect(out.brain).toBe(false);
    expect(out.muscles).toBe(false);
    expect(out.eyes).toBe(true);
    expect(out.outline).toBe(true);
    expect(out.hands).toBe(false);
    expect(out.labels).toBe(true);
    expect(out.style).toBe("solid");
  });

  it("brain preset shows brain without skull, muscles or eyes", () => {
    const out = applyPreset(base, "brain");
    expect(out).toMatchObject({ skull: false, brain: true, muscles: false, eyes: false, outline: true });
  });

  it("all preset enables every anatomy layer including reference organs", () => {
    const out = applyPreset(base, "all");
    expect(out).toMatchObject({
      skull: true, brain: true, muscles: true, eyes: true, outline: true,
      body: true, respiratory: true, cardiovascular: true, digestive: true, urinary: true,
    });
  });

  it("organs preset enables the body rig organs without brain or muscles; body preset hides organs", () => {
    const organs = applyPreset(base, "organs");
    expect(organs).toMatchObject({
      skull: true, brain: false, muscles: false, eyes: true, outline: true,
      body: true, respiratory: true, cardiovascular: true, digestive: true, urinary: true,
    });
    const skeletonOnly = applyPreset({ ...base, respiratory: true, digestive: true }, "body");
    expect(skeletonOnly).toMatchObject({
      body: true, respiratory: false, cardiovascular: false, digestive: false, urinary: false,
    });
  });

  it("keeps organ-system booleans through sanitizeSettings", () => {
    const out = sanitizeSettings(
      { respiratory: false, cardiovascular: true, digestive: false, urinary: true },
      "en",
    );
    expect(out).toMatchObject({ respiratory: false, cardiovascular: true, digestive: false, urinary: true });
  });

  it("resetFit only resets fit fields", () => {
    const out = resetFit({ ...base, fs: 1.3, fw: 1.1, fh: 0.9, fd: 1.2, fx: 1, fy: -2, fz: 2 });
    expect(out).toMatchObject({ fs: 1, fw: 1, fh: 1, fd: 1, fx: 0, fy: 0, fz: 0 });
    expect(out.labels).toBe(true);
    expect(out.style).toBe("solid");
  });
});
