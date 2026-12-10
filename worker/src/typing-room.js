// One Durable Object instance per message thread, holding the live typing state
// for that thread in memory and fanning it out over WebSockets.
//
// Uses the WebSocket Hibernation API (`ctx.acceptWebSocket`) so an idle room
// costs nothing: the object is evicted while sockets stay open, and each socket
// keeps its own name in a serialized attachment that survives eviction.

const STALE_MS = 8000;

export class TypingRoom {
  constructor(ctx, env) {
    this.ctx = ctx;
    this.env = env;
  }

  async fetch(request) {
    const url = new URL(request.url);

    if (url.pathname.endsWith("/state")) {
      return Response.json({ names: this.activeNames() });
    }

    if (request.headers.get("Upgrade") !== "websocket") {
      return new Response("Expected a WebSocket upgrade", { status: 426 });
    }

    const name = (url.searchParams.get("name") || "Someone").slice(0, 60);
    const pair = new WebSocketPair();
    const [client, server] = Object.values(pair);

    this.ctx.acceptWebSocket(server);
    server.serializeAttachment({ name, ts: Date.now() });

    // Tell the newcomer who is already typing, and tell everyone else about them.
    const others = this.activeNames().filter((n) => n !== name);
    if (others.length) {
      server.send(JSON.stringify({ type: "state", names: others }));
    }
    this.broadcast({ type: "typing", name }, server);

    return new Response(null, { status: 101, webSocket: client });
  }

  webSocketMessage(ws, message) {
    let data = null;
    try {
      data = JSON.parse(typeof message === "string" ? message : "");
    } catch {
      return;
    }
    if (!data || data.type !== "typing") return;

    const att = ws.deserializeAttachment() || {};
    const name = String(data.name || att.name || "Someone").slice(0, 60);
    ws.serializeAttachment({ name, ts: Date.now() });
    this.broadcast({ type: "typing", name }, ws);
  }

  webSocketClose(ws) {
    const att = ws.deserializeAttachment() || {};
    if (att.name) this.broadcast({ type: "stopped", name: att.name }, ws);
    try {
      ws.close();
    } catch {
      // already closed
    }
  }

  webSocketError(ws) {
    try {
      ws.close();
    } catch {
      // already closed
    }
  }

  activeNames() {
    const now = Date.now();
    const names = [];
    for (const ws of this.ctx.getWebSockets()) {
      const att = ws.deserializeAttachment() || {};
      if (!att.name) continue;
      if (now - Number(att.ts || 0) > STALE_MS) continue;
      if (names.indexOf(att.name) === -1) names.push(att.name);
    }
    return names;
  }

  broadcast(payload, except) {
    const text = JSON.stringify(payload);
    for (const ws of this.ctx.getWebSockets()) {
      if (ws === except) continue;
      try {
        ws.send(text);
      } catch {
        // socket already gone
      }
    }
  }
}
