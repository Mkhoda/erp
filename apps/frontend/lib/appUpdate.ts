// Both the pages and /app-version get APP_BUILD_ID at build time (next.config.js), so a page left open across a
// deploy sees a different value from the server.
const UPDATE_EVENT = "app:update-ready";

/** True when the server runs another build than this page. An unreachable server counts as "no". */
export async function isUpdateAvailable(): Promise<boolean> {
  try {
    const r = await fetch("/app-version", { cache: "no-store" });
    if (!r.ok) return false;
    const { version } = await r.json();
    return !!version && version !== process.env.APP_BUILD_ID;
  } catch { return false; }
}

/** A script of this page's build is missing: if that is because of a deploy, offer the update right away. */
export async function offerUpdateIfDeployed(): Promise<boolean> {
  if (!(await isUpdateAvailable())) return false;
  window.dispatchEvent(new Event(UPDATE_EVENT));
  return true;
}

export function onUpdateOffered(cb: () => void): () => void {
  window.addEventListener(UPDATE_EVENT, cb);
  return () => window.removeEventListener(UPDATE_EVENT, cb);
}

/** Gets the new worker, drops anything cached, then loads the whole app again. The sign-in is kept. */
export async function applyUpdate(): Promise<void> {
  const refresh = (async () => {
    await (await navigator.serviceWorker?.getRegistration("/sw.js"))?.update();
    if ("caches" in window) await Promise.all((await caches.keys()).map((k) => caches.delete(k)));
  })().catch(() => undefined);
  // A slow worker check must not keep the person waiting.
  await Promise.race([refresh, new Promise((r) => setTimeout(r, 4000))]);
  window.location.reload();
}
