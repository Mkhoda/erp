import { Injectable, Logger } from '@nestjs/common';
import * as webpush from 'web-push';
import { PrismaService } from '../../prisma/prisma.service';

export interface PushPayload {
  title: string;
  body: string;
  url?: string; // dashboard path opened on click
  tag?: string; // same tag replaces the previous notification
}

// Web Push (VAPID). The key pair is generated once and kept in the DB so a deploy needs no extra
// env vars; setting VAPID_PUBLIC_KEY/VAPID_PRIVATE_KEY overrides it.
@Injectable()
export class PushService {
  private readonly logger = new Logger(PushService.name);
  private keys: { publicKey: string; privateKey: string } | null = null;

  constructor(private prisma: PrismaService) {}

  private async ensureKeys() {
    if (this.keys) return this.keys;
    if (process.env.VAPID_PUBLIC_KEY && process.env.VAPID_PRIVATE_KEY) {
      this.keys = { publicKey: process.env.VAPID_PUBLIC_KEY, privateKey: process.env.VAPID_PRIVATE_KEY };
    } else {
      let row = await this.prisma.pushConfig.findUnique({ where: { id: 'singleton' } });
      if (!row) {
        const k = webpush.generateVAPIDKeys();
        row = await this.prisma.pushConfig.upsert({
          where: { id: 'singleton' },
          create: { id: 'singleton', publicKey: k.publicKey, privateKey: k.privateKey },
          update: {},
        });
      }
      this.keys = { publicKey: row.publicKey, privateKey: row.privateKey };
    }
    webpush.setVapidDetails(process.env.VAPID_SUBJECT || 'mailto:admin@localhost.local', this.keys.publicKey, this.keys.privateKey);
    return this.keys;
  }

  async publicKey() {
    return (await this.ensureKeys()).publicKey;
  }

  async subscribe(userId: string, sub: { endpoint: string; keys?: { p256dh?: string; auth?: string } }, userAgent?: string) {
    if (!sub?.endpoint || !sub.keys?.p256dh || !sub.keys?.auth) return { ok: false };
    await this.prisma.pushSubscription.upsert({
      where: { endpoint: sub.endpoint },
      create: { userId, endpoint: sub.endpoint, p256dh: sub.keys.p256dh, auth: sub.keys.auth, userAgent: userAgent?.slice(0, 250) },
      update: { userId, p256dh: sub.keys.p256dh, auth: sub.keys.auth, userAgent: userAgent?.slice(0, 250) },
    });
    return { ok: true };
  }

  async unsubscribe(userId: string, endpoint: string) {
    await this.prisma.pushSubscription.deleteMany({ where: { userId, endpoint } });
    return { ok: true };
  }

  /** Fire-and-forget: never throws, never blocks the caller's own work. */
  sendToUsers(userIds: string[], payload: PushPayload): void {
    this.deliver(userIds, payload).catch((e) => this.logger.warn(`push failed: ${e?.message}`));
  }

  private async deliver(userIds: string[], payload: PushPayload) {
    const ids = [...new Set(userIds)].filter(Boolean);
    if (!ids.length) return;
    const subs = await this.prisma.pushSubscription.findMany({ where: { userId: { in: ids } } });
    if (!subs.length) return;
    await this.ensureKeys();
    const body = JSON.stringify({ ...payload, body: payload.body.slice(0, 200) });
    await Promise.all(
      subs.map(async (s) => {
        try {
          await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, body, { TTL: 3600 });
        } catch (e: any) {
          // 404/410 = the browser dropped the subscription
          if (e?.statusCode === 404 || e?.statusCode === 410) {
            await this.prisma.pushSubscription.deleteMany({ where: { endpoint: s.endpoint } });
          } else {
            // e.g. 403 = VAPID key mismatch, 413/429/5xx = push service trouble: keep the row but say so
            this.logger.warn(`push to subscription ${s.id} failed: status ${e?.statusCode ?? '?'} ${String(e?.body ?? e?.message ?? '').slice(0, 200)}`);
          }
        }
      }),
    );
  }
}
