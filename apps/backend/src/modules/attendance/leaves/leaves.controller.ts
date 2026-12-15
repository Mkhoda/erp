import { BadRequestException, Controller, ForbiddenException, Get, Query, Req, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../../auth/jwt.guard';
import { RolesGuard } from '../../auth/roles.guard';
import { Roles } from '../../auth/roles.decorator';
import { Page } from '../../permissions/page.decorator';
import { PagePermissionGuard } from '../../permissions/page.guard';
import { PrismaService } from '../../../prisma/prisma.service';
import { LeavesService } from './leaves.service';
import { resolveDeptScope } from '../scope.util';
import { toJalaliParts, workDateOf } from '../engine/jalali.util';

const LEAVES_PAGE = '/dashboard/attendance/leaves';

// Admin view of everyone's leave year (balance, leave/sick days, supporting documents). Read-only.
@UseGuards(JwtAuthGuard, RolesGuard, PagePermissionGuard)
@Roles('ADMIN', 'MANAGER', 'EXPERT', 'USER')
@Page(LEAVES_PAGE)
@Controller('attendance/leaves')
export class LeavesController {
  constructor(private readonly leaves: LeavesService, private readonly prisma: PrismaService) {}

  // People this viewer may open: everyone for ADMIN/full-access, otherwise their department scope.
  @Get('users')
  async users(@Req() req: any) {
    const scope = await resolveDeptScope(this.prisma, req.user, LEAVES_PAGE);
    return this.prisma.user.findMany({
      where: scope ? { OR: [{ departmentId: { in: scope } }, { userDepartments: { some: { departmentId: { in: scope } } } }] } : {},
      select: { id: true, firstName: true, lastName: true, departmentId: true },
      orderBy: [{ firstName: 'asc' }, { lastName: 'asc' }],
      take: 2000,
    });
  }

  @Get('ledger')
  async ledger(@Req() req: any, @Query('userId') userId: string, @Query('jYear') jYear: string) {
    if (!userId) throw new BadRequestException('کاربر را مشخص کنید');
    const scope = await resolveDeptScope(this.prisma, req.user, LEAVES_PAGE);
    if (scope) {
      const allowed = await this.prisma.user.findFirst({
        where: { id: userId, OR: [{ departmentId: { in: scope } }, { userDepartments: { some: { departmentId: { in: scope } } } }] },
        select: { id: true },
      });
      if (!allowed) throw new ForbiddenException('دسترسی به این کاربر ندارید');
    }
    const year = +jYear || toJalaliParts(workDateOf(new Date())).jYear;
    return this.leaves.ledger(userId, year, { canUpload: false });
  }
}
