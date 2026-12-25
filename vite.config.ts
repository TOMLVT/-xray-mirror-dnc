import { execSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { loadEnv, type Plugin } from "vite";
import { defineConfig } from "vitest/config";
import { createAiMiddleware, type AiProxyEnv } from "./server/ai";
import { handleAtlasExplain } from "./server/atlasAi";
import { createAtlasDataMiddleware } from "./server/atlasData";
import { createBrowserAuthMiddleware, resolveAuthEnv } from "./server/auth";
import { resolveDatabaseUrl } from "./server/db";
import { resolveStorageEnv } from "./server/storage";

const DEFAULT_BASE_URL = "https://llm.ttpmsandbox.us.kg/v1";
const DEFAULT_MODEL = "dnc-llm";

function resolveAppVersion(): string {
  if (process.env.VITE_APP_VERSION) return process.env.VITE_APP_VERSION;
  try {
    const commitCount = execSync("git rev-list --count HEAD", { stdio: ["ignore", "pipe", "ignore"] }).toString().trim();
    const commitHash = execSync("git rev-parse --short HEAD", { stdio: ["ignore", "pipe", "ignore"] }).toString().trim();
    const now = new Date();
    const yyyy = now.getFullYear();
    const mm = String(now.getMonth() + 1).padStart(2, "0");
    const dd = String(now.getDate()).padStart(2, "0");
    if (commitCount && commitHash) return `v${yyyy}.${mm}.${dd}.${commitCount}-${commitHash}`;
  } catch {
    /* git metadata may be unavailable in packaged builds */
  }
  return "v2026.1.0-alpha";
}

const APP_VERSION = resolveAppVersion();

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

  const authEnv = resolveAuthEnv(env);
  const authMiddleware = createBrowserAuthMiddleware(authEnv);
  const atlasDataMiddleware = createAtlasDataMiddleware(authEnv, resolveDatabaseUrl(env), resolveStorageEnv(env));
  // / and /index.html redirect to Anatomy Atlas; /callback and /login match Vercel rewrites.
  const cleanPageUrls = (
    req: { url?: string },
    res: { statusCode: number; setHeader: (name: string, value: string) => void; end: () => void },
    next: () => void,
  ) => {
    const [path, query = ""] = (req.url ?? "").split("?");
    if (path === "/" || path === "/index.html") {
      res.statusCode = 302;
      res.setHeader("Location", `/atlas.html${query ? `?${query}` : ""}#files=recent`);
      res.end();
      return;
    }
    if (path === "/callback" || path === "/login") {
      req.url = `${path}.html${query ? `?${query}` : ""}`;
    }
    next();
  };
  const authProxyPlugin: Plugin = {
    name: "xray-auth-proxy",
    configureServer(server) {
      server.middlewares.use(cleanPageUrls);
      server.middlewares.use(authMiddleware);
      server.middlewares.use(atlasDataMiddleware);
    },
    configurePreviewServer(server) {
      server.middlewares.use(cleanPageUrls);
      server.middlewares.use(authMiddleware);
      server.middlewares.use(atlasDataMiddleware);
    },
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
    define: {
      "import.meta.env.VITE_APP_VERSION": JSON.stringify(APP_VERSION),
    },
    resolve: {
      alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) },
    },
    plugins: [authProxyPlugin, aiProxyPlugin],
    build: {
      target: "es2022",
      sourcemap: false,
      chunkSizeWarningLimit: 1200,
      rollupOptions: {
        input: ["index.html", "atlas.html", "analytics.html", "login.html", "callback.html"],
      },
    },
    test: {
      environment: "node",
      include: ["tests/**/*.test.ts"],
    },
  };
});
