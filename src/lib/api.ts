import type { Account } from "./types";

declare global {
  interface Window {
    AMS_PUSH_SERVER?: string;
    AMS?: { notifyDm?: (from: string, preview: string, threadId: string) => Promise<boolean> };
    Capacitor?: {
      isNativePlatform?: () => boolean;
      Plugins?: Record<string, any>;
    };
  }
}

// Base URL of the push Worker. Empty means push is not configured yet and the
// app falls back to in-page alerts only.
export const PUSH_SERVER: string =
  (typeof window !== "undefined" && window.AMS_PUSH_SERVER) || "";

export function apiBase(): string {
  return (PUSH_SERVER || "").replace(/\/$/, "");
}

export interface ApiOptions {
  method?: string;
  body?: unknown;
  token?: string | null;
}

export function apiFetch(path: string, opts: ApiOptions = {}): Promise<Response> {
  const headers: Record<string, string> = {};
  if (opts.token) headers.Authorization = "Bearer " + opts.token;
  if (opts.body !== undefined) headers["Content-Type"] = "application/json";
  return fetch(apiBase() + path, {
    method: opts.method || "GET",
    headers,
    body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
  });
}

export interface LoginResult {
  ok: boolean;
  error?: string;
  token?: string;
  email?: string;
}

export async function loginRequest(email: string, password: string): Promise<LoginResult> {
  if (!apiBase()) return { ok: false, error: "Push server not configured" };
  try {
    const r = await fetch(apiBase() + "/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email, password }),
    });
    const body = await r.json().catch(() => ({}));
    if (!r.ok || !body.token) {
      return { ok: false, error: r.status === 401 ? "Wrong email or password" : "Sign in failed" };
    }
    return { ok: true, token: body.token, email: body.email };
  } catch {
    return { ok: false, error: "Could not reach the server" };
  }
}

export function logoutRequest(token: string): Promise<unknown> {
  if (!token || !apiBase()) return Promise.resolve();
  return fetch(apiBase() + "/logout", {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: "Bearer " + token },
    body: "{}",
  }).catch(() => undefined);
}

export interface SaveResult {
  ok: boolean;
  error?: string;
  data?: any;
}

async function saveJson(path: string, body: unknown, token: string): Promise<SaveResult> {
  if (!apiBase()) return { ok: false, error: "Push server not configured" };
  try {
    const r = await fetch(apiBase() + path, {
      method: "PATCH",
      headers: { "Content-Type": "application/json", Authorization: "Bearer " + token },
      body: JSON.stringify(body),
    });
    const data = await r.json().catch(() => ({}));
    if (!r.ok) return { ok: false, error: String(data.error || "Save failed") };
    return { ok: true, data };
  } catch {
    return { ok: false, error: "Could not reach the server" };
  }
}

export function patchAccount(token: string, body: Record<string, unknown>): Promise<SaveResult> {
  return saveJson("/account", body, token);
}

export async function fetchAccount(token: string): Promise<Account | null> {  if (!apiBase() || !token) return null;
  try {
    const r = await fetch(apiBase() + "/account", {
      headers: { Authorization: "Bearer " + token },
    });
    if (!r.ok) return null;
    const data = await r.json();
    if (!data || !data.email) return null;
    return data as Account;
  } catch {
    return null;
  }
}

export function patchServer(token: string, id: string, body: Record<string, unknown>): Promise<SaveResult> {
  return saveJson("/servers/" + encodeURIComponent(id), body, token);
}

export async function uploadAvatar(token: string, file: File): Promise<SaveResult> {
  if (!apiBase()) return { ok: false, error: "Push server not configured" };
  try {
    const form = new FormData();
    form.append("file", file);
    const r = await fetch(apiBase() + "/account/picture", {
      method: "POST",
      headers: { Authorization: "Bearer " + token },
      body: form,
    });
    const data = await r.json().catch(() => ({}));
    if (!r.ok) return { ok: false, error: String(data.error || "Upload failed") };
    return { ok: true, data };
  } catch {
    return { ok: false, error: "Could not reach the server" };
  }
}
export async function removeAvatar(token: string): Promise<SaveResult> {
  if (!apiBase()) return { ok: false, error: "Push server not configured" };
  try {
    const r = await fetch(apiBase() + "/account/picture", {
      method: "DELETE",
      headers: { Authorization: "Bearer " + token },
    });
    const data = await r.json().catch(() => ({}));
    if (!r.ok) return { ok: false, error: String(data.error || "Remove failed") };
    return { ok: true, data };
  } catch {
    return { ok: false, error: "Could not reach the server" };
  }
}

export async function registerRequest(
  name: string,
  email: string,
  password: string,
): Promise<SaveResult> {
  if (!apiBase()) return { ok: false, error: "Push server not configured" };
  try {
    const r = await fetch(apiBase() + "/register", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name, email, password }),
    });
    const data = await r.json().catch(() => ({}));
    if (!r.ok) return { ok: false, error: String(data.error || "Could not create the account") };
    return { ok: true, data };
  } catch {
    return { ok: false, error: "Could not reach the server" };
  }
}

export interface CustomEmoji {
  id: string;
  name: string;
  canDelete?: boolean;
  uploaderId?: string;
  uploaderName?: string;
  createdAt?: string;
}

export interface EmojiLibrary {
  emojis: CustomEmoji[];
  uploadRoles: string[];
  canUpload: boolean;
  canManage: boolean;
}

// The site's library read carries the upload policy and the viewer's rights,
// so one request covers the picker, the settings list and the permissions.
export async function fetchEmojiLibrary(token: string): Promise<EmojiLibrary> {
  const empty: EmojiLibrary = { emojis: [], uploadRoles: [], canUpload: false, canManage: false };
  if (!apiBase() || !token) return empty;
  try {
    const r = await fetch(apiBase() + "/emojis", { headers: { Authorization: "Bearer " + token } });
    if (!r.ok) return empty;
    const data = await r.json();
    return {
      emojis: Array.isArray(data.emojis) ? data.emojis : [],
      uploadRoles: Array.isArray(data.uploadRoles) ? data.uploadRoles.map(String) : [],
      canUpload: !!data.canUpload,
      canManage: !!data.canManage,
    };
  } catch {
    return empty;
  }
}

export async function fetchEmojis(token: string): Promise<CustomEmoji[]> {
  return (await fetchEmojiLibrary(token)).emojis;
}

export function emojiImageUrl(id: string, token: string): string {
  return apiBase() + "/emojis/" + encodeURIComponent(id) + "?token=" + encodeURIComponent(token);
}

export async function uploadEmoji(token: string, name: string, file: File): Promise<SaveResult> {
  if (!apiBase()) return { ok: false, error: "Push server not configured" };
  try {
    const form = new FormData();
    form.set("name", name);
    form.set("file", file);
    const r = await fetch(apiBase() + "/emojis", {
      method: "POST",
      headers: { Authorization: "Bearer " + token },
      body: form,
    });
    const data = await r.json().catch(() => ({}));
    if (!r.ok) return { ok: false, error: String(data.error || "Could not add the emoji") };
    return { ok: true, data };
  } catch {
    return { ok: false, error: "Could not reach the server" };
  }
}

export async function deleteEmoji(token: string, id: string): Promise<SaveResult> {
  if (!apiBase()) return { ok: false, error: "Push server not configured" };
  try {
    const r = await fetch(apiBase() + "/emojis/" + encodeURIComponent(id), {
      method: "DELETE",
      headers: { Authorization: "Bearer " + token },
    });
    const data = await r.json().catch(() => ({}));
    if (!r.ok) return { ok: false, error: String(data.error || "Could not remove the emoji") };
    return { ok: true, data };
  } catch {
    return { ok: false, error: "Could not reach the server" };
  }
}

export async function saveEmojiPermissions(token: string, uploadRoles: string[]): Promise<SaveResult> {
  if (!apiBase()) return { ok: false, error: "Push server not configured" };
  try {
    const r = await fetch(apiBase() + "/emojis/settings", {
      method: "PATCH",
      headers: { "Content-Type": "application/json", Authorization: "Bearer " + token },
      body: JSON.stringify({ uploadRoles }),
    });
    const data = await r.json().catch(() => ({}));
    if (!r.ok) return { ok: false, error: String(data.error || "Could not save permissions") };
    return { ok: true, data };
  } catch {
    return { ok: false, error: "Could not reach the server" };
  }
}

export type ReactionKind = "message" | "post" | "reply";

export interface ReactionSummary {
  id: string;
  emoji: string;
  count: number;
  mine: boolean;
}

export type ReactionMap = Record<string, ReactionSummary[]>;

export interface ReactionMember {
  id: string;
  name: string;
  isYou: boolean;
}

export interface ReactionMembersPage {
  members: ReactionMember[];
  next: string | null;
}

// The site buckets reactions by "<kind>:<id>", never by a bare row id.
export function reactionTarget(kind: ReactionKind, id: string): string {
  return kind + ":" + id;
}

export async function fetchReactions(
  token: string,
  thread: string,
  targets: string[],
): Promise<ReactionMap> {
  if (!apiBase() || !token || !thread || !targets.length) return {};
  const unique = Array.from(new Set(targets));
  const merged: ReactionMap = {};
  try {
    for (let start = 0; start < unique.length; start += 100) {
      const q = new URLSearchParams({
        thread,
        targets: unique.slice(start, start + 100).join(","),
      });
      const r = await fetch(apiBase() + "/reactions?" + q.toString(), {
        headers: { Authorization: "Bearer " + token },
      });
      if (!r.ok) continue;
      const data = await r.json();
      if (data && data.reactions) Object.assign(merged, data.reactions);
    }
    return merged;
  } catch {
    return merged;
  }
}

export async function setReaction(
  token: string,
  thread: string,
  target: string,
  emoji: string,
  active: boolean,
): Promise<ReactionMap | null> {
  if (!apiBase()) return null;
  try {
    const r = await fetch(apiBase() + "/reactions", {
      method: "PUT",
      headers: { "Content-Type": "application/json", Authorization: "Bearer " + token },
      body: JSON.stringify({ thread, target, emoji, active }),
    });
    if (!r.ok) return null;
    const data = await r.json();
    return data && data.reactions ? data.reactions : {};
  } catch {
    return null;
  }
}

export async function fetchReactionMembers(
  token: string,
  thread: string,
  target: string,
  reactionId: string,
  after?: string | null,
): Promise<ReactionMembersPage | null> {
  if (!apiBase() || !token) return null;
  try {
    const q = new URLSearchParams({ thread, targets: target, reaction: reactionId });
    if (after) q.set("after", after);
    const r = await fetch(apiBase() + "/reactions?" + q.toString(), {
      headers: { Authorization: "Bearer " + token },
    });
    if (!r.ok) return null;
    const data = await r.json();
    return {
      members: Array.isArray(data.members) ? data.members : [],
      next: data.next || null,
    };
  } catch {
    return null;
  }
}

export async function requestPasswordReset(email: string): Promise<SaveResult> {
  if (!apiBase()) return { ok: false, error: "Push server not configured" };
  try {
    const r = await fetch(apiBase() + "/password-reset", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email }),
    });
    const data = await r.json().catch(() => ({}));
    if (!r.ok) return { ok: false, error: String(data.error || "Could not send the reset link") };
    return { ok: true, data };
  } catch {
    return { ok: false, error: "Could not reach the server" };
  }
}

export async function postTyping(token: string, thread: string, name: string): Promise<void> {
  if (!apiBase() || !token) return;
  try {
    await fetch(apiBase() + "/typing", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: "Bearer " + token },
      body: JSON.stringify({ thread, name }),
    });
  } catch {
    // typing is best-effort
  }
}

export function typingSocketUrl(thread: string, token: string, name: string): string | null {
  const base = apiBase();
  if (!base || !thread || !token) return null;
  const ws = base.replace(/^http/i, "ws");
  return (
    ws +
    "/typing/ws?thread=" +
    encodeURIComponent(thread) +
    "&token=" +
    encodeURIComponent(token) +
    "&name=" +
    encodeURIComponent(name)
  );
}

export async function fetchTyping(token: string, thread: string): Promise<string[]> {  if (!apiBase() || !token) return [];
  try {
    const r = await fetch(apiBase() + "/typing?thread=" + encodeURIComponent(thread), {
      headers: { Authorization: "Bearer " + token },
    });
    if (!r.ok) return [];
    const data = await r.json();
    return Array.isArray(data.names) ? data.names.map(String) : [];
  } catch {
    return [];
  }
}
