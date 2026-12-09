// Verifies per-category notification preferences: subscription records keep
// prefs, /prefs updates them, broadcast filters by category, a link change is
// classified as "refresh", and /notify-dm only reaches dm-enabled subscribers.
// Run with: node worker/test/prefs.test.mjs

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

const sub = (tag) => ({
  endpoint: `https://fcm.googleapis.com/fcm/send/${tag}`,
  keys: { p256dh: uaPub, auth }
});

const kv = makeKV();
const pushes = [];
const realFetch = globalThis.fetch;
let sourceServers = [
  { id: "s1", serverNumber: 1, status: "ONLINE", robloxLink: "L1", host: { name: "scorpionlegend" } }
];

globalThis.fetch = async (url, init) => {
  const u = String(url);
  if (u.includes("adoptmegaservers.fans")) {
    return new Response(JSON.stringify(sourceServers), {
      status: 200,
      headers: { "Content-Type": "application/json" }
    });
  }
  pushes.push({ url: u, body: init.body });
  return new Response(null, { status: 201 });
};

const env = {
  SUBS: kv,
  SOURCE_API: "https://adoptmegaservers.fans/api/servers",
  VAPID_PUBLIC_KEY: vapidPub,
  VAPID_PRIVATE_KEY: vapidPriv,
  VAPID_SUBJECT: "https://adoptmegaservers.fans"
};

const call = (path, body) =>
  worker.fetch(
    new Request("https://w.dev" + path, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body)
    }),
    env
  );

console.log("preferences");

// Subscribe with explicit prefs.
let res = await call("/subscribe", {
  subscription: sub("A"),
  prefs: { open: true, close: false, refresh: true, dm: false }
});
let body = await res.json();
check("subscribe returns stored prefs", body.prefs.close === false && body.prefs.refresh === true);

const recA = JSON.parse(await kv.get([...kv.map.keys()].find((k) => k.startsWith("sub:"))));
check("prefs persisted on the record", recA.prefs.dm === false && recA.prefs.open === true);

// Re-subscribe without prefs must not reset them.
await call("/subscribe", { subscription: sub("A") });
const recA2 = JSON.parse(await kv.get([...kv.map.keys()].find((k) => k.startsWith("sub:"))));
check("re-subscribe preserves prefs", recA2.prefs.close === false && recA2.prefs.dm === false);

// /prefs updates in place.
res = await call("/prefs", { endpoint: sub("A").endpoint, prefs: { open: false, close: true, refresh: false, dm: true } });
body = await res.json();
check("/prefs updates", body.ok === true && body.prefs.open === false && body.prefs.dm === true);

// /prefs on an unknown endpoint is a 404.
res = await call("/prefs", { endpoint: "https://nope/1", prefs: { open: true } });
check("/prefs unknown endpoint is 404", res.status === 404);

// Category filtering: only "close" enabled, so an open push must not send.
await call("/prefs", { endpoint: sub("A").endpoint, prefs: { open: false, close: true, refresh: false, dm: false } });
pushes.length = 0;
body = await (await call("/test-push", { category: "open" })).json();
check("open suppressed when disabled", body.sent === 0 && body.matched === 0, JSON.stringify(body));

pushes.length = 0;
body = await (await call("/test-push", { category: "close" })).json();
check("close delivered when enabled", body.sent === 1 && pushes.length === 1, JSON.stringify(body));

// DM routing respects the dm pref.
pushes.length = 0;
body = await (await call("/notify-dm", { from: "scorpionlegend", preview: "hey", threadId: "t1" })).json();
check("dm suppressed when disabled", body.sent === 0, JSON.stringify(body));

await call("/prefs", { endpoint: sub("A").endpoint, prefs: { open: true, close: true, refresh: true, dm: true } });
pushes.length = 0;
body = await (await call("/notify-dm", { from: "scorpionlegend", preview: "hey", threadId: "t1" })).json();
check("dm delivered when enabled", body.sent === 1 && pushes.length === 1, JSON.stringify(body));

// A sender's own endpoint is skipped so the sending device stays quiet.
pushes.length = 0;
const selfOnly = await worker.fetch(
  new Request("https://push.test/notify-dm", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ from: "You", preview: "hi", threadId: "t1", exclude: sub("A").endpoint })
  }),
  env
);
const selfBody = await selfOnly.json();
check(
  "dm excludes the sender endpoint",
  selfBody.sent === 0 && pushes.length === 0,
  JSON.stringify(selfBody)
);

console.log("refresh detection");

// Seed state, then change only the link: that is a refresh, not an open/close.
await kv.put("state:statuses", JSON.stringify({ s1: { status: "ONLINE", link: "L1" } }));
sourceServers = [
  { id: "s1", serverNumber: 1, status: "ONLINE", robloxLink: "L2", host: { name: "scorpionlegend" } }
];
pushes.length = 0;
let pending = [];
await worker.scheduled({ cron: "*/5 * * * *" }, env, { waitUntil: (p) => pending.push(p) });
await Promise.all(pending);
check("link change pushes once", pushes.length === 1, `got ${pushes.length}`);

// Legacy state shape (bare status string) must still be understood.
await kv.put("state:statuses", JSON.stringify({ s1: "OFFLINE" }));
sourceServers = [
  { id: "s1", serverNumber: 1, status: "ONLINE", robloxLink: "L2", host: { name: "scorpionlegend" } }
];
pushes.length = 0;
pending = [];
await worker.scheduled({ cron: "*/5 * * * *" }, env, { waitUntil: (p) => pending.push(p) });
await Promise.all(pending);
check("legacy string state still detects open", pushes.length === 1, `got ${pushes.length}`);

globalThis.fetch = realFetch;

if (failures) {
  console.log(`\n${failures} check(s) failed`);
  process.exit(1);
}
console.log("\nall checks passed");
