import { Controller, Get, HttpCode, Post, Query, Req, UseGuards } from '@nestjs/common';
import { SystemInfoService } from './system-info.service';
import { UpdateRunService } from './update-run.service';
import { JwtAuthGuard } from '../auth/jwt.guard';
import { RolesGuard } from '../auth/roles.guard';
import { Roles } from '../auth/roles.decorator';

const uid = (req: any) => req.user.userId ?? req.user.id;

@Controller('system-info')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('ADMIN')
export class SystemInfoController {
  constructor(
    private readonly svc: SystemInfoService,
    private readonly update: UpdateRunService,
  ) {}

  @Get('version')
  version() {
    return this.svc.getVersion();
  }

  @Get('commits')
  commits(@Query('limit') limit?: string) {
    return this.svc.getCommits(limit ? +limit : undefined);
  }

  // Runs update.sh now (pull, install, build, migrate, restart). Progress via update/status.
  @Post('update/run')
  @HttpCode(202)
  runUpdate(@Req() req: any) {
    return this.update.start(uid(req), req.ip, req.headers?.['user-agent']);
  }

  @Get('update/status')
  updateStatus() {
    return this.update.status();
  }
}
