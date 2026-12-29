const MASK = '***';
// Whole words of the field name, so remoteOtPercent and maxTokens are not mistaken for an OTP or a token.
const ALWAYS = new Set(['password', 'passwd', 'pwd', 'passcode', 'otp', 'pin', 'secret', 'credential', 'credentials']);
const TEXT_ONLY = new Set(['token', 'auth', 'authorization', 'cookie', 'jwt', 'p256dh']); // numbers here are versions or lifetimes
const KEY_NAMES = /(api|private|secret|access)key/;
const JWT = /eyJ[\w-]{5,}\.[\w-]{5,}\.[\w-]*/g;

function isSecret(name: string, value: unknown): boolean {
  if (value === '' || (typeof value !== 'string' && typeof value !== 'number')) return false;
  const words = name.replace(/([a-z\d])([A-Z])/g, '$1 $2').toLowerCase().split(/[^a-z\d]+/);
  if (words.some((w) => ALWAYS.has(w))) return true;
  return typeof value === 'string' && (words.some((w) => TEXT_ONLY.has(w)) || KEY_NAMES.test(words.join('')));
}

/** Text for the request log: passwords, one-time codes, keys and sign-in tokens are masked at any depth. */
export function toSafeLog(val: any): string | null {
  if (val === null || val === undefined) return null;
  const s = typeof val === 'string' ? val : JSON.stringify(val, (k, v) => (isSecret(k, v) ? MASK : v));
  return s === undefined ? null : s.replace(JWT, MASK);
}
