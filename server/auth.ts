import {
  createCipheriv,
  createDecipheriv,
  createHash,
  randomBytes,
  timingSafeEqual,
} from "node:crypto";
import type { IncomingMessage, ServerResponse } from "node:http";
import { recordLoginLog, resolveDatabaseUrl } from "./db.js";

/**
 * Same-origin browser authentication for X-Ray Mirror.
 *
 * The flow mirrors my-dnc-v2 (`/api/browser-auth/*`):
 *   POST /google/start  -> short-lived transaction cookie + Google SSO URL
 *   GET  /callback      -> callback page exchanges `code` once
 *   POST /exchange      -> tokens stay in HttpOnly cookies; profile is sealed
 *   GET  /session       -> restores the signed-in user for page guards + header
 *   POST /refresh       -> rotates the SSO refresh token
 *   POST /logout        -> clears every auth cookie
 * Guest login / registration / password reset are proxied to the my-dnc-v2 API.
 *
 * Secrets and OAuth tokens never leave the server. The browser only receives a
 * sanitized profile (never an access token).
 */

export interface AuthEnv {
  ssoEndpoint: string;
  clientId: string;
  clientSecret: string;
  scope: string;
  cookieKey: string;
  mydncApiUrl: string;
  databaseUrl?: string;
}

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

// Public OAuth client already used by the my-dnc-v2 portal. Override with
// SSO_CLIENT_ID / SSO_CLIENT_SECRET (or the VITE_* names) in the deployment.
export const DEFAULT_SSO_CLIENT_ID = "6e6aad871ab6f32b63c2f2a26d68ee9a";
export const DEFAULT_SSO_CLIENT_SECRET = "c5507c5690c91fd738b38a5ed514ab925ef1f57d42bb072f51c700b90f40222c";
const DEFAULT_SSO_ENDPOINT = "https://sso.nctu.edu.vn";
const DEFAULT_MYDNC_API_URL = "https://api.nctu.edu.vn/mydnc";
const DEFAULT_SCOPE = "openid profile email";

const DEFAULT_DISPOSABLE_DOMAINS = [
  "10minutemail.com", "dispostable.com", "emailondeck.com",
  "guerrillamail.com", "guerrillamail.net", "maildrop.cc",
  "mailinator.com", "moakt.com", "sharklasers.com", "temp-mail.org",
  "tempmail.com", "tempmail.net", "throwawaymail.com", "yopmail.com",
];

const TX_COOKIE = "xr_oauth_tx";
const SESSION_COOKIE = "xr_refresh";
const ACCESS_COOKIE = "xr_access";
const PROFILE_COOKIE = "xr_profile";
const GUEST_COOKIE = "xr_guest_session";

const WEEK_MS = 7 * 24 * 60 * 60 * 1000;
const TX_TTL_MS = 10 * 60 * 1000;
const DEFAULT_ACCESS_TTL_S = 60 * 60;
const MAX_BODY_BYTES = 64 * 1024;
const UPSTREAM_TIMEOUT_MS = 15_000;
const PORTAL_TIMEOUT_MS = 20_000;
const PORTAL_CONTEXT_TIMEOUT_MS = 6_000;
const MAX_COOKIE_ENCODED_LENGTH = 3800;

type SealedBase = { expires: number; origin: string };
type TxValue = SealedBase & { kind: "tx"; state: string };
type RefreshValue = SealedBase & { kind: "refresh"; refresh: string };
type ProfileValue = SealedBase & { kind: "profile"; user: AuthUser };
type GuestValue = SealedBase & { kind: "guest"; user: AuthUser; token?: string };
type SealedValue = TxValue | RefreshValue | ProfileValue | GuestValue;

class AuthFailure extends Error {
  readonly status: number;
  readonly body?: Record<string, unknown>;
  constructor(message: string, status = 400, body?: Record<string, unknown>) {
    super(message);
    this.name = "AuthFailure";
    this.status = status;
    this.body = body;
  }
}

class UpstreamFailure extends Error {
  readonly status: number;
  readonly upstreamStatus: number;
  constructor(message: string, upstreamStatus: number, status = 502) {
    super(message);
    this.name = "UpstreamFailure";
    this.status = status;
    this.upstreamStatus = upstreamStatus;
  }
}

function clean(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function firstString(...values: unknown[]): string {
  for (const value of values) {
    const text = clean(value);
    if (text) return text;
  }
  return "";
}

export function resolveAuthEnv(env: Record<string, string | undefined> = process.env): AuthEnv {
  const clientId = firstString(
    env.SSO_BROWSER_CLIENT_ID,
    env.SSO_CLIENT_ID,
    env.VITE_CLIENT_ID,
  ) || DEFAULT_SSO_CLIENT_ID;
  const clientSecret = firstString(
    env.SSO_BROWSER_CLIENT_SECRET,
    env.SSO_CLIENT_SECRET,
    env.VITE_CLIENT_SECRET,
  ) || DEFAULT_SSO_CLIENT_SECRET;
  return {
    ssoEndpoint: (firstString(env.SSO_ENDPOINT, env.VITE_SSO_ENDPOINT) || DEFAULT_SSO_ENDPOINT).replace(/\/+$/, ""),
    clientId,
    clientSecret,
    scope: firstString(env.SSO_SCOPE) || DEFAULT_SCOPE,
    cookieKey: firstString(
      env.BROWSER_AUTH_COOKIE_KEY,
      env.JWT_SECRET,
      `${clientId}:${clientSecret}`,
    ),
    mydncApiUrl: (firstString(env.MYDNC_API_URL, env.VITE_API_BACKEND_URL) || DEFAULT_MYDNC_API_URL).replace(/\/+$/, ""),
    databaseUrl: resolveDatabaseUrl(env),
  };
}

export function authEnvFromProcess(): AuthEnv {
  return resolveAuthEnv(process.env);
}

/* ------------------------------------------------------------------ */
/* Cookies, sealing and HTTP helpers                                   */
/* ------------------------------------------------------------------ */

function cookieKey(env: AuthEnv): Buffer {
  const secret = env.cookieKey;
  if (!secret || secret.length < 16) throw new Error("BROWSER_AUTH_COOKIE_KEY is not configured");
  return createHash("sha256").update(`xray-mirror-browser-auth:v1:${secret}`).digest();
}

function seal(env: AuthEnv, value: SealedValue): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", cookieKey(env), iv);
  return Buffer.concat([
    iv,
    cipher.update(JSON.stringify(value)),
    cipher.final(),
    cipher.getAuthTag(),
  ]).toString("base64url");
}

function open<T extends SealedValue>(env: AuthEnv, raw: string | undefined, kind: T["kind"]): T | null {
  if (!raw) return null;
  try {
    const bytes = Buffer.from(decodeURIComponent(raw), "base64url");
    if (bytes.length < 29) return null;
    const decipher = createDecipheriv("aes-256-gcm", cookieKey(env), bytes.subarray(0, 12));
    decipher.setAuthTag(bytes.subarray(-16));
    const parsed = JSON.parse(
      Buffer.concat([decipher.update(bytes.subarray(12, -16)), decipher.final()]).toString("utf8"),
    ) as SealedValue;
    if (parsed.kind !== kind || typeof parsed.expires !== "number" || parsed.expires <= Date.now()) return null;
    return parsed as T;
  } catch {
    return null;
  }
}

function parseCookies(req: IncomingMessage): Record<string, string> {
  const header = req.headers.cookie;
  if (!header) return {};
  const out: Record<string, string> = {};
  for (const part of header.split(";")) {
    const eq = part.indexOf("=");
    if (eq < 0) continue;
    const name = part.slice(0, eq).trim();
    if (!name || out[name] !== undefined) continue;
    out[name] = part.slice(eq + 1).trim();
  }
  return out;
}

function appendCookie(res: ServerResponse, cookie: string): void {
  const prev = res.getHeader("Set-Cookie");
  const list = Array.isArray(prev) ? prev.map(String) : prev ? [String(prev)] : [];
  list.push(cookie);
  res.setHeader("Set-Cookie", list);
}

function writeCookie(
  req: IncomingMessage,
  res: ServerResponse,
  name: string,
  value: string,
  maxAgeMs: number,
): void {
  const parts = [
    `${name}=${encodeURIComponent(value)}`,
    "Path=/",
    "HttpOnly",
    "SameSite=Lax",
    `Max-Age=${Math.max(0, Math.floor(maxAgeMs / 1000))}`,
  ];
  if (isSecureRequest(req)) parts.push("Secure");
  appendCookie(res, parts.join("; "));
}

function clearCookie(req: IncomingMessage, res: ServerResponse, name: string): void {
  const parts = [`${name}=`, "Path=/", "HttpOnly", "SameSite=Lax", "Max-Age=0"];
  if (isSecureRequest(req)) parts.push("Secure");
  appendCookie(res, parts.join("; "));
}

function isSecureRequest(req: IncomingMessage): boolean {
  const forwarded = String(req.headers["x-forwarded-proto"] ?? "").split(",")[0]?.trim().toLowerCase();
  if (forwarded) return forwarded === "https";
  return Boolean((req.socket as { encrypted?: boolean } | undefined)?.encrypted);
}

function requestOrigin(req: IncomingMessage): string {
  const proto = String(req.headers["x-forwarded-proto"] ?? "").split(",")[0]?.trim().toLowerCase()
    || ((req.socket as { encrypted?: boolean } | undefined)?.encrypted ? "https" : "http");
  const host = firstString(req.headers["x-forwarded-host"], req.headers.host) || "localhost";
  return `${proto}://${host.split(",")[0]?.trim()}`;
}

function requestBodyOrigin(req: IncomingMessage): string {
  const origin = clean(req.headers.origin);
  if (origin) return origin.replace(/\/+$/, "");
  return requestOrigin(req);
}

function isHttpOrigin(value: string): boolean {
  try {
    const url = new URL(value);
    return (url.protocol === "https:" || url.protocol === "http:") && Boolean(url.host);
  } catch {
    return false;
  }
}

function assertSameOrigin(req: IncomingMessage): string {
  const origin = requestBodyOrigin(req);
  if (!isHttpOrigin(origin)) throw new AuthFailure("Origin không hợp lệ.", 403);
  const expected = requestOrigin(req);
  if (origin !== expected) {
    // Allow localhost / 127.0.0.1 spelling differences only in development.
    const a = new URL(origin);
    const b = new URL(expected);
    const local = (host: string) => host === "localhost" || host === "127.0.0.1";
    if (!(a.protocol === b.protocol && a.port === b.port && local(a.hostname) && local(b.hostname))) {
      throw new AuthFailure("Yêu cầu không cùng origin.", 403);
    }
  }
  return origin;
}

function assertPortalPost(req: IncomingMessage): void {
  if (req.method !== "POST") throw new AuthFailure("Method not allowed", 405);
  if (String(req.headers["x-portal-auth"] ?? "") !== "1") {
    throw new AuthFailure("Invalid portal request", 403);
  }
}

function sendJson(res: ServerResponse, status: number, body: unknown): void {
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.end(JSON.stringify(body));
}

type RequestWithBody = IncomingMessage & { body?: unknown };

async function readJsonBody(req: RequestWithBody): Promise<Record<string, unknown>> {
  let parsed: unknown;
  if (req.body !== undefined) {
    parsed = typeof req.body === "string" ? JSON.parse(req.body) : req.body;
  } else {
    const chunks: Buffer[] = [];
    let size = 0;
    for await (const chunk of req) {
      const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk as Uint8Array);
      size += buf.length;
      if (size > MAX_BODY_BYTES) throw new AuthFailure("Request body too large", 413);
      chunks.push(buf);
    }
    const raw = Buffer.concat(chunks).toString("utf8").trim();
    parsed = raw ? JSON.parse(raw) : {};
  }
  const record = asRecord(parsed);
  if (!record) throw new AuthFailure("Body must be a JSON object", 400);
  return record;
}

/* ------------------------------------------------------------------ */
/* SSO + portal helpers                                                */
/* ------------------------------------------------------------------ */

function ssoUrl(env: AuthEnv, path: string): URL {
  const base = `${env.ssoEndpoint.replace(/\/+$/, "")}/`;
  return new URL(`/api/v1/${path.replace(/^\/+/, "")}`, base);
}

function extractTokens(payload: unknown): {
  access_token: string;
  refresh_token?: string;
  expires_in?: number;
} {
  const root = asRecord(payload);
  if (!root) throw new UpstreamFailure("SSO trả về dữ liệu token không hợp lệ.", 502);
  const data = asRecord(root.data);
  const candidates = [root, data, asRecord(root.tokens), asRecord(data?.tokens)]
    .filter((item): item is Record<string, unknown> => Boolean(item));
  let access = "";
  let refresh = "";
  let expiresIn: number | undefined;
  for (const candidate of candidates) {
    if (!access) access = firstString(candidate.access_token, candidate.accessToken, candidate.token);
    if (!refresh) refresh = firstString(candidate.refresh_token, candidate.refreshToken);
    if (expiresIn === undefined) {
      const raw = candidate.expires_in ?? candidate.expiresIn;
      if (typeof raw === "number" && Number.isFinite(raw)) expiresIn = raw;
      else if (typeof raw === "string" && raw.trim() && Number.isFinite(Number(raw))) expiresIn = Number(raw);
    }
  }
  if (!access) throw new UpstreamFailure("SSO không trả về access token.", 502);
  return { access_token: access, ...(refresh ? { refresh_token: refresh } : {}), ...(expiresIn ? { expires_in: expiresIn } : {}) };
}

async function requestSsoToken(
  env: AuthEnv,
  params: Record<string, string>,
): Promise<{ access_token: string; refresh_token?: string; expires_in?: number }> {
  const body = new URLSearchParams({ ...params, client_id: env.clientId });
  if (env.clientSecret) body.set("client_secret", env.clientSecret);
  const response = await fetch(ssoUrl(env, "oauth2/token"), {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body,
    signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
    redirect: "error",
  });
  if (!response.ok) {
    await response.text().catch(() => "");
    throw new UpstreamFailure(`SSO oauth2/token: HTTP ${response.status}`, response.status, 502);
  }
  return extractTokens(await response.json());
}

export function isAllowedPortalEmail(email: string, extra: string = process.env.PORTAL_DISPOSABLE_EMAIL_DOMAINS || ""): boolean {
  const normalized = email.trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalized) || normalized.length > 254) return false;
  const domain = normalized.split("@")[1];
  if (!domain) return false;
  const blocked = [
    ...DEFAULT_DISPOSABLE_DOMAINS,
    ...extra.split(",").map((value) => value.trim().toLowerCase()).filter(Boolean),
  ];
  return !blocked.some((value) => domain === value || domain.endsWith(`.${value}`));
}

interface RawProfile {
  sub: string;
  email: string;
  name: string;
  given_name: string;
  family_name: string;
  preferred_username: string;
  email_verified: boolean;
  picture?: string;
}

export function sanitizeSsoProfile(payload: unknown): RawProfile {
  const root = asRecord(payload) ?? {};
  const data = asRecord(root.data) ?? root;
  const profile: RawProfile = {
    sub: firstString(data.sub, data.id),
    email: firstString(data.email),
    name: firstString(data.name),
    given_name: firstString(data.given_name, data.givenName),
    family_name: firstString(data.family_name, data.familyName),
    preferred_username: firstString(data.preferred_username, data.preferredUsername, data.username),
    email_verified: data.email_verified === true,
  };
  const picture = clean(data.picture);
  if (/^https?:\/\//i.test(picture)) profile.picture = picture;
  return profile;
}

function decodeJwtRoles(token: string | undefined): string[] {
  if (!token) return [];
  const payload = token.split(".")[1];
  if (!payload) return [];
  try {
    const json = Buffer.from(payload.replace(/-/g, "+").replace(/_/g, "/"), "base64").toString("utf8");
    const parsed = asRecord(JSON.parse(json));
    const roles = parsed?.roles;
    if (!Array.isArray(roles)) return [];
    return roles.flatMap((role) => {
      if (typeof role === "string") return role.trim() ? [role.trim()] : [];
      const item = asRecord(role);
      const name = firstString(item?.name);
      return name ? [name] : [];
    });
  } catch {
    return [];
  }
}

function buildUser(profile: RawProfile, provider: "sso" | "guest", accessToken?: string): AuthUser {
  const fullName = `${profile.family_name} ${profile.given_name}`.trim()
    || profile.name
    || profile.preferred_username
    || profile.email;
  const roles = decodeJwtRoles(accessToken);
  return {
    id: profile.sub || profile.email,
    fullName,
    email: profile.email,
    ...(profile.preferred_username ? { username: profile.preferred_username } : {}),
    ...(profile.picture ? { avatar: profile.picture } : {}),
    provider,
    roles,
    capabilities: [],
    portalAccessLevel: null,
    isAdmin: roles.includes("Super Admin"),
  };
}

async function fetchSsoUser(env: AuthEnv, accessToken: string): Promise<AuthUser> {
  const response = await fetch(ssoUrl(env, "oauth2/userinfo"), {
    headers: { Authorization: `Bearer ${accessToken}`, Accept: "application/json" },
    signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
    redirect: "error",
  });
  if (!response.ok) {
    await response.text().catch(() => "");
    throw new UpstreamFailure(`SSO userinfo: HTTP ${response.status}`, response.status, response.status === 401 ? 401 : 502);
  }
  const profile = sanitizeSsoProfile(await response.json());
  if (!profile.email || !isAllowedPortalEmail(profile.email)) {
    throw new AuthFailure("Email không hợp lệ hoặc thuộc dịch vụ email tạm.", 403);
  }
  return buildUser(profile, "sso", accessToken);
}

function parsePortalContext(payload: unknown): { profile?: RawProfile; portalUser?: Record<string, unknown> } | null {
  const root = asRecord(payload);
  const data = asRecord(root?.data) ?? root;
  if (!data) return null;
  const portalUser = asRecord(data.user);
  const rawProfile = asRecord(data.profile);
  const profile = rawProfile ? sanitizeSsoProfile({ data: rawProfile }) : undefined;
  if (!profile && !portalUser) return null;
  return { profile, portalUser: portalUser ?? undefined };
}

async function fetchPortalContext(
  env: AuthEnv,
  accessToken: string,
  mode: "login" | "session",
): Promise<{ profile?: RawProfile; portalUser?: Record<string, unknown> } | null> {
  if (!env.mydncApiUrl) return null;
  const url = `${env.mydncApiUrl}/auth/sso/${mode === "login" ? "sync" : "session"}`;
  try {
    const response = await fetch(url, {
      method: mode === "login" ? "POST" : "GET",
      headers: {
        Authorization: `Bearer ${accessToken}`,
        Accept: "application/json",
        ...(mode === "login" ? { "Content-Type": "application/json" } : {}),
      },
      ...(mode === "login" ? { body: JSON.stringify({ ui_capabilities: 1 }) } : {}),
      signal: AbortSignal.timeout(PORTAL_CONTEXT_TIMEOUT_MS),
      redirect: "error",
    });
    if (!response.ok) return null;
    return parsePortalContext(await response.json());
  } catch {
    // The portal is optional for the mirror: SSO identity alone is enough.
    return null;
  }
}

function mergePortalContext(
  user: AuthUser,
  context: { profile?: RawProfile; portalUser?: Record<string, unknown> } | null,
): AuthUser {
  if (!context) return user;
  const portalUser = context.portalUser ?? {};
  const profile = context.profile;
  const fullName = profile
    ? `${profile.family_name} ${profile.given_name}`.trim() || profile.name || user.fullName
    : firstString(portalUser.name, user.fullName);
  const email = profile?.email || firstString(portalUser.email, user.email);
  const capabilitiesRaw = asRecord(portalUser.capabilities);
  let capabilities = capabilitiesRaw
    ? Object.entries(capabilitiesRaw).filter(([, value]) => value === true).map(([key]) => key).slice(0, 120)
    : user.capabilities;
  const rolesRaw = portalUser.sso_role_names;
  const roles = Array.isArray(rolesRaw)
    ? rolesRaw.filter((role): role is string => typeof role === "string" && Boolean(role.trim()))
    : user.roles;
  const level = portalUser.portal_access_level;
  const portalAccessLevel = level === "dev" || level === "super_admin" || level === "admin" ? level : null;
  const isAdmin = portalUser.is_sso_superadmin === true || Boolean(portalAccessLevel) || roles.includes("Super Admin");
  let next: AuthUser = {
    ...user,
    fullName,
    email,
    roles,
    capabilities,
    portalAccessLevel,
    isAdmin,
  };
  // Keep the sealed cookie comfortably below the 4 KB browser limit.
  if (encodeURIComponent(sealForSizeCheck(next)).length > MAX_COOKIE_ENCODED_LENGTH) {
    capabilities = capabilities.slice(0, 30);
    next = { ...next, capabilities };
  }
  return next;
}

// A rough serialized size check (real sealing adds a small IV/tag overhead).
function sealForSizeCheck(user: AuthUser): string {
  return JSON.stringify({ kind: "profile", expires: 9_999_999_999_999, origin: "https://example.com", user });
}

async function portalRequest(
  env: AuthEnv,
  path: string,
  init: RequestInit,
): Promise<{ status: number; payload: Record<string, unknown> | null; text: string }> {
  if (!env.mydncApiUrl) throw new AuthFailure("Chức năng tài khoản khách chưa được cấu hình.", 503);
  const url = `${env.mydncApiUrl}${path.startsWith("/") ? path : `/${path}`}`;
  const response = await fetch(url, {
    ...init,
    headers: {
      Accept: "application/json",
      ...(init.body ? { "Content-Type": "application/json" } : {}),
      ...(init.headers ?? {}),
    },
    signal: AbortSignal.timeout(PORTAL_TIMEOUT_MS),
    redirect: "error",
  });
  const text = await response.text();
  let payload: Record<string, unknown> | null = null;
  try {
    payload = asRecord(JSON.parse(text));
  } catch {
    payload = null;
  }
  return { status: response.status, payload, text };
}

function messageFromPortal(
  payload: Record<string, unknown> | null,
  fallback: string,
): string {
  const message = firstString(payload?.message, payload?.error);
  return message || fallback;
}

function assertPortalSuccess(
  result: { status: number; payload: Record<string, unknown> | null; text: string },
  fallback: string,
): Record<string, unknown> {
  const ok = result.status >= 200 && result.status < 300 && result.payload?.success !== false;
  if (!ok) {
    const status = result.status >= 400 && result.status < 600 ? result.status : 502;
    throw new AuthFailure(messageFromPortal(result.payload, fallback), status);
  }
  return result.payload ?? {};
}

/* ------------------------------------------------------------------ */
/* Session cookie helpers                                              */
/* ------------------------------------------------------------------ */

function clearSessionCookies(req: IncomingMessage, res: ServerResponse): void {
  for (const name of [TX_COOKIE, SESSION_COOKIE, ACCESS_COOKIE, PROFILE_COOKIE, GUEST_COOKIE]) {
    clearCookie(req, res, name);
  }
}

function clearStoredSession(req: IncomingMessage, res: ServerResponse): void {
  for (const name of [SESSION_COOKIE, ACCESS_COOKIE, PROFILE_COOKIE, GUEST_COOKIE]) {
    clearCookie(req, res, name);
  }
}

function writeAccessAndProfile(
  req: IncomingMessage,
  res: ServerResponse,
  env: AuthEnv,
  origin: string,
  accessToken: string,
  expiresIn: number | undefined,
  user: AuthUser,
): number {
  const ttlSeconds = expiresIn && expiresIn > 0 ? expiresIn : DEFAULT_ACCESS_TTL_S;
  const ttlMs = Math.min(Math.max(ttlSeconds * 1000, 60_000), WEEK_MS);
  writeCookie(req, res, ACCESS_COOKIE, accessToken, ttlMs);
  const profile: ProfileValue = { kind: "profile", expires: Date.now() + ttlMs, origin, user };
  writeCookie(req, res, PROFILE_COOKIE, seal(env, profile), ttlMs);
  return ttlSeconds;
}

function writeRefreshSession(
  req: IncomingMessage,
  res: ServerResponse,
  env: AuthEnv,
  origin: string,
  refreshToken: string,
): void {
  const value: RefreshValue = { kind: "refresh", expires: Date.now() + WEEK_MS, origin, refresh: refreshToken };
  writeCookie(req, res, SESSION_COOKIE, seal(env, value), WEEK_MS);
}

async function refreshSsoSession(
  req: IncomingMessage,
  res: ServerResponse,
  env: AuthEnv,
  origin: string,
): Promise<AuthUser | null> {
  const cookies = parseCookies(req);
  const session = open<RefreshValue>(env, cookies[SESSION_COOKIE], "refresh");
  if (!session || session.origin !== origin) return null;
  try {
    const tokens = await requestSsoToken(env, {
      grant_type: "refresh_token",
      refresh_token: session.refresh,
    });
    const user = await fetchSsoUser(env, tokens.access_token);
    const context = await fetchPortalContext(env, tokens.access_token, "session");
    const merged = mergePortalContext(user, context);
    if (tokens.refresh_token) {
      writeRefreshSession(req, res, env, origin, tokens.refresh_token);
    } else {
      writeRefreshSession(req, res, env, origin, session.refresh);
    }
    writeAccessAndProfile(req, res, env, origin, tokens.access_token, tokens.expires_in, merged);
    return merged;
  } catch (error) {
    clearStoredSession(req, res);
    if (error instanceof AuthFailure || error instanceof UpstreamFailure) return null;
    return null;
  }
}

/* ------------------------------------------------------------------ */
/* Endpoint handlers                                                   */
/* ------------------------------------------------------------------ */

async function handleGoogleStart(req: IncomingMessage, res: ServerResponse, env: AuthEnv): Promise<void> {
  assertPortalPost(req);
  const origin = assertSameOrigin(req);
  clearStoredSession(req, res);
  const url = ssoUrl(env, "auth/social/google");
  url.search = new URLSearchParams({
    client_id: env.clientId,
    force_login: "1",
    redirect_to: `${origin}/callback`,
  }).toString();
  const response = await fetch(url, {
    headers: { Accept: "application/json" },
    signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
    redirect: "error",
  });
  if (!response.ok) {
    throw new UpstreamFailure(`SSO auth/social/google: HTTP ${response.status}`, response.status);
  }
  const payload = asRecord(await response.json());
  const data = asRecord(payload?.data) ?? payload;
  const state = firstString(data?.state);
  const authorizationUrl = firstString(data?.authorization_url);
  if (!/^[A-Za-z0-9_-]{32,256}$/.test(state) || !authorizationUrl) {
    throw new UpstreamFailure("Phản hồi Google SSO không hợp lệ.", 502);
  }
  let googleUrl: URL;
  try {
    googleUrl = new URL(authorizationUrl);
  } catch {
    throw new UpstreamFailure("Đường dẫn Google không hợp lệ.", 502);
  }
  if (
    googleUrl.origin !== "https://accounts.google.com"
    || !googleUrl.pathname.startsWith("/o/oauth2/")
    || googleUrl.searchParams.get("state") !== state
  ) {
    throw new UpstreamFailure("Đường dẫn Google không hợp lệ.", 502);
  }
  const tx: TxValue = {
    kind: "tx",
    expires: Date.now() + TX_TTL_MS,
    origin,
    state,
  };
  writeCookie(req, res, TX_COOKIE, seal(env, tx), TX_TTL_MS);
  sendJson(res, 200, { data: { state, authorization_url: googleUrl.toString() } });
}

async function handleExchange(req: RequestWithBody, res: ServerResponse, env: AuthEnv): Promise<void> {
  assertPortalPost(req);
  const origin = assertSameOrigin(req);
  const body = await readJsonBody(req);
  const cookies = parseCookies(req);
  const tx = open<TxValue>(env, cookies[TX_COOKIE], "tx");
  clearCookie(req, res, TX_COOKIE);
  const state = firstString(body.state);
  const code = firstString(body.code);
  const reason = !tx
    ? "oauth_transaction_invalid_or_expired"
    : tx.origin !== origin
      ? "oauth_origin_mismatch"
      : !state
        ? "oauth_state_missing"
        : Buffer.byteLength(state) !== Buffer.byteLength(tx.state)
          || !timingSafeEqual(Buffer.from(state), Buffer.from(tx.state))
          ? "oauth_state_mismatch"
          : !code
            ? "oauth_code_missing"
            : "";
  if (reason || !tx) {
    throw new AuthFailure(
      "Phiên đăng nhập không hợp lệ hoặc đã hết hạn. Vui lòng mở lại trang đăng nhập và thử lại.",
      400,
      { reason },
    );
  }
  const tokens = await requestSsoToken(env, {
    grant_type: "authorization_code",
    code,
    redirect_uri: `${tx.origin}/callback`,
  });
  let user: AuthUser;
  try {
    user = await fetchSsoUser(env, tokens.access_token);
  } catch (error) {
    clearStoredSession(req, res);
    throw error;
  }
  const context = await fetchPortalContext(env, tokens.access_token, "login");
  user = mergePortalContext(user, context);
  if (tokens.refresh_token) writeRefreshSession(req, res, env, origin, tokens.refresh_token);
  else clearCookie(req, res, SESSION_COOKIE);
  clearCookie(req, res, GUEST_COOKIE);
  const expiresIn = writeAccessAndProfile(req, res, env, origin, tokens.access_token, tokens.expires_in, user);
  void recordLoginLog(
    {
      userId: user.id,
      email: user.email,
      fullName: user.fullName,
      provider: user.provider,
      event: "login_sso",
      ipAddress: clientIp(req),
      userAgent: reqHeader(req, "user-agent").slice(0, 240),
    },
    env.databaseUrl,
  );
  sendJson(res, 200, { status: "success", data: { user, expires_in: expiresIn } });
}

function reqHeader(req: IncomingMessage, name: string): string {
  const v = req.headers[name.toLowerCase()];
  return Array.isArray(v) ? (v[0] ?? "") : (v ?? "");
}

function clientIp(req: IncomingMessage): string {
  const fwd = reqHeader(req, "x-forwarded-for");
  if (fwd) return fwd.split(",")[0].trim();
  return req.socket?.remoteAddress ?? "";
}

/** Read the currently authenticated user from sealed HttpOnly session cookies (no network calls). */
export function readAuthenticatedUser(req: IncomingMessage, env: AuthEnv = authEnvFromProcess()): AuthUser | null {
  const origin = requestBodyOrigin(req);
  const cookies = parseCookies(req);
  const guest = open<GuestValue>(env, cookies[GUEST_COOKIE], "guest");
  if (guest && guest.origin === origin) return guest.user;
  const profile = open<ProfileValue>(env, cookies[PROFILE_COOKIE], "profile");
  if (profile && profile.origin === origin) return profile.user;
  return null;
}

/**
 * Resolve the currently signed-in user for API routes. Uses sealed HttpOnly
 * cookies first, and transparently refreshes expired SSO profiles via the
 * 7-day refresh cookie so long-lived tabs never silently fail with 401.
 */
export async function resolveAuthenticatedUser(
  req: IncomingMessage,
  res: ServerResponse,
  env: AuthEnv = authEnvFromProcess(),
): Promise<AuthUser | null> {
  const cached = readAuthenticatedUser(req, env);
  if (cached) return cached;
  const origin = requestBodyOrigin(req);
  const refreshed = await refreshSsoSession(req, res, env, origin);
  if (refreshed) return refreshed;
  const cookies = parseCookies(req);
  const accessToken = clean(decodeURIComponent(cookies[ACCESS_COOKIE] ?? ""));
  if (accessToken) {
    try {
      const user = await fetchSsoUser(env, accessToken);
      writeAccessAndProfile(req, res, env, origin, accessToken, DEFAULT_ACCESS_TTL_S, user);
      return user;
    } catch {
      clearStoredSession(req, res);
    }
  }
  return null;
}

async function handleSession(req: IncomingMessage, res: ServerResponse, env: AuthEnv): Promise<void> {
  if (req.method !== "GET") throw new AuthFailure("Method not allowed", 405);
  const user = await resolveAuthenticatedUser(req, res, env);
  if (user) {
    sendJson(res, 200, { authenticated: true, user });
    return;
  }
  sendJson(res, 401, { authenticated: false, message: "Phiên đăng nhập không tồn tại hoặc đã hết hạn." });
}

async function handleRefresh(req: RequestWithBody, res: ServerResponse, env: AuthEnv): Promise<void> {
  assertPortalPost(req);
  const origin = assertSameOrigin(req);
  const user = await refreshSsoSession(req, res, env, origin);
  if (!user) throw new AuthFailure("Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.", 401);
  sendJson(res, 200, { status: "success", data: { user } });
}

function handleLogout(req: IncomingMessage, res: ServerResponse, env: AuthEnv): void {
  assertPortalPost(req);
  assertSameOrigin(req);
  const existing = readAuthenticatedUser(req, env);
  if (existing) {
    void recordLoginLog(
      {
        userId: existing.id,
        email: existing.email,
        fullName: existing.fullName,
        provider: existing.provider,
        event: "logout",
        ipAddress: clientIp(req),
        userAgent: reqHeader(req, "user-agent").slice(0, 240),
      },
      env.databaseUrl,
    );
  }
  clearSessionCookies(req, res);
  res.statusCode = 204;
  res.end();
}

async function handleGuestLogin(req: RequestWithBody, res: ServerResponse, env: AuthEnv): Promise<void> {
  assertPortalPost(req);
  const origin = assertSameOrigin(req);
  const body = await readJsonBody(req);
  const email = firstString(body.email);
  const password = typeof body.password === "string" ? body.password : "";
  const turnstileToken = firstString(body.turnstileToken);
  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254) {
    throw new AuthFailure("Vui lòng nhập email hợp lệ.", 422);
  }
  if (!password || password.length < 6) {
    throw new AuthFailure("Mật khẩu phải có ít nhất 6 ký tự.", 422);
  }
  const result = await portalRequest(env, "/auth/login", {
    method: "POST",
    body: JSON.stringify({ email, password, turnstileToken }),
  });
  const payload = assertPortalSuccess(result, "Email hoặc mật khẩu không hợp lệ.");
  const data = asRecord(payload.data) ?? {};
  const rawUser = asRecord(data.user) ?? {};
  const userEmail = firstString(rawUser.email, email);
  const guestUser: AuthUser = {
    id: firstString(rawUser.id, userEmail),
    fullName: firstString(rawUser.full_name, `${firstString(rawUser.first_name)} ${firstString(rawUser.last_name)}`.trim(), userEmail),
    email: userEmail,
    provider: "guest",
    roles: [],
    capabilities: [],
    portalAccessLevel: null,
    isAdmin: false,
  };
  const tokens = asRecord(data.tokens) ?? {};
  const token = firstString(tokens.access_token, tokens.token);
  clearStoredSession(req, res);
  clearCookie(req, res, TX_COOKIE);
  const value: GuestValue = {
    kind: "guest",
    expires: Date.now() + WEEK_MS,
    origin,
    user: guestUser,
    ...(token ? { token } : {}),
  };
  writeCookie(req, res, GUEST_COOKIE, seal(env, value), WEEK_MS);
  void recordLoginLog(
    {
      userId: guestUser.id,
      email: guestUser.email,
      fullName: guestUser.fullName,
      provider: "guest",
      event: "login_guest",
      ipAddress: clientIp(req),
      userAgent: reqHeader(req, "user-agent").slice(0, 240),
    },
    env.databaseUrl,
  );
  sendJson(res, 200, {
    status: "success",
    data: { user: guestUser, expires_in: Math.floor(WEEK_MS / 1000) },
  });
}

async function handleGuestRegister(req: RequestWithBody, res: ServerResponse, env: AuthEnv): Promise<void> {
  assertPortalPost(req);
  assertSameOrigin(req);
  const body = await readJsonBody(req);
  const email = firstString(body.email);
  const fullName = firstString(body.full_name, body.fullName);
  const turnstileToken = firstString(body.turnstileToken);
  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254) {
    throw new AuthFailure("Vui lòng nhập email hợp lệ.", 422);
  }
  if (!fullName) throw new AuthFailure("Vui lòng nhập họ và tên.", 422);
  const result = await portalRequest(env, "/auth/register", {
    method: "POST",
    body: JSON.stringify({
      email,
      full_name: fullName,
      turnstileToken,
      ...(typeof body.phone === "string" && body.phone.trim() ? { phone: body.phone.trim() } : {}),
      ...(typeof body.password === "string" && body.password ? { password: body.password } : {}),
    }),
  });
  const payload = assertPortalSuccess(result, "Đăng ký tài khoản khách thất bại. Vui lòng thử lại.");
  const data = asRecord(payload.data) ?? {};
  void recordLoginLog(
    {
      userId: email.trim().toLowerCase(),
      email: email.trim().toLowerCase(),
      fullName,
      provider: "guest",
      event: "register_guest",
      ipAddress: clientIp(req),
      userAgent: reqHeader(req, "user-agent").slice(0, 240),
    },
    env.databaseUrl,
  );
  sendJson(res, 200, {
    success: true,
    message: firstString(payload.message, "Đăng ký tài khoản khách thành công."),
    data: {
      requires_password_setup: data.requires_password_setup === true,
    },
  });
}

async function handleForgotPassword(req: RequestWithBody, res: ServerResponse, env: AuthEnv): Promise<void> {
  assertPortalPost(req);
  assertSameOrigin(req);
  const body = await readJsonBody(req);
  const email = firstString(body.email);
  const turnstileToken = firstString(body.turnstileToken);
  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254) {
    throw new AuthFailure("Vui lòng nhập email hợp lệ.", 422);
  }
  const result = await portalRequest(env, "/auth/forgot-password", {
    method: "POST",
    body: JSON.stringify({ email: email.trim().toLowerCase(), turnstileToken }),
  });
  const payload = assertPortalSuccess(result, "Không gửi được yêu cầu đặt lại mật khẩu.");
  sendJson(res, 200, {
    status: "success",
    message: firstString(payload.message)
      || "Nếu tài khoản tồn tại, hướng dẫn đặt lại mật khẩu sẽ được gửi.",
  });
}

/* ------------------------------------------------------------------ */
/* Router + middleware                                                 */
/* ------------------------------------------------------------------ */

function routePath(req: IncomingMessage): string {
  const pathname = (req.url ?? "").split("?")[0] ?? "/";
  const stripped = pathname.replace(/^\/api\/browser-auth(?=\/|$)/, "");
  return stripped || "/";
}

export async function handleBrowserAuthRequest(
  req: RequestWithBody,
  res: ServerResponse,
  env: AuthEnv = authEnvFromProcess(),
): Promise<void> {
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("Pragma", "no-cache");
  res.setHeader("Referrer-Policy", "no-referrer");
  const path = routePath(req).replace(/\/+$/, "") || "/";
  try {
    if (path === "/google/start") await handleGoogleStart(req, res, env);
    else if (path === "/exchange") await handleExchange(req, res, env);
    else if (path === "/session") await handleSession(req, res, env);
    else if (path === "/refresh") await handleRefresh(req, res, env);
    else if (path === "/logout") handleLogout(req, res, env);
    else if (path === "/guest/login") await handleGuestLogin(req, res, env);
    else if (path === "/guest/register") await handleGuestRegister(req, res, env);
    else if (path === "/forgot-password") await handleForgotPassword(req, res, env);
    else if (path === "/health") {
      sendJson(res, 200, {
        ok: true,
        ssoConfigured: Boolean(env.clientId && env.clientSecret),
        portalApiConfigured: Boolean(env.mydncApiUrl),
      });
    } else {
      sendJson(res, 404, { message: "Not found" });
    }
  } catch (error) {
    if (error instanceof AuthFailure) {
      sendJson(res, error.status, {
        message: error.message,
        ...(error.body ?? {}),
      });
      return;
    }
    if (error instanceof UpstreamFailure) {
      // Mirror my-dnc-v2 behaviour: an expired SSO access token is a 401 on
      // userinfo, everything else is a transient upstream failure.
      const status = error.status;
      sendJson(res, status, { message: error.message, upstreamStatus: error.upstreamStatus });
      return;
    }
    if (error instanceof SyntaxError) {
      sendJson(res, 400, { message: "JSON không hợp lệ." });
      return;
    }
    console.error("[X-Ray Mirror auth]", error);
    const message = error instanceof Error && /timeout|aborted/i.test(error.message)
      ? "Hệ thống xác thực phản hồi chậm. Vui lòng thử lại."
      : "Không thể hoàn tất xác thực. Vui lòng thử lại.";
    sendJson(res, 502, { message });
  }
}

/** Vite dev/preview middleware: mounts the same routes as the Vercel functions. */
export function createBrowserAuthMiddleware(env: AuthEnv = authEnvFromProcess()) {
  return (req: IncomingMessage, res: ServerResponse, next: () => void): void => {
    const path = routePath(req);
    if (!path.startsWith("/") || path === "/") {
      next();
      return;
    }
    if (!(req.url ?? "").startsWith("/api/browser-auth")) {
      next();
      return;
    }
    void handleBrowserAuthRequest(req, res, env);
  };
}

export type { IncomingMessage, ServerResponse };
