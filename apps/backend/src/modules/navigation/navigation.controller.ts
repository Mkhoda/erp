import { Body, Controller, Get, Put, Request, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../auth/jwt.guard';
import { Roles } from '../auth/roles.decorator';
import { RolesGuard } from '../auth/roles.guard';
import { NavigationService, NavOverrideInput } from './navigation.service';

@Controller('navigation')
export class NavigationController {
  constructor(private readonly nav: NavigationService) {}

  /** Read by every signed-in user so the sidebar shows the customised labels and icons. */
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Get('overrides')
  list() {
    return this.nav.list();
  }

  /** Only the top administrator can change the navigation. */
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('ADMIN')
  @Put('overrides')
  replace(@Body() body: { items?: NavOverrideInput[] }, @Request() req: any) {
    return this.nav.replace(
      body?.items ?? [],
      req.user.id,
      req.ip,
      req.headers?.['user-agent'],
    );
  }
}
