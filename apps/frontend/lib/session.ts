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
