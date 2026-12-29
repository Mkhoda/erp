const API = process.env.NEXT_PUBLIC_API_URL || "/api";

const auth = () => ({ Authorization: `Bearer ${localStorage.getItem("token") || ""}`, "Content-Type": "application/json" });

export const pushSupported = () =>
  typeof window !== "undefined" && "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;

/** iPhone/iPad only offer push to the app added to the Home Screen, never to a normal Safari tab. */
export const iosNeedsInstall = () => {
  if (typeof navigator === "undefined" || pushSupported()) return false;
  const ios = /iPhone|iPad|iPod/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
  return ios && !window.matchMedia("(display-mode: standalone)").matches;
};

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
  const save = async (s: PushSubscription) => {
    const res = await fetch(`${API}/push/subscribe`, { method: "POST", headers: auth(), body: JSON.stringify(s.toJSON()) });
    return res.ok ? ((await res.json().catch(() => null)) as { ok?: boolean; gone?: boolean } | null) : null;
  };
  let saved = await save(sub);
  if (saved?.gone) {
    // The push service no longer accepts this subscription although the browser still returns it: make a new one.
    await sub.unsubscribe();
    sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key as BufferSource });
    saved = await save(sub);
  }
  return !!saved?.ok;
}

/** Phones keep the app open for days without reloading it, so the registration is also checked on return to the app. */
export function keepPushRegistered(): () => void {
  let last = 0;
  const run = () => {
    // Not while signed in as someone else: this device would get their notifications.
    if (document.hidden || Date.now() - last < 30 * 60_000 || localStorage.getItem("impersonator")) return;
    last = Date.now();
    syncPushSubscription().catch(() => undefined);
  };
  run();
  document.addEventListener("visibilitychange", run);
  return () => document.removeEventListener("visibilitychange", run);
}

/**
 * Answers the service worker's "is this already on screen?" before it shows a push. On a computer the in-app
 * popup is enough while the app is focused; on a phone the worker only counts the conversation being read.
 */
export function answerPushChecks(isReading: (conversationId: string) => boolean): () => void {
  if (typeof navigator === "undefined" || !("serviceWorker" in navigator)) return () => undefined;
  const onMessage = (e: MessageEvent) => {
    if (e.data?.type !== "push:seen?") return;
    const looking = !document.hidden && document.hasFocus();
    const tag = String(e.data.tag ?? "");
    const reading = tag.startsWith("chat-") && isReading(tag.slice(5));
    e.ports[0]?.postMessage({ seen: looking, reading: looking && reading });
  };
  navigator.serviceWorker.addEventListener("message", onMessage);
  navigator.serviceWorker.startMessages?.();
  return () => navigator.serviceWorker.removeEventListener("message", onMessage);
}

/** Puts the number of unread items on the app icon (iPhone and computers; Android draws it from the notifications). */
export async function refreshAppBadge(): Promise<void> {
  if (typeof navigator === "undefined" || !("setAppBadge" in navigator) || !localStorage.getItem("token")) return;
  const r = await fetch(`${API}/push/badge`, { headers: auth() });
  if (!r.ok) return;
  const { count } = await r.json();
  await (count > 0 ? navigator.setAppBadge(count) : navigator.clearAppBadge());
}

/** Removes a notification whose content has been read, which also clears the dot Android shows on the icon. */
export async function closeNotification(tag: string): Promise<void> {
  if (typeof navigator === "undefined" || !("serviceWorker" in navigator)) return;
  const reg = await navigator.serviceWorker.getRegistration("/sw.js");
  (await reg?.getNotifications({ tag }))?.forEach((n) => n.close());
}

/** Must be called from a click (browsers require a user gesture for the permission prompt). */
export async function enablePush(): Promise<"granted" | "denied" | "default" | "unsupported" | "failed"> {
  if (!pushSupported()) return "unsupported";
  const perm = await Notification.requestPermission();
  // Allowed, but this device could not be registered (e.g. it cannot reach the browser's push service).
  if (perm === "granted" && !(await syncPushSubscription().catch(() => false))) return "failed";
  return perm;
}

/** Turns push on for this device if needed and sends it a real notification. Returns what to tell the person. */
export async function testPush(delaySeconds = 0): Promise<{ ok: boolean; message: string }> {
  if (iosNeedsInstall()) return { ok: false, message: IOS_INSTALL_HINT };
  const state = await enablePush();
  if (state === "unsupported") return { ok: false, message: "این مرورگر از اعلان پشتیبانی نمی‌کند" };
  if (state === "failed") return { ok: false, message: PUSH_FAILED_HINT };
  if (state !== "granted") return { ok: false, message: "اجازه‌ی اعلان داده نشده است؛ آن را از تنظیمات مرورگر یا گوشی فعال کنید" };
  const reg = await navigator.serviceWorker.getRegistration("/sw.js");
  const sub = await reg?.pushManager.getSubscription();
  const res = await fetch(`${API}/push/test`, { method: "POST", headers: auth(), body: JSON.stringify({ endpoint: sub?.endpoint, delay: delaySeconds }) });
  const d = res.ok ? await res.json() : null;
  if (d?.ok && delaySeconds) return { ok: true, message: `همین حالا برنامه را ببندید و گوشی را قفل کنید؛ اعلان تا ${delaySeconds.toLocaleString("fa-IR")} ثانیه دیگر می‌آید` };
  if (d?.ok) return { ok: true, message: "اعلان آزمایشی ارسال شد؛ اگر تا چند لحظه دیگر نیامد، اعلان مرورگر را در تنظیمات گوشی روشن کنید" };
  return { ok: false, message: d?.status ? `سرویس اعلان درخواست سرور را نپذیرفت (کد ${d.status})` : "سرور به سرویس اعلان مرورگر دسترسی ندارد؛ به مدیر سامانه اطلاع دهید" };
}

export const IOS_INSTALL_HINT = "در آیفون، ابتدا از دکمه‌ی اشتراک‌گذاری Safari گزینه‌ی «Add to Home Screen» را بزنید، «Open as Web App» را اگر بود روشن بگذارید و سامانه را از آیکن آن باز کنید";
export const PUSH_FAILED_HINT = "اجازه داده شد، اما این دستگاه به سرویس اعلان مرورگر وصل نشد؛ اتصال اینترنت را بررسی و دوباره تلاش کنید";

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
