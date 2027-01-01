import { emitToast } from "../app/components/ui/Toast";

const API = process.env.NEXT_PUBLIC_API_URL || "/api";
const DEDUPE_MS = 5000;
const recent = new Map<string, number>();

export const USER_FACING_ERROR = "خطایی رخ داد؛ لطفاً دوباره تلاش کنید";

export function describeError(err: unknown): { message: string; stack?: string } {
  if (err instanceof Error) return { message: err.message || err.name || "Error", stack: err.stack };
  if (typeof err === "string") return { message: err };
  try { return { message: JSON.stringify(err) }; } catch { return { message: String(err) }; }
}

/**
 * Single entry point for unexpected (non-form) errors in the browser:
 * logs to the console, sends the error to the backend (server log + system-logs page),
 * and shows a toast instead of a full-page error. Identical errors within a few seconds
 * are reported and toasted only once.
 */
export function handleClientError(err: unknown, source: string, digest?: string): void {
  const { message, stack } = describeError(err);
  console.error(`[${source}]`, err);

  const key = `${source}:${message}`;
  const now = Date.now();
  const duplicate = now - (recent.get(key) ?? 0) < DEDUPE_MS;
  recent.set(key, now);
  if (duplicate) return;

  emitToast(USER_FACING_ERROR, "error");

  try {
    const payload = JSON.stringify({
      source,
      message: message.slice(0, 500),
      stack: stack?.slice(0, 4000),
      digest,
      url: window.location.href.slice(0, 500),
      userAgent: navigator.userAgent.slice(0, 300),
    });
    fetch(`${API}/client-errors`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: payload,
      keepalive: true,
    }).catch(() => { /* reporting must never throw */ });
  } catch { /* ignore */ }
}

/** Chunk files from an older build are gone after a deploy: a reload fetches the new ones. */
const CHUNK_ERROR_RE = /ChunkLoadError|Loading (CSS )?chunk [\w.-]+ failed|Failed to fetch dynamically imported module|Importing a module script failed/i;
export function isChunkLoadError(err: unknown): boolean {
  return CHUNK_ERROR_RE.test(describeError(err).message);
}

/** Auto-reload at most once per 30s so a permanently broken chunk cannot cause a reload loop. */
export function reloadForNewBuild(): boolean {
  try {
    const last = Number(sessionStorage.getItem("chunk-reload-at") || 0);
    if (Date.now() - last < 30_000) return false;
    sessionStorage.setItem("chunk-reload-at", String(Date.now()));
  } catch { /* storage unavailable: still reload once */ }
  emitToast("نسخهٔ جدید برنامه بارگذاری می‌شود…", "info");
  setTimeout(() => window.location.reload(), 1200);
  return true;
}

/** The worker is needed for a real install on older browsers, not only for push, so every visitor gets it. */
export async function registerAppWorker(): Promise<void> {
  try { await navigator.serviceWorker?.register("/sw.js"); } catch { /* unsupported or blocked */ }
}

/**
 * Browsers that installed the old next-pwa worker keep it running and serve stale pages and scripts.
 * Remove old workers and their caches. /sw.js stays: it is the app and push worker now, and unregistering it
 * destroys the device's push subscription. A browser that still runs the old worker from that same
 * address gets the new file through update().
 */
export async function purgeLegacyServiceWorkers(): Promise<void> {
  try {
    if ("serviceWorker" in navigator) {
      const regs = await navigator.serviceWorker.getRegistrations();
      await Promise.all(regs.map(r => {
        const url = (r.active ?? r.waiting ?? r.installing)?.scriptURL;
        if (url && new URL(url).pathname === "/sw.js") return r.update().catch(() => undefined);
        return r.unregister();
      }));
    }
    if ("caches" in window) {
      const keys = await caches.keys();
      await Promise.all(keys.map(k => caches.delete(k)));
    }
  } catch { /* unsupported or blocked: nothing to clean */ }
}
