import "@/styles/global.css";
import { bindControls } from "./app/bindings";
import { state } from "./app/state";
import { startDemo } from "./session/demo";
import { setupTelemetryBridge } from "./session/telemetryBridge";
import { applyLanguage, applyTheme } from "./ui/appearance";
import { syncUI } from "./ui/settingsPanel";
import { bindSidebar } from "./ui/sidebar";

applyTheme(state.theme, false);
applyLanguage();
setupTelemetryBridge();
syncUI();
bindControls();
bindSidebar();
if (location.hash === "#demo") void startDemo();
