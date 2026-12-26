import type { IncomingMessage, ServerResponse } from "node:http";
import { authEnvFromProcess, resolveAuthenticatedUser, type AuthEnv, type AuthUser } from "./auth.js";
import { attachFiles, checkFiles, FileError, filesOfComments, fileUrl, keysOfComment, startUpload } from "./commentFiles.js";
import { dbQuery, recordActionLog, resolveDatabaseUrl } from "./db.js";
import { deleteStored, resolveStorageEnv, type StorageEnv } from "./storage.js";

type RequestWithBody = IncomingMessage & { body?: unknown };

const MAX_BODY_BYTES = 4 * 1024 * 1024; // practice files may include base64 thumbnails
const ALLOWED_REACTIONS = new Set(["❤️", "👍", "👎", "🔥", "🥰", "👏", "😁"]);

function normalizeReactionEmoji(emoji: string): string {
  const trimmed = emoji.trim();
  return trimmed.replace(/\uFE0F/g, "") === "❤" ? "❤️" : trimmed;
}

function sendJson(res: ServerResponse, status: number, payload: unknown): void {
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", "no-store");
  res.end(JSON.stringify(payload));
}

async function readJsonBody(req: RequestWithBody): Promise<Record<string, unknown>> {
  if (req.body && typeof req.body === "object" && !Array.isArray(req.body)) {
    return req.body as Record<string, unknown>;
  }
  const chunks: Buffer[] = [];
  let total = 0;
  for await (const chunk of req) {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    total += buf.length;
    if (total > MAX_BODY_BYTES) throw new Error("Payload too large");
    chunks.push(buf);
  }
  if (!chunks.length) return {};
  const parsed = JSON.parse(Buffer.concat(chunks).toString("utf8")) as unknown;
  return parsed && typeof parsed === "object" && !Array.isArray(parsed)
    ? (parsed as Record<string, unknown>)
    : {};
}

function parseQuery(req: IncomingMessage): URLSearchParams {
  const raw = req.url ?? "/";
  const idx = raw.indexOf("?");
  return new URLSearchParams(idx >= 0 ? raw.slice(idx + 1) : "");
}

function routePath(req: IncomingMessage): string {
  const pathname = (req.url ?? "/").split("?")[0] ?? "/";
  return pathname.replace(/^\/api\/atlas(?=\/|$)/, "").replace(/\/+$/, "") || "/";
}

/** POST registers a file and answers with its upload address; GET leads to the file itself. */
async function handleCommentFile(
  req: RequestWithBody,
  res: ServerResponse,
  user: AuthUser,
  databaseUrl: string,
  storage: StorageEnv | null,
): Promise<void> {
  if (!storage) throw new FileError("File storage not configured", 503);
  if (req.method === "POST") {
    sendJson(res, 201, await startUpload(user.id, await readJsonBody(req), databaseUrl, storage));
    return;
  }
  if (req.method === "GET") {
    const query = parseQuery(req);
    const url = await fileUrl(user.id, query.get("id") ?? "", query.has("download"), databaseUrl, storage);
    if (!url) throw new FileError("File not found", 404);
    res.statusCode = 302;
    res.setHeader("Location", url);
    // Well within the life of the signed address, so that a picture is not fetched again on every redraw.
    res.setHeader("Cache-Control", "private, max-age=3600");
    res.end();
    return;
  }
  sendJson(res, 405, { message: "Method not allowed" });
}

async function handleComments(
  req: RequestWithBody,
  res: ServerResponse,
  user: AuthUser,
  databaseUrl: string,
  subpath: string,
  storage: StorageEnv | null,
): Promise<void> {
  if (req.method === "GET" && subpath === "/comments") {
    const ctx = parseQuery(req).get("context") ?? "";
    const whereCtx = ctx ? "AND context_key = $2" : "";
    const params = ctx ? [user.id, ctx] : [user.id];
    const rows = await dbQuery<{
      id: string;
      context_key: string;
      author_name: string;
      author_avatar: string | null;
      text: string;
      subject: string | null;
      concept_id: string | null;
      pin_json: unknown;
      resolved: boolean;
      created_at: string;
    }>(
      `SELECT id, context_key, author_name, author_avatar, text, subject, concept_id, pin_json, resolved, created_at
       FROM atlas_comments
       WHERE user_id = $1 ${whereCtx}
       ORDER BY created_at ASC`,
      params,
      databaseUrl,
    );
    if (!rows) {
      sendJson(res, 503, { message: "Database not configured" });
      return;
    }
    const ids = rows.rows.map((r) => r.id);
    const repliesMap = new Map<string, { id: string; author: string; avatar?: string; text: string; created: number }[]>();
    const reactionsMap = new Map<
      string,
      { userId: string; name: string; avatar?: string; emoji: string; created: number }[]
    >();
    let filesMap: Awaited<ReturnType<typeof filesOfComments>> = new Map();
    if (ids.length) {
      const [repRows, reactRows, files] = await Promise.all([
        dbQuery<{
          id: string;
          comment_id: string;
          author_name: string;
          author_avatar: string | null;
          text: string;
          created_at: string;
        }>(
          `SELECT id, comment_id, author_name, author_avatar, text, created_at
           FROM atlas_comment_replies
           WHERE comment_id = ANY($1::text[])
           ORDER BY created_at ASC`,
          [ids],
          databaseUrl,
        ),
        dbQuery<{
          comment_id: string;
          user_id: string;
          user_name: string;
          user_avatar: string | null;
          emoji: string;
          created_at: string;
        }>(
          `SELECT comment_id, user_id, user_name, user_avatar, emoji, created_at
           FROM atlas_comment_reactions
           WHERE comment_id = ANY($1::text[])
           ORDER BY created_at ASC`,
          [ids],
          databaseUrl,
        ),
        filesOfComments(ids, databaseUrl),
      ]);
      filesMap = files;
      for (const r of repRows?.rows ?? []) {
        const list = repliesMap.get(r.comment_id) ?? [];
        list.push({
          id: r.id,
          author: r.author_name,
          ...(r.author_avatar ? { avatar: r.author_avatar } : {}),
          text: r.text,
          created: Number(r.created_at),
        });
        repliesMap.set(r.comment_id, list);
      }
      for (const r of reactRows?.rows ?? []) {
        const list = reactionsMap.get(r.comment_id) ?? [];
        list.push({
          userId: r.user_id,
          name: r.user_name,
          ...(r.user_avatar ? { avatar: r.user_avatar } : {}),
          emoji: normalizeReactionEmoji(r.emoji),
          created: Number(r.created_at),
        });
        reactionsMap.set(r.comment_id, list);
      }
    }
    const comments = rows.rows.map((r) => ({
      id: r.id,
      contextKey: r.context_key,
      author: r.author_name,
      ...(r.author_avatar ? { avatar: r.author_avatar } : {}),
      text: r.text,
      ...(r.subject ? { subject: r.subject } : {}),
      ...(r.concept_id ? { conceptId: r.concept_id } : {}),
      ...(r.pin_json ? { pin: r.pin_json } : {}),
      resolved: r.resolved,
      created: Number(r.created_at),
      ...(filesMap.has(r.id) ? { attachments: filesMap.get(r.id) } : {}),
      replies: repliesMap.get(r.id) ?? [],
      reactions: reactionsMap.get(r.id) ?? [],
    }));
    sendJson(res, 200, { comments });
    return;
  }

  if (req.method === "POST" && subpath === "/comments") {
    const body = await readJsonBody(req);
    const id = typeof body.id === "string" && body.id ? body.id : `c-${Date.now().toString(36)}`;
    const contextKey = typeof body.contextKey === "string" && body.contextKey ? body.contextKey : "atlas:default";
    const text = typeof body.text === "string" ? body.text.trim().slice(0, 4000) : "";
    const fileIds = await checkFiles(user.id, id, body.attachments, databaseUrl, storage);
    if (!text && !fileIds.length) {
      sendJson(res, 400, { message: "Empty comment" });
      return;
    }
    const now = typeof body.created === "number" ? body.created : Date.now();
    const subject = typeof body.subject === "string" ? body.subject.slice(0, 200) : null;
    const conceptId = typeof body.conceptId === "string" ? body.conceptId.slice(0, 120) : null;
    const pinJson = body.pin && typeof body.pin === "object" ? JSON.stringify(body.pin) : null;

    await dbQuery(
      `INSERT INTO atlas_comments
         (id, user_id, context_key, author_name, author_avatar, text, subject, concept_id, pin_json, resolved, created_at, updated_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9::jsonb, FALSE, $10, $10)
       ON CONFLICT (id) DO UPDATE SET text = EXCLUDED.text, updated_at = EXCLUDED.updated_at`,
      [id, user.id, contextKey, user.fullName || user.email, user.avatar ?? null, text, subject, conceptId, pinJson, now],
      databaseUrl,
    );
    await attachFiles(user.id, id, fileIds, databaseUrl);
    void recordActionLog(
      { userId: user.id, email: user.email, action: "comment_create", targetType: "comment", targetId: id, detail: { contextKey, subject, files: fileIds.length } },
      databaseUrl,
    );
    sendJson(res, 201, { ok: true, id });
    return;
  }

  if (req.method === "POST" && subpath === "/comments/reply") {
    const body = await readJsonBody(req);
    const id = typeof body.id === "string" && body.id ? body.id : `r-${Date.now().toString(36)}`;
    const commentId = typeof body.commentId === "string" ? body.commentId : "";
    const text = typeof body.text === "string" ? body.text.trim().slice(0, 4000) : "";
    if (!commentId || !text) {
      sendJson(res, 400, { message: "Invalid reply" });
      return;
    }
    const now = typeof body.created === "number" ? body.created : Date.now();
    // Ensure parent comment belongs to user
    const check = await dbQuery<{ id: string }>(
      "SELECT id FROM atlas_comments WHERE id = $1 AND user_id = $2",
      [commentId, user.id],
      databaseUrl,
    );
    if (!check?.rows.length) {
      sendJson(res, 404, { message: "Comment not found" });
      return;
    }
    await dbQuery(
      `INSERT INTO atlas_comment_replies (id, comment_id, user_id, author_name, author_avatar, text, created_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7)
       ON CONFLICT (id) DO NOTHING`,
      [id, commentId, user.id, user.fullName || user.email, user.avatar ?? null, text, now],
      databaseUrl,
    );
    void recordActionLog(
      { userId: user.id, email: user.email, action: "comment_reply", targetType: "comment", targetId: commentId, detail: { replyId: id } },
      databaseUrl,
    );
    sendJson(res, 201, { ok: true, id });
    return;
  }

  if (req.method === "PUT" && subpath === "/comments/reaction") {
    const body = await readJsonBody(req);
    const commentId = typeof body.commentId === "string" ? body.commentId.trim() : "";
    const emoji = typeof body.emoji === "string" ? normalizeReactionEmoji(body.emoji) : "";
    if (!commentId || !ALLOWED_REACTIONS.has(emoji)) {
      sendJson(res, 400, { message: "Invalid reaction" });
      return;
    }
    const check = await dbQuery<{ id: string }>(
      "SELECT id FROM atlas_comments WHERE id = $1",
      [commentId],
      databaseUrl,
    );
    if (!check?.rows.length) {
      sendJson(res, 404, { message: "Comment not found" });
      return;
    }
    const existing = await dbQuery<{ emoji: string }>(
      "SELECT emoji FROM atlas_comment_reactions WHERE comment_id = $1 AND user_id = $2",
      [commentId, user.id],
      databaseUrl,
    );
    const prevEmoji = existing?.rows[0]?.emoji ? normalizeReactionEmoji(existing.rows[0].emoji) : null;
    let action: "added" | "removed" | "updated";
    if (prevEmoji === emoji) {
      await dbQuery(
        "DELETE FROM atlas_comment_reactions WHERE comment_id = $1 AND user_id = $2",
        [commentId, user.id],
        databaseUrl,
      );
      action = "removed";
    } else {
      await dbQuery(
        `INSERT INTO atlas_comment_reactions (comment_id, user_id, user_name, user_avatar, emoji, created_at)
         VALUES ($1, $2, $3, $4, $5, $6)
         ON CONFLICT (comment_id, user_id) DO UPDATE SET
           user_name = EXCLUDED.user_name,
           user_avatar = EXCLUDED.user_avatar,
           emoji = EXCLUDED.emoji,
           created_at = EXCLUDED.created_at`,
        [commentId, user.id, user.fullName || user.email, user.avatar ?? null, emoji, Date.now()],
        databaseUrl,
      );
      action = prevEmoji ? "updated" : "added";
    }
    void recordActionLog(
      {
        userId: user.id,
        email: user.email,
        action: "comment_reaction",
        targetType: "comment",
        targetId: commentId,
        detail: { emoji, result: action },
      },
      databaseUrl,
    );
    sendJson(res, 200, { ok: true, action, emoji });
    return;
  }

  if (req.method === "PATCH" && subpath === "/comments") {
    const body = await readJsonBody(req);
    const id = typeof body.id === "string" ? body.id : "";
    const resolved = Boolean(body.resolved);
    if (!id) {
      sendJson(res, 400, { message: "Missing id" });
      return;
    }
    await dbQuery(
      "UPDATE atlas_comments SET resolved = $1, updated_at = $2 WHERE id = $3 AND user_id = $4",
      [resolved, Date.now(), id, user.id],
      databaseUrl,
    );
    void recordActionLog(
      { userId: user.id, email: user.email, action: "comment_resolve", targetType: "comment", targetId: id, detail: { resolved } },
      databaseUrl,
    );
    sendJson(res, 200, { ok: true });
    return;
  }

  if (req.method === "DELETE" && subpath === "/comments") {
    const id = parseQuery(req).get("id") ?? "";
    if (!id) {
      sendJson(res, 400, { message: "Missing id" });
      return;
    }
    const keys = storage ? await keysOfComment(user.id, id, databaseUrl) : [];
    await dbQuery("DELETE FROM atlas_comments WHERE id = $1 AND user_id = $2", [id, user.id], databaseUrl);
    if (storage) await deleteStored(storage, keys);
    void recordActionLog(
      { userId: user.id, email: user.email, action: "comment_delete", targetType: "comment", targetId: id },
      databaseUrl,
    );
    sendJson(res, 200, { ok: true });
    return;
  }

  sendJson(res, 405, { message: "Method not allowed" });
}

async function handlePractice(
  req: RequestWithBody,
  res: ServerResponse,
  user: AuthUser,
  databaseUrl: string,
): Promise<void> {
  if (req.method === "GET") {
    const rows = await dbQuery<{ payload: unknown }>(
      "SELECT payload FROM atlas_practice_files WHERE user_id = $1 ORDER BY edited_at DESC",
      [user.id],
      databaseUrl,
    );
    if (!rows) {
      sendJson(res, 503, { message: "Database not configured" });
      return;
    }
    sendJson(res, 200, { files: rows.rows.map((r) => r.payload) });
    return;
  }

  if (req.method === "PUT" || req.method === "POST") {
    const body = await readJsonBody(req);
    const file = body.file as Record<string, unknown> | undefined;
    if (!file || typeof file.id !== "string" || typeof file.name !== "string" || typeof file.source !== "string") {
      sendJson(res, 400, { message: "Invalid practice file" });
      return;
    }
    const payload = { ...file, owner: user.id };
    const createdAt = typeof file.created === "number" ? file.created : Date.now();
    const editedAt = typeof file.edited === "number" ? file.edited : Date.now();
    const viewedAt = typeof file.viewed === "number" ? file.viewed : Date.now();
    const starred = Boolean(file.starred);
    const trashed = typeof file.trashed === "number" ? file.trashed : null;

    const existing = await dbQuery<{ id: string }>(
      "SELECT id FROM atlas_practice_files WHERE id = $1 AND user_id = $2",
      [file.id, user.id],
      databaseUrl,
    );
    const isNew = !existing?.rows.length;

    const result = await dbQuery(
      `INSERT INTO atlas_practice_files (id, user_id, name, source, starred, trashed, payload, created_at, edited_at, viewed_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb, $8, $9, $10)
       ON CONFLICT (id) DO UPDATE SET
         name = EXCLUDED.name,
         source = EXCLUDED.source,
         starred = EXCLUDED.starred,
         trashed = EXCLUDED.trashed,
         payload = EXCLUDED.payload,
         edited_at = EXCLUDED.edited_at,
         viewed_at = EXCLUDED.viewed_at
       WHERE atlas_practice_files.user_id = $2`,
      [file.id, user.id, file.name, file.source, starred, trashed, JSON.stringify(payload), createdAt, editedAt, viewedAt],
      databaseUrl,
    );
    if (!result) {
      sendJson(res, 503, { message: "Database not configured" });
      return;
    }
    if (result.rowCount === 0) {
      sendJson(res, 409, { message: "Practice file belongs to another account" });
      return;
    }
    if (isNew || body.action) {
      void recordActionLog(
        {
          userId: user.id,
          email: user.email,
          action: typeof body.action === "string" ? body.action : isNew ? "practice_create" : "practice_save",
          targetType: "practice_file",
          targetId: file.id,
          detail: { name: file.name, source: file.source, starred, trashed },
        },
        databaseUrl,
      );
    }
    sendJson(res, 200, { ok: true, id: file.id });
    return;
  }

  if (req.method === "DELETE") {
    const queryIds = (parseQuery(req).get("ids") ?? "")
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
    const body = queryIds.length ? {} : await readJsonBody(req);
    const bodyIds = Array.isArray(body.ids) ? body.ids.filter((x): x is string => typeof x === "string" && Boolean(x.trim())) : [];
    const ids = [...new Set([...queryIds, ...bodyIds])];
    if (!ids.length) {
      sendJson(res, 400, { message: "Missing ids" });
      return;
    }
    const deleted = await dbQuery(
      "DELETE FROM atlas_practice_files WHERE user_id = $1 AND id = ANY($2::text[])",
      [user.id, ids],
      databaseUrl,
    );
    if (!deleted) {
      sendJson(res, 503, { message: "Database not configured" });
      return;
    }
    void recordActionLog(
      { userId: user.id, email: user.email, action: "practice_delete", targetType: "practice_file", detail: { ids } },
      databaseUrl,
    );
    sendJson(res, 200, { ok: true, deleted: deleted.rowCount ?? 0 });
    return;
  }

  sendJson(res, 405, { message: "Method not allowed" });
}

async function handleLogs(
  req: RequestWithBody,
  res: ServerResponse,
  user: AuthUser,
  databaseUrl: string,
): Promise<void> {
  if (req.method === "POST") {
    const body = await readJsonBody(req);
    const action = typeof body.action === "string" ? body.action.trim() : "";
    if (!action) {
      sendJson(res, 400, { message: "Missing action" });
      return;
    }
    await recordActionLog(
      {
        userId: user.id,
        email: user.email,
        action,
        targetType: typeof body.targetType === "string" ? body.targetType : undefined,
        targetId: typeof body.targetId === "string" ? body.targetId : undefined,
        detail: body.detail && typeof body.detail === "object" && !Array.isArray(body.detail)
          ? (body.detail as Record<string, unknown>)
          : undefined,
      },
      databaseUrl,
    );
    sendJson(res, 201, { ok: true });
    return;
  }

  if (req.method === "GET") {
    const logins = await dbQuery(
      "SELECT id, user_id, email, full_name, provider, event, ip_address, created_at FROM atlas_login_logs WHERE user_id = $1 ORDER BY created_at DESC LIMIT 50",
      [user.id],
      databaseUrl,
    );
    const actions = await dbQuery(
      "SELECT id, user_id, email, action, target_type, target_id, detail, created_at FROM atlas_action_logs WHERE user_id = $1 ORDER BY created_at DESC LIMIT 100",
      [user.id],
      databaseUrl,
    );
    sendJson(res, 200, { logins: logins?.rows ?? [], actions: actions?.rows ?? [] });
    return;
  }

  sendJson(res, 405, { message: "Method not allowed" });
}

export async function handleAtlasDataRequest(
  req: RequestWithBody,
  res: ServerResponse,
  authEnv: AuthEnv = authEnvFromProcess(),
  databaseUrl: string = resolveDatabaseUrl(),
  storage: StorageEnv | null = resolveStorageEnv(),
): Promise<void> {
  const path = routePath(req);
  const user = await resolveAuthenticatedUser(req, res, authEnv);
  if (!user) {
    sendJson(res, 401, { message: "Vui lòng đăng nhập để sử dụng tính năng này." });
    return;
  }
  if (!databaseUrl) {
    sendJson(res, 503, { message: "Chưa cấu hình DATABASE_URL." });
    return;
  }
  try {
    if (path === "/comments/file") {
      await handleCommentFile(req, res, user, databaseUrl, storage);
    } else if (path === "/comments" || path === "/comments/reply" || path === "/comments/reaction") {
      await handleComments(req, res, user, databaseUrl, path, storage);
    } else if (path === "/practice") {
      await handlePractice(req, res, user, databaseUrl);
    } else if (path === "/logs") {
      await handleLogs(req, res, user, databaseUrl);
    } else {
      sendJson(res, 404, { message: "Not found" });
    }
  } catch (err) {
    if (err instanceof FileError) {
      sendJson(res, err.status, { message: err.message });
      return;
    }
    console.error("[atlasData]", path, err);
    sendJson(res, 500, { message: err instanceof Error ? err.message : "Database error" });
  }
}

export function createAtlasDataMiddleware(authEnv: AuthEnv, databaseUrl: string, storage: StorageEnv | null) {
  return (req: IncomingMessage, res: ServerResponse, next: () => void): void => {
    const pathname = (req.url ?? "").split("?")[0] ?? "";
    if (!pathname.startsWith("/api/atlas/")) {
      next();
      return;
    }
    void handleAtlasDataRequest(req as RequestWithBody, res, authEnv, databaseUrl, storage);
  };
}
