/**
 * Single source of truth for which browser origins may call the API / Socket.IO.
 * Driven by CORS_ORIGIN (comma separated). Evaluated lazily on every request so
 * it is correct regardless of when .env is loaded.
 */
const DEFAULT_ORIGINS = [
  'https://sja.arzeshinstitute.ir',
  'http://localhost:3000',
  'http://127.0.0.1:3000',
];

export function getAllowedOrigins(): string[] {
  const raw = process.env.CORS_ORIGIN;
  const list = raw ? raw.split(',').map((o) => o.trim().replace(/\/+$/, '')).filter(Boolean) : DEFAULT_ORIGINS;
  return process.env.CORS_ONLY_HTTP === '1' ? list.filter((o) => !o.startsWith('https://')) : list;
}

/** Requests without an Origin header (curl, server-to-server, same-origin GET) are not CORS and pass. */
export function isOriginAllowed(origin?: string): boolean {
  if (!origin) return true;
  return getAllowedOrigins().includes(origin.replace(/\/+$/, ''));
}

export function corsOriginCallback(origin: string | undefined, cb: (err: Error | null, allow?: boolean) => void) {
  cb(null, isOriginAllowed(origin));
}
