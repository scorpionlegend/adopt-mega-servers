// Verifies the website-login proxy: /login exchanges credentials for a site
// session and returns a worker token, /session and /messages honour that token,
// bad credentials are rejected, and /logout revokes it.
// Run with: node worker/test/auth.test.mjs

import worker from "../src/index.js";

let failures = 0;
function check(name, cond, detail) {
  if (cond) console.log(`  ok   ${name}`);
  else {
    failures++;
    console.log(`  FAIL ${name}${detail ? " — " + detail : ""}`);
  }
}

function makeKV() {
  const map = new Map();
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
    async list({ prefix = "" } = {}) {
      const keys = [...map.keys()].filter((k) => k.startsWith(prefix)).map((name) => ({ name }));
      return { keys, list_complete: true, cursor: undefined };
    }
  };
}

const env = { SUBS: makeKV(), VAPID_PUBLIC_KEY: "x", VAPID_PRIVATE_KEY: "y", VAPID_SUBJECT: "https://a.b" };

// Stand in for adoptmegaservers.fans.
const realFetch = globalThis.fetch;
globalThis.fetch = async (input, init = {}) => {
  const url = typeof input === "string" ? input : input.url;
  if (url.endsWith("/api/auth/csrf")) {
    return new Response(JSON.stringify({ csrfToken: "csrf-1" }), {
      status: 200,
      headers: { "Content-Type": "application/json", "set-cookie": "next-auth.csrf-token=abc; Path=/" }
    });
  }
  if (url.endsWith("/api/auth/callback/credentials")) {
    const form = new URLSearchParams(String(init.body || ""));
    const good = form.get("email") === "host@example.com" && form.get("password") === "right";
    if (!good) {
      return new Response("", {
        status: 302,
        headers: { location: "https://adoptmegaservers.fans/login?error=CredentialsSignin&code=credentials" }
      });
    }
    return new Response("", {
      status: 302,
      headers: {
        location: "https://adoptmegaservers.fans/",
        "set-cookie": "next-auth.session-token=sess-123; Path=/; HttpOnly"
      }
    });
  }
  if (url.includes("/api/messages")) {
    const cookie = (init.headers && init.headers.Cookie) || "";
    if (!/session-token=sess-123/.test(cookie)) return new Response('{"error":"Unauthorized"}', { status: 401 });
    return new Response(JSON.stringify({ threads: [{ id: "t1", name: "host" }] }), {
      status: 200,
      headers: { "Content-Type": "application/json" }
    });
  }
  return realFetch(input, init);
};

const call = (path, init) => worker.fetch(new Request("https://push.test" + path, init), env);
const post = (path, body, headers = {}) =>
  call(path, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...headers },
    body: JSON.stringify(body)
  });

console.log("website login proxy");

let res = await post("/login", { email: "host@example.com", password: "wrong" });
check("bad credentials are rejected", res.status === 401, String(res.status));

res = await post("/login", { email: "host@example.com", password: "right" });
const login = await res.json();
check("good credentials return a token", res.ok && !!login.token && login.email === "host@example.com", JSON.stringify(login));

res = await call("/session", { headers: { Authorization: "Bearer " + login.token } });
check("session resolves the token", res.ok && (await res.json()).email === "host@example.com");

res = await call("/messages", { headers: { Authorization: "Bearer " + login.token } });
const msgs = await res.json();
check("messages proxy returns site data", res.ok && msgs.threads[0].id === "t1", JSON.stringify(msgs));

res = await call("/messages");
check("messages without a token is 401", res.status === 401, String(res.status));

res = await call("/messages", { headers: { Authorization: "Bearer nope" } });
check("unknown token is 401", res.status === 401, String(res.status));

res = await post("/logout", {}, { Authorization: "Bearer " + login.token });
check("logout succeeds", res.ok);

res = await call("/session", { headers: { Authorization: "Bearer " + login.token } });
check("token is dead after logout", res.status === 401, String(res.status));

globalThis.fetch = realFetch;

if (failures) {
  console.log(`\n${failures} check(s) failed`);
  process.exit(1);
}
console.log("\nall checks passed");
