import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../../../prisma/prisma.service';
import { RecomputeService } from '../engine/recompute.service';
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

@Injectable()
export class RequestsService {
  constructor(
    private prisma: PrismaService,
    private recompute: RecomputeService,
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
    const data = this.buildRequestData(userId, dto, dto.date);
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
    const pending = await this.prisma.attendanceRequest.count({
      where: { userId, status: 'PENDING', gregDate: { in: rows.map(r => r.gregDate) } },
    });
    if (pending) throw new ConflictException('برای بعضی از روزهای انتخابی یک درخواست در حال بررسی دارید');
    await this.prisma.$transaction(rows.map(data => this.prisma.attendanceRequest.create({ data })));
    return { ok: true, count: rows.length };
  }

  listForUser(userId: string) {
    return this.prisma.attendanceRequest.findMany({
      where: { userId },
      orderBy: { createdAt: 'desc' },
      take: 200,
    });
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
    return this.prisma.attendanceRequest.findMany({
      where,
      include: { user: { select: USER_SELECT } },
      // pending queue: oldest first; history views: newest first
      orderBy: { createdAt: where.status === 'PENDING' ? 'asc' : 'desc' },
      take: 500,
    });
  }

  // Approve → materialize an AttendanceOverride (survives every recompute) and
  // rebuild that day. Reject → just close the request.
  async decide(id: string, decision: 'APPROVE' | 'REJECT', deciderId: string, note?: string) {
    const req = await this.prisma.attendanceRequest.findUnique({ where: { id } });
    if (!req) throw new NotFoundException('درخواست یافت نشد');

    if (decision === 'APPROVE') {
      await this.prisma.attendanceOverride.create({
        data: {
          userId: req.userId,
          gregDate: req.gregDate,
          newCheckIn: req.requestedIn,
          newCheckOut: req.requestedOut,
          clearCheckIn: req.clearCheckIn,
          clearCheckOut: req.clearCheckOut,
          forceStatus: req.targetStatus,
          leaveMinutes: req.leaveMinutes,
          isSickLeave: req.isSickLeave,
          attachment: req.attachment,
          reason: req.description || 'تایید درخواست اصلاح',
          createdById: deciderId,
          requestId: req.id,
        },
      });
      // Neighbours too: an override can start or end an overnight shift that spans midnight.
      await this.recompute.recomputeDays(RecomputeService.withNeighbors([{ userId: req.userId, gregDate: req.gregDate }], 1, 1)).catch(() => undefined);
    }

    return this.prisma.attendanceRequest.update({
      where: { id },
      data: {
        status: decision === 'APPROVE' ? 'APPROVED' : 'REJECTED',
        hrById: deciderId,
        decidedAt: new Date(),
        decisionNote: note || null,
      },
    });
  }

  // Direct admin edit on the records page — creates an override immediately.
  async adminOverride(adminId: string, dto: any) {
    const gregDate = parseWorkDate(dto.date);
    const isSick = !!dto.isSickLeave;
    const attachment = typeof dto.attachment === 'string' && dto.attachment.startsWith('/uploads/attendance/') ? dto.attachment : null;
    // Same rule as employee self-service: sick leave needs the doctor's note on file,
    // whether it was submitted by the employee or set directly here by an admin.
    if (isSick && !attachment) throw new BadRequestException('برای مرخصی استعلاجی، بارگذاری تصویر برگه مرخصی (گواهی پزشک) الزامی است');
    await this.prisma.attendanceOverride.create({
      data: {
        userId: dto.userId,
        gregDate,
        newCheckIn: dto.clearCheckIn ? null : buildInstant(dto.date, dto.inTime),
        newCheckOut: dto.clearCheckOut ? null : buildInstant(dto.date, dto.outTime),
        clearCheckIn: !!dto.clearCheckIn,
        clearCheckOut: !!dto.clearCheckOut,
        forceStatus: (dto.forceStatus as any) || null,
        leaveMinutes: dto.leaveMinutes ? Math.round(+dto.leaveMinutes) : null,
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
