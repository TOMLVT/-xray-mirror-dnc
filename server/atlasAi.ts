import type { IncomingMessage, ServerResponse } from "node:http";
import { parseModelJson, readJsonBody, sendJson, type AiProxyEnv, type ChatMessage } from "./ai.js";

/** What the atlas page sends: one selected structure and where it sits. */
export interface AtlasExplainRequest {
  locale: "vi" | "en";
  name: string;
  latin?: string;
  fmaId?: string;
  category?: string;
  path?: string[];
}

/** What the model must answer (validated before it reaches the page). */
export interface AtlasExplanation {
  name_local: string;
  summary: string;
  location: string;
  function: string;
  clinical: string;
  relations: { name: string; en: string }[];
  quiz: { question: string; answer: string }[];
}

const UPSTREAM_TIMEOUT_MS = 55_000;
const DEFAULT_BASE_URL = "https://llm.ttpmsandbox.us.kg/v1";
const DEFAULT_MODEL = "dnc-llm";

const clean = (v: unknown, max: number): string => (typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, max) : "");

export function parseExplainRequest(body: Record<string, unknown>): AtlasExplainRequest {
  const name = clean(body.name, 160);
  if (!name) throw Object.assign(new Error("name is required"), { status: 400 });
  const path = Array.isArray(body.path) ? body.path.map((p) => clean(p, 120)).filter(Boolean).slice(0, 8) : [];
  return {
    locale: body.locale === "en" ? "en" : "vi",
    name,
    latin: clean(body.latin, 160) || undefined,
    fmaId: clean(body.fmaId, 20) || undefined,
    category: clean(body.category, 60) || undefined,
    path,
  };
}

export function buildExplainMessages(req: AtlasExplainRequest): ChatMessage[] {
  const lang = req.locale === "vi" ? "Vietnamese (tiếng Việt, medical terminology as used in Vietnamese medical schools)" : "English";
  const system = [
    "You are an anatomy lecturer helping medical students use a 3D anatomy atlas (BodyParts3D / FMA).",
    `Answer in ${lang}. Be accurate and concise; this is for education, never for diagnosis.`,
    "If you are not sure about a fact, leave it out rather than guessing. Do not invent measurements.",
    "Return ONLY a JSON object with exactly these keys:",
    '{"name_local": "the structure\'s name in the answer language (keep the side, e.g. left/right)",',
    ' "summary": "2-3 sentences",',
    ' "location": "1-2 sentences: where it lies and its main borders",',
    ' "function": "1-2 sentences",',
    ' "clinical": "1-2 sentences of common clinical relevance",',
    ' "relations": [{"name": "related structure in the answer language", "en": "its English anatomical name (FMA style, e.g. \'pericardium\')"}] (up to 5),',
    ' "quiz": [{"question": "short self-test question", "answer": "short answer"}] (2 items)}',
  ].join("\n");
  const facts = [
    `Structure: ${req.name}`,
    req.latin ? `Latin: ${req.latin}` : "",
    req.fmaId ? `FMA ID: ${req.fmaId}` : "",
    req.category ? `Layer: ${req.category}` : "",
    req.path?.length ? `Location in the body (part-of path): ${req.path.join(" > ")}` : "",
  ]
    .filter(Boolean)
    .join("\n");
  return [
    { role: "system", content: system },
    { role: "user", content: facts },
  ];
}

export function normalizeExplanation(raw: unknown): AtlasExplanation {
  const o = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const relations = Array.isArray(o.relations)
    ? o.relations
        .map((r) => {
          if (typeof r === "string") return { name: clean(r, 80), en: "" };
          const item = (r && typeof r === "object" ? r : {}) as Record<string, unknown>;
          return { name: clean(item.name, 80) || clean(item.en, 80), en: clean(item.en, 80) };
        })
        .filter((r) => r.name)
        .slice(0, 6)
    : [];
  const quiz = Array.isArray(o.quiz)
    ? o.quiz
        .map((q) => {
          const item = (q && typeof q === "object" ? q : {}) as Record<string, unknown>;
          return { question: clean(item.question, 240), answer: clean(item.answer, 240) };
        })
        .filter((q) => q.question && q.answer)
        .slice(0, 3)
    : [];
  const out: AtlasExplanation = {
    name_local: clean(o.name_local, 160),
    summary: clean(o.summary, 900),
    location: clean(o.location, 600),
    function: clean(o.function, 600),
    clinical: clean(o.clinical, 600),
    relations,
    quiz,
  };
  if (!out.summary && !out.location && !out.function) throw new Error("The model returned no explanation");
  return out;
}

/** POST /api/ai/explain: explain one atlas structure through the same OpenAI-compatible upstream. */
export async function handleAtlasExplain(req: IncomingMessage, res: ServerResponse, env: AiProxyEnv): Promise<void> {
  if (req.method !== "POST") {
    sendJson(res, 405, { error: "method_not_allowed", message: "Use POST" });
    return;
  }
  if (!env.apiKey) {
    sendJson(res, 503, { error: "ai_not_configured", message: "TTPM_LLM_API_KEY is not set." });
    return;
  }
  let request: AtlasExplainRequest;
  try {
    request = parseExplainRequest(await readJsonBody(req));
  } catch (error) {
    const status = (error as { status?: number }).status ?? 400;
    sendJson(res, status, { error: "bad_request", message: error instanceof Error ? error.message : "Invalid JSON" });
    return;
  }
  const baseUrl = (env.baseUrl || DEFAULT_BASE_URL).replace(/\/+$/, "");
  const model = env.model || DEFAULT_MODEL;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), UPSTREAM_TIMEOUT_MS);
  try {
    const upstream = await fetch(`${baseUrl}/chat/completions`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${env.apiKey}` },
      body: JSON.stringify({
        model,
        messages: buildExplainMessages(request),
        response_format: { type: "json_object" },
        temperature: 0.2,
        max_tokens: 1800,
      }),
      signal: controller.signal,
    });
    const raw = (await upstream.json().catch(() => null)) as Record<string, unknown> | null;
    if (!upstream.ok) {
      const errObj = raw?.error as { message?: string } | string | undefined;
      const message = typeof errObj === "string" ? errObj : errObj?.message || `Upstream HTTP ${upstream.status}`;
      sendJson(res, 502, { error: "upstream_error", status: upstream.status, message });
      return;
    }
    const choices = raw?.choices as Array<{ message?: { content?: unknown } }> | undefined;
    const content = choices?.[0]?.message?.content;
    if (typeof content !== "string" || !content.trim()) {
      sendJson(res, 502, { error: "empty_response", message: "The model returned no content" });
      return;
    }
    let result: AtlasExplanation;
    try {
      result = normalizeExplanation(parseModelJson(content));
    } catch (error) {
      sendJson(res, 502, { error: "invalid_json", message: error instanceof Error ? error.message : "Invalid JSON" });
      return;
    }
    sendJson(res, 200, { result, model: typeof raw?.model === "string" ? raw.model : model });
  } catch (error) {
    const aborted = error instanceof Error && error.name === "AbortError";
    sendJson(res, 502, {
      error: aborted ? "timeout" : "ai_failed",
      message: aborted ? "The AI request timed out" : error instanceof Error ? error.message : String(error),
    });
  } finally {
    clearTimeout(timer);
  }
}
