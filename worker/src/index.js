// Adopt Mega Servers push server.
//
// Stores Web Push subscriptions in KV and, on a cron trigger, polls the live
// server list. When a server's status changes it pushes a notification to every
// subscriber, so alerts arrive while the PWA is closed.
//
// Bindings (see wrangler.jsonc):
//   SUBS              KV namespace holding subscriptions and last-known statuses
//   VAPID_PUBLIC_KEY  base64url, safe to expose
//   VAPID_PRIVATE_KEY secret, set with `wrangler secret put`
//   VAPID_SUBJECT     mailto: or https: contact for the push service
//   SOURCE_API        URL returning the server list as JSON

import { sendPush, b64uEncode } from "./webpush.js";
import { TypingRoom } from "./typing-room.js";

export { TypingRoom };

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, PUT, PATCH, DELETE, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization",
  "Access-Control-Max-Age": "86400"
};

// The website's own API refuses cross-origin calls, so the app signs in through
// this worker and the worker replays the site's session cookie server-side.
const SITE = "https://adoptmegaservers.fans";

function cookiePairs(res) {
  const raw = res.headers.get("set-cookie") || "";
  return raw
    .split(/,(?=[^;]+=)/)
    .map((c) => c.split(";")[0].trim())
    .filter(Boolean)
    .join("; ");
}

async function siteLogin(email, password) {
  const csrfRes = await fetch(SITE + "/api/auth/csrf", { headers: { Accept: "application/json" } });
  if (!csrfRes.ok) return { ok: false, status: 502 };
  const csrfCookie = cookiePairs(csrfRes);
  const { csrfToken } = await csrfRes.json();
  const form = new URLSearchParams({
    csrfToken,
    email,
    password,
    callbackUrl: SITE + "/",
    json: "true"
  });
  const res = await fetch(SITE + "/api/auth/callback/credentials", {
    method: "POST",
    headers: {
      "Content-Type": "application/x-www-form-urlencoded",
      Cookie: csrfCookie,
      Accept: "application/json"
    },
    body: form.toString(),
    redirect: "manual"
  });
  const cookie = [csrfCookie, cookiePairs(res)].filter(Boolean).join("; ");
  const failed = /error=CredentialsSignin/.test(res.headers.get("location") || "");
  if (failed || !/session-token/.test(cookie)) return { ok: false, status: 401 };
  return { ok: true, cookie };
}

async function sessionOf(env, request, url) {
  const auth = request.headers.get("Authorization") || "";
  const token = auth.replace(/^Bearer\s+/i, "") || url.searchParams.get("token") || "";
  if (!token) return null;
  const rec = await env.SUBS.get("sess:" + token);
  if (!rec) return null;
  try {
    return { token, ...JSON.parse(rec) };
  } catch {
    return null;
  }
}

function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json", "Cache-Control": "no-store", ...CORS }
  });
}

async function subKey(endpoint) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(endpoint));
  return "sub:" + b64uEncode(new Uint8Array(digest));
}

async function fetchServers(env) {
  const res = await fetch(env.SOURCE_API, {
    headers: { Accept: "application/json" },
    cf: { cacheTtl: 0 }
  });
  if (!res.ok) throw new Error("source " + res.status);
  const data = await res.json();
  const list = Array.isArray(data) ? data : data.servers || [];
  return list.map((s) => ({
    id: s.id,
    serverNumber: s.serverNumber,
    status: s.status,
    link: s.robloxLink || null,
    host: s.host && s.host.name ? s.host.name : null
  }));
}

function stateMap(list) {
  const out = {};
  for (const s of list) out[s.id] = { status: s.status, link: s.link || null };
  return out;
}

// Older records stored a bare status string; accept both shapes.
function prevState(prev, id) {
  const v = prev && prev[id];
  if (!v) return null;
  if (typeof v === "string") return { status: v, link: null };
  return v;
}

// Categories a subscriber can opt into. Refresh is off by default because a
// host re-linking a server is noisier than an open or close.
const DEFAULT_PREFS = { open: true, close: true, refresh: false, dm: true };
const CATEGORIES = Object.keys(DEFAULT_PREFS);

function prefsOf(sub) {
  const p = (sub && sub.prefs) || {};
  return {
    open: p.open !== false,
    close: p.close !== false,
    refresh: p.refresh === true,
    dm: p.dm !== false
  };
}

async function listSubscriptions(env) {
  const out = [];
  let cursor;
  do {
    const page = await env.SUBS.list({ prefix: "sub:", cursor });
    for (const k of page.keys) {
      const raw = await env.SUBS.get(k.name);
      if (!raw) continue;
      try {
        out.push({ key: k.name, sub: JSON.parse(raw) });
      } catch {
        await env.SUBS.delete(k.name);
      }
    }
    cursor = page.list_complete ? undefined : page.cursor;
  } while (cursor);
  return out;
}

async function broadcast(env, payload, category, exclude) {
  const all = await listSubscriptions(env);
  const subs = (category
    ? all.filter(({ sub }) => prefsOf(sub)[category])
    : all
  ).filter(({ sub }) => !exclude || sub.endpoint !== exclude);
  if (!subs.length) {
    return { sent: 0, pruned: 0, total: all.length, matched: 0, errors: [] };
  }

  const vapid = {
    subject: env.VAPID_SUBJECT,
    publicKey: env.VAPID_PUBLIC_KEY,
    privateKey: env.VAPID_PRIVATE_KEY
  };
  const body = JSON.stringify(payload);

  let sent = 0;
  let pruned = 0;
  const errors = [];
  const results = await Promise.allSettled(
    subs.map(async ({ key, sub }) => {
      const r = await sendPush(sub, body, vapid);
      if (r.gone) {
        await env.SUBS.delete(key);
        return { pruned: true };
      }
      if (!r.ok) return { error: "status " + r.status };
      return { sent: true };
    })
  );
  for (const r of results) {
    if (r.status === "rejected") {
      errors.push(String((r.reason && r.reason.message) || r.reason));
      continue;
    }
    if (r.value.pruned) pruned++;
    else if (r.value.sent) sent++;
    else if (r.value.error) errors.push(r.value.error);
  }
  return { sent, pruned, total: all.length, matched: subs.length, errors };
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: CORS });
    }

    if (url.pathname === "/vapid-public-key") {
      return json({ key: env.VAPID_PUBLIC_KEY });
    }

    if (url.pathname === "/health") {
      return json({ ok: true });
    }

    if (url.pathname === "/servers" && request.method === "GET") {
      try {
        const res = await fetch(env.SOURCE_API, {
          headers: { Accept: "application/json" },
          cf: { cacheTtl: 0 }
        });
        if (!res.ok) throw new Error("source " + res.status);
        const data = await res.json();
        const list = Array.isArray(data) ? data : data.servers || [];
        const servers = list.map((s) => ({
          id: s.id,
          serverNumber: s.serverNumber,
          robloxLink: s.robloxLink || null,
          description: s.description || null,
          status: s.status,
          badges: Array.isArray(s.badges) ? s.badges : [],
          host: s.host && s.host.name ? { name: s.host.name, id: s.host.id || null } : null
        }));
        return json({ servers, fetchedAt: new Date().toISOString() });
      } catch (e) {
        return json({ error: String(e.message || e) }, 502);
      }
    }

    if (url.pathname === "/status") {
      try {
        const list = await fetchServers(env);
        return json({ servers: list, fetchedAt: new Date().toISOString() });
      } catch (e) {
        return json({ error: String(e.message || e) }, 502);
      }
    }

    if (url.pathname === "/login" && request.method === "POST") {
      let body;
      try {
        body = await request.json();
      } catch {
        return json({ error: "invalid json" }, 400);
      }
      const email = String((body && body.email) || "").trim();
      const password = String((body && body.password) || "");
      if (!email || !password) return json({ error: "email and password required" }, 400);
      const out = await siteLogin(email, password);
      if (!out.ok) return json({ error: "invalid credentials" }, out.status);
      const token = b64uEncode(crypto.getRandomValues(new Uint8Array(24)));
      await env.SUBS.put(
        "sess:" + token,
        JSON.stringify({ cookie: out.cookie, email, createdAt: Date.now() })
      );
      return json({ ok: true, token, email });
    }

    if (url.pathname === "/logout" && request.method === "POST") {
      const sess = await sessionOf(env, request, url);
      if (sess) await env.SUBS.delete("sess:" + sess.token);
      return json({ ok: true });
    }

    if (url.pathname === "/session" && request.method === "GET") {
      const sess = await sessionOf(env, request, url);
      return sess ? json({ ok: true, email: sess.email }) : json({ error: "unauthorized" }, 401);
    }

    // Live typing over a WebSocket, one Durable Object per thread. The token
    // travels in the query string because a WebSocket cannot send headers.
    if (url.pathname === "/typing/ws") {
      const sess = await sessionOf(env, request, url);
      if (!sess) return json({ error: "unauthorized" }, 401);
      const thread = String(url.searchParams.get("thread") || "").slice(0, 120);
      if (!thread) return json({ error: "thread required" }, 400);
      const name = String(url.searchParams.get("name") || sess.email || "Someone").slice(0, 60);
      const id = env.TYPING.idFromName(thread);
      const stub = env.TYPING.get(id);
      const inner = new URL("https://typing-room/connect");
      inner.searchParams.set("name", name);
      return stub.fetch(
        new Request(inner.toString(), {
          headers: { Upgrade: request.headers.get("Upgrade") || "websocket" }
        })
      );
    }

    // Ephemeral typing state in KV with a short TTL. The website has no typing
    // endpoint, so this covers app-to-app typing only. One key per thread keeps
    // reads read-after-write consistent; KV list() is eventually consistent and
    // would make a 3s indicator lag.
    if (url.pathname === "/typing" && request.method === "POST") {
      const sess = await sessionOf(env, request, url);
      if (!sess) return json({ error: "unauthorized" }, 401);
      let body = {};
      try {
        body = await request.json();
      } catch {
        body = {};
      }
      const thread = String((body && body.thread) || "").slice(0, 120);
      const name = String((body && body.name) || "").slice(0, 60);
      if (!thread) return json({ error: "thread required" }, 400);
      const key = "typing:" + thread;
      let map = {};
      try {
        map = JSON.parse((await env.SUBS.get(key)) || "{}") || {};
      } catch {
        map = {};
      }
      const now = Date.now();
      const next = {};
      for (const k of Object.keys(map)) {
        const v = map[k];
        if (v && now - Number(v.ts || 0) < 8000) next[k] = v;
      }
      next[sess.email] = { name: name || sess.email, ts: now };
      await env.SUBS.put(key, JSON.stringify(next), { expirationTtl: 60 });
      // Mirror the activity to the website so site users see app users typing.
      // The site's contract is { active, clientId, post } and it rejects the
      // request unless `post` is present, so send null for DMs and channels.
      try {
        await fetch(SITE + "/api/messages/" + encodeURIComponent(thread) + "/typing", {
          method: "POST",
          headers: {
            Cookie: sess.cookie,
            "Content-Type": "application/json",
            Accept: "application/json"
          },
          body: JSON.stringify({
            active: true,
            clientId: String((body && body.clientId) || crypto.randomUUID()),
            post: null
          })
        });
      } catch {
        // the site endpoint may be unavailable; app-to-app typing still works
      }
      return json({ ok: true });
    }

    if (url.pathname === "/typing" && request.method === "GET") {
      const sess = await sessionOf(env, request, url);
      if (!sess) return json({ error: "unauthorized" }, 401);
      const thread = String(url.searchParams.get("thread") || "").slice(0, 120);
      if (!thread) return json({ names: [] });
      let map = {};
      try {
        map = JSON.parse((await env.SUBS.get("typing:" + thread)) || "{}") || {};
      } catch {
        map = {};
      }
      const now = Date.now();
      const names = [];
      for (const k of Object.keys(map)) {
        if (k === sess.email) continue;
        const v = map[k];
        if (v && now - Number(v.ts || 0) < 8000 && v.name) names.push(String(v.name));
      }
      // Merge in anyone typing on the website itself, so site users appear too.
      try {
        const res = await fetch(
          SITE + "/api/messages/" + encodeURIComponent(thread) + "/typing",
          { headers: { Cookie: sess.cookie, Accept: "application/json" }, cf: { cacheTtl: 0 } }
        );
        if (res.ok) {
          const body = await res.json();
          const list = body && (Array.isArray(body.users) ? body.users : Array.isArray(body.names) ? body.names : []);
          for (const u of list) {
            const name = String((u && u.name) || u || "").slice(0, 60);
            if (name && names.indexOf(name) === -1) names.push(name);
          }
        }
      } catch {
        // the site endpoint may not be deployed yet; app-to-app typing still works
      }
      return json({ names });
    }

    // Read-through proxy for the website's profile pictures. The site route
    // requires a session and 307-redirects to a signed storage URL, so follow
    // the redirect here and stream the bytes back with a private cache.
    if (url.pathname.startsWith("/profile-pictures/")) {
      const sess = await sessionOf(env, request, url);
      if (!sess) return new Response(null, { status: 401, headers: CORS });
      const rest = url.pathname.slice("/profile-pictures".length);
      const target = SITE + "/api/profile-pictures" + rest + (url.search ? url.search.replace(/[?&]token=[^&]*/, "") : "");
      const res = await fetch(target, { headers: { Cookie: sess.cookie }, redirect: "follow" });
      if (!res.ok) return new Response(null, { status: res.status, headers: CORS });
      return new Response(res.body, {
        status: 200,
        headers: {
          "Content-Type": res.headers.get("Content-Type") || "image/jpeg",
          "Cache-Control": "private, max-age=300",
          ...CORS
        }
      });
    }

    // Public sign-up and password reset, proxied so the app never talks to the
    // site origin directly (CORS) and the site stays the single source of truth.
    if (url.pathname === "/register" && request.method === "POST") {
      const res = await fetch(SITE + "/api/register", {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "application/json" },
        body: await request.text()
      });
      return new Response(await res.text(), {
        status: res.status,
        headers: { "Content-Type": "application/json", "Cache-Control": "no-store", ...CORS }
      });
    }

    if (url.pathname === "/password-reset" && request.method === "POST") {
      const res = await fetch(SITE + "/api/password-reset/request", {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "application/json" },
        body: await request.text()
      });
      return new Response(await res.text(), {
        status: res.status,
        headers: { "Content-Type": "application/json", "Cache-Control": "no-store", ...CORS }
      });
    }

    // Read-through proxy for profile picture upload and removal.
    if (url.pathname === "/account/picture") {
      const sess = await sessionOf(env, request, url);
      if (!sess) return json({ error: "unauthorized" }, 401);
      const init = {
        method: request.method,
        headers: { Cookie: sess.cookie, Accept: "application/json" }
      };
      if (request.method === "POST") {
        init.headers["Content-Type"] = request.headers.get("Content-Type") || "";
        init.body = await request.arrayBuffer();
      }
      const res = await fetch(SITE + "/api/account/picture", init);
      const text = await res.text();
      return new Response(text, {
        status: res.status,
        headers: { "Content-Type": "application/json", "Cache-Control": "no-store", ...CORS }
      });
    }

    // Custom emojis: library, upload, removal and upload-role settings.
    if (url.pathname === "/emojis" || url.pathname.startsWith("/emojis/")) {
      const sess = await sessionOf(env, request, url);
      if (!sess) return json({ error: "unauthorized" }, 401);
      const rest = url.pathname.slice("/emojis".length);
      const init = {
        method: request.method,
        headers: { Cookie: sess.cookie, Accept: request.headers.get("Accept") || "application/json" }
      };
      if (request.method === "POST" || request.method === "PATCH") {
        init.headers["Content-Type"] = request.headers.get("Content-Type") || "";
        init.body = await request.arrayBuffer();
      }
      const res = await fetch(SITE + "/api/emojis" + rest + (url.search || ""), init);
      return new Response(await res.arrayBuffer(), {
        status: res.status,
        headers: {
          "Content-Type": res.headers.get("Content-Type") || "application/json",
          "Cache-Control": "no-store",
          ...CORS
        }
      });
    }

    // Message and post reactions.
    if (url.pathname === "/reactions") {
      const sess = await sessionOf(env, request, url);
      if (!sess) return json({ error: "unauthorized" }, 401);
      const init = { method: request.method, headers: { Cookie: sess.cookie, Accept: "application/json" } };
      if (request.method === "PUT") {
        init.headers["Content-Type"] = "application/json";
        init.body = await request.text();
      }
      const res = await fetch(SITE + "/api/reactions" + (url.search || ""), init);
      return new Response(await res.text(), {
        status: res.status,
        headers: { "Content-Type": "application/json", "Cache-Control": "no-store", ...CORS }
      });
    }

    // Read-through proxy for the website's account self-editing.
    if (url.pathname === "/account") {
      const sess = await sessionOf(env, request, url);
      if (!sess) return json({ error: "unauthorized" }, 401);
      const init = { method: request.method, headers: { Cookie: sess.cookie, Accept: "application/json" } };
      if (request.method === "PATCH") {
        init.headers["Content-Type"] = "application/json";
        init.body = await request.text();
      }
      const res = await fetch(SITE + "/api/account", init);
      const text = await res.text();
      return new Response(text, {
        status: res.status,
        headers: { "Content-Type": "application/json", "Cache-Control": "no-store", ...CORS }
      });
    }

    // Read-through proxy for updating a server (host dashboard).
    if (url.pathname.startsWith("/servers/") && request.method === "PATCH") {
      const sess = await sessionOf(env, request, url);
      if (!sess) return json({ error: "unauthorized" }, 401);
      const rest = url.pathname.slice("/servers".length);
      const res = await fetch(SITE + "/api/servers" + rest, {
        method: "PATCH",
        headers: { Cookie: sess.cookie, Accept: "application/json", "Content-Type": "application/json" },
        body: await request.text()
      });
      const text = await res.text();
      return new Response(text, {
        status: res.status,
        headers: { "Content-Type": "application/json", "Cache-Control": "no-store", ...CORS }
      });
    }

    // Read-through proxy for the website's message system.
    if (url.pathname.startsWith("/messages")) {
      const sess = await sessionOf(env, request, url);
      if (!sess) return json({ error: "unauthorized" }, 401);
      const rest = url.pathname.slice("/messages".length) || "";
      const target = SITE + "/api/messages" + rest + (url.search ? url.search.replace(/[?&]token=[^&]*/, "") : "");
      const init = { method: request.method, headers: { Cookie: sess.cookie, Accept: "application/json" } };
      if (request.method === "POST") {
        init.headers["Content-Type"] = "application/json";
        init.body = await request.text();
      }
      const res = await fetch(target, init);
      const text = await res.text();
      return new Response(text, {
        status: res.status,
        headers: { "Content-Type": "application/json", "Cache-Control": "no-store", ...CORS }
      });
    }

    // Read-through proxy for the website's forum posts.
    if (url.pathname.startsWith("/forums")) {
      const sess = await sessionOf(env, request, url);
      if (!sess) return json({ error: "unauthorized" }, 401);
      const rest = url.pathname.slice("/forums".length) || "";
      const target = SITE + "/api/forums" + rest + (url.search ? url.search.replace(/[?&]token=[^&]*/, "") : "");
      const init = { method: request.method, headers: { Cookie: sess.cookie, Accept: "application/json" } };
      if (request.method === "POST") {
        init.headers["Content-Type"] = "application/json";
        init.body = await request.text();
      }
      const res = await fetch(target, init);
      const text = await res.text();
      return new Response(text, {
        status: res.status,
        headers: { "Content-Type": "application/json", "Cache-Control": "no-store", ...CORS }
      });
    }

    if (url.pathname === "/subscribe" && request.method === "POST") {
      let body;
      try {
        body = await request.json();
      } catch {
        return json({ error: "invalid json" }, 400);
      }
      const sub = body && body.subscription;
      if (!sub || !sub.endpoint || !sub.keys || !sub.keys.p256dh || !sub.keys.auth) {
        return json({ error: "invalid subscription" }, 400);
      }
      const key = await subKey(sub.endpoint);
      // Keep existing prefs when the caller does not send any, so a re-subscribe
      // from the service worker does not silently reset the user's choices.
      let prefs = DEFAULT_PREFS;
      const existing = await env.SUBS.get(key);
      if (existing) {
        try {
          prefs = prefsOf(JSON.parse(existing));
        } catch {
          prefs = DEFAULT_PREFS;
        }
      }
      if (body.prefs && typeof body.prefs === "object") {
        prefs = prefsOf({ prefs: body.prefs });
      }
      await env.SUBS.put(key, JSON.stringify({ ...sub, prefs }));
      return json({ ok: true, prefs });
    }

    if (url.pathname === "/prefs" && request.method === "POST") {
      let body;
      try {
        body = await request.json();
      } catch {
        return json({ error: "invalid json" }, 400);
      }
      if (!body || !body.endpoint) return json({ error: "endpoint required" }, 400);
      const key = await subKey(body.endpoint);
      const raw = await env.SUBS.get(key);
      if (!raw) return json({ error: "not subscribed" }, 404);
      let rec;
      try {
        rec = JSON.parse(raw);
      } catch {
        return json({ error: "corrupt record" }, 500);
      }
      rec.prefs = prefsOf({ prefs: body.prefs || {} });
      await env.SUBS.put(key, JSON.stringify(rec));
      return json({ ok: true, prefs: rec.prefs });
    }

    // Direct-message alerts. The app has no message backend yet, so this is the
    // endpoint a real one would call when a message arrives for a subscriber.
    if (url.pathname === "/notify-dm" && request.method === "POST") {
      let body;
      try {
        body = await request.json();
      } catch {
        return json({ error: "invalid json" }, 400);
      }
      const from = String((body && body.from) || "a host").slice(0, 60);
      const preview = String((body && body.preview) || "Sent you a message").slice(0, 140);
      const exclude = body && body.exclude ? String(body.exclude) : null;
      const result = await broadcast(
        env,
        {
          title: `New message from ${from}`,
          body: preview,
          url: "./",
          tag: "dm-" + String((body && body.threadId) || from)
        },
        "dm",
        exclude
      );
      return json(result);
    }

    if (url.pathname === "/unsubscribe" && request.method === "POST") {
      let body;
      try {
        body = await request.json();
      } catch {
        return json({ error: "invalid json" }, 400);
      }
      if (!body || !body.endpoint) return json({ error: "endpoint required" }, 400);
      await env.SUBS.delete(await subKey(body.endpoint));
      return json({ ok: true });
    }

    // Manual trigger, useful for testing a real push without waiting for cron.
    // Pass {category} to exercise one category's preference filtering.
    if (url.pathname === "/test-push" && request.method === "POST") {
      let body = {};
      try {
        body = (await request.json()) || {};
      } catch {
        body = {};
      }
      const category = CATEGORIES.includes(body.category) ? body.category : null;
      const titles = {
        open: "Server 1 is online",
        close: "Server 1 is offline",
        refresh: "Server 1 refreshed",
        dm: "New message from scorpionlegend"
      };
      const result = await broadcast(
        env,
        {
          title: category ? titles[category] : "Adopt Mega test alert",
          body: category
            ? `Test of the "${category}" alert category.`
            : "Push is working — you will get alerts while the app is closed.",
          url: "./",
          tag: category ? `test-${category}` : "ams-test"
        },
        category
      );
      return json({ ...result, category });
    }

    return json({ error: "not found" }, 404);
  },

  async scheduled(event, env, ctx) {
    ctx.waitUntil(
      (async () => {
        const list = await fetchServers(env);
        const now = stateMap(list);
        const prevRaw = await env.SUBS.get("state:statuses");
        const prev = prevRaw ? JSON.parse(prevRaw) : null;

        if (prev) {
          for (const s of list) {
            const before = prevState(prev, s.id);
            if (!before) continue;
            const wasOnline = before.status === "ONLINE";
            const isOnline = s.status === "ONLINE";

            if (wasOnline !== isOnline) {
              await broadcast(
                env,
                {
                  title: `Server ${s.serverNumber} is ${isOnline ? "online" : "offline"}`,
                  body: isOnline
                    ? `Hosted by ${s.host || "a host"} — tap to join.`
                    : "The host closed this server.",
                  url: "./",
                  tag: `server-${s.id}`
                },
                isOnline ? "open" : "close"
              );
            } else if (before.link && s.link && before.link !== s.link) {
              await broadcast(
                env,
                {
                  title: `Server ${s.serverNumber} refreshed`,
                  body: `New link from ${s.host || "a host"} — tap to join.`,
                  url: "./",
                  tag: `server-${s.id}`
                },
                "refresh"
              );
            }
          }
        }

        await env.SUBS.put("state:statuses", JSON.stringify(now));
      })()
    );
  }
};
