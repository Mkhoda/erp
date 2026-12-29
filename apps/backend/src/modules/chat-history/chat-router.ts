// Task routing for the OmniRoute provider. When the chat is on "auto", the message decides which
// model behind the router answers. A model picked by hand is never overridden.
//
// The router's own list (GET /v1/models) is the source of truth: each task kind has an ordered list
// of preferred ids, and the first one the gateway actually lists is used. Ids the gateway does not
// list are never sent, so a missing combo cannot break a request — we fall back to the router's
// own "auto" instead.

export type TaskKind = 'document' | 'coding' | 'image' | 'reasoning' | 'chat';

// Ordered preferences per task. For the fastest answer to plain chat, the fast profiles come first.
export const ROUTE_PREFERENCES: Record<TaskKind, string[]> = {
  // The gateway's auto/* combos are the ones that answer; they fall back to free upstream models.
  document: ['auto/best-coding', 'auto/pro-coding', 'auto/coding', 'auto/best-reasoning'],
  coding: ['auto/best-coding', 'auto/pro-coding', 'auto/coding:reliable', 'auto/coding'],
  image: ['auto/best-vision', 'auto/multimodal', 'auto/best-chat'],
  reasoning: ['auto/best-reasoning', 'auto/pro-reasoning', 'auto/reasoning:pro', 'auto/reasoning'],
  chat: ['auto/best-fast', 'auto/fast', 'auto/best-chat', 'auto'],
};

// Gateway model families that always fail here (browser scraping, agent bridges not configured). Never picked.
const UNAVAILABLE_PREFIXES = ['cfp/', 'ddgw/', 'cxa/', 'dva/'];

// Office files and documents: presentations, Word, Excel, PDF, reports (English and Persian).
const DOCUMENT = /\b(pptx?|powerpoint|slides?|deck|docx?|word|xlsx?|excel|spreadsheet|pdf|report)\b|پاورپوینت|پاور ?پوینت|اسلاید|ورد|اکسل|صفحه‌گسترده|گزارش|سند|نامه|فایل/i;
// Code blocks, programming words (English and Persian).
const CODE = /```|\b(html|css|website|web ?page|landing page|code|function|class|bug|stack ?trace|typescript|javascript|python|sql|regex|compile|debug|refactor|api|endpoint|error|script)\b|کد|باگ|تابع|اسکریپت|برنامه‌نویسی|خطای برنامه|سایت|صفحه وب|صفحه html/i;
// Asking for a picture/graphic to be made (not just mentioned).
const IMAGE = /\b(image|picture|photo|logo|illustration|poster|diagram|drawing)\b|تصویر|عکس|نقاشی|لوگو|پوستر|نمودار/i;
const MAKE = /\b(make|create|generate|draw|design)\b|بساز|بکش|تولید|طراحی|ایجاد/i;
// Proofs, calculations, step-by-step analysis.
const REASON = /\b(prove|proof|solve|step by step|analy[sz]e|math|equation|calculate|logic)\b|حل کن|اثبات|تحلیل|محاسبه|معادله|منطق/i;

/** The kind of task a message asks for. Office files come first: they are built by code, so they go to the coding models. */
export function classifyTask(text: string, opts: { hasImage?: boolean } = {}): TaskKind {
  const t = (text || '').slice(0, 4000);
  if (DOCUMENT.test(t)) return 'document';
  if (CODE.test(t)) return 'coding';
  if (IMAGE.test(t) && MAKE.test(t)) return 'image';
  // An attached image needs a vision model, whatever the text asks (unless it is an office/code request above).
  if (opts.hasImage) return 'image';
  if (REASON.test(t)) return 'reasoning';
  return 'chat';
}

/** The first preferred model the gateway lists; "auto" (the router's own choice) when none match or the list is unknown. */
export function pickModel(kind: TaskKind, available: Iterable<string>): string {
  const ids = new Set([...available].filter((id) => !UNAVAILABLE_PREFIXES.some((p) => id.startsWith(p))));
  if (!ids.size) return 'auto';
  return ROUTE_PREFERENCES[kind].find((id) => ids.has(id)) ?? 'auto';
}
