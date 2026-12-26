import { AUTH_CALLBACK_KEY } from "./labels";

export interface AuthUser {
  id: string;
  fullName: string;
  email: string;
  username?: string;
  avatar?: string;
  provider: "sso" | "guest";
  roles: string[];
  capabilities: string[];
  portalAccessLevel: "dev" | "super_admin" | "admin" | null;
  isAdmin: boolean;
}

export class AuthRequestError extends Error {
  readonly status: number;
  readonly reason?: string;

  constructor(message: string, status = 0, reason?: string) {
    super(message);
    this.name = "AuthRequestError";
    this.status = status;
    this.reason = reason;
  }
}

const REQUEST_TIMEOUT_MS = 20_000;
const CALLBACK_TTL_MS = 30 * 60 * 1000;

function authUrl(path: string): string {
  return new URL(`/api/browser-auth/${path.replace(/^\/+/, "")}`, window.location.origin).toString();
}

function withAuthLock<T>(task: () => Promise<T>): Promise<T> {
  const locks = typeof navigator !== "undefined" ? navigator.locks : undefined;
  if (locks && typeof locks.request === "function") {
    return locks.request("xray-mirror-browser-auth", () => task()) as Promise<T>;
  }
  return task();
}

async function request(input: string, init: RequestInit): Promise<Response> {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  try {
    return await fetch(input, { ...init, signal: controller.signal });
  } catch (error) {
    const aborted = error instanceof DOMException && error.name === "AbortError";
    throw new AuthRequestError(
      aborted
        ? "Hệ thống xác thực phản hồi chậm. Vui lòng thử lại."
        : "Không thể kết nối máy chủ xác thực. Vui lòng kiểm tra mạng và thử lại.",
      0,
    );
  } finally {
    window.clearTimeout(timer);
  }
}

async function errorFromResponse(response: Response, fallback: string): Promise<AuthRequestError> {
  let message = "";
  let reason: string | undefined;
  try {
    const text = await response.text();
    if (text.trim()) {
      try {
        const parsed = JSON.parse(text) as { message?: unknown; reason?: unknown };
        if (typeof parsed.message === "string") message = parsed.message;
        if (typeof parsed.reason === "string") reason = parsed.reason;
      } catch {
        message = text.trim();
      }
    }
  } catch {
    /* body unreadable */
  }
  return new AuthRequestError(message || fallback, response.status, reason);
}

async function postJson<T>(path: string, body: Record<string, unknown>, fallback: string): Promise<T> {
  const response = await request(authUrl(path), {
    method: "POST",
    credentials: "same-origin",
    cache: "no-store",
    headers: {
      "Content-Type": "application/json",
      Accept: "application/json",
      "X-Portal-Auth": "1",
    },
    body: JSON.stringify(body),
  });
  if (!response.ok) throw await errorFromResponse(response, fallback);
  if (response.status === 204) return undefined as T;
  return (await response.json()) as T;
}

export function normalizeAuthUser(raw: unknown): AuthUser | null {
  if (!raw || typeof raw !== "object") return null;
  const data = raw as Record<string, unknown>;
  const email = typeof data.email === "string" ? data.email : "";
  const id = typeof data.id === "string" && data.id ? data.id : email;
  if (!id || !email) return null;
  const roles = Array.isArray(data.roles)
    ? data.roles.filter((role): role is string => typeof role === "string")
    : [];
  const capabilities = Array.isArray(data.capabilities)
    ? data.capabilities.filter((key): key is string => typeof key === "string")
    : [];
  const level = data.portalAccessLevel;
  return {
    id,
    email,
    fullName: typeof data.fullName === "string" && data.fullName.trim() ? data.fullName : email,
    ...(typeof data.username === "string" && data.username ? { username: data.username } : {}),
    ...(typeof data.avatar === "string" && data.avatar ? { avatar: data.avatar } : {}),
    provider: data.provider === "guest" ? "guest" : "sso",
    roles,
    capabilities,
    portalAccessLevel: level === "dev" || level === "super_admin" || level === "admin" ? level : null,
    isAdmin: data.isAdmin === true,
  };
}

/** Server-verified current user, or null when there is no valid session. */
export async function getSession(): Promise<AuthUser | null> {
  return withAuthLock(async () => {
    const response = await request(authUrl("session"), {
      method: "GET",
      credentials: "same-origin",
      cache: "no-store",
      headers: { Accept: "application/json" },
    });
    if (response.status === 401) return null;
    if (!response.ok) throw await errorFromResponse(response, "Không kiểm tra được phiên đăng nhập.");
    const payload = (await response.json()) as { authenticated?: boolean; user?: unknown };
    if (!payload.authenticated) return null;
    return normalizeAuthUser(payload.user);
  });
}

/** Start Google SSO and return the Google authorization URL to navigate to. */
export async function startGoogleLogin(): Promise<string> {
  const payload = await postJson<{ data?: { authorization_url?: unknown } }>(
    "google/start",
    {},
    "Không bắt đầu được đăng nhập Google. Vui lòng thử lại.",
  );
  const rawUrl = payload?.data?.authorization_url;
  if (typeof rawUrl !== "string" || !rawUrl) {
    throw new AuthRequestError("Phản hồi Google SSO không hợp lệ.", 502);
  }
  try {
    const url = new URL(rawUrl);
    if (url.origin !== "https://accounts.google.com" || !url.pathname.startsWith("/o/oauth2/")) {
      throw new Error("bad google url");
    }
    return url.toString();
  } catch {
    throw new AuthRequestError("Đường dẫn Google không hợp lệ.", 502);
  }
}

export function isAuthPage(pathname: string): boolean {
  const last = pathname.replace(/\/+$/, "").split("/").pop() ?? "";
  return last === "login" || last === "login.html" || last === "callback" || last === "callback.html";
}

export function isRootMirrorPage(pathname: string): boolean {
  const trimmed = pathname.replace(/\/+$/, "");
  return trimmed === "" || trimmed.endsWith("/index.html");
}

/** Same-origin, non-auth path (with query + hash) that is safe to return to. */
export function normalizeReturnPath(value: string | null | undefined): string | null {
  if (!value || typeof value !== "string") return null;
  try {
    const url = new URL(value, window.location.origin);
    if (url.origin !== window.location.origin) return null;
    if (isAuthPage(url.pathname)) return null;
    if (isRootMirrorPage(url.pathname)) return defaultReturnPath();
    return `${url.pathname}${url.search}${url.hash}`;
  } catch {
    return null;
  }
}

export function saveLoginCallback(value: string | null | undefined): void {
  const path = normalizeReturnPath(value);
  if (!path) return;
  try {
    window.localStorage.setItem(AUTH_CALLBACK_KEY, JSON.stringify({ path, ts: Date.now() }));
  } catch {
    /* quota / private mode */
  }
}

/** Read and clear the remembered return path (single use). */
export function consumeLoginCallback(): string | null {
  let raw: string | null = null;
  try {
    raw = window.localStorage.getItem(AUTH_CALLBACK_KEY);
    window.localStorage.removeItem(AUTH_CALLBACK_KEY);
  } catch {
    return null;
  }
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as { path?: unknown; ts?: unknown };
    if (typeof parsed.path !== "string" || typeof parsed.ts !== "number") return null;
    if (Date.now() - parsed.ts > CALLBACK_TTL_MS) return null;
    return normalizeReturnPath(parsed.path);
  } catch {
    return null;
  }
}

export function defaultReturnPath(): string {
  return `${new URL("./atlas.html", window.location.href).pathname}#files=recent`;
}

export function resolveReturnPath(queryCallback?: string | null): string {
  return normalizeReturnPath(queryCallback) || consumeLoginCallback() || defaultReturnPath();
}

export function buildLoginUrl(callbackPath?: string | null, error?: string): string {
  const url = new URL("./login.html", window.location.href);
  const callback = normalizeReturnPath(callbackPath);
  if (callback) url.searchParams.set("callback", callback);
  if (error) url.searchParams.set("error", error);
  return url.toString();
}

export function redirectToLogin(error?: string): void {
  const current = `${window.location.pathname}${window.location.search}${window.location.hash}`;
  const callback = isAuthPage(window.location.pathname) ? null : normalizeReturnPath(current);
  if (callback) saveLoginCallback(callback);
  window.location.replace(buildLoginUrl(callback, error));
}

/** Reveal the page once the guard has resolved a signed-in user. */
export function markAuthReady(): void {
  delete document.documentElement.dataset.authPending;
  document.documentElement.dataset.authReady = "1";
}

/**
 * Route guard used by every app page. Resolves to the signed-in user, or
 * redirects to the login page and resolves to null.
 */
export async function requireAuth(): Promise<AuthUser | null> {
  try {
    const user = await getSession();
    if (user) return user;
    redirectToLogin();
    return null;
  } catch (error) {
    redirectToLogin(error instanceof Error ? error.message : undefined);
    return null;
  }
}

/** Complete the OAuth callback: exchange the one-time code for a cookie session. */
export async function completeLoginCallback(): Promise<AuthUser> {
  const params = new URLSearchParams(window.location.search);
  const oauthError = params.get("error");
  if (oauthError) {
    const description = params.get("error_description");
    throw new AuthRequestError(
      description || (oauthError === "access_denied" ? "Bạn đã hủy đăng nhập." : "Đăng nhập không thành công."),
      400,
      oauthError,
    );
  }
  const code = params.get("code");
  if (!code) {
    const existing = await getSession();
    if (existing) return existing;
    throw new AuthRequestError("Không tìm thấy mã xác thực đăng nhập.", 400, "missing_code");
  }
  const payload = await postJson<{ data?: { user?: unknown } }>(
    "exchange",
    { code, state: params.get("state") ?? "" },
    "Không thể xác thực phiên đăng nhập. Vui lòng thử lại.",
  );
  const user = normalizeAuthUser(payload?.data?.user);
  if (!user) throw new AuthRequestError("Không lấy được thông tin người dùng.", 502);
  return user;
}

export async function loginGuest(
  email: string,
  password: string,
  turnstileToken: string,
): Promise<AuthUser> {
  const payload = await postJson<{ data?: { user?: unknown } }>(
    "guest/login",
    { email, password, turnstileToken },
    "Email hoặc mật khẩu không đúng.",
  );
  const user = normalizeAuthUser(payload?.data?.user);
  if (!user) throw new AuthRequestError("Không lấy được thông tin người dùng.", 502);
  return user;
}

export async function registerGuest(payload: {
  email: string;
  full_name: string;
  turnstileToken: string;
}): Promise<{ message: string; requiresPasswordSetup: boolean }> {
  const result = await postJson<{
    message?: unknown;
    data?: { requires_password_setup?: unknown };
  }>("guest/register", payload, "Đăng ký tài khoản khách thất bại. Vui lòng thử lại.");
  return {
    message: typeof result.message === "string" ? result.message : "",
    requiresPasswordSetup: result?.data?.requires_password_setup === true,
  };
}

export async function requestPasswordReset(email: string, turnstileToken: string): Promise<string> {
  const result = await postJson<{ message?: unknown }>(
    "forgot-password",
    { email, turnstileToken },
    "Gửi yêu cầu đặt lại mật khẩu thất bại. Vui lòng thử lại.",
  );
  return typeof result.message === "string" ? result.message : "";
}

const beforeLogoutHooks = new Set<() => Promise<void> | void>();

/** Register an async cleanup/flush task to run before auth cookies are cleared on logout. */
export function registerBeforeLogout(hook: () => Promise<void> | void): () => void {
  beforeLogoutHooks.add(hook);
  return () => {
    beforeLogoutHooks.delete(hook);
  };
}

export async function logout(): Promise<void> {
  await withAuthLock(async () => {
    await postJson<unknown>("logout", {}, "Không thể đăng xuất.");
  });
}

export async function logoutAndRedirect(): Promise<void> {
  const current = `${window.location.pathname}${window.location.search}${window.location.hash}`;
  const returnPath = isAuthPage(window.location.pathname) ? null : normalizeReturnPath(current);
  await Promise.allSettled([...beforeLogoutHooks].map((fn) => Promise.resolve().then(() => fn())));
  try {
    await logout();
  } catch {
    // The server may be unreachable; still leave the protected page.
  }
  window.location.replace(buildLoginUrl(returnPath));
}
