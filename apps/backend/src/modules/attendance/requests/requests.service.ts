import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../../../prisma/prisma.service';
import { RecomputeService } from '../engine/recompute.service';
import { RecordsService } from '../records/records.service';
import { parseWorkDate } from '../scope.util';
import { TEHRAN_OFFSET_MIN, toJalaliParts, workDateOf } from '../engine/jalali.util';

const USER_SELECT = {
  id: true, firstName: true, lastName: true, phone: true,
  attendanceCardNo: true, department: { select: { name: true } },
} as const;

// Combine a Gregorian work date (YYYY-MM-DD) + Tehran wall-clock "HH:mm" into
// the absolute UTC instant stored on punches/overrides.
function buildInstant(dateStr: string, hhmm?: string | null): Date | null {
  if (!hhmm) return null;
  const m = hhmm.match(/^(\d{1,2}):(\d{2})$/);
  if (!m) return null;
  const base = parseWorkDate(dateStr);
  if (isNaN(base.getTime())) return null;
  return new Date(base.getTime() + (+m[1] * 60 + +m[2] - TEHRAN_OFFSET_MIN) * 60_000);
}

// Hourly leave (ساعتی): leave minutes with no full-day status. Its from/to times are a leave window.
function isHourlyLeave(r: { leaveMinutes?: number | null; targetStatus?: string | null; clearCheckIn?: boolean; clearCheckOut?: boolean }) {
  return !!r.leaveMinutes && !r.targetStatus && !r.clearCheckIn && !r.clearCheckOut;
}

@Injectable()
export class RequestsService {
  constructor(
    private prisma: PrismaService,
    private recompute: RecomputeService,
    private records: RecordsService,
  ) {}

  // ── Employee self-service ──────────────────────────────────────────────
  // Validates + maps one day of a self-service request into Prisma create data.
  private buildRequestData(userId: string, dto: any, date: string) {
    const gregDate = parseWorkDate(date);
    if (isNaN(gregDate.getTime())) throw new BadRequestException('تاریخ نامعتبر است');
    const isSick = !!dto.isSickLeave || dto.targetStatus === 'SICK_LEAVE';
    const attachment = typeof dto.attachment === 'string' && dto.attachment.startsWith('/uploads/attendance/') ? dto.attachment : null;
    // Sick leave is only accepted with the doctor's note / leave form image
    if (isSick && !attachment) throw new BadRequestException('برای مرخصی استعلاجی، بارگذاری تصویر برگه مرخصی (گواهی پزشک) الزامی است');
    return {
      userId,
      type: (dto.type as any) || 'FULL_DAY_FIX',
      gregDate,
      requestedIn: dto.clearCheckIn ? null : buildInstant(date, dto.inTime),
      requestedOut: dto.clearCheckOut ? null : buildInstant(date, dto.outTime),
      clearCheckIn: !!dto.clearCheckIn,
      clearCheckOut: !!dto.clearCheckOut,
      targetStatus: (dto.targetStatus as any) || null,
      leaveMinutes: dto.leaveMinutes ? Math.round(+dto.leaveMinutes) : null,
      isSickLeave: isSick,
      description: dto.description || '',
      attachment,
    };
  }

  async create(userId: string, dto: any) {
    const base = this.buildRequestData(userId, dto, dto.date);
    const sched = await this.scheduleOf(userId);
    await this.assertNotPastLeave(userId, sched, [base]);
    const data = { ...base, ...this.noticeOf(sched, base) };
    if (data.isSickLeave) await this.assertSickDeadline(userId, [data.gregDate]);
    // One open request per day.
    const existing = await this.prisma.attendanceRequest.findFirst({
      where: { userId, gregDate: data.gregDate, status: 'PENDING' },
    });
    if (existing) throw new ConflictException('برای این روز یک درخواست در حال بررسی دارید');
    return this.prisma.attendanceRequest.create({ data });
  }

  // Group request: the same change applied to several days of the CURRENT Jalali
  // month. Stored as one ordinary AttendanceRequest per day, so approval/override/
  // recompute stay exactly as for single-day requests. All-or-nothing.
  async createBulk(userId: string, dto: any) {
    const dates: string[] = Array.isArray(dto.dates) ? [...new Set<string>(dto.dates.map(String))] : [];
    if (!dates.length) throw new BadRequestException('حداقل یک روز را انتخاب کنید');
    if (dates.length > 31) throw new BadRequestException('حداکثر ۳۱ روز در هر درخواست گروهی');
    const cur = toJalaliParts(workDateOf(new Date()));
    const rows = dates.map(date => {
      const gregDate = parseWorkDate(date);
      if (isNaN(gregDate.getTime())) throw new BadRequestException('تاریخ نامعتبر است');
      const j = toJalaliParts(gregDate);
      if (j.jYear !== cur.jYear || j.jMonth !== cur.jMonth) {
        throw new BadRequestException('درخواست گروهی فقط برای روزهای ماه جاری مجاز است');
      }
      return this.buildRequestData(userId, dto, date);
    });
    const sched = await this.scheduleOf(userId);
    await this.assertNotPastLeave(userId, sched, rows);
    if (rows[0]?.isSickLeave) await this.assertSickDeadline(userId, rows.map((r) => r.gregDate));
    const pending = await this.prisma.attendanceRequest.count({
      where: { userId, status: 'PENDING', gregDate: { in: rows.map(r => r.gregDate) } },
    });
    if (pending) throw new ConflictException('برای بعضی از روزهای انتخابی یک درخواست در حال بررسی دارید');
    await this.prisma.$transaction(rows.map(r => this.prisma.attendanceRequest.create({ data: { ...r, ...this.noticeOf(sched, r) } })));
    return { ok: true, count: rows.length };
  }

  async listForUser(userId: string) {
    return this.withDecider(await this.prisma.attendanceRequest.findMany({
      where: { userId },
      orderBy: { createdAt: 'desc' },
      take: 200,
    }));
  }

  // What the "حضور من" page needs to offer only the request types the server will accept.
  async requestRules(userId: string) {
    const day = workDateOf(new Date());
    const [sched, todayMinutes] = await Promise.all([this.scheduleOf(userId), this.recompute.presenceTarget(userId, day)]);
    return {
      today: day.toISOString().slice(0, 10),
      todayMinutes, // presence expected today, null when there is none
      autoLeaveNeedsRequest: !!sched?.autoLeaveNeedsRequest,
      sickRequestDeadlineDays: sched ? sched.sickRequestDeadlineDays : null,
    };
  }

  // Adds the name of whoever approved/rejected each request (hrById has no relation in the schema).
  private async withDecider<T extends { hrById: string | null }>(rows: T[]) {
    const ids = [...new Set(rows.map((r) => r.hrById).filter((x): x is string => !!x))];
    const users = ids.length ? await this.prisma.user.findMany({ where: { id: { in: ids } }, select: { id: true, firstName: true, lastName: true } }) : [];
    const names = new Map(users.map((u) => [u.id, `${u.firstName} ${u.lastName}`.trim()]));
    return rows.map((r) => ({ ...r, decidedByName: r.hrById ? names.get(r.hrById) ?? null : null }));
  }

  // ── Admin / manager queue ──────────────────────────────────────────────
  async queue(scopeDeptIds?: string[], status?: string, filters: { sick?: boolean; attachment?: string } = {}) {
    const where: any = {};
    // 'ALL' means every status; no status defaults to the pending queue
    if (status && status !== 'ALL') where.status = status;
    else if (!status) where.status = 'PENDING';
    if (filters.sick) where.isSickLeave = true;
    if (filters.attachment === 'with') where.attachment = { not: null };
    if (filters.attachment === 'without') where.attachment = null;
    if (scopeDeptIds && scopeDeptIds.length) {
      where.user = {
        OR: [
          { departmentId: { in: scopeDeptIds } },
          { userDepartments: { some: { departmentId: { in: scopeDeptIds } } } },
        ],
      };
    }
    return this.withDecider(await this.prisma.attendanceRequest.findMany({
      where,
      include: { user: { select: USER_SELECT } },
      // pending queue: oldest first; history views: newest first
      orderBy: { createdAt: where.status === 'PENDING' ? 'asc' : 'desc' },
      take: 500,
    }));
  }

  // The work schedule that applies to a user (own group, else the default one).
  private async scheduleOf(userId: string) {
    const rule = await this.prisma.userAttendanceRule.findUnique({ where: { userId }, select: { scheduleId: true } });
    const own = rule?.scheduleId ? await this.prisma.workSchedule.findUnique({ where: { id: rule.scheduleId } }) : null;
    return own ?? this.prisma.workSchedule.findFirst({ where: { OR: [{ isDefault: true }, { name: 'default' }] }, orderBy: { isDefault: 'desc' } });
  }

  // Advance-notice rule (group setting): annual/hourly leave filed fewer than N days ahead costs
  // `leaveNoticePenaltyPerDay` points per missing day (capped). Filing after the day counts as even more
  // missing days (N - negative days). Enough notice, sick leave, mission and remote work cost nothing.
  // The points only count if the request ends up approved — the stored value is what it WOULD cost.
  private noticeOf(sched: any, d: { type: any; isSickLeave: boolean; targetStatus: any; gregDate: Date }) {
    const eligible = d.type === 'LEAVE' && !d.isSickLeave && (!d.targetStatus || d.targetStatus === 'LEAVE');
    if (!sched?.leaveNoticeEnabled || !eligible) return { noticeDaysBefore: null as number | null, noticePenalty: 0 };
    const daysBefore = Math.round((d.gregDate.getTime() - workDateOf(new Date()).getTime()) / 86_400_000);
    const missing = Math.max(0, (sched.leaveNoticeDays ?? 3) - daysBefore);
    return { noticeDaysBefore: daysBefore, noticePenalty: Math.min(sched.leaveNoticePenaltyMax ?? 10, missing * (sched.leaveNoticePenaltyPerDay ?? 1)) };
  }

  // Annual/hourly leave cannot be requested for a day that has passed: the system already settles those days
  // (absence/shortfall → leave). A past day can still be turned into sick leave, mission, remote work or corrected.
  // Exception: groups with autoLeaveNeedsRequest, where a system-granted leave day only stays leave if the person
  // files a request for it afterwards.
  private async assertNotPastLeave(userId: string, sched: any, rows: Array<{ type: any; gregDate: Date; isSickLeave: boolean; targetStatus: any; leaveMinutes: number | null }>) {
    const today = workDateOf(new Date()).getTime();
    const past = rows.filter((r) => r.gregDate.getTime() < today && !r.isSickLeave
      && (r.targetStatus === 'LEAVE' || !!r.leaveMinutes || (r.type === 'LEAVE' && !r.targetStatus)));
    if (!past.length) return;
    if (sched?.autoLeaveNeedsRequest) {
      const provisional = await this.prisma.attendanceDay.count({ where: { userId, autoConvertedLeave: true, gregDate: { in: past.map((r) => r.gregDate) } } });
      if (provisional === past.length) return;
    }
    throw new BadRequestException('برای روزهای گذشته نمی‌توان درخواست مرخصی ثبت کرد؛ سامانه خودش آن را محاسبه می‌کند. در صورت بیماری، درخواست تبدیل به استعلاجی ثبت کنید');
  }

  // Sick leave must be filed within `sickRequestDeadlineDays` of the sick day (group setting; null = no limit).
  private async assertSickDeadline(userId: string, gregDates: Date[]) {
    const n = (await this.scheduleOf(userId))?.sickRequestDeadlineDays;
    if (n == null) return;
    const today = workDateOf(new Date()).getTime();
    if (gregDates.some((d) => today - d.getTime() > n * 86_400_000)) {
      throw new BadRequestException(`مهلت ثبت درخواست استعلاجی (${n} روز پس از روز استعلاجی) گذشته است`);
    }
  }

  // Sick-leave approvals must fit the person's remaining sick balance (admins may force past it).
  private async assertSickCapacity(req: any, force: boolean) {
    if (!req.isSickLeave || force) return;
    const sched = await this.scheduleOf(req.userId);
    const daily = sched?.dailyMinutes ?? 500;
    const need = req.targetStatus === 'SICK_LEAVE' ? daily : req.leaveMinutes ?? 0;
    if (!need) return;
    const bal = await this.records.leaveBalance(req.userId, toJalaliParts(req.gregDate).jYear);
    if (bal.sickRemainingMinutes < need) {
      throw new BadRequestException(`ظرفیت مرخصی استعلاجی کافی نیست (مانده ${bal.sickRemainingDays} روز از ${bal.sickEntitlement} روز)`);
    }
  }

  // A rejection always tells the person why.
  private rejectionNote(decision: 'APPROVE' | 'REJECT', note?: string) {
    const text = typeof note === 'string' ? note.trim() : '';
    if (decision === 'REJECT' && !text) throw new BadRequestException('برای رد درخواست، نوشتن توضیح الزامی است');
    return text || undefined;
  }

  // Approve → materialize an AttendanceOverride (survives every recompute) and
  // rebuild that day. Reject → just close the request.
  private async decideOne(req: any, decision: 'APPROVE' | 'REJECT', deciderId: string, note?: string, force = false) {
    if (req.status !== 'PENDING') throw new ConflictException('این درخواست قبلاً بررسی شده است');
    if (decision === 'REJECT') {
      // Provisional system-granted leave: a rejected request turns the day back into what it really was.
      const sched = await this.scheduleOf(req.userId);
      if (sched?.autoLeaveNeedsRequest) await this.revertAutoLeave(req.userId, req.gregDate, deciderId, note || 'رد درخواست مرخصی');
    }
    if (decision === 'APPROVE') {
      await this.assertSickCapacity(req, force);
      // Hourly leave: the entry/exit times the employee typed are the leave WINDOW, not the day's punches.
      // They are stored as leaveFrom/leaveTo and the leave minutes are granted; the real punches stay.
      const hourly = isHourlyLeave(req);
      // Only the newest override of a day counts, so carry over what an earlier one decided about the other
      // half: hourly leave keeps corrected punches, a punch correction keeps approved hourly leave.
      const prev = await this.prisma.attendanceOverride.findFirst({ where: { userId: req.userId, gregDate: req.gregDate }, orderBy: { createdAt: 'desc' } });
      // Hourly leave approved before leaveFrom/leaveTo existed kept its window in newCheckIn/newCheckOut: not punches.
      const prevPunches = hourly && prev && !(prev.requestId && prev.leaveMinutes && !prev.leaveFrom) ? prev : null;
      const prevLeave = !hourly && !req.targetStatus && !req.leaveMinutes && prev?.leaveMinutes && prev.leaveFrom ? prev : null;
      await this.prisma.attendanceOverride.create({
        data: {
          userId: req.userId,
          gregDate: req.gregDate,
          newCheckIn: hourly ? prevPunches?.newCheckIn ?? null : req.requestedIn,
          newCheckOut: hourly ? prevPunches?.newCheckOut ?? null : req.requestedOut,
          clearCheckIn: hourly ? prevPunches?.clearCheckIn ?? false : req.clearCheckIn,
          clearCheckOut: hourly ? prevPunches?.clearCheckOut ?? false : req.clearCheckOut,
          leaveFrom: hourly ? req.requestedIn : prevLeave?.leaveFrom ?? null,
          leaveTo: hourly ? req.requestedOut : prevLeave?.leaveTo ?? null,
          forceStatus: req.targetStatus,
          leaveMinutes: req.leaveMinutes ?? prevLeave?.leaveMinutes ?? null,
          isSickLeave: prevLeave ? prevLeave.isSickLeave : req.isSickLeave,
          attachment: req.attachment ?? prevLeave?.attachment ?? null,
          reason: req.description || 'تایید درخواست اصلاح',
          createdById: deciderId,
          requestId: req.id,
        },
      });
      // Neighbours too: an override can start or end an overnight shift that spans midnight.
      await this.recompute.recomputeDays(RecomputeService.withNeighbors([{ userId: req.userId, gregDate: req.gregDate }], 1, 1)).catch(() => undefined);
    }
    return this.prisma.attendanceRequest.update({
      where: { id: req.id },
      data: {
        status: decision === 'APPROVE' ? 'APPROVED' : 'REJECTED',
        hrById: deciderId,
        decidedAt: new Date(),
        decisionNote: note || null,
      },
    });
  }

  // System-granted leave (autoConvertedLeave) that was not justified: pin the day to the status it had
  // before the automatic conversion — absent when nobody came, otherwise present/its own status — via a
  // forceStatus override (which also stops the engine from converting it again on later recomputes).
  async revertAutoLeave(userId: string, gregDate: Date, byId: string, reason: string) {
    const day = await this.prisma.attendanceDay.findFirst({ where: { userId, gregDate }, select: { autoConvertedLeave: true, status: true, workedMinutes: true } });
    if (!day?.autoConvertedLeave) return false;
    const forceStatus = day.status === 'LEAVE' ? (day.workedMinutes > 0 ? 'PRESENT' : 'ABSENT') : day.status;
    await this.prisma.attendanceOverride.create({ data: { userId, gregDate, forceStatus: forceStatus as any, reason, createdById: byId } });
    await this.recompute.recomputeDays(RecomputeService.withNeighbors([{ userId, gregDate }], 1, 1)).catch(() => undefined);
    return true;
  }

  async decide(id: string, decision: 'APPROVE' | 'REJECT', deciderId: string, note?: string, force = false, scopeDeptIds?: string[]) {
    note = this.rejectionNote(decision, note);
    const req = await this.prisma.attendanceRequest.findUnique({ where: { id } });
    if (!req) throw new NotFoundException('درخواست یافت نشد');
    // Managers may only decide requests of people in their own department(s).
    if (scopeDeptIds && scopeDeptIds.length) {
      const inScope = await this.prisma.user.count({ where: { id: req.userId, OR: [{ departmentId: { in: scopeDeptIds } }, { userDepartments: { some: { departmentId: { in: scopeDeptIds } } } }] } });
      if (!inScope) throw new ForbiddenException('این درخواست مربوط به دپارتمان شما نیست');
    }
    return this.decideOne(req, decision, deciderId, note, force);
  }

  // Decide several requests at once (a day range, or any hand-picked set). Oldest day first, so each
  // approved sick day is already counted when the next one is checked against the balance. Every
  // request gets its own result — a day that doesn't fit the balance is reported, the rest still go through.
  async decideMany(ids: string[], decision: 'APPROVE' | 'REJECT', deciderId: string, scopeDeptIds: string[] | undefined, note?: string, force = false) {
    note = this.rejectionNote(decision, note);
    const where: any = { id: { in: ids.slice(0, 500) } };
    if (scopeDeptIds && scopeDeptIds.length) {
      where.user = { OR: [{ departmentId: { in: scopeDeptIds } }, { userDepartments: { some: { departmentId: { in: scopeDeptIds } } } }] };
    }
    const reqs = await this.prisma.attendanceRequest.findMany({ where, orderBy: [{ userId: 'asc' }, { gregDate: 'asc' }] });
    const found = new Set(reqs.map((r) => r.id));
    const results: Array<{ id: string; ok: boolean; error?: string }> = ids.filter((i) => !found.has(i)).map((i) => ({ id: i, ok: false, error: 'درخواست یافت نشد' }));
    for (const r of reqs) {
      try { await this.decideOne(r, decision, deciderId, note, force); results.push({ id: r.id, ok: true }); }
      catch (e: any) { results.push({ id: r.id, ok: false, error: e?.message || 'خطا' }); }
    }
    return { ok: results.filter((r) => r.ok).length, failed: results.filter((r) => !r.ok).length, results };
  }

  // Direct admin edit on the records page — creates an override immediately.
  async adminOverride(adminId: string, dto: any) {
    const gregDate = parseWorkDate(dto.date);
    const isSick = !!dto.isSickLeave;
    const attachment = typeof dto.attachment === 'string' && dto.attachment.startsWith('/uploads/attendance/') ? dto.attachment : null;
    // Same rule as employee self-service: sick leave needs the doctor's note on file,
    // whether it was submitted by the employee or set directly here by an admin.
    if (isSick && !attachment) throw new BadRequestException('برای مرخصی استعلاجی، بارگذاری تصویر برگه مرخصی (گواهی پزشک) الزامی است');
    const leaveMinutes = dto.leaveMinutes ? Math.round(+dto.leaveMinutes) : null;
    // Editing a day without changing its approved hourly leave keeps the leave window.
    const prev = leaveMinutes ? await this.prisma.attendanceOverride.findFirst({ where: { userId: dto.userId, gregDate }, orderBy: { createdAt: 'desc' } }) : null;
    const win = prev?.leaveMinutes === leaveMinutes ? prev : null;
    await this.prisma.attendanceOverride.create({
      data: {
        userId: dto.userId,
        gregDate,
        newCheckIn: dto.clearCheckIn ? null : buildInstant(dto.date, dto.inTime),
        newCheckOut: dto.clearCheckOut ? null : buildInstant(dto.date, dto.outTime),
        clearCheckIn: !!dto.clearCheckIn,
        clearCheckOut: !!dto.clearCheckOut,
        forceStatus: (dto.forceStatus as any) || null,
        leaveMinutes,
        leaveFrom: win?.leaveFrom ?? null,
        leaveTo: win?.leaveTo ?? null,
        isSickLeave: isSick,
        attachment,
        reason: dto.reason || 'اصلاح توسط مدیر',
        createdById: adminId,
      },
    });
    await this.recompute.recomputeDays(RecomputeService.withNeighbors([{ userId: dto.userId, gregDate }], 1, 1)).catch(() => undefined);
    return { ok: true };
  }

  // روز شیفت: mark/unmark a user's day as an overnight shift (work continues past midnight).
  // Recomputes D-1..D+2: the mark closes D at 24:00, turns D+1's first punch into the exit,
  // and can change what D+2 / D-1 are chained to.
  async setShiftDay(adminId: string, dto: { userId: string; date: string; enabled: boolean; note?: string }) {
    const gregDate = parseWorkDate(dto.date);
    if (!dto.userId || isNaN(gregDate.getTime())) throw new BadRequestException('کاربر و تاریخ را مشخص کنید');
    if (dto.enabled) {
      await this.prisma.attendanceShiftDay.upsert({
        where: { userId_gregDate: { userId: dto.userId, gregDate } },
        create: { userId: dto.userId, gregDate, note: dto.note || null, createdById: adminId },
        update: { note: dto.note || null },
      });
    } else {
      await this.prisma.attendanceShiftDay.deleteMany({ where: { userId: dto.userId, gregDate } });
    }
    await this.recompute.recomputeDays(RecomputeService.withNeighbors([{ userId: dto.userId, gregDate }], 1, 2)).catch(() => undefined);
    return { ok: true, enabled: !!dto.enabled };
  }

  async pendingCount(scopeDeptIds?: string[]) {
    const where: any = { status: 'PENDING' };
    if (scopeDeptIds && scopeDeptIds.length) {
      where.user = { OR: [
        { departmentId: { in: scopeDeptIds } },
        { userDepartments: { some: { departmentId: { in: scopeDeptIds } } } },
      ] };
    }
    return { count: await this.prisma.attendanceRequest.count({ where }) };
  }
}
