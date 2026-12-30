import { Body, Controller, Get, Patch, Post, Query, Req, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../auth/jwt.guard';
import { RolesGuard } from '../auth/roles.guard';
import { Roles } from '../auth/roles.decorator';
import { AiAssistantService } from './ai-assistant.service';

const uid = (req: any) => req.user.userId ?? req.user.id;

@UseGuards(JwtAuthGuard, RolesGuard)
@Controller('ai-assistant')
export class AiAssistantController {
  constructor(private readonly service: AiAssistantService) {}

  @Get('me')
  me(@Req() req: any) { return this.service.me(uid(req)); }
  @Post('improve')
  improve(@Req() req: any, @Body() body: any) { return this.service.improve(uid(req), body); }
  @Post('report-chat')
  chat(@Req() req: any, @Body() body: any) { return this.service.chat(uid(req), body); }

  @Get('settings')
  @Roles('ADMIN')
  settings() { return this.service.settings(); }
  @Patch('settings')
  @Roles('ADMIN')
  update(@Body() body: any) { return this.service.updateSettings(body); }
  @Get('models')
  @Roles('ADMIN')
  models(@Query('providerId') providerId: string) { return this.service.models(providerId); }
  @Post('test')
  @Roles('ADMIN')
  test(@Req() req: any) { return this.service.test(uid(req)); }
}
