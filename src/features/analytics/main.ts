import "@/styles/global.css";
import "./analytics.css";
import { markAuthReady, requireAuth } from "@/features/auth/client";
import { mountAuthUserSlot } from "@/features/auth/ui";
import { bindEvents } from "./bindings";
import { setupBridge, updateConnection } from "./bridge";
import { applyLanguage, applyTheme } from "./ui/appearance";
import { updateBenchUi } from "./ui/benchmark";

async function start(): Promise<void> {
  const user = await requireAuth();
  if (!user) return;
  markAuthReady();
  mountAuthUserSlot(user);
  setupBridge();
  bindEvents();
  applyTheme(false);
  applyLanguage();
  updateBenchUi();
  window.setInterval(updateConnection, 1000);
}

void start();
