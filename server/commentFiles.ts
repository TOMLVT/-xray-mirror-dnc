/** Pictures, videos and other files attached to atlas comments: rows in PostgreSQL, bytes in the bucket. */

import { randomUUID } from "node:crypto";
import { dbQuery } from "./db.js";
import { deleteStored, signDownload, signUpload, storedSize, type StorageEnv } from "./storage.js";

/** Same numbers as in src/features/atlas/ui/commentFiles.ts. */
const MAX_FILE_BYTES = 50 * 1024 * 1024;
const MAX_FILES_PER_COMMENT = 10;
/** Everything one account may keep. */
const MAX_USER_BYTES = 1024 * 1024 * 1024;
/** Uploads that never got their comment are dropped after this long. */
const ORPHAN_MS = 24 * 60 * 60 * 1000;

/** Types a browser may show in place. Anything else (SVG and HTML can carry scripts) is only ever downloaded. */
const INLINE_TYPES = new Set([
  "image/jpeg", "image/png", "image/gif", "image/webp", "image/avif", "image/bmp",
  "video/mp4", "video/webm", "video/quicktime", "video/ogg",
]);

export interface CommentFile {
  id: string;
  name: string;
  type: string;
  size: number;
  width?: number;
  height?: number;
}

export class FileError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
  }
}

/** Checks what the browser says about a file it wants to send. */
export function readFileInfo(body: Record<string, unknown>): Omit<CommentFile, "id"> {
  const size = Number(body.size);
  if (!Number.isInteger(size) || size <= 0) throw new FileError("Invalid file", 400);
  if (size > MAX_FILE_BYTES) throw new FileError("File too large", 413);
  const type = String(body.type ?? "").toLowerCase();
  const side = (n: unknown): number => (Number.isInteger(n) && (n as number) > 0 && (n as number) <= 100_000 ? (n as number) : 0);
  const width = side(body.width);
  const height = side(body.height);
  return {
    name: String(body.name ?? "").replace(/[\u0000-\u001f\u007f/\\]/g, "_").trim().slice(0, 200) || "file",
    type: /^[\w.+-]+\/[\w.+-]+$/.test(type) ? type.slice(0, 120) : "application/octet-stream",
    size,
    ...(width && height ? { width, height } : {}),
  };
}

/** Object key: never made of anything the user typed, apart from a plain extension. */
export function storageKey(userId: string, name: string): string {
  const ext = /\.([a-z0-9]{1,8})$/i.exec(name)?.[1].toLowerCase() ?? "bin";
  return `xray-mirror/comments/${userId.replace(/[^\w-]/g, "_")}/${randomUUID()}.${ext}`;
}

/** How the bucket is told to serve a file: shown in place, or saved under its own name. */
export function servedAs(file: Pick<CommentFile, "name" | "type">, download: boolean): { type: string; disposition: string } {
  const known = INLINE_TYPES.has(file.type);
  const plain = file.name.replace(/[^\x20-\x7e]|["\\%]/g, "_");
  const encoded = encodeURIComponent(file.name).replace(/['()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
  return {
    type: known ? file.type : "application/octet-stream",
    disposition: `${known && !download ? "inline" : "attachment"}; filename="${plain}"; filename*=UTF-8''${encoded}`,
  };
}

/** Registers a file and returns the address the browser sends it to. */
export async function startUpload(
  userId: string,
  body: Record<string, unknown>,
  databaseUrl: string,
  storage: StorageEnv,
): Promise<{ id: string; type: string; uploadUrl: string }> {
  const file = readFileInfo(body);
  const stale = await dbQuery<{ storage_key: string }>(
    "DELETE FROM atlas_comment_attachments WHERE user_id = $1 AND comment_id IS NULL AND created_at < $2 RETURNING storage_key",
    [userId, Date.now() - ORPHAN_MS],
    databaseUrl,
  );
  await deleteStored(storage, (stale?.rows ?? []).map((r) => r.storage_key));
  const used = await dbQuery<{ total: string }>(
    "SELECT COALESCE(SUM(size), 0) AS total FROM atlas_comment_attachments WHERE user_id = $1",
    [userId],
    databaseUrl,
  );
  if (Number(used?.rows[0]?.total ?? 0) + file.size > MAX_USER_BYTES) throw new FileError("Storage full", 507);

  const id = randomUUID();
  const key = storageKey(userId, file.name);
  const uploadUrl = await signUpload(storage, key, file.type, file.size);
  await dbQuery(
    `INSERT INTO atlas_comment_attachments (id, user_id, name, mime, size, width, height, storage_key, created_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
    [id, userId, file.name, file.type, file.size, file.width ?? null, file.height ?? null, key, Date.now()],
    databaseUrl,
  );
  return { id, type: file.type, uploadUrl };
}

/** Signed address of one of the account's own files, or null. */
export async function fileUrl(
  userId: string,
  id: string,
  download: boolean,
  databaseUrl: string,
  storage: StorageEnv,
): Promise<string | null> {
  const rows = await dbQuery<{ name: string; mime: string; storage_key: string }>(
    "SELECT name, mime, storage_key FROM atlas_comment_attachments WHERE id = $1 AND user_id = $2",
    [id, userId],
    databaseUrl,
  );
  const r = rows?.rows[0];
  if (!r) return null;
  const { type, disposition } = servedAs({ name: r.name, type: r.mime }, download);
  return signDownload(storage, r.storage_key, type, disposition);
}

/** The attachment ids in a request body; throws unless each is a finished upload of this account, free or already on this comment. */
export async function checkFiles(
  userId: string,
  commentId: string,
  raw: unknown,
  databaseUrl: string,
  storage: StorageEnv | null,
): Promise<string[]> {
  if (raw === undefined || raw === null) return [];
  if (!Array.isArray(raw) || raw.length > MAX_FILES_PER_COMMENT) throw new FileError("Invalid attachments", 400);
  const ids = [...new Set(raw.map((x: unknown) => String((x as { id?: unknown } | null)?.id ?? "")))];
  if (!ids.length) return [];
  if (!storage) throw new FileError("File storage not configured", 503);
  const found = await dbQuery<{ size: string; storage_key: string }>(
    `SELECT size, storage_key FROM atlas_comment_attachments
     WHERE id = ANY($1::text[]) AND user_id = $2 AND (comment_id IS NULL OR comment_id = $3)`,
    [ids, userId, commentId],
    databaseUrl,
  );
  const rows = found?.rows ?? [];
  const sizes = await Promise.all(rows.map((r) => storedSize(storage, r.storage_key)));
  if (rows.length !== ids.length || rows.some((r, i) => sizes[i] !== Number(r.size))) {
    throw new FileError("Attachment not uploaded", 400);
  }
  return ids;
}

export async function attachFiles(userId: string, commentId: string, ids: string[], databaseUrl: string): Promise<void> {
  if (!ids.length) return;
  await dbQuery(
    `UPDATE atlas_comment_attachments SET comment_id = $1, position = array_position($2::text[], id)
     WHERE id = ANY($2::text[]) AND user_id = $3`,
    [commentId, ids, userId],
    databaseUrl,
  );
}

export async function filesOfComments(commentIds: string[], databaseUrl: string): Promise<Map<string, CommentFile[]>> {
  const rows = await dbQuery<{
    id: string;
    comment_id: string;
    name: string;
    mime: string;
    size: string;
    width: number | null;
    height: number | null;
  }>(
    `SELECT id, comment_id, name, mime, size, width, height
     FROM atlas_comment_attachments
     WHERE comment_id = ANY($1::text[])
     ORDER BY position ASC`,
    [commentIds],
    databaseUrl,
  );
  const byComment = new Map<string, CommentFile[]>();
  for (const r of rows?.rows ?? []) {
    const list = byComment.get(r.comment_id) ?? [];
    list.push({
      id: r.id,
      name: r.name,
      type: r.mime,
      size: Number(r.size),
      ...(r.width && r.height ? { width: r.width, height: r.height } : {}),
    });
    byComment.set(r.comment_id, list);
  }
  return byComment;
}

/** Keys to clear from the bucket; read before the comment goes, as its rows go with it. */
export async function keysOfComment(userId: string, commentId: string, databaseUrl: string): Promise<string[]> {
  const rows = await dbQuery<{ storage_key: string }>(
    "SELECT storage_key FROM atlas_comment_attachments WHERE comment_id = $1 AND user_id = $2",
    [commentId, userId],
    databaseUrl,
  );
  return (rows?.rows ?? []).map((r) => r.storage_key);
}
