import type { IncomingMessage, ServerResponse } from "node:http";
import { STRUCTURES } from "../src/core/anatomy.js";
import type { AiAnalyzePayload } from "../src/core/ai.js";

export interface AiProxyEnv {
  apiKey: string;
  baseUrl: string;
  model: string;
  member: string;
}

interface ChatTextPart {
  type: "text";
  text: string;
}

interface ChatImagePart {
  type: "image_url";
  image_url: { url: string };
}

export interface ChatMessage {
  role: "system" | "user";
  content: string | (ChatTextPart | ChatImagePart)[];
}

const MAX_BODY_BYTES = 12 * 1024 * 1024;
const UPSTREAM_TIMEOUT_MS = 55_000;
const DEFAULT_BASE_URL = "https://llm.ttpmsandbox.us.kg/v1";
const DEFAULT_MODEL = "dnc-llm";

function sendJson(res: ServerResponse, status: number, body: unknown): void {
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", "no-store");
  res.end(JSON.stringify(body));
}

type RequestWithBody = IncomingMessage & { body?: unknown };

async function readJsonBody(req: RequestWithBody): Promise<Record<string, unknown>> {
  let parsed: unknown;
  if (req.body !== undefined) {
    // Vercel (and some middleware) parse the JSON body before invoking the handler.
    parsed = typeof req.body === "string" ? JSON.parse(req.body) : req.body;
  } else {
    const chunks: Buffer[] = [];
    let size = 0;
    for await (const chunk of req) {
      const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk as Uint8Array);
      size += buf.length;
      if (size > MAX_BODY_BYTES) throw Object.assign(new Error("Request body too large"), { status: 413 });
      chunks.push(buf);
    }
    parsed = JSON.parse(Buffer.concat(chunks).toString("utf8"));
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw Object.assign(new Error("Body must be a JSON object"), { status: 400 });
  }
  return parsed as Record<string, unknown>;
}

/** Models sometimes wrap JSON in code fences or prose; extract the object. */
export function parseModelJson(content: string): unknown {
  let text = content.trim();
  const fence = text.match(/^```(?:json)?\s*([\s\S]*?)```$/i);
  if (fence) text = fence[1].trim();
  if (!text.startsWith("{")) {
    const start = text.indexOf("{");
    const end = text.lastIndexOf("}");
    if (start >= 0 && end > start) text = text.slice(start, end + 1);
  }
  return JSON.parse(text);
}

const SCHEMA_EXAMPLE = `{
  "summary": "string",
  "body_state": "string",
  "alignment_score": 0,
  "issues": [{"title": "string", "detail": "string", "fix": "string"}],
  "settings": { "style": "xray", "brain": true, "real": 0.25 },
  "structures": ["Frontal bone"],
  "next_step": "string"
}`;

function buildSystemPrompt(locale: "vi" | "en", allowedStructures: string[]): string {
  const language = locale === "vi" ? "Vietnamese (Tiếng Việt)" : "English";
  return `You are the reasoning and vision assistant built into "X-Ray Mirror", an educational augmented-reality anatomy mirror.
The app overlays a generic adult 3D anatomy dataset (skull, brain, eyes, muscles, hand bones) and a textbook-proportioned full-body skeleton (cervical/thoracic/lumbar spine, rib cage with costal cartilage, sternum, clavicles, scapulae, pelvis and sacrum, humerus, radius, ulna, femur, patella, tibia, fibula, foot bones) onto a live camera picture. MediaPipe tracks the face (478-point mesh), hands (21 points each) and body (33-point pose with a segmentation mask); the skeleton is posed from those landmarks. A camera cannot see inside the body: every structure drawn is a generic model placed by pose, never an image of the user's real organs or bones.

You receive:
1. A JPEG of the current view (mirrored camera picture, semi-transparent 3D anatomy overlay, labels/HUD if enabled).
2. Live tracking metrics (head orientation yaw/pitch/roll, estimated distance, jaw opening, face/hand detection, screen-fit scale/shift, FPS) and "metrics.body": coverage (none/head/upper/torso/full), visibleJoints of 33, visibilityMean, headSource ("face" = skull fitted to the face mesh, "pose" = skull placed from body pose because the face is too far/small), shoulderTiltDeg, torsoLeanDeg, turnDeg (+ = subject's left shoulder nearer the camera), elbowDeg/kneeDeg [left,right] (180 = straight), pxPerCm.
3. The current display settings used to render the overlay.

Your job: reason about how accurately the rendered anatomy matches the person's ACTUAL body state and position in the frame (head alignment, size, tilt, occlusion, hand skeleton alignment), and judge how clearly the "see-through" X-ray effect reads. Then propose concrete display-setting changes that align the anatomy better with the real body.

Visual checklist (use the image, not just the metrics):
- Is the skull/brain/muscles overlay centred on and scaled to the visible face/head, or shifted / too small / too large / rotated wrongly? Suggest fit values (fs, fw, fh, fd, fx, fy, fz) in small, deliberate steps.
- Does the overlay hide the face too much or too little? Tune "real" (0 = anatomy fully opaque, 1 = real face fully visible), "bright", "feather".
- Is the layer set sensible for what the user is looking at? E.g. solid style with muscles hides skull/brain labels; several X-ray layers wash out.
- Are reveal/cut or the lens mode helping or clipping away the important anatomy?
- Is the hand skeleton aligned with the visible hand? (hands layer)
- Body skeleton (body layer): do the shoulders, spine and rib cage sit inside the visible torso; do the arm and leg bones follow the visible limbs and bend at the visible elbows/knees; is the pelvis at the hips? If coverage is "upper" or "torso", the legs/pelvis cannot be shown — tell the user to step back so the hips and feet are in frame, and keep the camera at chest height. If headSource is "pose", the detailed face fit is off; suggest coming closer for head detail, or accept it for full-body viewing. Low visibilityMean usually means poor light, baggy clothing or limbs leaving the frame.
- Are labels cluttering or useful?

Setting semantics and ranges:
- Layers (boolean): skull, brain, muscles, eyes, outline (head silhouette), hands (hand bones), body (full-body skeleton below the head), labels (anatomical labels).
- style: "xray" (glowing see-through edges) or "solid" (lit opaque surfaces, hides inner layers).
- bright: 0.3–2.2; real: 0–1; feather: 0–1 (softness of edges and reveal cut); cut: 0–1.
- reveal: "whole" | "left" | "right" | "top" | "bottom" | "lens".
- Fit (head model only; the body skeleton is scaled automatically from the body landmarks): fs overall size 0.7–1.4; fw/fh/fd width/height/depth 0.8–1.25; fx/fy/fz offsets in cm: fx -3–3, fy -4–4, fz -4–4. The view is mirrored like a mirror, so the horizontal correction appears flipped on screen relative to model space.

Rules:
- Educational use only. Never diagnose disease, never claim the overlay is a scan of the user's real organs; it is a generic dataset. If the face is not detected or the image is unclear, say so honestly.
- Only put settings you actually want to change inside "settings" (an object with any subset of: skull, brain, muscles, eyes, outline, hands, body, labels, style, bright, real, feather, reveal, cut, fs, fw, fh, fd, fx, fy, fz). Values must be inside the ranges above. Keep changes minimal and justified by an issue. If the current view is already good, return {} or at most tiny tweaks. Never include locale, showdata or other fields.
- "alignment_score" is an integer 0–100: how well the anatomy overlay matches the real body in this frame.
- "body_state": concise description of the visible posture/head orientation/hands inferred from the image AND metrics (e.g. standing upright with the whole body in frame, torso turned to one side, left arm raised, knees slightly bent, head turned, close to camera).
- "issues": at most 4 items with a short title, evidence-based detail, and concrete fix.
- "structures": at most 5 canonical names from this exact list: ${allowedStructures.join(", ")}.
- "next_step": one concrete action the user should do next.
- Write all human-readable text in ${language}.
- Reply with a single valid JSON object, no markdown, no prose before or after.

JSON shape:
${SCHEMA_EXAMPLE}`;
}

export function buildChatMessages(payload: Record<string, unknown>): ChatMessage[] {
  const locale = payload.locale === "vi" ? "vi" : "en";
  const allowed = Object.keys(STRUCTURES);
  const image = typeof payload.imageDataUrl === "string" ? payload.imageDataUrl : "";
  const hasImage = /^data:image\/(jpeg|png|webp);base64,/.test(image) && image.length <= MAX_BODY_BYTES;
  const context = {
    locale,
    mode: payload.mode === "demo" ? "demo" : "live",
    frame: payload.frame ?? null,
    metrics: payload.metrics ?? null,
    settings: payload.settings ?? null,
    structures: Array.isArray(payload.structures) ? payload.structures : allowed,
  };
  const text = `Current X-Ray Mirror state (JSON):\n${JSON.stringify(context, null, 2)}\n\nAnalyze the attached frame${hasImage ? "" : " (no image attached; rely on the metrics and settings)"} and return the JSON object.`;
  const userContent: string | (ChatTextPart | ChatImagePart)[] = hasImage
    ? [
        { type: "text", text },
        { type: "image_url", image_url: { url: image } },
      ]
    : text;
  return [
    { role: "system", content: buildSystemPrompt(locale, allowed) },
    { role: "user", content: userContent },
  ];
}

export type AiMiddleware = (req: IncomingMessage, res: ServerResponse, next: () => void) => void;

/** Handle POST /api/ai/analyze for any Node request/response (Vite middleware or serverless). */
export async function handleAiAnalyze(req: IncomingMessage, res: ServerResponse, env: AiProxyEnv): Promise<void> {
  if (req.method !== "POST") {
    sendJson(res, 405, { error: "method_not_allowed", message: "Use POST" });
    return;
  }
  if (!env.apiKey) {
    sendJson(res, 503, {
      error: "ai_not_configured",
      message: "TTPM_LLM_API_KEY is not set. Add it to .env.local and restart the server.",
    });
    return;
  }

  let payload: Record<string, unknown>;
  try {
    payload = await readJsonBody(req);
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
    const messages = buildChatMessages(payload as Partial<AiAnalyzePayload> & Record<string, unknown>);
    const upstream = await fetch(`${baseUrl}/chat/completions`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${env.apiKey}`,
      },
      body: JSON.stringify({
        model,
        messages,
        response_format: { type: "json_object" },
        temperature: 0.2,
        max_tokens: 4096,
      }),
      signal: controller.signal,
    });
    const raw = (await upstream.json().catch(() => null)) as Record<string, unknown> | null;
    if (!upstream.ok) {
      const errObj = raw?.error as { message?: string } | string | undefined;
      const message =
        typeof errObj === "string" ? errObj : errObj?.message || `Upstream HTTP ${upstream.status}`;
      sendJson(res, 502, { error: "upstream_error", status: upstream.status, message });
      return;
    }
    const choices = raw?.choices as Array<{ message?: { content?: unknown } }> | undefined;
    const content = choices?.[0]?.message?.content;
    if (typeof content !== "string" || !content.trim()) {
      sendJson(res, 502, { error: "empty_response", message: "The model returned no content" });
      return;
    }
    let result: unknown;
    try {
      result = parseModelJson(content);
    } catch {
      sendJson(res, 502, { error: "invalid_json", message: "The model did not return valid JSON" });
      return;
    }
    sendJson(res, 200, {
      result,
      model: typeof raw?.model === "string" ? raw.model : model,
    });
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

/** Same-origin middleware for POST /api/ai/analyze; keeps the API key server-side. */
export function createAiMiddleware(env: AiProxyEnv): AiMiddleware {
  return (req, res, next) => {
    const path = (req.url ?? "").split("?")[0];
    if (!path.endsWith("/api/ai/analyze")) {
      next();
      return;
    }
    void handleAiAnalyze(req, res, env);
  };
}
