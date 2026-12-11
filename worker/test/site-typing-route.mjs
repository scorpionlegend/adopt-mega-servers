// Runtime test for the site's typing route, with its dependencies stubbed.
// Transpiles the real route.ts, then exercises POST/GET through the module.
// Contract under test: POST { active, clientId, post } -> { ok }, GET -> { users }.
import { register } from "node:module";
import { pathToFileURL } from "node:url";
import fs from "node:fs";
import path from "node:path";
import ts from "/Users/allenschoepflin/Documents/Projects/Adopt Mega Servers app/node_modules/typescript/lib/typescript.js";

const DIR = "/tmp/typing-test";
fs.rmSync(DIR, { recursive: true, force: true });
fs.mkdirSync(DIR, { recursive: true });

const SRC =
  "/Users/allenschoepflin/Documents/Projects/adoptme_mega_servers/nextjs_space/app/api/messages/[thread]/typing/route.ts";
const js = ts.transpileModule(fs.readFileSync(SRC, "utf8"), {
  compilerOptions: { target: "es2022", module: "esnext" },
  fileName: SRC,
}).outputText;
fs.writeFileSync(path.join(DIR, "route.mjs"), js);

fs.writeFileSync(
  path.join(DIR, "stub-next.mjs"),
  `export const NextResponse = {
     json(body, init) {
       return { status: (init && init.status) || 200, body, headers: (init && init.headers) || {} };
     },
   };`,
);

fs.writeFileSync(
  path.join(DIR, "stub-prisma.mjs"),
  `export const state = (globalThis.__prismaState ||= { name: "Alice" });
   export const prisma = {
     user: { findUnique: async () => ({ name: state.name }) },
   };`,
);

fs.writeFileSync(
  path.join(DIR, "stub-messages.mjs"),
  `export const state = (globalThis.__msgState ||= { me: { id: "u1", role: "USER" }, allowed: true });
   export const TEAM_THREAD = "team";
   export const GROUP_PREFIX = "g-";
   export const getMe = async () => state.me;
   export const canMessage = async () => state.allowed;
   export const getGroupAccess = async () => (state.allowed ? { id: "g1" } : null);
   export const isStaff = () => state.allowed;`,
);

fs.writeFileSync(
  path.join(DIR, "loader.mjs"),
  `const MAP = {
     "next/server": "${pathToFileURL(path.join(DIR, "stub-next.mjs")).href}",
     "@/lib/prisma": "${pathToFileURL(path.join(DIR, "stub-prisma.mjs")).href}",
     "@/lib/messages": "${pathToFileURL(path.join(DIR, "stub-messages.mjs")).href}",
   };
   export async function resolve(spec, ctx, next) {
     if (MAP[spec]) return { url: MAP[spec], shortCircuit: true };
     return next(spec, ctx);
   }`,
);

register(pathToFileURL(path.join(DIR, "loader.mjs")).href);

const route = await import(pathToFileURL(path.join(DIR, "route.mjs")).href);
const prismaStub = { state: globalThis.__prismaState };
const msgStub = { state: globalThis.__msgState };

const params = (thread) => ({ params: Promise.resolve({ thread }) });
const post = (body) =>
  new Request("http://x/api/messages/t/typing", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
const get = () => new Request("http://x/api/messages/t/typing");

const results = {};

// 1. Alice types; she must not see herself.
results.postOk = (await route.POST(post({ active: true, clientId: "c1", post: null }), params("u2"))).body;
results.selfExcluded = (await route.GET(get(), params("u2"))).body.users;

// 2. A different viewer sees Alice.
msgStub.state.me = { id: "u9", role: "USER" };
results.otherSees = (await route.GET(get(), params("u2"))).body.users;

// 3. Missing `post` is rejected, matching the deployed route.
results.missingPost = (await route.POST(post({ active: true, clientId: "c1" }), params("u2"))).status;
results.badActive = (await route.POST(post({ active: "yes", clientId: "c1", post: null }), params("u2"))).status;

// 4. Forbidden thread is refused on both verbs.
msgStub.state.allowed = false;
results.postForbidden = (await route.POST(post({ active: true, clientId: "c1", post: null }), params("u2"))).status;
results.getForbidden = (await route.GET(get(), params("u2"))).status;
msgStub.state.allowed = true;

// 5. Unauthenticated is refused.
msgStub.state.me = null;
results.getUnauthorized = (await route.GET(get(), params("u2"))).status;
msgStub.state.me = { id: "u9", role: "USER" };

// 6. Entries expire after the 8s TTL.
const realNow = Date.now;
Date.now = () => realNow() + 9000;
results.afterTtl = (await route.GET(get(), params("u2"))).body.users;
Date.now = realNow;

// 7. active:false clears the entry immediately.
await route.POST(post({ active: false, clientId: "c1", post: null }), params("u2"));
results.afterStop = (await route.GET(get(), params("u2"))).body.users;

console.log(JSON.stringify(results, null, 2));
