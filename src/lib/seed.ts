import type { Thread } from "./types";

export function seedThreads(): Thread[] {
  const now = Date.now();
  const min = 60000;
  return [
    {
      id: "team-chat",
      kind: "channel",
      chanKind: "TEXT",
      name: "team-chat",
      sub: "Channel · all hosts and admins",
      unread: 2,
      messages: [
        { id: "m1", author: "scorpionlegend", mine: false, text: "Server 1 is open for the next few hours, come grind.", ts: now - 96 * min },
        { id: "m2", author: "Giraffe0021", mine: false, text: "Nice. I'll open mine again tonight after the event resets.", ts: now - 74 * min },
        { id: "m3", author: "Micca", mine: false, text: "Anyone else getting lag in the playground?", ts: now - 41 * min },
        { id: "m4", author: "scorpionlegend", mine: false, text: "Usually the server needs a refresh. Try rejoining once.", ts: now - 33 * min },
        { id: "m5", author: "Giraffe0021", mine: false, text: "Reminder: keep the house doors open so everyone earns bucks.", ts: now - 12 * min },
      ],
    },
    {
      id: "server-status",
      kind: "channel",
      chanKind: "TEXT",
      name: "server-status",
      sub: "Channel · open and close alerts",
      unread: 0,
      messages: [
        { id: "s1", author: "Adopt Me Mega Servers", mine: false, text: "Server 1 is now ONLINE — hosted by scorpionlegend.", ts: now - 180 * min },
        { id: "s2", author: "Adopt Me Mega Servers", mine: false, text: "Server 2 is now OFFLINE.", ts: now - 240 * min },
        { id: "s3", author: "Adopt Me Mega Servers", mine: false, text: "Server 3 is now OFFLINE.", ts: now - 300 * min },
      ],
    },
    {
      id: "dm-scorpionlegend",
      kind: "dm",
      name: "scorpionlegend",
      sub: "Direct message",
      unread: 0,
      messages: [
        { id: "d1", author: "scorpionlegend", mine: false, text: "Hey! Thanks for helping keep the servers running.", ts: now - 300 * min },
        { id: "d2", author: "scorpionlegend", mine: false, text: "Ping me if you need a server opened.", ts: now - 298 * min },
      ],
    },
    {
      id: "dm-giraffe0021",
      kind: "dm",
      name: "Giraffe0021",
      sub: "Direct message",
      unread: 0,
      messages: [
        { id: "d3", author: "Giraffe0021", mine: false, text: "My halloween grind home is closed for now, back later tonight.", ts: now - 420 * min },
      ],
    },
    {
      id: "dm-micca",
      kind: "dm",
      name: "Micca",
      sub: "Direct message",
      unread: 0,
      messages: [],
    },
  ];
}
