import { afterEach, describe, expect, it } from "vitest";
import {
  handleBrowserAuthRequest,
  isAllowedPortalEmail,
  resolveAuthEnv,
  type AuthEnv,
} from "../../server/auth";
import type { IncomingMessage, ServerResponse } from "node:http";

type ReqOverrides = {
  method?: string;
  url?: string;
  headers?: Record<string, string>;
  body?: unknown;
};

function makeReq(options: ReqOverrides = {}): IncomingMessage {
  const req = {
    method: options.method ?? "GET",
    url: options.url ?? "/api/browser-auth/session",
    headers: { host: "localhost:5173", ...(options.headers ?? {}) },
    body: options.body,
    socket: {},
  };
  return req as unknown as IncomingMessage;
}

function makeRes(): {
  res: ServerResponse;
  status: () => number;
  body: () => unknown;
  header: (name: string) => string | string[] | undefined;
  cookies: () => string[];
} {
  let statusCode = 200;
  let payload = "";
  const headers = new Map<string, string | string[]>();
  const res = {
    get statusCode() {
      return statusCode;
    },
    set statusCode(value: number) {
      statusCode = value;
    },
    setHeader(name: string, value: string | string[]) {
      headers.set(name.toLowerCase(), value);
    },
    getHeader(name: string) {
      return headers.get(name.toLowerCase());
    },
    end(chunk?: string | Buffer) {
      if (chunk !== undefined) payload += chunk.toString();
    },
  };
  return {
    res: res as unknown as ServerResponse,
    status: () => statusCode,
    body: () => (payload ? JSON.parse(payload) : null),
    header: (name) => headers.get(name.toLowerCase()),
    cookies: () => {
      const raw = headers.get("set-cookie");
      return Array.isArray(raw) ? raw.map(String) : raw ? [String(raw)] : [];
    },
  };
}

function cookieHeaderFrom(setCookies: string[]): string {
  return setCookies
    .map((line) => line.split(";")[0] ?? "")
    .filter((pair) => {
      const [, value = ""] = pair.split("=");
      return Boolean(value);
    })
    .join("; ");
}

function cookieValue(setCookies: string[], name: string): string {
  let value = "";
  for (const line of setCookies) {
    const pair = line.split(";")[0] ?? "";
    if (pair.startsWith(`${name}=`)) value = pair.slice(name.length + 1);
  }
  return value;
}

const ORIGIN = "http://localhost:5173";
const STATE = "a".repeat(64);

const ENV: AuthEnv = {
  ssoEndpoint: "https://sso.test",
  clientId: "test-client",
  clientSecret: "test-secret",
  scope: "openid profile email",
  cookieKey: "x".repeat(32),
  mydncApiUrl: "https://portal.test/api",
};

const originalFetch = globalThis.fetch;

afterEach(() => {
  globalThis.fetch = originalFetch;
});

interface MockRoute {
  match: (url: string, init?: RequestInit) => boolean;
  response: () => unknown;
  status?: number;
}

function installFetch(routes: MockRoute[]): Array<{ url: string; init?: RequestInit }> {
  const calls: Array<{ url: string; init?: RequestInit }> = [];
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
    calls.push({ url, init });
    const route = routes.find((candidate) => candidate.match(url, init));
    if (!route) return new Response(JSON.stringify({ message: `unexpected ${url}` }), { status: 404 });
    return new Response(JSON.stringify(route.response()), {
      status: route.status ?? 200,
      headers: { "Content-Type": "application/json" },
    });
  }) as typeof fetch;
  return calls;
}

function ssoStartRoute(): MockRoute {
  return {
    match: (url) => url.startsWith("https://sso.test/api/v1/auth/social/google"),
    response: () => ({
      data: {
        state: STATE,
        authorization_url: `https://accounts.google.com/o/oauth2/v2/auth?client_id=x&state=${STATE}`,
      },
    }),
  };
}

function ssoLoginRoutes(): MockRoute[] {
  return [
    {
      match: (url, init) => url === "https://sso.test/api/v1/oauth2/token" && String(init?.body).includes("authorization_code"),
      response: () => ({
        data: { tokens: { access_token: "access-1", refresh_token: "refresh-1", expires_in: 3600 } },
      }),
    },
    {
      match: (url) => url === "https://sso.test/api/v1/oauth2/userinfo",
      response: () => ({
        status: "success",
        data: {
          sub: "u-1",
          email: "user@nctu.edu.vn",
          name: "Nguyen Van A",
          family_name: "Nguyen Van",
          given_name: "A",
          preferred_username: "user",
          email_verified: true,
          picture: "https://example.com/avatar.png",
        },
      }),
    },
    {
      match: (url, init) => url === "https://portal.test/api/auth/sso/sync" && init?.method === "POST",
      response: () => ({
        success: true,
        data: {
          user: {
            id: "u-1",
            email: "user@nctu.edu.vn",
            name: "Nguyễn Văn A",
            capabilities: { supportCreate: true, portalAdmin: true },
            sso_role_names: ["Super Admin"],
            is_sso_superadmin: true,
            portal_access_level: "super_admin",
          },
          profile: {
            sub: "u-1",
            email: "user@nctu.edu.vn",
            name: "A Nguyen Van",
            given_name: "A",
            family_name: "Nguyễn Văn",
            email_verified: true,
          },
          isFirstLogin: true,
        },
      }),
    },
  ];
}

async function startLogin(): Promise<string[]> {
  const res = makeRes();
  await handleBrowserAuthRequest(
    makeReq({
      method: "POST",
      url: "/api/browser-auth/google/start",
      headers: { origin: ORIGIN, "x-portal-auth": "1" },
      body: {},
    }),
    res.res,
    ENV,
  );
  expect(res.status()).toBe(200);
  expect(res.body()).toMatchObject({ data: { state: STATE } });
  return res.cookies();
}

describe("browser auth server", () => {
  it("resolves defaults and env overrides", () => {
    const defaults = resolveAuthEnv({});
    expect(defaults.ssoEndpoint).toBe("https://sso.nctu.edu.vn");
    expect(defaults.mydncApiUrl).toBe("https://api.nctu.edu.vn/mydnc");
    expect(defaults.clientId).toBeTruthy();
    expect(defaults.cookieKey.length).toBeGreaterThanOrEqual(32);

    const custom = resolveAuthEnv({
      SSO_ENDPOINT: "https://sso.example/",
      SSO_CLIENT_ID: "id",
      SSO_CLIENT_SECRET: "secret",
      BROWSER_AUTH_COOKIE_KEY: "k".repeat(32),
      MYDNC_API_URL: "http://localhost:4001/api/",
    });
    expect(custom).toMatchObject({
      ssoEndpoint: "https://sso.example",
      clientId: "id",
      clientSecret: "secret",
      cookieKey: "k".repeat(32),
      mydncApiUrl: "http://localhost:4001/api",
    });
  });

  it("rejects disposable emails and malformed addresses", () => {
    expect(isAllowedPortalEmail("student@nctu.edu.vn")).toBe(true);
    expect(isAllowedPortalEmail("someone@yopmail.com")).toBe(false);
    expect(isAllowedPortalEmail("not-an-email")).toBe(false);
  });

  it("requires same-origin POST with X-Portal-Auth for google/start", async () => {
    const res = makeRes();
    await handleBrowserAuthRequest(
      makeReq({ method: "POST", url: "/api/browser-auth/google/start", headers: { origin: ORIGIN }, body: {} }),
      res.res,
      ENV,
    );
    expect(res.status()).toBe(403);

    installFetch([ssoStartRoute()]);
    const wrongOrigin = makeRes();
    await handleBrowserAuthRequest(
      makeReq({
        method: "POST",
        url: "/api/browser-auth/google/start",
        headers: { origin: "https://evil.example", "x-portal-auth": "1" },
        body: {},
      }),
      wrongOrigin.res,
      ENV,
    );
    expect(wrongOrigin.status()).toBe(403);
  });

  it("exchanges the OAuth code, seals the profile, restores session and logs out", async () => {
    installFetch([ssoStartRoute()]);
    const startCookies = await startLogin();
    const txCookie = cookieValue(startCookies, "xr_oauth_tx");
    expect(txCookie).toBeTruthy();

    const calls = installFetch(ssoLoginRoutes());
    const exchangeRes = makeRes();
    await handleBrowserAuthRequest(
      makeReq({
        method: "POST",
        url: "/api/browser-auth/exchange",
        headers: { origin: ORIGIN, "x-portal-auth": "1", cookie: `xr_oauth_tx=${txCookie}` },
        body: { code: "auth-code", state: STATE },
      }),
      exchangeRes.res,
      ENV,
    );
    expect(exchangeRes.status()).toBe(200);
    const exchangeBody = exchangeRes.body() as {
      data: { user: { fullName: string; email: string; provider: string; isAdmin: boolean; capabilities: string[] } };
    };
    expect(exchangeBody.data.user).toMatchObject({
      fullName: "Nguyễn Văn A",
      email: "user@nctu.edu.vn",
      provider: "sso",
      isAdmin: true,
    });
    expect(exchangeBody.data.user.capabilities).toContain("portalAdmin");
    // The browser never receives the raw token.
    expect(JSON.stringify(exchangeBody)).not.toContain("access-1");
    expect(JSON.stringify(exchangeBody)).not.toContain("refresh-1");
    const tokenCall = calls.find((call) => call.url.endsWith("/oauth2/token"));
    expect(String(tokenCall?.init?.body)).toContain("redirect_uri=http%3A%2F%2Flocalhost%3A5173%2Fcallback");
    expect(String(tokenCall?.init?.body)).toContain("client_secret=test-secret");

    const loginCookies = exchangeRes.cookies();
    expect(cookieValue(loginCookies, "xr_access")).toBe("access-1");
    expect(cookieValue(loginCookies, "xr_refresh")).toBeTruthy();
    expect(cookieValue(loginCookies, "xr_profile")).toBeTruthy();

    // A session restore reads the sealed profile without hitting SSO again.
    const sessionCalls = installFetch([]);
    const sessionRes = makeRes();
    await handleBrowserAuthRequest(
      makeReq({
        method: "GET",
        url: "/api/browser-auth/session",
        headers: { origin: ORIGIN, cookie: cookieHeaderFrom(loginCookies) },
      }),
      sessionRes.res,
      ENV,
    );
    expect(sessionRes.status()).toBe(200);
    expect((sessionRes.body() as { authenticated: boolean; user: { fullName: string } })).toMatchObject({
      authenticated: true,
      user: { fullName: "Nguyễn Văn A" },
    });
    expect(sessionCalls).toHaveLength(0);

    // Logout clears every auth cookie.
    const logoutRes = makeRes();
    await handleBrowserAuthRequest(
      makeReq({
        method: "POST",
        url: "/api/browser-auth/logout",
        headers: { origin: ORIGIN, "x-portal-auth": "1", cookie: cookieHeaderFrom(loginCookies) },
        body: {},
      }),
      logoutRes.res,
      ENV,
    );
    expect(logoutRes.status()).toBe(204);
    for (const name of ["xr_refresh", "xr_access", "xr_profile", "xr_guest_session", "xr_oauth_tx"]) {
      expect(logoutRes.cookies().some((line) => line.startsWith(`${name}=`) && line.includes("Max-Age=0"))).toBe(true);
    }
  });

  it("rejects an exchange with a mismatched state", async () => {
    installFetch([ssoStartRoute()]);
    const startCookies = await startLogin();
    const txCookie = cookieValue(startCookies, "xr_oauth_tx");
    installFetch([]);
    const res = makeRes();
    await handleBrowserAuthRequest(
      makeReq({
        method: "POST",
        url: "/api/browser-auth/exchange",
        headers: { origin: ORIGIN, "x-portal-auth": "1", cookie: `xr_oauth_tx=${txCookie}` },
        body: { code: "auth-code", state: "b".repeat(64) },
      }),
      res.res,
      ENV,
    );
    expect(res.status()).toBe(400);
    expect(res.body()).toMatchObject({ reason: "oauth_state_mismatch" });
  });

  it("refreshes an expired access token from the sealed refresh cookie", async () => {
    installFetch([ssoStartRoute()]);
    const startCookies = await startLogin();
    const txCookie = cookieValue(startCookies, "xr_oauth_tx");
    installFetch(ssoLoginRoutes());
    const exchangeRes = makeRes();
    await handleBrowserAuthRequest(
      makeReq({
        method: "POST",
        url: "/api/browser-auth/exchange",
        headers: { origin: ORIGIN, "x-portal-auth": "1", cookie: `xr_oauth_tx=${txCookie}` },
        body: { code: "auth-code", state: STATE },
      }),
      exchangeRes.res,
      ENV,
    );
    const refreshCookie = cookieValue(exchangeRes.cookies(), "xr_refresh");

    const calls = installFetch([
      {
        match: (url, init) => url === "https://sso.test/api/v1/oauth2/token" && String(init?.body).includes("refresh_token"),
        response: () => ({
          data: { tokens: { access_token: "access-2", refresh_token: "refresh-2", expires_in: 3600 } },
        }),
      },
      {
        match: (url) => url === "https://sso.test/api/v1/oauth2/userinfo",
        response: () => ({
          status: "success",
          data: { sub: "u-1", email: "user@nctu.edu.vn", name: "Nguyen Van A", email_verified: true },
        }),
      },
      {
        match: (url) => url === "https://portal.test/api/auth/sso/session",
        response: () => ({ success: true, data: { user: { id: "u-1", email: "user@nctu.edu.vn" }, profile: { name: "Nguyễn Văn A" } } }),
      },
    ]);
    const res = makeRes();
    await handleBrowserAuthRequest(
      makeReq({
        method: "GET",
        url: "/api/browser-auth/session",
        headers: { origin: ORIGIN, cookie: `xr_refresh=${refreshCookie}` },
      }),
      res.res,
      ENV,
    );
    expect(res.status()).toBe(200);
    expect((res.body() as { authenticated: boolean })).toMatchObject({ authenticated: true });
    expect(cookieValue(res.cookies(), "xr_access")).toBe("access-2");
    expect(cookieValue(res.cookies(), "xr_refresh")).toBeTruthy();
    expect(calls.some((call) => call.url.endsWith("/api/v1/oauth2/token"))).toBe(true);
  });

  it("proxies guest login, restores the guest session and clears SSO cookies", async () => {
    const calls = installFetch([
      {
        match: (url) => url === "https://portal.test/api/auth/login",
        response: () => ({
          success: true,
          message: "Login successful",
          data: {
            user: { id: "guest-1", email: "guest@example.com", full_name: "Guest User", user_type: "guest" },
            tokens: { access_token: "guest-token", refresh_token: "guest-token" },
          },
        }),
      },
    ]);
    const res = makeRes();
    await handleBrowserAuthRequest(
      makeReq({
        method: "POST",
        url: "/api/browser-auth/guest/login",
        headers: { origin: ORIGIN, "x-portal-auth": "1" },
        body: { email: "guest@example.com", password: "secret1", turnstileToken: "token" },
      }),
      res.res,
      ENV,
    );
    expect(res.status()).toBe(200);
    expect(res.body()).toMatchObject({
      status: "success",
      data: { user: { fullName: "Guest User", email: "guest@example.com", provider: "guest" } },
    });
    const sentBody = JSON.parse(String(calls[0]?.init?.body));
    expect(sentBody).toMatchObject({ email: "guest@example.com", password: "secret1", turnstileToken: "token" });
    const guestCookie = cookieValue(res.cookies(), "xr_guest_session");
    expect(guestCookie).toBeTruthy();
    expect(res.cookies().some((line) => line.startsWith("xr_profile=;") && line.includes("Max-Age=0"))).toBe(true);

    const sessionRes = makeRes();
    await handleBrowserAuthRequest(
      makeReq({
        method: "GET",
        url: "/api/browser-auth/session",
        headers: { origin: ORIGIN, cookie: `xr_guest_session=${guestCookie}` },
      }),
      sessionRes.res,
      ENV,
    );
    expect(sessionRes.status()).toBe(200);
    expect(sessionRes.body()).toMatchObject({
      authenticated: true,
      user: { provider: "guest", fullName: "Guest User" },
    });
  });

  it("surfaces guest backend errors with their status", async () => {
    installFetch([
      {
        match: (url) => url === "https://portal.test/api/auth/login",
        status: 401,
        response: () => ({ success: false, message: "Email hoặc mật khẩu không hợp lệ." }),
      },
    ]);
    const res = makeRes();
    await handleBrowserAuthRequest(
      makeReq({
        method: "POST",
        url: "/api/browser-auth/guest/login",
        headers: { origin: ORIGIN, "x-portal-auth": "1" },
        body: { email: "guest@example.com", password: "secret1", turnstileToken: "token" },
      }),
      res.res,
      ENV,
    );
    expect(res.status()).toBe(401);
    expect(res.body()).toMatchObject({ message: "Email hoặc mật khẩu không hợp lệ." });
  });
});
