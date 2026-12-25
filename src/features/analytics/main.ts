import "@/styles/global.css";
import "./analytics.css";
import { bindEvents } from "./bindings";
import { setupBridge, updateConnection } from "./bridge";
import { applyLanguage, applyTheme } from "./ui/appearance";
import { updateBenchUi } from "./ui/benchmark";

setupBridge();
bindEvents();
applyTheme(false);
applyLanguage();
updateBenchUi();
window.setInterval(updateConnection, 1000);
