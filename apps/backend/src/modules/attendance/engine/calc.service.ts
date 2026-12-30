import { Injectable } from '@nestjs/common';
import * as moment from 'moment-jalaali';
import { AttendanceStatus, HolidayType } from '@prisma/client';
import { PrismaService } from '../../../prisma/prisma.service';
import {
  dayOfWeek,
  minutesOfDay,
  parseHHmm,
  tehranMidnightInstant,
  toJalaliParts,
  workDateOf,
} from './jalali.util';

// Effective rules for a user on a given day (global default + user override).
export interface EffectiveSchedule {
  scheduleId: string | null;   // resolved work-schedule (group) id, for holiday scoping
  employeeType: 'FULL_TIME' | 'HOURLY';
  startMin: number;
  endMin: number;
  dailyMinutes: number;
  lunchMinutes: number;
  // Window-based: arrival window [checkInStart, checkInEnd], departure window
  // [checkOutStart, checkOutEnd]. Late = arrive after checkInEnd; early-leave =
  // depart before checkOutStart.
  checkInEnd: number;
  checkOutStart: number;
  // Flextime: when enabled, arrival before (flexInStart - graceMinutes) does not
  // count toward worked minutes — it's the employee's own early-arrival time, not
  // extra work. Lateness (checkInEnd) is unaffected — arriving very late is still late.
  flexEnabled: boolean;
  flexInStart: number;
  graceMinutes: number;
  workDays: number[];
  otMinThreshold: number;
  otMaxDaily: number;
  otMaxMonthly: number;
  otRounding: number;
  otAllowed: boolean;
  annualLeaveDays: number;
  sickLeaveDays: number;
  deficitToLeaveEnabled: boolean;
  absentToLeaveEnabled: boolean;
  // Hourly leave granted for a single day beyond this cap forces the whole day
  // to LEAVE and converts any actually-worked time to overtime (see the
  // "Approved hourly leave" block in computeDay()). When disabled, granted
  // leave of any size is always treated as partial (no cap).
  maxDailyLeaveEnabled: boolean;
  maxDailyLeaveMinutes: number;
  // Share (0-100) of a remote-work day's time reported as overtime-equivalent
  // (remoteOvertimeMinutes) — shown on its own, never added to overtimeMinutes.
  remoteOtPercent: number;
  // Group setting: a day with a single punch followed by a day with a single punch is an
  // overnight shift split at midnight (see shiftContext()).
  autoOvernightShift: boolean;
  // Per-user: no arrival/departure window — worked time counts from the real arrival,
  // no lateness / early-leave, overtime only beyond the required daily total.
  noTimeWindow: boolean;
}

// Hardcoded fallback matching the WorkSchedule schema defaults — used when no
// default WorkSchedule row exists yet, so calculations never depend on seeding.
const DEFAULTS: EffectiveSchedule = {
  scheduleId: null,
  employeeType: 'FULL_TIME',
  startMin: 6 * 60 + 30,
  endMin: 17 * 60 + 20,
  dailyMinutes: 500,            // 8:20 required
  lunchMinutes: 0,
  checkInEnd: 9 * 60,           // 09:00
  checkOutStart: 14 * 60 + 50,  // 14:50
  flexEnabled: false,
  flexInStart: 7 * 60 + 30,     // 07:30
  graceMinutes: 0,
  workDays: [6, 0, 1, 2, 3],    // Sat..Wed (Thu/Fri weekend)
  otMinThreshold: 30,
  otMaxDaily: 240,
  otMaxMonthly: 3600,
  otRounding: 15,
  otAllowed: true,
  annualLeaveDays: 26,
  sickLeaveDays: 5,
  deficitToLeaveEnabled: true,
  absentToLeaveEnabled: true,
  maxDailyLeaveEnabled: true,
  maxDailyLeaveMinutes: 210,   // 3:30
  remoteOtPercent: 0,
  autoOvernightShift: false,
  noTimeWindow: false,
};

@Injectable()
export class CalcService {
  constructor(private prisma: PrismaService) {}

  // gregDate (optional) makes the employment type date-aware: a person switched from hourly to
  // full-time keeps HOURLY handling for every day before `fullTimeFrom`.
  async getEffectiveSchedule(userId: string, gregDate?: Date): Promise<EffectiveSchedule> {
    const rule = await this.prisma.userAttendanceRule.findUnique({ where: { userId } });
    // Base schedule = the user's assigned group (rule.scheduleId), else the org default.
    let base = rule?.scheduleId
      ? await this.prisma.workSchedule.findUnique({ where: { id: rule.scheduleId } })
      : null;
    if (!base) {
      base = await this.prisma.workSchedule.findFirst({
        where: { OR: [{ isDefault: true }, { name: 'default' }] },
        orderBy: { isDefault: 'desc' },
      });
    }

    const s: EffectiveSchedule = { ...DEFAULTS };
    if (base) {
      s.scheduleId = base.id;
      s.startMin = parseHHmm(base.checkInStart) ?? s.startMin;
      s.endMin = parseHHmm(base.checkOutEnd) ?? s.endMin;
      s.dailyMinutes = base.dailyMinutes;
      s.lunchMinutes = base.lunchMinutes;
      s.checkInEnd = parseHHmm((base as any).checkInEnd) ?? s.checkInEnd;
      s.checkOutStart = parseHHmm((base as any).checkOutStart) ?? s.checkOutStart;
      s.flexEnabled = base.flexEnabled;
      s.flexInStart = parseHHmm(base.flexInStart) ?? s.flexInStart;
      s.graceMinutes = base.graceMinutes;
      s.workDays = base.workDays?.length ? base.workDays : s.workDays;
      s.otMinThreshold = base.otMinThreshold;
      s.otMaxDaily = base.otMaxDaily;
      s.otMaxMonthly = base.otMaxMonthly;
      s.otRounding = base.otRounding;
      s.annualLeaveDays = base.annualLeaveDays;
      s.sickLeaveDays = base.sickLeaveDays;
      s.deficitToLeaveEnabled = base.deficitToLeaveEnabled;
      s.absentToLeaveEnabled = base.absentToLeaveEnabled;
      s.maxDailyLeaveEnabled = base.maxDailyLeaveEnabled;
      s.maxDailyLeaveMinutes = base.maxDailyLeaveMinutes;
      s.remoteOtPercent = base.remoteOtPercent;
      s.autoOvernightShift = base.autoOvernightShift;
    }
    if (rule) {
      s.employeeType = rule.employeeType as 'FULL_TIME' | 'HOURLY';
      if (gregDate && s.employeeType === 'FULL_TIME' && (rule as any).fullTimeFrom && gregDate < (rule as any).fullTimeFrom) s.employeeType = 'HOURLY';
      if (rule.dailyMinutes != null) s.dailyMinutes = rule.dailyMinutes;
      if ((rule as any).checkInEnd) s.checkInEnd = parseHHmm((rule as any).checkInEnd) ?? s.checkInEnd;
      if ((rule as any).checkOutStart) s.checkOutStart = parseHHmm((rule as any).checkOutStart) ?? s.checkOutStart;
      if ((rule as any).checkOutEnd) s.endMin = parseHHmm((rule as any).checkOutEnd) ?? s.endMin;
      if (rule.flexEnabled != null) s.flexEnabled = rule.flexEnabled;
      if (rule.graceMinutes != null) s.graceMinutes = rule.graceMinutes;
      if (rule.otMaxDaily != null) s.otMaxDaily = rule.otMaxDaily;
      if (rule.otMaxMonthly != null) s.otMaxMonthly = rule.otMaxMonthly;
      s.otAllowed = rule.otAllowed;
      s.noTimeWindow = !!rule.noTimeWindow;
    }
    // Hourly staff: presence only — never accrue overtime or lateness penalties.
    if (s.employeeType === 'HOURLY') s.otAllowed = false;
    return s;
  }

  // Effective rules for a user (or the org default, when no userId matches any
  // real user) in one place — used by the "قوانین کارکرد" info panel so it's
  // always generated from live settings, never hardcoded.
  async getRulesSummary(userId?: string) {
    const sched = await this.getEffectiveSchedule(userId || '');
    let scheduleName = 'پیش‌فرض سازمان';
    if (sched.scheduleId) {
      const row = await this.prisma.workSchedule.findUnique({ where: { id: sched.scheduleId } });
      if (row && !row.isDefault) scheduleName = row.name;
    }
    return { scheduleName, ...sched };
  }

  // Minutes a person has to stay on one day, lunch included; null when no fixed presence is expected
  // (hourly staff, weekend, holiday, remote day). Shown as "time left today" on the phone home screen.
  async presenceTarget(userId: string, gregDate: Date): Promise<number | null> {
    const s = await this.getEffectiveSchedule(userId, gregDate);
    const dow = dayOfWeek(gregDate);
    if (await this.applyDayOverride(s, gregDate, dow)) return null;
    if (s.employeeType === 'HOURLY' || !s.workDays.includes(dow)) return null;
    if (await this.holidayFor(gregDate, s.scheduleId)) return null;
    return Math.max(0, s.dailyMinutes + s.lunchMinutes - await this.earlyExitAllowance(userId, gregDate, dow, s.scheduleId));
  }

  // Holiday lookup for a Gregorian work date (covers ranges + yearly recurring).
  // A holiday applies when it has no group scope (empty scheduleIds = all groups)
  // or its scope includes the user's resolved schedule.
  private async holidayFor(gregDate: Date, scheduleId: string | null): Promise<HolidayType | null> {
    const scope = scheduleId
      ? [{ scheduleIds: { isEmpty: true } }, { scheduleIds: { has: scheduleId } }]
      : [{ scheduleIds: { isEmpty: true } }];
    const fixed = await this.prisma.holiday.findFirst({
      where: { startDate: { lte: gregDate }, endDate: { gte: gregDate }, recurring: false, OR: scope },
    });
    if (fixed) return fixed.type;

    // Recurring holidays only store the START day's (jMonth, jDay) — a multi-day
    // recurring range (e.g. Nowruz 01/01–01/04) must be re-expanded from that
    // anchor + the original span length every year, not matched as a single day.
    const recurring = await this.prisma.holiday.findMany({ where: { recurring: true, OR: scope } });
    if (!recurring.length) return null;
    const { jYear } = toJalaliParts(gregDate);
    for (const h of recurring) {
      if (h.jMonth == null || h.jDay == null) continue;
      const spanDays = Math.round((h.endDate.getTime() - h.startDate.getTime()) / 86400000);
      // Try this Jalali year and its neighbors so a range crossing the Jalali
      // new year (e.g. Esfand 29 → Farvardin 2) still matches correctly.
      for (const yOffset of [0, -1, 1]) {
        const anchor = moment(`${jYear + yOffset}/${h.jMonth}/${h.jDay}`, 'jYYYY/jM/jD');
        if (!anchor.isValid()) continue;
        const start = new Date(Date.UTC(anchor.year(), anchor.month(), anchor.date()));
        const end = new Date(start.getTime() + spanDays * 86400000);
        if (gregDate >= start && gregDate <= end) return h.type;
      }
    }
    return null;
  }

  // Apply a matching ScheduleOverride to the effective schedule for this day.
  // Matches on date range, weekday scope, and group scope. Returns true if the
  // override marks the day as non-working. null fields inherit the base schedule.
  private async applyDayOverride(s: EffectiveSchedule, gregDate: Date, dow: number): Promise<boolean> {
    const groupScope = s.scheduleId
      ? [{ scheduleIds: { isEmpty: true } }, { scheduleIds: { has: s.scheduleId } }]
      : [{ scheduleIds: { isEmpty: true } }];
    const ov = await this.prisma.scheduleOverride.findFirst({
      where: {
        startDate: { lte: gregDate },
        endDate: { gte: gregDate },
        AND: [
          { OR: groupScope },
          { OR: [{ weekdays: { isEmpty: true } }, { weekdays: { has: dow } }] },
        ],
      },
      orderBy: { createdAt: 'desc' },
    });
    if (!ov) return false;
    if (ov.checkInStart)  s.startMin       = parseHHmm(ov.checkInStart)  ?? s.startMin;
    if (ov.checkInEnd)    s.checkInEnd      = parseHHmm(ov.checkInEnd)    ?? s.checkInEnd;
    if (ov.checkOutStart) s.checkOutStart   = parseHHmm(ov.checkOutStart) ?? s.checkOutStart;
    if (ov.checkOutEnd)   s.endMin          = parseHHmm(ov.checkOutEnd)   ?? s.endMin;
    if (ov.dailyMinutes != null) s.dailyMinutes = ov.dailyMinutes;
    if (ov.lunchMinutes != null) s.lunchMinutes = ov.lunchMinutes;
    return ov.isOff;
  }

  // Minutes this person may leave early on this day without it counting as تعجیل or leave (EarlyExitRule).
  // Several matching rules do not add up: the most generous one applies.
  private async earlyExitAllowance(userId: string, gregDate: Date, dow: number, scheduleId: string | null): Promise<number> {
    const rules = await this.prisma.earlyExitRule.findMany({
      where: { active: true, startDate: { lte: gregDate }, OR: [{ endDate: null }, { endDate: { gte: gregDate } }] },
    });
    const here = rules.filter((r) => (!r.weekdays.length || r.weekdays.includes(dow))
      && (!r.scheduleIds.length || (!!scheduleId && r.scheduleIds.includes(scheduleId))));
    if (!here.length) return 0;
    const gender = here.some((r) => r.gender)
      ? (await this.prisma.user.findUnique({ where: { id: userId }, select: { gender: true } }))?.gender ?? null
      : null;
    return Math.max(0, ...here.filter((r) => !r.gender || r.gender === gender).map((r) => r.minutes));
  }

  private overlapMinutes(aStart: number, aEnd: number, bStart: number, bEnd: number): number {
    return Math.max(0, Math.min(aEnd, bEnd) - Math.max(aStart, bStart));
  }

  /**
   * Recompute the AttendanceDay for one user on one Gregorian work date from the
   * raw punches, schedule, holidays, and any manual override. Idempotent: always
   * derives the row fresh and upserts it — EXCEPT a future day with nothing real
   * on record yet (see computeDayValues()), which is left untouched rather than
   * getting a fabricated ABSENT/LEAVE row. Never reads/writes RawAttendanceRecord.
   */
  async computeDay(userId: string, gregDate: Date): Promise<void> {
    const v = await this.computeDayValues(userId, gregDate);
    if (v === null) return;
    await this.prisma.attendanceDay.upsert({
      where: { userId_gregDate: { userId, gregDate } },
      create: { userId, gregDate, ...v },
      update: { ...v, computedAt: new Date() },
    });
  }

  // Read-only preview: computes what computeDay() WOULD write for this day,
  // without touching the database, alongside whatever is currently stored
  // there (if anything) — so a caller can diff before/after and decide
  // whether to actually apply it. Used by the maintenance "preview month"
  // tool so an admin can review a bulk recompute's effect before committing
  // to it (see RecomputeService.previewUserMonth). null `computed` means
  // computeDay() would skip this day entirely (see computeDayValues()).
  async previewDay(userId: string, gregDate: Date) {
    const [current, computed] = await Promise.all([
      this.prisma.attendanceDay.findUnique({ where: { userId_gregDate: { userId, gregDate } } }),
      this.computeDayValues(userId, gregDate),
    ]);
    return { current, computed };
  }

  // The actual calculation, pulled out of computeDay() so it can be reused
  // by previewDay() without writing anything. Returns exactly the fields
  // computeDay()'s upsert needs (everything except userId/gregDate, which
  // the caller already has).
  private async computeDayValues(userId: string, gregDate: Date) {
    // gregDate is a work-date LABEL (Date.UTC of the Tehran calendar day), not the
    // real instant of Tehran midnight — convert before bounding the punch query.
    const dayStart = tehranMidnightInstant(gregDate);
    const dayEnd = new Date(dayStart.getTime() + 24 * 60 * 60 * 1000);

    // Resolve the schedule first — holiday scoping + day-overrides depend on group.
    const sched = await this.getEffectiveSchedule(userId, gregDate);
    const dow = dayOfWeek(gregDate);
    const forcedOff = await this.applyDayOverride(sched, gregDate, dow);
    const earlyExit = await this.earlyExitAllowance(userId, gregDate, dow, sched.scheduleId);
    sched.checkOutStart -= earlyExit;
    const [punches, override, holiday] = await Promise.all([
      this.prisma.rawAttendanceRecord.findMany({
        where: { userId, punchAt: { gte: dayStart, lt: dayEnd } },
        orderBy: { punchAt: 'asc' },
      }),
      this.prisma.attendanceOverride.findFirst({
        where: { userId, gregDate },
        orderBy: { createdAt: 'desc' },
      }),
      this.holidayFor(gregDate, sched.scheduleId),
    ]);

    // A day strictly after today can't have real punches yet — it hasn't
    // happened. If nothing has been decided for it either (no admin/approved
    // request override), there is nothing real to compute: skip entirely
    // rather than falling through to "no punch -> ABSENT" and then, for most
    // schedules, immediately auto-converting that into a full day of LEAVE
    // (absentToLeaveEnabled fires whenever the annual balance allows it —
    // see below). Bulk-recomputing a future month used to silently pre-spend
    // the rest of everyone's leave balance this way, one "day" at a time,
    // for every remaining day in the month. A future day WITH an override
    // (e.g. pre-approved leave) still computes normally below.
    if (gregDate.getTime() > workDateOf(new Date()).getTime() && !override && punches.length === 0) {
      return null;
    }

    const { jYear, jMonth, jDay } = toJalaliParts(gregDate);
    const isWeekend = forcedOff || !sched.workDays.includes(dow);
    // Company-wide remote-work day: no office schedule expectation, so
    // punctuality windows don't apply even to someone who did punch in —
    // showing up isn't required that day, so arrival time isn't "late".
    const isRemoteWorkDay = holiday === HolidayType.REMOTE_WORK;

    // Resolve check-in / check-out, letting an override replace either side.
    let firstIn: Date | null = punches.length ? punches[0].punchAt : null;
    let lastOut: Date | null = punches.length > 1 ? punches[punches.length - 1].punchAt : null;

    // Overnight shift (روز شیفت): a continuation day starts at 00:00 and its punches are the
    // shift's exit; a carry-out day is closed at 24:00. Overrides still win either side below.
    const shift = await this.shiftContext(userId, gregDate, sched);
    if (shift.continuation) {
      firstIn = dayStart;
      lastOut = punches.length ? punches[punches.length - 1].punchAt : null;
    } else if (shift.carryOut) {
      lastOut = dayEnd;
    }

    if (override?.clearCheckIn) firstIn = null;
    else if (override?.newCheckIn) firstIn = override.newCheckIn;
    if (override?.clearCheckOut) lastOut = null;
    else if (override?.newCheckOut) lastOut = override.newCheckOut;
    // An override that sets only the check-in turns a lone later raw punch into the check-out.
    if (override?.newCheckIn && !override.newCheckOut && !override.clearCheckOut && !lastOut && punches.length === 1
      && punches[0].punchAt.getTime() > override.newCheckIn.getTime()) {
      lastOut = punches[0].punchAt;
    }

    let workedMinutes = 0;
    let overtimeMinutes = 0;
    let holidayOvertimeMinutes = 0;
    let delayMinutes = 0;
    let earlyLeaveMinutes = 0;
    let nightMinutes = 0;
    let leaveMinutes = 0;
    let sickLeaveMinutes = 0;
    let forceLeaveFull = false;
    let forceLeaveFullSick = false; // which pool forceLeaveFull draws from — annual (LEAVE) or sick (SICK_LEAVE)
    let status: AttendanceStatus;

    const hasPunch = firstIn != null;
    const bothPunches = firstIn != null && lastOut != null;
    // More than 2 raw punches (e.g. leaving for a mission/hourly-leave and coming
    // back) means first/last alone can't be trusted to represent the day — flag it
    // for manual resolution instead of silently over/under-counting the gap. Once
    // an admin/employee has pinned BOTH sides via an override, stop flagging: the
    // raw punch count never changes, so without this the day would revert to
    // INCOMPLETE on every recompute even after being resolved.
    const pinnedByOverride = !!override
      && (!!override.newCheckIn || override.clearCheckIn)
      && (!!override.newCheckOut || override.clearCheckOut);
    // Approved hourly-leave window (minutes of day). Time inside it is leave, never worked time or lateness.
    const leaveWin = this.leaveWindow(override);
    // Going out and coming back for that leave gives extra punches in the middle of the day: when all of
    // them sit around the window (30 min tolerance) they are explained by it, so the day is not ambiguous.
    const midPunches = punches.slice(1, -1).map((p) => minutesOfDay(p.punchAt));
    const explainedByLeave = !!leaveWin && !shift.continuation
      && midPunches.every((m) => m >= leaveWin.from - 30 && m <= leaveWin.to + 30);
    // On a continuation day the virtual 00:00 start counts as one of the punches.
    const ambiguousPunches = (punches.length + (shift.continuation ? 1 : 0)) > 2 && !pinnedByOverride && !explainedByLeave;

    if (bothPunches) {
      const inMin = minutesOfDay(firstIn!);
      let outMin = minutesOfDay(lastOut!);
      if (outMin < inMin) outMin += 24 * 60; // crossed midnight (night shift)

      // Arrival before the group's check-in window (startMin) is the employee's
      // own early time, not extra work — never counted toward worked/night
      // minutes or overtime. Flextime pushes that floor later still (to
      // flexInStart - grace) when enabled. Lateness stays based on the raw
      // arrival time (below), so arriving very late is still late either way.
      const earlyArrivalFloor = sched.flexEnabled
        ? Math.max(sched.startMin, sched.flexInStart - sched.graceMinutes)
        : sched.startMin;
      // No-time-window users count from their real arrival; everyone else is floored.
      const effectiveInMin = sched.noTimeWindow ? inMin : Math.max(inMin, earlyArrivalFloor);
      // Continuation of last night's shift (started at 00:00): time before the work window
      // opens is overtime of its own; the requirement starts at the window.
      const continuation = shift.continuation && inMin <= 5;
      const preStart = continuation ? Math.max(0, Math.min(outMin, earlyArrivalFloor) - inMin) : 0;
      const postStart = continuation
        ? Math.max(0, outMin - earlyArrivalFloor - (outMin > earlyArrivalFloor ? sched.lunchMinutes : 0))
        : 0;

      workedMinutes = continuation
        ? preStart + postStart
        : Math.max(0, outMin - effectiveInMin - sched.lunchMinutes);
      if (leaveWin && !continuation) {
        // The leave gap inside the presence span is not work. With a real out/in pair the actual
        // absence counts too, so coming back later than the approved window shows up as a deficit.
        const pair = explainedByLeave && midPunches.length === 2;
        const gapFrom = pair ? Math.min(leaveWin.from, midPunches[0]) : leaveWin.from;
        const gapTo = pair ? Math.max(leaveWin.to, midPunches[1]) : leaveWin.to;
        workedMinutes = Math.max(0, workedMinutes - this.overlapMinutes(effectiveInMin, outMin, gapFrom, gapTo));
      }

      // Window-based: late if arriving after the check-in window ends; early
      // leave if departing before the check-out window starts. A continuation
      // day's 00:00 "arrival" is never late; no-window users have neither.
      delayMinutes = continuation || sched.noTimeWindow ? 0 : Math.max(0, inMin - sched.checkInEnd);
      earlyLeaveMinutes = sched.noTimeWindow ? 0 : Math.max(0, sched.checkOutStart - outMin);
      // Late arrival / early departure covered by the leave window is already charged as leave.
      if (leaveWin) {
        if (delayMinutes > 0) delayMinutes -= this.overlapMinutes(sched.checkInEnd, inMin, leaveWin.from, leaveWin.to);
        if (earlyLeaveMinutes > 0) earlyLeaveMinutes -= this.overlapMinutes(outMin, sched.checkOutStart, leaveWin.from, leaveWin.to);
      }

      // Overtime is the GREATER of two measures, so it works whether a schedule is
      // configured around a fixed end-time or a required duration:
      //   (a) time worked past the defined end-of-shift (checkOutEnd). Leaving late
      //       earns overtime regardless of arrival time — e.g. checkOutEnd 17:50,
      //       leaving 18:32 ⇒ 42m, even if the person clocked in late.
      //   (b) net minutes beyond the required daily total. A late arrival is covered
      //       separately by leave, so it is added back and never reduces overtime —
      //       e.g. required 420, present 563 ⇒ 143m.
      const otPastEnd = sched.noTimeWindow ? -Infinity : outMin - sched.endMin;
      const otBeyondRequired = workedMinutes + delayMinutes - sched.dailyMinutes;
      const extra = continuation
        ? preStart + Math.max(0, otPastEnd, postStart - sched.dailyMinutes)
        : Math.max(otPastEnd, otBeyondRequired);
      if (sched.otAllowed && extra >= sched.otMinThreshold) {
        const rounded = sched.otRounding > 0
          ? Math.floor(extra / sched.otRounding) * sched.otRounding : extra;
        // otMaxDaily === 0 means "no daily cap" (unlimited), matching otMaxMonthly.
        overtimeMinutes = sched.otMaxDaily > 0 ? Math.min(rounded, sched.otMaxDaily) : rounded;
      }

      // Night minutes = overlap with 22:00–06:00 (next day window 22:00–30:00)
      const nightFrom = continuation ? inMin : effectiveInMin; // a shift continuation was present from 00:00
      nightMinutes =
        this.overlapMinutes(nightFrom, outMin, 22 * 60, 30 * 60) +
        this.overlapMinutes(nightFrom, outMin, 0, 6 * 60);
    }

    // Hourly staff: only presence matters — drop lateness/early-leave.
    if (sched.employeeType === 'HOURLY') {
      delayMinutes = 0;
      earlyLeaveMinutes = 0;
    }
    if (isRemoteWorkDay) {
      delayMinutes = 0;
      earlyLeaveMinutes = 0;
    }

    // ── Approved hourly leave ──────────────────────────────────────────
    // Above the group's maxDailyLeaveMinutes cap (default 3:30) ⇒ the whole
    // day is leave and any present time becomes overtime. At/below the cap
    // ⇒ partial leave that counts toward the required hours (so it can
    // produce overtime and excuses the shortfall). When the cap is disabled
    // for the group, granted leave is always treated as partial.
    // isSickLeave routes the minutes to sickLeaveMinutes (a separate balance
    // pool, see WorkSchedule.sickLeaveDays) instead of the annual leaveMinutes
    // — the requirement-offsetting math is identical either way.
    const grantedLeave = override?.leaveMinutes ?? 0;
    const grantedLeaveIsSick = !!override?.isSickLeave;
    if (grantedLeave > 0) {
      if (sched.maxDailyLeaveEnabled && grantedLeave > sched.maxDailyLeaveMinutes) {
        forceLeaveFull = true;
        forceLeaveFullSick = grantedLeaveIsSick;
        if (grantedLeaveIsSick) sickLeaveMinutes = sched.dailyMinutes;
        else leaveMinutes = sched.dailyMinutes;
        delayMinutes = 0;
        earlyLeaveMinutes = 0;
        overtimeMinutes = workedMinutes; // present hours → overtime
      } else {
        if (grantedLeaveIsSick) sickLeaveMinutes = grantedLeave;
        else leaveMinutes = grantedLeave;
        const extra = workedMinutes + delayMinutes + grantedLeave - sched.dailyMinutes;
        if (sched.otAllowed && extra >= sched.otMinThreshold) {
          const rounded = sched.otRounding > 0 ? Math.floor(extra / sched.otRounding) * sched.otRounding : extra;
          overtimeMinutes = Math.max(overtimeMinutes, sched.otMaxDaily > 0 ? Math.min(rounded, sched.otMaxDaily) : rounded);
        }
      }
    }

    // Monthly overtime cap: clamp so the month's running OT total does not exceed
    // otMaxMonthly. Only EARLIER days in the month count toward "used" so the cap
    // accrues ascending and a single-day recompute stays stable (a later day's OT
    // must never retroactively zero out an earlier day).
    if (overtimeMinutes > 0 && sched.otMaxMonthly > 0) {
      const prior = await this.prisma.attendanceDay.aggregate({
        where: { userId, jYear, jMonth, gregDate: { lt: gregDate } },
        _sum: { overtimeMinutes: true },
      });
      const used = prior._sum.overtimeMinutes ?? 0;
      overtimeMinutes = Math.max(0, Math.min(overtimeMinutes, sched.otMaxMonthly - used));
    }

    // ── Status precedence ──────────────────────────────────────────────
    // A company remote-work day is deliberately NOT "holiday work": people
    // are expected to work (just without a punch we can see), so it must not
    // dump worked time into holidayOvertimeMinutes at the 2x multiplier, and
    // must not trigger deficit/absence — we simply have no visibility into
    // hours worked remotely. Someone who also came in (both punches) is still
    // on a remote-work day: the day stays REMOTE_WORK and their present hours
    // count as remote time (see remoteMinutes below). A lone check-in still
    // falls through to INCOMPLETE until the day is complete.
    const holidayWork = (!!holiday && !isRemoteWorkDay) || isWeekend;
    if (override?.forceStatus) {
      status = override.forceStatus;
    } else if (forceLeaveFull) {
      status = forceLeaveFullSick ? AttendanceStatus.SICK_LEAVE : AttendanceStatus.LEAVE;
    } else if (isRemoteWorkDay && (!hasPunch || bothPunches)) {
      status = AttendanceStatus.REMOTE_WORK;
    } else if (holiday && !isRemoteWorkDay) {
      status = holiday === HolidayType.COMPANY ? AttendanceStatus.COMPANY_HOLIDAY : AttendanceStatus.HOLIDAY;
    } else if (isWeekend) {
      status = AttendanceStatus.WEEKEND;
    } else if (!hasPunch) {
      status = AttendanceStatus.ABSENT;
    } else if (!bothPunches || ambiguousPunches) {
      status = AttendanceStatus.INCOMPLETE;
    } else if (delayMinutes > 0) {
      status = AttendanceStatus.LATE;
    } else if (earlyLeaveMinutes > 0) {
      status = AttendanceStatus.EARLY_LEAVE;
    } else {
      status = AttendanceStatus.PRESENT;
    }

    // On a holiday/weekend, punches count as holiday work.
    // All worked time goes to holidayOvertimeMinutes (separate from regular OT
    // because payment multipliers differ: e.g. regular OT × 1.4, holiday × 2.0).
    const isHolidayWork = holidayWork && bothPunches;
    if (holidayWork) {
      delayMinutes = 0;
      earlyLeaveMinutes = 0;
      if (isHolidayWork) {
        holidayOvertimeMinutes = workedMinutes;
        overtimeMinutes = 0; // reset — regular OT doesn't apply on holidays
      }
    }

    // Net deficit: hours short of required. Zero for HOURLY staff, holidays, weekends,
    // remote-work days (no visibility into hours worked off-site), ambiguous multi-punch
    // days (the firstIn→lastOut span can't be trusted to represent the day — see
    // ambiguousPunches above; charging a deficit, and possibly auto-converting it to
    // leave, before a human has classified the day as leave/mission would silently
    // spend real annual-leave balance on what might have been a work mission), days
    // already resolved to a full-day LEAVE/MISSION/REMOTE_WORK status (whether by an
    // admin/approved-request override, or forceLeaveFull above — the day is fully
    // accounted for either way, so charging a leftover deficit on top is a
    // double-count; forceLeaveFull already zeroes out via leaveMinutes=dailyMinutes,
    // but a plain forceStatus override does NOT separately populate leaveMinutes, so
    // this needs its own explicit check), and days still in progress (punched in but
    // not yet out — workedMinutes is not final, so nothing must be finalized as
    // deficit until check-out is recorded).
    // Formula: max(0, required - worked - approved_leave). Handles late, early, short, absent.
    // Minutes already paid out as overtime are excluded from "worked" here — otherwise
    // staying late would silently cancel out a late arrival (same minutes counted both
    // as paid overtime AND as covering the daily requirement), hiding real lateness.
    const dayFullyAccountedFor = status === AttendanceStatus.LEAVE
      || status === AttendanceStatus.SICK_LEAVE
      || status === AttendanceStatus.MISSION
      || status === AttendanceStatus.REMOTE_WORK;
    const workedTowardRequirement = Math.max(0, workedMinutes - overtimeMinutes);
    let deficitMinutes = (!holidayWork && !isRemoteWorkDay && !ambiguousPunches && !dayFullyAccountedFor && sched.employeeType === 'FULL_TIME' && (bothPunches || !hasPunch))
      ? Math.max(0, sched.dailyMinutes - workedTowardRequirement - leaveMinutes - sickLeaveMinutes)
      : 0;

    // Permitted early exit (EarlyExitRule): forgive up to that many minutes of the shortfall, but never the part a
    // late arrival caused. Staying the full day earns nothing extra: the daily requirement itself is unchanged.
    const excusedMinutes = earlyExit > 0 && bothPunches ? Math.min(earlyExit, Math.max(0, deficitMinutes - delayMinutes)) : 0;
    deficitMinutes -= excusedMinutes;

    // ── Automatic leave conversion ───────────────────────────────────────
    // Runs only for FULL_TIME staff on working days, and only when no human
    // has already decided the day's outcome (forceStatus / granted leave >3h).
    // Two rules, both gated by WorkSchedule toggles and the user's remaining
    // annual balance (computed from PRIOR days only, same ascending-stability
    // rule as the monthly OT cap above — a later day must never change an
    // earlier day's numbers on recompute):
    //   1) ABSENT → LEAVE, if a full day's balance remains.
    //   2) Deficit → leave, exactly the shortfall amount (never inflated to a
    //      full day just because a monthly hourly-conversion budget ran out —
    //      a 10-minute deficit must never cost a full day of annual leave).
    let autoConvertedLeave = false;
    if (sched.employeeType === 'FULL_TIME' && !holidayWork && !isRemoteWorkDay && !override?.forceStatus && !forceLeaveFull) {
      if (status === AttendanceStatus.ABSENT && sched.absentToLeaveEnabled) {
        const remaining = await this.remainingLeaveMinutesBefore(userId, jYear, gregDate, sched);
        if (remaining >= sched.dailyMinutes) {
          status = AttendanceStatus.LEAVE;
          leaveMinutes = sched.dailyMinutes;
          deficitMinutes = 0;
          autoConvertedLeave = true;
        }
      } else if (deficitMinutes > 0 && sched.deficitToLeaveEnabled) {
        const remaining = await this.remainingLeaveMinutesBefore(userId, jYear, gregDate, sched);
        const hourlyConvert = Math.min(deficitMinutes, remaining);
        const dayLeave = leaveMinutes + sickLeaveMinutes + hourlyConvert;
        if (sched.maxDailyLeaveEnabled && dayLeave > sched.maxDailyLeaveMinutes && bothPunches
          && remaining + leaveMinutes >= sched.dailyMinutes) {
          // The group's daily leave cap applies to automatic leave too: more than the cap
          // (granted + auto-converted) in one day ⇒ the whole day is LEAVE and every present
          // minute becomes overtime — same outcome as granted leave above the cap.
          status = AttendanceStatus.LEAVE;
          leaveMinutes = sched.dailyMinutes;
          sickLeaveMinutes = 0;
          deficitMinutes = 0;
          delayMinutes = 0;
          earlyLeaveMinutes = 0;
          overtimeMinutes = sched.otAllowed ? workedMinutes : 0;
          if (overtimeMinutes > 0 && sched.otMaxMonthly > 0) {
            const prior = await this.prisma.attendanceDay.aggregate({
              where: { userId, jYear, jMonth, gregDate: { lt: gregDate } },
              _sum: { overtimeMinutes: true },
            });
            overtimeMinutes = Math.max(0, Math.min(overtimeMinutes, sched.otMaxMonthly - (prior._sum.overtimeMinutes ?? 0)));
          }
          autoConvertedLeave = true;
        } else if (hourlyConvert > 0) {
          leaveMinutes += hourlyConvert;
          deficitMinutes -= hourlyConvert;
          autoConvertedLeave = true;
        }
      }
    }

    // Remote work (دورکاری): an approved REMOTE_WORK request or a company
    // remote-work day. Remote time is counted only when the person also came in
    // (both punches) and equals their present hours; a remote day without punches
    // stays REMOTE_WORK (not absent) but carries no remote time. Because those hours are remote time, they
    // don't also earn regular overtime: the overtime-equivalent comes only from
    // remoteOtPercent, reported separately and never added to overtimeMinutes
    // (nor counted against the monthly OT cap).
    const isRemoteStatus = status === AttendanceStatus.REMOTE_WORK;
    // Remote time (and its OT share) counts only on remote days the person actually came in.
    const remoteMinutes = isRemoteStatus && bothPunches ? workedMinutes : 0;
    if (isRemoteStatus && bothPunches) overtimeMinutes = 0;
    // Punctuality windows don't apply to remote work, and stray lateness here would
    // otherwise be charged against the leave balance as tardy minutes.
    if (isRemoteStatus) { delayMinutes = 0; earlyLeaveMinutes = 0; }
    const remoteOvertimeMinutes = Math.round(remoteMinutes * Math.min(100, Math.max(0, sched.remoteOtPercent)) / 100);

    // Hourly leave window (from an approved hourly request): shown on the day, never used as punches.
    const hourlyLeaveFrom = grantedLeave > 0 ? override?.leaveFrom ?? null : null;
    const hourlyLeaveTo = grantedLeave > 0 ? override?.leaveTo ?? null : null;

    return {
      jYear, jMonth, jDay,
      hourlyLeaveFrom, hourlyLeaveTo,
      firstCheckIn: firstIn, lastCheckOut: lastOut, remoteMinutes, remoteOvertimeMinutes,
      workedMinutes, overtimeMinutes, holidayOvertimeMinutes,
      delayMinutes, earlyLeaveMinutes, deficitMinutes, excusedMinutes, nightMinutes, leaveMinutes, sickLeaveMinutes,
      autoConvertedLeave, status, isHolidayWork, hasOverride: !!override,
    };
  }

  // Approved hourly-leave window of an override as minutes of the Tehran day; null when there is none.
  private leaveWindow(o: { leaveMinutes: number | null; leaveFrom: Date | null; leaveTo: Date | null } | null) {
    if (!o?.leaveMinutes || !o.leaveFrom || !o.leaveTo) return null;
    const from = minutesOfDay(o.leaveFrom), to = minutesOfDay(o.leaveTo);
    return to > from ? { from, to } : null;
  }

  /**
   * Overnight-shift context for one day. Looks at D-2..D+1 because whether today's single
   * punch is a shift's exit depends on whether yesterday carried over, which in turn
   * depends on the day before:
   *   carry(x)  = x has exactly one raw punch, no override check-out, the next day has a
   *               punch, and x is a marked shift day — or the group auto-detects and the
   *               next day also has exactly one punch ("two days, two records").
   *   cont(x)   = carry(x-1), or the old manual workaround (yesterday's override check-out
   *               >= 23:55 and today's override check-in <= 00:05) on a shift day / auto group.
   *   carry(x) only when !cont(x) — a continuation day's lone punch is an exit, not an entry.
   */
  private async shiftContext(userId: string, gregDate: Date, sched: EffectiveSchedule): Promise<{ carryOut: boolean; continuation: boolean }> {
    const DAY = 24 * 60 * 60 * 1000;
    const days = [-2, -1, 0, 1].map((k) => new Date(gregDate.getTime() + k * DAY));
    const marks = await this.prisma.attendanceShiftDay.findMany({ where: { userId, gregDate: { gte: days[0], lte: days[3] } }, select: { gregDate: true } });
    if (!marks.length && !sched.autoOvernightShift) return { carryOut: false, continuation: false };
    const from = tehranMidnightInstant(days[0]);
    const to = new Date(tehranMidnightInstant(days[3]).getTime() + DAY);
    const [raw, overrides] = await Promise.all([
      this.prisma.rawAttendanceRecord.findMany({ where: { userId, punchAt: { gte: from, lt: to } }, select: { punchAt: true } }),
      this.prisma.attendanceOverride.findMany({ where: { userId, gregDate: { gte: days[0], lte: days[3] } }, orderBy: { createdAt: 'desc' } }),
    ]);
    const count = new Map<number, number>();
    for (const r of raw) { const k = workDateOf(r.punchAt).getTime(); count.set(k, (count.get(k) ?? 0) + 1); }
    const ov = new Map<number, (typeof overrides)[number]>();
    for (const o of overrides) if (!ov.has(o.gregDate.getTime())) ov.set(o.gregDate.getTime(), o); // latest wins
    const marked = new Set(marks.map((m) => m.gregDate.getTime()));
    const t = (i: number) => days[i].getTime();
    // An override check-out typed as midnight — 23:55..23:59, or 00:00..00:05 of the same date
    // (people enter "00:00" meaning the end of the day) — closes the day at 24:00, i.e. the
    // work carried on into tomorrow.
    const midnightOut = (o?: (typeof overrides)[number]) => {
      if (!o?.newCheckOut) return false;
      const m = minutesOfDay(o.newCheckOut);
      return m >= 23 * 60 + 55 || m <= 5;
    };
    const cond = (i: number) => {
      const o = ov.get(t(i));
      const next = count.get(t(i + 1)) ?? 0;
      const nextOv = ov.get(t(i + 1));
      // Admin closed the day at midnight on a shift day / auto group, and the next day's only punch
      // is the exit (or its check-in was entered as 00:00) → the next day continues this shift.
      // A next day with its own entry + exit is a fresh day, not a continuation.
      const nextStartsAtMidnight = !!nextOv?.newCheckIn && minutesOfDay(nextOv.newCheckIn) <= 5;
      if (midnightOut(o) && (next === 1 || nextStartsAtMidnight) && (marked.has(t(i)) || sched.autoOvernightShift)) return true;
      if ((count.get(t(i)) ?? 0) !== 1 || o?.newCheckOut || o?.clearCheckOut) return false;
      return next >= 1 && (marked.has(t(i)) || (sched.autoOvernightShift && next === 1));
    };
    const manualCont = (i: number) => {
      const o = ov.get(t(i)), p = ov.get(t(i - 1));
      return !!o?.newCheckIn && minutesOfDay(o.newCheckIn) <= 5
        && midnightOut(p)
        && (marked.has(t(i - 1)) || sched.autoOvernightShift);
    };
    const carry0 = cond(0);                                             // D-2 (its own past ignored)
    const cont1 = carry0 || manualCont(1), carry1 = !cont1 && cond(1);  // D-1
    const cont2 = carry1 || manualCont(2), carry2 = !cont2 && cond(2);  // D
    return { carryOut: carry2, continuation: cont2 };
  }

  // Remaining annual leave balance in minutes, counting only days strictly
  // before `gregDate` — mirrors RecordsService.leaveBalance()'s formula
  // exactly so the two never disagree, and keeps a full-year recompute stable
  // in ascending date order (a later day can never retroactively change an
  // earlier day's conversion decision).
  private async remainingLeaveMinutesBefore(
    userId: string,
    jYear: number,
    gregDate: Date,
    sched: EffectiveSchedule,
  ): Promise<number> {
    const dailyReq = sched.dailyMinutes;
    const entitlementMin = sched.annualLeaveDays * dailyReq;
    const [fullDays, absentDays, tardyAgg, hourlyAgg] = await Promise.all([
      this.prisma.attendanceDay.count({
        where: { userId, jYear, gregDate: { lt: gregDate }, status: AttendanceStatus.LEAVE },
      }),
      this.prisma.attendanceDay.count({
        where: { userId, jYear, gregDate: { lt: gregDate }, status: AttendanceStatus.ABSENT },
      }),
      this.prisma.attendanceDay.aggregate({
        where: { userId, jYear, gregDate: { lt: gregDate }, autoConvertedLeave: false },
        _sum: { delayMinutes: true, earlyLeaveMinutes: true },
      }),
      this.prisma.attendanceDay.aggregate({
        where: { userId, jYear, gregDate: { lt: gregDate }, status: { not: AttendanceStatus.LEAVE } },
        _sum: { leaveMinutes: true },
      }),
    ]);
    const tardyMinutes = (tardyAgg._sum.delayMinutes ?? 0) + (tardyAgg._sum.earlyLeaveMinutes ?? 0);
    const hourlyLeaveMinutes = hourlyAgg._sum.leaveMinutes ?? 0;
    const usedMin = fullDays * dailyReq + absentDays * dailyReq + hourlyLeaveMinutes + tardyMinutes;
    return Math.max(0, entitlementMin - usedMin);
  }
}

// Re-export so the sync service can group raw punches into work dates.
export { workDateOf };
