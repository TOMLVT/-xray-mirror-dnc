import type { IncomingMessage, ServerResponse } from "node:http";
import type { AiProxyEnv } from "../../server/ai.js";
import { handleAtlasExplain } from "../../server/atlasAi.js";

const DEFAULT_BASE_URL = "https://llm.ttpmsandbox.us.kg/v1";
const DEFAULT_MODEL = "dnc-llm";

/** Vercel Node function: POST /api/ai/explain (Anatomy Atlas 3D). Secrets come from project env vars. */
export default async function handler(req: IncomingMessage, res: ServerResponse): Promise<void> {
  const env: AiProxyEnv = {
    apiKey: process.env.TTPM_LLM_API_KEY ?? "",
    baseUrl: process.env.TTPM_LLM_BASE_URL || DEFAULT_BASE_URL,
    model: process.env.TTPM_LLM_MODEL || DEFAULT_MODEL,
    member: process.env.TTPM_MEMBER ?? "",
  };
  await handleAtlasExplain(req, res, env);
}
