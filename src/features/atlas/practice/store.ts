/** Keeps practice files in this browser (IndexedDB), and tells the other tabs when one changes. */

import { parseFile, type PracticeFile } from "./model";

const DB = "xr_atlas_practice";
const STORE = "files";
const OPEN_TIMEOUT = 3000;

let db: IDBDatabase | null = null;
let owner = "";
const files = new Map<string, PracticeFile>();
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

async function readAll(): Promise<void> {
  if (!db) return;
  const rows = (await done(db.transaction(STORE).objectStore(STORE).index("owner").getAll(owner))) as unknown[];
  files.clear();
  for (const row of rows) {
    const f = parseFile(row);
    if (f) files.set(f.id, f);
  }
}

export const practiceStore = {
  /** Read the files of this account. The page works on without them when the browser keeps nothing. */
  async load(account: string): Promise<void> {
    owner = account;
    db = await open();
    await readAll().catch((e: unknown) => console.error("practice files", e));
    channel?.addEventListener("message", (e: MessageEvent<{ owner: string; id: string | null }>) => {
      if (e.data?.owner !== owner) return;
      void readAll().then(() => onOutside(e.data.id), () => undefined);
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

  put(f: PracticeFile): void {
    files.set(f.id, f);
    if (!db) return;
    try {
      const t = db.transaction(STORE, "readwrite");
      t.objectStore(STORE).put(f);
      t.oncomplete = () => channel?.postMessage({ owner, id: f.id });
      t.onerror = t.onabort = () => onFail();
    } catch {
      onFail();
    }
  },

  remove(ids: readonly string[]): void {
    for (const id of ids) files.delete(id);
    if (!db) return;
    try {
      const t = db.transaction(STORE, "readwrite");
      for (const id of ids) t.objectStore(STORE).delete(id);
      t.oncomplete = () => channel?.postMessage({ owner, id: null });
      t.onerror = t.onabort = () => onFail();
    } catch {
      onFail();
    }
  },
};
