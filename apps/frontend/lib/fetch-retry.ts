// GET that survives a short hiccup (network error, 429, 5xx) instead of leaving the page empty until a reload.
// Other answers (401, 403, 404…) are returned at once.
export async function fetchRetry(url: string, init?: RequestInit, delays: number[] = [600, 1800]): Promise<Response> {
  for (let i = 0; ; i++) {
    try {
      const r = await fetch(url, init);
      if ((r.status !== 429 && r.status < 500) || i >= delays.length) return r;
    } catch (e) {
      if (i >= delays.length) throw e;
    }
    await new Promise((res) => setTimeout(res, delays[i]));
  }
}
