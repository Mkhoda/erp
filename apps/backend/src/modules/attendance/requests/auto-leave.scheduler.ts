import { Injectable, Logger } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import { PrismaService } from '../../../prisma/prisma.service';
import { workDateOf } from '../engine/jalali.util';
import { RequestsService } from './requests.service';

// Groups with autoLeaveNeedsRequest: a day the system turned into leave stays provisional until the
// person files a request. Once the group's deadline has passed with no request at all, it becomes an
// absence (a filed request is decided by the supervisor — a rejection reverts it, see RequestsService).
@Injectable()
export class AutoLeaveScheduler {
  private readonly logger = new Logger(AutoLeaveScheduler.name);
  constructor(private prisma: PrismaService, private requests: RequestsService) {}

  @Cron(CronExpression.EVERY_DAY_AT_3AM)
  async run() {
    try { await this.revertExpired(); } catch (e: any) { this.logger.error(`auto-leave sweep failed: ${e?.message}`); }
  }

  async revertExpired() {
    const groups = await this.prisma.workSchedule.findMany({ where: { autoLeaveNeedsRequest: true } });
    if (!groups.length) return 0;
    const admin = await this.prisma.user.findFirst({ where: { role: 'ADMIN', disabled: false }, orderBy: { createdAt: 'asc' }, select: { id: true } });
    if (!admin) return 0;
    const today = workDateOf(new Date()).getTime();
    let n = 0;
    for (const g of groups) {
      const members: any = g.isDefault
        ? { OR: [{ attendanceRule: null }, { attendanceRule: { scheduleId: null } }, { attendanceRule: { scheduleId: g.id } }] }
        : { attendanceRule: { scheduleId: g.id } };
      const days = await this.prisma.attendanceDay.findMany({
        where: { autoConvertedLeave: true, user: { disabled: false, ...members }, gregDate: { gte: new Date(today - 120 * 86_400_000), lt: new Date(today - g.autoLeaveRequestDeadlineDays * 86_400_000) } },
        select: { userId: true, gregDate: true },
      });
      for (const d of days) {
        const filed = await this.prisma.attendanceRequest.count({ where: { userId: d.userId, gregDate: d.gregDate } });
        if (filed) continue;
        if (await this.requests.revertAutoLeave(d.userId, d.gregDate, admin.id, 'مهلت ارائه‌ی درخواست مرخصی گذشت')) n++;
      }
    }
    if (n) this.logger.log(`${n} provisional auto-leave day(s) turned back into absence/attendance`);
    return n;
  }
}
