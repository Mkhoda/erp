import { Body, Controller, Get, Headers, Post, Request, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../auth/jwt.guard';
import { PushService } from './push.service';

@Controller('push')
@UseGuards(JwtAuthGuard)
export class PushController {
  constructor(private push: PushService) {}

  @Get('public-key')
  async publicKey() { return { publicKey: await this.push.publicKey() }; }

  @Post('subscribe')
  subscribe(@Request() req: any, @Body() body: any, @Headers('user-agent') ua?: string) {
    return this.push.subscribe(req.user.id, body, ua);
  }

  // A real push to the caller's own device, so a phone that gets nothing can be diagnosed.
  @Post('test')
  test(@Request() req: any, @Body() body: { endpoint?: string; delay?: number }) {
    return this.push.sendTest(req.user.id, body?.endpoint, body?.delay);
  }

  // Number for the app icon.
  @Get('badge')
  async badge(@Request() req: any) { return { count: await this.push.unreadTotal(req.user.id) }; }

  @Post('unsubscribe')
  unsubscribe(@Request() req: any, @Body() body: { endpoint: string }) {
    return this.push.unsubscribe(req.user.id, body?.endpoint);
  }
}
