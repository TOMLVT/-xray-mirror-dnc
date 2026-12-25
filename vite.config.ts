import { fileURLToPath } from "node:url";
import { loadEnv, type Plugin } from "vite";
import { defineConfig } from "vitest/config";
import { createAiMiddleware, type AiProxyEnv } from "./server/ai";
import { handleAtlasExplain } from "./server/atlasAi";

const DEFAULT_BASE_URL = "https://llm.ttpmsandbox.us.kg/v1";
const DEFAULT_MODEL = "dnc-llm";

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), "");
  const aiEnv: AiProxyEnv = {
    apiKey: env.TTPM_LLM_API_KEY ?? "",
    baseUrl: env.TTPM_LLM_BASE_URL || DEFAULT_BASE_URL,
    model: env.TTPM_LLM_MODEL || DEFAULT_MODEL,
    member: env.TTPM_MEMBER ?? "",
  };
  const analyzeMiddleware = createAiMiddleware(aiEnv);
  // POST /api/ai/explain (atlas page) goes to the same upstream; everything else falls through.
  const aiMiddleware: ReturnType<typeof createAiMiddleware> = (req, res, next) => {
    if ((req.url ?? "").split("?")[0].endsWith("/api/ai/explain")) {
      void handleAtlasExplain(req, res, aiEnv);
      return;
    }
    analyzeMiddleware(req, res, next);
  };

  const aiProxyPlugin: Plugin = {
    name: "xray-ai-proxy",
    configureServer(server) {
      server.middlewares.use(aiMiddleware);
    },
    configurePreviewServer(server) {
      server.middlewares.use(aiMiddleware);
    },
  };

  return {
    base: "./",
    resolve: {
      alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) },
    },
    plugins: [aiProxyPlugin],
    build: {
      target: "es2022",
      sourcemap: false,
      chunkSizeWarningLimit: 1200,
      rollupOptions: {
        input: ["index.html", "analytics.html", "atlas.html"],
      },
    },
    test: {
      environment: "node",
      include: ["tests/**/*.test.ts"],
    },
  };
});
