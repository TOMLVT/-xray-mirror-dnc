import type { IncomingMessage, ServerResponse } from "node:http";
import { handleAtlasDataRequest } from "../../../server/atlasData.js";

export default async function handler(req: IncomingMessage, res: ServerResponse): Promise<void> {
  await handleAtlasDataRequest(req, res);
}
