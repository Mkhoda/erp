import { Injectable, Logger } from '@nestjs/common';
import { Gender } from '@prisma/client';
import { PrismaService } from '../../../prisma/prisma.service';
import { CalcService } from './calc.service';
import { GuardCalcService } from './guard-calc.service';
import { jalaliMonthRange, tehranMidnightInstant, workDateOf } from './jalali.util';

// Orchestrates recomputation of AttendanceDay rows. All entry points funnel
// through recomputeDays(), which routes each user's dates to either
// CalcService.computeDay (regular single-day schedule) or GuardCalcService
// (manually-scheduled 24h guard rotations) — both idempotent, safe to re-run.
@Injectable()
export class RecomputeService {
  private readonly logger = new Logger(RecomputeService.name);

  constructor(
    private prisma: PrismaService,
    private calc: CalcService,
    private guardCalc: GuardCalcService,
  ) {}

  // Recompute a specific set of (userId, gregDate) pairs (deduplicated).
  async recomputeDays(pairs: Array<{ userId: string; gregDate: Date }>): Promise<number> {
    const seen = new Map<string, { userId: string; gregDate: Date }>();
    for (const p of pairs) {
      seen.set(`${p.userId}|${p.gregDate.toISOString()}`, p);
    }
    // Compute per-user ascending by date so the monthly overtime cap (which only
    // counts earlier days) accrues correctly regardless of the caller's order.
    const ordered = [...seen.values()].sort((a, b) =>
      a.userId === b.userId
        ? a.gregDate.getTime() - b.gregDate.getTime()
        : a.userId < b.userId ? -1 : 1,
    );

    // Group by user first to resolve each one's date range and guard status.
    const byUser = new Map<string, Date[]>();
    for (const { userId, gregDate } of ordered) {
      if (!byUser.has(userId)) byUser.set(userId, []);
      byUser.get(userId)!.push(gregDate);
    }

    // Guard users are re-grouped by shiftId: the handoff-chain algorithm needs
    // ALL guards on the same shift template computed together (one guard's
    // punch resolves another's checkout), not one user's dates in isolation.
    const byShift = new Map<string, { from: Date; to: Date }>();
    const regularUsers: Array<[string, Date[]]> = [];
    for (const [userId, dates] of byUser) {
      const from = dates[0];
      const to = dates[dates.length - 1];
      let shiftId: string | null = null;
      try {
        shiftId = await this.guardCalc.findActiveGuardShiftId(userId, from, to);
      } catch (e: any) {
        this.logger.error(`findActiveGuardShiftId failed for ${userId}: ${e.message}`);
      }
      if (shiftId) {
        const existing = byShift.get(shiftId);
        byShift.set(shiftId, existing
          ? { from: existing.from < from ? existing.from : from, to: existing.to > to ? existing.to : to }
          : { from, to });
      } else {
        regularUsers.push([userId, dates]);
      }
    }

    let n = 0;
    for (const [shiftId, { from, to }] of byShift) {
      try {
        n += await this.guardCalc.computeShiftRange(shiftId, from, to);
      } catch (e: any) {
        this.logger.error(`computeShiftRange failed for shift ${shiftId} ${from.toISOString()}-${to.toISOString()}: ${e.message}`);
      }
    }
    for (const [userId, dates] of regularUsers) {
      for (const gregDate of dates) {
        try {
          await this.calc.computeDay(userId, gregDate);
          n++;
        } catch (e: any) {
          this.logger.error(`computeDay failed for ${userId} ${gregDate.toISOString()}: ${e.message}`);
        }
      }
    }
    return n;
  }

  // Presence expected of a person on one day (see CalcService.presenceTarget); guards on a rota have none.
  async presenceTarget(userId: string, gregDate: Date): Promise<number | null> {
    if (await this.guardCalc.findActiveGuardShiftId(userId, gregDate, gregDate)) return null;
    return this.calc.presenceTarget(userId, gregDate);
  }

  // Derive affected work-days from a batch of imported raw rows and recompute.
  async recomputeForRawRows(rows: Array<{ userId: string | null; punchAt: Date }>): Promise<number> {
    const pairs = rows
      .filter((r) => r.userId)
      .map((r) => ({ userId: r.userId as string, gregDate: workDateOf(r.punchAt) }));
    // A punch can also change the PREVIOUS day: it may be the exit of an overnight shift
    // that started there (see CalcService.shiftContext), which closes that day at 24:00.
    return this.recomputeDays(RecomputeService.withNeighbors(pairs, 1, 0));
  }

  /** Expand each (user, day) to the days around it — for changes an overnight shift can carry across midnight. */
  static withNeighbors(pairs: Array<{ userId: string; gregDate: Date }>, before: number, after: number) {
    const DAY = 24 * 60 * 60 * 1000;
    const out: Array<{ userId: string; gregDate: Date }> = [];
    for (const p of pairs) {
      for (let k = -before; k <= after; k++) out.push({ userId: p.userId, gregDate: new Date(p.gregDate.getTime() + k * DAY) });
    }
    return out;
  }

  // Recompute one user's whole Jalali month (used after manual edits / re-seed).
  async recomputeUserMonth(userId: string, jYear: number, jMonth: number): Promise<number> {
    const { start, endExcl } = jalaliMonthRange(jYear, jMonth);
    const pairs: Array<{ userId: string; gregDate: Date }> = [];
    for (let d = new Date(start); d < endExcl; d = new Date(d.getTime() + 86400000)) {
      pairs.push({ userId, gregDate: new Date(d) });
    }
    return this.recomputeDays(pairs);
  }

  // The fields worth showing an admin in a before/after diff — every column
  // that actually appears on the records grid or the leave/deficit balances.
  private static readonly DIFF_FIELDS = [
    'status', 'workedMinutes', 'overtimeMinutes', 'holidayOvertimeMinutes',
    'delayMinutes', 'earlyLeaveMinutes', 'deficitMinutes', 'nightMinutes',
    'leaveMinutes', 'sickLeaveMinutes', 'autoConvertedLeave',
  ] as const;

  /**
   * Read-only dry run: for every day in a Jalali month, compute what
   * computeDay() WOULD write and diff it against whatever is currently
   * stored — without writing anything. Lets an admin review a bulk
   * recompute's actual effect before committing to it (see
   * MaintenanceController's recompute-month/preview route). Only returns
   * days that would actually change (or would be newly created); days
   * already matching the fresh computation are omitted to keep the report
   * focused. Guard-duty users are skipped — GuardCalcService's handoff-chain
   * algorithm computes a whole shift range across multiple guards at once,
   * not one day in isolation, so it isn't meaningfully previewable this way.
   */
  async previewUserMonth(userId: string, jYear: number, jMonth: number) {
    const { start, endExcl } = jalaliMonthRange(jYear, jMonth);
    const days: Date[] = [];
    for (let d = new Date(start); d < endExcl; d = new Date(d.getTime() + 86400000)) days.push(new Date(d));
    if (!days.length) return { isGuard: false, days: [] as any[] };

    const shiftId = await this.guardCalc
      .findActiveGuardShiftId(userId, days[0], days[days.length - 1])
      .catch(() => null);
    if (shiftId) return { isGuard: true, days: [] as any[] };

    const results: Array<{
      gregDate: Date; isNew: boolean; isStale: boolean; changedFields: string[];
      current: Record<string, any> | null; computed: Record<string, any> | null;
    }> = [];
    for (const gregDate of days) {
      const { current, computed } = await this.calc.previewDay(userId, gregDate);
      if (computed === null) {
        // A future day the (now-fixed) engine would no longer write anything
        // for — if a row already exists here, it's stale (almost certainly
        // the future-day auto-leave bug); flag it instead of diffing fields
        // against nothing.
        if (current) results.push({ gregDate, isNew: false, isStale: true, changedFields: [], current, computed: null });
        continue;
      }
      const changedFields = RecomputeService.DIFF_FIELDS.filter(
        (f) => !current || (current as any)[f] !== (computed as any)[f],
      );
      if (!current || changedFields.length) {
        results.push({ gregDate, isNew: !current, isStale: false, changedFields, current, computed });
      }
    }
    return { isGuard: false, days: results };
  }

  /**
   * Every AttendanceDay row for a day strictly after today that has neither
   * a real punch nor an override — i.e. rows that could only have been
   * created by the future-day auto-leave bug (see CalcService.
   * computeDayValues()'s future-day guard): recomputing a future month used
   * to fall through to "no punch -> ABSENT" and then auto-convert that into
   * a full day of LEAVE for every remaining day, for anyone with enough
   * annual balance left. Read-only.
   */
  async findFutureBogusDays() {
    const today = workDateOf(new Date());
    const futureDays = await this.prisma.attendanceDay.findMany({
      where: { gregDate: { gt: today } },
      include: { user: { select: { firstName: true, lastName: true, attendanceCardNo: true } } },
      orderBy: [{ gregDate: 'asc' }, { userId: 'asc' }],
    });
    if (!futureDays.length) return [];

    const [overrides, futurePunches] = await Promise.all([
      this.prisma.attendanceOverride.findMany({
        where: { gregDate: { gt: today } },
        select: { userId: true, gregDate: true },
      }),
      // Real punches can't actually be dated in the future, but check
      // defensively rather than assume — bounded to the same range.
      this.prisma.rawAttendanceRecord.findMany({
        where: { userId: { not: null }, punchAt: { gte: tehranMidnightInstant(new Date(today.getTime() + 86400000)) } },
        select: { userId: true, punchAt: true },
      }),
    ]);
    const key = (userId: string | null, gregDate: Date) => `${userId}|${gregDate.getTime()}`;
    const overrideKeys = new Set(overrides.map((o) => key(o.userId, o.gregDate)));
    const punchDayKeys = new Set(futurePunches.map((p) => key(p.userId, workDateOf(p.punchAt))));

    return futureDays.filter((d) => !overrideKeys.has(key(d.userId, d.gregDate)) && !punchDayKeys.has(key(d.userId, d.gregDate)));
  }

  // Deletes exactly the rows findFutureBogusDays() finds. Safe by
  // construction: a future day with no override and no punch has nothing
  // legitimate to record yet, so removing the row just returns it to its
  // natural "not computed" state — the same state any future day is in
  // before anything ever touches it.
  async deleteFutureBogusDays(): Promise<number> {
    const bogus = await this.findFutureBogusDays();
    if (!bogus.length) return 0;
    const result = await this.prisma.attendanceDay.deleteMany({ where: { id: { in: bogus.map((d) => d.id) } } });
    return result.count;
  }

  /**
   * Days whose deciding (newest) override carries an hourly-leave window but whose stored row does not
   * match what the engine computes now — chiefly days approved before the window was kept apart from the
   * punches (migration 20261229090000 moved those windows). Read-only.
   *  - days: before/after of every day applyLeaveWindowDays() would rewrite
   *  - guards: days of guard-duty users, left out (their range-based engine must not be run for this)
   *  - review: an admin later saved the day with the leave window still filled in as check-in/check-out;
   *    whether those are real punches is a human decision
   */
  async previewLeaveWindowDays() {
    const windows = await this.prisma.attendanceOverride.findMany({
      where: { leaveFrom: { not: null }, leaveTo: { not: null } },
      select: { userId: true, gregDate: true },
      distinct: ['userId', 'gregDate'],
    });
    const byUser = new Map<string, Date[]>();
    for (const w of windows) byUser.set(w.userId, [...(byUser.get(w.userId) ?? []), w.gregDate]);
    const users = new Map((await this.prisma.user.findMany({
      where: { id: { in: [...byUser.keys()] } }, select: { id: true, firstName: true, lastName: true },
    })).map((u) => [u.id, `${u.firstName} ${u.lastName}`.trim()]));

    const days: Array<{ userId: string; name: string; gregDate: Date; current: Record<string, any> | null; computed: Record<string, any> }> = [];
    const guards: Array<{ userId: string; name: string; gregDate: Date }> = [];
    const review: Array<{ userId: string; name: string; gregDate: Date; from: Date; to: Date }> = [];
    const ms = (v: any) => (v instanceof Date ? v.getTime() : v ?? null);
    const fields = [...RecomputeService.DIFF_FIELDS, 'firstCheckIn', 'lastCheckOut', 'hourlyLeaveFrom', 'hourlyLeaveTo'];
    for (const [userId, dates] of byUser) {
      dates.sort((a, b) => a.getTime() - b.getTime());
      const name = users.get(userId) ?? '—';
      // Same range check as recomputeDays(): a guard shift anywhere in the range would route every day to the guard engine.
      if (await this.guardCalc.findActiveGuardShiftId(userId, dates[0], dates[dates.length - 1])) {
        guards.push(...dates.map((gregDate) => ({ userId, name, gregDate })));
        continue;
      }
      const overrides = await this.prisma.attendanceOverride.findMany({
        where: { userId, gregDate: { in: dates } }, orderBy: { createdAt: 'desc' },
      });
      for (const gregDate of dates) {
        const own = overrides.filter((o) => o.gregDate.getTime() === gregDate.getTime());
        const last = own[0];
        if (!last.leaveFrom) {
          const win = own.find((o) => o.leaveFrom)!;
          if (!last.requestId && ms(last.newCheckIn) === ms(win.leaveFrom) && ms(last.newCheckOut) === ms(win.leaveTo)) {
            review.push({ userId, name, gregDate, from: win.leaveFrom!, to: win.leaveTo! });
          }
          continue;
        }
        const { current, computed } = await this.calc.previewDay(userId, gregDate);
        if (!computed) continue;
        if (!current || fields.some((f) => ms((current as any)[f]) !== ms((computed as any)[f]))) {
          days.push({ userId, name, gregDate, current, computed });
        }
      }
    }
    days.sort((a, b) => a.name.localeCompare(b.name, 'fa') || a.gregDate.getTime() - b.gregDate.getTime());
    return { days, guards, review };
  }

  // Recompute exactly the days previewLeaveWindowDays() lists. The old rows go to the audit log first.
  async applyLeaveWindowDays(adminId: string) {
    const { days } = await this.previewLeaveWindowDays();
    if (!days.length) return { recomputed: 0, remaining: 0 };
    await this.prisma.auditLog.create({
      data: { adminId, userId: adminId, action: 'ATTENDANCE_LEAVE_WINDOW_RECOMPUTE', details: JSON.parse(JSON.stringify({ before: days.map((d) => d.current ?? { userId: d.userId, gregDate: d.gregDate, missing: true }) })) },
    });
    const recomputed = await this.recomputeDays(days.map((d) => ({ userId: d.userId, gregDate: d.gregDate })));
    return { recomputed, remaining: (await this.previewLeaveWindowDays()).days.length };
  }

  /**
   * Release a card number from any other user that currently holds it, so it
   * can be assigned to a new owner without violating the unique constraint.
   * Detaches their raw punches (set userId=null → re-linked to the new owner)
   * and removes their computed days. Disabled placeholder users (created by
   * provision-cards) are deleted; real users just have the card cleared.
   */
  async freeCard(cardNo: string, exceptUserId?: string): Promise<void> {
    if (!cardNo) return;
    const holders = await this.prisma.user.findMany({
      where: { attendanceCardNo: cardNo, ...(exceptUserId ? { id: { not: exceptUserId } } : {}) },
      select: { id: true, disabled: true },
    });
    for (const b of holders) {
      await this.prisma.attendanceDay.deleteMany({ where: { userId: b.id } });
      await this.prisma.rawAttendanceRecord.updateMany({ where: { userId: b.id }, data: { userId: null } });
      if (b.disabled) {
        await this.prisma.user
          .delete({ where: { id: b.id } })
          .catch(() => this.prisma.user.update({ where: { id: b.id }, data: { attendanceCardNo: null } }));
      } else {
        await this.prisma.user.update({ where: { id: b.id }, data: { attendanceCardNo: null } });
      }
    }
  }

  /**
   * Link + recompute a single user. Called automatically when a card number is
   * assigned/changed in the users panel so attendance appears without a manual
   * "relink" step. Best-effort and idempotent.
   */
  async relinkUser(userId: string): Promise<{ linked: number; recomputed: number }> {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { id: true, attendanceCardNo: true },
    });
    if (!user?.attendanceCardNo) return { linked: 0, recomputed: 0 };

    const r = await this.prisma.rawAttendanceRecord.updateMany({
      where: { cardNo: user.attendanceCardNo, userId: null },
      data: { userId },
    });
    // Recompute EVERY day from the user's first punch to today — this also
    // materializes absent days (workdays with no punch → status ABSENT) so they
    // become visible and resolvable.
    const first = await this.prisma.rawAttendanceRecord.findFirst({
      where: { userId },
      orderBy: { punchAt: 'asc' },
      select: { punchAt: true },
    });
    if (!first) return { linked: r.count, recomputed: 0 };
    const recomputed = await this.recomputeUserRange(userId, workDateOf(first.punchAt), workDateOf(new Date()));
    return { linked: r.count, recomputed };
  }

  // Recompute every calendar day in [from, to] for one user (fills gaps/absences).
  async recomputeUserRange(userId: string, from: Date, to: Date): Promise<number> {
    const pairs: Array<{ userId: string; gregDate: Date }> = [];
    for (let d = new Date(from); d <= to; d = new Date(d.getTime() + 86400000)) {
      pairs.push({ userId, gregDate: new Date(d) });
    }
    return this.recomputeDays(pairs);
  }

  /**
   * Back-link raw punches imported BEFORE a card number was assigned, then
   * recompute. RawAttendanceRecord rows captured while a card was unmapped have
   * userId=null; once an admin sets User.attendanceCardNo this attaches them and
   * builds the AttendanceDay history. Idempotent and safe to re-run.
   */
  async relinkAndRecomputeAll(): Promise<{ linked: number; recomputed: number; users: number }> {
    const users = await this.prisma.user.findMany({
      where: { attendanceCardNo: { not: null } },
      select: { id: true },
    });
    let linked = 0;
    let recomputed = 0;
    // Per-user relink fills EVERY day from the first punch to today (materializing
    // absent days), so the grid stays current up to today — not just punch-days.
    for (const u of users) {
      const r = await this.relinkUser(u.id);
      linked += r.linked;
      recomputed += r.recomputed;
    }
    return { linked, recomputed, users: users.length };
  }

  /**
   * Auto-provision a placeholder user for every device CardNo that has no
   * matching user yet, then link + recompute. Lets attendance for unknown
   * cards appear immediately; the admin renames the users later (the card
   * link, and thus history, is preserved). Placeholder users are disabled
   * (cannot log in) and named "کارت <cardNo>".
   */
  async provisionCardsAndRecompute(): Promise<{
    rawTotal: number; createdUsers: number; linked: number; recomputed: number; users: number;
  }> {
    const rawTotal = await this.prisma.rawAttendanceRecord.count();

    // Distinct card numbers seen in raw data.
    const distinct = await this.prisma.rawAttendanceRecord.findMany({
      distinct: ['cardNo'],
      select: { cardNo: true },
      where: { cardNo: { not: '' } },
    });
    const ignored = new Set((await this.prisma.ignoredAttendanceCard.findMany({ select: { cardNo: true } })).map((c) => c.cardNo));
    const cardNos = distinct.map((d) => d.cardNo).filter((c) => c && !ignored.has(c));

    // Which already map to a user?
    const existing = await this.prisma.user.findMany({
      where: { attendanceCardNo: { in: cardNos } },
      select: { attendanceCardNo: true },
    });
    const have = new Set(existing.map((u) => u.attendanceCardNo));

    let createdUsers = 0;
    for (const card of cardNos) {
      if (have.has(card)) continue;
      try {
        await this.prisma.user.create({
          data: {
            firstName: 'کارت',
            lastName: card,
            attendanceCardNo: card,
            role: 'USER',
            disabled: true, // attendance-only identity; cannot sign in
          },
        });
        createdUsers++;
      } catch {
        // unique race / bad value — skip, never abort the batch
      }
    }

    const relink = await this.relinkAndRecomputeAll();
    return { rawTotal, createdUsers, ...relink };
  }

  // Recompute the users affected by a work-schedule change: those explicitly
  // assigned to it, plus (if it's the default) everyone without a group.
  async recomputeScheduleUsers(scheduleId: string, isDefault: boolean): Promise<number> {
    const assigned = await this.prisma.userAttendanceRule.findMany({
      where: { scheduleId },
      select: { userId: true },
    });
    const ids = new Set(assigned.map((r) => r.userId));
    if (isDefault) {
      // Mapped users with no rule, or a rule that doesn't pin a schedule.
      const defaults = await this.prisma.user.findMany({
        where: {
          attendanceCardNo: { not: null },
          OR: [{ attendanceRule: null }, { attendanceRule: { scheduleId: null } }],
        },
        select: { id: true },
      });
      defaults.forEach((u) => ids.add(u.id));
    }
    let total = 0;
    for (const userId of ids) total += (await this.relinkUser(userId)).recomputed;
    return total;
  }

  // Recompute a set of days for all mapped users (e.g. after a holiday change).
  async recomputeAllUsersForDays(dates: Date[]): Promise<number> {
    const users = await this.prisma.user.findMany({
      where: { attendanceCardNo: { not: null } },
      select: { id: true },
    });
    const pairs: Array<{ userId: string; gregDate: Date }> = [];
    for (const u of users) for (const d of dates) pairs.push({ userId: u.id, gregDate: d });
    return this.recomputeDays(pairs);
  }

  /**
   * After an EarlyExitRule changed (pass the old and the new version) or a person's gender did (pass every rule and
   * that user): redo only the past days those rules reach, only for the people they can apply to.
   */
  async recomputeForEarlyExit(
    rules: Array<{ gender: Gender | null; weekdays: number[]; scheduleIds: string[]; startDate: Date; endDate: Date | null }>,
    userIds?: string[],
  ): Promise<number> {
    const today = workDateOf(new Date()).getTime();
    const users = await this.prisma.user.findMany({
      where: userIds ? { id: { in: userIds }, attendanceCardNo: { not: null } } : { attendanceCardNo: { not: null }, disabled: false },
      select: { id: true, gender: true, attendanceRule: { select: { scheduleId: true } } },
    });
    const fallback = (await this.prisma.workSchedule.findFirst({
      where: { OR: [{ isDefault: true }, { name: 'default' }] }, orderBy: { isDefault: 'desc' }, select: { id: true },
    }))?.id;
    const pairs: Array<{ userId: string; gregDate: Date }> = [];
    for (const r of rules) {
      const days: Date[] = [];
      for (let t = r.startDate.getTime(); t <= Math.min(today, r.endDate?.getTime() ?? today); t += 86_400_000) {
        const d = new Date(t);
        if (!r.weekdays.length || r.weekdays.includes(d.getUTCDay())) days.push(d);
      }
      for (const u of users) {
        // With explicit users the gender itself is what changed, so both the old and the new one must be redone.
        if (!userIds && r.gender && u.gender !== r.gender) continue;
        if (r.scheduleIds.length && !r.scheduleIds.includes(u.attendanceRule?.scheduleId ?? fallback ?? '')) continue;
        for (const gregDate of days) pairs.push({ userId: u.id, gregDate });
      }
    }
    return this.recomputeDays(pairs);
  }

  // Recompute every mapped user for a Jalali month (e.g. after editing the
  // global schedule or adding a holiday). Bounded by mapped-user count.
  async recomputeAllForMonth(jYear: number, jMonth: number): Promise<number> {
    const users = await this.prisma.user.findMany({
      where: { attendanceCardNo: { not: null } },
      select: { id: true },
    });
    let total = 0;
    for (const u of users) {
      total += await this.recomputeUserMonth(u.id, jYear, jMonth);
    }
    return total;
  }
}
