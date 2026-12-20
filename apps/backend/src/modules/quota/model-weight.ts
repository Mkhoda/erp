// How much one token of a given model counts against the user's daily allowance.
// A premium model burns the allowance faster than a cheap or free one, so the same conversation
// does not look cheaper just because the router picked a stronger model. Weights are applied to
// the model that actually answered (the router may fall back), so usage stays fair.

export const WEIGHT_PREMIUM = 4;
export const WEIGHT_STANDARD = 2;
export const WEIGHT_ECONOMY = 1;

// Frontier-class families (the most expensive upstream models).
const PREMIUM = /opus|fable|gpt-6(?!\.|-luna)|gpt-6\.\d-sol|gpt-6-astra|gpt-5\.6-sol|gpt-5\.6-astra|o3-pro|gemini-3-pro(?!-image)/i;
// Mid-tier models: capable but cheaper than the frontier.
const STANDARD = /sonnet|haiku|gpt-5|gpt-6-(luna|terra)|gpt-5\.6-(luna|terra)|gemini-3|gemini-2\.5-pro|deepseek-v4-pro|kimi-k2|glm-5|qwen3-max/i;
// Free or community fallbacks and known cheap models.
const FREE = /(:free|\/free|openrouter\/free|-free|aihorde|offline|oss-20b|flash-lite|mini|nano)/i;

/** Weight of one token for the model that answered. Unknown models count as economy. */
export function modelWeight(model: string | null | undefined): number {
  const m = (model || '').toLowerCase();
  if (!m) return WEIGHT_ECONOMY;
  if (FREE.test(m) && !PREMIUM.test(m)) return WEIGHT_ECONOMY;
  if (PREMIUM.test(m)) return WEIGHT_PREMIUM;
  if (STANDARD.test(m)) return WEIGHT_STANDARD;
  return WEIGHT_ECONOMY;
}

/** Sum of weighted tokens from per-model totals: [{ model, tokens }]. */
export function weightedTotal(rows: Array<{ model: string | null; tokens: number }>): number {
  return rows.reduce((sum, r) => sum + Math.round((r.tokens || 0) * modelWeight(r.model)), 0);
}
