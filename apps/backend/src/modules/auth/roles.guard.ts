import { CanActivate, ExecutionContext, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { ROLES_KEY, AppRole } from './roles.decorator';
import { PAGE_KEY } from '../permissions/page.decorator';
import { PAGE_ACCESS_KEY } from '../permissions/page-access.guard';

@Injectable()
export class RolesGuard implements CanActivate {
  constructor(private reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const required = this.reflector.getAllAndOverride<AppRole[]>(ROLES_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (!required || required.length === 0) return true;
    const { user } = context.switchToHttp().getRequest();
    if (required.includes(user?.role)) return true;
    // MANAGEMENT users are not listed by role on purpose: on page-gated endpoints the page
    // permission (PagePermissionGuard / PageAccessGuard) decides, so they can use exactly the
    // pages granted to them in دسترسی صفحات. Endpoints without page metadata stay role-only.
    if (user?.role === 'MANAGEMENT') {
      const paged = this.reflector.getAllAndOverride(PAGE_KEY, [context.getHandler(), context.getClass()])
        ?? this.reflector.getAllAndOverride(PAGE_ACCESS_KEY, [context.getHandler(), context.getClass()]);
      return !!paged;
    }
    return false;
  }
}
