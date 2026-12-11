import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { apiFetch, apiBase, fetchAccount, fetchTyping, loginRequest, logoutRequest, postTyping, typingSocketUrl } from "../lib/api";
import { messageSignature, normalizeMessages, normalizePosts, normalizeThreads } from "../lib/normalize";
import { loadStore, saveStore } from "../lib/storage";
import type {
  Account,
  Auth,
  Category,
  Message,
  Prefs,
  PrefKey,
  Server,
  ServersPayload,
  Thread,
} from "../lib/types";
import {
  canNotify,
  ensureNativeChannel,
  nativeNotifications,
  notifyBlockedMessage,
  notifyDm as notifyDmRequest,
  notifyPermission,
  showNotification,
  subscribePush,
  syncPrefs,
  unsubscribePush,
} from "../lib/notifications";

export type TabName = "servers" | "messages" | "account";
export type ServerFilter = "all" | "online" | "offline";

const SYNC_MS = 15000;

interface AppApi {
  tab: TabName;
  setTab: (t: TabName) => void;

  servers: Server[];
  serversSummary: string;
  snapshotNote: string;
  serversOffline: boolean;
  serversBusy: boolean;
  filter: ServerFilter;
  setFilter: (f: ServerFilter) => void;
  query: string;
  setQuery: (q: string) => void;
  loadServers: () => Promise<void>;

  threads: Thread[];
  categories: Category[];
  msgQuery: string;
  setMsgQuery: (q: string) => void;
  unreadTotal: number;

  auth: Auth | null;
  account: Account | null;
  reloadAccount: () => Promise<void>;
  meId: string | null;
  login: (email: string, password: string) => Promise<{ ok: boolean; error?: string }>;
  logout: () => Promise<void>;

  activeThread: Thread | null;
  openThread: (id: string) => void;
  closeThread: () => void;
  refreshThread: (silent?: boolean) => Promise<void>;
  threadUpdatedAt: number | null;

  activePost: string | null;
  openPost: (postId: string) => void;
  closePost: () => void;
  postDetail: PostDetailState;
  sendReply: (text: string) => Promise<void>;

  newPostOpen: boolean;
  openNewPost: () => void;
  closeNewPost: () => void;
  submitNewPost: (input: { title: string; body: string; tags: string }) => Promise<string | null>;

  sendMessage: (text: string) => Promise<void>;
  editMessage: (id: string, body: string) => Promise<void>;
  deleteMessage: (id: string) => Promise<void>;

  typing: string[];
  notifyTyping: () => void;

  alerts: boolean;
  toggleAlerts: () => Promise<void>;
  prefs: Prefs;
  togglePref: (k: PrefKey) => void;
  testNotification: () => Promise<void>;

  installPrompt: Event | null;
  installApp: () => void;
  canInstall: boolean;

  toast: (msg: string) => void;
  toastMessage: string;

  refreshView: (name: TabName) => Promise<void>;
}

export interface PostDetailState {
  loading: boolean;
  error: string | null;
  title: string;
  sub: string;
  data: {
    id: string;
    title: string;
    tags: string[];
    author: string;
    ts: number;
    body: string;
    replies: { id: string; author: string; text: string; ts: number }[];
  } | null;
}

const Ctx = createContext<AppApi | null>(null);

export function useApp(): AppApi {
  const v = useContext(Ctx);
  if (!v) throw new Error("useApp must be used inside AppProvider");
  return v;
}

export function AppProvider({ children }: { children: ReactNode }) {
  const [tab, setTabState] = useState<TabName>("servers");
  const [servers, setServers] = useState<Server[]>([]);
  const [serversSummary, setServersSummary] = useState("Loading servers...");
  const [snapshotNote, setSnapshotNote] = useState("");
  const [serversOffline, setServersOffline] = useState(false);
  const [serversBusy, setServersBusy] = useState(false);
  const [filter, setFilter] = useState<ServerFilter>("all");
  const [query, setQuery] = useState("");

  const [threads, setThreads] = useState<Thread[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [msgQuery, setMsgQuery] = useState("");
  const [activeThreadId, setActiveThreadId] = useState<string | null>(null);
  const [threadUpdatedAt, setThreadUpdatedAt] = useState<number | null>(null);
  const [typing, setTyping] = useState<string[]>([]);

  const [auth, setAuth] = useState<Auth | null>(null);
  const [meId, setMeId] = useState<string | null>(null);
  const [account, setAccount] = useState<Account | null>(null);

  const [activePost, setActivePost] = useState<string | null>(null);
  const [postDetail, setPostDetail] = useState<PostDetailState>({
    loading: false,
    error: null,
    title: "Post",
    sub: "Forum",
    data: null,
  });
  const [newPostOpen, setNewPostOpen] = useState(false);

  const [alerts, setAlerts] = useState(false);
  const [prefs, setPrefs] = useState<Prefs>({ open: true, close: true, refresh: false, dm: true });

  const [installPrompt, setInstallPrompt] = useState<Event | null>(null);
  const [toastMessage, setToastMessage] = useState("");
  const toastTimer = useRef<number | null>(null);

  const readMarks = useRef<Record<string, number>>({});
  const threadsRef = useRef<Thread[]>(threads);
  const authRef = useRef<Auth | null>(null);
  const meIdRef = useRef<string | null>(null);
  const accountRef = useRef<Account | null>(null);
  const activeThreadRef = useRef<string | null>(null);
  const activePostRef = useRef<string | null>(null);
  const alertsRef = useRef(false);
  const prefsRef = useRef(prefs);
  const tabRef = useRef<TabName>("servers");

  threadsRef.current = threads;
  authRef.current = auth;
  meIdRef.current = meId;
  accountRef.current = account;
  activeThreadRef.current = activeThreadId;
  activePostRef.current = activePost;
  alertsRef.current = alerts;
  prefsRef.current = prefs;
  tabRef.current = tab;

  const toast = useCallback((msg: string) => {
    setToastMessage(msg);
    if (toastTimer.current) window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToastMessage(""), 1900);
  }, []);

  const applyReadMark = useCallback((id: string, unread: number): number => {
    const marks = readMarks.current;
    const mark = marks[id];
    if (mark == null) return unread;
    if (unread <= mark) return 0;
    delete marks[id];
    return unread;
  }, []);

  /* ---------------- servers ---------------- */

  const checkStatusChanges = useCallback(
    (next: Server[]) => {
      const saved = loadStore();
      const prev = saved.statuses || null;
      const now: Record<string, string> = {};
      next.forEach((s) => {
        now[s.id] = s.status;
      });
      if (prev && alertsRef.current) {
        next.forEach((s) => {
          const before = prev[s.id];
          if (before && before !== s.status) {
            const online = s.status === "ONLINE";
            void showNotification(
              "Server " + s.serverNumber + (online ? " is online" : " is offline"),
              online
                ? "Hosted by " + (s.host && s.host.name ? s.host.name : "a host") + " — tap to join."
                : "The host closed this server.",
              "server-" + s.id,
            );
          }
        });
      }
      saveStore({ statuses: now });
    },
    [],
  );

  const loadServers = useCallback(async () => {
    setServersBusy(true);
    try {
      if (!apiBase()) throw new Error("no push server");
      const lr = await fetch(apiBase() + "/servers", { cache: "no-store" });
      if (!lr.ok) throw new Error("bad status");
      const data = (await lr.json()) as ServersPayload;
      const next = (data.servers || [])
        .slice()
        .sort((a, b) => a.serverNumber - b.serverNumber);
      setServers(next);
      setServersOffline(false);
      const online = next.filter((s) => s.status === "ONLINE").length;
      setServersSummary(
        next.length + (next.length === 1 ? " server" : " servers") + " · " + online + " online",
      );
      checkStatusChanges(next);
      if (data.fetchedAt) {
        const d = new Date(data.fetchedAt);
        setSnapshotNote(
          "Live from adoptmegaservers.fans · " +
            d.toLocaleDateString([], { month: "short", day: "numeric", year: "numeric" }),
        );
      }
    } catch {
      setServersOffline(true);
      setServersSummary("Offline");
    } finally {
      setServersBusy(false);
    }
  }, [checkStatusChanges]);

  /* ---------------- messages ---------------- */

  const loadMessages = useCallback(async (): Promise<boolean> => {
    const a = authRef.current;
    if (!a || !apiBase()) return false;
    try {
      const r = await apiFetch("/messages", { token: a.token });
      if (r.status === 401) {
        setAuth(null);
        saveStore({ auth: null });
        setThreads([]);
        return false;
      }
      const body = await r.json();
      setMeId((body && body.me && body.me.id) || null);
      const norm = normalizeThreads(body, applyReadMark);
      setCategories(norm.categories);
      setThreads(norm.threads);
      return true;
    } catch {
      return false;
    }
  }, [applyReadMark]);

  const loadForumPosts = useCallback(async (t: Thread) => {
    if (!t.remoteId || !authRef.current) return;
    const id = t.id;
    try {
      const r = await apiFetch(
        "/forums/" + encodeURIComponent(t.remoteId.replace(/^g-/, "")) + "/posts",
        { token: authRef.current.token },
      );
      if (!r.ok) return;
      const body = await r.json();
      if (activeThreadRef.current !== id) return;
      const posts = normalizePosts(body, meIdRef.current);
      setThreads((cur) => cur.map((x) => (x.id === id ? { ...x, messages: posts } : x)));
    } catch {
      // keep the previous list
    }
  }, []);

  const openThread = useCallback(
    (id: string) => {
      const t = threadsRef.current.find((x) => x.id === id);
      if (!t) return;
      setActiveThreadId(id);
      if (t.unread) readMarks.current[id] = t.unread;
      setThreads((cur) => cur.map((x) => (x.id === id ? { ...x, unread: 0 } : x)));
      setThreadUpdatedAt(null);

      if (t.chanKind === "FORUM") {
        void loadForumPosts(t);
      } else if (t.remoteId && authRef.current) {
        const token = authRef.current.token;
        void apiFetch("/messages/" + encodeURIComponent(t.remoteId), { token })
          .then((r) => (r.ok ? r.json() : null))
          .then((body) => {
            if (!body || activeThreadRef.current !== id) return;
            const msgs = normalizeMessages(body, meIdRef.current);
            setThreads((cur) => cur.map((x) => (x.id === id ? { ...x, messages: msgs } : x)));
          })
          .catch(() => undefined);
      }
    },
    [loadForumPosts],
  );

  const closeThread = useCallback(() => {
    setActiveThreadId(null);
    setActivePost(null);
    setThreadUpdatedAt(null);
    setTyping([]);
  }, []);

  const refreshThread = useCallback(async (silent = false) => {
    const id = activeThreadRef.current;
    const a = authRef.current;
    if (!id || !a) return;
    const t = threadsRef.current.find((x) => x.id === id);
    if (!t || !t.remoteId) return;
    const path =
      t.chanKind === "FORUM"
        ? "/forums/" + encodeURIComponent(t.remoteId.replace(/^g-/, "")) + "/posts"
        : "/messages/" + encodeURIComponent(t.remoteId);
    try {
      const r = await apiFetch(path, { token: a.token });
      if (!r.ok) return;
      const body = await r.json();
      if (activeThreadRef.current !== id) return;
      const next =
        t.chanKind === "FORUM"
          ? normalizePosts(body, meIdRef.current)
          : normalizeMessages(body, meIdRef.current);
      if (silent && messageSignature(next) === messageSignature(t.messages)) return;
      setThreads((cur) => cur.map((x) => (x.id === id ? { ...x, messages: next } : x)));
      if (!silent) setThreadUpdatedAt(Date.now());
    } catch {
      // keep the previous list
    }
  }, []);

  const sendMessage = useCallback(
    async (text: string) => {
      const id = activeThreadRef.current;
      const t = threadsRef.current.find((x) => x.id === id);
      if (!t) return;
      const a = authRef.current;
      if (t.remoteId && a) {
        try {
          const r = await apiFetch("/messages/" + encodeURIComponent(t.remoteId), {
            method: "POST",
            body: { body: text },
            token: a.token,
          });
          const m = r.ok ? await r.json() : null;
          if (!m) {
            toast("Could not send");
            return;
          }
          const msg: Message = {
            id: String(m.id || "u" + Date.now()),
            author: "You",
            mine: true,
            text: String(m.body || text),
            ts: m.createdAt || Date.now(),
          };
          setThreads((cur) =>
            cur.map((x) => (x.id === t.id ? { ...x, messages: [...x.messages, msg] } : x)),
          );
          if (t.kind === "dm") {
            void notifyDmRequest("You", text, t.id, alertsRef.current, prefsRef.current);
          }
        } catch {
          toast("Could not send");
        }
        return;
      }
      const msg: Message = { id: "u" + Date.now(), author: "You", mine: true, text, ts: Date.now() };
      setThreads((cur) => {
        const next = cur.map((x) =>
          x.id === t.id ? { ...x, messages: [...x.messages, msg] } : x,
        );
        saveStore({ threads: next });
        return next;
      });
      if (t.kind === "dm") {
        void notifyDmRequest("You", text, t.id, alertsRef.current, prefsRef.current);
      }
    },
    [toast],
  );

  const editMessage = useCallback(
    async (msgId: string, body: string) => {
      const id = activeThreadRef.current;
      const t = threadsRef.current.find((x) => x.id === id);
      const a = authRef.current;
      if (!t || !t.remoteId || !a) return;
      try {
        const r = await apiFetch(
          "/messages/" + encodeURIComponent(t.remoteId) + "/" + encodeURIComponent(msgId),
          { method: "PATCH", body: { body }, token: a.token },
        );
        if (!r.ok) throw new Error("edit failed");
        const res = await r.json().catch(() => ({}));
        const nextBody = typeof res.body === "string" ? res.body : body;
        setThreads((cur) =>
          cur.map((x) =>
            x.id === t.id
              ? {
                  ...x,
                  messages: x.messages.map((m) => (m.id === msgId ? { ...m, text: nextBody } : m)),
                }
              : x,
          ),
        );
        toast("Message updated");
      } catch {
        toast("Could not update message");
      }
    },
    [toast],
  );

  const deleteMessage = useCallback(
    async (msgId: string) => {
      const id = activeThreadRef.current;
      const t = threadsRef.current.find((x) => x.id === id);
      const a = authRef.current;
      if (!t || !t.remoteId || !a) return;
      try {
        const r = await apiFetch(
          "/messages/" + encodeURIComponent(t.remoteId) + "/" + encodeURIComponent(msgId),
          { method: "DELETE", token: a.token },
        );
        if (!r.ok) throw new Error("delete failed");
        setThreads((cur) =>
          cur.map((x) =>
            x.id === t.id
              ? { ...x, messages: x.messages.filter((m) => m.id !== msgId) }
              : x,
          ),
        );
        toast("Message deleted");
      } catch {
        toast("Could not delete message");
      }
    },
    [toast],
  );

  const typingSentAt = useRef(0);
  const typingSocket = useRef<WebSocket | null>(null);
  const notifyTyping = useCallback(() => {
    const a = authRef.current;
    const id = activeThreadRef.current;
    if (!a || !id) return;
    const t = threadsRef.current.find((x) => x.id === id);
    if (!t || !t.remoteId) return;
    const now = Date.now();
    if (now - typingSentAt.current < 3000) return;
    typingSentAt.current = now;
    const who = accountRef.current ? accountRef.current.name : a.email.split("@")[0];
    const ws = typingSocket.current;
    if (ws && ws.readyState === 1) {
      try {
        ws.send(JSON.stringify({ type: "typing", name: who }));
        return;
      } catch {
        // fall through to the KV endpoint
      }
    }
    void postTyping(a.token, t.remoteId, who);
  }, []);

  const activeRemoteId = useMemo(() => {
    const t = threads.find((x) => x.id === activeThreadId);
    return t && t.remoteId ? t.remoteId : null;
  }, [threads, activeThreadId]);

  useEffect(() => {
    if (!auth || !activeRemoteId) {
      setTyping([]);
      return;
    }
    const token = auth.token;
    const remote = activeRemoteId;
    const who = accountRef.current ? accountRef.current.name : auth.email.split("@")[0];
    let alive = true;
    let ws: WebSocket | null = null;
    let poll: number | null = null;
    const socketNames = new Set<string>();
    const pollNames = new Set<string>();
    const publish = () => {
      if (!alive) return;
      const all = new Set<string>();
      socketNames.forEach((n) => all.add(n));
      pollNames.forEach((n) => all.add(n));
      setTyping(Array.from(all));
    };

    // The worker's /typing endpoint also merges anyone typing on the website,
    // which the socket cannot see, so this runs alongside the socket rather
    // than only as a fallback when the socket fails.
    const startPoll = () => {
      if (poll !== null || !alive) return;
      const tick = () => {
        void fetchTyping(token, remote).then((list) => {
          if (!alive) return;
          pollNames.clear();
          list.forEach((n) => pollNames.add(n));
          publish();
        });
      };
      tick();
      poll = window.setInterval(tick, 3000);
    };

    const url = typingSocketUrl(remote, token, who);
    if (url && typeof WebSocket !== "undefined") {
      try {
        ws = new WebSocket(url);
        typingSocket.current = ws;
        startPoll();
        ws.onmessage = (ev) => {
          let data: any = null;
          try {
            data = JSON.parse(String(ev.data));
          } catch {
            return;
          }
          if (!data) return;
          if (data.type === "state" && Array.isArray(data.names)) {
            socketNames.clear();
            data.names.forEach((n: string) => socketNames.add(String(n)));
            publish();
          } else if (data.type === "typing" && data.name) {
            socketNames.add(String(data.name));
            publish();
          } else if (data.type === "stopped" && data.name) {
            socketNames.delete(String(data.name));
            publish();
          }
        };
        ws.onerror = () => startPoll();
        ws.onclose = () => {
          if (typingSocket.current === ws) typingSocket.current = null;
          startPoll();
        };
      } catch {
        startPoll();
      }
    } else {
      startPoll();
    }

    return () => {
      alive = false;
      if (poll !== null) window.clearInterval(poll);
      if (typingSocket.current === ws) typingSocket.current = null;
      if (ws) {
        try {
          ws.close();
        } catch {
          // already closed
        }
      }
    };
  }, [auth, activeRemoteId]);

  /* ---------------- forum posts ---------------- */

  const openPost = useCallback((postId: string) => {
    const t = threadsRef.current.find((x) => x.id === activeThreadRef.current);
    const a = authRef.current;
    if (!t || !t.remoteId) return;
    const gid = t.remoteId.replace(/^g-/, "");
    setActivePost(postId);
    setPostDetail({ loading: true, error: null, title: "Post", sub: t.name, data: null });
    void apiFetch(
      "/forums/" + encodeURIComponent(gid) + "/posts/" + encodeURIComponent(postId),
      { token: a ? a.token : null },
    )
      .then((r) => (r.ok ? r.json() : null))
      .then((payload) => {
        if (activePostRef.current !== postId) return;
        if (!payload) {
          setPostDetail({
            loading: false,
            error: "This post is unavailable.",
            title: "Post",
            sub: t.name,
            data: null,
          });
          return;
        }
        const p = payload.post || payload;
        const rawReplies =
          payload.replies || payload.comments || payload.children || payload.messages || payload.posts;
        const list = Array.isArray(rawReplies) ? rawReplies : [];
        const author = p.author || p.sender || p.user || {};
        setPostDetail({
          loading: false,
          error: null,
          title: String(p.title || p.name || "Post"),
          sub: t.name,
          data: {
            id: String(p.id || postId),
            title: String(p.title || p.name || "(untitled post)"),
            tags: (Array.isArray(p.tags || p.labels) ? p.tags || p.labels : [])
              .map((g: any) => String((g && g.name) || g || ""))
              .filter(Boolean),
            author: String(author.name || author.username || p.authorName || "Them"),
            ts: p.createdAt || p.created_at || Date.now(),
            body: String(p.body || p.content || p.text || ""),
            replies: list.map((r: any, i: number) => {
              const ra = r.author || r.sender || r.user || {};
              return {
                id: String(r.id || "r" + i),
                author: String(ra.name || ra.username || r.authorName || "Them"),
                text: String(r.body || r.content || r.text || ""),
                ts: r.createdAt || r.created_at || Date.now(),
              };
            }),
          },
        });
      })
      .catch(() => {
        if (activePostRef.current !== postId) return;
        setPostDetail({
          loading: false,
          error: "Check your connection and try again.",
          title: "Post",
          sub: t.name,
          data: null,
        });
      });
  }, []);

  const closePost = useCallback(() => {
    setActivePost(null);
  }, []);

  const sendReply = useCallback(
    async (text: string) => {
      const t = threadsRef.current.find((x) => x.id === activeThreadRef.current);
      const postId = activePostRef.current;
      const a = authRef.current;
      if (!t || !t.remoteId || !postId || !a) return;
      const gid = t.remoteId.replace(/^g-/, "");
      try {
        const r = await apiFetch(
          "/forums/" +
            encodeURIComponent(gid) +
            "/posts/" +
            encodeURIComponent(postId) +
            "/replies",
          { method: "POST", body: { body: text }, token: a.token },
        );
        if (!r.ok) return;
        if (activePostRef.current !== postId) return;
        openPost(postId);
      } catch {
        // leave the composer filled so the text is not lost
      }
    },
    [openPost],
  );

  const openNewPost = useCallback(() => {
    const t = threadsRef.current.find((x) => x.id === activeThreadRef.current);
    if (!t || !t.remoteId || t.chanKind !== "FORUM") return;
    setNewPostOpen(true);
  }, []);

  const closeNewPost = useCallback(() => setNewPostOpen(false), []);

  const submitNewPost = useCallback(
    async (input: { title: string; body: string; tags: string }): Promise<string | null> => {
      const t = threadsRef.current.find((x) => x.id === activeThreadRef.current);
      const a = authRef.current;
      if (!t || !t.remoteId || !a) return "Not signed in.";
      const gid = t.remoteId.replace(/^g-/, "");
      const title = input.title.trim();
      const body = input.body.trim();
      const tags = input.tags
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean);
      if (!title) return "A title is required.";
      try {
        const r = await apiFetch("/forums/" + encodeURIComponent(gid) + "/posts", {
          method: "POST",
          body: { title, body, tags },
          token: a.token,
        });
        if (!r.ok) return "Could not publish. Try again.";
        setNewPostOpen(false);
        void loadForumPosts(t);
        return null;
      } catch {
        return "Could not publish. Check your connection.";
      }
    },
    [loadForumPosts],
  );

  /* ---------------- auth ---------------- */

  const login = useCallback(
    async (email: string, password: string) => {
      const out = await loginRequest(email, password);
      if (!out.ok || !out.token) return { ok: false, error: out.error };
      const next = { token: out.token, email: out.email || email };
      setAuth(next);
      saveStore({ auth: next });
      await loadMessages();
      return { ok: true };
    },
    [loadMessages],
  );

  const logout = useCallback(async () => {
    const token = authRef.current && authRef.current.token;
    setAuth(null);
    setMeId(null);
    setAccount(null);
    saveStore({ auth: null });
    setThreads([]);
    if (token) await logoutRequest(token);
  }, []);

  const reloadAccount = useCallback(async () => {
    const a = authRef.current;
    if (!a) {
      setAccount(null);
      return;
    }
    const next = await fetchAccount(a.token);
    setAccount(next);
  }, []);

  useEffect(() => {
    void reloadAccount();
  }, [auth, reloadAccount]);

  /* ---------------- alerts ---------------- */

  const toggleAlerts = useCallback(async () => {
    if (alertsRef.current) {
      setAlerts(false);
      saveStore({ alerts: false });
      void unsubscribePush();
      toast("Server alerts off");
      return;
    }
    if (!canNotify()) {
      toast("This browser can't show notifications");
      return;
    }
    if (!nativeNotifications() && !window.isSecureContext) {
      toast("Alerts need HTTPS — open the https:// address");
      return;
    }
    const perm = await notifyPermission();
    if (perm === "granted") {
      setAlerts(true);
      saveStore({ alerts: true });
      toast("Server alerts on");
      void showNotification(
        "Alerts are on",
        "You'll be notified when a server opens or closes.",
        "ams-welcome",
      );
      void subscribePush(prefsRef.current);
    } else {
      setAlerts(false);
      toast(notifyBlockedMessage());
    }
  }, [toast]);

  const togglePref = useCallback(
    (k: PrefKey) => {
      if (!alertsRef.current) {
        toast("Turn on Server alerts first");
        return;
      }
      const next = { ...prefsRef.current, [k]: !prefsRef.current[k] };
      setPrefs(next);
      saveStore({ prefs: next });
      void syncPrefs(next);
    },
    [toast],
  );

  const testNotification = useCallback(async () => {
    if (!canNotify()) {
      toast("This browser can't show notifications");
      return;
    }
    const perm = await notifyPermission();
    if (perm !== "granted") {
      toast("Allow notifications to send a test");
      return;
    }
    const ok = await showNotification(
      "Server 1 is online",
      "Hosted by scorpionlegend — tap to join.",
      "ams-test",
    );
    toast(ok ? "Test notification sent" : "Could not show notification");
  }, [toast]);

  /* ---------------- install ---------------- */

  const installApp = useCallback(() => {
    const p = installPrompt as any;
    if (!p || !p.prompt) return;
    p.prompt();
    setInstallPrompt(null);
  }, [installPrompt]);

  /* ---------------- tabs + refresh ---------------- */

  const setTab = useCallback((t: TabName) => {
    setTabState(t);
    if (t !== "messages") {
      setActiveThreadId(null);
      setActivePost(null);
      setThreadUpdatedAt(null);
    }
  }, []);

  const refreshView = useCallback(
    async (name: TabName) => {
      const jobs: Promise<unknown>[] = [];
      if (name === "servers" || name === "account") jobs.push(loadServers());
      if ((name === "messages" || name === "account") && authRef.current) jobs.push(loadMessages());
      await Promise.all(jobs);
    },
    [loadServers, loadMessages],
  );

  /* ---------------- init ---------------- */

  useEffect(() => {
    const saved = loadStore();
    if (saved.threads && Array.isArray(saved.threads)) {
      setThreads((cur) =>
        cur.map((t) => {
          const old = saved.threads!.find((o) => o.id === t.id);
          if (old && Array.isArray(old.messages)) {
            const mine = old.messages.filter((m) => m.mine);
            return { ...t, messages: t.messages.concat(mine), unread: 0 };
          }
          return t;
        }),
      );
    }
    if (saved.auth && saved.auth.token) setAuth(saved.auth);
    if (saved.prefs && typeof saved.prefs === "object") {
      setPrefs({
        open: saved.prefs.open !== false,
        close: saved.prefs.close !== false,
        refresh: saved.prefs.refresh === true,
        dm: saved.prefs.dm !== false,
      });
    }
    if (saved.alerts) {
      setAlerts(true);
      void notifyPermission().then((perm) => {
        if (perm !== "granted") {
          setAlerts(false);
          saveStore({ alerts: false });
        }
      });
    }
    void ensureNativeChannel();
    void loadServers();
    if (saved.auth && saved.auth.token) void loadMessages();
    if (saved.alerts) void subscribePush(prefsRef.current);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const onPrompt = (e: Event) => {
      e.preventDefault();
      setInstallPrompt(e);
    };
    window.addEventListener("beforeinstallprompt", onPrompt);
    return () => window.removeEventListener("beforeinstallprompt", onPrompt);
  }, []);

  // Service worker: never on native, where assets ship inside the app and
  // caching only serves stale files.
  useEffect(() => {
    if (nativeNotifications()) {
      if ("serviceWorker" in navigator) {
        void navigator.serviceWorker
          .getRegistrations()
          .then((regs) => regs.forEach((r) => void r.unregister()))
          .catch(() => undefined);
      }
      return;
    }
    if ("serviceWorker" in navigator && location.protocol.indexOf("http") === 0) {
      const base = import.meta.env.BASE_URL || "./";
      const swUrl =
        base + "sw.js" +
        (window.AMS_PUSH_SERVER ? "?push=" + encodeURIComponent(window.AMS_PUSH_SERVER) : "");
      void navigator.serviceWorker.register(swUrl).catch(() => undefined);
    }
  }, []);

  // Live sync: poll the site while the Messages tab is visible.
  useEffect(() => {
    const tick = async () => {
      if (document.hidden || !authRef.current || tabRef.current !== "messages") return;
      const openId = activeThreadRef.current;
      const keep = openId
        ? threadsRef.current.find((x) => x.id === openId)?.messages ?? null
        : null;
      await loadMessages();
      if (openId && keep) {
        setThreads((cur) => cur.map((x) => (x.id === openId ? { ...x, messages: keep } : x)));
      }
      await refreshThread(true);
    };
    const timer = window.setInterval(() => void tick(), SYNC_MS);
    const onVisible = () => {
      if (!document.hidden) void tick();
    };
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("focus", onVisible);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("focus", onVisible);
    };
  }, [loadMessages, refreshThread]);

  const unreadTotal = useMemo(
    () => threads.reduce((n, t) => n + (t.unread || 0), 0),
    [threads],
  );

  const activeThread = useMemo(
    () => threads.find((x) => x.id === activeThreadId) ?? null,
    [threads, activeThreadId],
  );

  const api: AppApi = {
    tab,
    setTab,
    servers,
    serversSummary,
    snapshotNote,
    serversOffline,
    serversBusy,
    filter,
    setFilter,
    query,
    setQuery,
    loadServers,
    threads,
    categories,
    msgQuery,
    setMsgQuery,
    unreadTotal,
    auth,
    account,
    reloadAccount,
    meId,
    login,
    logout,
    activeThread,
    openThread,
    closeThread,
    refreshThread,
    threadUpdatedAt,
    activePost,
    openPost,
    closePost,
    postDetail,
    sendReply,
    newPostOpen,
    openNewPost,
    closeNewPost,
    submitNewPost,
    sendMessage,
    editMessage,
    deleteMessage,
    typing,
    notifyTyping,
    alerts,
    toggleAlerts,
    prefs,
    togglePref,
    testNotification,
    installPrompt,
    installApp,
    canInstall: !!installPrompt,
    toast,
    toastMessage,
    refreshView,
  };

  return <Ctx.Provider value={api}>{children}</Ctx.Provider>;
}
