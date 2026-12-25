import "./login.css";
import { AuthRequestError, buildLoginUrl, completeLoginCallback, resolveReturnPath } from "./client";
import { authT, readAuthLocale, type AuthTextKey } from "./labels";

const locale = readAuthLocale();

function t(key: AuthTextKey): string {
  return authT(locale, key);
}

function byId<T extends HTMLElement>(id: string): T {
  const el = document.getElementById(id);
  if (!el) throw new Error(`Missing #${id}`);
  return el as T;
}

function applyLanguage(): void {
  document.documentElement.lang = locale;
  document.title = t("pageTitleCallback");
  for (const el of Array.from(document.querySelectorAll<HTMLElement>("[data-i18n]"))) {
    const key = el.dataset.i18n as AuthTextKey | undefined;
    if (key) el.textContent = t(key);
  }
}

function errorText(error: unknown): string {
  if (error instanceof AuthRequestError && error.message) return error.message;
  if (error instanceof Error && error.message) return error.message;
  return t("loginFailed");
}

async function init(): Promise<void> {
  applyLanguage();
  document.documentElement.dataset.authReady = "1";
  const params = new URLSearchParams(window.location.search);
  try {
    await completeLoginCallback();
    window.location.replace(resolveReturnPath(params.get("callback")));
  } catch (error) {
    const message = errorText(error);
    byId<HTMLDivElement>("callbackSpinner").hidden = true;
    byId<HTMLParagraphElement>("callbackSubtitle").hidden = true;
    byId<HTMLParagraphElement>("callbackErrorText").textContent = message;
    const back = byId<HTMLAnchorElement>("callbackBack");
    back.href = buildLoginUrl(params.get("callback"), message);
    back.querySelector<HTMLElement>("[data-i18n]")!.textContent = t("callbackBack");
    document.title = t("pageTitleLogin");
    byId<HTMLDivElement>("callbackError").hidden = false;
  }
}

void init();
