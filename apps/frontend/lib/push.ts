const API = process.env.NEXT_PUBLIC_API_URL || "/api";

const auth = () => ({ Authorization: `Bearer ${localStorage.getItem("token") || ""}`, "Content-Type": "application/json" });

export const pushSupported = () =>
  typeof window !== "undefined" && "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;

function b64ToUint8(b64: string) {
  const pad = "=".repeat((4 - (b64.length % 4)) % 4);
  const raw = atob((b64 + pad).replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from(raw, (c) => c.charCodeAt(0));
}

function sameKey(current: ArrayBuffer | null | undefined, expected: Uint8Array) {
  if (!current) return false;
  const a = new Uint8Array(current);
  return a.length === expected.length && a.every((v, i) => v === expected[i]);
}

/** Registers the worker and (re)sends the subscription to the server. Needs permission already granted. */
export async function syncPushSubscription(): Promise<boolean> {
  if (!pushSupported() || Notification.permission !== "granted") return false;
  const reg = await navigator.serviceWorker.register("/sw.js");
  await navigator.serviceWorker.ready;
  const r = await fetch(`${API}/push/public-key`, { headers: auth() });
  if (!r.ok) return false;
  const { publicKey } = await r.json();
  const key = b64ToUint8(publicKey);
  let sub = await reg.pushManager.getSubscription();
  // A subscription made with an older VAPID key can never receive pushes (the server's signature is
  // rejected), and the browser keeps returning it. Drop it and subscribe again with the current key.
  if (sub && !sameKey(sub.options?.applicationServerKey, key)) {
    await sub.unsubscribe();
    sub = null;
  }
  if (!sub) {
    sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key as BufferSource });
  }
  const res = await fetch(`${API}/push/subscribe`, { method: "POST", headers: auth(), body: JSON.stringify(sub.toJSON()) });
  return res.ok;
}

/** Must be called from a click (browsers require a user gesture for the permission prompt). */
export async function enablePush(): Promise<"granted" | "denied" | "default" | "unsupported"> {
  if (!pushSupported()) return "unsupported";
  const perm = await Notification.requestPermission();
  if (perm === "granted") await syncPushSubscription();
  return perm;
}

export async function disablePush() {
  if (!pushSupported()) return;
  const reg = await navigator.serviceWorker.getRegistration("/sw.js");
  const sub = await reg?.pushManager.getSubscription();
  if (!sub) return;
  await fetch(`${API}/push/unsubscribe`, { method: "POST", headers: auth(), body: JSON.stringify({ endpoint: sub.endpoint }) }).catch(() => undefined);
  await sub.unsubscribe();
}

/** Hover text for timestamps: clock time, then the weekday and Jalali date in parentheses. */
export function hoverTime(iso: string) {
  const d = new Date(iso);
  const t = d.toLocaleTimeString("fa-IR", { hour: "2-digit", minute: "2-digit" });
  const day = new Intl.DateTimeFormat("fa-IR-u-ca-persian", { weekday: "long", year: "numeric", month: "long", day: "numeric" }).format(d);
  return `${t} (${day})`;
}
