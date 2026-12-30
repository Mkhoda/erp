import { pickModel } from '../chat-history/chat-router';
import { modelWeight, WEIGHT_ECONOMY } from '../quota/model-weight';

export type GatewayModel = { id: string; group: string; contextLength: number | null };

// Not for writing text, or a profile tuned for another job.
const NOT_WRITING = /image|vision|audio|speech|tts|whisper|embed|rerank|moderation|video|coding|code/i;
// Among combos with the same capacity, the ones that write best come first.
const PREFERENCE = ['auto/best-chat', 'auto/pro-chat', 'auto/chat', 'auto/best-reasoning', 'auto/best-fast', 'auto/fast', 'auto'];

/**
 * The model the assistant uses when none is chosen by hand: the gateway's own combos (they fall back
 * to another upstream model when one is down), without the premium ones that burn the daily
 * allowance, and among those the largest context.
 */
export function chooseModel(models: GatewayModel[]): string {
  const rank = (id: string) => { const i = PREFERENCE.indexOf(id); return i < 0 ? PREFERENCE.length : i; };
  const fit = models
    .filter((m) => m.group === 'auto' && !NOT_WRITING.test(m.id) && modelWeight(m.id) === WEIGHT_ECONOMY)
    .sort((a, b) => (b.contextLength ?? 0) - (a.contextLength ?? 0) || rank(a.id) - rank(b.id) || a.id.localeCompare(b.id));
  return fit[0]?.id ?? pickModel('chat', models.map((m) => m.id));
}
