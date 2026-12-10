(function () {
  "use strict";

  var STORE_KEY = "ams-app-v1";
  var state = {
    servers: [],
    filter: "all",
    query: "",
    msgQuery: "",
    activeThread: null,
    threads: [],
    alerts: false,
    prefs: { open: true, close: true, refresh: false, dm: true },
    auth: null,
    meId: null,
    installPrompt: null,
    sheetMsgId: null,
    editMsgId: null
  };

  var $ = function (sel, root) { return (root || document).querySelector(sel); };
  var $$ = function (sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); };

  /* ---------------- storage ---------------- */
  function loadStore() {
    try {
      var raw = localStorage.getItem(STORE_KEY);
      return raw ? JSON.parse(raw) : {};
    } catch (e) { return {}; }
  }
  function saveStore(patch) {
    try {
      var cur = loadStore();
      Object.keys(patch).forEach(function (k) { cur[k] = patch[k]; });
      localStorage.setItem(STORE_KEY, JSON.stringify(cur));
    } catch (e) { /* private mode */ }
  }

  /* ---------------- helpers ---------------- */
  function initials(name) {
    return String(name || "?").replace(/[^A-Za-z0-9]/g, "").slice(0, 2).toUpperCase() || "?";
  }
  function timeLabel(ts) {
    var d = new Date(ts);
    return d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
  }
  function dayLabel(ts) {
    var d = new Date(ts);
    var now = new Date();
    var same = d.toDateString() === now.toDateString();
    if (same) return "Today";
    var y = new Date(now.getTime() - 86400000);
    if (d.toDateString() === y.toDateString()) return "Yesterday";
    return d.toLocaleDateString([], { month: "short", day: "numeric" });
  }
  function toast(msg) {
    var el = $("#toast");
    el.textContent = msg;
    el.classList.add("is-on");
    clearTimeout(toast._t);
    toast._t = setTimeout(function () { el.classList.remove("is-on"); }, 1900);
  }

  /* ---------------- notifications ---------------- */
  function nativeNotifications() {
    var cap = window.Capacitor;
    if (!cap || !cap.isNativePlatform || !cap.isNativePlatform()) return null;
    return (cap.Plugins && cap.Plugins.LocalNotifications) || null;
  }

  function canNotify() {
    return !!nativeNotifications() || "Notification" in window;
  }

  function isStandalone() {
    return (window.matchMedia && window.matchMedia("(display-mode: standalone)").matches) ||
      navigator.standalone === true;
  }

  // Explain why permission was refused instead of blaming browser settings.
  function notifyBlockedMessage() {
    var ios = /iPad|iPhone|iPod/.test(navigator.userAgent) ||
      (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
    if (ios && !isStandalone()) {
      return "On iPhone, add this app to your Home Screen first, then turn alerts on";
    }
    return "Notifications are blocked for this site — allow them in browser settings, then reload";
  }

  function notifyPermission() {
    var ln = nativeNotifications();
    if (ln) {
      return ln.requestPermissions()
        .then(function (p) { return p && p.display === "granted" ? "granted" : "denied"; })
        .catch(function () { return "denied"; });
    }
    if (!("Notification" in window)) return Promise.resolve("denied");
    if (Notification.permission === "granted") return Promise.resolve("granted");
    return Notification.requestPermission().then(function (p) {
      // Trust the stored permission, not just the resolved value: some browsers
      // resolve "granted" while the origin stays blocked.
      return p === "granted" && Notification.permission === "granted" ? "granted" : "denied";
    });
  }

  var notifySeq = 0;

  // Base URL of the push Worker. Empty means push is not configured yet and the
  // app falls back to in-page alerts only. Set this after deploying the Worker.
  var PUSH_SERVER = (typeof window !== "undefined" && window.AMS_PUSH_SERVER) || "";

  function pushSupported() {
    return !nativeNotifications() &&
      "serviceWorker" in navigator &&
      "PushManager" in window &&
      "Notification" in window;
  }

  function b64uToBytes(s) {
    var pad = s.length % 4 ? "=".repeat(4 - (s.length % 4)) : "";
    var bin = atob(s.replace(/-/g, "+").replace(/_/g, "/") + pad);
    var out = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  }

  function subscribePush() {
    if (!PUSH_SERVER || !pushSupported()) return Promise.resolve(false);
    var base = PUSH_SERVER.replace(/\/$/, "");
    return fetch(base + "/vapid-public-key")
      .then(function (r) { if (!r.ok) throw new Error("key"); return r.json(); })
      .then(function (j) {
        return navigator.serviceWorker.ready.then(function (reg) {
          return reg.pushManager.getSubscription().then(function (existing) {
            if (existing) return existing;
            return reg.pushManager.subscribe({
              userVisibleOnly: true,
              applicationServerKey: b64uToBytes(j.key)
            });
          });
        });
      })
      .then(function (sub) {
        return fetch(base + "/subscribe", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ subscription: sub.toJSON(), prefs: state.prefs })
        });
      })
      .then(function (r) { return r.ok; })
      .catch(function () { return false; });
  }

  // Push the current category choices to the server without re-subscribing.
  function syncPrefs() {
    if (!PUSH_SERVER || !pushSupported()) return Promise.resolve(false);
    var base = PUSH_SERVER.replace(/\/$/, "");
    return navigator.serviceWorker.ready
      .then(function (reg) { return reg.pushManager.getSubscription(); })
      .then(function (sub) {
        if (!sub) return false;
        return fetch(base + "/prefs", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ endpoint: sub.endpoint, prefs: state.prefs })
        }).then(function (r) { return r.ok; });
      })
      .catch(function () { return false; });
  }

  // Ask the push server to alert other subscribers that a DM was sent.
  // The sender's own endpoint is excluded so the device that sent it stays quiet.
  function notifyDm(from, preview, threadId) {
    if (!PUSH_SERVER || !pushSupported()) return Promise.resolve(false);
    if (!state.alerts || !state.prefs.dm) return Promise.resolve(false);
    var base = PUSH_SERVER.replace(/\/$/, "");
    return navigator.serviceWorker.ready
      .then(function (reg) { return reg.pushManager.getSubscription(); })
      .then(function (sub) {
        return fetch(base + "/notify-dm", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            from: from,
            preview: preview,
            threadId: threadId,
            exclude: sub ? sub.endpoint : null
          })
        }).then(function (r) { return r.ok; });
      })
      .catch(function () { return false; });
  }

  /* ---------------- website account ---------------- */
  function apiBase() {
    return (PUSH_SERVER || "").replace(/\/$/, "");
  }

  function apiFetch(path, opts) {
    var o = opts || {};
    var headers = o.headers || {};
    if (state.auth && state.auth.token) headers.Authorization = "Bearer " + state.auth.token;
    if (o.body) headers["Content-Type"] = "application/json";
    return fetch(apiBase() + path, {
      method: o.method || "GET",
      headers: headers,
      body: o.body ? JSON.stringify(o.body) : undefined
    });
  }

  function renderAuth() {
    var name = $("#profileName");
    var sub = $("#profileSub");
    var btn = $("#profileBtn");
    if (!name || !sub || !btn) return;
    if (state.auth && state.auth.email) {
      name.textContent = state.auth.email.split("@")[0];
      sub.textContent = state.auth.email;
      btn.textContent = "Sign out";
      btn.setAttribute("data-action", "logout");
    } else {
      name.textContent = "Guest";
      sub.textContent = "Not signed in";
      btn.textContent = "Sign in";
      btn.setAttribute("data-action", "login");
    }
    var notice = $("#msgNotice");
    if (notice) {
      notice.textContent = state.auth
        ? "Showing your messages from adoptmegaservers.fans."
        : "Sign in to see your website messages.";
    }
  }

  function openLogin() {
    var el = $("#login");
    if (!el) return;
    $("#loginErr").textContent = "";
    el.classList.add("is-open");
    el.setAttribute("aria-hidden", "false");
    setTimeout(function () { $("#loginEmail").focus(); }, 260);
  }

  function closeLogin() {
    var el = $("#login");
    if (!el) return;
    el.classList.remove("is-open");
    el.setAttribute("aria-hidden", "true");
  }

  function login(email, password) {
    if (!apiBase()) return Promise.resolve({ ok: false, error: "Push server not configured" });
    return fetch(apiBase() + "/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: email, password: password })
    })
      .then(function (r) {
        return r.json().then(function (b) { return { ok: r.ok, status: r.status, body: b }; });
      })
      .then(function (out) {
        if (!out.ok || !out.body.token) {
          return { ok: false, error: out.status === 401 ? "Wrong email or password" : "Sign in failed" };
        }
        state.auth = { token: out.body.token, email: out.body.email };
        saveStore({ auth: state.auth });
        renderAuth();
        return loadMessages().then(function () { return { ok: true }; });
      })
      .catch(function () { return { ok: false, error: "Could not reach the server" }; });
  }

  function logout() {
    var token = state.auth && state.auth.token;
    state.auth = null;
    state.meId = null;
    saveStore({ auth: null });
    state.threads = seedThreads();
    renderAuth();
    renderThreads();
    if (!token || !apiBase()) return Promise.resolve();
    return fetch(apiBase() + "/logout", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: "Bearer " + token },
      body: "{}"
    }).catch(function () {});
  }

  // The website's /api/messages returns { me, team, groups, contacts, latestPing }.
  function applyReadMark(id, unread) {
    var marks = state.readMarks || (state.readMarks = {});
    var mark = marks[id];
    if (mark == null) return unread;
    if (unread <= mark) return 0;
    delete marks[id];
    return unread;
  }

  function normalizeThreads(payload) {
    var out = [];
    if (!payload || typeof payload !== "object") return out;

    state.categories = (payload.categories || []).map(function (c) {
      return { id: String(c.id || ""), name: String(c.name || "Category") };
    });

    function preview(lm, fallbackAuthor) {
      if (!lm) return [];
      return [{
        id: String(lm.id || "last"),
        author: lm.fromMe ? "You" : String(lm.senderName || fallbackAuthor || "Them"),
        mine: !!lm.fromMe,
        text: String(lm.body || ""),
        ts: lm.createdAt || Date.now()
      }];
    }

    if (payload.team) {
      out.push({
        id: "site-team",
        remoteId: "team",
        kind: "channel",
        name: "Team Chat",
        sub: "Hosts & admins",
        unread: applyReadMark("site-team", Number(payload.team.unread || 0) || 0),
        messages: preview(payload.team.lastMessage)
      });
    }

    (payload.groups || []).forEach(function (g) {
      out.push({
        id: "site-g-" + g.id,
        remoteId: "g-" + g.id,
        kind: "channel",
        chanKind: g.kind === "ANNOUNCEMENT" ? "ANNOUNCEMENT"
          : (!g.kind || g.kind === "TEXT" || g.kind === "PRIVATE") ? "TEXT"
          : "FORUM",
        categoryId: g.categoryId ? String(g.categoryId) : "",
        name: String(g.name || "Channel"),
        sub: g.kind === "ANNOUNCEMENT" ? "Announcement" : "Channel",
        unread: applyReadMark("site-g-" + g.id, Number(g.unread || 0) || 0),
        messages: preview(g.lastMessage)
      });
    });

    (payload.contacts || []).forEach(function (c) {
      out.push({
        id: "site-" + c.id,
        remoteId: String(c.id),
        kind: "dm",
        name: String(c.name || "Conversation"),
        sub: "Direct message",
        role: String(c.role || "USER").toUpperCase(),
        unread: applyReadMark("site-" + c.id, Number(c.unread || 0) || 0),
        messages: preview(c.lastMessage, c.name)
      });
    });

    return out;
  }

  // A thread's messages come from /api/messages/{threadId} as { messages, group }.
  // The website renders each row from sender.name, sender.role and the
  // announcement flag, so those are carried through here.
  function normalizeMessages(payload, meId) {
    var list = (payload && (payload.messages || payload.posts)) || [];
    if (!Array.isArray(list)) return [];
    return list.map(function (m, i) {
      var sender = m.sender || {};
      var role = String(sender.role || "USER").toUpperCase();
      var ann = m.announcement;
      var tags = Array.isArray(m.tags) ? m.tags : [];
      var replies = m.replyCount != null ? m.replyCount
        : m.replies != null ? m.replies
        : (m._count && m._count.replies) || 0;
      return {
        id: String(m.id || "m" + i),
        author: String(sender.name || "Them"),
        role: role,
        announcement: !!ann,
        command: ann && typeof ann === "object" ? String(ann.command || "") : "",
        mine: !!(meId && m.senderId === meId),
        text: String(m.body || ""),
        title: String(m.title || ""),
        tags: tags.map(function (g) { return String((g && g.name) || g || ""); }).filter(Boolean),
        replies: Number(replies) || 0,
        ts: m.createdAt || Date.now()
      };
    });
  }

  // Forum posts live at /api/forums/{groupId}/posts, not /api/messages.
  // The site renders each card from a title, optional tags and a reply count,
  // so accept the common key spellings rather than one fixed shape.
  function normalizePosts(payload) {
    var list = payload;
    if (payload && !Array.isArray(payload)) {
      list = payload.posts || payload.messages || payload.items || payload.data || [];
    }
    if (!Array.isArray(list)) return [];
    return list.map(function (p, i) {
      var author = p.author || p.sender || p.user || {};
      var tags = p.tags || p.labels || [];
      var replies = p.replyCount != null ? p.replyCount
        : p.replies != null ? p.replies
        : (p._count && p._count.replies) || 0;
      return {
        id: String(p.id || "p" + i),
        author: String(author.name || author.username || p.authorName || "Them"),
        mine: !!(state.meId && (p.authorId === state.meId || author.id === state.meId)),
        title: String(p.title || p.name || ""),
        text: String(p.body || p.content || p.text || ""),
        tags: (Array.isArray(tags) ? tags : []).map(function (g) {
          return String((g && g.name) || g || "");
        }).filter(Boolean),
        replies: Number(replies) || 0,
        ts: p.createdAt || p.created_at || Date.now()
      };
    });
  }

  function loadMessages() {
    if (!state.auth || !apiBase()) return Promise.resolve(false);
    return apiFetch("/messages")
      .then(function (r) {
        if (r.status === 401) {
          state.auth = null;
          saveStore({ auth: null });
          renderAuth();
          renderThreads();
          return false;
        }
        return r.json().then(function (body) {
          state.meId = (body && body.me && body.me.id) || null;
          state.threads = normalizeThreads(body);
          renderAuth();
          renderThreads();
          return true;
        });
      })
      .catch(function () { return false; });
  }

  // Reflect the category choices in the UI; they are inert until alerts are on.
  function renderPrefs() {
    $$("[data-pref]").forEach(function (b) {
      var k = b.getAttribute("data-pref");
      b.setAttribute("aria-checked", state.prefs[k] ? "true" : "false");
      b.disabled = !state.alerts;
      b.setAttribute("aria-disabled", state.alerts ? "false" : "true");
    });
  }

  function wirePrefs() {
    $$("[data-pref]").forEach(function (b) {
      b.addEventListener("click", function () {
        if (!state.alerts) { toast("Turn on Server alerts first"); return; }
        var k = b.getAttribute("data-pref");
        state.prefs[k] = !state.prefs[k];
        saveStore({ prefs: state.prefs });
        renderPrefs();
        syncPrefs();
      });
    });
  }

  function unsubscribePush() {
    if (!pushSupported()) return Promise.resolve(false);
    return navigator.serviceWorker.ready
      .then(function (reg) { return reg.pushManager.getSubscription(); })
      .then(function (sub) {
        if (!sub) return false;
        var endpoint = sub.endpoint;
        return sub.unsubscribe().then(function () {
          if (!PUSH_SERVER) return true;
          return fetch(PUSH_SERVER.replace(/\/$/, "") + "/unsubscribe", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ endpoint: endpoint })
          }).then(function () { return true; }).catch(function () { return true; });
        });
      })
      .catch(function () { return false; });
  }

  function showNotification(title, body, tag) {
    var ln = nativeNotifications();
    if (ln) {
      notifySeq = (notifySeq + 1) % 100000;
      return ln.schedule({
        notifications: [{
          id: Math.floor(Date.now() / 1000) % 2000000000 + notifySeq,
          title: title,
          body: body,
          largeBody: body,
          summaryText: "Adopt Mega",
          channelId: "ams-alerts",
          iconColor: "#e8650a",
          autoCancel: true,
          isExactNotification: false,
          isExactMandatory: false
        }]
      }).then(function () { return true; }).catch(function () { return false; });
    }
    if (!canNotify() || Notification.permission !== "granted") return Promise.resolve(false);
    var opts = {
      body: body,
      icon: "icons/icon-192.png",
      badge: "icons/icon-192.png",
      tag: tag || "ams-alert",
      renotify: true,
      data: { url: "./" }
    };
    if (navigator.serviceWorker && navigator.serviceWorker.ready) {
      return navigator.serviceWorker.ready
        .then(function (reg) { return reg.showNotification(title, opts); })
        .then(function () { return true; })
        .catch(function () { return false; });
    }
    try {
      new Notification(title, opts);
      return Promise.resolve(true);
    } catch (e) {
      return Promise.resolve(false);
    }
  }

  function checkStatusChanges() {
    var saved = loadStore();
    var prev = saved.statuses || null;
    var now = {};
    state.servers.forEach(function (s) { now[s.id] = s.status; });
    if (prev && state.alerts) {
      state.servers.forEach(function (s) {
        var before = prev[s.id];
        if (before && before !== s.status) {
          var online = s.status === "ONLINE";
          showNotification(
            "Server " + s.serverNumber + (online ? " is online" : " is offline"),
            online
              ? "Hosted by " + (s.host && s.host.name ? s.host.name : "a host") + " — tap to join."
              : "The host closed this server.",
            "server-" + s.id
          );
        }
      });
    }
    saveStore({ statuses: now });
  }

  /* ---------------- servers ---------------- */
  function renderServers() {
    var list = $("#serverList");
    var q = state.query.trim().toLowerCase();
    var items = state.servers.filter(function (s) {
      var online = s.status === "ONLINE";
      if (state.filter === "online" && !online) return false;
      if (state.filter === "offline" && online) return false;
      if (!q) return true;
      return (
        String(s.serverNumber).indexOf(q) !== -1 ||
        (s.host && s.host.name ? s.host.name.toLowerCase() : "").indexOf(q) !== -1 ||
        (s.description || "").toLowerCase().indexOf(q) !== -1
      );
    });

    list.innerHTML = "";
    if (!items.length) {
      var empty = document.createElement("div");
      empty.className = "empty";
      empty.innerHTML = "<strong>No servers found</strong>Try a different search or filter.";
      list.appendChild(empty);
      return;
    }

    items.forEach(function (s) {
      var online = s.status === "ONLINE";
      var hasLink = !!s.robloxLink && s.robloxLink !== "#";
      var card = document.createElement("article");
      card.className = "server-card" + (online ? " is-online" : "");

      var top = document.createElement("div");
      top.className = "card-top";
      var num = document.createElement("div");
      num.className = "num";
      num.textContent = "#" + s.serverNumber;
      var status = document.createElement("span");
      status.className = "status " + (online ? "online" : "offline");
      status.innerHTML = '<span class="dot ' + (online ? "dot-online" : "dot-offline") + '"></span>' + (online ? "Online" : "Offline");
      top.appendChild(num);
      top.appendChild(status);

      var host = document.createElement("div");
      host.className = "host";
      host.innerHTML = '<svg class="ico"><use href="#i-user"/></svg><span>Host&nbsp;</span>';
      var hostName = document.createElement("strong");
      hostName.textContent = s.host && s.host.name ? s.host.name : "Unassigned";
      host.appendChild(hostName);

      var desc = document.createElement("p");
      desc.className = "desc" + (s.description ? "" : " is-empty");
      desc.textContent = s.description || "No description yet.";

      var actions = document.createElement("div");
      actions.className = "card-actions";

      var join = document.createElement("button");
      join.className = "btn btn-primary";
      if (online && hasLink) {
        join.textContent = "Join Server";
        join.addEventListener("click", function () {
          window.open(s.robloxLink, "_blank", "noopener");
        });
      } else if (online && !hasLink) {
        join.textContent = "Link Coming Soon";
        join.disabled = true;
      } else {
        join.textContent = "Server Offline";
        join.disabled = true;
      }

      var copy = document.createElement("button");
      copy.className = "btn btn-ghost";
      copy.setAttribute("aria-label", "Copy server link");
      copy.innerHTML = '<svg class="ico"><use href="#i-copy"/></svg>';
      copy.addEventListener("click", function () {
        if (!hasLink) { toast("No link yet"); return; }
        copyText(s.robloxLink, "Server link copied");
      });

      actions.appendChild(join);
      actions.appendChild(copy);

      card.appendChild(top);
      card.appendChild(host);
      card.appendChild(desc);
      card.appendChild(actions);
      list.appendChild(card);
    });
  }

  function copyText(text, okMsg) {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(function () { toast(okMsg); }, function () { toast("Copy failed"); });
      return;
    }
    var ta = document.createElement("textarea");
    ta.value = text;
    ta.style.position = "fixed";
    ta.style.opacity = "0";
    document.body.appendChild(ta);
    ta.select();
    try { document.execCommand("copy"); toast(okMsg); } catch (e) { toast("Copy failed"); }
    document.body.removeChild(ta);
  }

  function updateStats() {
    var online = state.servers.filter(function (s) { return s.status === "ONLINE"; }).length;
    var hosts = {};
    state.servers.forEach(function (s) { if (s.host && s.host.name) hosts[s.host.name] = 1; });
    $("#serversSummary").textContent =
      state.servers.length + (state.servers.length === 1 ? " server" : " servers") + " · " + online + " online";
    $("#statOnline").textContent = online;
    $("#statTotal").textContent = state.servers.length;
    $("#statHosts").textContent = Object.keys(hosts).length;
  }

  function loadServers() {
    var btn = $("#refreshBtn");
    btn.classList.add("is-busy");
    return fetch("data/servers.json", { cache: "no-store" })
      .then(function (r) { if (!r.ok) throw new Error("bad status"); return r.json(); })
      .then(function (data) {
        state.servers = (data.servers || []).slice().sort(function (a, b) { return a.serverNumber - b.serverNumber; });
        renderServers();
        updateStats();
        checkStatusChanges();
        if (data.fetchedAt) {
          var d = new Date(data.fetchedAt);
          $("#snapshotNote").textContent =
            "Server list snapshot from adoptmegaservers.fans · " +
            d.toLocaleDateString([], { month: "short", day: "numeric", year: "numeric" });
        }
      })
      .catch(function () {
        $("#serverList").innerHTML =
          '<div class="empty"><strong>Could not load servers</strong>Check your connection and pull to refresh.</div>';
        $("#serversSummary").textContent = "Offline";
      })
      .then(function () { btn.classList.remove("is-busy"); });
  }

  /* ---------------- messages ---------------- */
  function seedThreads() {
    var now = Date.now();
    var min = 60000;
    return [
      {
        id: "team-chat",
        kind: "channel",
        name: "team-chat",
        sub: "Channel · all hosts and admins",
        unread: 2,
        messages: [
          { id: "m1", author: "scorpionlegend", text: "Server 1 is open for the next few hours, come grind.", ts: now - 96 * min },
          { id: "m2", author: "Giraffe0021", text: "Nice. I'll open mine again tonight after the event resets.", ts: now - 74 * min },
          { id: "m3", author: "Micca", text: "Anyone else getting lag in the playground?", ts: now - 41 * min },
          { id: "m4", author: "scorpionlegend", text: "Usually the server needs a refresh. Try rejoining once.", ts: now - 33 * min },
          { id: "m5", author: "Giraffe0021", text: "Reminder: keep the house doors open so everyone earns bucks.", ts: now - 12 * min }
        ]
      },
      {
        id: "server-status",
        kind: "channel",
        name: "server-status",
        sub: "Channel · open and close alerts",
        unread: 0,
        messages: [
          { id: "s1", author: "Adopt Me Mega Servers", text: "Server 1 is now ONLINE — hosted by scorpionlegend.", ts: now - 180 * min },
          { id: "s2", author: "Adopt Me Mega Servers", text: "Server 2 is now OFFLINE.", ts: now - 240 * min },
          { id: "s3", author: "Adopt Me Mega Servers", text: "Server 3 is now OFFLINE.", ts: now - 300 * min }
        ]
      },
      {
        id: "dm-scorpionlegend",
        kind: "dm",
        name: "scorpionlegend",
        sub: "Direct message",
        unread: 0,
        messages: [
          { id: "d1", author: "scorpionlegend", text: "Hey! Thanks for helping keep the servers running.", ts: now - 300 * min },
          { id: "d2", author: "scorpionlegend", text: "Ping me if you need a server opened.", ts: now - 298 * min }
        ]
      },
      {
        id: "dm-giraffe0021",
        kind: "dm",
        name: "Giraffe0021",
        sub: "Direct message",
        unread: 0,
        messages: [
          { id: "d3", author: "Giraffe0021", text: "My halloween grind home is closed for now, back later tonight.", ts: now - 420 * min }
        ]
      },
      {
        id: "dm-micca",
        kind: "dm",
        name: "Micca",
        sub: "Direct message",
        unread: 0,
        messages: []
      }
    ];
  }

  function renderThreads() {
    var wrap = $("#threadList");
    var q = state.msgQuery.trim().toLowerCase();
    if (!state.auth) {
      wrap.innerHTML = "";
      var prompt = document.createElement("button");
      prompt.type = "button";
      prompt.className = "row row-btn";
      prompt.innerHTML = "<div class=\"row-text\"><strong>Sign in to see your messages</strong><span>Use your adoptmegaservers.fans account</span></div>";
      prompt.addEventListener("click", openLogin);
      wrap.appendChild(prompt);
      return;
    }
    var channels = state.threads.filter(function (t) { return t.kind === "channel"; });
    var dms = state.threads.filter(function (t) { return t.kind === "dm"; });

    function matches(t) {
      if (!q) return true;
      if (t.name.toLowerCase().indexOf(q) !== -1) return true;
      return t.messages.some(function (m) { return m.text.toLowerCase().indexOf(q) !== -1; });
    }

    wrap.innerHTML = "";

    function section(label, items) {
      var shown = items.filter(matches);
      if (!shown.length) return;
      var h = document.createElement("div");
      h.className = "section-label";
      h.textContent = label;
      wrap.appendChild(h);
      shown.forEach(function (t) { wrap.appendChild(threadRow(t)); });
    }

    var cats = state.categories || [];
    var used = {};
    cats.forEach(function (c) {
      var items = channels.filter(function (t) { return t.categoryId === c.id; });
      if (!items.length) return;
      used[c.id] = true;
      section(c.name, items);
    });
    var loose = channels.filter(function (t) { return !t.categoryId || !used[t.categoryId]; });
    if (loose.length) section(cats.length ? "Other channels" : "Channels", loose);
    section("Direct messages", dms);

    if (!wrap.children.length) {
      var empty = document.createElement("div");
      empty.className = "empty";
      empty.innerHTML = "<strong>No messages found</strong>Try a different search.";
      wrap.appendChild(empty);
    }

    var unread = state.threads.reduce(function (n, t) { return n + (t.unread || 0); }, 0);
    var badge = $("#msgBadge");
    badge.textContent = unread > 9 ? "9+" : String(unread);
    badge.hidden = unread === 0;
  }

  function threadRow(t) {
    var row = document.createElement("button");
    row.className = "thread-row";
    row.type = "button";

    var av = document.createElement("div");
    av.className = "avatar" + (t.kind === "channel" ? " hash" : "");
    if (t.kind === "channel") {
      var ico = t.chanKind === "ANNOUNCEMENT" ? "i-megaphone" : t.chanKind === "FORUM" ? "i-forum" : "i-hash";
      av.innerHTML = '<svg class="ico"><use href="#' + ico + '"/></svg>';
    } else {
      av.textContent = initials(t.name);
    }

    var info = document.createElement("div");
    info.className = "thread-info";
    var nameRow = document.createElement("div");
    nameRow.className = "thread-name-row";
    var name = document.createElement("strong");
    name.textContent = (t.kind === "channel" ? "#" : "") + t.name;
    nameRow.appendChild(name);
    if (t.kind === "dm") {
      var role = String(t.role || "USER").toUpperCase();
      var rb = document.createElement("span");
      rb.className = "role-badge " + role.toLowerCase();
      rb.textContent = role === "ADMIN" ? "Admin" : role === "HOST" ? "Host" : "User";
      nameRow.appendChild(rb);
    }
    var last = document.createElement("span");
    var lm = t.messages[t.messages.length - 1];
    last.textContent = lm ? lm.author + ": " + lm.text.replace(/\n/g, " ") : "No messages yet";
    info.appendChild(nameRow);
    info.appendChild(last);

    row.className = "thread-row" + (t.unread ? " is-unread" : "");
    row.appendChild(av);
    row.appendChild(info);

    if (t.unread) {
      var b = document.createElement("span");
      b.className = "unread";
      b.textContent = String(t.unread);
      row.appendChild(b);
    }

    row.addEventListener("click", function () { openThread(t.id); });
    return row;
  }

  function loadForumPosts(t) {
    if (!t || !t.remoteId || !state.auth) return;
    var id = t.id;
    apiFetch("/forums/" + encodeURIComponent(t.remoteId.replace(/^g-/, "")) + "/posts")
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (body) {
        if (!body || state.activeThread !== id) return;
        t.messages = normalizePosts(body);
        renderMessages(t);
        renderThreads();
      })
      .catch(function () {});
  }

  function openThread(id) {
    var t = state.threads.filter(function (x) { return x.id === id; })[0];
    if (!t) return;
    state.activeThread = id;
    if (t.unread) {
      state.readMarks = state.readMarks || {};
      state.readMarks[id] = t.unread;
    }
    t.unread = 0;
    renderThreads();
    saveStore({ threads: state.threads });

    $("#threadName").textContent = (t.kind === "channel" ? "#" : "") + t.name;
    $("#threadSub").textContent = t.sub;
    var av = $("#threadAvatar");
    av.className = "avatar avatar-sm" + (t.kind === "channel" ? " hash" : "");
    av.innerHTML = t.kind === "channel"
      ? '<svg class="ico"><use href="#' + (t.chanKind === "ANNOUNCEMENT" ? "i-megaphone" : t.chanKind === "FORUM" ? "i-forum" : "i-hash") + '"/></svg>'
      : "";
    if (t.kind !== "channel") av.textContent = initials(t.name);

    var np = $("#newPostBtn");
    if (np) np.hidden = t.chanKind !== "FORUM";
    var comp = $("#composer");
    if (comp) comp.hidden = t.chanKind === "FORUM";

    renderMessages(t);
    if (t.chanKind === "FORUM") {
      loadForumPosts(t);
    } else if (t.remoteId && state.auth) {
      apiFetch("/messages/" + encodeURIComponent(t.remoteId))
        .then(function (r) { return r.ok ? r.json() : null; })
        .then(function (body) {
          if (!body || state.activeThread !== id) return;
          t.messages = normalizeMessages(body, state.meId);
          renderMessages(t);
          renderThreads();
        })
        .catch(function () {});
    }
    var overlay = $("#thread");
    overlay.classList.add("is-open");
    overlay.setAttribute("aria-hidden", "false");
    setTimeout(function () { $("#composerInput").focus(); }, 280);
  }

  function closeThread() {
    closePost();
    var overlay = $("#thread");
    overlay.classList.remove("is-open");
    overlay.setAttribute("aria-hidden", "true");
    var upd = $("#threadUpdated");
    if (upd) {
      upd.hidden = true;
      upd.textContent = "";
    }
    state.threadUpdatedAt = null;
    state.activeThread = null;
  }

  function appendLinkified(parent, text) {
    var re = /(https?:\/\/[^\s<>"']+)/gi;
    var last = 0;
    var m;
    while ((m = re.exec(text)) !== null) {
      if (m.index > last) parent.appendChild(document.createTextNode(text.slice(last, m.index)));
      var url = m[1].replace(/[.,;:!?)\]]+$/, "");
      var a = document.createElement("a");
      a.href = url;
      a.textContent = url;
      a.target = "_blank";
      a.rel = "noopener noreferrer";
      parent.appendChild(a);
      last = m.index + url.length;
      re.lastIndex = last;
    }
    if (last < text.length) parent.appendChild(document.createTextNode(text.slice(last)));
  }

  function renderPosts(t, body) {
    t.messages.forEach(function (p) {
      var card = document.createElement("div");
      card.className = "post-card";

      var title = document.createElement("div");
      title.className = "post-title";
      title.textContent = p.title || p.text || "(untitled post)";
      card.appendChild(title);

      if (p.tags && p.tags.length) {
        var tagRow = document.createElement("div");
        tagRow.className = "post-tags";
        p.tags.forEach(function (name) {
          var tag = document.createElement("span");
          tag.className = "post-tag";
          tag.textContent = name;
          tagRow.appendChild(tag);
        });
        card.appendChild(tagRow);
      }

      var meta = document.createElement("div");
      meta.className = "post-meta";
      var who = document.createElement("strong");
      who.textContent = p.mine ? "You" : p.author;
      var time = document.createElement("time");
      time.textContent = timeLabel(p.ts);
      var replies = document.createElement("span");
      replies.className = "post-replies";
      var n = Number(p.replies) || 0;
      replies.textContent = n + (n === 1 ? " reply" : " replies");
      meta.appendChild(who);
      meta.appendChild(time);
      meta.appendChild(replies);
      card.appendChild(meta);

      card.setAttribute("role", "button");
      card.setAttribute("tabindex", "0");
      card.addEventListener("click", function () { openPost(p.id); });
      card.addEventListener("keydown", function (ev) {
        if (ev.key === "Enter" || ev.key === " ") { ev.preventDefault(); openPost(p.id); }
      });

      body.appendChild(card);
    });
  }

  function openPost(postId) {
    var t = state.threads.filter(function (x) { return x.id === state.activeThread; })[0];
    if (!t || !t.remoteId) return;
    var gid = t.remoteId.replace(/^g-/, "");
    state.activePost = postId;
    $("#postTitle").textContent = "Post";
    $("#postSub").textContent = t.name;
    var body = $("#postBody");
    body.innerHTML = '<div class="empty"><strong>Loading</strong>Fetching this post.</div>';
    var ov = $("#post");
    ov.classList.add("is-open");
    ov.setAttribute("aria-hidden", "false");
    apiFetch("/forums/" + encodeURIComponent(gid) + "/posts/" + encodeURIComponent(postId))
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (payload) {
        if (state.activePost !== postId) return;
        if (!payload) {
          body.innerHTML = '<div class="empty"><strong>Could not load</strong>This post is unavailable.</div>';
          return;
        }
        renderPostDetail(payload, t);
      })
      .catch(function () {
        if (state.activePost !== postId) return;
        body.innerHTML = '<div class="empty"><strong>Could not load</strong>Check your connection and try again.</div>';
      });
  }

  function closePost() {
    var ov = $("#post");
    ov.classList.remove("is-open");
    ov.setAttribute("aria-hidden", "true");
    state.activePost = null;
  }

  function sendReply(text) {
    var t = state.threads.filter(function (x) { return x.id === state.activeThread; })[0];
    var postId = state.activePost;
    if (!t || !t.remoteId || !postId || !state.auth) return;
    var gid = t.remoteId.replace(/^g-/, "");
    var input = $("#postInput");
    var btn = $("#postComposer .send-btn");
    if (btn) btn.disabled = true;
    apiFetch("/forums/" + encodeURIComponent(gid) + "/posts/" + encodeURIComponent(postId) + "/replies", {
      method: "POST",
      body: { body: text }
    })
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (saved) {
        if (btn) btn.disabled = false;
        if (!saved) return;
        if (input) input.value = "";
        if (state.activePost !== postId) return;
        openPost(postId);
      })
      .catch(function () {
        if (btn) btn.disabled = false;
      });
  }

  function openNewPost() {
    var t = state.threads.filter(function (x) { return x.id === state.activeThread; })[0];
    if (!t || !t.remoteId || t.chanKind !== "FORUM") return;
    $("#newPostTitle").textContent = "New post";
    $("#newPostSub").textContent = t.name;
    $("#newPostTitleInput").value = "";
    $("#newPostBodyInput").value = "";
    $("#newPostTagsInput").value = "";
    var err = $("#newPostError");
    err.hidden = true;
    err.textContent = "";
    var ov = $("#newpost");
    ov.classList.add("is-open");
    ov.setAttribute("aria-hidden", "false");
    setTimeout(function () { $("#newPostTitleInput").focus(); }, 280);
  }

  function closeNewPost() {
    var ov = $("#newpost");
    ov.classList.remove("is-open");
    ov.setAttribute("aria-hidden", "true");
  }

  function submitNewPost() {
    var t = state.threads.filter(function (x) { return x.id === state.activeThread; })[0];
    if (!t || !t.remoteId || !state.auth) return;
    var gid = t.remoteId.replace(/^g-/, "");
    var title = $("#newPostTitleInput").value.trim();
    var text = $("#newPostBodyInput").value.trim();
    var tags = $("#newPostTagsInput").value.split(",").map(function (s) { return s.trim(); }).filter(Boolean);
    var err = $("#newPostError");
    var btn = $("#newPostSubmit");
    if (!title) {
      err.textContent = "A title is required.";
      err.hidden = false;
      return;
    }
    err.hidden = true;
    btn.disabled = true;
    apiFetch("/forums/" + encodeURIComponent(gid) + "/posts", {
      method: "POST",
      body: { title: title, body: text, tags: tags }
    })
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (saved) {
        btn.disabled = false;
        if (!saved) {
          err.textContent = "Could not publish. Try again.";
          err.hidden = false;
          return;
        }
        closeNewPost();
        loadForumPosts(t);
      })
      .catch(function () {
        btn.disabled = false;
        err.textContent = "Could not publish. Check your connection.";
        err.hidden = false;
      });
  }

  function renderPostDetail(payload, t) {
    var body = $("#postBody");
    body.innerHTML = "";
    var p = (payload && (payload.post || payload)) || {};
    var replies = payload && (payload.replies || payload.comments || payload.children || payload.messages || payload.posts);
    var list = Array.isArray(replies) ? replies : [];

    var wrap = document.createElement("div");
    wrap.className = "post-detail";

    var title = document.createElement("div");
    title.className = "post-detail-title";
    title.textContent = String(p.title || p.name || "(untitled post)");
    wrap.appendChild(title);

    var tags = p.tags || p.labels || [];
    if (Array.isArray(tags) && tags.length) {
      var tagRow = document.createElement("div");
      tagRow.className = "post-tags";
      tags.forEach(function (g) {
        var name = String((g && g.name) || g || "");
        if (!name) return;
        var tag = document.createElement("span");
        tag.className = "post-tag";
        tag.textContent = name;
        tagRow.appendChild(tag);
      });
      wrap.appendChild(tagRow);
    }

    var author = p.author || p.sender || p.user || {};
    var meta = document.createElement("div");
    meta.className = "post-meta";
    var who = document.createElement("strong");
    who.textContent = String(author.name || author.username || p.authorName || "Them");
    var time = document.createElement("time");
    time.textContent = timeLabel(p.createdAt || p.created_at || Date.now());
    meta.appendChild(who);
    meta.appendChild(time);
    wrap.appendChild(meta);

    var text = String(p.body || p.content || p.text || "");
    if (text) {
      var textEl = document.createElement("div");
      textEl.className = "post-detail-body";
      appendLinkified(textEl, text);
      wrap.appendChild(textEl);
    }

    if (list.length) {
      var div = document.createElement("div");
      div.className = "divider";
      div.textContent = list.length === 1 ? "1 reply" : list.length + " replies";
      wrap.appendChild(div);
      list.forEach(function (r) {
        var ra = r.author || r.sender || r.user || {};
        var row = document.createElement("div");
        row.className = "post-reply";
        var head = document.createElement("div");
        head.className = "post-reply-head";
        var rn = document.createElement("strong");
        rn.textContent = String(ra.name || ra.username || r.authorName || "Them");
        var rt = document.createElement("time");
        rt.textContent = timeLabel(r.createdAt || r.created_at || Date.now());
        head.appendChild(rn);
        head.appendChild(rt);
        var rb = document.createElement("div");
        rb.className = "post-reply-body";
        appendLinkified(rb, String(r.body || r.content || r.text || ""));
        row.appendChild(head);
        row.appendChild(rb);
        wrap.appendChild(row);
      });
    }

    body.appendChild(wrap);
    $("#postTitle").textContent = String(p.title || p.name || "Post");
    $("#postSub").textContent = t.name;
  }

  function renderMessages(t) {
    var body = $("#threadBody");
    body.innerHTML = "";
    if (!t.messages.length) {
      var empty = document.createElement("div");
      empty.className = "empty";
      empty.innerHTML = t.chanKind === "FORUM"
        ? "<strong>No posts yet</strong>Start the first post in this forum."
        : "<strong>No messages yet</strong>Say hello to start the conversation.";
      body.appendChild(empty);
      return;
    }
    if (t.chanKind === "FORUM") {
      renderPosts(t, body);
      return;
    }
    var lastDay = null;
    t.messages.forEach(function (m) {
      var day = dayLabel(m.ts);
      if (day !== lastDay) {
        var div = document.createElement("div");
        div.className = "divider";
        div.textContent = day;
        body.appendChild(div);
        lastDay = day;
      }
      var row = document.createElement("div");
      row.className = "msg" + (m.mine && !m.announcement ? " mine" : "");
      if (m.mine && !m.announcement) {
        row.classList.add("is-pressable");
        row.setAttribute("data-msg-id", m.id);
      }

      var av = document.createElement("div");
      if (m.announcement) {
        av.className = "avatar announce";
        var logo = document.createElement("img");
        logo.src = "icons/logo-heart-paw.png";
        logo.alt = "";
        av.appendChild(logo);
      } else {
        av.className = "avatar role-" + String(m.role || "USER").toLowerCase();
        av.textContent = initials(m.author);
      }

      var main = document.createElement("div");
      main.className = "msg-main";
      var head = document.createElement("div");
      head.className = "msg-author";
      var who = document.createElement("strong");
      who.textContent = m.announcement ? "Adopt Me Mega Servers" : (m.mine ? "You" : m.author);
      if (m.announcement) who.className = "is-announce";
      var badge = document.createElement("span");
      if (m.announcement) {
        badge.className = "role-badge app";
        badge.textContent = "APP";
        badge.title = "Command by " + m.author;
      } else {
        var role = String(m.role || "USER").toUpperCase();
        badge.className = "role-badge " + role.toLowerCase();
        badge.textContent = role === "ADMIN" ? "Admin" : role === "HOST" ? "Host" : "User";
      }
      var time = document.createElement("time");
      time.textContent = timeLabel(m.ts);
      head.appendChild(who);
      head.appendChild(badge);
      head.appendChild(time);
      var bubble = document.createElement("div");
      bubble.className = "bubble";
      if (m.announcement) {
        var emoji = m.command === "open" ? "\u{1F49A}" : m.command === "close" ? "\u{2764}\u{FE0F}" : "\u{1F504}";
        var pre = document.createElement("span");
        pre.className = "cmd-emoji";
        pre.setAttribute("aria-hidden", "true");
        pre.textContent = emoji;
        bubble.appendChild(pre);
      }
      appendLinkified(bubble, m.text);
      main.appendChild(head);
      main.appendChild(bubble);

      row.appendChild(av);
      row.appendChild(main);
      body.appendChild(row);
    });
    requestAnimationFrame(function () { body.scrollTop = body.scrollHeight; });
  }

  /* ---------------- message actions ---------------- */

  function activeMessage(id) {
    var t = state.threads.filter(function (x) { return x.id === state.activeThread; })[0];
    if (!t) return null;
    var m = t.messages.filter(function (x) { return x.id === id; })[0];
    return m ? { thread: t, msg: m } : null;
  }

  function closeMsgSheet() {
    var sheet = $("#msgSheet");
    var scrim = $("#msgSheetScrim");
    if (sheet) sheet.hidden = true;
    if (scrim) scrim.hidden = true;
    state.sheetMsgId = null;
  }

  function openMsgSheet(id) {
    var found = activeMessage(id);
    if (!found) return;
    state.sheetMsgId = id;
    var title = $("#msgSheetTitle");
    if (title) title.textContent = found.msg.text.slice(0, 60) || "Message";
    var sheet = $("#msgSheet");
    var scrim = $("#msgSheetScrim");
    if (scrim) scrim.hidden = false;
    if (sheet) sheet.hidden = false;
  }

  function closeEditSheet() {
    var sheet = $("#editSheet");
    var scrim = $("#editScrim");
    if (sheet) sheet.hidden = true;
    if (scrim) scrim.hidden = true;
    state.editMsgId = null;
  }

  function openEditSheet(id) {
    var found = activeMessage(id);
    if (!found) return;
    state.editMsgId = id;
    var input = $("#editInput");
    if (input) input.value = found.msg.text;
    var scrim = $("#editScrim");
    var sheet = $("#editSheet");
    if (scrim) scrim.hidden = false;
    if (sheet) sheet.hidden = false;
    if (input) {
      input.focus();
      input.setSelectionRange(input.value.length, input.value.length);
    }
  }

  function copyText(text) {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      return navigator.clipboard.writeText(text);
    }
    return new Promise(function (resolve, reject) {
      var ta = document.createElement("textarea");
      ta.value = text;
      ta.setAttribute("readonly", "");
      ta.style.position = "fixed";
      ta.style.opacity = "0";
      document.body.appendChild(ta);
      ta.select();
      var ok = false;
      try { ok = document.execCommand("copy"); } catch (e) { ok = false; }
      document.body.removeChild(ta);
      ok ? resolve() : reject(new Error("copy failed"));
    });
  }

  function editMessage(id, body) {
    var found = activeMessage(id);
    if (!found || !found.thread.remoteId) return Promise.resolve();
    return apiFetch("/messages/" + encodeURIComponent(found.thread.remoteId) + "/" + encodeURIComponent(id), {
      method: "PATCH",
      body: { body: body }
    }).then(function (r) {
      if (!r.ok) throw new Error("edit failed");
      return r.json().catch(function () { return {}; });
    }).then(function (res) {
      found.msg.text = typeof res.body === "string" ? res.body : body;
      renderMessages(found.thread);
      renderThreads();
      toast("Message updated");
    }).catch(function () { toast("Could not update message"); });
  }

  function deleteMessage(id) {
    var found = activeMessage(id);
    if (!found || !found.thread.remoteId) return Promise.resolve();
    return apiFetch("/messages/" + encodeURIComponent(found.thread.remoteId) + "/" + encodeURIComponent(id), {
      method: "DELETE"
    }).then(function (r) {
      if (!r.ok) throw new Error("delete failed");
      found.thread.messages = found.thread.messages.filter(function (x) { return x.id !== id; });
      renderMessages(found.thread);
      renderThreads();
      toast("Message deleted");
    }).catch(function () { toast("Could not delete message"); });
  }

  function wireMessageActions() {
    var body = $("#threadBody");
    if (!body) return;
    var timer = null;
    var pressed = null;

    function cancel() {
      clearTimeout(timer);
      timer = null;
      if (pressed) pressed.classList.remove("is-pressing");
      pressed = null;
    }

    body.addEventListener("touchstart", function (e) {
      var row = e.target.closest ? e.target.closest(".msg.is-pressable") : null;
      if (!row || e.touches.length !== 1) return;
      pressed = row;
      row.classList.add("is-pressing");
      timer = setTimeout(function () {
        var id = row.getAttribute("data-msg-id");
        cancel();
        if (id) openMsgSheet(id);
      }, 480);
    }, { passive: true });

    ["touchend", "touchcancel", "touchmove"].forEach(function (ev) {
      body.addEventListener(ev, cancel, { passive: true });
    });

    body.addEventListener("contextmenu", function (e) {
      var row = e.target.closest ? e.target.closest(".msg.is-pressable") : null;
      if (!row) return;
      e.preventDefault();
      var id = row.getAttribute("data-msg-id");
      if (id) openMsgSheet(id);
    });

    var sheet = $("#msgSheet");
    if (sheet) {
      sheet.addEventListener("click", function (e) {
        var btn = e.target.closest ? e.target.closest("[data-msg-action]") : null;
        if (!btn) return;
        var action = btn.getAttribute("data-msg-action");
        var id = state.sheetMsgId;
        closeMsgSheet();
        if (!id) return;
        if (action === "copy") {
          var found = activeMessage(id);
          if (!found) return;
          copyText(found.msg.text)
            .then(function () { toast("Copied to clipboard"); })
            .catch(function () { toast("Could not copy"); });
        } else if (action === "edit") {
          openEditSheet(id);
        } else if (action === "delete") {
          if (window.confirm("Delete this message for everyone? This cannot be undone.")) {
            deleteMessage(id);
          }
        }
      });
    }

    var scrim = $("#msgSheetScrim");
    if (scrim) scrim.addEventListener("click", closeMsgSheet);

    var editScrim = $("#editScrim");
    if (editScrim) editScrim.addEventListener("click", closeEditSheet);

    var editSheet = $("#editSheet");
    if (editSheet) {
      editSheet.addEventListener("click", function (e) {
        var btn = e.target.closest ? e.target.closest('[data-msg-action="edit-cancel"]') : null;
        if (btn) closeEditSheet();
      });
      editSheet.addEventListener("submit", function (e) {
        e.preventDefault();
        var id = state.editMsgId;
        var input = $("#editInput");
        var next = input ? input.value.trim() : "";
        if (!id || !next) return;
        closeEditSheet();
        editMessage(id, next);
      });
    }

    document.addEventListener("keydown", function (e) {
      if (e.key !== "Escape") return;
      closeMsgSheet();
      closeEditSheet();
    });
  }

  function sendMessage(text) {    var t = state.threads.filter(function (x) { return x.id === state.activeThread; })[0];
    if (!t) return;
    if (t.remoteId && state.auth) {
      apiFetch("/messages/" + encodeURIComponent(t.remoteId), { method: "POST", body: { body: text } })
        .then(function (r) { return r.ok ? r.json() : null; })
        .then(function (m) {
          if (!m) { toast("Could not send"); return; }
          t.messages.push({
            id: String(m.id || "u" + Date.now()),
            author: "You",
            mine: true,
            text: String(m.body || text),
            ts: m.createdAt || Date.now()
          });
          renderMessages(t);
          renderThreads();
          if (t.kind === "dm") notifyDm("You", text, t.id);
        })
        .catch(function () { toast("Could not send"); });
      return;
    }
    t.messages.push({ id: "u" + Date.now(), author: "You", mine: true, text: text, ts: Date.now() });
    saveStore({ threads: state.threads });
    renderMessages(t);
    renderThreads();
    if (t.kind === "dm") notifyDm("You", text, t.id);
  }

  /* ---------------- tabs ---------------- */
  function switchTab(name) {
    $$(".view").forEach(function (v) {
      v.classList.toggle("is-active", v.getAttribute("data-view") === name);
    });
    $$(".tab").forEach(function (b) {
      var on = b.getAttribute("data-tab") === name;
      b.classList.toggle("is-active", on);
      b.setAttribute("aria-selected", on ? "true" : "false");
    });
    if (name !== "messages") closeThread();
    var view = $('.view[data-view="' + name + '"]');
    if (view) view.scrollTop = 0;
  }

  /* ---------------- pull to refresh ---------------- */
  function refreshView(name) {
    var jobs = [];
    if (name === "servers" || name === "account") jobs.push(loadServers());
    if (name === "messages" || name === "account") {
      if (state.auth) jobs.push(loadMessages());
    }
    if (!jobs.length) return Promise.resolve();
    return Promise.all(jobs);
  }

  function markThreadUpdated() {
    var el = $("#threadUpdated");
    if (!el) return;
    state.threadUpdatedAt = Date.now();
    el.textContent = "Updated " + timeLabel(state.threadUpdatedAt);
    el.hidden = false;
  }

  function refreshThread(silent) {
    var t = state.threads.filter(function (x) { return x.id === state.activeThread; })[0];
    if (!t || !t.remoteId || !state.auth) return Promise.resolve();
    var path = t.chanKind === "FORUM"
      ? "/forums/" + encodeURIComponent(t.remoteId.replace(/^g-/, "")) + "/posts"
      : "/messages/" + encodeURIComponent(t.remoteId);
    return apiFetch(path)
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (body) {
        if (!body || state.activeThread !== t.id) return;
        var next = t.chanKind === "FORUM"
          ? normalizePosts(body)
          : normalizeMessages(body, state.meId);
        if (silent && messageSignature(next) === messageSignature(t.messages)) return;
        t.messages = next;
        renderMessages(t);
        renderThreads();
        if (!silent) markThreadUpdated();
      })
      .catch(function () {});
  }

  function messageSignature(list) {
    return list.map(function (m) { return m.id + ":" + m.text; }).join("|");
  }

  /* ---------------- live sync ---------------- */
  var SYNC_MS = 15000;
  var syncTimer = null;

  function messagesTabActive() {
    var v = $('.view[data-view="messages"]');
    return !!(v && v.classList.contains("is-active"));
  }

  function syncTick() {
    if (document.hidden || !state.auth || !messagesTabActive()) return Promise.resolve();
    var openId = state.activeThread;
    var keep = null;
    if (openId) {
      var cur = state.threads.filter(function (x) { return x.id === openId; })[0];
      if (cur) keep = cur.messages;
    }
    return loadMessages()
      .then(function () {
        if (!openId) return;
        var now = state.threads.filter(function (x) { return x.id === openId; })[0];
        if (now && keep) now.messages = keep;
        return refreshThread(true);
      })
      .catch(function () {});
  }

  function startMessageSync() {
    if (syncTimer) clearInterval(syncTimer);
    syncTimer = setInterval(syncTick, SYNC_MS);
    document.addEventListener("visibilitychange", function () {
      if (!document.hidden) syncTick();
    });
    window.addEventListener("focus", syncTick);
  }

  function attachPull(el, ind, label, onRefresh) {
    var THRESHOLD = 64;
    var MAX = 104;
    var startY = 0;
    var dist = 0;
    var tracking = false;
    var busy = false;

    function paint(d, isBusy) {
      ind.classList.toggle("is-on", !!isBusy || d > 4);
      ind.classList.toggle("is-busy", !!isBusy);
      label.textContent = isBusy
        ? "Refreshing..."
        : d >= THRESHOLD ? "Release to refresh" : "Pull to refresh";
    }

    function settle() {
      el.style.transition = "transform 0.22s ease";
      el.style.transform = "";
    }

    el.addEventListener("touchstart", function (e) {
      if (busy || e.touches.length !== 1 || el.scrollTop > 0) {
        tracking = false;
        return;
      }
      tracking = true;
      dist = 0;
      startY = e.touches[0].clientY;
    }, { passive: true });

    el.addEventListener("touchmove", function (e) {
      if (!tracking || busy) return;
      var dy = e.touches[0].clientY - startY;
      if (dy <= 0 || el.scrollTop > 0) {
        if (dist) {
          dist = 0;
          el.style.transition = "none";
          el.style.transform = "";
          paint(0, false);
        }
        return;
      }
      dist = Math.min(MAX, dy * 0.55);
      el.style.transition = "none";
      el.style.transform = "translateY(" + dist + "px)";
      paint(dist, false);
      if (e.cancelable) e.preventDefault();
    }, { passive: false });

    el.addEventListener("touchend", function () {
      if (!tracking) return;
      tracking = false;
      if (dist < THRESHOLD) {
        dist = 0;
        settle();
        paint(0, false);
        return;
      }
      busy = true;
      el.style.transition = "transform 0.22s ease";
      el.style.transform = "translateY(" + THRESHOLD + "px)";
      paint(dist, true);
      Promise.resolve(onRefresh()).then(function () {
        busy = false;
        dist = 0;
        settle();
        paint(0, false);
      });
    });

    el.addEventListener("touchcancel", function () {
      tracking = false;
      dist = 0;
      settle();
      paint(0, false);
    });
  }

  function wirePullToRefresh() {
    $$(".view").forEach(function (view) {
      attachPull(view, $("#pullIndicator"), $("#pullLabel"), function () {
        return refreshView(view.getAttribute("data-view"));
      });
    });
    var body = $("#threadBody");
    if (body) attachPull(body, $("#threadPull"), $("#threadPullLabel"), refreshThread);
  }

  /* ---------------- init ---------------- */
  function init() {
    var saved = loadStore();
    state.threads = seedThreads();
    if (saved.threads && Array.isArray(saved.threads)) {
      // keep local sent messages, refresh seeded content
      state.threads.forEach(function (t) {
        var old = saved.threads.filter(function (o) { return o.id === t.id; })[0];
        if (old && Array.isArray(old.messages)) {
          var mine = old.messages.filter(function (m) { return m.mine; });
          t.messages = t.messages.concat(mine);
          t.unread = 0;
        }
      });
    }
    state.alerts = !!saved.alerts;
    if (saved.auth && saved.auth.token) state.auth = saved.auth;
    if (saved.prefs && typeof saved.prefs === "object") {
      state.prefs = {
        open: saved.prefs.open !== false,
        close: saved.prefs.close !== false,
        refresh: saved.prefs.refresh === true,
        dm: saved.prefs.dm !== false
      };
    }
    if (state.alerts) {
      notifyPermission().then(function (perm) {
        if (perm !== "granted") {
          state.alerts = false;
          saveStore({ alerts: false });
          $("#alertSwitch").setAttribute("aria-checked", "false");
          renderPrefs();
        }
      });
    }
    $("#alertSwitch").setAttribute("aria-checked", state.alerts ? "true" : "false");
    renderPrefs();
    wirePrefs();
    renderAuth();
    if (state.auth) loadMessages();
    if (state.alerts) subscribePush();

    var nativeLn = nativeNotifications();
    if (nativeLn && nativeLn.createChannel) {
      nativeLn.createChannel({
        id: "ams-alerts",
        name: "Server alerts",
        description: "Server open and close alerts",
        importance: 4,
        visibility: 1,
        lights: true,
        lightColor: "#e8650a",
        vibration: true
      }).catch(function () {});
    }

    renderThreads();
    loadServers();
    wirePullToRefresh();
    wireMessageActions();
    startMessageSync();

    $$(".tab").forEach(function (b) {
      b.addEventListener("click", function () { switchTab(b.getAttribute("data-tab")); });
    });

    $$(".chip").forEach(function (c) {
      c.addEventListener("click", function () {
        state.filter = c.getAttribute("data-filter");
        $$(".chip").forEach(function (x) {
          var on = x === c;
          x.classList.toggle("is-on", on);
          x.setAttribute("aria-selected", on ? "true" : "false");
        });
        renderServers();
      });
    });

    $("#serverSearch").addEventListener("input", function (e) {
      state.query = e.target.value;
      renderServers();
    });
    $("#msgSearch").addEventListener("input", function (e) {
      state.msgQuery = e.target.value;
      renderThreads();
    });

    $("#refreshBtn").addEventListener("click", function () {
      loadServers().then(function () { toast("Servers refreshed"); });
    });

    $("#threadBack").addEventListener("click", closeThread);
    $("#postBack").addEventListener("click", closePost);
    $("#newPostBtn").addEventListener("click", openNewPost);
    $("#newPostBack").addEventListener("click", closeNewPost);
    $("#newPostForm").addEventListener("submit", function (e) {
      e.preventDefault();
      submitNewPost();
    });
    $("#postComposer").addEventListener("submit", function (e) {
      e.preventDefault();
      var input = $("#postInput");
      var text = input.value.trim();
      if (!text) return;
      sendReply(text);
    });
    $("#composer").addEventListener("submit", function (e) {
      e.preventDefault();
      var input = $("#composerInput");
      var text = input.value.trim();
      if (!text) return;
      input.value = "";
      sendMessage(text);
    });

    $("#alertSwitch").addEventListener("click", function () {
      var sw = this;
      function set(on) {
        state.alerts = on;
        sw.setAttribute("aria-checked", on ? "true" : "false");
        saveStore({ alerts: on });
        renderPrefs();
      }
      if (state.alerts) {
        set(false);
        unsubscribePush();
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
      var ask = notifyPermission();
      ask.then(function (perm) {
        if (perm === "granted") {
          set(true);
          toast("Server alerts on");
          showNotification("Alerts are on", "You'll be notified when a server opens or closes.", "ams-welcome");
          subscribePush();
        } else {
          set(false);
          toast(notifyBlockedMessage());
        }
      });
    });

    $("#profileBtn").addEventListener("click", function () {
      if (state.auth) logout().then(function () { toast("Signed out"); });
      else openLogin();
    });
    $("#loginClose").addEventListener("click", closeLogin);
    $("#loginForm").addEventListener("submit", function (e) {
      e.preventDefault();
      var email = $("#loginEmail").value.trim();
      var pass = $("#loginPass").value;
      var err = $("#loginErr");
      var btn = $("#loginSubmit");
      err.textContent = "";
      btn.disabled = true;
      btn.textContent = "Signing in…";
      login(email, pass).then(function (out) {
        btn.disabled = false;
        btn.textContent = "Sign in";
        if (!out.ok) { err.textContent = out.error || "Sign in failed"; return; }
        $("#loginPass").value = "";
        closeLogin();
        toast("Signed in as " + state.auth.email);
      });
    });

    $("#testNotifyBtn").addEventListener("click", function () {      if (!canNotify()) {
        toast("This browser can't show notifications");
        return;
      }
      var ask = notifyPermission();
      ask.then(function (perm) {
        if (perm !== "granted") {
          toast("Allow notifications to send a test");
          return;
        }
        showNotification("Server 1 is online", "Hosted by scorpionlegend — tap to join.", "ams-test")
          .then(function (ok) { toast(ok ? "Test notification sent" : "Could not show notification"); });
      });
    });

    $("#newMsgBtn").addEventListener("click", function () {
      toast("Pick a conversation below");
      var list = $("#threadList");
      if (list) list.scrollIntoView({ behavior: "smooth", block: "start" });
    });

    window.addEventListener("beforeinstallprompt", function (e) {
      e.preventDefault();
      state.installPrompt = e;
      $("#installGroup").hidden = false;
    });
    $("#installBtn").addEventListener("click", function () {
      if (!state.installPrompt) return;
      state.installPrompt.prompt();
      state.installPrompt = null;
      $("#installGroup").hidden = true;
    });

    if (nativeNotifications()) {
      if ("serviceWorker" in navigator) {
        navigator.serviceWorker.getRegistrations()
          .then(function (regs) { regs.forEach(function (r) { r.unregister(); }); })
          .catch(function () {});
      }
    } else if ("serviceWorker" in navigator && location.protocol.indexOf("http") === 0) {
      var swUrl = "sw.js" + (PUSH_SERVER ? "?push=" + encodeURIComponent(PUSH_SERVER) : "");
      navigator.serviceWorker.register(swUrl).catch(function () {});
    }
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }

  // Lets an external message source (or a test) raise a DM alert.
  window.AMS = window.AMS || {};
  window.AMS.notifyDm = notifyDm;
})();
