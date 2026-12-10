export function initials(name: string | null | undefined): string {
  return (
    String(name || "?")
      .replace(/[^A-Za-z0-9]/g, "")
      .slice(0, 2)
      .toUpperCase() || "?"
  );
}

export function timeLabel(ts: number | string): string {
  const d = new Date(ts);
  return d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
}

export function dayLabel(ts: number | string): string {
  const d = new Date(ts);
  const now = new Date();
  if (d.toDateString() === now.toDateString()) return "Today";
  const y = new Date(now.getTime() - 86400000);
  if (d.toDateString() === y.toDateString()) return "Yesterday";
  return d.toLocaleDateString([], { month: "short", day: "numeric" });
}

export function roleLabel(role: string | undefined): string {
  const r = String(role || "USER").toUpperCase();
  return r === "ADMIN" ? "Admin" : r === "HOST" ? "Host" : "User";
}

export function channelIcon(chanKind: string | undefined): string {
  if (chanKind === "ANNOUNCEMENT") return "i-megaphone";
  if (chanKind === "FORUM") return "i-forum";
  return "i-hash";
}
