import { loadEnv, type Plugin } from "vite";
import { defineConfig } from "vitest/config";
import { createAiMiddleware } from "./server/ai";

const DEFAULT_BASE_URL = "https://llm.ttpmsandbox.us.kg/v1";
const DEFAULT_MODEL = "dnc-llm";

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), "");
  const aiMiddleware = createAiMiddleware({
    apiKey: env.TTPM_LLM_API_KEY ?? "",
    baseUrl: env.TTPM_LLM_BASE_URL || DEFAULT_BASE_URL,
    model: env.TTPM_LLM_MODEL || DEFAULT_MODEL,
    member: env.TTPM_MEMBER ?? "",
  });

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
    plugins: [aiProxyPlugin],
    build: {
      target: "es2022",
      sourcemap: false,
      chunkSizeWarningLimit: 1200,
      rollupOptions: {
        input: ["index.html", "analytics.html"],
      },
    },
    test: {
      environment: "node",
      include: ["tests/**/*.test.ts"],
    },
  };
});
