import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { IncomingMessage, ServerResponse } from "node:http";
import { handleBrowserAuthRequest, resolveAuthenticatedUser, type AuthEnv } from "../../server/auth";
import { newFile, type PracticeFile } from "../../src/features/atlas/practice/model";
import { practiceStore } from "../../src/features/atlas/practice/store";

const NOW = Date.UTC(2026, 11, 26, 16, 0, 0);

function makeFile(owner: string, name: string, over: Partial<PracticeFile> = {}): PracticeFile {
  return { ...newFile(owner, name, "bp3d43-lite", "Trang 1", NOW), ...over };
}

function makeMemoryStorage(): Storage {
  const data = new Map<string, string>();
  return {
    get length() {
      return data.size;
    },
    clear: () => data.clear(),
    getItem: (key: string) => data.get(key) ?? null,
    key: (index: number) => [...data.keys()][index] ?? null,
    removeItem: (key: string) => {
      data.delete(key);
    },
    setItem: (key: string, value: string) => {
      data.set(key, String(value));
    },
  };
}

interface MockServer {
  rows: Map<string, Map<string, PracticeFile>>;
  currentUser: string;
  failNextPut: number;
  failNextDelete: number;
  requests: Array<{ method: string; url: string; body?: unknown; keepalive?: boolean }>;
  putGate: { promise: Promise<void>; release: () => void } | null;
}

function installPracticeServer(initialUser = "user-a"): MockServer {
  const server: MockServer = {
    rows: new Map(),
    currentUser: initialUser,
    failNextPut: 0,
    failNextDelete: 0,
    requests: [],
    putGate: null,
  };

  const bucket = (userId: string): Map<string, PracticeFile> => {
    let m = server.rows.get(userId);
    if (!m) {
      m = new Map();
      server.rows.set(userId, m);
    }
    return m;
  };

  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
    const method = (init?.method ?? "GET").toUpperCase();
    const body = typeof init?.body === "string" && init.body ? JSON.parse(init.body) : undefined;
    server.requests.push({ method, url, body, keepalive: init?.keepalive });

    if (url.startsWith("/api/atlas/practice")) {
      const userRows = bucket(server.currentUser);
      if (method === "GET") {
        return new Response(JSON.stringify({ files: [...userRows.values()].map((f) => structuredClone(f)) }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }
      if (method === "PUT" || method === "POST") {
        if (server.putGate) {
          const gate = server.putGate;
          server.putGate = null;
          await gate.promise;
        }
        if (server.failNextPut > 0) {
          server.failNextPut--;
          return new Response(JSON.stringify({ message: "Database temporarily unavailable" }), { status: 503 });
        }
        const file = body?.file as PracticeFile;
        userRows.set(file.id, structuredClone({ ...file, owner: server.currentUser }));
        return new Response(JSON.stringify({ ok: true, id: file.id }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }
      if (method === "DELETE") {
        if (server.failNextDelete > 0) {
          server.failNextDelete--;
          return new Response(JSON.stringify({ message: "Database temporarily unavailable" }), { status: 503 });
        }
        const ids = Array.isArray(body?.ids) ? (body.ids as string[]) : [];
        for (const id of ids) userRows.delete(id);
        return new Response(JSON.stringify({ ok: true, deleted: ids.length }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }
    }
    return new Response(JSON.stringify({ message: `unexpected ${method} ${url}` }), { status: 404 });
  }) as typeof fetch;

  return server;
}

const originalFetch = globalThis.fetch;
const originalStorage = globalThis.localStorage;

beforeEach(() => {
  Object.defineProperty(globalThis, "localStorage", {
    value: makeMemoryStorage(),
    configurable: true,
    writable: true,
  });
});

afterEach(async () => {
  globalThis.fetch = originalFetch;
  Object.defineProperty(globalThis, "localStorage", {
    value: originalStorage,
    configurable: true,
    writable: true,
  });
  vi.restoreAllMocks();
});

describe("practiceStore PostgreSQL sync", () => {
  it("loads existing files from PostgreSQL before returning (cross-device / fresh login)", async () => {
    const server = installPracticeServer("user-a");
    const remote = makeFile("user-a", "Bộ xương", { starred: true });
    server.rows.set("user-a", new Map([[remote.id, remote]]));

    await practiceStore.load("user-a");

    expect(practiceStore.all().map((f) => [f.id, f.name, f.starred])).toEqual([[remote.id, "Bộ xương", true]]);
  });

  it("pushes discrete mutations immediately and flushes debounced edits before logout", async () => {
    const server = installPracticeServer("user-a");
    await practiceStore.load("user-a");

    // Create pushes immediately without waiting for debounce.
    const f = makeFile("user-a", "Bản thực hành mới");
    practiceStore.put(f, "practice_create");
    await practiceStore.flush();
    expect(server.rows.get("user-a")?.get(f.id)?.name).toBe("Bản thực hành mới");

    // Continuous edit (debounced) + thumbnail update flushed right before logout.
    f.thumb = "data:image/webp;base64,AAAA";
    f.edited = NOW + 5000;
    practiceStore.put(f);
    expect(server.rows.get("user-a")?.get(f.id)?.thumb).toBe("");

    await practiceStore.flush();
    expect(server.rows.get("user-a")?.get(f.id)?.thumb).toBe("data:image/webp;base64,AAAA");

    // Simulate logout -> another user logs in -> original user logs back in.
    server.currentUser = "user-b";
    await practiceStore.load("user-b");
    expect(practiceStore.all()).toEqual([]);

    server.currentUser = "user-a";
    await practiceStore.load("user-a");
    expect(practiceStore.get(f.id)?.name).toBe("Bản thực hành mới");
    expect(practiceStore.get(f.id)?.thumb).toBe("data:image/webp;base64,AAAA");
  });

  it("syncs star, trash, and viewed updates even when edited timestamp is unchanged", async () => {
    const server = installPracticeServer("user-a");
    const f = makeFile("user-a", "Tim", { starred: false, trashed: null, edited: NOW });
    server.rows.set("user-a", new Map([[f.id, structuredClone(f)]]));

    await practiceStore.load("user-a");
    expect(practiceStore.get(f.id)?.starred).toBe(false);
    expect(practiceStore.get(f.id)?.trashed).toBeNull();

    // Another device stars and then trashes the file without changing `edited`.
    const remoteRow = server.rows.get("user-a")!.get(f.id)!;
    remoteRow.starred = true;
    remoteRow.trashed = NOW + 60_000;

    const changed = await practiceStore.refresh({ force: true });
    expect(changed).toBe(true);
    expect(practiceStore.get(f.id)?.starred).toBe(true);
    expect(practiceStore.get(f.id)?.trashed).toBe(NOW + 60_000);
  });

  it("removes locally cached files deleted on another device without resurrecting them", async () => {
    const server = installPracticeServer("user-a");
    const f = makeFile("user-a", "File sẽ xóa");
    server.rows.set("user-a", new Map([[f.id, structuredClone(f)]]));

    await practiceStore.load("user-a");
    expect(practiceStore.get(f.id)).toBeDefined();

    // Another device permanently deletes the file in PostgreSQL.
    server.rows.get("user-a")!.delete(f.id);
    const putCountBefore = server.requests.filter((r) => r.method === "PUT").length;

    const changed = await practiceStore.refresh({ force: true });
    expect(changed).toBe(true);
    expect(practiceStore.get(f.id)).toBeUndefined();
    expect(server.rows.get("user-a")!.has(f.id)).toBe(false);
    expect(server.requests.filter((r) => r.method === "PUT").length).toBe(putCountBefore);
  });

  it("retains offline writes in dirty queue and syncs them to PostgreSQL on recovery", async () => {
    const server = installPracticeServer("user-a");
    await practiceStore.load("user-a");

    server.failNextPut = 1;
    const f = makeFile("user-a", "Tạo lúc mất mạng");
    practiceStore.put(f, "practice_create");
    const okFirst = await practiceStore.flush();
    expect(okFirst).toBe(false);
    expect(server.rows.get("user-a")?.has(f.id)).toBeFalsy();

    // Connection recovers: refresh flushes dirty files before pulling from DB.
    await practiceStore.refresh({ force: true });
    expect(server.rows.get("user-a")?.get(f.id)?.name).toBe("Tạo lúc mất mạng");
    expect(practiceStore.get(f.id)?.name).toBe("Tạo lúc mất mạng");
  });

  it("never sets keepalive on payloads larger than 60 KB", async () => {
    const server = installPracticeServer("user-a");
    await practiceStore.load("user-a");

    const bigThumb = `data:image/webp;base64,${"A".repeat(70_000)}`;
    const f = makeFile("user-a", "File lớn", { thumb: bigThumb });
    practiceStore.put(f);
    await practiceStore.flush({ keepalive: true });

    const putReq = server.requests.find((r) => r.method === "PUT");
    expect(putReq).toBeDefined();
    expect(putReq?.keepalive).toBeUndefined();
    expect(server.rows.get("user-a")?.get(f.id)?.thumb.length).toBe(bigThumb.length);
  });

  it("waits for an in-flight PUT before sending DELETE so a deleted file is never resurrected", async () => {
    const server = installPracticeServer("user-a");
    await practiceStore.load("user-a");

    let releasePut!: () => void;
    server.putGate = {
      promise: new Promise<void>((resolve) => {
        releasePut = resolve;
      }),
      release: () => releasePut(),
    };

    const f = makeFile("user-a", "Xóa ngay sau khi tạo");
    practiceStore.put(f, "practice_create");
    // Delete while the initial PUT is still in flight.
    practiceStore.remove([f.id]);

    // Release the in-flight PUT and flush everything.
    releasePut();
    await practiceStore.flush();

    expect(server.rows.get("user-a")?.has(f.id)).toBe(false);
    const methods = server.requests.filter((r) => r.method === "PUT" || r.method === "DELETE").map((r) => r.method);
    expect(methods).toEqual(["PUT", "DELETE"]);
  });
});

describe("resolveAuthenticatedUser transparent SSO refresh", () => {
  const ORIGIN = "http://localhost:5173";
  const STATE = "b".repeat(64);
  const ENV: AuthEnv = {
    ssoEndpoint: "https://sso.test",
    clientId: "test-client",
    clientSecret: "test-secret",
    scope: "openid profile email",
    cookieKey: "k".repeat(32),
    mydncApiUrl: "https://portal.test/api",
  };

  function makeReq(options: { method?: string; url?: string; headers?: Record<string, string>; body?: unknown }): IncomingMessage {
    return {
      method: options.method ?? "GET",
      url: options.url ?? "/api/atlas/practice",
      headers: { host: "localhost:5173", ...(options.headers ?? {}) },
      body: options.body,
      socket: {},
    } as unknown as IncomingMessage;
  }

  function makeRes() {
    let statusCode = 200;
    let payload = "";
    const headers = new Map<string, string | string[]>();
    const res = {
      get statusCode() {
        return statusCode;
      },
      set statusCode(v: number) {
        statusCode = v;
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
      cookies: () => {
        const raw = headers.get("set-cookie");
        return Array.isArray(raw) ? raw.map(String) : raw ? [String(raw)] : [];
      },
    };
  }

  function cookieHeader(setCookies: string[], onlyNames?: string[]): string {
    return setCookies
      .map((line) => line.split(";")[0] ?? "")
      .filter((pair) => {
        const [name = "", val = ""] = pair.split("=");
        if (!val) return false;
        return !onlyNames || onlyNames.includes(name);
      })
      .join("; ");
  }

  it("refreshes expired xr_profile cookie using xr_refresh for /api/atlas/* calls", async () => {
    globalThis.fetch = (async (input: RequestInfo | URL) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
      if (url.includes("/auth/social/google")) {
        return new Response(
          JSON.stringify({
            data: {
              state: STATE,
              authorization_url: `https://accounts.google.com/o/oauth2/v2/auth?state=${STATE}`,
            },
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      if (url.includes("/oauth2/token")) {
        return new Response(
          JSON.stringify({ access_token: "fresh-access", refresh_token: "fresh-refresh", expires_in: 3600 }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      if (url.includes("/oauth2/userinfo")) {
        return new Response(
          JSON.stringify({
            sub: "sso-user-42",
            email: "student@nctu.edu.vn",
            name: "Sinh Vien",
            email_verified: true,
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      return new Response(JSON.stringify({}), { status: 404 });
    }) as typeof fetch;

    // Step 1: start + exchange to obtain real sealed cookies including xr_refresh.
    const startRes = makeRes();
    await handleBrowserAuthRequest(
      makeReq({ method: "POST", url: "/api/browser-auth/google/start", headers: { origin: ORIGIN, "x-portal-auth": "1" } }),
      startRes.res,
      ENV,
    );
    const exchangeRes = makeRes();
    await handleBrowserAuthRequest(
      makeReq({
        method: "POST",
        url: "/api/browser-auth/exchange",
        headers: { origin: ORIGIN, "x-portal-auth": "1", cookie: cookieHeader(startRes.cookies()) },
        body: { code: "auth-code", state: STATE },
      }),
      exchangeRes.res,
      ENV,
    );
    expect(exchangeRes.status()).toBe(200);

    // Step 2: simulate xr_profile expiring after 1 hour (only xr_refresh remains in browser cookie jar).
    const onlyRefresh = cookieHeader(exchangeRes.cookies(), ["xr_refresh"]);
    expect(onlyRefresh).toContain("xr_refresh=");

    const apiRes = makeRes();
    const user = await resolveAuthenticatedUser(
      makeReq({ method: "PUT", url: "/api/atlas/practice", headers: { origin: ORIGIN, cookie: onlyRefresh } }),
      apiRes.res,
      ENV,
    );

    expect(user?.id).toBe("sso-user-42");
    expect(apiRes.cookies().some((c) => c.startsWith("xr_profile="))).toBe(true);
  });
});
