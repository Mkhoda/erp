// Config of the mini-games hub. Stored in the GameSettings singleton row (JSON) and edited in
// /dashboard/settings → «بازی‌ها». normalizeGamesConfig() fills missing fields with these defaults
// and clamps every number, so a partial/old JSON never breaks the games.

export type MindWarmupOp = '+' | '-' | '×' | '÷';
export type GameLevelKey = 'easy' | 'medium' | 'hard';

export interface MindWarmupLevelConfig {
  enabled: boolean;
  label: string;
  ops: MindWarmupOp[];
  steps: number;            // number of operators per question (2 → "a op b op c")
  operandMin: number;
  operandMax: number;
  questionCount: number;
  timeLimitSec: number;     // whole-game timer
  pointsPerCorrect: number;
  wrongPenalty: number;     // points removed per wrong answer
  timeBonusPerSec: number;  // points per second left when the game is finished
}

export interface GamesConfig {
  enabled: boolean;         // whole games hub on/off
  dailyPrompt: boolean;     // show the "warm your mind" prompt on the first login of each day
  mindwarmup: {
    enabled: boolean;
    levels: Record<GameLevelKey, MindWarmupLevelConfig>;
  };
}

export const LEVEL_KEYS: GameLevelKey[] = ['easy', 'medium', 'hard'];
const ALL_OPS: MindWarmupOp[] = ['+', '-', '×', '÷'];

export const DEFAULT_GAMES_CONFIG: GamesConfig = {
  enabled: true,
  dailyPrompt: true,
  mindwarmup: {
    enabled: true,
    levels: {
      easy: {
        enabled: true, label: 'آسان', ops: ['+', '-'], steps: 2,
        operandMin: 1, operandMax: 20, questionCount: 10, timeLimitSec: 60,
        pointsPerCorrect: 10, wrongPenalty: 0, timeBonusPerSec: 1,
      },
      medium: {
        enabled: true, label: 'متوسط', ops: ['+', '-', '×'], steps: 2,
        operandMin: 2, operandMax: 12, questionCount: 10, timeLimitSec: 90,
        pointsPerCorrect: 15, wrongPenalty: 2, timeBonusPerSec: 1,
      },
      hard: {
        enabled: true, label: 'سخت', ops: ALL_OPS, steps: 3,
        operandMin: 2, operandMax: 15, questionCount: 12, timeLimitSec: 120,
        pointsPerCorrect: 20, wrongPenalty: 5, timeBonusPerSec: 2,
      },
    },
  },
};

const int = (v: any, min: number, max: number, fallback: number) => {
  const n = Number(v);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, Math.round(n)));
};
const bool = (v: any, fallback: boolean) => (typeof v === 'boolean' ? v : fallback);

export function normalizeLevel(raw: any, def: MindWarmupLevelConfig): MindWarmupLevelConfig {
  const r = raw && typeof raw === 'object' ? raw : {};
  const ops = Array.isArray(r.ops)
    ? (r.ops.filter((o: any) => ALL_OPS.includes(o)) as MindWarmupOp[])
    : def.ops;
  const operandMin = int(r.operandMin, 1, 999, def.operandMin);
  return {
    enabled: bool(r.enabled, def.enabled),
    label: typeof r.label === 'string' && r.label.trim() ? r.label.trim().slice(0, 30) : def.label,
    ops: ops.length ? [...new Set(ops)] : def.ops,
    steps: int(r.steps, 1, 4, def.steps),
    operandMin,
    operandMax: Math.max(operandMin, int(r.operandMax, 1, 999, def.operandMax)),
    questionCount: int(r.questionCount, 1, 50, def.questionCount),
    timeLimitSec: int(r.timeLimitSec, 10, 3600, def.timeLimitSec),
    pointsPerCorrect: int(r.pointsPerCorrect, 0, 1000, def.pointsPerCorrect),
    wrongPenalty: int(r.wrongPenalty, 0, 1000, def.wrongPenalty),
    timeBonusPerSec: int(r.timeBonusPerSec, 0, 100, def.timeBonusPerSec),
  };
}

export function normalizeGamesConfig(raw: any): GamesConfig {
  const d = DEFAULT_GAMES_CONFIG;
  const r = raw && typeof raw === 'object' ? raw : {};
  const mw = r.mindwarmup && typeof r.mindwarmup === 'object' ? r.mindwarmup : {};
  const lv = mw.levels && typeof mw.levels === 'object' ? mw.levels : {};
  const levels = {} as Record<GameLevelKey, MindWarmupLevelConfig>;
  for (const k of LEVEL_KEYS) levels[k] = normalizeLevel(lv[k], d.mindwarmup.levels[k]);
  return {
    enabled: bool(r.enabled, d.enabled),
    dailyPrompt: bool(r.dailyPrompt, d.dailyPrompt),
    mindwarmup: { enabled: bool(mw.enabled, d.mindwarmup.enabled), levels },
  };
}
