import { BadRequestException, ConflictException, Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../../prisma/prisma.service';
import { RecordsService } from '../records/records.service';
import { jalaliMonthRange, toJalaliParts } from '../engine/jalali.util';

export type LeaveDocSource = 'REQUEST' | 'OVERRIDE' | 'SELF';
export interface LeaveDoc { url: string; source: LeaveDocSource; at: Date; status?: string }

const isoDay = (d: Date) => d.toISOString().slice(0, 10);

/** A Jalali year's leave ledger: balance + every leave/sick day, with the supporting documents on file. */
@Injectable()
export class LeavesService {
  constructor(private readonly prisma: PrismaService, private readonly records: RecordsService) {}

  private yearRange(jYear: number): Prisma.DateTimeFilter {
    return { gte: jalaliMonthRange(jYear, 1).start, lt: jalaliMonthRange(jYear, 12).endExcl };
  }

  async ledger(userId: string, jYear: number, opts: { canUpload: boolean }) {
    const range = this.yearRange(jYear);
    const [balance, days, requests, overrides, docs] = await Promise.all([
      this.records.leaveBalance(userId, jYear),
      this.prisma.attendanceDay.findMany({
        where: {
          userId,
          jYear,
          OR: [{ status: { in: ['LEAVE', 'SICK_LEAVE'] } }, { leaveMinutes: { gt: 0 } }, { sickLeaveMinutes: { gt: 0 } }],
        },
        orderBy: { gregDate: 'asc' },
        select: { gregDate: true, status: true, leaveMinutes: true, sickLeaveMinutes: true, autoConvertedLeave: true },
      }),
      this.prisma.attendanceRequest.findMany({
        where: { userId, gregDate: range, attachment: { not: null }, status: { not: 'REJECTED' } },
        select: { gregDate: true, attachment: true, status: true, createdAt: true },
      }),
      this.prisma.attendanceOverride.findMany({
        where: { userId, gregDate: range, attachment: { not: null } },
        select: { gregDate: true, attachment: true, createdAt: true },
      }),
      this.prisma.attendanceLeaveDocument.findMany({
        where: { userId, gregDate: range },
        select: { gregDate: true, url: true, createdAt: true },
      }),
    ]);

    const byDay = new Map<string, LeaveDoc[]>();
    const add = (d: Date, doc: LeaveDoc) => {
      const k = isoDay(d);
      const list = byDay.get(k) ?? [];
      if (!list.some((x) => x.url === doc.url)) list.push(doc);
      byDay.set(k, list);
    };
    requests.forEach((r) => add(r.gregDate, { url: r.attachment!, source: 'REQUEST', at: r.createdAt, status: r.status }));
    overrides.forEach((o) => add(o.gregDate, { url: o.attachment!, source: 'OVERRIDE', at: o.createdAt }));
    docs.forEach((d) => add(d.gregDate, { url: d.url, source: 'SELF', at: d.createdAt }));

    const fullDayMinutes = balance.dailyReq;
    const items = days.map((d) => {
      const sick = d.status === 'SICK_LEAVE' || d.sickLeaveMinutes > 0;
      const fullDay = d.status === 'LEAVE' || d.status === 'SICK_LEAVE';
      const attachments = (byDay.get(isoDay(d.gregDate)) ?? []).sort((a, b) => a.at.getTime() - b.at.getTime());
      return {
        date: isoDay(d.gregDate),
        jalali: toJalaliParts(d.gregDate),
        status: d.status,
        kind: sick ? 'SICK' : 'LEAVE',
        fullDay,
        minutes: fullDay ? fullDayMinutes : sick ? d.sickLeaveMinutes : d.leaveMinutes,
        autoConverted: d.autoConvertedLeave,
        attachments,
        // Employees may add a note only to a sick day that has none yet — never edit or delete one.
        canUpload: opts.canUpload && sick && attachments.length === 0,
      };
    });
    return { jYear, balance, days: items };
  }

  /** Employee adds the doctor's note for a sick day that has no document on file yet. */
  async addSelfDocument(userId: string, gregDate: Date, url: string) {
    if (isNaN(gregDate.getTime())) throw new BadRequestException('تاریخ نامعتبر است');
    const day = await this.prisma.attendanceDay.findUnique({
      where: { userId_gregDate: { userId, gregDate } },
      select: { status: true, sickLeaveMinutes: true },
    });
    const isSick = !!day && (day.status === 'SICK_LEAVE' || day.sickLeaveMinutes > 0);
    if (!isSick) throw new BadRequestException('فقط برای روزهای استعلاجی می‌توان برگه بارگذاری کرد');
    const [req, ov, doc] = await Promise.all([
      this.prisma.attendanceRequest.findFirst({
        where: { userId, gregDate, attachment: { not: null }, status: { not: 'REJECTED' } },
        select: { id: true },
      }),
      this.prisma.attendanceOverride.findFirst({ where: { userId, gregDate, attachment: { not: null } }, select: { id: true } }),
      this.prisma.attendanceLeaveDocument.findUnique({ where: { userId_gregDate: { userId, gregDate } }, select: { id: true } }),
    ]);
    if (req || ov || doc) throw new ConflictException('برای این روز قبلاً برگه ثبت شده است');
    try {
      await this.prisma.attendanceLeaveDocument.create({ data: { userId, gregDate, url, uploadedById: userId } });
    } catch (e: any) {
      if (e?.code === 'P2002') throw new ConflictException('برای این روز قبلاً برگه ثبت شده است');
      throw e;
    }
    return { ok: true };
  }
}
