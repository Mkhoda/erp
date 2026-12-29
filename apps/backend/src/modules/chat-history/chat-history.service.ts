import { Injectable, NotFoundException, ForbiddenException, BadRequestException } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { AiSettingsService } from '../ai-settings/ai-settings.service';
import { AiStreamService, Caps, ChatMsg, Part } from '../ai-settings/ai-stream.service';
import { ChatFilesService } from './files/files.service';
import { classifyTask, pickModel } from './chat-router';
import { ArtifactsService, artifactPrompt, artifactBlock, detectFormat, ArtifactFormat } from './artifacts/artifacts.service';

const AUTO_EXTRACT_THRESHOLD = 12;  // extract memories when messages reach this
const RECENT_WINDOW = 30;           // most recent messages sent verbatim with every request
const HISTORY_CHAR_BUDGET = 24000;  // …but never more than this many characters of them
const SUMMARY_EVERY = 10;           // refresh the summary of older turns every N new messages
const ERROR_PREFIX = '⚠️ خطا در دریافت پاسخ'; // failed replies are stored for display but never fed back to the model
const MEDIA_TURNS = 2;                        // media (images, PDFs, audio, video) of the last N user turns go to the model; older ones become a note
const MEDIA_BYTES_BUDGET = 40 * 1024 * 1024;  // …and never more than this many bytes of it per request
const FILE_TEXT_BUDGET = 150_000;             // characters of extracted file text per request
const catFa: Record<string, string> = { image: 'تصویر', document: 'سند', text: 'فایل متنی', audio: 'صدا', video: 'ویدیو' };

@Injectable()
export class ChatHistoryService {
  // Replies being generated, per user+conversation. A reply keeps generating when the browser
  // disconnects (logout, page change); only an explicit stop aborts it.
  private readonly activeRuns = new Map<string, AbortController>();

  beginRun(userId: string, convId: string): AbortController {
    const ctl = new AbortController();
    this.activeRuns.set(`${userId}:${convId}`, ctl);
    return ctl;
  }

  endRun(userId: string, convId: string, ctl: AbortController) {
    if (this.activeRuns.get(`${userId}:${convId}`) === ctl) this.activeRuns.delete(`${userId}:${convId}`);
  }

  stopRun(userId: string, convId: string): boolean {
    const ctl = this.activeRuns.get(`${userId}:${convId}`);
    if (!ctl) return false;
    ctl.abort();
    return true;
  }

  constructor(
    private readonly prisma: PrismaService,
    private readonly ai: AiSettingsService,
    private readonly streamSvc: AiStreamService,
    private readonly files: ChatFilesService,
    private readonly artifacts: ArtifactsService,
  ) {}

  // ── Conversations ────────────────────────────────────────────

  async listConversations(userId: string, q?: string) {
    const term = (q || '').trim();
    return this.prisma.conversation.findMany({
      where: {
        userId, isArchived: false,
        ...(term ? { OR: [{ title: { contains: term, mode: 'insensitive' as const } }, { messages: { some: { content: { contains: term, mode: 'insensitive' as const } } } }] } : {}),
      },
      orderBy: [{ pinned: 'desc' }, { updatedAt: 'desc' }],
      take: 100,
      select: {
        id: true, title: true, provider: true, model: true, pinned: true,
        createdAt: true, updatedAt: true,
        messages: { orderBy: { createdAt: 'desc' }, take: 1, select: { content: true, role: true } },
      },
    });
  }

  // ── Branches (message tree) ──────────────────────────────────
  // Every message points at its parent; siblings are alternative branches (regenerated replies, edited prompts).
  // conversation.currentId is the leaf of the branch being shown; the thread is the path root → leaf.

  /** root → id (id = null gives an empty thread). */
  private branchTo(messages: any[], id: string | null): any[] {
    const byId = new Map(messages.map((m) => [m.id, m]));
    const path: any[] = [];
    const seen = new Set<string>();
    let cur = id ? byId.get(id) : undefined;
    while (cur && !seen.has(cur.id)) { seen.add(cur.id); path.push(cur); cur = cur.parentId ? byId.get(cur.parentId) : undefined; }
    return path.reverse();
  }

  /** The branch being shown: root → currentId (falls back to the newest message). */
  private activePath(conv: { currentId?: string | null }, messages: any[]): any[] {
    const leaf = conv.currentId && messages.some((m) => m.id === conv.currentId) ? conv.currentId : messages[messages.length - 1]?.id ?? null;
    return this.branchTo(messages, leaf);
  }

  /** Follows the newest child from `id` down to a leaf. */
  private leafOf(messages: any[], id: string): string {
    let cur = id;
    for (let i = 0; i < 10000; i++) {
      const kids = messages.filter((m) => m.parentId === cur);
      if (!kids.length) return cur;
      cur = kids.reduce((a, b) => (new Date(b.createdAt) >= new Date(a.createdAt) ? b : a)).id;
    }
    return cur;
  }

  async getConversation(userId: string, id: string) {
    const conv = await this.prisma.conversation.findUnique({
      where: { id },
      include: { messages: { orderBy: [{ createdAt: 'asc' }, { id: 'asc' }], include: { attachments: { orderBy: { createdAt: 'asc' } } } } },
    });
    if (!conv) throw new NotFoundException('Conversation not found');
    if (conv.userId !== userId) throw new ForbiddenException();
    const path = this.activePath(conv, conv.messages);
    return { ...conv, currentId: path[path.length - 1]?.id ?? null, messages: conv.messages.map(({ attachments, ...m }) => ({ ...m, attachments: attachments.map((a) => this.files.view(a)) })) };
  }

  /** Switch the shown branch to the one containing `messageId` (showing its newest continuation). */
  async selectBranch(userId: string, id: string, messageId: string) {
    const conv = await this.prisma.conversation.findUnique({ where: { id }, include: { messages: { select: { id: true, parentId: true, createdAt: true } } } });
    if (!conv || conv.userId !== userId) throw new ForbiddenException();
    if (!conv.messages.some((m) => m.id === messageId)) throw new NotFoundException('پیام یافت نشد');
    const leaf = this.leafOf(conv.messages, messageId);
    await this.prisma.conversation.update({ where: { id }, data: { currentId: leaf } });
    return { currentId: leaf };
  }

  /** Deletes a message and everything below it (one branch). */
  async deleteBranch(userId: string, id: string, messageId: string) {
    const conv = await this.prisma.conversation.findUnique({ where: { id }, include: { messages: { select: { id: true, parentId: true, createdAt: true } } } });
    if (!conv || conv.userId !== userId) throw new ForbiddenException();
    const target = conv.messages.find((m) => m.id === messageId);
    if (!target) throw new NotFoundException('پیام یافت نشد');
    const doomed = new Set<string>([messageId]);
    for (let grew = true; grew;) { grew = false; for (const m of conv.messages) if (m.parentId && doomed.has(m.parentId) && !doomed.has(m.id)) { doomed.add(m.id); grew = true; } }
    await this.files.unlinkForMessages([...doomed]);
    await this.prisma.conversationMessage.deleteMany({ where: { id: { in: [...doomed] } } });
    const rest = conv.messages.filter((m) => !doomed.has(m.id));
    const fallback = target.parentId ? this.leafOf(rest, target.parentId) : rest.length ? this.leafOf(rest, rest.filter((m) => !m.parentId)[0]?.id ?? rest[0].id) : null;
    await this.prisma.conversation.update({ where: { id }, data: { currentId: fallback, summary: null, summaryUpToId: null } });
    return { currentId: fallback, deleted: doomed.size };
  }

  /** New conversation holding a copy of the thread up to (and including) `messageId`. */
  async forkConversation(userId: string, id: string, messageId?: string) {
    const conv = await this.prisma.conversation.findUnique({ where: { id }, include: { messages: { orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] } } });
    if (!conv || conv.userId !== userId) throw new ForbiddenException();
    const path = messageId ? this.branchTo(conv.messages, messageId) : this.activePath(conv, conv.messages);
    if (!path.length) throw new BadRequestException('پیامی برای انشعاب وجود ندارد');
    const fork = await this.prisma.conversation.create({
      data: { userId, provider: conv.provider, model: conv.model, systemPrompt: conv.systemPrompt, title: `${conv.title || 'گفتگو'} (انشعاب)`.substring(0, 80) },
    });
    const idMap = new Map<string, string>();
    let parentId: string | null = null;
    const base = Date.now();
    for (let i = 0; i < path.length; i++) {
      const m = path[i];
      const row: any = await this.prisma.conversationMessage.create({
        data: { conversationId: fork.id, parentId, role: m.role, content: m.content, model: m.model, latencyMs: m.latencyMs, reasoning: m.reasoning, promptTokens: m.promptTokens, completionTokens: m.completionTokens, stopped: m.stopped, createdAt: new Date(base + i) },
      });
      idMap.set(m.id, row.id); parentId = row.id;
    }
    await this.prisma.conversation.update({ where: { id: fork.id }, data: { currentId: parentId, summary: conv.summary && conv.summaryUpToId && idMap.has(conv.summaryUpToId) ? conv.summary : null, summaryUpToId: conv.summaryUpToId ? idMap.get(conv.summaryUpToId) ?? null : null } });
    return { id: fork.id };
  }

  async updateSettings(userId: string, id: string, body: { systemPrompt?: string | null; pinned?: boolean; model?: string }) {
    const conv = await this.prisma.conversation.findUnique({ where: { id } });
    if (!conv || conv.userId !== userId) throw new ForbiddenException();
    const data: any = {};
    if (body.systemPrompt !== undefined) data.systemPrompt = body.systemPrompt ? String(body.systemPrompt).slice(0, 4000) : null;
    if (typeof body.pinned === 'boolean') data.pinned = body.pinned;
    if (typeof body.model === 'string' && body.model.trim()) data.model = body.model.trim().slice(0, 200);
    return this.prisma.conversation.update({ where: { id }, data, select: { id: true, systemPrompt: true, pinned: true, model: true } });
  }

  async createConversation(userId: string, provider: string, model?: string) {
    if (!provider) throw new BadRequestException('مدل هوش مصنوعی را انتخاب کنید');
    // Ensure pinned memories exist for this user
    await this.ensurePinnedMemories(userId);
    return this.prisma.conversation.create({
      data: { userId, provider, model, title: null },
    });
  }

  async deleteConversation(userId: string, id: string) {
    const conv = await this.prisma.conversation.findUnique({ where: { id } });
    if (!conv) throw new NotFoundException();
    if (conv.userId !== userId) throw new ForbiddenException();
    await this.files.unlinkForConversation(id);
    await this.prisma.conversation.delete({ where: { id } });
    return { ok: true };
  }

  async archiveConversation(userId: string, id: string) {
    const conv = await this.prisma.conversation.findUnique({ where: { id } });
    if (!conv || conv.userId !== userId) throw new ForbiddenException();
    return this.prisma.conversation.update({ where: { id }, data: { isArchived: true } });
  }

  async renameConversation(userId: string, id: string, title: string) {
    const conv = await this.prisma.conversation.findUnique({ where: { id } });
    if (!conv || conv.userId !== userId) throw new ForbiddenException();
    return this.prisma.conversation.update({ where: { id }, data: { title } });
  }

  // ── Send message ─────────────────────────────────────────────

  /**
   * Stores the user's message, sends the conversation (system prompt with the
   * user's memories + summary of older turns + recent turns verbatim) to the
   * model, and stores the reply. `providerId` switches the conversation's model.
   */
  async sendMessage(userId: string, conversationId: string, userContent: string, safeMode = false, providerId?: string) {
    const content = (userContent || '').trim();
    if (!content) throw new BadRequestException('متن پیام خالی است');

    const conv = await this.prisma.conversation.findUnique({
      where: { id: conversationId },
      include: { messages: { orderBy: { createdAt: 'asc' } } },
    });
    if (!conv) throw new NotFoundException();
    if (conv.userId !== userId) throw new ForbiddenException();

    let provider = conv.provider;
    if (providerId && providerId !== conv.provider) {
      const p = await this.prisma.aiProvider.findUnique({ where: { id: providerId }, select: { id: true, model: true } });
      if (p) {
        provider = p.id;
        await this.prisma.conversation.update({ where: { id: conversationId }, data: { provider: p.id, model: p.model } });
      }
    }

    // Build the prompt from the branch *before* this message, then store it
    const path = this.activePath(conv, conv.messages);
    const history = await this.buildHistory(userId, { ...conv, messages: path }, content);
    const userRow = await this.prisma.conversationMessage.create({
      data: { conversationId, role: 'user', content, parentId: path[path.length - 1]?.id ?? null },
    });

    const result = await this.ai.chat(userId, provider, history, safeMode);

    const assistantMsg = await this.prisma.conversationMessage.create({
      data: { conversationId, parentId: userRow.id, role: 'assistant', content: result.content || 'پاسخی دریافت نشد.', latencyMs: result.latencyMs },
    });
    await this.prisma.conversation.update({ where: { id: conversationId }, data: { currentId: assistantMsg.id } });

    // Auto-generate title from first user message
    const isFirstMsg = conv.messages.length === 0;
    await this.prisma.conversation.update({
      where: { id: conversationId },
      data: {
        title: isFirstMsg ? content.substring(0, 60).trim() : undefined,
        updatedAt: new Date(),
      },
    });

    const totalMessages = path.length + 2; // +user +assistant

    // Background tasks (fire and forget)
    if (result.success && totalMessages >= AUTO_EXTRACT_THRESHOLD && totalMessages % 10 === 0) {
      this.autoExtractMemories(userId, conversationId).catch(() => {});
    }

    return { ...result, messageId: assistantMsg.id, conversationId };
  }

  // ── Summary of older turns ───────────────────────────────────

  /** Which turns of a branch go to the model verbatim (newest first within the count / character budget). */
  private windowOf(usable: any[]) {
    const recent: any[] = [];
    let budget = HISTORY_CHAR_BUDGET;
    for (let i = usable.length - 1; i >= 0 && recent.length < RECENT_WINDOW; i--) {
      const len = usable[i].content.length;
      if (len > budget && recent.length > 0) break;
      recent.unshift(usable[i]);
      budget -= len;
    }
    return { recent, budget, older: usable.slice(0, usable.length - recent.length) };
  }

  /** The stored summary only counts while the message it was folded up to is on the branch being shown. */
  private summaryFor(conv: any, path: any[]): string | null {
    if (!conv.summary || !conv.summaryUpToId) return null;
    return path.some((m) => m.id === conv.summaryUpToId) ? conv.summary : null;
  }

  /** Older turns of this branch that aren't covered by a summary yet. */
  private unfolded(conv: any, path: any[]): any[] {
    const usable = path.filter((m) => !this.isErrorReply(m));
    const { older } = this.windowOf(usable);
    if (!older.length) return [];
    const valid = this.summaryFor(conv, path);
    if (!valid) return older;
    const idx = older.findIndex((m) => m.id === conv.summaryUpToId);
    return idx >= 0 ? older.slice(idx + 1) : []; // summary already reaches into the verbatim window
  }

  /**
   * Folds the turns that no longer fit in the verbatim window of the shown branch into
   * `conversation.summary`. Messages are NOT deleted — the full thread stays visible; only the
   * prompt uses the summary for old turns, so the working memory stays bounded however long the chat gets.
   */
  async compactConversation(userId: string, conversationId: string, pathOverride?: any[]) {
    const conv: any = await this.prisma.conversation.findUnique({
      where: { id: conversationId },
      include: { messages: { orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] } },
    });
    if (!conv || conv.userId !== userId) throw new ForbiddenException();

    const path = pathOverride ?? this.activePath(conv, conv.messages);
    const fresh = this.unfolded(conv, path);
    if (fresh.length === 0) return { ok: true, summary: this.summaryFor(conv, path), upToId: conv.summaryUpToId, compacted: 0 };

    let summary = this.summaryFor(conv, path) || '';
    let upTo: string | null = null;
    try {
      for (let i = 0; i < fresh.length && i < 200; i += 40) {
        const chunk = fresh.slice(i, i + 40);
        const text = chunk.map((m) => `${m.role === 'user' ? 'User' : 'Assistant'}: ${m.content.substring(0, 1500)}`).join('\n');
        const request = [{
          role: 'user' as const,
          content: `Update the running summary of this conversation. Keep every fact, name, number, decision, preference and open question the user may refer back to. Write it in the conversation's language, as compact bullet points, max ~400 words.

Previous summary:
${summary || '(none)'}

Earlier turns to fold in:
${text}`,
        }];
        const res = await this.ai.chat(userId, conv.provider, request, false);
        if (!res.success || !res.content) break;
        summary = res.content.substring(0, 6000);
        upTo = chunk[chunk.length - 1].id;
      }
    } catch { /* keep what we have */ }
    if (!upTo) return { ok: false, summary: this.summaryFor(conv, path), upToId: conv.summaryUpToId, compacted: 0 };
    await this.prisma.conversation.update({ where: { id: conversationId }, data: { summary, summaryUpToId: upTo } });
    return { ok: true, summary, upToId: upTo, compacted: fresh.length };
  }

  // ── Memory ───────────────────────────────────────────────────

  async getMemories(userId: string) {
    return this.prisma.userMemory.findMany({
      where: { userId },
      orderBy: [{ isPinned: 'desc' }, { updatedAt: 'desc' }],
    });
  }

  async addMemory(userId: string, content: string) {
    return this.prisma.userMemory.create({ data: { userId, content } });
  }

  async updateMemory(userId: string, id: string, content: string) {
    const mem = await this.prisma.userMemory.findUnique({ where: { id } });
    if (!mem || mem.userId !== userId) throw new ForbiddenException();
    if (mem.isPinned) throw new ForbiddenException('Pinned memories cannot be modified');
    return this.prisma.userMemory.update({ where: { id }, data: { content } });
  }

  async deleteMemory(userId: string, id: string) {
    const mem = await this.prisma.userMemory.findUnique({ where: { id } });
    if (!mem || mem.userId !== userId) throw new ForbiddenException();
    if (mem.isPinned) throw new ForbiddenException('Pinned memories cannot be deleted');
    await this.prisma.userMemory.delete({ where: { id } });
    return { ok: true };
  }

  async extractMemories(userId: string, conversationId: string) {
    const conv = await this.prisma.conversation.findUnique({ where: { id: conversationId } });
    if (!conv || conv.userId !== userId) throw new ForbiddenException();
    await this.autoExtractMemories(userId, conversationId);
    return { ok: true };
  }

  private async autoExtractMemories(userId: string, conversationId: string) {
    const conv = await this.prisma.conversation.findUnique({
      where: { id: conversationId },
      include: { messages: { orderBy: { createdAt: 'desc' }, take: 30 } },
    });
    if (!conv || conv.userId !== userId) return;

    const existing = await this.prisma.userMemory.findMany({ where: { userId }, select: { content: true } });
    const text = conv.messages.reverse().filter((m) => !this.isErrorReply(m))
      .map(m => `${m.role === 'user' ? 'User' : 'AI'}: ${m.content}`).join('\n');
    const prompt = [
      {
        role: 'user' as const,
        content: `Extract up to 3 important facts about the USER (not the topic) from this conversation that are worth remembering for future conversations. Skip anything already known. Return ONLY a JSON array of strings. If nothing personal/important about the user, return [].

Already known:
${existing.map(m => `- ${m.content}`).join('\n') || '(nothing)'}

Examples: ["کاربر ترجیح می‌دهد پاسخ‌ها فارسی باشند", "کاربر در حوزه مالی کار می‌کند"]

Conversation:
${text.substring(0, 3000)}`,
      },
    ];

    try {
      const result = await this.ai.chat(userId, conv.provider, prompt, false);
      const facts = JSON.parse(result.content.match(/\[[\s\S]*\]/)?.[0] || '[]') as string[];
      const known = new Set(existing.map(m => m.content.trim()));
      for (const f of facts.filter((f: string) => typeof f === 'string' && f.length > 5 && !known.has(f.trim())).slice(0, 3)) {
        await this.prisma.userMemory.create({ data: { userId, content: f.trim() } });
      }
    } catch { /* silent */ }
  }

  async getRecentConversations(userId: string, limit = 5) {
    return this.prisma.conversation.findMany({
      where: { userId, isArchived: false },
      orderBy: { updatedAt: 'desc' },
      take: limit,
      select: {
        id: true, title: true, provider: true, model: true, updatedAt: true,
        messages: { orderBy: { createdAt: 'desc' }, take: 1, select: { content: true, role: true } },
      },
    });
  }

  // ── Pinned memories (auto-create) ────────────────────────────

  private async ensurePinnedMemories(userId: string) {
    const existing = await this.prisma.userMemory.findFirst({ where: { userId, isPinned: true } });
    if (existing) return;

    const user = await this.prisma.user.findUnique({ where: { id: userId }, select: { firstName: true } });
    if (!user) return;

    await this.prisma.userMemory.create({
      data: { userId, content: `نام کاربر: ${user.firstName}`, isPinned: true },
    });
  }

  // ── History builder ───────────────────────────────────────────

  private isErrorReply(m: { role: string; content: string }) {
    return m.role === 'assistant' && m.content.startsWith(ERROR_PREFIX);
  }

  /**
   * The system prompt (memories, summary of old turns) and the most recent turns verbatim, newest-first
   * within the window / character budget. Older turns that don't fit are represented by `conv.summary`.
   */
  private async historyParts(userId: string, conv: any, messages: any[]) {
    const [memories, user, settings] = await Promise.all([
      this.prisma.userMemory.findMany({
        where: { userId },
        orderBy: [{ isPinned: 'desc' }, { updatedAt: 'desc' }],
        take: 20,
      }),
      this.prisma.user.findUnique({ where: { id: userId }, select: { firstName: true, lastName: true } }),
      this.prisma.systemSettings.findUnique({ where: { id: 'singleton' }, select: { orgName: true } }).catch(() => null),
    ]);

    const today = new Intl.DateTimeFormat('fa-IR-u-ca-persian', { dateStyle: 'full', timeZone: 'Asia/Tehran' }).format(new Date());
    const org = settings?.orgName?.trim();

    const system: string[] = [
      `تو دستیار هوشمند سامانه ${org ? `«${org}»` : 'سازمان'} هستی و با ${user ? `${user.firstName} ${user.lastName}`.trim() : 'کاربر'} گفتگو می‌کنی.`,
      'این یک گفتگوی پیوسته است: پیام‌های قبلی همین گفتگو را به خاطر داشته باش و در پاسخ‌ها از آن‌ها استفاده کن. اگر کاربر به چیزی که قبلاً گفته اشاره کرد، از تاریخچه گفتگو استفاده کن.',
      'اگر کاربر تصویر، سند یا فایلی فرستاد، آن را با دقت بررسی کن و بر اساس محتوای واقعی آن پاسخ بده؛ اگر چیزی در فایل نامشخص یا ناخوانا بود، همین را صادقانه بگو.',
      'به زبان خود کاربر پاسخ بده (پیش‌فرض فارسی). پاسخ‌ها را با Markdown خوانا و مرتب بنویس (عنوان، فهرست، جدول و بلوک کد در صورت نیاز).',
      'هویت، لحن و قالب‌بندی پاسخ‌هایت باید در تمام طول گفتگو یکسان بماند، حتی اگر سرویس هوش مصنوعی در پشت صحنه مدل را عوض کند؛ هرگز به تغییر مدل اشاره نکن و خودت را با نام یک مدل خاص معرفی نکن. همیشه به همان زبانی که کاربر می‌نویسد (پیش‌فرض فارسی روان) پاسخ بده و پاسخ‌هایت را با پاسخ‌های قبلی همین گفتگو هماهنگ نگه دار.',
      `تاریخ امروز: ${today}`,
    ];
    if (conv.systemPrompt) system.push(`دستورالعمل‌های اختصاصی کاربر برای این گفتگو:\n${conv.systemPrompt}`);
    if (memories.length > 0) {
      system.push(`اطلاعاتی که درباره کاربر می‌دانی:\n${memories.map(m => `- ${m.content}`).join('\n')}`);
    }
    const summary = this.summaryFor(conv, messages);
    if (summary) {
      system.push(`خلاصه بخش‌های قدیمی‌تر همین گفتگو (پیام‌هایی که در ادامه نیامده‌اند):\n${summary}`);
    }

    const { recent, budget } = this.windowOf(messages.filter(m => !this.isErrorReply(m)));
    return { system: system.join('\n\n'), recent, budget };
  }

  /** [system prompt, …recent turns verbatim, new user message] — plain text (the non-streaming path). */
  private async buildHistory(userId: string, conv: any, newUserMessage: string) {
    const h = await this.historyParts(userId, conv, conv.messages); // conv.messages = the branch being continued
    return [
      { role: 'system', content: h.system },
      ...h.recent.map((m) => ({ role: m.role, content: String(m.content).substring(0, Math.max(h.budget, 2000)) })),
      { role: 'user', content: newUserMessage },
    ];
  }

  // ── Streaming + attachments ───────────────────────────────────

  /** A model-ready user turn: its text, the text of attached documents, and (when allowed) the media itself. */
  private async userTurn(content: string, atts: any[], caps: Caps, media: boolean, state: { bytes: number; chars: number }): Promise<string | Part[]> {
    const blocks: string[] = [];
    const parts: Part[] = [];
    const notes: string[] = [];
    for (const a of atts) {
      if (a.extractedText) {
        const room = Math.max(0, FILE_TEXT_BUDGET - state.chars);
        const text = String(a.extractedText).slice(0, room);
        state.chars += text.length;
        blocks.push(`[محتوای فایل «${a.name}»${text.length < a.extractedText.length ? ' — بریده‌شده' : ''}]\n${text}\n[پایان فایل]`);
        continue;
      }
      const ok = media && state.bytes + a.sizeBytes <= MEDIA_BYTES_BUDGET
        && ((a.category === 'image' && caps.image) || (a.category === 'audio' && caps.audio) || (a.category === 'video' && caps.video) || (a.category === 'document' && caps.file));
      if (!ok) { notes.push(`[پیوست قبلی: ${catFa[a.category] || 'فایل'} «${a.name}»]`); continue; }
      const b64 = await this.files.base64(a);
      state.bytes += a.sizeBytes;
      const ext = a.storageKey.split('.').pop() || '';
      if (a.category === 'image') parts.push({ type: 'image_url', image_url: { url: `data:${a.mime};base64,${b64}` } });
      else if (a.category === 'audio') parts.push({ type: 'input_audio', input_audio: { data: b64, format: ext } });
      else if (a.category === 'video') parts.push({ type: 'video_url', video_url: { url: `data:${a.mime};base64,${b64}` } });
      else parts.push({ type: 'file', file: { filename: a.name, file_data: `data:${a.mime};base64,${b64}` } });
    }
    const text = [content, ...blocks, ...notes].filter(Boolean).join('\n\n') || 'این فایل‌ها را بررسی کن.';
    return parts.length ? [{ type: 'text', text }, ...parts] : text;
  }

  private checkAttachments(atts: any[], caps: Caps, providerName: string) {
    for (const a of atts) {
      if (a.extractedText) continue; // text-like files are plain text to every model
      const need = a.category === 'image' ? caps.image : a.category === 'audio' ? caps.audio : a.category === 'video' ? caps.video : caps.file;
      if (!need) throw new BadRequestException(`مدل «${providerName}» از ${catFa[a.category] || 'این نوع فایل'} پشتیبانی نمی‌کند. مدل دیگری انتخاب کنید یا فایل را بردارید.`);
    }
  }

  /**
   * Validates a streaming request and stores the user's message — everything that can fail with a
   * normal HTTP error happens here, before the event stream opens.
   */
  async beginStream(userId: string, conversationId: string, body: { content?: string; attachmentIds?: string[]; safeMode?: boolean; providerId?: string; regenerate?: boolean; regenerateOf?: string; editOf?: string; model?: string; reasoning?: boolean }) {
    const conv: any = await this.prisma.conversation.findUnique({
      where: { id: conversationId },
      include: { messages: { orderBy: [{ createdAt: 'asc' }, { id: 'asc' }], include: { attachments: true } } },
    });
    if (!conv) throw new NotFoundException();
    if (conv.userId !== userId) throw new ForbiddenException();

    if (body.providerId && body.providerId !== conv.provider) {
      const p = await this.prisma.aiProvider.findUnique({ where: { id: body.providerId }, select: { id: true, model: true } });
      if (p) { conv.provider = p.id; conv.model = p.model; await this.prisma.conversation.update({ where: { id: conversationId }, data: { provider: p.id, model: p.model } }); }
    }
    const base = await this.streamSvc.prepare(userId, conv.provider);
    // Router providers (OmniRoute) offer many models behind one entry — the chat may pick one ("auto" by default).
    if (base.type === 'omni' && body.model && body.model !== conv.model) {
      conv.model = body.model.slice(0, 200);
      await this.prisma.conversation.update({ where: { id: conversationId }, data: { model: conv.model } });
    }
    // "auto" (or unset) lets the message pick the OmniRoute combo; a model chosen by hand is kept as is.
    // The conversation keeps "auto", so every turn is routed again.
    // An attached image must reach a vision model when the router chooses the model.
    const pendingIds = Array.from(new Set(body.attachmentIds || []));
    const hasImage = pendingIds.length > 0 && (await this.prisma.conversationAttachment.count({
      where: { id: { in: pendingIds }, userId, messageId: null, category: 'image' },
    })) > 0;
    const provider = base.type !== 'omni' ? base
      : conv.model && conv.model !== 'auto' ? { ...base, model: conv.model }
      : { ...base, model: pickModel(classifyTask(body.content || '', { hasImage }), (await this.streamSvc.routerModels(base)).keys()) };
    const caps = await this.streamSvc.capabilities(provider);
    const policy = await this.files.policy();

    const path = this.activePath(conv, conv.messages);
    let userMsg: any, history: any[], replyParentId: string;
    if (body.regenerate) {
      // A new reply next to the old one (kept as another branch); the old one stays reachable with the ‹ › switcher.
      const target = body.regenerateOf ? conv.messages.find((m: any) => m.id === body.regenerateOf) : path[path.length - 1];
      if (!target || target.role !== 'assistant') throw new BadRequestException('پیامی برای تولید دوباره وجود ندارد');
      userMsg = conv.messages.find((m: any) => m.id === target.parentId);
      if (!userMsg || userMsg.role !== 'user') throw new BadRequestException('پیامی برای تولید دوباره وجود ندارد');
      history = this.branchTo(conv.messages, userMsg.parentId);
      replyParentId = userMsg.id;
    } else {
      const content = (body.content || '').trim();
      const ids = Array.from(new Set(body.attachmentIds || []));
      if (ids.length > policy.maxFilesPerMessage) throw new BadRequestException(`حداکثر ${policy.maxFilesPerMessage} فایل در هر پیام مجاز است`);
      if (!content && !ids.length) throw new BadRequestException('متن پیام خالی است');
      const atts = ids.length ? await this.prisma.conversationAttachment.findMany({ where: { id: { in: ids }, userId, messageId: null } }) : [];
      if (atts.length !== ids.length) throw new BadRequestException('یکی از فایل‌ها یافت نشد یا قبلاً استفاده شده است');
      this.checkAttachments(atts, caps, provider.name);
      let parentId: string | null;
      if (body.editOf) {
        // Editing a prompt = a sibling of the original, so the old version and its replies are kept as a branch
        const orig = conv.messages.find((m: any) => m.id === body.editOf);
        if (!orig || orig.role !== 'user') throw new BadRequestException('پیام برای ویرایش یافت نشد');
        parentId = orig.parentId ?? null;
        history = this.branchTo(conv.messages, parentId);
      } else {
        parentId = path[path.length - 1]?.id ?? null;
        history = path;
      }
      userMsg = await this.prisma.conversationMessage.create({ data: { conversationId, parentId, role: 'user', content } });
      await this.prisma.conversation.update({ where: { id: conversationId }, data: { currentId: userMsg.id } });
      if (atts.length) await this.prisma.conversationAttachment.updateMany({ where: { id: { in: ids } }, data: { messageId: userMsg.id } });
      userMsg.attachments = atts;
      replyParentId = userMsg.id;
    }

    // Keep the working memory bounded: fold turns that no longer fit into the summary *before* answering,
    // so nothing the user said earlier silently drops out of the prompt.
    if (this.unfolded(conv, history).length) {
      const r: any = await this.compactConversation(userId, conversationId, history).catch(() => null);
      if (r?.ok && r.summary) { conv.summary = r.summary; conv.summaryUpToId = r.upToId; }
    }

    // Build the model messages: system + recent turns (media only for the last few user turns) + this turn.
    const h = await this.historyParts(userId, conv, history);
    const userTurns = h.recent.filter((m: any) => m.role === 'user' && m.attachments?.length).slice(-(MEDIA_TURNS - 1)).map((m: any) => m.id);
    const state = { bytes: 0, chars: 0 };
    const current = await this.userTurn(userMsg.content, userMsg.attachments || [], caps, true, state);
    const recent: ChatMsg[] = [];
    for (const m of h.recent as any[]) {
      recent.push({ role: m.role, content: m.role === 'user' && m.attachments?.length ? await this.userTurn(m.content, m.attachments, caps, userTurns.includes(m.id), state) : String(m.content).substring(0, Math.max(h.budget, 2000)) });
    }
    // A file or image request: the model writes a spec (or the picture is generated) and the server builds the file.
    const artifact: ArtifactFormat | null = body.regenerate ? null : detectFormat(body.content || '');
    const imageIntent = !artifact && base.type === 'omni' && classifyTask(body.content || '') === 'image';
    const system = artifact ? `${h.system}\n\n${artifactPrompt(artifact)}` : h.system;
    const messages: ChatMsg[] = [{ role: 'system', content: system }, ...recent, { role: 'user', content: current }];

    return {
      conv, provider, caps, messages, safeMode: body.safeMode ?? false, reasoning: !!body.reasoning && caps.reasoning, replyParentId,
      userMsg: body.regenerate ? null : { id: userMsg.id, parentId: userMsg.parentId ?? null, role: 'user', content: userMsg.content, createdAt: userMsg.createdAt, attachments: (userMsg.attachments || []).map((a: any) => this.files.view(a)) },
      artifact, imageIntent, prompt: userMsg.content || (userMsg.attachments?.[0]?.name ?? ''), isFirst: conv.messages.length === 0, total: history.length + 2,
    };
  }

  /** Runs the model, forwarding text and thinking through `emit`, then stores the reply. Never throws. */
  async runStream(ctx: Awaited<ReturnType<ChatHistoryService['beginStream']>>, userId: string, emit: (event: string, data: any) => void, signal: AbortSignal) {
    const { conv, provider, messages } = ctx;
    const started = Date.now();
    let servedModel: string | null = null;
    let content = '', reasoning = '', usage = { promptTokens: 0, completionTokens: 0, totalTokens: 0 }, stopped = false, truncated = false, errorMsg: string | undefined;
    try {
      if (ctx.imageIntent) {
        // A picture request goes to the gateway's image model; the card is the answer.
        const img = await this.artifacts.makeImage(userId, provider, ctx.prompt);
        content = artifactBlock(img);
        emit('delta', { t: content });
      } else if (ctx.caps.stream) {
        const r = await this.streamSvc.stream(provider, messages, {
          safeMode: ctx.safeMode, reasoning: ctx.reasoning, signal, maxTokens: ctx.artifact ? 8192 : undefined,
          onDelta: (t) => emit('delta', { t }), onReasoning: (t) => emit('reasoning', { t }),
        });
        content = r.content; reasoning = r.reasoning; stopped = r.aborted; servedModel = r.servedModel;
        // finish_reason "length" means the model hit max_tokens mid-answer: say so instead of saving it as complete.
        truncated = !stopped && r.finishReason === 'length';
        usage = { promptTokens: r.promptTokens, completionTokens: r.completionTokens, totalTokens: r.totalTokens };
      } else {
        // Provider without a streaming dialect (Gemini / Anthropic / Agnes): one round trip, shown as a single chunk.
        const flat = messages.map((m) => ({ role: m.role, content: typeof m.content === 'string' ? m.content : (m.content.find((p: any) => p.type === 'text') as any)?.text || '' }));
        const r = await this.ai.chat(userId, provider.id, flat, ctx.safeMode);
        if (!r.success) throw new Error(r.errorMsg || 'خطای ناشناخته');
        content = r.content; emit('delta', { t: content });
      }
      if (!content.trim() && !stopped) throw new Error('پاسخی از مدل دریافت نشد');
    } catch (e: any) {
      errorMsg = e?.message || 'خطای ناشناخته';
      this.logStreamError(provider, e);
    }
    const latencyMs = Date.now() - started;
    if (ctx.caps.stream) await this.streamSvc.record(userId, servedModel ? { ...provider, model: servedModel } : provider, ctx.prompt, usage, latencyMs, !errorMsg, errorMsg);

    const failed = !!errorMsg;
    // A file request: the JSON spec in the reply becomes the real file, shown as a download card.
    let body = content;
    if (!failed && !stopped && ctx.artifact) {
      try {
        const art = await this.artifacts.fromReply(userId, ctx.artifact, content);
        body = `${content.replace(/```(?:json)?[\s\S]*?```/gi, '').trim()}\n\n${artifactBlock(art)}`;
      } catch (e: any) {
        body = `${content}\n\n> ⚠️ ${e?.message || 'ساخت فایل ناموفق بود.'}`;
      }
    }
    const notice = truncated ? '\n\n> ⚠️ پاسخ به سقف طول خروجی مدل رسید و کامل نیست. برای ادامه بنویسید «ادامه بده».' : '';
    const reply = failed ? `${ERROR_PREFIX} از ${provider.name}: ${errorMsg}` : body + notice;
    const saved = await this.prisma.conversationMessage.create({
      data: { conversationId: conv.id, parentId: ctx.replyParentId, role: 'assistant', content: reply, model: servedModel, latencyMs, reasoning: failed ? null : reasoning || null, promptTokens: usage.promptTokens || null, completionTokens: usage.completionTokens || null, stopped },
    });
    const title = ctx.isFirst ? (ctx.prompt || 'گفتگوی جدید').substring(0, 60).trim() : undefined;
    await this.prisma.conversation.update({ where: { id: conv.id }, data: { title, currentId: saved.id, updatedAt: new Date() } });
    if (!failed && !stopped && ctx.total >= AUTO_EXTRACT_THRESHOLD && ctx.total % 10 === 0) this.autoExtractMemories(userId, conv.id).catch(() => {});
    emit(failed ? 'error' : 'done', { messageId: saved.id, parentId: ctx.replyParentId, model: servedModel, latencyMs, stopped, usage, title: title ?? conv.title, message: failed ? errorMsg : undefined, content: reply });
    return saved;
  }

  private logStreamError(provider: any, e: any) {
    console.error(`[AI Stream ERROR] provider=${provider.name} type=${provider.type} model=${provider.model} msg=${e?.message}`);
  }

}
