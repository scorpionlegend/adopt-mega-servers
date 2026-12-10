import { PUSH_SERVER } from "./api";
import type { Prefs } from "./types";

let notifySeq = 0;

export function nativeNotifications(): any | null {
  const cap = window.Capacitor;
  if (!cap || !cap.isNativePlatform || !cap.isNativePlatform()) return null;
  return (cap.Plugins && cap.Plugins.LocalNotifications) || null;
}

export function canNotify(): boolean {
  return !!nativeNotifications() || "Notification" in window;
}

export function isStandalone(): boolean {
  return (
    (window.matchMedia && window.matchMedia("(display-mode: standalone)").matches) ||
    (navigator as any).standalone === true
  );
}

// Explain why permission was refused instead of blaming browser settings.
export function notifyBlockedMessage(): string {
  const ios =
    /iPad|iPhone|iPod/.test(navigator.userAgent) ||
    (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  if (ios && !isStandalone()) {
    return "On iPhone, add this app to your Home Screen first, then turn alerts on";
  }
  return "Notifications are blocked for this site — allow them in browser settings, then reload";
}

export async function notifyPermission(): Promise<"granted" | "denied"> {
  const ln = nativeNotifications();
  if (ln) {
    try {
      const p = await ln.requestPermissions();
      return p && p.display === "granted" ? "granted" : "denied";
    } catch {
      return "denied";
    }
  }
  if (!("Notification" in window)) return "denied";
  if (Notification.permission === "granted") return "granted";
  const p = await Notification.requestPermission();
  // Trust the stored permission, not just the resolved value: some browsers
  // resolve "granted" while the origin stays blocked.
  const stored = Notification.permission as string;
  return p === "granted" && stored === "granted" ? "granted" : "denied";
}

export function pushSupported(): boolean {
  return (
    !nativeNotifications() &&
    "serviceWorker" in navigator &&
    "PushManager" in window &&
    "Notification" in window
  );
}

function b64uToBytes(s: string): Uint8Array {
  const pad = s.length % 4 ? "=".repeat(4 - (s.length % 4)) : "";
  const bin = atob(s.replace(/-/g, "+").replace(/_/g, "/") + pad);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

export async function subscribePush(prefs: Prefs): Promise<boolean> {
  if (!PUSH_SERVER || !pushSupported()) return false;
  const base = PUSH_SERVER.replace(/\/$/, "");
  try {
    const keyRes = await fetch(base + "/vapid-public-key");
    if (!keyRes.ok) throw new Error("key");
    const j = await keyRes.json();
    const reg = await navigator.serviceWorker.ready;
    let sub = await reg.pushManager.getSubscription();
    if (!sub) {
      sub = await reg.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: b64uToBytes(j.key) as BufferSource,
      });
    }
    const r = await fetch(base + "/subscribe", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ subscription: sub.toJSON(), prefs }),
    });
    return r.ok;
  } catch {
    return false;
  }
}

// Push the current category choices to the server without re-subscribing.
export async function syncPrefs(prefs: Prefs): Promise<boolean> {
  if (!PUSH_SERVER || !pushSupported()) return false;
  const base = PUSH_SERVER.replace(/\/$/, "");
  try {
    const reg = await navigator.serviceWorker.ready;
    const sub = await reg.pushManager.getSubscription();
    if (!sub) return false;
    const r = await fetch(base + "/prefs", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ endpoint: sub.endpoint, prefs }),
    });
    return r.ok;
  } catch {
    return false;
  }
}

// Ask the push server to alert other subscribers that a DM was sent.
// The sender's own endpoint is excluded so the device that sent it stays quiet.
export async function notifyDm(
  from: string,
  preview: string,
  threadId: string,
  alerts: boolean,
  prefs: Prefs,
): Promise<boolean> {
  if (!PUSH_SERVER || !pushSupported()) return false;
  if (!alerts || !prefs.dm) return false;
  const base = PUSH_SERVER.replace(/\/$/, "");
  try {
    const reg = await navigator.serviceWorker.ready;
    const sub = await reg.pushManager.getSubscription();
    const r = await fetch(base + "/notify-dm", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        from,
        preview,
        threadId,
        exclude: sub ? sub.endpoint : null,
      }),
    });
    return r.ok;
  } catch {
    return false;
  }
}

export async function unsubscribePush(): Promise<boolean> {
  if (!pushSupported()) return false;
  try {
    const reg = await navigator.serviceWorker.ready;
    const sub = await reg.pushManager.getSubscription();
    if (!sub) return false;
    const endpoint = sub.endpoint;
    await sub.unsubscribe();
    if (!PUSH_SERVER) return true;
    await fetch(PUSH_SERVER.replace(/\/$/, "") + "/unsubscribe", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ endpoint }),
    }).catch(() => undefined);
    return true;
  } catch {
    return false;
  }
}

export async function showNotification(
  title: string,
  body: string,
  tag?: string,
): Promise<boolean> {
  const ln = nativeNotifications();
  if (ln) {
    notifySeq = (notifySeq + 1) % 100000;
    try {
      await ln.schedule({
        notifications: [
          {
            id: (Math.floor(Date.now() / 1000) % 2000000000) + notifySeq,
            title,
            body,
            largeBody: body,
            summaryText: "Adopt Mega",
            channelId: "ams-alerts",
            iconColor: "#e8650a",
            autoCancel: true,
            isExactNotification: false,
            isExactMandatory: false,
          },
        ],
      });
      return true;
    } catch {
      return false;
    }
  }
  if (!canNotify() || Notification.permission !== "granted") return false;
  const opts: NotificationOptions = {
    body,
    icon: "icons/icon-192.png",
    badge: "icons/icon-192.png",
    tag: tag || "ams-alert",
    data: { url: "./" },
  };
  if (navigator.serviceWorker && navigator.serviceWorker.ready) {
    try {
      const reg = await navigator.serviceWorker.ready;
      await reg.showNotification(title, opts);
      return true;
    } catch {
      return false;
    }
  }
  try {
    new Notification(title, opts);
    return true;
  } catch {
    return false;
  }
}

export async function ensureNativeChannel(): Promise<void> {
  const ln = nativeNotifications();
  if (ln && ln.createChannel) {
    await ln
      .createChannel({
        id: "ams-alerts",
        name: "Server alerts",
        description: "Server open and close alerts",
        importance: 4,
        visibility: 1,
        lights: true,
        lightColor: "#e8650a",
        vibration: true,
      })
      .catch(() => undefined);
  }
}
