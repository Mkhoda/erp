import { Body, Controller, Logger, Post, Req } from '@nestjs/common';
import { Request } from 'express';
import { PrismaService } from '../../prisma/prisma.service';

const WINDOW_MS = 60_000;
const MAX_PER_WINDOW = 30;

/**
 * Receives browser-side errors (render crashes, unhandled promise rejections, failed chunk loads)
 * so they can be inspected in the server logs and in the system-logs page. No auth: errors can
 * happen on the sign-in page too. Abuse is limited per IP, and every field is truncated.
 */
@Controller('client-errors')
export class ClientErrorsController {
  private readonly logger = new Logger('ClientError');
  private readonly hits = new Map<string, { n: number; resetAt: number }>();

  constructor(private readonly prisma: PrismaService) {}

  @Post()
  async report(@Req() req: Request, @Body() body: any) {
    const ip = req.ip || 'unknown';
    const now = Date.now();
    if (this.hits.size > 5000) this.hits.clear();
    const hit = this.hits.get(ip);
    if (!hit || hit.resetAt < now) this.hits.set(ip, { n: 1, resetAt: now + WINDOW_MS });
    else if (++hit.n > MAX_PER_WINDOW) return { ok: false };

    const str = (v: unknown, max: number) => (typeof v === 'string' ? v.slice(0, max) : null);
    const source = str(body?.source, 40) || 'unknown';
    const message = str(body?.message, 500) || 'unknown error';
    const stack = str(body?.stack, 4000);
    const url = str(body?.url, 500);
    const digest = str(body?.digest, 100);

    let path = '/';
    try { if (url) path = new URL(url).pathname.slice(0, 250); } catch { /* keep "/" */ }

    this.logger.error(
      `[${source}] ${message}${digest ? ` (digest ${digest})` : ''}${url ? ` @ ${url}` : ''}${stack ? `\n${stack}` : ''}`,
    );
    await this.prisma.requestLog.create({
      data: {
        method: 'CLIENT',
        path,
        statusCode: null,
        errorMsg: `[${source}] ${message}`.slice(0, 500),
        body: stack ?? null,
        ip,
      },
    }).catch(() => { /* logging must never fail the caller */ });

    return { ok: true };
  }
}
