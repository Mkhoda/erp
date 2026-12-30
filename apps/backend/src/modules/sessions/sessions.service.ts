import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';

/** APP = installed app (PWA), MOBILE = phone browser, WEB = desktop browser. */
export type ClientType = 'APP' | 'MOBILE' | 'WEB';

interface CreateSessionParams {
  userId: string;
  sessionId: string;
  expiresAt: Date;
  ipAddress?: string;
  userAgent?: string;
  deviceType?: string;
  deviceModel?: string;
  browser?: string;
  browserVersion?: string;
  os?: string;
  platform?: string;
  rememberMe?: boolean;
  authMethod?: string;
  clientType?: ClientType;
}

@Injectable()
export class SessionsService {
  // In-memory cache: sessionId → { valid, expiresMs }
  private validityCache = new Map<string, { valid: boolean; exp: number }>();
  private readonly CACHE_TTL_MS = 30_000;

  constructor(private prisma: PrismaService) {}

  async createSession(params: CreateSessionParams) {
    return this.prisma.session.create({
      data: {
        id: params.sessionId,
        userId: params.userId,
        expiresAt: params.expiresAt,
        ipAddress: params.ipAddress,
        userAgent: params.userAgent?.slice(0, 500),
        deviceType: params.deviceType,
        deviceModel: params.deviceModel?.slice(0, 100),
        browser: params.browser,
        browserVersion: params.browserVersion,
        os: params.os,
        platform: params.platform,
        rememberMe: params.rememberMe ?? false,
        authMethod: params.authMethod ?? 'password',
        clientType: params.clientType ?? 'WEB',
      },
    });
  }

  // `web` = extra limits for desktop browsers only: phones and the installed app stay signed in even when unused.
  async isSessionValid(sessionId: string, web?: { idleTimeoutSec: number; maxSessionLifetimeSec: number }): Promise<boolean> {
    const now = Date.now();
    const cached = this.validityCache.get(sessionId);
    if (cached && now < cached.exp) return cached.valid;

    const session = await this.prisma.session.findUnique({
      where: { id: sessionId },
      select: { isRevoked: true, expiresAt: true, clientType: true, lastSeenAt: true, issuedAt: true },
    });
    let valid = !!(session && !session.isRevoked && session.expiresAt > new Date());
    if (valid && web && session!.clientType === 'WEB') {
      if (web.idleTimeoutSec > 0 && now - session!.lastSeenAt.getTime() > web.idleTimeoutSec * 1000) valid = false;
      if (web.maxSessionLifetimeSec > 0 && now - session!.issuedAt.getTime() > web.maxSessionLifetimeSec * 1000) valid = false;
    }
    this.validityCache.set(sessionId, { valid, exp: now + this.CACHE_TTL_MS });
    return valid;
  }

  // Update lastSeenAt without blocking the request
  touchSession(sessionId: string) {
    this.prisma.session
      .update({ where: { id: sessionId }, data: { lastSeenAt: new Date() } })
      .catch(() => {});
  }

  invalidateCache(sessionId: string) {
    this.validityCache.delete(sessionId);
  }

  async revokeSession(sessionId: string, revokedById: string) {
    this.invalidateCache(sessionId);
    return this.prisma.session.update({
      where: { id: sessionId },
      data: { isRevoked: true, revokedAt: new Date(), revokedById },
    });
  }

  // Sets what kind of client a session runs in and when it ends (see AuthService.renew).
  async relabel(sessionId: string, clientType: ClientType, expiresAt: Date) {
    await this.prisma.session.update({ where: { id: sessionId }, data: { clientType, expiresAt } });
    this.invalidateCache(sessionId);
  }

  // Enforce maxSessions: revoke oldest sessions so only `maxSessions` active ones remain.
  // Called immediately after a new session is created. The installed app and browsers have separate limits,
  // so only sessions on the same side are counted and closed.
  async enforceLimit(userId: string, maxSessions: number, newSessionId: string, clientType: ClientType = 'WEB') {
    if (maxSessions <= 0) return; // 0 = unlimited
    const active = await this.prisma.session.findMany({
      where: { userId, isRevoked: false, expiresAt: { gt: new Date() }, id: { not: newSessionId }, authMethod: { not: 'impersonation' }, clientType: clientType === 'APP' ? 'APP' : { not: 'APP' } },
      orderBy: { lastSeenAt: 'asc' }, // oldest-activity first = evict these first
      select: { id: true },
    });
    const excess = active.length + 1 - maxSessions; // +1 for the new session just created
    if (excess <= 0) return;
    const ids = active.slice(0, excess).map(s => s.id);
    ids.forEach(id => this.invalidateCache(id));
    await this.prisma.session.updateMany({
      where: { id: { in: ids } },
      data: { isRevoked: true, revokedAt: new Date(), revokedById: userId },
    });
  }

  // Revoke all sessions for a user, optionally keeping one (e.g., current session after password change)
  async revokeUserSessions(userId: string, exceptSessionId?: string) {
    const sessions = await this.prisma.session.findMany({
      where: {
        userId,
        isRevoked: false,
        ...(exceptSessionId ? { id: { not: exceptSessionId } } : {}),
      },
      select: { id: true },
    });
    sessions.forEach((s) => this.invalidateCache(s.id));

    return this.prisma.session.updateMany({
      where: {
        userId,
        isRevoked: false,
        ...(exceptSessionId ? { id: { not: exceptSessionId } } : {}),
      },
      data: { isRevoked: true, revokedAt: new Date(), revokedById: userId },
    });
  }

  // Get active (non-revoked, non-expired) sessions for a specific user
  async getUserSessions(userId: string, currentSessionId?: string) {
    const sessions = await this.prisma.session.findMany({
      where: { userId, isRevoked: false, expiresAt: { gt: new Date() } },
      orderBy: { lastSeenAt: 'desc' },
    });
    return sessions.map((s) => ({ ...s, isCurrent: s.id === currentSessionId }));
  }

  // Admin: list all sessions with user details
  async list(opts: {
    page?: number;
    limit?: number;
    userId?: string;
    includeRevoked?: boolean;
    onlineOnly?: boolean;
    client?: string; // app | browser
  }) {
    const page = opts.page ?? 1;
    const limit = Math.min(opts.limit ?? 20, 100);
    const skip = (page - 1) * limit;

    const fiveMinAgo = new Date(Date.now() - 5 * 60 * 1000);
    const where: any = {
      ...(opts.userId ? { userId: opts.userId } : {}),
      ...(opts.includeRevoked
        ? {}
        : { isRevoked: false, expiresAt: { gt: new Date() } }),
      ...(opts.onlineOnly ? { lastSeenAt: { gt: fiveMinAgo } } : {}),
      ...(opts.client === 'app' ? { clientType: 'APP' } : opts.client === 'browser' ? { clientType: { not: 'APP' } } : {}),
    };

    const [sessions, total] = await Promise.all([
      this.prisma.session.findMany({
        where,
        include: {
          user: {
            select: { id: true, firstName: true, lastName: true, email: true, phone: true, role: true },
          },
        },
        orderBy: { lastSeenAt: 'desc' },
        skip,
        take: limit,
      }),
      this.prisma.session.count({ where }),
    ]);

    return { sessions, total, page, limit, pages: Math.ceil(total / limit) };
  }

  // Admin: revoke all active sessions system-wide
  async revokeAll(adminId: string) {
    this.validityCache.clear();
    return this.prisma.session.updateMany({
      where: { isRevoked: false },
      data: { isRevoked: true, revokedAt: new Date(), revokedById: adminId },
    });
  }

  async stats() {
    const now = new Date();
    const fiveMinAgo = new Date(now.getTime() - 5 * 60 * 1000);
    const [active, online, totalRevoked, app] = await Promise.all([
      this.prisma.session.count({ where: { isRevoked: false, expiresAt: { gt: now } } }),
      this.prisma.session.count({
        where: { isRevoked: false, expiresAt: { gt: now }, lastSeenAt: { gt: fiveMinAgo } },
      }),
      this.prisma.session.count({ where: { isRevoked: true } }),
      this.prisma.session.count({ where: { isRevoked: false, expiresAt: { gt: now }, clientType: 'APP' } }),
    ]);
    return { active, online, totalRevoked, app };
  }

  // Purge expired sessions older than N days (called periodically)
  async purgeExpired(olderThanDays = 30) {
    const cutoff = new Date(Date.now() - olderThanDays * 24 * 60 * 60 * 1000);
    return this.prisma.session.deleteMany({
      where: { expiresAt: { lt: cutoff } },
    });
  }
}
