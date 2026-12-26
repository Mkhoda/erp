import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { jalaliMonthRange, tehranMidnightInstant, toJalaliParts, workDateOf } from '../attendance/engine/jalali.util';
import {
  GameLevelKey, GamesConfig, LEVEL_KEYS, MindWarmupLevelConfig, MindWarmupOp,
  normalizeGamesConfig,
} from './games.config';

const GAME = 'mindwarmup';
const GRACE_MS = 3000;          // network slack allowed after the timer ends
const LEADERBOARD_SIZE = 20;

type Question = { expr: string; answer: number };

// Evaluates "a op b op c …" with school precedence (× ÷ before + −).
// Returns null when a division is not exact or the value is out of range.
function evaluate(nums: number[], ops: MindWarmupOp[]): number | null {
  let total = 0;
  let sign = 1;
  let term = nums[0];
  for (let i = 0; i < ops.length; i++) {
    const op = ops[i];
    const n = nums[i + 1];
    if (op === '×') term *= n;
    else if (op === '÷') {
      if (n === 0 || term % n !== 0) return null;
      term /= n;
    } else {
      total += sign * term;
      sign = op === '+' ? 1 : -1;
      term = n;
    }
  }
  total += sign * term;
  return total;
}

const rand = (min: number, max: number) => min + Math.floor(Math.random() * (max - min + 1));

function generateQuestion(lv: MindWarmupLevelConfig): Question {
  for (let attempt = 0; attempt < 500; attempt++) {
    const nums = Array.from({ length: lv.steps + 1 }, () => rand(lv.operandMin, lv.operandMax));
    const ops = Array.from({ length: lv.steps }, () => lv.ops[rand(0, lv.ops.length - 1)]);
    const answer = evaluate(nums, ops);
    if (answer === null || answer < 0 || answer > 9999) continue;
    let expr = String(nums[0]);
    ops.forEach((op, i) => { expr += ` ${op === '-' ? '−' : op} ${nums[i + 1]}`; });
    return { expr, answer };
  }
  // Practically unreachable (only for an ops set that cannot produce valid integers): plain addition.
  const a = rand(lv.operandMin, lv.operandMax), b = rand(lv.operandMin, lv.operandMax);
  return { expr: `${a} + ${b}`, answer: a + b };
}

function jalaliRangeNow(period: 'day' | 'month'): { gte: Date; lt: Date } {
  const now = new Date();
  if (period === 'day') {
    const start = tehranMidnightInstant(workDateOf(now));
    return { gte: start, lt: new Date(start.getTime() + 86400000) };
  }
  const { jYear, jMonth } = toJalaliParts(workDateOf(now));
  const r = jalaliMonthRange(jYear, jMonth);
  return { gte: r.start, lt: r.endExcl };
}

@Injectable()
export class GamesService {
  constructor(private prisma: PrismaService) {}

  // ── Settings ─────────────────────────────────────────────
  async getConfig(): Promise<GamesConfig> {
    const row = await this.prisma.gameSettings.findUnique({ where: { id: 'singleton' } });
    return normalizeGamesConfig(row?.config);
  }

  async updateConfig(body: any): Promise<GamesConfig> {
    const config = normalizeGamesConfig(body);
    await this.prisma.gameSettings.upsert({
      where: { id: 'singleton' },
      create: { id: 'singleton', config: config as any },
      update: { config: config as any },
    });
    return config;
  }

  private async activeMindwarmup(): Promise<GamesConfig> {
    const config = await this.getConfig();
    if (!config.enabled || !config.mindwarmup.enabled) {
      throw new BadRequestException('این بازی فعال نیست');
    }
    return config;
  }

  private levelOrThrow(config: GamesConfig, key: any): MindWarmupLevelConfig {
    if (!LEVEL_KEYS.includes(key)) throw new BadRequestException('سطح نامعتبر است');
    const lv = config.mindwarmup.levels[key as GameLevelKey];
    if (!lv.enabled) throw new BadRequestException('این سطح فعال نیست');
    return lv;
  }

  // ── Play ─────────────────────────────────────────────────
  async start(userId: string, levelKey: any) {
    const config = await this.activeMindwarmup();
    const lv = this.levelOrThrow(config, levelKey);
    const questions: Question[] = Array.from({ length: lv.questionCount }, () => generateQuestion(lv));
    const session = await this.prisma.gameSession.create({
      data: { userId, game: GAME, level: levelKey, questions: questions as any },
    });
    return {
      sessionId: session.id,
      level: levelKey,
      levelLabel: lv.label,
      startedAt: session.startedAt,
      timeLimitSec: lv.timeLimitSec,
      questions: questions.map(q => q.expr), // answers never leave the server before finish
    };
  }

  async finish(userId: string, body: { sessionId?: string; answers?: any[] }) {
    const session = await this.prisma.gameSession.findFirst({
      where: { id: String(body?.sessionId ?? ''), userId, game: GAME },
    });
    if (!session) throw new NotFoundException('جلسه پیدا نشد');
    if (session.finishedAt) throw new BadRequestException('این بازی قبلاً ثبت شده است');

    const config = await this.activeMindwarmup();
    const lv = this.levelOrThrow(config, session.level);
    const questions = session.questions as unknown as Question[];
    const answers: any[] = Array.isArray(body?.answers) ? body.answers : [];
    const now = new Date();
    const durationMs = now.getTime() - session.startedAt.getTime();
    const timedOut = durationMs > lv.timeLimitSec * 1000 + GRACE_MS;

    let correct = 0, wrong = 0, skipped = 0;
    questions.forEach((q, i) => {
      const a = answers[i];
      if (timedOut || a === null || a === undefined || a === '') { skipped++; return; }
      if (Number(a) === q.answer) correct++; else wrong++;
    });

    let score = 0;
    if (!timedOut && correct > 0) {
      const remainingSec = Math.max(0, lv.timeLimitSec - Math.floor(durationMs / 1000));
      score = Math.max(0,
        correct * lv.pointsPerCorrect - wrong * lv.wrongPenalty + remainingSec * lv.timeBonusPerSec);
    }

    const updated = await this.prisma.gameSession.update({
      where: { id: session.id },
      data: {
        finishedAt: now, timedOut, score, correct, wrong, skipped,
        total: questions.length, durationMs: Math.min(durationMs, 2147483647),
      },
    });
    return {
      sessionId: updated.id,
      level: updated.level,
      levelLabel: lv.label,
      score,
      correct,
      wrong,
      skipped,
      total: questions.length,
      timedOut,
      durationMs,
      answers: questions.map((q, i) => ({ expr: q.expr, correctAnswer: q.answer, given: answers[i] ?? null })),
    };
  }

  // ── Ranking ──────────────────────────────────────────────
  async leaderboard(userId: string, period: any, levelKey: any) {
    const config = await this.getConfig();
    const level = LEVEL_KEYS.includes(levelKey) ? (levelKey as GameLevelKey) : 'medium';
    const p = period === 'day' || period === 'month' ? period : 'all';
    const range = p === 'all' ? null : jalaliRangeNow(p);

    const groups = await this.prisma.gameSession.groupBy({
      by: ['userId'],
      where: {
        game: GAME, level, timedOut: false, finishedAt: range ? { gte: range.gte, lt: range.lt } : { not: null },
      },
      _max: { score: true },
      _count: { _all: true },
    });
    const ranked = groups
      .map(g => ({ userId: g.userId, best: g._max.score ?? 0, plays: g._count._all }))
      .sort((a, b) => b.best - a.best || b.plays - a.plays);

    const top = ranked.slice(0, LEADERBOARD_SIZE);
    const users = await this.prisma.user.findMany({
      where: { id: { in: [...new Set([...top.map(r => r.userId), userId])] } },
      select: { id: true, firstName: true, lastName: true },
    });
    const nameOf = new Map(users.map(u => [u.id, `${u.firstName} ${u.lastName}`.trim()]));
    const myIndex = ranked.findIndex(r => r.userId === userId);

    return {
      game: GAME,
      level,
      levelLabel: config.mindwarmup.levels[level].label,
      period: p,
      rows: top.map((r, i) => ({
        rank: i + 1, userId: r.userId, name: nameOf.get(r.userId) ?? '—', best: r.best, plays: r.plays,
        isMe: r.userId === userId,
      })),
      me: myIndex === -1 ? null : { rank: myIndex + 1, best: ranked[myIndex].best, plays: ranked[myIndex].plays },
      totalPlayers: ranked.length,
    };
  }

  async me(userId: string) {
    const config = await this.getConfig();
    const day = jalaliRangeNow('day');
    const [recent, playsTotal, playedToday] = await Promise.all([
      this.prisma.gameSession.findMany({
        where: { userId, game: GAME, finishedAt: { not: null } },
        orderBy: { finishedAt: 'desc' },
        take: 200,
        select: { id: true, level: true, score: true, correct: true, wrong: true, skipped: true, total: true, timedOut: true, durationMs: true, finishedAt: true },
      }),
      this.prisma.gameSession.count({ where: { userId, game: GAME, finishedAt: { not: null } } }),
      this.prisma.gameSession.count({ where: { userId, game: GAME, finishedAt: { gte: day.gte, lt: day.lt } } }),
    ]);
    const bestByLevel: Record<string, number> = {};
    for (const r of recent) {
      if (r.timedOut) continue;
      bestByLevel[r.level] = Math.max(bestByLevel[r.level] ?? 0, r.score ?? 0);
    }
    return {
      playsTotal,
      playedToday: playedToday > 0,
      bestByLevel,
      history: recent.slice(0, 15),
      levels: LEVEL_KEYS.map(k => ({ key: k, label: config.mindwarmup.levels[k].label, enabled: config.mindwarmup.levels[k].enabled })),
    };
  }

  async dailyPrompt() {
    const config = await this.getConfig();
    return { show: config.enabled && config.dailyPrompt && config.mindwarmup.enabled };
  }
}
