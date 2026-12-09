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

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type",
  "Access-Control-Max-Age": "86400"
};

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
    host: s.host && s.host.name ? s.host.name : null
  }));
}

function statusMap(list) {
  const out = {};
  for (const s of list) out[s.id] = s.status;
  return out;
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

async function broadcast(env, payload) {
  const subs = await listSubscriptions(env);
  if (!subs.length) return { sent: 0, pruned: 0, total: 0 };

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
  return { sent, pruned, total: subs.length, errors };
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

    if (url.pathname === "/status") {
      try {
        const list = await fetchServers(env);
        return json({ servers: list, fetchedAt: new Date().toISOString() });
      } catch (e) {
        return json({ error: String(e.message || e) }, 502);
      }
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
      await env.SUBS.put(await subKey(sub.endpoint), JSON.stringify(sub));
      return json({ ok: true });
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
    if (url.pathname === "/test-push" && request.method === "POST") {
      const result = await broadcast(env, {
        title: "Adopt Mega test alert",
        body: "Push is working — you will get alerts while the app is closed.",
        url: "./"
      });
      return json(result);
    }

    return json({ error: "not found" }, 404);
  },

  async scheduled(event, env, ctx) {
    ctx.waitUntil(
      (async () => {
        const list = await fetchServers(env);
        const now = statusMap(list);
        const prevRaw = await env.SUBS.get("state:statuses");
        const prev = prevRaw ? JSON.parse(prevRaw) : null;

        if (prev) {
          for (const s of list) {
            const before = prev[s.id];
            if (!before || before === s.status) continue;
            const online = s.status === "ONLINE";
            await broadcast(env, {
              title: `Server ${s.serverNumber} is ${online ? "online" : "offline"}`,
              body: online
                ? `Hosted by ${s.host || "a host"} — tap to join.`
                : "The host closed this server.",
              url: "./",
              tag: `server-${s.id}`
            });
          }
        }

        await env.SUBS.put("state:statuses", JSON.stringify(now));
      })()
    );
  }
};
