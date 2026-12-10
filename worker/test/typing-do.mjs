// End-to-end check of the TypingRoom Durable Object over real WebSockets.
const BASE = "ws://127.0.0.1:8799/typing/ws?thread=t1&token=tok1&name=";

function open(name) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(BASE + encodeURIComponent(name));
    const inbox = [];
    ws.addEventListener("message", (e) => {
      try {
        inbox.push(JSON.parse(String(e.data)));
      } catch {
        // ignore
      }
    });
    ws.addEventListener("open", () => resolve({ ws, inbox, name }));
    ws.addEventListener("error", () => reject(new Error("socket error for " + name)));
    setTimeout(() => reject(new Error("timeout opening " + name)), 8000);
  });
}

const waitFor = async (inbox, pred, ms = 3000) => {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) {
    const hit = inbox.find(pred);
    if (hit) return { hit, ms: Date.now() - t0 };
    await new Promise((r) => setTimeout(r, 10));
  }
  return null;
};

const alice = await open("Alice");
const bob = await open("Bob");

// Alice types; Bob should hear it almost immediately.
const t0 = Date.now();
alice.ws.send(JSON.stringify({ type: "typing", name: "Alice" }));
const heard = await waitFor(bob.inbox, (m) => m.type === "typing" && m.name === "Alice");
const latency = heard ? Date.now() - t0 : null;

// Alice must not hear her own typing echoed back.
const echo = alice.inbox.find((m) => m.type === "typing" && m.name === "Alice");

// Closing Alice should tell Bob she stopped.
alice.ws.close();
const stopped = await waitFor(bob.inbox, (m) => m.type === "stopped" && m.name === "Alice");

bob.ws.close();

console.log(
  JSON.stringify(
    {
      bobHeardTyping: !!heard,
      latencyMs: latency,
      aliceEchoedOwnTyping: !!echo,
      bobHeardStopped: !!stopped,
      bobInbox: bob.inbox,
    },
    null,
    2,
  ),
);
