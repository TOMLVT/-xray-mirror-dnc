import "@/styles/global.css";
import { markAuthReady, requireAuth } from "@/features/auth/client";
import { mountAuthUserSlot } from "@/features/auth/ui";
import { bindControls } from "./app/bindings";
import { state } from "./app/state";
import { startDemo } from "./session/demo";
import { setupTelemetryBridge } from "./session/telemetryBridge";
import { applyLanguage, applyTheme } from "./ui/appearance";
import { syncUI } from "./ui/settingsPanel";
import { bindSidebar } from "./ui/sidebar";

async function boot(): Promise<void> {
  const user = await requireAuth();
  if (!user) return;
  markAuthReady();
  mountAuthUserSlot(user);
  applyTheme(state.theme, false);
  applyLanguage();
  setupTelemetryBridge();
  syncUI();
  bindControls();
  bindSidebar();
  if (location.hash === "#demo") void startDemo();
}

void boot();
