import "./login.css";
import {
  AuthRequestError,
  getSession,
  loginGuest,
  normalizeReturnPath,
  registerGuest,
  requestPasswordReset,
  resolveReturnPath,
  saveLoginCallback,
  startGoogleLogin,
} from "./client";
import {
  authT,
  countryName,
  readAuthLocale,
  saveAuthLocale,
  type AuthLocale,
  type AuthTextKey,
} from "./labels";
import { mountTurnstile, type TurnstileHandle } from "./turnstile";

const TURNSTILE_SITE_KEY =
  (import.meta.env.VITE_TURNSTILE_SITE_KEY as string | undefined) || "0x4AAAAAADswNPVVui1H1k7h";
const APP_VERSION =
  (import.meta.env.VITE_APP_VERSION as string | undefined) || "v2026.1.0-alpha";

const LANG_META: Record<AuthLocale, { label: string; flagSvg: string }> = {
  vi: {
    label: "Tiếng Việt",
    flagSvg: `<svg viewBox="0 0 30 20" width="20" height="13.33" xmlns="http://www.w3.org/2000/svg"><rect width="30" height="20" fill="#DA251D"/><polygon points="15,4 16.76,9.42 22.46,9.42 17.85,12.77 19.61,18.19 15,14.84 10.39,18.19 12.15,12.77 7.54,9.42 13.24,9.42" fill="#FFFF00"/></svg>`,
  },
  en: {
    label: "English",
    flagSvg: `<svg viewBox="0 0 30 20" width="20" height="13.33" xmlns="http://www.w3.org/2000/svg"><rect width="30" height="20" fill="#B22234"/><path d="M0,2.31h30M0,5.38h30M0,8.46h30M0,11.54h30M0,14.62h30M0,17.69h30" stroke="#FFFFFF" stroke-width="1.54"/><rect width="12.6" height="10.77" fill="#3C3B6E"/><g fill="#FFFFFF"><circle cx="2.1" cy="1.8" r="0.55"/><circle cx="4.2" cy="1.8" r="0.55"/><circle cx="6.3" cy="1.8" r="0.55"/><circle cx="8.4" cy="1.8" r="0.55"/><circle cx="10.5" cy="1.8" r="0.55"/><circle cx="3.15" cy="3.6" r="0.55"/><circle cx="5.25" cy="3.6" r="0.55"/><circle cx="7.35" cy="3.6" r="0.55"/><circle cx="9.45" cy="3.6" r="0.55"/><circle cx="2.1" cy="5.4" r="0.55"/><circle cx="4.2" cy="5.4" r="0.55"/><circle cx="6.3" cy="5.4" r="0.55"/><circle cx="8.4" cy="5.4" r="0.55"/><circle cx="10.5" cy="5.4" r="0.55"/><circle cx="3.15" cy="7.2" r="0.55"/><circle cx="5.25" cy="7.2" r="0.55"/><circle cx="7.35" cy="7.2" r="0.55"/><circle cx="9.45" cy="7.2" r="0.55"/><circle cx="2.1" cy="9.0" r="0.55"/><circle cx="4.2" cy="9.0" r="0.55"/><circle cx="6.3" cy="9.0" r="0.55"/><circle cx="8.4" cy="9.0" r="0.55"/><circle cx="10.5" cy="9.0" r="0.55"/></g></svg>`,
  },
};

const COUNTRY_CODES = [
  "VN", "US", "CN", "JP", "KR", "TH", "SG", "MY", "ID", "PH", "IN", "AU", "GB", "FR", "DE", "CA",
];

type ViewName = "login" | "forgot" | "register";
type TurnstileKind = "guest" | "forgot" | "register";

let locale: AuthLocale = readAuthLocale();
let busy = false;
let currentView: ViewName = "login";
let queryCallback: string | null = null;
let toastTimer = 0;
let toastHideTimer = 0;

let guestTurnstile: TurnstileHandle | null = null;
let forgotTurnstile: TurnstileHandle | null = null;
let regTurnstile: TurnstileHandle | null = null;
let guestToken = "";
let forgotToken = "";
let regToken = "";
const turnstileFailed: Record<TurnstileKind, boolean> = { guest: false, forgot: false, register: false };

function byId<T extends HTMLElement>(id: string): T {
  const el = document.getElementById(id);
  if (!el) throw new Error(`Missing #${id}`);
  return el as T;
}

const loginHeading = byId<HTMLHeadingElement>("loginHeading");
const loginSubtitle = byId<HTMLParagraphElement>("loginSubtitle");
const langSwitcher = byId<HTMLDivElement>("langSwitcher");
const langTrigger = byId<HTMLButtonElement>("langTrigger");
const langTriggerFlag = byId<HTMLSpanElement>("langTriggerFlag");
const langTriggerLabel = byId<HTMLSpanElement>("langTriggerLabel");
const langMenu = byId<HTMLDivElement>("langMenu");
const loginVersion = byId<HTMLDivElement>("loginVersion");

const googleLogin = byId<HTMLAnchorElement>("googleLogin");
const googleLabel = byId<HTMLSpanElement>("googleLabel");
const guestToggle = byId<HTMLButtonElement>("guestToggle");
const guestPanel = byId<HTMLDivElement>("guestLoginPanel");
const registerLink = byId<HTMLButtonElement>("registerLink");
const guestEmail = byId<HTMLInputElement>("guestEmail");
const guestPassword = byId<HTMLInputElement>("guestPassword");
const guestEmailError = byId<HTMLSpanElement>("guestEmailError");
const guestPasswordError = byId<HTMLSpanElement>("guestPasswordError");
const guestTurnstileSlot = byId<HTMLDivElement>("guestTurnstile");
const guestTurnstileError = byId<HTMLSpanElement>("guestTurnstileError");
const guestSubmit = byId<HTMLButtonElement>("guestSubmit");
const guestSubmitLabel = byId<HTMLSpanElement>("guestSubmitLabel");
const forgotLink = byId<HTMLButtonElement>("forgotLink");
const togglePassword = byId<HTMLButtonElement>("togglePassword");

const forgotEmail = byId<HTMLInputElement>("forgotEmail");
const forgotEmailError = byId<HTMLSpanElement>("forgotEmailError");
const forgotTurnstileSlot = byId<HTMLDivElement>("forgotTurnstile");
const forgotTurnstileError = byId<HTMLSpanElement>("forgotTurnstileError");
const forgotSubmit = byId<HTMLButtonElement>("forgotSubmit");
const forgotSubmitLabel = byId<HTMLSpanElement>("forgotSubmitLabel");
const forgotBack = byId<HTMLButtonElement>("forgotBack");

const regFirstName = byId<HTMLInputElement>("regFirstName");
const regLastName = byId<HTMLInputElement>("regLastName");
const regNameError = byId<HTMLSpanElement>("regNameError");
const regEmail = byId<HTMLInputElement>("regEmail");
const regEmailError = byId<HTMLSpanElement>("regEmailError");
const regCountry = byId<HTMLSelectElement>("regCountry");
const regCountryError = byId<HTMLSpanElement>("regCountryError");
const regTurnstileSlot = byId<HTMLDivElement>("regTurnstile");
const regTurnstileError = byId<HTMLSpanElement>("regTurnstileError");
const regSubmit = byId<HTMLButtonElement>("regSubmit");
const regSubmitLabel = byId<HTMLSpanElement>("regSubmitLabel");
const regBack = byId<HTMLButtonElement>("regBack");

const toast = byId<HTMLDivElement>("loginToast");
const toastText = byId<HTMLSpanElement>("loginToastText");
const toastClose = byId<HTMLButtonElement>("loginToastClose");
const busyOverlay = byId<HTMLDivElement>("loginBusy");
const busyText = byId<HTMLSpanElement>("loginBusyText");
const loginYear = byId<HTMLSpanElement>("loginYear");

function t(key: AuthTextKey, vars?: Record<string, string>): string {
  return authT(locale, key, vars);
}

function hideToast(): void {
  window.clearTimeout(toastTimer);
  window.clearTimeout(toastHideTimer);
  if (toast.hidden) return;
  toast.classList.add("is-leaving");
  toastHideTimer = window.setTimeout(() => {
    toast.hidden = true;
    toast.classList.remove("is-leaving");
  }, 240);
}

function showToast(message: string, kind: "error" | "success" | "info" = "error"): void {
  const duration = kind === "success" ? 5000 : 5500;
  window.clearTimeout(toastTimer);
  window.clearTimeout(toastHideTimer);
  toast.classList.remove("is-leaving");
  toast.hidden = true;
  toastText.textContent = message;
  toast.dataset.kind = kind;
  toast.style.setProperty("--toast-ms", `${duration}ms`);
  void toast.offsetWidth;
  toast.hidden = false;
  if (kind !== "error") {
    toastTimer = window.setTimeout(hideToast, duration);
  }
}

function setBusy(show: boolean, labelKey: AuthTextKey = "loadingSession"): void {
  busy = show;
  busyOverlay.hidden = !show;
  if (show) busyText.textContent = t(labelKey);
}

function setFieldError(
  errorEl: HTMLElement,
  input: HTMLElement | null,
  message = "",
): void {
  errorEl.textContent = message;
  errorEl.hidden = !message;
  input?.classList.toggle("invalid", Boolean(message));
}

function clearFieldError(errorEl: HTMLElement, input: HTMLElement | null): void {
  setFieldError(errorEl, input, "");
}

function errorMessage(error: unknown, fallbackKey: AuthTextKey): string {
  if (error instanceof AuthRequestError && error.message) return error.message;
  if (error instanceof Error && error.message) return error.message;
  return t(fallbackKey);
}

function populateCountries(): void {
  const current = regCountry.value;
  const options: HTMLOptionElement[] = [];
  const placeholder = new Option(t("countryPlaceholder"), "");
  placeholder.disabled = true;
  placeholder.hidden = true;
  placeholder.selected = !current;
  options.push(placeholder);
  for (const code of COUNTRY_CODES) {
    options.push(new Option(countryName(locale, code), code));
  }
  regCountry.replaceChildren(...options);
  if (current) regCountry.value = current;
}

function setLangMenuOpen(open: boolean): void {
  langMenu.hidden = !open;
  langTrigger.setAttribute("aria-expanded", String(open));
}

function syncViewHeading(): void {
  if (currentView === "forgot") {
    loginHeading.textContent = t("forgotPasswordTitle");
    loginSubtitle.textContent = t("forgotPasswordDescription");
  } else if (currentView === "register") {
    loginHeading.textContent = t("guestRegisterTitle");
    loginSubtitle.textContent = t("guestRegisterSubtitle");
  } else {
    loginHeading.textContent = t("loginTitle");
    loginSubtitle.textContent = t("loginSubtitle");
  }
}

function applyLanguage(): void {
  document.documentElement.lang = locale;
  document.title = t("pageTitleLogin");
  for (const el of Array.from(document.querySelectorAll<HTMLElement>("[data-i18n]"))) {
    const key = el.dataset.i18n as AuthTextKey | undefined;
    if (key) el.textContent = t(key);
  }
  for (const el of Array.from(document.querySelectorAll<HTMLElement>("[data-i18n-ph]"))) {
    const key = el.dataset.i18nPh as AuthTextKey | undefined;
    if (key && el instanceof HTMLInputElement) el.placeholder = t(key);
  }
  for (const el of Array.from(document.querySelectorAll<HTMLElement>("[data-i18n-aria]"))) {
    const key = el.dataset.i18nAria as AuthTextKey | undefined;
    if (key) el.setAttribute("aria-label", t(key));
  }
  const meta = LANG_META[locale];
  langTriggerLabel.textContent = meta.label;
  langTriggerFlag.innerHTML = meta.flagSvg;
  for (const btn of Array.from(document.querySelectorAll<HTMLButtonElement>("[data-lang]"))) {
    const active = btn.dataset.lang === locale;
    btn.classList.toggle("on", active);
    btn.setAttribute("aria-checked", String(active));
  }
  populateCountries();
  syncViewHeading();
  if (currentView === "login") {
    googleLabel.textContent = googleLogin.getAttribute("aria-busy") === "true"
      ? t("googleRedirecting")
      : t("loginWithGoogle");
  }
}

function setLocale(next: AuthLocale): void {
  setLangMenuOpen(false);
  if (next === locale) return;
  locale = next;
  saveAuthLocale(locale);
  applyLanguage();
}

function showView(view: ViewName): void {
  currentView = view;
  for (const el of Array.from(document.querySelectorAll<HTMLElement>("[data-view]"))) {
    el.hidden = el.dataset.view !== view;
  }
  syncViewHeading();
  document.title = t("pageTitleLogin");
}

async function ensureTurnstile(kind: TurnstileKind): Promise<void> {
  const slot = kind === "guest" ? guestTurnstileSlot : kind === "forgot" ? forgotTurnstileSlot : regTurnstileSlot;
  const errorEl = kind === "guest" ? guestTurnstileError : kind === "forgot" ? forgotTurnstileError : regTurnstileError;
  const existing = kind === "guest" ? guestTurnstile : kind === "forgot" ? forgotTurnstile : regTurnstile;
  if (existing || turnstileFailed[kind]) return;
  errorEl.hidden = true;
  errorEl.textContent = "";
  try {
    const handle = await mountTurnstile(slot, TURNSTILE_SITE_KEY, {
      language: locale,
      onVerify: (token) => {
        if (kind === "guest") guestToken = token;
        else if (kind === "forgot") forgotToken = token;
        else regToken = token;
        errorEl.hidden = true;
        errorEl.textContent = "";
      },
      onExpire: () => {
        if (kind === "guest") guestToken = "";
        else if (kind === "forgot") forgotToken = "";
        else regToken = "";
      },
    });
    if (kind === "guest") guestTurnstile = handle;
    else if (kind === "forgot") forgotTurnstile = handle;
    else regTurnstile = handle;
  } catch {
    turnstileFailed[kind] = true;
    errorEl.textContent = t("turnstileUnavailable");
    errorEl.hidden = false;
  }
}

function resetTurnstile(kind: TurnstileKind): void {
  if (kind === "guest") {
    guestToken = "";
    guestTurnstile?.reset();
  } else if (kind === "forgot") {
    forgotToken = "";
    forgotTurnstile?.reset();
  } else {
    regToken = "";
    regTurnstile?.reset();
  }
}

function redirectAfterLogin(): void {
  window.location.replace(resolveReturnPath(queryCallback));
}

function cleanErrorQuery(): void {
  const url = new URL(window.location.href);
  if (!url.searchParams.has("error")) return;
  url.searchParams.delete("error");
  window.history.replaceState(null, "", `${url.pathname}${url.search}${url.hash}`);
}

async function handleGoogleLogin(): Promise<void> {
  if (busy) return;
  busy = true;
  googleLogin.setAttribute("aria-busy", "true");
  googleLabel.textContent = t("googleRedirecting");
  try {
    const target = await startGoogleLogin();
    window.location.assign(target);
  } catch (error) {
    busy = false;
    googleLogin.removeAttribute("aria-busy");
    googleLabel.textContent = t("loginWithGoogle");
    showToast(errorMessage(error, "loginFailed"), "error");
  }
}

async function handleGuestLogin(): Promise<void> {
  if (busy) return;
  const email = guestEmail.value.trim();
  const password = guestPassword.value;
  let valid = true;
  clearFieldError(guestEmailError, guestEmail);
  clearFieldError(guestPasswordError, guestPassword);
  clearFieldError(guestTurnstileError, null);
  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    setFieldError(guestEmailError, guestEmail, t("invalidEmail"));
    valid = false;
  }
  if (!password || password.length < 6) {
    setFieldError(guestPasswordError, guestPassword, t("passwordMinLength"));
    valid = false;
  }
  if (!guestToken) {
    if (!guestTurnstile) await ensureTurnstile("guest");
    if (!guestToken) {
      setFieldError(
        guestTurnstileError,
        null,
        turnstileFailed.guest ? t("turnstileUnavailable") : t("turnstileMissing"),
      );
      valid = false;
    }
  }
  if (!valid) return;

  busy = true;
  guestSubmit.disabled = true;
  guestSubmitLabel.textContent = t("loggingIn");
  try {
    await loginGuest(email, password, guestToken);
    redirectAfterLogin();
  } catch (error) {
    const message = errorMessage(error, "invalidCredentials");
    if (error instanceof AuthRequestError && (error.status === 401 || error.status === 422)) {
      setFieldError(guestEmailError, guestEmail, message);
      setFieldError(guestPasswordError, guestPassword, message);
    }
    showToast(message, "error");
  } finally {
    busy = false;
    guestSubmit.disabled = false;
    guestSubmitLabel.textContent = t("loginButton");
    resetTurnstile("guest");
  }
}

async function handleForgotPassword(): Promise<void> {
  if (busy) return;
  const email = forgotEmail.value.trim();
  let valid = true;
  clearFieldError(forgotEmailError, forgotEmail);
  clearFieldError(forgotTurnstileError, null);
  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    setFieldError(forgotEmailError, forgotEmail, t("invalidEmail"));
    valid = false;
  }
  if (!forgotToken) {
    if (!forgotTurnstile) await ensureTurnstile("forgot");
    if (!forgotToken) {
      setFieldError(
        forgotTurnstileError,
        null,
        turnstileFailed.forgot ? t("turnstileUnavailable") : t("turnstileMissing"),
      );
      valid = false;
    }
  }
  if (!valid) return;

  busy = true;
  forgotSubmit.disabled = true;
  forgotSubmitLabel.textContent = t("loggingIn");
  try {
    const message = await requestPasswordReset(email, forgotToken);
    showToast(message || t("forgotPasswordSuccess", { email }), "success");
    forgotEmail.value = "";
    clearFieldError(forgotEmailError, forgotEmail);
    showView("login");
    window.setTimeout(() => guestEmail.focus(), 0);
  } catch (error) {
    const message = errorMessage(error, "forgotPasswordFailed");
    if (error instanceof AuthRequestError && error.status === 422) {
      setFieldError(forgotEmailError, forgotEmail, message);
    }
    showToast(message, "error");
  } finally {
    busy = false;
    forgotSubmit.disabled = false;
    forgotSubmitLabel.textContent = t("sendResetLinkButton");
    resetTurnstile("forgot");
  }
}

async function handleRegister(): Promise<void> {
  if (busy) return;
  const firstName = regFirstName.value.trim();
  const lastName = regLastName.value.trim();
  const email = regEmail.value.trim();
  const country = regCountry.value;
  let valid = true;
  clearFieldError(regNameError, regFirstName);
  clearFieldError(regNameError, regLastName);
  clearFieldError(regEmailError, regEmail);
  clearFieldError(regCountryError, regCountry);
  clearFieldError(regTurnstileError, null);
  if (!firstName) {
    setFieldError(regNameError, regFirstName, t("firstNameRequired"));
    valid = false;
  }
  if (!lastName) {
    setFieldError(regNameError, regLastName, t("lastNameRequired"));
    valid = false;
  }
  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    setFieldError(regEmailError, regEmail, t("invalidEmail"));
    valid = false;
  }
  if (!country) {
    setFieldError(regCountryError, regCountry, t("countryRequired"));
    valid = false;
  }
  if (!regToken) {
    if (!regTurnstile) await ensureTurnstile("register");
    if (!regToken) {
      setFieldError(
        regTurnstileError,
        null,
        turnstileFailed.register ? t("turnstileUnavailable") : t("turnstileMissing"),
      );
      valid = false;
    }
  }
  if (!valid) return;

  busy = true;
  regSubmit.disabled = true;
  regSubmitLabel.textContent = t("registering");
  try {
    await registerGuest({
      email,
      full_name: `${firstName} ${lastName}`.trim(),
      turnstileToken: regToken,
    });
    showToast(t("registerSuccess", { email }), "success");
    regFirstName.value = "";
    regLastName.value = "";
    regEmail.value = "";
    regCountry.value = "";
    guestEmail.value = email;
    showView("login");
    window.setTimeout(() => guestEmail.focus(), 0);
  } catch (error) {
    const message = errorMessage(error, "registrationFailed");
    if (error instanceof AuthRequestError && error.status === 422) {
      setFieldError(regEmailError, regEmail, message);
    }
    showToast(message, "error");
  } finally {
    busy = false;
    regSubmit.disabled = false;
    regSubmitLabel.textContent = t("registerButton");
    resetTurnstile("register");
  }
}

function bindEvents(): void {
  langTrigger.addEventListener("click", (event) => {
    event.stopPropagation();
    setLangMenuOpen(langMenu.hidden);
  });
  for (const btn of Array.from(document.querySelectorAll<HTMLButtonElement>("[data-lang]"))) {
    btn.addEventListener("click", () => setLocale(btn.dataset.lang === "en" ? "en" : "vi"));
  }
  document.addEventListener("click", (event) => {
    if (!langMenu.hidden && !langSwitcher.contains(event.target as Node)) {
      setLangMenuOpen(false);
    }
  });
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && !langMenu.hidden) {
      setLangMenuOpen(false);
      langTrigger.focus();
    }
  });
  googleLogin.addEventListener("click", (event) => {
    event.preventDefault();
    void handleGoogleLogin();
  });
  guestToggle.addEventListener("click", () => {
    const willOpen = guestPanel.hidden;
    guestPanel.hidden = !willOpen;
    guestToggle.setAttribute("aria-expanded", String(willOpen));
    if (willOpen) {
      void ensureTurnstile("guest");
      window.setTimeout(() => guestEmail.focus(), 0);
    }
  });
  registerLink.addEventListener("click", () => {
    clearFieldError(regNameError, regFirstName);
    clearFieldError(regNameError, regLastName);
    clearFieldError(regEmailError, regEmail);
    clearFieldError(regCountryError, regCountry);
    clearFieldError(regTurnstileError, null);
    showView("register");
    void ensureTurnstile("register");
    window.setTimeout(() => regFirstName.focus(), 0);
  });
  forgotLink.addEventListener("click", () => {
    clearFieldError(forgotEmailError, forgotEmail);
    clearFieldError(forgotTurnstileError, null);
    showView("forgot");
    void ensureTurnstile("forgot");
    window.setTimeout(() => forgotEmail.focus(), 0);
  });
  forgotBack.addEventListener("click", () => {
    showView("login");
    guestEmail.focus();
  });
  regBack.addEventListener("click", () => {
    showView("login");
    guestEmail.focus();
  });
  togglePassword.addEventListener("click", () => {
    const show = guestPassword.type === "password";
    guestPassword.type = show ? "text" : "password";
    togglePassword.setAttribute("aria-pressed", String(show));
  });
  guestSubmit.addEventListener("click", () => void handleGuestLogin());
  forgotSubmit.addEventListener("click", () => void handleForgotPassword());
  regSubmit.addEventListener("click", () => void handleRegister());
  toastClose.addEventListener("click", hideToast);

  guestEmail.addEventListener("keydown", (event) => {
    if (event.key === "Enter") {
      event.preventDefault();
      void handleGuestLogin();
    }
  });
  guestPassword.addEventListener("keydown", (event) => {
    if (event.key === "Enter") {
      event.preventDefault();
      void handleGuestLogin();
    }
  });
  forgotEmail.addEventListener("keydown", (event) => {
    if (event.key === "Enter") {
      event.preventDefault();
      void handleForgotPassword();
    }
  });
  for (const input of [regFirstName, regLastName, regEmail]) {
    input.addEventListener("keydown", (event) => {
      if (event.key === "Enter") {
        event.preventDefault();
        void handleRegister();
      }
    });
  }

  const clearOnInput: Array<[HTMLInputElement | HTMLSelectElement, HTMLElement]> = [
    [guestEmail, guestEmailError],
    [guestPassword, guestPasswordError],
    [forgotEmail, forgotEmailError],
    [regFirstName, regNameError],
    [regLastName, regNameError],
    [regEmail, regEmailError],
    [regCountry, regCountryError],
  ];
  for (const [input, errorEl] of clearOnInput) {
    input.addEventListener("input", () => clearFieldError(errorEl, input));
    input.addEventListener("change", () => clearFieldError(errorEl, input));
  }
}

async function init(): Promise<void> {
  loginYear.textContent = String(new Date().getFullYear());
  loginVersion.textContent = APP_VERSION;
  const params = new URLSearchParams(window.location.search);
  const callbackParam = params.get("callback");
  if (callbackParam) {
    queryCallback = normalizeReturnPath(callbackParam);
    if (queryCallback) saveLoginCallback(queryCallback);
  }
  const errorParam = params.get("error");
  bindEvents();
  applyLanguage();
  document.documentElement.dataset.authReady = "1";

  if (errorParam) {
    showToast(errorParam, "error");
    cleanErrorQuery();
  }

  setBusy(true, "loadingSession");
  try {
    const user = await getSession();
    if (user) {
      redirectAfterLogin();
      return;
    }
  } catch (error) {
    showToast(errorMessage(error, "loginFailed"), "error");
  } finally {
    setBusy(false);
  }
}

void init();
