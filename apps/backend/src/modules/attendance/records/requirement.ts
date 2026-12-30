import { dayOfWeek } from '../engine/jalali.util';

// حضور لازم: how much presence was expected on the days that count, and how far the worked time is short of it.
// Derived on read from the stored day plus the current rules, so old days need no recompute.

export interface RequirementDay {
  userId: string;
  gregDate: Date;
  status: string;
  workedMinutes: number;
  overtimeMinutes: number;
  leaveMinutes: number;
  sickLeaveMinutes: number;
  excusedMinutes: number; // permitted early exit: not expected at work for these minutes
  autoConvertedLeave: boolean;
  isHolidayWork: boolean;
}

export interface DayRequirement {
  requiredMinutes: number; // 0 = the day does not count
  shortfallMinutes: number; // required - worked (time paid as overtime never hides a shortfall)
  shortfallLeaveMinutes: number; // the part of the shortfall that leave (approved or automatic) already paid for
  unresolved: boolean; // expected at work, but the day is INCOMPLETE: worked time is not final, so it is not charged
}

export interface RequirementRules {
  rules: Array<{ userId: string; scheduleId: string | null; employeeType: string; fullTimeFrom: Date | null; dailyMinutes: number | null }>;
  schedules: Array<{ id: string; isDefault: boolean; name: string; dailyMinutes: number }>;
  // newest first, like CalcService.applyDayOverride
  overrides: Array<{ scheduleIds: string[]; weekdays: number[]; startDate: Date; endDate: Date; isOff: boolean; dailyMinutes: number | null }>;
}

const NONE: DayRequirement = { requiredMinutes: 0, shortfallMinutes: 0, shortfallLeaveMinutes: 0, unresolved: false };
const EXPECTED = new Set(['PRESENT', 'LATE', 'EARLY_LEAVE', 'ABSENT', 'INCOMPLETE']);

/**
 * Counted days: past working days the person was expected at work. Approved full-day leave, sick leave, mission,
 * remote work, holidays and weekends do not count, nor do hourly staff (or the hourly period before `fullTimeFrom`).
 * An absence the system itself turned into leave still counts: the person was expected and did not come.
 */
export function buildRequirement(r: RequirementRules, today: Date): (d: RequirementDay) => DayRequirement {
  const ruleOf = new Map(r.rules.map((x) => [x.userId, x]));
  const schedOf = new Map(r.schedules.map((x) => [x.id, x]));
  const fallback = r.schedules.find((x) => x.isDefault) ?? r.schedules.find((x) => x.name === 'default');

  return (d) => {
    if (d.gregDate.getTime() >= today.getTime() || d.isHolidayWork) return NONE; // today is not over yet
    if (!EXPECTED.has(d.status) && !(d.status === 'LEAVE' && d.autoConvertedLeave)) return NONE;
    const rule = ruleOf.get(d.userId);
    if (rule?.employeeType === 'HOURLY' || (rule?.fullTimeFrom && d.gregDate < rule.fullTimeFrom)) return NONE;

    const sched = (rule?.scheduleId ? schedOf.get(rule.scheduleId) : undefined) ?? fallback;
    const dow = dayOfWeek(d.gregDate);
    const ov = r.overrides.find((o) => o.startDate <= d.gregDate && o.endDate >= d.gregDate
      && (!o.scheduleIds.length || (!!sched && o.scheduleIds.includes(sched.id)))
      && (!o.weekdays.length || o.weekdays.includes(dow)));
    if (ov?.isOff) return NONE;
    if (d.status === 'INCOMPLETE') return { ...NONE, unresolved: true };

    const requiredMinutes = Math.max(0, (ov?.dailyMinutes ?? rule?.dailyMinutes ?? sched?.dailyMinutes ?? 500) - d.excusedMinutes);
    const shortfallMinutes = Math.max(0, requiredMinutes - Math.max(0, d.workedMinutes - d.overtimeMinutes));
    const shortfallLeaveMinutes = Math.min(shortfallMinutes, d.leaveMinutes + d.sickLeaveMinutes);
    return { requiredMinutes, shortfallMinutes, shortfallLeaveMinutes, unresolved: false };
  };
}

export function sumRequirement(rows: DayRequirement[]) {
  const t = { requiredDays: 0, requiredMinutes: 0, shortfallMinutes: 0, shortfallLeaveMinutes: 0, unresolvedDays: 0 };
  for (const r of rows) {
    if (r.unresolved) t.unresolvedDays++;
    if (r.requiredMinutes > 0) t.requiredDays++;
    t.requiredMinutes += r.requiredMinutes;
    t.shortfallMinutes += r.shortfallMinutes;
    t.shortfallLeaveMinutes += r.shortfallLeaveMinutes;
  }
  return t;
}
