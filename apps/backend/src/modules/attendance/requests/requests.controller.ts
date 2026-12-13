import { BadRequestException, Body, Controller, Get, Param, Patch, Post, Put, Query, Req, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../../auth/jwt.guard';
import { RolesGuard } from '../../auth/roles.guard';
import { Roles } from '../../auth/roles.decorator';
import { Page } from '../../permissions/page.decorator';
import { PagePermissionGuard } from '../../permissions/page.guard';
import { PageAccess, PageAccessGuard } from '../../permissions/page-access.guard';
import { PrismaService } from '../../../prisma/prisma.service';
import { RequestsService } from './requests.service';
import { resolveDeptScope } from '../scope.util';

@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('ADMIN', 'MANAGER', 'EXPERT', 'USER')
@Controller('attendance')
export class RequestsController {
  constructor(
    private readonly requests: RequestsService,
    private readonly prisma: PrismaService,
  ) {}

  @Get('requests')
  @Page('/dashboard/attendance/approvals')
  @UseGuards(PagePermissionGuard)
  async queue(
    @Req() req: any,
    @Query('status') status?: string,
    @Query('sick') sick?: string,             // '1' → sick-leave requests only
    @Query('attachment') attachment?: string, // 'with' | 'without'
  ) {
    return this.requests.queue(await resolveDeptScope(this.prisma, req.user), status, { sick: sick === '1' || sick === 'true', attachment });
  }

  @Get('requests/pending-count')
  async pendingCount(@Req() req: any) {
    return this.requests.pendingCount(await resolveDeptScope(this.prisma, req.user));
  }

  @Patch('requests/:id/decision')
  @Page('/dashboard/attendance/approvals')
  @UseGuards(PagePermissionGuard)
  @Roles('ADMIN', 'MANAGER')
  async decide(@Req() req: any, @Param('id') id: string, @Body() body: { decision: 'APPROVE' | 'REJECT'; note?: string; force?: boolean }) {
    return this.requests.decide(id, body.decision, req.user.userId, body.note, !!body.force && req.user.role === 'ADMIN', await resolveDeptScope(this.prisma, req.user));
  }

  // Decide a hand-picked set / day range of requests in one go (per-request results come back).
  @Patch('requests/decision-bulk')
  @Page('/dashboard/attendance/approvals')
  @UseGuards(PagePermissionGuard)
  @Roles('ADMIN', 'MANAGER')
  async decideBulk(@Req() req: any, @Body() body: { ids: string[]; decision: 'APPROVE' | 'REJECT'; note?: string; force?: boolean }) {
    const ids = Array.isArray(body?.ids) ? body.ids.map(String) : [];
    if (!ids.length) throw new BadRequestException('درخواستی انتخاب نشده است');
    return this.requests.decideMany(ids, body.decision, req.user.userId, await resolveDeptScope(this.prisma, req.user), body.note, !!body.force && req.user.role === 'ADMIN');
  }

  // Editing a day from the records page's detail modal — needs the page's "ویرایش" flag.
  @Post('overrides')
  @PageAccess({ pages: ['/dashboard/attendance/records'], action: 'write' })
  @UseGuards(PageAccessGuard)
  override(@Req() req: any, @Body() body: any) {
    return this.requests.adminOverride(req.user.userId, body);
  }

  // Mark/unmark a day as an overnight shift (روز شیفت) — from the manual entry page ("ثبت")
  // or the records day-detail edit tab ("ویرایش").
  @Put('shift-days')
  @PageAccess({ pages: ['/dashboard/attendance/records'], action: ['create', 'write'] })
  @UseGuards(PageAccessGuard)
  shiftDay(@Req() req: any, @Body() body: any) {
    return this.requests.setShiftDay(req.user.userId, { userId: body?.userId, date: body?.date, enabled: !!body?.enabled, note: body?.note });
  }

  // Manual check-in/out entry (records/new page) — needs the page's separate "ثبت" flag.
  // Same override mechanics as editing; only the permission differs.
  @Post('manual-entry')
  @PageAccess({ pages: ['/dashboard/attendance/records'], action: 'create' })
  @UseGuards(PageAccessGuard)
  manualEntry(@Req() req: any, @Body() body: any) {
    return this.requests.adminOverride(req.user.userId, { ...body, reason: body?.reason || 'ثبت دستی توسط مدیر' });
  }
}
