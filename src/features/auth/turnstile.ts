/** Cloudflare Turnstile widget loader used by the guest login / register / reset forms. */

declare global {
  interface Window {
    turnstile?: {
      render: (
        el: HTMLElement,
        opts: {
          sitekey: string;
          callback?: (token: string) => void;
          "expired-callback"?: () => void;
          "error-callback"?: () => void;
          theme?: "light" | "dark" | "auto";
          language?: string;
        },
      ) => string;
      reset: (widgetId?: string) => void;
      remove: (widgetId?: string) => void;
    };
  }
}

const SCRIPT_SRC = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
const SCRIPT_ID = "cf-turnstile-script";

let scriptPromise: Promise<void> | null = null;

export function loadTurnstileScript(): Promise<void> {
  if (typeof window === "undefined") return Promise.resolve();
  if (window.turnstile) return Promise.resolve();
  if (scriptPromise) return scriptPromise;
  scriptPromise = new Promise<void>((resolve, reject) => {
    const existing = document.getElementById(SCRIPT_ID) as HTMLScriptElement | null;
    const onLoad = () => {
      if (window.turnstile) resolve();
      else reject(new Error("Turnstile did not initialise"));
    };
    const onError = () => reject(new Error("Failed to load Turnstile"));
    if (existing) {
      existing.addEventListener("load", onLoad, { once: true });
      existing.addEventListener("error", onError, { once: true });
      return;
    }
    const script = document.createElement("script");
    script.id = SCRIPT_ID;
    script.src = SCRIPT_SRC;
    script.async = true;
    script.defer = true;
    script.addEventListener("load", onLoad, { once: true });
    script.addEventListener("error", onError, { once: true });
    document.head.appendChild(script);
  }).catch((error) => {
    scriptPromise = null;
    throw error;
  });
  return scriptPromise;
}

export interface TurnstileHandle {
  reset(): void;
  remove(): void;
}

export async function mountTurnstile(
  container: HTMLElement,
  siteKey: string,
  options: {
    language: string;
    onVerify: (token: string) => void;
    onExpire?: () => void;
  },
): Promise<TurnstileHandle> {
  await loadTurnstileScript();
  if (!window.turnstile) throw new Error("Turnstile is unavailable");
  container.replaceChildren();
  const widgetId = window.turnstile.render(container, {
    sitekey: siteKey,
    theme: "light",
    language: options.language,
    callback: options.onVerify,
    "expired-callback": () => options.onExpire?.(),
    "error-callback": () => options.onExpire?.(),
  });
  return {
    reset() {
      try {
        window.turnstile?.reset(widgetId);
      } catch {
        /* widget removed */
      }
    },
    remove() {
      try {
        window.turnstile?.remove(widgetId);
      } catch {
        /* widget already gone */
      }
    },
  };
}
