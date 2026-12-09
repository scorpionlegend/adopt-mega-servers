// Verifies the cron handler: detects a status change, pushes once per
// subscriber, prunes dead subscriptions, and records the new state.
// Run with: node worker/test/scheduled.test.mjs

import worker from "../src/index.js";
import { b64uEncode } from "../src/webpush.js";

let failures = 0;
function check(name, cond, detail) {
  if (cond) console.log(`  ok   ${name}`);
  else {
    failures++;
    console.log(`  FAIL ${name}${detail ? " — " + detail : ""}`);
  }
}

// Minimal in-memory KV matching the Workers KV surface the handler uses.
function makeKV(seed = {}) {
  const map = new Map(Object.entries(seed));
  return {
    map,
    async get(k) {
      return map.has(k) ? map.get(k) : null;
    },
    async put(k, v) {
      map.set(k, v);
    },
    async delete(k) {
      map.delete(k);
    },
    async list({ prefix = "", cursor } = {}) {
      const keys = [...map.keys()].filter((k) => k.startsWith(prefix)).map((name) => ({ name }));
      return { keys, list_complete: true, cursor: undefined };
    }
  };
}

const vapid = await crypto.subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, [
  "deriveBits"
]);
const vapidPub = b64uEncode(new Uint8Array(await crypto.subtle.exportKey("raw", vapid.publicKey)));
const vapidPriv = (await crypto.subtle.exportKey("jwk", vapid.privateKey)).d;

const ua = await crypto.subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, [
  "deriveBits"
]);
const uaPub = b64uEncode(new Uint8Array(await crypto.subtle.exportKey("raw", ua.publicKey)));
const auth = b64uEncode(crypto.getRandomValues(new Uint8Array(16)));

const liveSub = {
  endpoint: "https://fcm.googleapis.com/fcm/send/LIVE",
  keys: { p256dh: uaPub, auth }
};
const deadSub = {
  endpoint: "https://fcm.googleapis.com/fcm/send/DEAD",
  keys: { p256dh: uaPub, auth }
};

const kv = makeKV({
  "state:statuses": JSON.stringify({ s1: "OFFLINE", s2: "ONLINE" })
});
await kv.put("sub:live", JSON.stringify(liveSub));
await kv.put("sub:dead", JSON.stringify(deadSub));

const pushes = [];
const realFetch = globalThis.fetch;
globalThis.fetch = async (url, init) => {
  const u = String(url);
  if (u.includes("adoptmegaservers.fans")) {
    return new Response(
      JSON.stringify([
        { id: "s1", serverNumber: 1, status: "ONLINE", host: { name: "scorpionlegend" } },
        { id: "s2", serverNumber: 2, status: "ONLINE", host: { name: "Giraffe0021" } }
      ]),
      { status: 200, headers: { "Content-Type": "application/json" } }
    );
  }
  if (u.endsWith("/DEAD")) return new Response("gone", { status: 410 });
  pushes.push({ url: u, headers: init.headers, body: init.body });
  return new Response(null, { status: 201 });
};

const env = {
  SUBS: kv,
  SOURCE_API: "https://adoptmegaservers.fans/api/servers",
  VAPID_PUBLIC_KEY: vapidPub,
  VAPID_PRIVATE_KEY: vapidPriv,
  VAPID_SUBJECT: "mailto:test@example.com"
};

const pending = [];
const ctx = { waitUntil: (p) => pending.push(p) };

console.log("scheduled handler");
await worker.scheduled({ cron: "*/5 * * * *" }, env, ctx);
await Promise.all(pending);

check("pushed only for the changed server", pushes.length === 1, `got ${pushes.length}`);
check("pushed to the live subscriber", pushes[0] && pushes[0].url.endsWith("/LIVE"));
check("no push for the unchanged server", !pushes.some((p) => p.body && p.body.length === 0));
check("dead subscription pruned", !kv.map.has("sub:dead"));
check("live subscription kept", kv.map.has("sub:live"));

const state = JSON.parse(await kv.get("state:statuses"));
check("state updated to new statuses", state.s1.status === "ONLINE" && state.s2.status === "ONLINE");

// Second run with identical statuses must not push again.
pushes.length = 0;
const pending2 = [];
await worker.scheduled({ cron: "*/5 * * * *" }, env, { waitUntil: (p) => pending2.push(p) });
await Promise.all(pending2);
check("no push when nothing changed", pushes.length === 0, `got ${pushes.length}`);

globalThis.fetch = realFetch;
console.log(failures ? `\n${failures} check(s) failed` : "\nall checks passed");
process.exit(failures ? 1 : 0);
