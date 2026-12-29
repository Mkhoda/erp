import { Injectable, Logger } from '@nestjs/common';
import * as webpush from 'web-push';
import { PrismaService } from '../../prisma/prisma.service';

export interface PushPayload {
  title: string;
  body: string;
  url?: string; // dashboard path opened on click
  tag?: string; // same tag replaces the previous notification
  force?: boolean; // show it even while the app is in the foreground (test notification)
}

// Contact given to the push services. Apple refuses every push whose subject is a localhost address.
const DEFAULT_SUBJECT = 'https://sja.arzeshinstitute.ir';
// high = delivered to a sleeping phone at once; normal waits until it wakes up, and is dropped after the TTL.
const SEND_OPTIONS = { TTL: 86_400, urgency: 'high' as const, timeout: 15_000 };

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
    webpush.setVapidDetails(process.env.VAPID_SUBJECT || DEFAULT_SUBJECT, this.keys.publicKey, this.keys.privateKey);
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
    await Promise.all(subs.map((s) => this.sendOne(s, body)));
  }

  /** Sends to one of the user's own devices and reports what its push service answered (no status = unreachable). */
  async sendTest(userId: string, endpoint?: string): Promise<{ ok: boolean; status?: number }> {
    const sub = endpoint ? await this.prisma.pushSubscription.findFirst({ where: { userId, endpoint } }) : null;
    if (!sub) return { ok: false, status: 404 };
    await this.ensureKeys();
    return this.sendOne(sub, JSON.stringify({ title: 'اعلان آزمایشی', body: 'اعلان‌ها روی این دستگاه کار می‌کنند.', url: '/dashboard/notifications', tag: 'push-test', force: true }));
  }

  private async sendOne(s: { id: string; endpoint: string; p256dh: string; auth: string }, body: string): Promise<{ ok: boolean; status?: number }> {
    try {
      await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, body, SEND_OPTIONS);
      return { ok: true };
    } catch (e: any) {
      // 404/410 = the browser dropped the subscription
      if (e?.statusCode === 404 || e?.statusCode === 410) {
        await this.prisma.pushSubscription.deleteMany({ where: { endpoint: s.endpoint } });
      } else {
        // e.g. 403 = VAPID key mismatch, 413/429/5xx = push service trouble: keep the row but say so
        this.logger.warn(`push to subscription ${s.id} failed: status ${e?.statusCode ?? '?'} ${String(e?.body ?? e?.message ?? '').slice(0, 200)}`);
      }
      return { ok: false, status: e?.statusCode };
    }
  }
}
