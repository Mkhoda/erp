import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import * as moment from 'moment-jalaali';
import { Gender } from '@prisma/client';
import { PrismaService } from '../../../prisma/prisma.service';
import { RecomputeService } from '../engine/recompute.service';

// Accept a Jalali ("1404/01/13") or Gregorian ("2025-04-02") date → UTC-midnight.
function parseFlexDate(s: string): Date {
  const m = String(s || '').trim().match(/^(\d{4})[\/\-](\d{1,2})[\/\-](\d{1,2})$/);
  if (m && +m[1] >= 1300 && +m[1] <= 1700) {
    const g = moment(`${m[1]}/${m[2]}/${m[3]}`, 'jYYYY/jM/jD');
    if (g.isValid()) return new Date(Date.UTC(g.year(), g.month(), g.date()));
  }
  const d = new Date(s);
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
}

// Manages work schedules (the org default + named groups like "امریه") and
// per-user overrides. Any change triggers a recompute of affected users.
@Injectable()
export class SchedulesService {
  constructor(
    private prisma: PrismaService,
    private recompute: RecomputeService,
  ) {}

  private readonly STR = ['startTime', 'endTime', 'flexInStart', 'flexInEnd', 'checkInStart', 'checkInEnd', 'checkOutStart', 'checkOutEnd'];
  private readonly INT = [
    'dailyMinutes', 'weeklyMinutes', 'lunchMinutes', 'graceMinutes',
    'otMinThreshold', 'otMaxDaily', 'otMaxMonthly', 'otRounding', 'annualLeaveDays', 'sickLeaveDays',
    'maxDailyLeaveMinutes', 'remoteOtPercent', 'leaveNoticeDays', 'leaveNoticePenaltyPerDay', 'leaveNoticePenaltyMax', 'autoLeaveRequestDeadlineDays',
  ];

  private mapFields(dto: any) {
    const data: any = {};
    for (const k of this.STR) if (k in dto) data[k] = dto[k] || null;
    for (const k of this.INT) if (k in dto && dto[k] != null && dto[k] !== '') data[k] = Math.round(+dto[k]);
    // Sick-request deadline (days after the sick day); blank = no deadline.
    if ('sickRequestDeadlineDays' in dto) data.sickRequestDeadlineDays = dto.sickRequestDeadlineDays == null || dto.sickRequestDeadlineDays === '' ? null : Math.max(0, Math.round(+dto.sickRequestDeadlineDays));
    if ('leaveNoticeEnabled' in dto) data.leaveNoticeEnabled = !!dto.leaveNoticeEnabled;
    if ('autoLeaveNeedsRequest' in dto) data.autoLeaveNeedsRequest = !!dto.autoLeaveNeedsRequest;
    if ('flexEnabled' in dto) data.flexEnabled = !!dto.flexEnabled;
    if ('deficitToLeaveEnabled' in dto) data.deficitToLeaveEnabled = !!dto.deficitToLeaveEnabled;
    if ('absentToLeaveEnabled' in dto) data.absentToLeaveEnabled = !!dto.absentToLeaveEnabled;
    if ('maxDailyLeaveEnabled' in dto) data.maxDailyLeaveEnabled = !!dto.maxDailyLeaveEnabled;
    if ('autoOvernightShift' in dto) data.autoOvernightShift = !!dto.autoOvernightShift;
    if (Array.isArray(dto.workDays)) data.workDays = dto.workDays.map((d: any) => +d).filter((d: number) => d >= 0 && d <= 6);
    return data;
  }

  // The single default schedule — created on first access from schema defaults.
  async getDefault() {
    let s = await this.prisma.workSchedule.findFirst({
      where: { OR: [{ isDefault: true }, { name: 'default' }] },
      orderBy: { isDefault: 'desc' },
    });
    if (!s) s = await this.prisma.workSchedule.create({ data: { name: 'default', isDefault: true } });
    return s;
  }

  // All schedules (groups), default first, each with its assigned-user count.
  async list() {
    await this.getDefault(); // ensure default exists
    const rows = await this.prisma.workSchedule.findMany({
      orderBy: [{ isDefault: 'desc' }, { name: 'asc' }],
      include: { _count: { select: { userRules: true } } },
    });
    return rows.map((r) => ({ ...r, userCount: r._count.userRules }));
  }

  async create(dto: any) {
    if (!dto.name || !String(dto.name).trim()) throw new BadRequestException('نام گروه الزامی است');
    return this.prisma.workSchedule.create({
      data: { name: String(dto.name).trim(), isDefault: false, ...this.mapFields(dto) },
    });
  }

  async update(id: string, dto: any) {
    const existing = await this.prisma.workSchedule.findUnique({ where: { id } });
    if (!existing) throw new NotFoundException('برنامه کاری یافت نشد');
    const data = this.mapFields(dto);
    // Allow renaming non-default schedules.
    if (!existing.isDefault && dto.name && String(dto.name).trim()) data.name = String(dto.name).trim();
    const updated = await this.prisma.workSchedule.update({ where: { id }, data });
    // Recompute only the users on this schedule (background).
    this.recompute.recomputeScheduleUsers(id, existing.isDefault).catch(() => undefined);
    return updated;
  }

  async remove(id: string) {
    const existing = await this.prisma.workSchedule.findUnique({ where: { id } });
    if (!existing) throw new NotFoundException('برنامه کاری یافت نشد');
    if (existing.isDefault) throw new BadRequestException('برنامه پیش‌فرض قابل حذف نیست');
    // Detach users (they fall back to the default), then delete.
    await this.prisma.userAttendanceRule.updateMany({ where: { scheduleId: id }, data: { scheduleId: null } });
    await this.prisma.workSchedule.delete({ where: { id } });
    this.recompute.recomputeScheduleUsers(id, false).catch(() => undefined);
    return { ok: true };
  }

  // Back-compat single-default endpoints.
  updateDefault(dto: any) {
    return this.getDefault().then((s) => this.update(s.id, dto));
  }

  // ── Schedule day-overrides (per group / weekday / date range) ──────────
  listOverrides() {
    return this.prisma.scheduleOverride.findMany({ orderBy: { startDate: 'desc' } });
  }

  private overrideData(dto: any) {
    const num = (v: any) => (v == null || v === '' ? null : Math.round(+v));
    const str = (v: any) => (v == null || v === '' ? null : String(v));
    return {
      title: str(dto.title),
      scheduleIds: Array.isArray(dto.scheduleIds) ? dto.scheduleIds.filter(Boolean) : [],
      weekdays: Array.isArray(dto.weekdays) ? dto.weekdays.map((d: any) => +d).filter((d: number) => d >= 0 && d <= 6) : [],
      isOff: !!dto.isOff,
      checkInStart: str(dto.checkInStart),
      checkInEnd: str(dto.checkInEnd),
      checkOutStart: str(dto.checkOutStart),
      checkOutEnd: str(dto.checkOutEnd),
      dailyMinutes: num(dto.dailyMinutes),
      lunchMinutes: num(dto.lunchMinutes),
    };
  }

  // Days inside [start,end] whose weekday matches (empty weekdays = all days).
  private matchingDays(start: Date, end: Date, weekdays: number[]): Date[] {
    const out: Date[] = [];
    for (let d = new Date(start); d <= end; d = new Date(d.getTime() + 86400000)) {
      if (!weekdays.length || weekdays.includes(d.getUTCDay())) out.push(new Date(d));
    }
    return out;
  }

  async createOverride(dto: any) {
    const start = parseFlexDate(dto.startDate);
    const end = dto.endDate ? parseFlexDate(dto.endDate) : start;
    const ov = await this.prisma.scheduleOverride.create({ data: { ...this.overrideData(dto), startDate: start, endDate: end } });
    this.recompute.recomputeAllUsersForDays(this.matchingDays(start, end, ov.weekdays)).catch(() => undefined);
    return ov;
  }

  async updateOverride(id: string, dto: any) {
    const existing = await this.prisma.scheduleOverride.findUnique({ where: { id } });
    if (!existing) throw new NotFoundException('بازه یافت نشد');
    const start = dto.startDate ? parseFlexDate(dto.startDate) : existing.startDate;
    const end = dto.endDate ? parseFlexDate(dto.endDate) : existing.endDate;
    const ov = await this.prisma.scheduleOverride.update({ where: { id }, data: { ...this.overrideData(dto), startDate: start, endDate: end } });
    // Recompute both the old and new affected days.
    const days = [...this.matchingDays(existing.startDate, existing.endDate, existing.weekdays), ...this.matchingDays(start, end, ov.weekdays)];
    this.recompute.recomputeAllUsersForDays(days).catch(() => undefined);
    return ov;
  }

  async removeOverride(id: string) {
    const existing = await this.prisma.scheduleOverride.findUnique({ where: { id } });
    if (!existing) throw new NotFoundException('بازه یافت نشد');
    await this.prisma.scheduleOverride.delete({ where: { id } });
    this.recompute.recomputeAllUsersForDays(this.matchingDays(existing.startDate, existing.endDate, existing.weekdays)).catch(() => undefined);
    return { ok: true };
  }

  // ── Permitted early exit (EarlyExitRule) ───────────────────────────────
  async listEarlyExit() {
    const [rules, women, men, unset] = await Promise.all([
      this.prisma.earlyExitRule.findMany({ orderBy: { createdAt: 'desc' } }),
      this.prisma.user.count({ where: { disabled: false, gender: 'FEMALE' } }),
      this.prisma.user.count({ where: { disabled: false, gender: 'MALE' } }),
      this.prisma.user.count({ where: { disabled: false, gender: null } }),
    ]);
    // A rule for one gender skips everyone whose gender is not filled in: the page warns about them.
    return { rules, people: { women, men, unset } };
  }

  private earlyExitData(dto: any) {
    const title = String(dto?.title || '').trim().slice(0, 120);
    const minutes = Math.round(+dto?.minutes);
    if (!title) throw new BadRequestException('عنوان قانون را وارد کنید');
    if (!Number.isFinite(minutes) || minutes < 5 || minutes > 300) throw new BadRequestException('مدت خروج زودتر باید بین ۵ تا ۳۰۰ دقیقه باشد');
    if (!dto.startDate) throw new BadRequestException('تاریخ شروع قانون را انتخاب کنید');
    const startDate = parseFlexDate(dto.startDate);
    const endDate = dto.endDate ? parseFlexDate(dto.endDate) : null;
    if (isNaN(startDate.getTime()) || (endDate && isNaN(endDate.getTime()))) throw new BadRequestException('تاریخ نامعتبر است');
    if (endDate && endDate < startDate) throw new BadRequestException('تاریخ پایان باید بعد از شروع باشد');
    return {
      title, minutes, startDate, endDate,
      gender: dto.gender === 'FEMALE' || dto.gender === 'MALE' ? (dto.gender as Gender) : null,
      weekdays: Array.isArray(dto.weekdays) ? [...new Set<number>(dto.weekdays.map((d: any) => +d))].filter((d) => Number.isInteger(d) && d >= 0 && d <= 6) : [],
      scheduleIds: Array.isArray(dto.scheduleIds) ? dto.scheduleIds.filter((x: any) => typeof x === 'string' && x) : [],
      active: dto.active !== false,
    };
  }

  async createEarlyExit(dto: any) {
    const rule = await this.prisma.earlyExitRule.create({ data: this.earlyExitData(dto) });
    this.recompute.recomputeForEarlyExit([rule]).catch(() => undefined);
    return rule;
  }

  async updateEarlyExit(id: string, dto: any) {
    const existing = await this.prisma.earlyExitRule.findUnique({ where: { id } });
    if (!existing) throw new NotFoundException('قانون یافت نشد');
    const rule = await this.prisma.earlyExitRule.update({ where: { id }, data: this.earlyExitData(dto) });
    this.recompute.recomputeForEarlyExit([existing, rule]).catch(() => undefined);
    return rule;
  }

  async removeEarlyExit(id: string) {
    const existing = await this.prisma.earlyExitRule.findUnique({ where: { id } });
    if (!existing) throw new NotFoundException('قانون یافت نشد');
    await this.prisma.earlyExitRule.delete({ where: { id } });
    this.recompute.recomputeForEarlyExit([existing]).catch(() => undefined);
    return { ok: true };
  }

  // ── Per-user rule ──────────────────────────────────────────────────────
  async getUserRule(userId: string) {
    return this.prisma.userAttendanceRule.findUnique({ where: { userId } });
  }

  async upsertUserRule(userId: string, dto: any) {
    const num = (v: any) => (v == null || v === '' ? null : Math.round(+v));
    const str = (v: any) => (v == null || v === '' ? null : String(v));
    const data = {
      employeeType: dto.employeeType === 'HOURLY' ? 'HOURLY' : 'FULL_TIME',
      fullTimeFrom: dto.employeeType !== 'HOURLY' && dto.fullTimeFrom ? new Date(`${String(dto.fullTimeFrom).slice(0, 10)}T00:00:00.000Z`) : null,
      scheduleId: dto.scheduleId || null, // assign to a group (or default when null)
      startTime: str(dto.startTime),
      endTime: str(dto.endTime),
      checkInStart: str(dto.checkInStart),
      checkInEnd: str(dto.checkInEnd),
      checkOutStart: str(dto.checkOutStart),
      checkOutEnd: str(dto.checkOutEnd),
      dailyMinutes: num(dto.dailyMinutes),
      graceMinutes: num(dto.graceMinutes),
      flexEnabled: dto.flexEnabled == null ? null : !!dto.flexEnabled,
      otAllowed: dto.otAllowed == null ? true : !!dto.otAllowed,
      otMaxDaily: num(dto.otMaxDaily),
      otMaxMonthly: num(dto.otMaxMonthly),
      noTimeWindow: !!dto.noTimeWindow,
    } as const;

    const before = await this.prisma.userAttendanceRule.findUnique({ where: { userId }, select: { fullTimeFrom: true } });
    const rule = await this.prisma.userAttendanceRule.upsert({
      where: { userId },
      create: { userId, ...data },
      update: data,
    });
    this.recompute.relinkUser(userId).catch(() => undefined);
    // The hourly→full-time switch date changes how past days are computed: redo the days around it.
    const was = before?.fullTimeFrom?.getTime() ?? null, now = rule.fullTimeFrom?.getTime() ?? null;
    if (was !== now) {
      const lo = new Date(Math.min(was ?? now!, now ?? was!)), hi = new Date(Math.max(was ?? now!, now ?? was!));
      const end = new Date(Math.min(hi.getTime() + 62 * 86_400_000, Date.now()));
      this.recompute.recomputeUserRange(userId, new Date(lo.getTime() - 86_400_000), end).catch(() => undefined);
    }
    return rule;
  }
}
