/**
 * Keeps practice files synced with PostgreSQL (`atlas_practice_files`) per user account,
 * with IndexedDB as a fast local cache and cross-tab BroadcastChannel sync.
 */

import { parseFile, type PracticeFile } from "./model";

const DB = "xr_atlas_practice";
const STORE = "files";
const OPEN_TIMEOUT = 3000;
const SYNC_DEBOUNCE_MS = 450;

let db: IDBDatabase | null = null;
let owner = "";
const files = new Map<string, PracticeFile>();
const pendingPutTimers = new Map<string, number>();
const channel = "BroadcastChannel" in window ? new BroadcastChannel(DB) : null;

/** Called when another tab has changed files; `id` is null when several may have. */
let onOutside: (id: string | null) => void = () => undefined;
/** Called when a file could not be written: it lives on in this tab only. */
let onFail: () => void = () => undefined;

const done = <T>(r: IDBRequest<T>): Promise<T> =>
  new Promise((ok, no) => {
    r.onsuccess = () => ok(r.result);
    r.onerror = () => no(r.error);
  });

function open(): Promise<IDBDatabase | null> {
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

async function pushToDb(f: PracticeFile, action?: string): Promise<void> {
  try {
    await fetch("/api/atlas/practice", {
      method: "PUT",
      credentials: "same-origin",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ file: f, ...(action ? { action } : {}) }),
      keepalive: true,
    });
  } catch {
    /* offline: local IndexedDB copy remains intact */
  }
}

async function syncFromDb(): Promise<boolean> {
  try {
    const res = await fetch("/api/atlas/practice", { credentials: "same-origin", cache: "no-store" });
    if (!res.ok) return false;
    const data = (await res.json()) as { files?: unknown[] };
    if (!Array.isArray(data.files)) return false;
    let changed = false;
    const remoteIds = new Set<string>();
    for (const raw of data.files) {
      const rf = parseFile(raw);
      if (!rf) continue;
      remoteIds.add(rf.id);
      const local = files.get(rf.id);
      if (!local || rf.edited > local.edited) {
        files.set(rf.id, rf);
        writeLocal(rf, false);
        changed = true;
      }
    }
    // Upload any local-only files created before DB sync was enabled
    for (const [id, lf] of files) {
      if (!remoteIds.has(id)) void pushToDb(lf, "practice_create");
    }
    return changed;
  } catch {
    /* offline fallback */
    return false;
  }
}

export const practiceStore = {
  /** Read the files of this account (IndexedDB cache immediately, PostgreSQL sync in background). */
  async load(account: string): Promise<void> {
    owner = account;
    db = await open();
    await readAllLocal().catch((e: unknown) => console.error("practice files", e));
    void syncFromDb().then((changed) => {
      if (changed) onOutside(null);
    });
    channel?.addEventListener("message", (e: MessageEvent<{ owner: string; id: string | null }>) => {
      if (e.data?.owner !== owner) return;
      void readAllLocal().then(() => onOutside(e.data.id), () => undefined);
    });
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
    const prev = pendingPutTimers.get(f.id);
    if (prev) clearTimeout(prev);
    if (action === "practice_create") {
      pendingPutTimers.delete(f.id);
      void pushToDb(f, action);
    } else {
      const snapshot = structuredClone(f);
      pendingPutTimers.set(
        f.id,
        window.setTimeout(() => {
          pendingPutTimers.delete(f.id);
          void pushToDb(snapshot, action);
        }, SYNC_DEBOUNCE_MS),
      );
    }
  },

  remove(ids: readonly string[]): void {
    for (const id of ids) {
      files.delete(id);
      const t = pendingPutTimers.get(id);
      if (t) {
        clearTimeout(t);
        pendingPutTimers.delete(id);
      }
    }
    if (db) {
      try {
        const t = db.transaction(STORE, "readwrite");
        for (const id of ids) t.objectStore(STORE).delete(id);
        t.oncomplete = () => channel?.postMessage({ owner, id: null });
        t.onerror = t.onabort = () => onFail();
      } catch {
        onFail();
      }
    }
    void fetch("/api/atlas/practice", {
      method: "DELETE",
      credentials: "same-origin",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ids }),
    }).catch(() => undefined);
  },
};
