/**
 * Keeps practice files synced with PostgreSQL (`atlas_practice_files`) per user account,
 * with IndexedDB as a fast local cache and cross-tab BroadcastChannel sync.
 *
 * PostgreSQL is the source of truth across logouts, reloads, and devices:
 * - Discrete mutations (create, rename, star, trash, restore, delete) push immediately.
 * - Continuous edits debounce briefly, serialize per file (preventing out-of-order overwrites),
 *   and flush before pagehide, tab hide, file close, and logout.
 * - Unacknowledged writes/deletes are tracked per account in localStorage so offline edits
 *   retry cleanly while remote deletes on other devices are respected (no zombie re-uploads).
 */

import { parseFile, type PracticeFile } from "./model";

const DB = "xr_atlas_practice";
const STORE = "files";
const OPEN_TIMEOUT = 3000;
const SYNC_DEBOUNCE_MS = 450;
const INITIAL_SYNC_TIMEOUT_MS = 5000;
const FLUSH_TIMEOUT_MS = 5000;
const REFRESH_MIN_GAP_MS = 4000;
const RETRY_BASE_MS = 2000;
const RETRY_MAX_MS = 30_000;
// Browsers reject keepalive fetches whose total body exceeds 64 KiB.
const KEEPALIVE_LIMIT_BYTES = 60_000;

const IMMEDIATE_ACTIONS = new Set([
  "practice_create",
  "practice_rename",
  "practice_star",
  "practice_trash",
  "practice_restore",
]);

interface PendingPut {
  file: PracticeFile;
  action?: string;
}

interface DebouncedPut extends PendingPut {
  timer: ReturnType<typeof setTimeout>;
}

let db: IDBDatabase | null = null;
let owner = "";
let syncGen = 0;
let lastSyncAt = 0;
let retryDelayMs = RETRY_BASE_MS;
let retryTimer: ReturnType<typeof setTimeout> | null = null;
let inFlightSync: Promise<boolean> | null = null;
let inFlightDelete: Promise<boolean> | null = null;
let lifecycleBound = false;

const files = new Map<string, PracticeFile>();
const debouncedPuts = new Map<string, DebouncedPut>();
const queuedPuts = new Map<string, PendingPut>();
const inFlightPuts = new Map<string, Promise<boolean>>();
const dirtyIds = new Set<string>();
const pendingDeletes = new Set<string>();

const hasWindow = typeof window !== "undefined";
const channel = hasWindow && "BroadcastChannel" in window ? new BroadcastChannel(DB) : null;

/** Called when another tab or remote sync has changed files; `id` is null when several may have. */
let onOutside: (id: string | null) => void = () => undefined;
/** Called when a file could not be written locally: it lives on in this tab only. */
let onFail: () => void = () => undefined;

const dirtyKey = (account: string): string => `xr_atlas_practice_dirty:${account}`;
const deletedKey = (account: string): string => `xr_atlas_practice_deleted:${account}`;

function readIdSet(key: string): string[] {
  try {
    if (typeof localStorage === "undefined") return [];
    const raw = localStorage.getItem(key);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === "string" && Boolean(x)) : [];
  } catch {
    return [];
  }
}

function writeIdSet(key: string, set: ReadonlySet<string>): void {
  try {
    if (typeof localStorage === "undefined") return;
    if (set.size === 0) localStorage.removeItem(key);
    else localStorage.setItem(key, JSON.stringify([...set]));
  } catch {
    /* quota / private mode */
  }
}

function persistQueues(): void {
  if (!owner) return;
  writeIdSet(dirtyKey(owner), dirtyIds);
  writeIdSet(deletedKey(owner), pendingDeletes);
}

function markDirty(id: string): void {
  pendingDeletes.delete(id);
  dirtyIds.add(id);
  persistQueues();
}

function unmarkDirty(id: string): void {
  if (dirtyIds.delete(id)) persistQueues();
}

function markDeleted(ids: readonly string[]): void {
  for (const id of ids) {
    dirtyIds.delete(id);
    pendingDeletes.add(id);
  }
  persistQueues();
}

function unmarkDeleted(ids: readonly string[]): void {
  let changed = false;
  for (const id of ids) {
    if (pendingDeletes.delete(id)) changed = true;
  }
  if (changed) persistQueues();
}

const done = <T>(r: IDBRequest<T>): Promise<T> =>
  new Promise((ok, no) => {
    r.onsuccess = () => ok(r.result);
    r.onerror = () => no(r.error);
  });

function open(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === "undefined") return Promise.resolve(null);
  return new Promise((ok) => {
    const timer = setTimeout(() => ok(null), OPEN_TIMEOUT); // a browser that never answers must not hold up the page
    const finish = (d: IDBDatabase | null): void => {
      clearTimeout(timer);
      ok(d);
    };
    try {
      const r = indexedDB.open(DB, 1);
      r.onupgradeneeded = () => r.result.createObjectStore(STORE, { keyPath: "id" }).createIndex("owner", "owner");
      r.onsuccess = () => finish(r.result);
      r.onerror = () => finish(null);
      r.onblocked = () => finish(null);
    } catch {
      finish(null);
    }
  });
}

async function readAllLocal(): Promise<void> {
  if (!db) return;
  const rows = (await done(db.transaction(STORE).objectStore(STORE).index("owner").getAll(owner))) as unknown[];
  files.clear();
  for (const row of rows) {
    const f = parseFile(row);
    if (f) files.set(f.id, f);
  }
}

function writeLocal(f: PracticeFile, broadcast = true): void {
  if (!db) return;
  try {
    const t = db.transaction(STORE, "readwrite");
    t.objectStore(STORE).put(f);
    if (broadcast) t.oncomplete = () => channel?.postMessage({ owner, id: f.id });
    t.onerror = t.onabort = () => onFail();
  } catch {
    onFail();
  }
}

function deleteLocal(ids: readonly string[], broadcast = true): void {
  if (!db || !ids.length) return;
  try {
    const t = db.transaction(STORE, "readwrite");
    const s = t.objectStore(STORE);
    for (const id of ids) s.delete(id);
    if (broadcast) t.oncomplete = () => channel?.postMessage({ owner, id: null });
    t.onerror = t.onabort = () => onFail();
  } catch {
    onFail();
  }
}

function byteLength(text: string): number {
  if (typeof TextEncoder !== "undefined") return new TextEncoder().encode(text).byteLength;
  return text.length * 2;
}

function scheduleRetry(): void {
  if (retryTimer || !owner) return;
  if (!dirtyIds.size && !pendingDeletes.size) return;
  const gen = syncGen;
  const delay = retryDelayMs;
  retryDelayMs = Math.min(retryDelayMs * 2, RETRY_MAX_MS);
  retryTimer = setTimeout(() => {
    retryTimer = null;
    if (gen !== syncGen) return;
    void flushPending();
  }, delay);
}

function resetRetryBackoff(): void {
  retryDelayMs = RETRY_BASE_MS;
  if (retryTimer) {
    clearTimeout(retryTimer);
    retryTimer = null;
  }
}

async function sendPut(entry: PendingPut, keepalive: boolean): Promise<boolean> {
  const body = JSON.stringify({ file: entry.file, ...(entry.action ? { action: entry.action } : {}) });
  const useKeepalive = keepalive && byteLength(body) <= KEEPALIVE_LIMIT_BYTES;
  try {
    const res = await fetch("/api/atlas/practice", {
      method: "PUT",
      credentials: "same-origin",
      headers: { "Content-Type": "application/json" },
      body,
      ...(useKeepalive ? { keepalive: true } : {}),
    });
    if (!res.ok) {
      console.warn(`[practiceStore] PUT /api/atlas/practice failed (${res.status}) for ${entry.file.id}`);
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

function runPutLoop(id: string, keepalive = false): Promise<boolean> {
  const existing = inFlightPuts.get(id);
  if (existing) return existing;
  const gen = syncGen;
  const task = (async (): Promise<boolean> => {
    let allOk = true;
    while (queuedPuts.has(id) && gen === syncGen) {
      const next = queuedPuts.get(id)!;
      queuedPuts.delete(id);
      const ok = await sendPut(next, keepalive);
      if (gen !== syncGen) return false;
      if (!ok) {
        allOk = false;
        if (!queuedPuts.has(id) && !debouncedPuts.has(id) && !pendingDeletes.has(id)) {
          queuedPuts.set(id, next);
        }
        scheduleRetry();
        break;
      }
      resetRetryBackoff();
    }
    if (allOk && gen === syncGen && !queuedPuts.has(id) && !debouncedPuts.has(id)) {
      unmarkDirty(id);
    }
    return allOk;
  })();
  inFlightPuts.set(id, task);
  void task.finally(() => {
    if (inFlightPuts.get(id) === task) inFlightPuts.delete(id);
    if (gen === syncGen && queuedPuts.has(id) && !retryTimer) {
      void runPutLoop(id, false);
    }
  });
  return task;
}

async function sendDeletes(keepalive = false): Promise<boolean> {
  if (!pendingDeletes.size) return true;
  if (inFlightDelete) return inFlightDelete;
  const gen = syncGen;
  const task = (async (): Promise<boolean> => {
    while (pendingDeletes.size && gen === syncGen) {
      const ids = [...pendingDeletes];
      // Wait for any in-flight PUT for these ids so an older PUT cannot recreate a deleted row.
      const blockers = ids
        .map((id) => inFlightPuts.get(id))
        .filter((p): p is Promise<boolean> => Boolean(p));
      if (blockers.length) await Promise.allSettled(blockers);
      if (gen !== syncGen) return false;

      const batch = ids.filter((id) => pendingDeletes.has(id));
      if (!batch.length) break;

      const body = JSON.stringify({ ids: batch });
      const useKeepalive = keepalive && byteLength(body) <= KEEPALIVE_LIMIT_BYTES;
      try {
        const res = await fetch("/api/atlas/practice", {
          method: "DELETE",
          credentials: "same-origin",
          headers: { "Content-Type": "application/json" },
          body,
          ...(useKeepalive ? { keepalive: true } : {}),
        });
        if (gen !== syncGen) return false;
        if (!res.ok) {
          console.warn(`[practiceStore] DELETE /api/atlas/practice failed (${res.status})`);
          scheduleRetry();
          return false;
        }
        unmarkDeleted(batch);
        resetRetryBackoff();
      } catch {
        scheduleRetry();
        return false;
      }
    }
    return true;
  })();
  inFlightDelete = task;
  void task.finally(() => {
    if (inFlightDelete === task) inFlightDelete = null;
  });
  return task;
}

function enqueueAllPending(): void {
  for (const [id, entry] of debouncedPuts) {
    clearTimeout(entry.timer);
    debouncedPuts.delete(id);
    queuedPuts.set(id, { file: entry.file, action: entry.action });
  }
  for (const id of dirtyIds) {
    if (queuedPuts.has(id) || inFlightPuts.has(id) || pendingDeletes.has(id)) continue;
    const f = files.get(id);
    if (f) queuedPuts.set(id, { file: structuredClone(f) });
    else unmarkDirty(id);
  }
}

async function flushPending(opts?: { keepalive?: boolean; timeoutMs?: number }): Promise<boolean> {
  const keepalive = opts?.keepalive === true;
  const timeoutMs = opts?.timeoutMs ?? FLUSH_TIMEOUT_MS;
  enqueueAllPending();

  const jobs: Promise<boolean>[] = [];
  for (const id of [...queuedPuts.keys()]) jobs.push(runPutLoop(id, keepalive));
  for (const p of inFlightPuts.values()) {
    if (!jobs.includes(p)) jobs.push(p);
  }
  if (pendingDeletes.size || inFlightDelete) jobs.push(sendDeletes(keepalive));

  if (!jobs.length) return true;
  const all = Promise.all(jobs).then((results) => results.every(Boolean));
  if (keepalive || timeoutMs <= 0) return all;
  let timer: ReturnType<typeof setTimeout> | null = null;
  return Promise.race([
    all.finally(() => {
      if (timer) clearTimeout(timer);
    }),
    new Promise<boolean>((resolve) => {
      timer = setTimeout(() => resolve(false), timeoutMs);
    }),
  ]);
}

function filesDiffer(a: PracticeFile, b: PracticeFile): boolean {
  return JSON.stringify(a) !== JSON.stringify(b);
}

async function syncFromDb(): Promise<boolean> {
  if (!owner) return false;
  if (inFlightSync) return inFlightSync;
  const gen = syncGen;
  const task = (async (): Promise<boolean> => {
    // Push any unsynced local writes/deletes first so DB reflects them before we pull.
    await flushPending({ timeoutMs: INITIAL_SYNC_TIMEOUT_MS });
    if (gen !== syncGen) return false;

    try {
      const res = await fetch("/api/atlas/practice", { credentials: "same-origin", cache: "no-store" });
      if (gen !== syncGen || !res.ok) return false;
      const data = (await res.json()) as { files?: unknown[] };
      if (gen !== syncGen || !Array.isArray(data.files)) return false;

      lastSyncAt = Date.now();
      let changed = false;
      const remoteMap = new Map<string, PracticeFile>();
      for (const raw of data.files) {
        const rf = parseFile(raw);
        if (rf) remoteMap.set(rf.id, rf);
      }

      // Apply authoritative remote rows (skip only items with unsynced local mutations).
      for (const [id, rf] of remoteMap) {
        if (pendingDeletes.has(id)) continue;
        const hasPendingLocal = dirtyIds.has(id) || debouncedPuts.has(id) || queuedPuts.has(id) || inFlightPuts.has(id);
        const local = files.get(id);
        if (hasPendingLocal && local) continue;
        if (!local || filesDiffer(local, rf)) {
          files.set(id, rf);
          writeLocal(rf, false);
          changed = true;
        }
      }

      // Remove locally cached files that no longer exist in PostgreSQL (deleted on another device/session).
      const removedIds: string[] = [];
      for (const id of [...files.keys()]) {
        if (remoteMap.has(id)) continue;
        if (dirtyIds.has(id) || debouncedPuts.has(id) || queuedPuts.has(id) || inFlightPuts.has(id)) continue;
        files.delete(id);
        removedIds.push(id);
        changed = true;
      }
      if (removedIds.length) deleteLocal(removedIds, false);

      return changed;
    } catch {
      /* offline fallback */
      return false;
    }
  })();

  inFlightSync = task;
  void task.finally(() => {
    if (inFlightSync === task) inFlightSync = null;
  });
  return task;
}

function bindLifecycle(): void {
  if (lifecycleBound || !hasWindow) return;
  lifecycleBound = true;

  channel?.addEventListener("message", (e: MessageEvent<{ owner: string; id: string | null }>) => {
    if (e.data?.owner !== owner) return;
    void readAllLocal().then(() => onOutside(e.data.id), () => undefined);
  });

  window.addEventListener("online", () => {
    void practiceStore.refresh({ force: true });
  });

  window.addEventListener("focus", () => {
    void practiceStore.refresh();
  });

  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") {
      void practiceStore.refresh();
    } else if (document.visibilityState === "hidden") {
      void practiceStore.flush({ keepalive: true });
    }
  });

  window.addEventListener("pagehide", () => {
    void practiceStore.flush({ keepalive: true });
  });
}

function resetState(nextOwner: string): void {
  syncGen++;
  owner = nextOwner;
  lastSyncAt = 0;
  inFlightSync = null;
  inFlightDelete = null;
  resetRetryBackoff();
  for (const entry of debouncedPuts.values()) clearTimeout(entry.timer);
  debouncedPuts.clear();
  queuedPuts.clear();
  inFlightPuts.clear();
  files.clear();
  dirtyIds.clear();
  pendingDeletes.clear();
  if (nextOwner) {
    for (const id of readIdSet(dirtyKey(nextOwner))) dirtyIds.add(id);
    for (const id of readIdSet(deletedKey(nextOwner))) pendingDeletes.add(id);
  }
}

export const practiceStore = {
  /**
   * Load practice files for this account: read local IndexedDB cache, then await
   * PostgreSQL sync (bounded by timeout) so fresh logins and cross-device sessions
   * see up-to-date data before the UI renders.
   */
  async load(account: string): Promise<void> {
    resetState(account);
    bindLifecycle();
    db = await open();
    await readAllLocal().catch((e: unknown) => console.error("practice files", e));

    let timedOut = false;
    const syncPromise = syncFromDb().then((changed) => {
      if (changed && timedOut) onOutside(null);
      return changed;
    });
    let timer: ReturnType<typeof setTimeout> | null = null;
    await Promise.race([
      syncPromise.finally(() => {
        if (timer) clearTimeout(timer);
      }),
      new Promise<void>((resolve) => {
        timer = setTimeout(() => {
          timedOut = true;
          resolve();
        }, INITIAL_SYNC_TIMEOUT_MS);
      }),
    ]);
  },

  listen(outside: typeof onOutside, fail: typeof onFail): void {
    onOutside = outside;
    onFail = fail;
  },

  get owner(): string {
    return owner;
  },
  /** False when files last only as long as the tab. */
  get lasting(): boolean {
    return db !== null;
  },
  all: (): PracticeFile[] => [...files.values()],
  get: (id: string | null | undefined): PracticeFile | undefined => (id ? files.get(id) : undefined),

  /** Count this copy as the file, without writing it. */
  adopt(f: PracticeFile): void {
    files.set(f.id, f);
  },

  put(f: PracticeFile, action?: string): void {
    files.set(f.id, f);
    writeLocal(f, true);
    markDirty(f.id);

    const prev = debouncedPuts.get(f.id);
    if (prev) {
      clearTimeout(prev.timer);
      debouncedPuts.delete(f.id);
    }

    const snapshot = structuredClone(f);
    if (action && IMMEDIATE_ACTIONS.has(action)) {
      queuedPuts.set(f.id, { file: snapshot, action });
      void runPutLoop(f.id);
      return;
    }

    const timer = setTimeout(() => {
      const current = debouncedPuts.get(f.id);
      if (!current || current.timer !== timer) return;
      debouncedPuts.delete(f.id);
      queuedPuts.set(f.id, { file: current.file, action: current.action });
      void runPutLoop(f.id);
    }, SYNC_DEBOUNCE_MS);
    debouncedPuts.set(f.id, { file: snapshot, action, timer });
  },

  remove(ids: readonly string[]): void {
    if (!ids.length) return;
    for (const id of ids) {
      files.delete(id);
      const prev = debouncedPuts.get(id);
      if (prev) {
        clearTimeout(prev.timer);
        debouncedPuts.delete(id);
      }
      queuedPuts.delete(id);
    }
    markDeleted(ids);
    deleteLocal(ids, true);
    void sendDeletes(false);
  },

  /** Flush all debounced/pending writes and deletes to PostgreSQL immediately. */
  flush(opts?: { keepalive?: boolean; timeoutMs?: number }): Promise<boolean> {
    return flushPending(opts);
  },

  /** Pull the latest state from PostgreSQL and notify listeners if anything changed. */
  async refresh(opts?: { force?: boolean }): Promise<boolean> {
    if (!owner) return false;
    if (!opts?.force && Date.now() - lastSyncAt < REFRESH_MIN_GAP_MS) return false;
    const changed = await syncFromDb();
    if (changed) onOutside(null);
    return changed;
  },
};
