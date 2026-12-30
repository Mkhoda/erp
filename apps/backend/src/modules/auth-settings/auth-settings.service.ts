import { BadRequestException, Injectable } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { SystemSettingsService } from '../system-settings/system-settings.service';
import { clientIp, ipChain, ipInRanges, isPrivateIp, parseRange, rangeError } from '../../common/ip-range.util';

export interface AuthSettingsData {
  accessTokenTtlSec: number;
  rememberMeTtlSec: number;
  idleTimeoutSec: number;
  maxSessionLifetimeSec: number;
  appTtlSec: number;
  mobileTtlSec: number;
  defaultMaxSessions: number;
  defaultMaxAppSessions: number;
  otpOutsideEnabled: boolean;
  trustedRanges: string[];
  gatewayIps: string[];
  globalTokenVersion: number;
}

const DAY = 86_400;
// field → [min, max, name shown in errors]
const NUMBERS: Record<string, [number, number, string]> = {
  accessTokenTtlSec: [300, 400 * DAY, 'اعتبار ورود معمولی'],
  rememberMeTtlSec: [3600, 400 * DAY, 'اعتبار «مرا به خاطر بسپار»'],
  idleTimeoutSec: [0, 400 * DAY, 'تایم‌اوت بیکاری'],
  maxSessionLifetimeSec: [0, 400 * DAY, 'حداکثر عمر نشست'],
  appTtlSec: [DAY, 400 * DAY, 'اعتبار نشست برنامه'],
  mobileTtlSec: [DAY, 400 * DAY, 'اعتبار نشست مرورگر گوشی'],
  defaultMaxSessions: [0, 50, 'سقف نشست مرورگر'],
  defaultMaxAppSessions: [0, 50, 'سقف نشست برنامه'],
};
// Changing one of these signs everyone out, so tokens issued under the old browser rules do not live on.
const SIGN_OUT_FIELDS = ['accessTokenTtlSec', 'rememberMeTtlSec', 'idleTimeoutSec', 'maxSessionLifetimeSec'];

@Injectable()
export class AuthSettingsService {
  private cache: AuthSettingsData | null = null;
  private cacheAt = 0;
  private readonly CACHE_TTL_MS = 30_000;

  constructor(private prisma: PrismaService, private systemSettings: SystemSettingsService) {}

  async get(): Promise<AuthSettingsData> {
    const now = Date.now();
    if (this.cache && now - this.cacheAt < this.CACHE_TTL_MS) return this.cache;
    this.cache = await this.getRaw();
    this.cacheAt = now;
    return this.cache;
  }

  async getRaw() {
    return this.prisma.authSettings.upsert({
      where: { id: 'singleton' },
      create: { id: 'singleton' },
      update: {},
    });
  }

  invalidateCache() {
    this.cache = null;
  }

  // Session lifetimes and default limits. `signedOut` tells the page whether everyone has to sign in again.
  async update(dto: Record<string, unknown>, adminId: string) {
    const current: any = await this.getRaw();
    const data: Record<string, number> = {};
    for (const [key, [min, max, name]] of Object.entries(NUMBERS)) {
      if (dto?.[key] === undefined) continue;
      const v = Math.round(Number(dto[key]));
      if (!Number.isFinite(v) || v < min || v > max) throw new BadRequestException(`مقدار «${name}» نامعتبر است`);
      if (v !== current[key]) data[key] = v;
    }
    const signedOut = SIGN_OUT_FIELDS.some((k) => k in data);
    const updated = await this.prisma.authSettings.update({
      where: { id: 'singleton' },
      data: { ...data, updatedById: adminId, ...(signedOut ? { globalTokenVersion: { increment: 1 } } : {}) },
    });
    this.invalidateCache();
    return { ...updated, signedOut };
  }

  /** Gives every existing user the same session limits (the defaults only reach new users). */
  async applyLimitsToAll() {
    const s = await this.getRaw();
    const r = await this.prisma.user.updateMany({ data: { maxSessions: s.defaultMaxSessions, maxAppSessions: s.defaultMaxAppSessions } });
    return { updated: r.count };
  }

  // ── Trusted networks + one-time code outside them ──

  async network(req: any) {
    const s = await this.getRaw();
    const ip = clientIp(req, s.gatewayIps);
    const since = new Date(Date.now() - 14 * DAY * 1000);
    const [withoutPhone, recent] = await Promise.all([
      this.prisma.user.findMany({
        where: { disabled: false, OR: [{ phone: null }, { phone: '' }] },
        select: { id: true, firstName: true, lastName: true }, orderBy: { lastName: 'asc' },
      }),
      this.prisma.session.groupBy({
        by: ['ipAddress'], where: { issuedAt: { gte: since }, ipAddress: { not: null } },
        _count: true, _max: { issuedAt: true }, orderBy: { _count: { ipAddress: 'desc' } }, take: 12,
      }),
    ]);
    return {
      otpOutsideEnabled: s.otpOutsideEnabled,
      ranges: s.trustedRanges.map((text) => ({ text, count: this.size(text), mine: ipInRanges(ip, [text]) })),
      gatewayIps: s.gatewayIps,
      yourIp: ip,
      yourIpPrivate: isPrivateIp(ip),
      trusted: ipInRanges(ip, s.trustedRanges),
      chain: ipChain(req), // what this very request passed through: lets the admin recognise the gateway's address
      withoutPhone: { count: withoutPhone.length, names: withoutPhone.slice(0, 20).map((u) => `${u.firstName} ${u.lastName}`.trim()) },
      recentIps: recent.map((r) => ({ ip: r.ipAddress, count: r._count, last: r._max.issuedAt, trusted: ipInRanges(r.ipAddress ?? '', s.trustedRanges) })),
    };
  }

  private size(text: string) {
    const r = parseRange(text);
    return r ? r[1] - r[0] + 1 : 0;
  }

  async updateNetwork(dto: any, req: any) {
    const current = await this.getRaw();
    const adminId: string = req.user.userId;
    const clean = (v: unknown): string[] => {
      if (!Array.isArray(v)) throw new BadRequestException('فهرست رنج‌ها نامعتبر است');
      const out = [...new Set(v.map((x) => String(x).replace(/\s+/g, '')).filter(Boolean))];
      if (out.length > 100) throw new BadRequestException('حداکثر ۱۰۰ رنج می‌توان ثبت کرد');
      for (const t of out) { const e = rangeError(t); if (e) throw new BadRequestException(e); }
      return out;
    };
    const trustedRanges = dto?.ranges === undefined ? current.trustedRanges : clean(dto.ranges);
    const gatewayIps = dto?.gatewayIps === undefined ? current.gatewayIps : clean(dto.gatewayIps);
    const otpOutsideEnabled = dto?.otpOutsideEnabled === undefined ? current.otpOutsideEnabled : dto.otpOutsideEnabled === true;

    // The admin must not lock the network they are sitting in out of password-only sign-in.
    if (ipInRanges(clientIp(req, current.gatewayIps), current.trustedRanges) && !ipInRanges(clientIp(req, gatewayIps), trustedRanges)) {
      throw new BadRequestException('شما الان از همین شبکه وصل هستید؛ رنجی که آی‌پی شما در آن است را نمی‌توان حذف کرد');
    }
    if (otpOutsideEnabled && !current.otpOutsideEnabled) await this.assertOtpWorks(adminId);

    await this.prisma.authSettings.update({ where: { id: 'singleton' }, data: { trustedRanges, gatewayIps, otpOutsideEnabled, updatedById: adminId } });
    this.invalidateCache();
    await this.prisma.auditLog.create({
      data: { userId: adminId, adminId, action: 'NETWORK_SETTINGS', details: { otpOutsideEnabled, trustedRanges, gatewayIps } },
    }).catch(() => undefined);
    return this.network(req);
  }

  // Turning the code on while codes cannot be delivered would lock everyone outside out, the admin included.
  private async assertOtpWorks(adminId: string) {
    const [bale, admin] = await Promise.all([
      this.systemSettings.get(),
      this.prisma.user.findUnique({ where: { id: adminId }, select: { phone: true } }),
    ]);
    const env = process.env;
    if (bale.baleMock || env.BALE_MOCK === 'true' || env.BALE_MOCK === '1') throw new BadRequestException('ارسال کد در حالت آزمایشی است و کدی به کسی نمی‌رسد؛ اول آن را در تب «پیامک OTP» خاموش کنید');
    if (!(bale.baleSafirApiKey || env.BALE_SAFIR_API_KEY || env.BALE_API_KEY || env.BALE_CLIENT_ID)) throw new BadRequestException('کلید بله تنظیم نشده است؛ اول تب «پیامک OTP» را کامل کنید');
    if (!admin?.phone) throw new BadRequestException('برای حساب خودتان شماره موبایل ثبت نشده است؛ اول آن را ثبت کنید تا از بیرون هم بتوانید وارد شوید');
  }

  // Increment global token version without changing other settings.
  // Forces every currently valid token to be rejected immediately.
  async forceGlobalLogout(adminId: string) {
    const updated = await this.prisma.authSettings.upsert({
      where: { id: 'singleton' },
      create: { id: 'singleton', updatedById: adminId },
      update: { globalTokenVersion: { increment: 1 }, updatedById: adminId },
    });
    this.invalidateCache();
    return updated;
  }
}
