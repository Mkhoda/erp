import { Injectable, Logger } from '@nestjs/common';
import * as webpush from 'web-push';
import { PrismaService } from '../../prisma/prisma.service';
import { countUnreadMessages } from '../messaging/unread';

export interface PushPayload {
  title: string;
  body: string;
  url?: string; // dashboard path opened on click
  tag?: string; // same tag replaces the previous notification
  force?: boolean; // show it even while the app is in the foreground (test notification)
}

// Contact given to the push services. Apple refuses every push whose subject is a localhost address.
const DEFAULT_SUBJECT = 'https://sja.arzeshinstitute.ir';
const SITE_URL = (process.env.NEXT_PUBLIC_SITE_URL || DEFAULT_SUBJECT).replace(/\/$/, '');
// high = delivered to a sleeping phone at once; normal waits until it wakes up, and is dropped after the TTL.
const SEND_OPTIONS = { TTL: 86_400, urgency: 'high' as const, timeout: 15_000 };
// Waits before trying again when the push service was unreachable or busy; a single failed try lost the notification.
const RETRY_DELAYS = [2_000, 10_000];
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

type SendResult = { ok: boolean; status?: number };

// Web Push (VAPID). The key pair is generated once and kept in the DB so a deploy needs no extra
// env vars; setting VAPID_PUBLIC_KEY/VAPID_PRIVATE_KEY overrides it.
@Injectable()
export class PushService {
  private readonly logger = new Logger(PushService.name);
  // Endpoints a push service has declared dead. An iPhone keeps returning such a subscription as if it were valid,
  // so without this the app would register it again on every start and never receive anything.
  private readonly dead = new Set<string>();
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
    if (this.dead.has(sub.endpoint)) return { ok: false, gone: true };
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
    const results: { user: string; device: string; status: number }[] = [];
    if (subs.length) {
      await this.ensureKeys();
      await Promise.all([...new Set(subs.map((s) => s.userId))].map(async (userId) => {
        const badge = await this.unreadTotal(userId).catch(() => undefined);
        const data = { ...payload, body: payload.body.slice(0, 200), badge };
        await Promise.all(subs.filter((s) => s.userId === userId).map(async (s) => {
          const r = await this.sendWithRetry(s, encodeFor(s.endpoint, data));
          results.push({ user: userId, device: deviceName(s.userAgent), status: r.ok ? 201 : r.status ?? 503 });
        }));
      }));
    }
    await this.logDelivery(payload, ids, results);
  }

  /** Everything the person has not seen yet: chat messages, notification centre and tickets. Shown on the app icon. */
  async unreadTotal(userId: string): Promise<number> {
    const [chat, notifications, tickets] = await Promise.all([
      countUnreadMessages(this.prisma, userId),
      this.prisma.notification.count({ where: { userId, isRead: false, isArchived: false } }),
      this.prisma.ticketNotification.count({ where: { userId, isRead: false } }),
    ]);
    return chat + notifications + tickets;
  }

  // One row in the system log per notification: who had no device and what each push service answered.
  // Never the title or text, which can be private chat.
  private async logDelivery(payload: PushPayload, ids: string[], results: { user: string; device: string; status: number }[]) {
    const noDevice = ids.filter((id) => !results.some((r) => r.user === id));
    const failed = results.find((r) => r.status >= 400);
    await this.prisma.requestLog.create({
      data: {
        method: 'PUSH',
        path: `/push/${payload.tag?.split('-')[0] || 'other'}`,
        statusCode: failed?.status ?? (results.length ? 201 : 204),
        userId: ids.length === 1 ? ids[0] : null,
        body: JSON.stringify({ recipients: ids.length, noDevice, results }).slice(0, 2000),
        errorMsg: failed ? `push service answered ${failed.status}` : null,
      },
    }).catch(() => undefined);
  }

  private async sendWithRetry(s: { id: string; endpoint: string; p256dh: string; auth: string }, body: string): Promise<SendResult> {
    let r = await this.sendOne(s, body);
    for (const ms of RETRY_DELAYS) {
      if (r.ok || (r.status && r.status !== 429 && r.status < 500)) break;
      await wait(ms);
      r = await this.sendOne(s, body);
    }
    return r;
  }

  /** Sends to one of the user's own devices and reports what its push service answered (no status = unreachable). */
  async sendTest(userId: string, endpoint?: string, delaySeconds = 0): Promise<SendResult> {
    const sub = endpoint ? await this.prisma.pushSubscription.findFirst({ where: { userId, endpoint } }) : null;
    if (!sub) return { ok: false, status: 404 };
    await this.ensureKeys();
    const body = encodeFor(sub.endpoint, { title: 'اعلان آزمایشی', body: 'اعلان‌ها روی این دستگاه کار می‌کنند.', url: '/dashboard/notifications', tag: 'push-test', force: true });
    const delay = Math.min(Math.max(Number(delaySeconds) || 0, 0), 60);
    if (!delay) return this.sendOne(sub, body);
    // Sent later, so the person has time to close the app and lock the phone.
    setTimeout(() => void this.sendWithRetry(sub, body), delay * 1000);
    return { ok: true };
  }

  private async sendOne(s: { id: string; endpoint: string; p256dh: string; auth: string }, body: string): Promise<SendResult> {
    try {
      await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, body, SEND_OPTIONS);
      return { ok: true };
    } catch (e: any) {
      // 404/410 = the browser dropped the subscription
      if (e?.statusCode === 404 || e?.statusCode === 410) {
        if (this.dead.size > 5000) this.dead.clear();
        this.dead.add(s.endpoint);
        await this.prisma.pushSubscription.deleteMany({ where: { endpoint: s.endpoint } });
      } else {
        // e.g. 403 = VAPID key mismatch, 413/429/5xx = push service trouble: keep the row but say so
        this.logger.warn(`push to subscription ${s.id} failed: status ${e?.statusCode ?? '?'} ${String(e?.body ?? e?.message ?? '').slice(0, 200)}`);
      }
      return { ok: false, status: e?.statusCode };
    }
  }
}

/**
 * Apple devices also get the notification in the declarative form (WebKit, iOS 18.4+): the system shows it by itself,
 * so it arrives while the app is closed even when iOS does not start the service worker. Older versions and the
 * worker ignore the extra fields and use the plain ones.
 */
export function encodeFor(endpoint: string, data: PushPayload & { badge?: number }): string {
  if (!new URL(endpoint).hostname.endsWith('.push.apple.com')) return JSON.stringify(data);
  return JSON.stringify({
    ...data,
    web_push: 8030,
    notification: {
      title: data.title || 'اعلان جدید',
      body: data.body,
      navigate: new URL(data.url || '/dashboard', SITE_URL).href,
      lang: 'fa-IR',
      dir: 'rtl',
      silent: false,
      ...(data.tag ? { tag: data.tag } : {}),
      ...(typeof data.badge === 'number' ? { app_badge: String(data.badge) } : {}),
    },
  });
}

/** "Android Chrome", "Windows Firefox"…: enough to tell a phone from a computer in the log. */
function deviceName(ua?: string | null) {
  const os = /Android|iPhone|iPad|Windows|Macintosh|Linux/.exec(ua ?? '')?.[0] ?? '?';
  const browser = /SamsungBrowser|Firefox|Edg|OPR|Chrome|Safari/.exec(ua ?? '')?.[0] ?? '?';
  return `${os} ${browser}`;
}
