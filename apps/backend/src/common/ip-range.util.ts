// IPv4 ranges for the "trusted networks" setting. Accepted forms: 192.168.10.0/24 · 172.17.100.20-172.17.100.200 ·
// 172.17.100.20-200 · 172.17.100.20. Only private addresses are allowed.

const PRIVATE: Array<[string, number]> = [['10.0.0.0', 8], ['172.16.0.0', 12], ['192.168.0.0', 16]];

export function ipToInt(ip: string): number | null {
  const m = String(ip ?? '').trim().replace(/^::ffff:/i, '').match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (!m) return null;
  const p = m.slice(1).map(Number);
  return p.some((x) => x > 255) ? null : p[0] * 2 ** 24 + p[1] * 2 ** 16 + p[2] * 2 ** 8 + p[3];
}

const cidr = (base: number, bits: number): [number, number] => {
  const size = 2 ** (32 - bits);
  const from = Math.floor(base / size) * size;
  return [from, from + size - 1];
};
const PRIVATE_BOUNDS = PRIVATE.map(([ip, bits]) => cidr(ipToInt(ip)!, bits));
export const isPrivateIp = (ip: string) => {
  const n = ipToInt(ip);
  return n != null && PRIVATE_BOUNDS.some(([a, b]) => n >= a && n <= b);
};

/** [first, last] address of a range, or null when the text is not a valid range. */
export function parseRange(text: string): [number, number] | null {
  const s = String(text ?? '').replace(/\s+/g, '');
  const slash = s.match(/^([\d.]+)\/(\d{1,2})$/);
  if (slash) {
    const base = ipToInt(slash[1]);
    return base == null || +slash[2] > 32 ? null : cidr(base, +slash[2]);
  }
  const [a, b, extra] = s.split('-');
  const from = ipToInt(a);
  if (from == null || extra !== undefined) return null;
  if (b === undefined) return [from, from];
  const to = /^\d{1,3}$/.test(b) ? ipToInt(a.replace(/\d+$/, b)) : ipToInt(b);
  return to == null || to < from ? null : [from, to];
}

/** Error text for a range the setting must refuse, or null when it is fine. */
export function rangeError(text: string): string | null {
  const r = parseRange(text);
  if (!r) return `«${text}» رنج معتبری نیست`;
  if (!PRIVATE_BOUNDS.some(([a, b]) => r[0] >= a && r[1] <= b)) return `«${text}» آی‌پی داخلی نیست؛ فقط آی‌پی‌های شبکه داخلی مجازند`;
  return null;
}

export function ipInRanges(ip: string, ranges: string[]): boolean {
  const n = ipToInt(ip);
  return n != null && ranges.some((t) => { const r = parseRange(t); return !!r && n >= r[0] && n <= r[1]; });
}

const isLoopback = (ip: string) => ip === '::1' || /^(::ffff:)?127\./i.test(ip);

/**
 * Every address the request passed through, nearest to us last. nginx appends the address it saw to
 * X-Forwarded-For, so entries are more trustworthy the further right they are; the leftmost is whatever the client sent.
 */
export function ipChain(req: any): string[] {
  const fwd = [req?.headers?.['x-forwarded-for']].flat().filter(Boolean).join(',');
  const list = fwd ? fwd.split(',') : [req?.socket?.remoteAddress || req?.ip || ''];
  return list.map((x: string) => x.trim().replace(/^::ffff:/i, '')).filter((x: string) => x && !isLoopback(x));
}

/**
 * The client's address. With one address in the chain nginx saw the client itself; with more, the last one is our own
 * gateway and the one before it is what the gateway saw. Addresses listed as gateways are always stepped over, so when
 * only a gateway is visible the client is unknown ('') and must not be trusted.
 */
export function clientIp(req: any, gateways: string[] = []): string {
  const chain = ipChain(req);
  const isGateway = (ip: string) => ipInRanges(ip, gateways);
  if (chain.length > 1 && isPrivateIp(chain[chain.length - 1])) chain.pop();
  while (chain.length && isGateway(chain[chain.length - 1])) chain.pop();
  return chain[chain.length - 1] ?? '';
}
