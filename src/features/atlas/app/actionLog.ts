/** Fire-and-forget client action logger persisted to PostgreSQL (`atlas_action_logs`). */

export function logAtlasAction(
  action: string,
  targetType?: string,
  targetId?: string,
  detail?: Record<string, unknown>,
): void {
  try {
    void fetch("/api/atlas/logs", {
      method: "POST",
      credentials: "same-origin",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action, targetType, targetId, detail }),
      keepalive: true,
    }).catch(() => undefined);
  } catch {
    /* ignore */
  }
}
