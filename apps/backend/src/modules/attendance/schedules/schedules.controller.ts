import { Body, Controller, Delete, Get, Param, Post, Put, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../../auth/jwt.guard';
import { RolesGuard } from '../../auth/roles.guard';
import { Roles } from '../../auth/roles.decorator';
import { Page } from '../../permissions/page.decorator';
import { SchedulesService } from './schedules.service';

@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('ADMIN')
@Controller('attendance')
export class SchedulesController {
  constructor(private readonly schedules: SchedulesService) {}

  // ── Multiple schedules (groups) ──
  @Get('work-schedules')
  @Page('/dashboard/attendance/work-rules')
  list() {
    return this.schedules.list();
  }

  @Post('work-schedules')
  @Page('/dashboard/attendance/work-rules')
  create(@Body() body: any) {
    return this.schedules.create(body);
  }

  @Put('work-schedules/:id')
  @Page('/dashboard/attendance/work-rules')
  update(@Param('id') id: string, @Body() body: any) {
    return this.schedules.update(id, body);
  }

  @Delete('work-schedules/:id')
  @Page('/dashboard/attendance/work-rules')
  remove(@Param('id') id: string) {
    return this.schedules.remove(id);
  }

  // ── Back-compat: single default ──
  @Get('work-schedule')
  @Page('/dashboard/attendance/work-rules')
  getSchedule() {
    return this.schedules.getDefault();
  }

  @Put('work-schedule')
  @Page('/dashboard/attendance/work-rules')
  updateSchedule(@Body() body: any) {
    return this.schedules.updateDefault(body);
  }

  // ── Schedule day-overrides (per group / weekday / date range) ──
  @Get('schedule-overrides')
  @Page('/dashboard/attendance/work-rules')
  listOverrides() {
    return this.schedules.listOverrides();
  }

  @Post('schedule-overrides')
  @Page('/dashboard/attendance/work-rules')
  createOverride(@Body() body: any) {
    return this.schedules.createOverride(body);
  }

  @Put('schedule-overrides/:id')
  @Page('/dashboard/attendance/work-rules')
  updateOverride(@Param('id') id: string, @Body() body: any) {
    return this.schedules.updateOverride(id, body);
  }

  @Delete('schedule-overrides/:id')
  @Page('/dashboard/attendance/work-rules')
  removeOverride(@Param('id') id: string) {
    return this.schedules.removeOverride(id);
  }

  // ── Permitted early exit (who may leave early on which weekdays) ──
  @Get('early-exit-rules')
  @Page('/dashboard/attendance/work-rules')
  listEarlyExit() {
    return this.schedules.listEarlyExit();
  }

  @Post('early-exit-rules')
  @Page('/dashboard/attendance/work-rules')
  createEarlyExit(@Body() body: any) {
    return this.schedules.createEarlyExit(body);
  }

  @Put('early-exit-rules/:id')
  @Page('/dashboard/attendance/work-rules')
  updateEarlyExit(@Param('id') id: string, @Body() body: any) {
    return this.schedules.updateEarlyExit(id, body);
  }

  @Delete('early-exit-rules/:id')
  @Page('/dashboard/attendance/work-rules')
  removeEarlyExit(@Param('id') id: string) {
    return this.schedules.removeEarlyExit(id);
  }

  // ── Per-user rule (used from the users panel) ──
  // Work-rule groups list: the users panel and the group filters on the dashboards/score pages.
  @Get('schedules-lite')
  @Roles('ADMIN', 'MANAGER', 'EXPERT', 'USER')
  schedulesLite() {
    return this.schedules.list();
  }

  @Get('user-rules/:userId')
  @Roles('ADMIN', 'MANAGER')
  getUserRule(@Param('userId') userId: string) {
    return this.schedules.getUserRule(userId);
  }

  @Put('user-rules/:userId')
  upsertUserRule(@Param('userId') userId: string, @Body() body: any) {
    return this.schedules.upsertUserRule(userId, body);
  }
}
