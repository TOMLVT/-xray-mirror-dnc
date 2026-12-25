import type { IncomingMessage, ServerResponse } from "node:http";
import { describe, expect, it, vi } from "vitest";
import {
  applySettingsPatch,
  buildSettingsPatch,
  formatSettingValue,
  parseAiAnalysis,
  settingsSnapshot,
} from "@/features/mirror/api/ai";
import { DEFAULTS, sanitizeSettings } from "@/services/settings";
import { buildChatMessages, handleAiAnalyze, parseModelJson, type AiProxyEnv } from "../../server/ai";
import type { Settings } from "@/types/common.types";

const base: Settings = { ...DEFAULTS, locale: "en" };

describe("parseAiAnalysis", () => {
  it("parses a complete model reply", () => {
    const out = parseAiAnalysis({
      summary: " The overlay is shifted left. ",
      body_state: "Head turned 12 degrees, hand raised on the right.",
      alignment_score: 72.6,
      issues: [{ title: "Offset", detail: "Skull sits left of the face", fix: "Raise fx" }],
      settings: { fx: 0.4, brain: true, style: "xray", locale: "vi", bogus: 1 },
      structures: ["Frontal bone", "Parietal bone", 42],
      next_step: "Move fx up slightly.",
    });
    expect(out.summary).toBe("The overlay is shifted left.");
    expect(out.bodyState).toContain("Head turned");
    expect(out.alignmentScore).toBe(73);
    expect(out.issues).toEqual([{ title: "Offset", detail: "Skull sits left of the face", fix: "Raise fx" }]);
    expect(out.settings).toEqual({ fx: 0.4, brain: true, style: "xray" });
    expect(out.structures).toEqual(["Frontal bone", "Parietal bone"]);
    expect(out.nextStep).toBe("Move fx up slightly.");
  });

  it("parses and clamps the VLM calibration/visual-QA block", () => {
    const out = parseAiAnalysis({
      body_type: "FULL",
      loose_clothing_detected: true,
      torso_scale_adjustment: { scaleX: 2.4, scaleY: 0.5, scaleZ: 1.06 },
      overlay_alignment_score: 0.876,
      correction_hint: "organs slightly low",
      user_feedback: "Shape looks good.",
    });
    expect(out.calibration).toEqual({
      bodyType: "full",
      looseClothingDetected: true,
      torsoScaleAdjustment: { scaleX: 1.25, scaleY: 0.8, scaleZ: 1.06 },
      overlayAlignmentScore: 0.88,
      correctionHint: "organs slightly low",
      userFeedback: "Shape looks good.",
    });
    const hostile = parseAiAnalysis({
      body_type: "giant",
      torso_scale_adjustment: { scaleX: "bad" },
      overlay_alignment_score: 88,
    });
    expect(hostile.calibration.bodyType).toBe("unknown");
    expect(hostile.calibration.looseClothingDetected).toBe(false);
    expect(hostile.calibration.torsoScaleAdjustment).toEqual({ scaleX: 1, scaleY: 1, scaleZ: 1 });
    expect(hostile.calibration.overlayAlignmentScore).toBeCloseTo(0.88, 2);
    expect(parseAiAnalysis(null).calibration.overlayAlignmentScore).toBe(0);
  });

  it("coerces missing / hostile input into a safe shape", () => {
    const out = parseAiAnalysis({ alignment_score: 999, issues: "bad", structures: null, settings: ["x"] });
    expect(out.alignmentScore).toBe(100);
    expect(out.issues).toEqual([]);
    expect(out.structures).toEqual([]);
    expect(out.settings).toEqual({});
    expect(out.summary).toBe("");
    expect(parseAiAnalysis(null).alignmentScore).toBe(0);
    expect(parseAiAnalysis({ alignment_score: "abc" }).alignmentScore).toBe(0);
  });
});

describe("buildSettingsPatch", () => {
  it("keeps valid changes and clamps numeric values to slider ranges", () => {
    const patch = buildSettingsPatch(
      { skull: false, brain: true, style: "solid", reveal: "lens", bright: 99, fx: -12, fs: 0.2, real: 0.5 },
      base,
    );
    expect(patch).toEqual({ skull: false, brain: true, style: "solid", reveal: "lens", bright: 2.2, fx: -3, fs: 0.7, real: 0.5 });
  });

  it("ignores invalid values, unknown keys and unchanged values", () => {
    const patch = buildSettingsPatch(
      {
        skull: "yes",
        style: "neon",
        reveal: "diagonal",
        bright: Number.NaN,
        fx: "1",
        // unchanged from defaults
        eyes: true,
        fs: 1,
        outline: true,
      } as Record<string, unknown>,
      base,
    );
    expect(patch).toEqual({});
  });

  it("applies a patch without disturbing locale", () => {
    const vi: Settings = { ...base, locale: "vi", brain: false };
    const patch = buildSettingsPatch({ brain: true, bright: 1.4 }, vi);
    const merged = applySettingsPatch(vi, patch);
    expect(merged.locale).toBe("vi");
    expect(merged.brain).toBe(true);
    expect(merged.bright).toBe(1.4);
    expect(vi.brain).toBe(false);
  });

  it("snapshots the AI-relevant fields including reference organ systems", () => {
    const snap = settingsSnapshot(base);
    expect(snap).toMatchObject({
      skull: true, brain: false, style: "xray", fx: 0, labels: false,
      respiratory: true, cardiovascular: true, digestive: true, urinary: true,
    });
    expect(snap).not.toHaveProperty("locale");
    expect(snap).not.toHaveProperty("showdata");
  });

  it("validates organ-system booleans in an AI settings patch", () => {
    const patch = buildSettingsPatch(
      { respiratory: false, cardiovascular: true, digestive: "yes", urinary: false, body: false },
      base,
    );
    expect(patch).toEqual({ respiratory: false, urinary: false, body: false });
  });
});

describe("formatSettingValue", () => {
  it("formats numbers, booleans, style and reveal in both languages", () => {
    expect(formatSettingValue("fs", 1.117, "en")).toBe("112%");
    expect(formatSettingValue("fx", -0.4, "en")).toBe("-0.4 cm");
    expect(formatSettingValue("fy", 1.2, "vi")).toBe("+1.2 cm");
    expect(formatSettingValue("real", 0.25, "en")).toBe("25%");
    expect(formatSettingValue("bright", 1.234, "en")).toBe("1.23");
    expect(formatSettingValue("brain", true, "en")).toBe("on");
    expect(formatSettingValue("brain", false, "vi")).toBe("tắt");
    expect(formatSettingValue("style", "solid", "vi")).toBe("Đặc");
    expect(formatSettingValue("reveal", "lens", "en")).toBe("X-ray lens (follows your fingertip)");
    expect(formatSettingValue("reveal", "lens", "vi")).toBe("Thấu kính X-quang (theo đầu ngón tay)");
  });
});

describe("proxy JSON extraction", () => {
  it("accepts plain, fenced and prose-wrapped JSON objects", () => {
    expect(parseModelJson('{"a":1}')).toEqual({ a: 1 });
    expect(parseModelJson('```json\n{"a":2}\n```')).toEqual({ a: 2 });
    expect(parseModelJson('Here you go:\n```json\n{"a":3}\n```')).toEqual({ a: 3 });
    expect(parseModelJson('Result: {"a": {"b": 4}} thanks')).toEqual({ a: { b: 4 } });
    expect(() => parseModelJson("not json")).toThrow();
  });
});

describe("chat message builder", () => {
  const settings = sanitizeSettings({ ...base, locale: "vi" }, "vi");
  const payload = {
    locale: "vi" as const,
    mode: "demo" as const,
    metrics: null,
    settings: settingsSnapshot(settings),
    structures: ["Frontal bone"],
    frame: { width: 1024, height: 768 },
  };

  it("embeds the state JSON, locale and allowed structures in the prompt", () => {
    const messages = buildChatMessages({ ...payload });
    expect(messages).toHaveLength(2);
    const system = messages[0].content as string;
    expect(system).toContain("Vietnamese");
    expect(system).toContain("Frontal bone");
    expect(system).toContain("Heart");
    expect(system).toContain("alignment_score");
    expect(system).toContain("0.3–2.2");
    expect(system).toContain("reference anatomy");
    expect(system).toContain("NOT patient-specific anatomy");
    expect(system).toContain("respiratory");
    expect(system).toContain("urinary");
    const user = messages[1].content as string;
    expect(user).toContain('"mode": "demo"');
    expect(user).toContain('"style": "xray"');
    expect(user).toContain("no image attached");
  });

  it("includes calibration instructions and pointed-organ context", () => {
    const messages = buildChatMessages({
      ...payload,
      task: "organ",
      focusOrgan: "liver",
    });
    const system = messages[0].content as string;
    expect(system).toContain("body_type");
    expect(system).toContain("torso_scale_adjustment");
    expect(system).toContain("overlay_alignment_score");
    expect(system).toContain("focus_organ");
    const user = messages[1].content as string;
    expect(user).toContain('"task": "organ"');
    expect(user).toContain('"id": "liver"');
    expect(user).toContain("normalized_anchor");
    expect(user).toContain("spine_blend");
  });

  it("attaches a valid image as an image_url content part", () => {
    const messages = buildChatMessages({
      ...payload,
      imageDataUrl: "data:image/jpeg;base64,AAAA",
    });
    const user = messages[1].content;
    expect(Array.isArray(user)).toBe(true);
    const parts = user as Array<{ type: string; image_url?: { url: string } }>;
    expect(parts[0].type).toBe("text");
    expect(parts[1]).toEqual({ type: "image_url", image_url: { url: "data:image/jpeg;base64,AAAA" } });
  });

  it("ignores non-image data URLs", () => {
    const messages = buildChatMessages({ ...payload, imageDataUrl: "javascript:alert(1)" });
    expect(typeof messages[1].content).toBe("string");
  });
});

describe("handleAiAnalyze (serverless handler)", () => {
  const env: AiProxyEnv = { apiKey: "test-key", baseUrl: "https://llm.example/v1", model: "dnc-llm", member: "Test" };

  function fakeExchange(req: Partial<IncomingMessage> & { body?: unknown }): Promise<{ res: ServerResponse; status: number; body: Record<string, unknown> }> {
    return new Promise((resolve, reject) => {
      let status = 0;
      let body: Record<string, unknown> = {};
      const res = {
        set statusCode(value: number) { status = value; },
        get statusCode() { return status; },
        setHeader() {},
        end(chunk?: string) {
          try {
            if (typeof chunk === "string" && chunk) body = JSON.parse(chunk) as Record<string, unknown>;
            resolve({ res: res as unknown as ServerResponse, status, body });
          } catch (error) { reject(error); }
        },
      };
      const message = { method: "POST", url: "/api/ai/analyze", ...req } as unknown as IncomingMessage;
      void handleAiAnalyze(message, res as unknown as ServerResponse, env);
    });
  }

  it("accepts a Vercel pre-parsed JSON body and forwards the OpenAI-compatible request", async () => {
    const fetchMock = vi.fn(async () =>
      new Response(
        JSON.stringify({ model: "dnc-llm", choices: [{ message: { content: '{"summary":"ok","alignment_score":88}' } }] }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      ),
    );
    vi.stubGlobal("fetch", fetchMock);
    try {
      const { status, body } = await fakeExchange({
        body: { locale: "vi", mode: "demo", settings: {}, structures: ["Frontal bone"], frame: { width: 640, height: 480 } },
      });
      expect(status).toBe(200);
      expect(body).toMatchObject({ model: "dnc-llm", result: { summary: "ok", alignment_score: 88 } });
      expect(fetchMock).toHaveBeenCalledTimes(1);
      const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
      expect(url).toBe("https://llm.example/v1/chat/completions");
      expect((init.headers as Record<string, string>).Authorization).toBe("Bearer test-key");
      expect(String(init.body)).toContain('"model":"dnc-llm"');
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("rejects non-POST, missing key and upstream failures with JSON errors", async () => {
    const get = await fakeExchange({ method: "GET", body: {} });
    expect(get.status).toBe(405);
    expect(get.body.error).toBe("method_not_allowed");

    vi.stubGlobal("fetch", vi.fn(async () => new Response("{}", { status: 500 })));
    try {
      const failed = await fakeExchange({ body: { locale: "en" } });
      expect(failed.status).toBe(502);
      expect(failed.body.error).toBe("upstream_error");
    } finally {
      vi.unstubAllGlobals();
    }

    const noKey = await new Promise<{ status: number; body: Record<string, unknown> }>((resolve) => {
      const res = {
        statusCode: 0,
        setHeader() {},
        end(chunk?: string) { resolve({ status: this.statusCode, body: JSON.parse(chunk ?? "{}") as Record<string, unknown> }); },
      };
      void handleAiAnalyze(
        { method: "POST", url: "/api/ai/analyze", body: {} } as unknown as IncomingMessage,
        res as unknown as ServerResponse,
        { ...env, apiKey: "" },
      );
    });
    expect(noKey.status).toBe(503);
    expect(noKey.body.error).toBe("ai_not_configured");
  });
});
