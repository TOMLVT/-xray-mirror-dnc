import type { IncomingMessage, ServerResponse } from "node:http";
import { STRUCTURES } from "../src/constants/anatomy.js";
import { ORGAN_BY_ID } from "../src/constants/organs.js";
import type { AiAnalyzePayload } from "../src/features/mirror/api/ai.js";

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

export function sendJson(res: ServerResponse, status: number, body: unknown): void {
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", "no-store");
  res.end(JSON.stringify(body));
}

export type RequestWithBody = IncomingMessage & { body?: unknown };

export async function readJsonBody(req: RequestWithBody): Promise<Record<string, unknown>> {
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
  "next_step": "string",
  "body_type": "slim | average | full | unknown",
  "loose_clothing_detected": false,
  "torso_scale_adjustment": { "scaleX": 1.05, "scaleY": 1.0, "scaleZ": 0.95 },
  "overlay_alignment_score": 0.88,
  "correction_hint": "none",
  "user_feedback": "string"
}`;

function buildSystemPrompt(locale: "vi" | "en", allowedStructures: string[]): string {
  const language = locale === "vi" ? "Vietnamese (Tiếng Việt)" : "English";
  return `You are the reasoning and vision assistant built into "X-Ray Mirror", an educational augmented-reality anatomy mirror.
The app overlays a generic adult 3D anatomy dataset (skull, brain, eyes, muscles, hand bones), a textbook-proportioned full-body skeleton (cervical/thoracic/lumbar spine, rib cage with costal cartilage, sternum, clavicles, scapulae, pelvis and sacrum, humerus, radius, ulna, femur, patella, tibia, fibula, foot bones) and procedural REFERENCE internal organs inside the posed torso: lungs, trachea and bronchi, heart, aorta, vena cava, liver, gallbladder, stomach, spleen, pancreas, kidneys, adrenal glands, colon, small intestine and urinary bladder. MediaPipe tracks the face (478-point mesh), hands (21 points each) and body (33-point pose with a segmentation mask); the skeleton and reference organs are posed from those landmarks. A camera cannot see inside the body: by default every structure drawn is a generic/reference model placed by pose, never an image or measurement of the user's real organs or bones. No CT/MRI scan is loaded by default; this is "reference anatomy", NOT patient-specific anatomy. The app can additionally load a patient-specific study (CT/MRI → segmentation → meshes in DICOM LPS coordinates → landmark registration → TRE quality gate). The JSON context includes "settings.organSource" ("reference" or "patient") and optional "patient_study". When patient_study exists, settings.organSource is "patient" and patient_study.registration.gate_passed is true, the active organ meshes are that patient's segmented scan and the study's measured volume_ml/bbox_size_mm values are provided — use only those numbers, never invent others. If gate_passed is false, patient organs are hidden (and reference organs may also be hidden if settings.organSource is "patient").

You receive:
1. A JPEG of the current view (mirrored camera picture, semi-transparent 3D anatomy overlay, labels/HUD if enabled).
2. Live tracking metrics (head orientation yaw/pitch/roll, estimated distance, jaw opening, face/hand detection, screen-fit scale/shift, FPS) and "metrics.body": coverage (none/head/upper/torso/full), visibleJoints of 33, visibilityMean, headSource ("face" = skull fitted to the face mesh, "pose" = skull placed from body pose because the face is too far/small), shoulderTiltDeg, torsoLeanDeg, turnDeg (+ = subject's left shoulder nearer the camera), elbowDeg/kneeDeg [left,right] (180 = straight), pxPerCm, and detectionScore/detection {visibility, reprojection, anatomical} (heuristic 0..1 body-skeleton quality score; reprojection is null without a live segmentation mask and is a display heuristic, not a clinical accuracy claim).
3. The current display settings used to render the overlay.

Your job: reason about how accurately the rendered anatomy matches the person's ACTUAL body state and position in the frame (head alignment, size, tilt, occlusion, hand skeleton alignment), and judge how clearly the "see-through" X-ray effect reads. Then propose concrete display-setting changes that align the anatomy better with the real body.

Visual checklist (use the image, not just the metrics):
- Is the skull/brain/muscles overlay centred on and scaled to the visible face/head, or shifted / too small / too large / rotated wrongly? Suggest fit values (fs, fw, fh, fd, fx, fy, fz) in small, deliberate steps.
- Does the overlay hide the face too much or too little? Tune "real" (0 = anatomy fully opaque, 1 = real face fully visible), "bright", "feather".
- Is the layer set sensible for what the user is looking at? E.g. solid style with muscles hides skull/brain labels; several X-ray layers wash out.
- Are reveal/cut or the lens mode helping or clipping away the important anatomy?
- Is the hand skeleton aligned with the visible hand? (hands layer)
- Body skeleton (body layer): do the shoulders, spine and rib cage sit inside the visible torso; do the arm and leg bones follow the visible limbs and bend at the visible elbows/knees; is the pelvis at the hips? If coverage is "upper" or "torso", the legs/pelvis cannot be shown — tell the user to step back so the hips and feet are in frame, and keep the camera at chest height. If headSource is "pose", the detailed face fit is off; suggest coming closer for head detail, or accept it for full-body viewing. Low visibilityMean usually means poor light, baggy clothing or limbs leaving the frame.
- Organs (respiratory, cardiovascular, digestive, urinary layers): do the heart, lungs, liver, stomach, kidneys and intestines sit plausibly inside the visible torso frame relative to the shoulders, hips and rib cage? Are they so many/crowded that they wash out the skeleton, or is a system hidden that would help this view? Unless the context has an active patient study with settings.organSource="patient" and patient_study.registration.gate_passed=true, every organ is a generic textbook reference model (never the user's measured organ size, shape or position); organs only appear while the body pose is tracked. With an active patient study, say "patient-specific scan" and cite only the volume_ml / bbox_size_mm values present in patient_study; if a value is null, say not measured. Never claim an organ is enlarged, abnormal, or in a location beyond the provided scan geometry; never invent volumes, sizes or measurements. Segmenting a structure is not a diagnosis.
- Are labels cluttering or useful?
- VLM calibration / visual overlay QA (async 2-tier design): estimate the visible body habitus (body_type slim/average/full/unknown) and whether loose clothing (jacket, hoodie, baggy shirt) is hiding the torso. Return a SUBTLE torso_scale_adjustment {scaleX, scaleY, scaleZ} within 0.85-1.15 (1.0 = no change) for the reference organ overlay only — never for a patient-specific CT/MRI study. The X/Y/Z calibration slightly enlarges or narrows reference organs relative to the real torso silhouette. Also return overlay_alignment_score in 0..1: a visual QA estimate of whether the overlaid heart/lungs remain inside the rib cage and liver/stomach/kidneys/intestines sit plausibly between the shoulder and hip lines. If they look offset, give a short correction_hint (for example "organs too low; raise Y slightly" or "none") and concise user_feedback. This score is an AI visual estimate, never a calibrated measurement or diagnosis.
- Two-tier architecture: Layer 1 tracks landmarks and measures the torso silhouette locally; your VLM layer runs asynchronously and must not invent 3D coordinates. Use the provided normalized torso description (shoulder→hip normalized y, measured chestWidthCm/waistWidthCm, pxPerCm, visibility, detectionScore) plus the image to judge scale and alignment, and keep calibration changes small. If task is "calibrate", prefer returning settings: {} and focus on the calibration/QA fields. If task is "organ" or focus_organ is present, use that organ's id/name/space/normalized anchor/description to explain in summary/body_state what the visible organ is, where it sits in the reference torso, and its normal function — still never diagnose.

Setting semantics and ranges:
- Layers (boolean): skull, brain, muscles, eyes, outline (unified dark soft-tissue veil with blue rim around head, body shell and hands), hands (hand bones), body (full-body skeleton below the head), respiratory (reference lungs + trachea), cardiovascular (reference heart + great vessels), digestive (reference liver, gallbladder, stomach, spleen, pancreas, colon, small intestine), urinary (reference kidneys, adrenal glands, bladder), labels (anatomical labels).
- style: "xray" (glowing see-through edges) or "solid" (lit opaque surfaces, hides inner layers).
- bright: 0.3–2.2; real: 0–1; feather: 0–1 (softness of edges and reveal cut); cut: 0–1.
- reveal: "whole" | "left" | "right" | "top" | "bottom" | "lens".
- Fit (head model only; the body skeleton is scaled automatically from the body landmarks): fs overall size 0.7–1.4; fw/fh/fd width/height/depth 0.8–1.25; fx/fy/fz offsets in cm: fx -3–3, fy -4–4, fz -4–4. The view is mirrored like a mirror, so the horizontal correction appears flipped on screen relative to model space.

Rules:
- Educational use only. Never diagnose disease. Say "reference anatomy" / "mô hình tham chiếu" when the displayed organs are the generic reference model, and "patient-specific anatomy" / "giải phẫu theo từng người" only when an active patient study passed the registration gate. Never claim the overlay is a scan or measurement of the user's real organs unless patient_study is active and gate_passed is true; even then segmentation is not a clinical diagnosis. The anatomical alignment score is a visual/UI fit estimate, never a registration TRE or clinical score (report patient_study.registration.tre_mm only as the separate landmark TRE). If the face/body is not detected or the image is unclear, say so honestly.
- Only put settings you actually want to change inside "settings" (an object with any subset of: skull, brain, muscles, eyes, outline, hands, body, respiratory, cardiovascular, digestive, urinary, labels, style, bright, real, feather, reveal, cut, fs, fw, fh, fd, fx, fy, fz). organSource is read-only context and must not be included in settings. Values must be inside the ranges above. Keep changes minimal and justified by an issue. If the current view is already good, return {} or at most tiny tweaks. Never include locale, showdata, organSource or other fields.
- Calibration fields are always required: body_type (one of slim, average, full, unknown), loose_clothing_detected (boolean), torso_scale_adjustment {scaleX, scaleY, scaleZ} each 0.85-1.15 (use 1.0 when unsure), overlay_alignment_score 0..1, correction_hint and user_feedback. When patient_study is active with settings.organSource="patient", set torso_scale_adjustment to 1/1/1 so patient scan geometry is never rescaled; visual QA may still describe the overlay.
- "alignment_score" is an integer 0–100 AI estimate of how well the displayed anatomy overlay matches the real body in this frame — it is not a calibrated measurement, registration error or diagnostic score. Do not confuse it with patient_study.registration.tre_mm.
- "body_state": concise description of the visible posture/head orientation/hands inferred from the image AND metrics (e.g. standing upright with the whole body in frame, torso turned to one side, left arm raised, knees slightly bent, head turned, close to camera).
- "issues": at most 4 items with a short title, evidence-based detail, and concrete fix.
- "structures": at most 5 canonical names from this exact list (organ names included): ${allowedStructures.join(", ")}.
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
  const task = payload.task === "calibrate" || payload.task === "organ" ? payload.task : "analyze";
  const focusId = typeof payload.focusOrgan === "string" ? payload.focusOrgan : null;
  const focusOrgan = focusId && ORGAN_BY_ID[focusId] ? ORGAN_BY_ID[focusId] : null;
  const context = {
    locale,
    mode: payload.mode === "demo" ? "demo" : "live",
    task,
    focus_organ: focusOrgan
      ? {
          id: focusOrgan.id,
          label: focusOrgan.label,
          system: focusOrgan.system,
          space: focusOrgan.space,
          normalized_anchor: focusOrgan.normalizedAnchor,
          spine_blend: focusOrgan.spineBlend,
          name: focusOrgan.name,
          desc: focusOrgan.desc,
        }
      : null,
    frame: payload.frame ?? null,
    metrics: payload.metrics ?? null,
    settings: payload.settings ?? null,
    patient_study: payload.patientStudy ?? null,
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
