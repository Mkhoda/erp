// Task routing for the OmniRoute provider. When the chat is on "auto", the message decides which
// OmniRoute combo answers: coding, reasoning, or general chat. A model picked by hand is never
// overridden. Combo ids come from OmniRoute's own /v1/models list (owned_by "combo").

export const AUTO_COMBOS = {
  coding: 'auto/best-coding',
  reasoning: 'auto/best-reasoning',
  chat: 'auto/best-chat',
} as const;

// Code blocks, programming words (English and Persian).
const CODE = /```|\b(code|function|class|bug|stack ?trace|typescript|javascript|python|sql|regex|compile|debug|refactor|api|endpoint|error)\b|کد|باگ|تابع|اسکریپت|برنامه‌نویسی|خطای برنامه/i;
// Proofs, calculations, step-by-step analysis.
const REASON = /\b(prove|proof|solve|step by step|analy[sz]e|math|equation|calculate|logic)\b|حل کن|اثبات|تحلیل|محاسبه|معادله|منطق/i;

export function routeAuto(text: string): string {
  const t = (text || '').slice(0, 4000);
  if (CODE.test(t)) return AUTO_COMBOS.coding;
  if (REASON.test(t)) return AUTO_COMBOS.reasoning;
  return AUTO_COMBOS.chat;
}
