import { Body, Controller, Get, Patch, Post, Query, Req, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../auth/jwt.guard';
import { RolesGuard } from '../auth/roles.guard';
import { Roles } from '../auth/roles.decorator';
import { GamesService } from './games.service';

const uid = (req: any) => req.user.userId ?? req.user.id;

// Games hub — open to every authenticated user; settings are ADMIN-only.
@UseGuards(JwtAuthGuard)
@Controller('games')
export class GamesController {
  constructor(private readonly service: GamesService) {}

  @Get('settings')
  settings() { return this.service.getConfig(); }

  @Patch('settings')
  @UseGuards(RolesGuard)
  @Roles('ADMIN')
  updateSettings(@Body() body: any) { return this.service.updateConfig(body); }

  @Get('daily-prompt')
  dailyPrompt() { return this.service.dailyPrompt(); }

  @Post('mindwarmup/start')
  start(@Req() req: any, @Body() body: { level?: string }) { return this.service.start(uid(req), body?.level); }

  @Post('mindwarmup/finish')
  finish(@Req() req: any, @Body() body: { sessionId?: string; answers?: any[] }) { return this.service.finish(uid(req), body); }

  @Get('mindwarmup/leaderboard')
  leaderboard(@Req() req: any, @Query('period') period?: string, @Query('level') level?: string) {
    return this.service.leaderboard(uid(req), period, level);
  }

  @Get('mindwarmup/me')
  me(@Req() req: any) { return this.service.me(uid(req)); }
}
