/**
 * Modern messenger-style comments panel in the right inspector header (next to Explore),
 * featuring circular user avatars, date pills, rounded bubbles with HH:mm + check badges,
 * a bottom-pinned pill input + circular send button, attachments (see commentFiles.ts), and 3D-pinned comment bubbles on the stage.
 */

import type { AuthUser } from "@/features/auth/client";
import { $, el } from "../app/dom";
import { state, tr } from "../app/state";
import { RIGHT_KEY, tabStore } from "../app/storage";
import { newId } from "../practice/model";
import { surfacePoint } from "../viewer/surfacePoint";
import {
  attachMenu, clearStaged, isUploading, onlyImages, onStagedChange, renderAttachments, renderTray, showNotice, stagedCount, stageFiles, uploadStaged,
  type CommentAttachment,
} from "./commentFiles";
import { nameOf } from "./names";
import { showInspector } from "./inspector";
import { toast } from "./toast";

export interface CommentReply {
  id: string;
  author: string;
  avatar?: string;
  text: string;
  created: number;
}

export interface CommentReactionUser {
  userId: string;
  name: string;
  avatar?: string;
  emoji: string;
  created: number;
}

export interface CommentReactionGroup {
  emoji: string;
  count: number;
  mine: boolean;
  users: CommentReactionUser[];
}

export interface CommentThread {
  id: string;
  author: string;
  avatar?: string;
  text: string;
  created: number;
  resolved: boolean;
  /** Optional concept id (FMA/UBERON) so clicking the structure chip focuses it. */
  conceptId?: string;
  /** Human-readable structure/layer subject label. */
  subject?: string;
  /** Optional 3D anchor on a mesh. */
  pin?: {
    mesh: string;
    at: [number, number, number];
  };
  attachments?: CommentAttachment[];
  replies: CommentReply[];
  reactions?: CommentReactionUser[];
}

export const REACTION_EMOJI = ["❤️", "👍", "👎", "🔥", "🥰", "👏", "😁"] as const;
const QUICK_HEART_EMOJI = "❤️";
const MAX_REACTORS = 50;
const BURST_PARTICLES = Array.from({ length: 6 }, (_, i) => {
  const angle = (Math.PI * 2 * i) / 6 - Math.PI / 2;
  return {
    dx: `${Math.round(Math.cos(angle) * 22)}px`,
    dy: `${Math.round(Math.sin(angle) * 22)}px`,
  };
});

function normalizeReactionEmoji(emoji: string): string {
  const trimmed = emoji.trim();
  return trimmed.replace(/\uFE0F/g, "") === "❤" ? "❤️" : trimmed;
}

const STORAGE_KEY_PREFIX = "xr_atlas_comments_v2:";
const ICON = {
  plus: '<path d="M12 5v14M5 12h14"/>',
  checkCircle: '<circle cx="12" cy="12" r="9"/><path d="M8.5 12.3l2.3 2.3 4.7-4.8"/>',
  trash: '<path d="M4 7h16M9.5 7V5a1 1 0 0 1 1-1h3a1 1 0 0 1 1 1v2M7 7l1 12a1.5 1.5 0 0 0 1.5 1.4h5A1.5 1.5 0 0 0 16 19l1-12"/>',
  send: '<path d="M22 2L11 13"/><path d="M22 2l-7 20-4-9-9-4 20-7z"/>',
  reply: '<path d="M9 17l-5-5 5-5"/><path d="M20 18v-2a4 4 0 0 0-4-4H4"/>',
  smile: '<circle cx="12" cy="12" r="9.5"/><path d="M8.5 14.5c1 1.4 2.2 2 3.5 2s2.5-.6 3.5-2"/><circle cx="9" cy="10" r="1" fill="currentColor" stroke="none"/><circle cx="15" cy="10" r="1" fill="currentColor" stroke="none"/>',
  empty: '<path d="M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5z"/>',
};

let currentUser: { id: string; name: string; avatar?: string } = { id: "local", name: "Người dùng" };
let commentsOpen = false;
let embeddedHost: HTMLElement | null = null;
let expanded = new Set<string>();
let activeThreadId: string | null = null;
let pinningMode = false;
let draftSubject: string | null = null;
let threadsCache: Record<string, CommentThread[]> | null = null;
let loadedFromDb = false;
let pinLayer: HTMLElement | null = null;
let meshLookup: { atlas: unknown; map: Map<string, number> } | null = null;
let pendingPin: { mesh: string; at: [number, number, number]; subject: string; conceptId: string } | null = null;
let activePopover: { key: string; close: () => void } | null = null;

function activePanel(): HTMLElement | null {
  if (embeddedHost?.isConnected) return embeddedHost;
  if (commentsOpen && state.mode === "explore") return $("#commentsPanel");
  return null;
}

export function mountCommentsPanel(host: HTMLElement | null, subject?: string): void {
  embeddedHost = host;
  if (subject !== undefined) draftSubject = subject;
  if (host) {
    if (!loadedFromDb) void syncCommentsFromDb();
    renderCommentsPanel(true);
    const input = host.querySelector<HTMLTextAreaElement>(".cmt-pill-input");
    if (input) requestAnimationFrame(() => input.focus());
  }
}

function closeActivePopover(): void {
  if (!activePopover) return;
  const current = activePopover;
  activePopover = null;
  current.close();
}

export function setCommentsUser(user: AuthUser): void {
  currentUser = {
    id: user.id || user.email || "local",
    name: user.fullName || user.username || user.email || "Người dùng",
    avatar: user.avatar,
  };
  threadsCache = null;
  loadedFromDb = false;
  void syncCommentsFromDb();
}

export function isCommentsOpen(): boolean {
  return commentsOpen;
}

export function isCommentPinning(): boolean {
  return pinningMode;
}

function contextKey(): string {
  const base = state.file
    ? `file:${state.file.id}:${state.file.active}`
    : `atlas:${state.loaded?.source.id ?? "default"}`;
  if (state.atlas && state.selection >= 0) {
    const cid = state.atlas.concepts[state.selection]?.id;
    if (cid) return `${base}:s:${cid}`;
  }
  if (state.split.open && state.split.plan && state.atlas) {
    const organId = state.atlas.concepts[state.split.plan.ci]?.id ?? String(state.split.plan.ci);
    const layerId = state.split.active >= 0 ? state.split.plan.layers[state.split.active]?.id : "all";
    return `${base}:split:${organId}:${layerId}`;
  }
  return `${base}:general`;
}

function storageKey(): string {
  return `${STORAGE_KEY_PREFIX}${currentUser.id}`;
}

function loadAll(): Record<string, CommentThread[]> {
  if (threadsCache) return threadsCache;
  try {
    const raw = localStorage.getItem(storageKey());
    const parsed = raw ? (JSON.parse(raw) as unknown) : null;
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      threadsCache = parsed as Record<string, CommentThread[]>;
      return threadsCache;
    }
  } catch {
    /* ignore */
  }
  threadsCache = {};
  return threadsCache;
}

function saveAll(): void {
  if (!threadsCache) return;
  try {
    localStorage.setItem(storageKey(), JSON.stringify(threadsCache));
  } catch {
    /* ignore */
  }
}

/** Pull all comments belonging to the signed-in account from PostgreSQL. */
export async function syncCommentsFromDb(): Promise<void> {
  try {
    const res = await fetch("/api/atlas/comments", { credentials: "same-origin", cache: "no-store" });
    if (!res.ok) return;
    const data = (await res.json()) as { comments?: (CommentThread & { contextKey?: string })[] };
    if (!Array.isArray(data.comments)) return;
    const grouped: Record<string, CommentThread[]> = {};
    for (const row of data.comments) {
      const ctx = row.contextKey || "atlas:default";
      const { contextKey: _c, ...thread } = row;
      if (!grouped[ctx]) grouped[ctx] = [];
      grouped[ctx].push(thread);
    }
    threadsCache = grouped;
    loadedFromDb = true;
    saveAll();
    syncCommentsBadge();
    if (activePanel()) renderCommentsPanel(true);
    if (state.atlas) renderCommentPins();
  } catch {
    /* keep local cache when offline */
  }
}

export function listComments(): CommentThread[] {
  const all = loadAll();
  const key = contextKey();
  if (!all[key]) all[key] = [];
  return all[key];
}

type ThreadOptions = { subject?: string; conceptId?: string; pin?: CommentThread["pin"]; attachments?: CommentAttachment[] };

function newThread(text: string, opts?: ThreadOptions): CommentThread {
  return {
    id: newId(),
    author: currentUser.name,
    ...(currentUser.avatar ? { avatar: currentUser.avatar } : {}),
    text: text.trim(),
    created: Date.now(),
    resolved: false,
    ...(opts?.subject ? { subject: opts.subject } : {}),
    ...(opts?.conceptId ? { conceptId: opts.conceptId } : {}),
    ...(opts?.pin ? { pin: opts.pin } : {}),
    ...(opts?.attachments?.length ? { attachments: opts.attachments } : {}),
    replies: [],
    reactions: [],
  };
}

function addThread(ctx: string, thread: CommentThread): void {
  (loadAll()[ctx] ??= []).push(thread);
  saveAll();
}

/** Sends a comment to the server; false when it was not stored. */
async function postThread(ctx: string, thread: CommentThread): Promise<boolean> {
  try {
    const res = await fetch("/api/atlas/comments", {
      method: "POST",
      credentials: "same-origin",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ...thread, contextKey: ctx }),
    });
    return res.ok;
  } catch {
    return false;
  }
}

export function createCommentThread(text: string, opts?: ThreadOptions): CommentThread | null {
  if (!text.trim()) return null;
  const ctx = contextKey();
  const thread = newThread(text, opts);
  addThread(ctx, thread);
  void postThread(ctx, thread);
  return thread;
}

export function addCommentReply(threadId: string, text: string): CommentReply | null {
  const clean = text.trim();
  if (!clean) return null;
  const t = listComments().find((x) => x.id === threadId);
  if (!t) return null;
  const reply: CommentReply = {
    id: newId(),
    author: currentUser.name,
    ...(currentUser.avatar ? { avatar: currentUser.avatar } : {}),
    text: clean,
    created: Date.now(),
  };
  t.replies.push(reply);
  saveAll();
  void fetch("/api/atlas/comments/reply", {
    method: "POST",
    credentials: "same-origin",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ ...reply, commentId: threadId }),
  }).catch(() => undefined);
  return reply;
}

export function toggleResolveComment(threadId: string): void {
  const t = listComments().find((x) => x.id === threadId);
  if (!t) return;
  t.resolved = !t.resolved;
  saveAll();
  void fetch("/api/atlas/comments", {
    method: "PATCH",
    credentials: "same-origin",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ id: threadId, resolved: t.resolved }),
  }).catch(() => undefined);
}

export function deleteCommentThread(threadId: string): void {
  const arr = listComments();
  const idx = arr.findIndex((x) => x.id === threadId);
  if (idx < 0) return;
  arr.splice(idx, 1);
  expanded.delete(threadId);
  if (activeThreadId === threadId) activeThreadId = null;
  saveAll();
  void fetch(`/api/atlas/comments?id=${encodeURIComponent(threadId)}`, {
    method: "DELETE",
    credentials: "same-origin",
  }).catch(() => undefined);
}

export function groupReactions(reactions: CommentReactionUser[] | undefined): CommentReactionGroup[] {
  if (!reactions?.length) return [];
  const byEmoji = new Map<string, CommentReactionGroup>();
  for (const r of reactions) {
    const emoji = normalizeReactionEmoji(r.emoji);
    const mine = r.userId === currentUser.id;
    let group = byEmoji.get(emoji);
    if (!group) {
      group = { emoji, count: 0, mine: false, users: [] };
      byEmoji.set(emoji, group);
    }
    group.count += 1;
    if (mine) group.mine = true;
    group.users.push({ ...r, emoji });
  }
  return [...byEmoji.values()];
}

export function toggleCommentReaction(threadId: string, rawEmoji: string): void {
  const t = listComments().find((x) => x.id === threadId);
  if (!t) return;
  const emoji = normalizeReactionEmoji(rawEmoji);
  if (!t.reactions) t.reactions = [];
  const idx = t.reactions.findIndex((r) => r.userId === currentUser.id);
  if (idx >= 0) {
    const prev = normalizeReactionEmoji(t.reactions[idx].emoji);
    if (prev === emoji) {
      t.reactions.splice(idx, 1);
    } else {
      t.reactions[idx] = {
        userId: currentUser.id,
        name: currentUser.name,
        ...(currentUser.avatar ? { avatar: currentUser.avatar } : {}),
        emoji,
        created: Date.now(),
      };
    }
  } else {
    t.reactions.push({
      userId: currentUser.id,
      name: currentUser.name,
      ...(currentUser.avatar ? { avatar: currentUser.avatar } : {}),
      emoji,
      created: Date.now(),
    });
  }
  saveAll();
  void fetch("/api/atlas/comments/reaction", {
    method: "PUT",
    credentials: "same-origin",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ commentId: threadId, emoji }),
  }).catch(() => undefined);
}

function initialsOf(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return "?";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

function hueOf(name: string): number {
  let h = 0;
  for (let i = 0; i < name.length; i++) h = (h * 31 + name.charCodeAt(i)) % 360;
  return h;
}

function makeAvatar(name: string, avatarUrl?: string): HTMLElement {
  const wrap = el("span", { class: "cmt-avatar", title: name });
  if (avatarUrl) {
    const img = el("img", { src: avatarUrl, alt: name });
    img.onerror = () => {
      img.remove();
      wrap.textContent = initialsOf(name);
      wrap.style.background = `hsl(${hueOf(name)} 68% 48%)`;
    };
    wrap.appendChild(img);
  } else {
    wrap.textContent = initialsOf(name);
    wrap.style.background = `hsl(${hueOf(name)} 68% 48%)`;
  }
  return wrap;
}

const pad2 = (n: number): string => String(n).padStart(2, "0");

function formatClock(ts: number): string {
  const d = new Date(ts);
  return `${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
}

function formatDatePill(ts: number): string {
  const d = new Date(ts);
  return `${pad2(d.getDate())}/${pad2(d.getMonth() + 1)}/${d.getFullYear()}`;
}

function formatReactedAt(ts: number): string {
  const d = new Date(ts);
  if (Number.isNaN(d.getTime())) return "";
  const date = `${pad2(d.getDate())}/${pad2(d.getMonth() + 1)}/${String(d.getFullYear()).slice(-2)}`;
  const time = `${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
  return tr("comments.reactedAt", { date, time });
}

function positionFloating(
  popover: HTMLElement,
  anchor: HTMLElement,
  opts: { preferSide: "bottom" | "top"; align: "end" | "start"; offset?: number },
): void {
  const pad = 12;
  const offset = opts.offset ?? 8;
  const aRect = anchor.getBoundingClientRect();
  // Not the bounding box: that is still scaled down while the popover grows in.
  const pRect = { width: popover.offsetWidth, height: popover.offsetHeight };
  let left = opts.align === "end" ? aRect.right - pRect.width : aRect.left;
  left = Math.max(pad, Math.min(window.innerWidth - pRect.width - pad, left));

  let top = opts.preferSide === "top" ? aRect.top - pRect.height - offset : aRect.bottom + offset;
  if (opts.preferSide === "bottom" && top + pRect.height > window.innerHeight - pad) {
    top = aRect.top - pRect.height - offset;
  } else if (opts.preferSide === "top" && top < pad) {
    top = aRect.bottom + offset;
  }
  top = Math.max(pad, Math.min(window.innerHeight - pRect.height - pad, top));

  popover.style.left = `${Math.round(left)}px`;
  popover.style.top = `${Math.round(top)}px`;
}

function openFloatingPopover(
  key: string,
  anchor: HTMLElement,
  popover: HTMLElement,
  opts: { preferSide: "bottom" | "top"; align: "end" | "start"; offset?: number; onClose?: () => void },
): void {
  if (activePopover?.key === key) {
    closeActivePopover();
    return;
  }
  closeActivePopover();

  document.body.appendChild(popover);
  positionFloating(popover, anchor, opts);

  const onPointerDown = (ev: PointerEvent): void => {
    const target = ev.target as Node | null;
    if (target && (popover.contains(target) || anchor.contains(target))) return;
    closeActivePopover();
  };
  const onKeyDown = (ev: KeyboardEvent): void => {
    if (ev.key === "Escape") closeActivePopover();
  };
  const feed = activePanel()?.querySelector<HTMLElement>(".cmt-feed");
  const onScroll = (): void => closeActivePopover();

  window.addEventListener("pointerdown", onPointerDown, true);
  window.addEventListener("keydown", onKeyDown, true);
  window.addEventListener("resize", onScroll);
  // Only what hangs on a message moves away with the feed; the "+" button stays put.
  if (feed?.contains(anchor)) feed.addEventListener("scroll", onScroll, { passive: true });

  activePopover = {
    key,
    close: () => {
      window.removeEventListener("pointerdown", onPointerDown, true);
      window.removeEventListener("keydown", onKeyDown, true);
      window.removeEventListener("resize", onScroll);
      feed?.removeEventListener("scroll", onScroll);
      popover.remove();
      opts.onClose?.();
    },
  };
}

function triggerQuickHeartBurst(btn: HTMLElement): void {
  btn.classList.remove("popped");
  void btn.offsetWidth;
  btn.classList.add("popped");

  const prevFx = btn.querySelector(".cmt-quick-fx");
  prevFx?.remove();

  const fx = el("span", { class: "cmt-quick-fx", "aria-hidden": "true" });
  fx.appendChild(el("span", { class: "cmt-quick-ring" }));
  BURST_PARTICLES.forEach((p, i) => {
    const particle = el("span", { class: "cmt-quick-particle", text: QUICK_HEART_EMOJI });
    particle.style.setProperty("--dx", p.dx);
    particle.style.setProperty("--dy", p.dy);
    particle.style.animationDelay = `${i * 18}ms`;
    fx.appendChild(particle);
  });
  btn.appendChild(fx);

  window.setTimeout(() => {
    btn.classList.remove("popped");
    fx.remove();
  }, 700);
}

function openEmojiStripPopover(
  thread: CommentThread,
  isOwn: boolean,
  trigger: HTMLElement,
  hoverBar: HTMLElement,
  onSelect: (emoji: string) => void,
): void {
  const chosen = thread.reactions?.find((r) => r.userId === currentUser.id)?.emoji;
  const chosenNorm = chosen ? normalizeReactionEmoji(chosen) : null;
  const strip = el("div", {
    class: "cmt-react-strip",
    role: "menu",
    "aria-label": tr("comments.react"),
  });
  REACTION_EMOJI.forEach((emoji, index) => {
    const btn = el("button", {
      type: "button",
      class: `cmt-react-emoji${chosenNorm === emoji ? " active" : ""}`,
      "aria-label": tr("comments.reactWith", { emoji }),
      title: emoji,
      text: emoji,
      onclick: (ev: Event) => {
        ev.stopPropagation();
        closeActivePopover();
        onSelect(emoji);
      },
    });
    btn.style.animationDelay = `${index * 22}ms`;
    strip.appendChild(btn);
  });

  hoverBar.classList.add("open");
  trigger.classList.add("open");
  openFloatingPopover(`strip:${thread.id}`, trigger, strip, {
    preferSide: "bottom",
    align: isOwn ? "end" : "start",
    offset: 8,
    onClose: () => {
      hoverBar.classList.remove("open");
      trigger.classList.remove("open");
    },
  });
}

function openReactorsPopover(
  thread: CommentThread,
  isOwn: boolean,
  trigger: HTMLElement,
  onSelect: (emoji: string) => void,
): void {
  const reactions = thread.reactions ?? [];
  const chosen = reactions.find((r) => r.userId === currentUser.id)?.emoji;
  const chosenNorm = chosen ? normalizeReactionEmoji(chosen) : null;

  const pop = el("div", { class: "cmt-reactors-pop", role: "dialog", "aria-label": tr("comments.reactorsTitle") });

  const bar = el("div", { class: "cmt-reactors-bar", role: "group", "aria-label": tr("comments.react") });
  REACTION_EMOJI.forEach((emoji, index) => {
    const btn = el("button", {
      type: "button",
      class: `cmt-reactors-emoji${chosenNorm === emoji ? " active" : ""}`,
      "aria-label": tr("comments.reactWith", { emoji }),
      title: emoji,
      text: emoji,
      onclick: (ev: Event) => {
        ev.stopPropagation();
        closeActivePopover();
        onSelect(emoji);
      },
    });
    btn.style.animationDelay = `${index * 22}ms`;
    bar.appendChild(btn);
  });
  pop.appendChild(bar);

  const list = el("div", { class: "cmt-reactors-list" });
  if (!reactions.length) {
    list.appendChild(el("p", { class: "cmt-reactors-empty", text: tr("comments.reactorsEmpty") }));
  } else {
    const ordered = [...reactions].sort((a, b) => b.created - a.created);
    for (const user of ordered.slice(0, MAX_REACTORS)) {
      const info = el("span", { class: "cmt-reactor-info" }, [
        el("span", { class: "cmt-reactor-name", text: user.name }),
        ...(user.created ? [el("span", { class: "cmt-reactor-time", text: formatReactedAt(user.created) })] : []),
      ]);
      list.appendChild(
        el("div", { class: "cmt-reactor-row" }, [
          makeAvatar(user.name, user.avatar),
          info,
          el("span", { class: "cmt-reactor-emoji", "aria-hidden": "true", text: normalizeReactionEmoji(user.emoji) }),
        ]),
      );
    }
    if (ordered.length > MAX_REACTORS) {
      list.appendChild(
        el("p", {
          class: "cmt-reactors-empty",
          text: tr("comments.reactorsMore", { n: ordered.length - MAX_REACTORS }),
        }),
      );
    }
  }
  pop.appendChild(list);

  openFloatingPopover(`reactors:${thread.id}:${trigger.dataset.emoji ?? ""}`, trigger, pop, {
    preferSide: "top",
    align: isOwn ? "end" : "start",
    offset: 6,
  });
}

function syncReactionChips(
  thread: CommentThread,
  isOwn: boolean,
  msgRow: HTMLElement,
  chipsSlot: HTMLElement,
): void {
  const groups = groupReactions(thread.reactions);
  msgRow.classList.toggle("has-reactions", groups.length > 0);
  chipsSlot.textContent = "";
  chipsSlot.hidden = groups.length === 0;
  if (!groups.length) return;

  for (const g of groups) {
    const chip = el("button", {
      type: "button",
      class: `cmt-react-chip${g.mine ? " mine" : ""}`,
      title: tr("comments.reactorsTitle"),
      "aria-label": `${g.emoji} ${g.count}`,
      "aria-pressed": String(g.mine),
      onclick: (ev: Event) => {
        ev.stopPropagation();
        openReactorsPopover(thread, isOwn, chip, (emoji) => {
          toggleCommentReaction(thread.id, emoji);
          syncReactionChips(thread, isOwn, msgRow, chipsSlot);
        });
      },
    });
    chip.dataset.emoji = g.emoji;
    chip.appendChild(el("span", { class: "cmt-react-chip-emoji", text: g.emoji }));
    if (g.count > 1) {
      chip.appendChild(el("span", { class: "cmt-react-chip-count", text: String(g.count) }));
    }
    chipsSlot.appendChild(chip);
  }
}

function currentSubject(): { subject?: string; conceptId?: string } {
  if (draftSubject) return { subject: draftSubject };
  if (state.atlas && state.selection >= 0) {
    return {
      subject: nameOf(state.selection),
      conceptId: state.atlas.concepts[state.selection]?.id,
    };
  }
  if (state.split.open && state.split.plan) {
    const organ = nameOf(state.split.plan.ci);
    const layer = state.split.active >= 0 ? state.split.nameOfLayer(state.split.plan.layers[state.split.active]) : "";
    return {
      subject: layer ? `${organ} · ${layer}` : organ,
      conceptId: state.atlas?.concepts[state.split.plan.ci]?.id,
    };
  }
  return {};
}

export function setCommentsOpen(on: boolean, subject?: string): void {
  const wasOpen = commentsOpen;
  commentsOpen = on;
  tabStore.set(RIGHT_KEY, on ? "comments" : "");
  if (subject !== undefined) draftSubject = subject;
  if (!on) {
    closeActivePopover();
    setPinningMode(false);
  }
  const tabBtn = $("#modeComments");
  const exploreBtn = $("#modeExplore");
  tabBtn.classList.toggle("on", on);
  tabBtn.setAttribute("aria-selected", String(on));
  if (state.mode === "explore") {
    exploreBtn.classList.toggle("on", !on);
    exploreBtn.setAttribute("aria-selected", String(!on));
  }
  if (on) {
    syncInspectorForComments();
    if (!loadedFromDb) void syncCommentsFromDb();
    renderCommentsPanel(true);
    const input = document.querySelector<HTMLTextAreaElement>("#commentsPanel .cmt-pill-input");
    if (subject && input) requestAnimationFrame(() => input.focus());
  } else {
    syncInspectorForComments();
    if (wasOpen && state.mode === "explore") showInspector();
  }
}

export function syncInspectorForComments(): void {
  const panel = $("#commentsPanel");
  const inspector = $("#inspector");
  const show = commentsOpen && state.mode === "explore";
  panel.hidden = !show;
  inspector.classList.toggle("comments-mode", show);
  if (show) {
    for (const id of ["#inspectEmpty", "#fileProps", "#infoPanel", "#tag", "#splitCard", "#mirrorRef", "#wiki", "#ai"]) {
      $(id).hidden = true;
    }
    const infoBtn = $("#modeInfo");
    infoBtn.classList.remove("on");
    infoBtn.setAttribute("aria-selected", "false");
  }
  syncCommentsBadge();
}

export function syncCommentsBadge(): void {
  const openCount = listComments().filter((t) => !t.resolved).length;
  const badge = $("#commentsBadge");
  badge.textContent = openCount > 0 ? String(openCount) : "";
  badge.hidden = openCount === 0;
}

export function setPinningMode(on: boolean): void {
  pinningMode = on;
  $("#stage").classList.toggle("comment-pinning", on);
  const btn = activePanel()?.querySelector<HTMLElement>(".cmt-pill-plus");
  if (btn) {
    btn.classList.toggle("on", on);
    btn.title = tr(on ? "comments.pinTitle" : "comments.attach");
  }
}

/** Place a 3D comment pin where the user clicked on the canvas. Returns true if consumed. */
export function handleCommentCanvasClick(mesh: number, clientX: number, clientY: number): boolean {
  if (!pinningMode || !state.atlas || !state.loaded) return false;
  setPinningMode(false);
  if (mesh < 0) return true;
  const a = state.atlas;
  const e = a.elements[mesh];
  const off = state.split.offsetOf(mesh);
  const ray = state.renderer.ray(clientX, clientY);
  ray.from = [ray.from[0] - off[0], ray.from[1] - off[1], ray.from[2] - off[2]];
  const hit = surfacePoint(ray, e, state.loaded.geometry, state.renderer.clip.on ? state.renderer.clip.plane : null) ?? {
    at: [(e.b[0] + e.b[3]) / 2, (e.b[1] + e.b[4]) / 2, (e.b[2] + e.b[5]) / 2] as [number, number, number],
  };
  const ci = a.conceptOf(mesh);
  const concept = a.concepts[ci];
  pendingPin = {
    mesh: e.k,
    at: hit.at,
    subject: nameOf(ci),
    conceptId: concept.id,
  };
  draftSubject = nameOf(ci);
  if (!commentsOpen) setCommentsOpen(true);
  else renderCommentsPanel();
  requestAnimationFrame(() => {
    const input = document.querySelector<HTMLTextAreaElement>("#commentsPanel .cmt-pill-input");
    input?.focus();
  });
  return true;
}

export function renderCommentsPanel(scrollBottom = false): void {
  const panel = activePanel();
  closeActivePopover();
  syncCommentsBadge();
  if (!panel) return;

  // Preserve current draft text if re-rendering while typing
  const prevInput = panel.querySelector<HTMLTextAreaElement>(".cmt-pill-input");
  const prevDraft = prevInput?.value ?? "";

  const sorted = [...listComments()].sort((a, b) => a.created - b.created);
  panel.textContent = "";

  // Scrollable message feed
  const feed = el("div", { class: "cmt-feed" });
  if (!sorted.length) {
    feed.appendChild(
      el("div", { class: "cmt-empty" }, [
        el("span", { class: "cmt-empty-ic", html: `<svg viewBox="0 0 24 24" aria-hidden="true">${ICON.empty}</svg>` }),
        el("span", { class: "cmt-empty-txt", text: tr("comments.emptyTitle") }),
      ]),
    );
  } else {
    let lastDate = "";
    for (const thread of sorted) {
      const dateStr = formatDatePill(thread.created);
      if (dateStr !== lastDate) {
        lastDate = dateStr;
        feed.appendChild(el("div", { class: "cmt-date-sep" }, el("span", { text: dateStr })));
      }

      const isOwn = thread.author === currentUser.name;
      const msgRow = el("article", {
        class: `cmt-msg${isOwn ? " own" : ""}${thread.resolved ? " resolved" : ""}`,
      });

      const col = el("div", { class: "cmt-col" });
      const bubbleWrap = el("div", { class: "cmt-bubble-wrap" });
      const bubble = el("div", { class: "cmt-bubble" });

      if (!isOwn) {
        const bubbleTop = el("div", { class: "cmt-bubble-top" });
        bubbleTop.appendChild(el("b", { class: "cmt-author", text: thread.author }));
        bubble.append(bubbleTop);
      }

      const files = thread.attachments ?? [];
      if (files.length) {
        bubble.append(renderAttachments(files));
        bubble.classList.toggle("bare", !thread.text && isOwn && onlyImages(files));
      }
      const body = thread.text ? el("p", { class: "cmt-body", text: thread.text }) : "";

      // Bottom-right time + circular check icon (matching sample style)
      const statusRow = el("div", { class: "cmt-bubble-meta" });
      const checkBtn = el("button", {
        type: "button",
        class: `cmt-check-ic${thread.resolved ? " on" : ""}`,
        title: tr(thread.resolved ? "comments.reopen" : "comments.resolve"),
        html: `<svg viewBox="0 0 24 24" aria-hidden="true">${ICON.checkCircle}</svg>`,
        onclick: (ev: Event) => {
          ev.stopPropagation();
          toggleResolveComment(thread.id);
          renderCommentsPanel();
          renderCommentPins();
        },
      });
      const timeWrap = el("span", { class: "cmt-time-wrap" }, [
        el("time", { text: formatClock(thread.created) }),
        checkBtn,
      ]);
      statusRow.append(timeWrap);

      const chipsSlot = el("div", { class: "cmt-reactions", hidden: "true" });

      // Quick heart reaction button on bottom corner of bubble (like MyOffice)
      const quickHeart = el(
        "button",
        {
          type: "button",
          tabindex: "-1",
          class: `cmt-quick-react${isOwn ? " mine" : " theirs"}`,
          title: tr("comments.reactWith", { emoji: QUICK_HEART_EMOJI }),
          "aria-label": tr("comments.reactWith", { emoji: QUICK_HEART_EMOJI }),
          onclick: (ev: Event) => {
            ev.stopPropagation();
            triggerQuickHeartBurst(quickHeart);
            toggleCommentReaction(thread.id, QUICK_HEART_EMOJI);
            syncReactionChips(thread, isOwn, msgRow, chipsSlot);
          },
        },
        el("span", { class: "cmt-quick-glyph", text: QUICK_HEART_EMOJI }),
      );

      bubble.append(body, statusRow, quickHeart);

      // Floating hover action pill next to bubble: [ Smile | Reply | Delete ]
      const hoverBar = el("div", {
        class: "cmt-hover-bar",
        role: "toolbar",
        "aria-label": tr("comments.quickActions"),
      });
      const reactBtn = el("button", {
        type: "button",
        class: "cmt-hover-btn",
        title: tr("comments.react"),
        "aria-label": tr("comments.react"),
        html: `<svg viewBox="0 0 24 24" aria-hidden="true">${ICON.smile}</svg>`,
        onclick: (ev: Event) => {
          ev.stopPropagation();
          openEmojiStripPopover(thread, isOwn, reactBtn, hoverBar, (emoji) => {
            toggleCommentReaction(thread.id, emoji);
            syncReactionChips(thread, isOwn, msgRow, chipsSlot);
          });
        },
      });
      const replyBtn = el("button", {
        type: "button",
        class: "cmt-hover-btn",
        title: tr("comments.reply"),
        "aria-label": tr("comments.reply"),
        html: `<svg viewBox="0 0 24 24" aria-hidden="true">${ICON.reply}</svg>`,
        onclick: (ev: Event) => {
          ev.stopPropagation();
          if (expanded.has(thread.id)) expanded.delete(thread.id);
          else expanded.add(thread.id);
          renderCommentsPanel();
        },
      });
      const deleteBtn = el("button", {
        type: "button",
        class: "cmt-hover-btn danger",
        title: tr("practice.delete"),
        "aria-label": tr("practice.delete"),
        html: `<svg viewBox="0 0 24 24" aria-hidden="true">${ICON.trash}</svg>`,
        onclick: (ev: Event) => {
          ev.stopPropagation();
          deleteCommentThread(thread.id);
          renderCommentsPanel();
          renderCommentPins();
        },
      });
      hoverBar.append(el("div", { class: "cmt-hover-pill" }, [reactBtn, replyBtn, deleteBtn]));

      bubbleWrap.append(bubble, hoverBar);
      col.append(bubbleWrap, chipsSlot);
      syncReactionChips(thread, isOwn, msgRow, chipsSlot);

      // Reply counter / expanded replies
      const isExp = expanded.has(thread.id);
      if (thread.replies.length > 0 && !isExp) {
        col.appendChild(
          el("button", {
            type: "button",
            class: "cmt-replies-btn",
            text: tr("comments.replies", { n: thread.replies.length }),
            onclick: () => {
              expanded.add(thread.id);
              renderCommentsPanel();
            },
          }),
        );
      }

      if (isExp) {
        const repliesWrap = el("div", { class: "cmt-replies" });
        for (const rep of thread.replies) {
          repliesWrap.appendChild(
            el("div", { class: "cmt-reply" }, [
              makeAvatar(rep.author, rep.avatar),
              el("div", { class: "cmt-reply-bubble" }, [
                el("div", { class: "cmt-reply-top" }, [
                  el("b", { text: rep.author }),
                  el("time", { text: formatClock(rep.created) }),
                ]),
                el("p", { text: rep.text }),
              ]),
            ]),
          );
        }
        const replyRow = el("div", { class: "cmt-reply-write" });
        const replyInput = el("input", { type: "text", placeholder: tr("comments.replyPh") });
        const replySend = el("button", {
          type: "button",
          class: "cmt-reply-send",
          title: tr("comments.reply"),
          html: `<svg viewBox="0 0 24 24" aria-hidden="true">${ICON.send}</svg>`,
        });
        const submitReply = (): void => {
          if (!addCommentReply(thread.id, replyInput.value)) return;
          expanded.add(thread.id);
          renderCommentsPanel();
        };
        replySend.addEventListener("click", submitReply);
        replyInput.addEventListener("keydown", (e) => {
          e.stopPropagation();
          if (e.key === "Enter" && !e.isComposing) {
            e.preventDefault();
            submitReply();
          }
        });
        replyRow.append(replyInput, replySend);
        repliesWrap.appendChild(replyRow);
        col.appendChild(repliesWrap);
      }

      if (!isOwn) msgRow.append(makeAvatar(thread.author, thread.avatar));
      msgRow.append(col);
      feed.appendChild(msgRow);
    }
  }

  // Bottom-pinned unified white floating pill bar: [ + | input | send ] (no smiley), with waiting files above it
  const ctx = pendingPin
    ? { subject: pendingPin.subject, conceptId: pendingPin.conceptId }
    : currentSubject();
  const dock = el("div", { class: "cmt-dock" });
  const tray = el("div", { class: "cmt-tray" });
  const pill = el("div", { class: "cmt-pill" });

  const plusBtn = el("button", {
    type: "button",
    class: `cmt-pill-plus${pinningMode ? " on" : ""}`,
    title: tr(pinningMode ? "comments.pinTitle" : "comments.attach"),
    "aria-label": tr("comments.attach"),
    "aria-haspopup": "menu",
    "aria-expanded": "false",
    html: `<svg viewBox="0 0 24 24" aria-hidden="true">${ICON.plus}</svg>`,
    onclick: () => {
      if (pinningMode) {
        setPinningMode(false);
        return;
      }
      const menu = attachMenu(closeActivePopover, () => {
        setPinningMode(true);
        toast(tr("comments.pinTitle"));
      });
      const showOpen = (open: boolean): void => {
        plusBtn.classList.toggle("open", open);
        plusBtn.setAttribute("aria-expanded", String(open));
      };
      showOpen(true);
      openFloatingPopover("attach", plusBtn, menu, { preferSide: "top", align: "start", offset: 14, onClose: () => showOpen(false) });
      menu.querySelector("button")?.focus({ preventScroll: true });
    },
  });

  const input = el("textarea", {
    class: "cmt-pill-input",
    rows: "1",
  });
  input.value = prevDraft;

  const sendBtn = el("button", {
    type: "button",
    class: "cmt-pill-send",
    title: tr("comments.post"),
    "aria-label": tr("comments.post"),
    html: `<svg viewBox="0 0 24 24" aria-hidden="true">${ICON.send}</svg>`,
  });

  const syncInput = (): void => {
    const ready = !isUploading() && (Boolean(input.value.trim()) || stagedCount() > 0);
    sendBtn.disabled = !ready;
    sendBtn.classList.toggle("ready", ready);
    plusBtn.disabled = isUploading();
    input.readOnly = isUploading();
    input.placeholder = tr(stagedCount() ? "comments.captionPh" : "comments.writePh");
    input.style.height = "auto";
    input.style.height = `${Math.min(110, Math.max(24, input.scrollHeight))}px`;
  };

  const submitNew = async (): Promise<void> => {
    if (isUploading()) return;
    const pin = pendingPin;
    const opts: ThreadOptions = {
      subject: ctx.subject,
      conceptId: ctx.conceptId,
      ...(pin ? { pin: { mesh: pin.mesh, at: pin.at } } : {}),
    };
    let created: CommentThread | null;
    if (stagedCount()) {
      // The comment stays where it was written, even if another structure is picked during the upload.
      const key = contextKey();
      const text = input.value;
      const attachments = await uploadStaged();
      if (!attachments) return;
      created = newThread(text, { ...opts, attachments });
      if (!(await postThread(key, created))) {
        showNotice(tr("comments.notSaved"));
        return;
      }
      addThread(key, created);
      clearStaged();
    } else {
      created = createCommentThread(input.value, opts);
    }
    if (!created) return;
    // The panel may have been drawn again since: clear the field that is there now.
    const field = activePanel()?.querySelector<HTMLTextAreaElement>(".cmt-pill-input") ?? input;
    field.value = "";
    if (pendingPin === pin) pendingPin = null;
    draftSubject = null;
    activeThreadId = created.id;
    renderCommentsPanel(true);
    renderCommentPins();
    requestAnimationFrame(() => {
      const nextInput = activePanel()?.querySelector<HTMLTextAreaElement>(".cmt-pill-input");
      nextInput?.focus();
    });
  };

  sendBtn.addEventListener("click", () => void submitNew());
  input.addEventListener("input", syncInput);
  input.addEventListener("keydown", (e) => {
    e.stopPropagation();
    if (e.key === "Enter" && !e.shiftKey && !e.isComposing) {
      e.preventDefault();
      void submitNew();
    }
  });
  input.addEventListener("paste", (e) => {
    const files = e.clipboardData?.files;
    if (!files?.length) return;
    e.preventDefault();
    stageFiles(files);
  });
  const syncDock = (): void => {
    renderTray(tray);
    syncInput();
  };
  onStagedChange(syncDock);
  syncDock();

  pill.append(plusBtn, input, sendBtn);
  dock.append(tray, pill);
  panel.append(feed, dock);

  if (scrollBottom) {
    requestAnimationFrame(() => {
      feed.scrollTop = feed.scrollHeight;
    });
  }
}

// ---- 3D pinned comment bubbles on the stage ----

function ensurePinLayer(): HTMLElement {
  if (!pinLayer) {
    pinLayer = el("div", { class: "cmt-pins", id: "commentPins" });
    $("#stage").appendChild(pinLayer);
  }
  return pinLayer;
}

function meshIndexOf(key: string): number {
  if (meshLookup?.atlas !== state.atlas) {
    meshLookup = { atlas: state.atlas, map: new Map(state.atlas?.elements.map((e, i) => [e.k, i])) };
  }
  return meshLookup.map.get(key) ?? -1;
}

export function renderCommentPins(): void {
  const layer = ensurePinLayer();
  layer.textContent = "";
  const pinned = listComments().filter((t) => t.pin && !t.resolved);
  pinned.forEach((t, idx) => {
    const btn = el("button", {
      type: "button",
      class: `cmt-pin-bubble${t.id === activeThreadId ? " on" : ""}`,
      "data-cmt": t.id,
      title: `${t.author}: ${t.text || (t.attachments ?? []).map((a) => a.name).join(", ")}`,
      text: String(idx + 1),
      onclick: (ev: Event) => {
        ev.stopPropagation();
        activeThreadId = t.id;
        expanded.add(t.id);
        setCommentsOpen(true);
      },
    });
    layer.appendChild(btn);
  });
  positionCommentPins();
}

export function positionCommentPins(): void {
  if (!pinLayer) return;
  const show = state.mode === "explore" && Boolean(state.atlas);
  pinLayer.hidden = !show;
  if (!show) return;
  const r = state.renderer;
  const pinned = listComments().filter((t) => t.pin && !t.resolved);
  for (const t of pinned) {
    const btn = pinLayer.querySelector<HTMLElement>(`[data-cmt="${t.id}"]`);
    if (!btn || !t.pin) continue;
    const mesh = meshIndexOf(t.pin.mesh);
    if (mesh < 0 || !r.visible[mesh]) {
      btn.hidden = true;
      continue;
    }
    const off = state.split.offsetOf(mesh);
    const p = r.project([t.pin.at[0] + off[0], t.pin.at[1] + off[1], t.pin.at[2] + off[2]]);
    if (!p) {
      btn.hidden = true;
      continue;
    }
    btn.hidden = false;
    btn.style.transform = `translate(${p[0].toFixed(1)}px, ${p[1].toFixed(1)}px) translate(-50%, -100%)`;
  }
}

/** They were open when this tab was reloaded. */
let wereOpen = false;
/** Once the atlas is there: open them again. */
export function resumeComments(): void {
  if (wereOpen && state.mode === "explore") setCommentsOpen(true);
  wereOpen = false;
}

export function bindCommentsUI(): void {
  wereOpen = tabStore.get(RIGHT_KEY) === "comments";
  $("#modeComments").addEventListener("click", () => {
    if (state.mode !== "explore") {
      $("#modeExplore").click();
    }
    setCommentsOpen(!commentsOpen);
  });
  $("#modeExplore").addEventListener("click", () => {
    if (commentsOpen) setCommentsOpen(false);
  });
  syncCommentsBadge();
  renderCommentPins();
}
