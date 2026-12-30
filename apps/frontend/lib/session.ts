/** Running as the installed app (PWA) rather than in a browser tab. */
export const isInstalledApp = () =>
  typeof window !== "undefined" &&
  (window.matchMedia("(display-mode: standalone)").matches || window.matchMedia("(display-mode: fullscreen)").matches || (navigator as any).standalone === true);

/** Sent with every sign-in: the server gives the installed app its own session lifetime and limit. */
export const clientKind = () => (isInstalledApp() ? "APP" : "BROWSER");

const isPhoneBrowser = () => /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);

function secondsLeft(token: string): number {
  try {
    const { exp } = JSON.parse(atob(token.split(".")[1].replace(/-/g, "+").replace(/_/g, "/")));
    return Math.max(0, Math.floor(exp - Date.now() / 1000));
  } catch { return 0; }
}

/** Keeps the token and writes the cookie the page guard (middleware) reads, for as long as the token itself lives. */
export function storeToken(token: string) {
  localStorage.setItem("token", token);
  const secure = window.location.protocol === "https:" ? "; Secure" : "";
  document.cookie = `token=${token}; path=/; max-age=${secondsLeft(token)}; SameSite=Lax${secure}`;
}

const RENEWED_KEY = "session.renewed"; // "<kind>|<time>"

/**
 * Restarts the long lifetime of a phone or installed-app session, at most twice a day (and at once when the site has
 * just been opened as an app for the first time). Desktop browsers keep the lifetime they signed in with.
 */
export async function renewSession(api: string) {
  const token = localStorage.getItem("token");
  if (!token || localStorage.getItem("impersonator") || !(isInstalledApp() || isPhoneBrowser())) return;
  const kind = clientKind();
  const [lastKind, at] = (localStorage.getItem(RENEWED_KEY) || "").split("|");
  if (lastKind === kind && Date.now() - +at < 12 * 3_600_000) return;
  try {
    const r = await fetch(`${api}/auth/renew`, {
      method: "POST", headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" }, body: JSON.stringify({ client: kind }),
    });
    if (!r.ok) return;
    const d = await r.json();
    // Signed out or in as someone else meanwhile: leave that alone.
    if (d.access_token && localStorage.getItem("token") === token) storeToken(d.access_token);
    localStorage.setItem(RENEWED_KEY, `${kind}|${Date.now()}`);
  } catch { /* offline: next opening tries again */ }
}

/**
 * Called when the server rejects the stored token mid-session (this session was revoked, e.g. the
 * account logged in elsewhere under its session limit, or a global logout happened). Without this,
 * polls and the socket fail silently and the page looks alive but stops updating.
 */
export function kickToLogin() {
  if (typeof window === "undefined") return;
  localStorage.removeItem("token");
  document.cookie = "token=; path=/; max-age=0";
  window.location.replace("/");
}
