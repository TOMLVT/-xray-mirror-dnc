import type { IncomingMessage, ServerResponse } from "node:http";
import { handleBrowserAuthRequest, authEnvFromProcess } from "../../../server/auth.js";

/** Vercel Node function for the same-origin browser auth flow. */
export default async function handler(req: IncomingMessage, res: ServerResponse): Promise<void> {
  await handleBrowserAuthRequest(req, res, authEnvFromProcess());
}
