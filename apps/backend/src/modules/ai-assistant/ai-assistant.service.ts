import { BadRequestException, ForbiddenException, Injectable } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { AiSettingsService } from '../ai-settings/ai-settings.service';
import { AiStreamService, ChatMsg, STREAMING_TYPES } from '../ai-settings/ai-stream.service';
import { WorkLogService } from '../work-log/work-log.service';
import { chatPrompt, cut, dropRefs, improvePrompt, ImproveKind, readJson, readProposals } from './assistant-text';
import { chooseModel } from './model-choice';

const MAX_TEXT = 6000;
const MAX_TURNS = 16;
const RECENT_DAYS = 14;

/**
 * The work-report assistant. It only writes text and proposes: nothing here saves a task, an entry or
 * a report. The user confirms a proposal and the normal work-log endpoints (with all their rules) save it.
 */
@Injectable()
export class AiAssistantService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly ai: AiSettingsService,
    private readonly stream: AiStreamService,
    private readonly workLog: WorkLogService,
  ) {}

  private row() {
    return this.prisma.aiAssistantSettings.upsert({ where: { id: 'singleton' }, create: { id: 'singleton' }, update: {} });
  }

  // ── admin ───────────────────────────────────────────────────────────────
  async settings() {
    const [s, providers] = await Promise.all([
      this.row(),
      this.prisma.aiProvider.findMany({ where: { isActive: true, type: { in: [...STREAMING_TYPES] } }, select: { id: true, name: true, type: true, model: true }, orderBy: { createdAt: 'asc' } }),
    ]);
    const current = await this.engine(s).catch(() => null);
    return { ...s, providers, current: current && { providerId: current.id, providerName: current.name, model: current.model } };
  }

  async updateSettings(dto: any) {
    const data: any = {};
    for (const k of ['enabled', 'allUsers', 'improveText', 'reportChat'] as const) if (typeof dto?.[k] === 'boolean') data[k] = dto[k];
    if ('providerId' in (dto ?? {})) data.providerId = dto.providerId ? String(dto.providerId) : null;
    if ('model' in (dto ?? {})) data.model = dto.model ? String(dto.model).trim().slice(0, 200) : null;
    if ('instructions' in (dto ?? {})) data.instructions = String(dto.instructions ?? '').trim().slice(0, 2000) || null;
    if (dto?.maxTokens != null) {
      const n = Math.round(Number(dto.maxTokens));
      if (!(n >= 512 && n <= 32768)) throw new BadRequestException('طول پاسخ باید بین ۵۱۲ تا ۳۲۷۶۸ توکن باشد');
      data.maxTokens = n;
    }
    // Only ids that exist are kept, so a deleted person or department never lingers in the list.
    if (Array.isArray(dto?.userIds)) data.userIds = (await this.prisma.user.findMany({ where: { id: { in: dto.userIds.map(String) } }, select: { id: true } })).map((u) => u.id);
    if (Array.isArray(dto?.departmentIds)) data.departmentIds = (await this.prisma.department.findMany({ where: { id: { in: dto.departmentIds.map(String) } }, select: { id: true } })).map((d) => d.id);
    const s = await this.row();
    if (data.enabled || data.providerId || data.model) await this.engine({ ...s, ...data });
    await this.prisma.aiAssistantSettings.update({ where: { id: 'singleton' }, data });
    return this.settings();
  }

  /** The gateway's models, and the one that would be picked automatically. */
  async models(providerId: string) {
    const models = await this.ai.listModels(providerId);
    return { models, recommended: models.length ? chooseModel(models) : null };
  }

  /** One real request with the saved settings, so the admin sees whether the chosen model answers. */
  async test(userId: string) {
    const started = Date.now();
    const r = await this.improveWith(userId, await this.row(), 'امروز سرور رو چک کردم و مشکل ایمیل حل شد', 'note');
    return { ...r, seconds: Math.round((Date.now() - started) / 100) / 10 };
  }

  // ── who may use it ──────────────────────────────────────────────────────
  private async allowed(userId: string) {
    const s = await this.row();
    if (!s.enabled) return null;
    if (s.allUsers || s.userIds.includes(userId)) return s;
    if (!s.departmentIds.length) return null;
    const u = await this.prisma.user.findUnique({ where: { id: userId }, select: { departmentId: true } });
    return u?.departmentId && s.departmentIds.includes(u.departmentId) ? s : null;
  }

  async me(userId: string) {
    const s = await this.allowed(userId);
    return { improveText: !!s?.improveText, reportChat: !!s?.reportChat };
  }

  private async use(userId: string, feature: 'improveText' | 'reportChat') {
    const s = await this.allowed(userId);
    if (!s?.[feature]) throw new ForbiddenException('دستیار هوشمند برای شما فعال نیست');
    return s;
  }

  // ── engine ──────────────────────────────────────────────────────────────
  /** The provider with the model to send: the chosen one, or the active OmniRoute provider with the best-fitting model. */
  private async engine(s: { providerId: string | null; model: string | null }) {
    const where = { isActive: true, type: { in: [...STREAMING_TYPES] } };
    const provider = s.providerId
      ? await this.prisma.aiProvider.findFirst({ where: { ...where, id: s.providerId } })
      : (await this.prisma.aiProvider.findFirst({ where: { ...where, type: 'omni' }, orderBy: { createdAt: 'asc' } }))
        ?? (await this.prisma.aiProvider.findFirst({ where, orderBy: { createdAt: 'asc' } }));
    if (!provider) throw new BadRequestException(s.providerId ? 'سرویس انتخاب‌شده برای دستیار غیرفعال یا حذف شده است' : 'هیچ سرویس هوش مصنوعی فعالی برای دستیار پیدا نشد');
    const model = s.model || (provider.type === 'omni' ? chooseModel(await this.ai.listModels(provider.id)) : provider.model);
    return { ...provider, model };
  }

  private async ask(userId: string, s: { providerId: string | null; model: string | null; maxTokens: number }, messages: ChatMsg[], label: string): Promise<string> {
    const engine = await this.engine(s);
    await this.stream.prepare(userId, engine.id); // activity and quota
    const started = Date.now();
    try {
      const r = await this.stream.stream(engine, messages, { maxTokens: s.maxTokens, onDelta: () => {}, onReasoning: () => {} });
      await this.stream.record(userId, { ...engine, model: r.servedModel || engine.model }, label, r, Date.now() - started, true);
      if (!r.content.trim()) throw new Error(r.finishReason === 'length' ? 'پاسخ مدل نیمه‌کاره ماند' : 'مدل پاسخی نداد');
      return r.content;
    } catch (e: any) {
      const msg = String(e?.message || 'خطای ناشناخته');
      await this.stream.record(userId, engine, label, { promptTokens: 0, completionTokens: 0, totalTokens: 0 }, Date.now() - started, false, msg.slice(0, 500));
      throw new BadRequestException(`دستیار نتوانست پاسخ بدهد: ${cut(msg, 200)}`);
    }
  }

  // ── «بهتر بنویس» ─────────────────────────────────────────────────────────
  async improve(userId: string, dto: any) {
    const s = await this.use(userId, 'improveText');
    const text = String(dto?.text ?? '').trim();
    if (text.length < 3) throw new BadRequestException('اول متن را بنویسید');
    if (text.length > MAX_TEXT) throw new BadRequestException('متن برای دستیار خیلی بلند است (حداکثر ۶۰۰۰ نویسه)');
    const kind: ImproveKind = ['note', 'report', 'task'].includes(dto?.kind) ? dto.kind : 'note';
    return this.improveWith(userId, s, text, kind);
  }

  private async improveWith(userId: string, s: Awaited<ReturnType<AiAssistantService['row']>>, text: string, kind: ImproveKind) {
    const raw = await this.ask(userId, s, [{ role: 'system', content: improvePrompt(kind, s.instructions) }, { role: 'user', content: text }], `[دستیار/بهتر بنویس] ${text}`);
    const j = readJson(raw);
    // Some models answer with the bare text; a broken JSON answer is not text for the user.
    const better = String(j?.text ?? (raw.includes('{') ? '' : raw)).trim();
    if (!better) throw new BadRequestException('پاسخ دستیار خوانا نبود؛ دوباره امتحان کنید');
    return { text: better, tips: Array.isArray(j?.tips) ? j.tips.map((t: any) => String(t).trim()).filter(Boolean).slice(0, 2) : [] };
  }

  // ── report chat ─────────────────────────────────────────────────────────
  async chat(userId: string, dto: any) {
    const s = await this.use(userId, 'reportChat');
    const turns: ChatMsg[] = (Array.isArray(dto?.messages) ? dto.messages : [])
      .filter((m: any) => (m?.role === 'user' || m?.role === 'assistant') && String(m.content ?? '').trim())
      .slice(-MAX_TURNS)
      .map((m: any) => ({ role: m.role, content: cut(String(m.content).trim(), MAX_TEXT) }));
    if (turns[turns.length - 1]?.role !== 'user') throw new BadRequestException('پیام خود را بنویسید');

    const board: any = await this.workLog.board(userId, dto?.date ? String(dto.date) : undefined);
    if (!board.editable) throw new BadRequestException('برای این روز نمی‌توان عملکرد ثبت کرد');
    const day = new Date(`${board.date}T00:00:00Z`);
    const recent = await this.prisma.workTaskEntry.findMany({
      where: { userId, gregDate: { gte: new Date(day.getTime() - RECENT_DAYS * 86_400_000), lt: day } },
      select: { minutes: true, note: true, task: { select: { title: true } } }, orderBy: { gregDate: 'desc' }, take: 40,
    });
    const seen = new Set<string>();
    const ctx = {
      dateLabel: day.toLocaleDateString('fa-IR-u-ca-persian', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' }),
      isToday: board.date === board.today,
      allowed: board.capacity.allowed as number | null, used: board.capacity.used as number,
      tasks: board.tasks.filter((t: any) => !t.done && !t.archived).slice(0, 60).map((t: any) => ({ id: t.id, title: t.title, category: t.category?.name })),
      categories: board.categories.map((c: any) => ({ id: c.id, name: c.name })),
      entries: board.entries.map((e: any) => ({ title: e.task?.title ?? '', minutes: e.minutes, note: e.note })),
      recent: recent.map((e) => ({ title: e.task.title, minutes: e.minutes, note: e.note })).filter((e) => !seen.has(e.title) && !!seen.add(e.title)).slice(0, 10),
      report: board.report?.content ?? '',
    };
    const last = turns[turns.length - 1].content as string;
    const raw = await this.ask(userId, s, [{ role: 'system', content: chatPrompt(ctx, s.instructions) }, ...turns], `[دستیار/گزارش کار] ${last}`);
    const j = readJson(raw);
    const entries = readProposals(j?.entries, ctx);
    const report = dropRefs(String(j?.report ?? '')).trim().slice(0, 10_000);
    const reply = dropRefs(String(j?.reply ?? (j || raw.includes('{') ? '' : raw))).trim() || (entries.length || report ? 'این پیشنهاد من است؛ اگر درست است ثبت کنید.' : '');
    if (!reply) throw new BadRequestException('پاسخ دستیار خوانا نبود؛ دوباره امتحان کنید');
    return { reply, entries, report };
  }
}
