import { Pool, type QueryResult, type QueryResultRow } from "pg";

let pool: Pool | null = null;
let poolUrl = "";
let schemaPromise: Promise<void> | null = null;

export function resolveDatabaseUrl(env: Record<string, string | undefined> = process.env): string {
  return (env.DATABASE_URL ?? process.env.DATABASE_URL ?? "").trim();
}

export function getPool(databaseUrl?: string): Pool | null {
  const url = (databaseUrl ?? resolveDatabaseUrl()).trim();
  if (!url) return null;
  if (pool && poolUrl === url) return pool;
  if (pool) {
    void pool.end().catch(() => undefined);
    pool = null;
    schemaPromise = null;
  }
  poolUrl = url;
  pool = new Pool({
    connectionString: url,
    max: 10,
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 6_000,
  });
  pool.on("error", (err) => {
    console.error("[db] unexpected pool error:", err.message);
  });
  return pool;
}

const SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS atlas_comments (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  context_key TEXT NOT NULL,
  author_name TEXT NOT NULL,
  author_avatar TEXT,
  text TEXT NOT NULL,
  subject TEXT,
  concept_id TEXT,
  pin_json JSONB,
  resolved BOOLEAN NOT NULL DEFAULT FALSE,
  created_at BIGINT NOT NULL,
  updated_at BIGINT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_atlas_comments_user_ctx
  ON atlas_comments (user_id, context_key, created_at);

CREATE TABLE IF NOT EXISTS atlas_comment_replies (
  id TEXT PRIMARY KEY,
  comment_id TEXT NOT NULL REFERENCES atlas_comments(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL,
  author_name TEXT NOT NULL,
  author_avatar TEXT,
  text TEXT NOT NULL,
  created_at BIGINT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_atlas_comment_replies_comment
  ON atlas_comment_replies (comment_id, created_at);

CREATE TABLE IF NOT EXISTS atlas_comment_reactions (
  comment_id TEXT NOT NULL REFERENCES atlas_comments(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL,
  user_name TEXT NOT NULL,
  user_avatar TEXT,
  emoji TEXT NOT NULL,
  created_at BIGINT NOT NULL,
  PRIMARY KEY (comment_id, user_id)
);
CREATE INDEX IF NOT EXISTS idx_atlas_comment_reactions_comment
  ON atlas_comment_reactions (comment_id, created_at);

CREATE TABLE IF NOT EXISTS atlas_comment_attachments (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  comment_id TEXT REFERENCES atlas_comments(id) ON DELETE CASCADE,
  position INTEGER NOT NULL DEFAULT 0,
  name TEXT NOT NULL,
  mime TEXT NOT NULL,
  size BIGINT NOT NULL,
  width INTEGER,
  height INTEGER,
  storage_key TEXT NOT NULL,
  created_at BIGINT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_atlas_comment_attachments_comment
  ON atlas_comment_attachments (comment_id, position);
CREATE INDEX IF NOT EXISTS idx_atlas_comment_attachments_user
  ON atlas_comment_attachments (user_id, created_at);

CREATE TABLE IF NOT EXISTS atlas_practice_files (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  name TEXT NOT NULL,
  source TEXT NOT NULL,
  starred BOOLEAN NOT NULL DEFAULT FALSE,
  trashed BIGINT,
  payload JSONB NOT NULL,
  created_at BIGINT NOT NULL,
  edited_at BIGINT NOT NULL,
  viewed_at BIGINT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_atlas_practice_files_user
  ON atlas_practice_files (user_id, edited_at DESC);

CREATE TABLE IF NOT EXISTS atlas_login_logs (
  id BIGSERIAL PRIMARY KEY,
  user_id TEXT NOT NULL,
  email TEXT,
  full_name TEXT,
  provider TEXT NOT NULL,
  event TEXT NOT NULL,
  ip_address TEXT,
  user_agent TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_atlas_login_logs_user
  ON atlas_login_logs (user_id, created_at DESC);

CREATE TABLE IF NOT EXISTS atlas_action_logs (
  id BIGSERIAL PRIMARY KEY,
  user_id TEXT NOT NULL,
  email TEXT,
  action TEXT NOT NULL,
  target_type TEXT,
  target_id TEXT,
  detail JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_atlas_action_logs_user
  ON atlas_action_logs (user_id, created_at DESC);
`;

export async function ensureSchema(databaseUrl?: string): Promise<Pool | null> {
  const p = getPool(databaseUrl);
  if (!p) return null;
  if (!schemaPromise) {
    schemaPromise = p.query(SCHEMA_SQL).then(
      () => undefined,
      (err) => {
        schemaPromise = null;
        throw err;
      },
    );
  }
  await schemaPromise;
  return p;
}

export async function dbQuery<T extends QueryResultRow = QueryResultRow>(
  sql: string,
  params: unknown[] = [],
  databaseUrl?: string,
): Promise<QueryResult<T> | null> {
  const p = await ensureSchema(databaseUrl);
  if (!p) return null;
  return p.query<T>(sql, params);
}

export interface LoginLogEntry {
  userId: string;
  email?: string;
  fullName?: string;
  provider: string;
  event: "login_sso" | "login_guest" | "register_guest" | "logout";
  ipAddress?: string;
  userAgent?: string;
}

export async function recordLoginLog(entry: LoginLogEntry, databaseUrl?: string): Promise<void> {
  try {
    await dbQuery(
      `INSERT INTO atlas_login_logs (user_id, email, full_name, provider, event, ip_address, user_agent)
       VALUES ($1, $2, $3, $4, $5, $6, $7)`,
      [
        entry.userId,
        entry.email ?? null,
        entry.fullName ?? null,
        entry.provider,
        entry.event,
        entry.ipAddress ?? null,
        entry.userAgent ?? null,
      ],
      databaseUrl,
    );
  } catch (err) {
    console.error("[db] recordLoginLog failed:", err instanceof Error ? err.message : err);
  }
}

export interface ActionLogEntry {
  userId: string;
  email?: string;
  action: string;
  targetType?: string;
  targetId?: string;
  detail?: Record<string, unknown>;
}

export async function recordActionLog(entry: ActionLogEntry, databaseUrl?: string): Promise<void> {
  try {
    await dbQuery(
      `INSERT INTO atlas_action_logs (user_id, email, action, target_type, target_id, detail)
       VALUES ($1, $2, $3, $4, $5, $6)`,
      [
        entry.userId,
        entry.email ?? null,
        entry.action.slice(0, 80),
        entry.targetType?.slice(0, 60) ?? null,
        entry.targetId?.slice(0, 120) ?? null,
        entry.detail ? JSON.stringify(entry.detail) : null,
      ],
      databaseUrl,
    );
  } catch (err) {
    console.error("[db] recordActionLog failed:", err instanceof Error ? err.message : err);
  }
}
