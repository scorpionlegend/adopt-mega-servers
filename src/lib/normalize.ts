import type { Category, Message, Role, Thread } from "./types";

type Any = Record<string, any>;

function tagNames(tags: unknown): string[] {
  if (!Array.isArray(tags)) return [];
  return tags
    .map((g) => String((g && (g as Any).name) || g || ""))
    .filter(Boolean);
}

export interface NormalizedThreads {
  threads: Thread[];
  categories: Category[];
}

// The website's /api/messages returns { me, team, groups, contacts, latestPing }.
export function normalizeThreads(
  payload: Any | null,
  applyReadMark: (id: string, unread: number) => number,
): NormalizedThreads {
  const out: Thread[] = [];
  if (!payload || typeof payload !== "object") return { threads: out, categories: [] };

  const categories: Category[] = (payload.categories || []).map((c: Any) => ({
    id: String(c.id || ""),
    name: String(c.name || "Category"),
  }));

  const preview = (lm: Any, fallbackAuthor?: string): Message[] => {
    if (!lm) return [];
    return [
      {
        id: String(lm.id || "last"),
        author: lm.fromMe ? "You" : String(lm.senderName || fallbackAuthor || "Them"),
        mine: !!lm.fromMe,
        text: String(lm.body || ""),
        ts: lm.createdAt || Date.now(),
      },
    ];
  };

  if (payload.team) {
    out.push({
      id: "site-team",
      remoteId: "team",
      kind: "channel",
      chanKind: "TEXT",
      name: "Team Chat",
      sub: "Hosts & admins",
      unread: applyReadMark("site-team", Number(payload.team.unread || 0) || 0),
      messages: preview(payload.team.lastMessage),
    });
  }

  (payload.groups || []).forEach((g: Any) => {
    const chanKind =
      g.kind === "ANNOUNCEMENT"
        ? "ANNOUNCEMENT"
        : !g.kind || g.kind === "TEXT" || g.kind === "PRIVATE"
          ? "TEXT"
          : "FORUM";
    out.push({
      id: "site-g-" + g.id,
      remoteId: "g-" + g.id,
      kind: "channel",
      chanKind,
      categoryId: g.categoryId ? String(g.categoryId) : "",
      name: String(g.name || "Channel"),
      sub: g.kind === "ANNOUNCEMENT" ? "Announcement" : "Channel",
      unread: applyReadMark("site-g-" + g.id, Number(g.unread || 0) || 0),
      messages: preview(g.lastMessage),
    });
  });

  (payload.contacts || []).forEach((c: Any) => {
    out.push({
      id: "site-" + c.id,
      remoteId: String(c.id),
      userId: String(c.id),
      avatarVersion: c.avatarVersion ?? null,
      kind: "dm",
      name: String(c.name || "Conversation"),
      sub: "Direct message",
      role: String(c.role || "USER").toUpperCase() as Role,
      unread: applyReadMark("site-" + c.id, Number(c.unread || 0) || 0),
      messages: preview(c.lastMessage, c.name),
    });
  });

  return { threads: out, categories };
}

// A thread's messages come from /api/messages/{threadId} as { messages, group }.
export function normalizeMessages(payload: Any | null, meId: string | null): Message[] {
  const list = (payload && (payload.messages || payload.posts)) || [];
  if (!Array.isArray(list)) return [];
  return list.map((m: Any, i: number) => {
    const sender = m.sender || {};
    const role = String(sender.role || "USER").toUpperCase() as Role;
    const ann = m.announcement;
    const replies =
      m.replyCount != null
        ? m.replyCount
        : m.replies != null
          ? m.replies
          : (m._count && m._count.replies) || 0;
    return {
      id: String(m.id || "m" + i),
      author: String(sender.name || "Them"),
      userId: m.senderId ? String(m.senderId) : undefined,
      avatarVersion: sender.avatarVersion ?? null,
      role,
      announcement: !!ann,
      command: ann && typeof ann === "object" ? String(ann.command || "") : "",
      mine: !!(meId && m.senderId === meId),
      text: String(m.body || ""),
      title: String(m.title || ""),
      tags: tagNames(m.tags),
      replies: Number(replies) || 0,
      ts: m.createdAt || Date.now(),
    };
  });
}

// Forum posts live at /api/forums/{groupId}/posts, not /api/messages.
// Accept the common key spellings rather than one fixed shape.
export function normalizePosts(payload: Any | null, meId: string | null): Message[] {
  let list: any = payload;
  if (payload && !Array.isArray(payload)) {
    list = payload.posts || payload.messages || payload.items || payload.data || [];
  }
  if (!Array.isArray(list)) return [];
  return list.map((p: Any, i: number) => {
    const author = p.author || p.sender || p.user || {};
    const tags = p.tags || p.labels || [];
    const replies =
      p.replyCount != null
        ? p.replyCount
        : p.replies != null
          ? p.replies
          : (p._count && p._count.replies) || 0;
    return {
      id: String(p.id || "p" + i),
      author: String(author.name || author.username || p.authorName || "Them"),
      mine: !!(meId && (p.authorId === meId || author.id === meId)),
      title: String(p.title || p.name || ""),
      text: String(p.body || p.content || p.text || ""),
      tags: tagNames(tags),
      replies: Number(replies) || 0,
      ts: p.createdAt || p.created_at || Date.now(),
    };
  });
}

export function messageSignature(list: Message[]): string {
  return list.map((m) => m.id + ":" + m.text).join("|");
}
