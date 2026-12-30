import {
  BadRequestException, ForbiddenException, Injectable,
  NotFoundException, UnauthorizedException,
} from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { JwtService } from '@nestjs/jwt';
import * as bcrypt from 'bcryptjs';
import { createHash, randomInt, randomUUID } from 'crypto';
import { LoginDto, LoginByPhoneDto, RegisterDto } from './dto';
import { SendOtpDto } from './dto/send-otp.dto';
import { VerifyOtpDto } from './dto/verify-otp.dto';
import { ForgotPasswordDto } from './dto/forgot-password.dto';
import { ChangePasswordDto } from './dto/change-password.dto';
import { BaleService } from './bale.service';
import { AuthSettingsService } from '../auth-settings/auth-settings.service';
import { ClientType, SessionsService } from '../sessions/sessions.service';
import { parseUserAgent } from '../../common/ua-parser.util';
import { ipInRanges } from '../../common/ip-range.util';

interface LoginContext {
  ip?: string;
  userAgent?: string;
  rememberMe?: boolean;
  maxSessions?: number; // per-user session limit (default 1); 0 = unlimited
  authMethod?: string;  // recorded on the Session row (default 'password')
  ttlSec?: number;      // explicit token lifetime (overrides the settings-based TTL)
  skipSessionLimit?: boolean; // don't evict the user's other sessions (impersonation)
  maxAppSessions?: number; // same limit for the installed app
  isApp?: boolean; // the request came from the installed app (PWA), not a browser tab
}

type SignInUser = { id: string; email: string | null; role: string; phone: string | null; maxSessions: number; maxAppSessions: number };

const CHALLENGE_MS = 10 * 60_000; // how long the code step stays open
const CODE_MS = 2 * 60_000;
const MAX_CODE_ATTEMPTS = 5;
const MAX_CODE_SENDS = 3;

@Injectable()
export class AuthService {
  constructor(
    private prisma: PrismaService,
    private jwt: JwtService,
    private bale: BaleService,
    private authSettings: AuthSettingsService,
    private sessions: SessionsService,
  ) {}

  async register(dto: RegisterDto, ctx: LoginContext = {}) {
    const email = dto.email.trim().toLowerCase();
    const firstName = dto.firstName.trim();
    const lastName = dto.lastName.trim();
    const phone = this.normalizePhone(dto.phone);
    const existingByEmail = await this.prisma.user.findUnique({ where: { email } });
    if (existingByEmail) throw new BadRequestException('Email already in use');
    const existingByPhone = await this.prisma.user.findFirst({ where: { phone } });
    if (existingByPhone) throw new BadRequestException('Phone already in use');
    const hashed = await bcrypt.hash(dto.password, 10);
    const { defaultMaxSessions: maxSessions, defaultMaxAppSessions: maxAppSessions } = await this.authSettings.get();
    try {
      const user = await this.prisma.user.create({
        data: { email, password: hashed, firstName, lastName, phone, role: 'USER', maxSessions, maxAppSessions },
      });
      return this.finishSignIn(user, ctx);
    } catch (err: any) {
      if (err?.code === 'P2002') throw new BadRequestException('Email or phone already in use');
      throw err;
    }
  }

  async login(dto: LoginDto, ctx: LoginContext = {}) {
    const email = dto.email.trim().toLowerCase();
    const user = await this.prisma.user.findUnique({ where: { email } });
    if (!user) throw new UnauthorizedException('ایمیل یا رمز عبور اشتباه است');
    if (user.disabled) throw new UnauthorizedException('حساب کاربری غیرفعال است');
    if (!user.password) throw new UnauthorizedException('رمز عبوری برای این حساب تنظیم نشده است');
    const valid = await bcrypt.compare(dto.password, user.password);
    if (!valid) throw new UnauthorizedException('ایمیل یا رمز عبور اشتباه است');
    return this.finishSignIn(user, ctx);
  }

  async loginByPhone(dto: LoginByPhoneDto, ctx: LoginContext = {}) {
    const phone = this.normalizePhone(dto.phone);
    const phoneAlt = phone.startsWith('98') ? '0' + phone.slice(2) : '98' + phone.slice(1);
    const user = await this.prisma.user.findFirst({ where: { OR: [{ phone }, { phone: phoneAlt }] } });
    if (!user) throw new UnauthorizedException('شماره موبایل یا رمز عبور اشتباه است');
    if (user.disabled) throw new UnauthorizedException('حساب کاربری غیرفعال است');
    if (!user.password) throw new UnauthorizedException('رمز عبوری برای این حساب تنظیم نشده است');
    const valid = await bcrypt.compare(dto.password, user.password);
    if (!valid) throw new UnauthorizedException('شماره موبایل یا رمز عبور اشتباه است');
    return this.finishSignIn(user, ctx);
  }

  /**
   * The password was right. Inside the trusted networks that is enough; anywhere else (when the setting is on) a code
   * sent on Bale is needed too, and no token is issued until `loginOtp` accepts it.
   */
  private async finishSignIn(user: SignInUser, ctx: LoginContext) {
    const settings = await this.authSettings.get();
    if (!settings.otpOutsideEnabled || ipInRanges(ctx.ip ?? '', settings.trustedRanges)) {
      return this.signUser(user.id, user.email, user.role, { ...ctx, maxSessions: user.maxSessions, maxAppSessions: user.maxAppSessions });
    }
    const phone = this.challengePhone(user.phone);
    const now = Date.now();
    await this.prisma.loginChallenge.deleteMany({ where: { createdAt: { lt: new Date(now - 60 * 60_000) } } });
    const recent = await this.prisma.loginChallenge.aggregate({ where: { userId: user.id }, _sum: { sends: true } });
    if ((recent._sum.sends ?? 0) >= 15) throw new ForbiddenException('تعداد درخواست کد زیاد است؛ یک ساعت دیگر دوباره تلاش کنید');
    const id = randomUUID();
    const code = this.makeOtp();
    const codeExpAt = new Date(now + CODE_MS);
    await this.prisma.loginChallenge.create({
      data: { id, userId: user.id, codeHash: this.hashCode(id, code), codeExpAt, expiresAt: new Date(now + CHALLENGE_MS), rememberMe: ctx.rememberMe ?? false },
    });
    try {
      await this.bale.sendOtp(phone, code);
    } catch (e) {
      await this.prisma.loginChallenge.delete({ where: { id } }).catch(() => undefined);
      throw e;
    }
    return { otpRequired: true, challengeId: id, phoneHint: this.phoneHint(phone), expiresAt: codeExpAt };
  }

  private challengePhone(phone: string | null): string {
    try {
      if (phone) return this.normalizePhone(phone);
    } catch { /* unusable number: same message as none */ }
    throw new ForbiddenException('ورود از بیرون شبکه سازمان به کد تأیید بله نیاز دارد، ولی شماره موبایل معتبری برای شما ثبت نشده است. با مدیر سامانه تماس بگیرید.');
  }

  private phoneHint(phone: string) {
    return `0${phone.slice(2, 5)}***${phone.slice(-4)}`;
  }

  private hashCode(id: string, code: string) {
    return createHash('sha256').update(`${id}:${code}`).digest('hex');
  }

  private async openChallenge(id: unknown) {
    const row = typeof id === 'string' ? await this.prisma.loginChallenge.findUnique({ where: { id } }) : null;
    if (!row || row.expiresAt.getTime() < Date.now()) throw new UnauthorizedException('مهلت ورود تمام شد؛ دوباره رمز عبور را وارد کنید');
    return row;
  }

  /** Second step of a sign-in from outside the trusted networks. */
  async loginOtp(id: unknown, otp: unknown, ctx: LoginContext = {}) {
    const row = await this.openChallenge(id);
    // Count the attempt before comparing, so parallel guesses cannot get past the limit.
    const counted = await this.prisma.loginChallenge.updateMany({ where: { id: row.id, attempts: { lt: MAX_CODE_ATTEMPTS } }, data: { attempts: { increment: 1 } } });
    if (!counted.count) throw new UnauthorizedException('تعداد تلاش‌ها زیاد شد؛ دوباره رمز عبور را وارد کنید');
    if (this.hashCode(row.id, String(otp ?? '').trim()) !== row.codeHash) throw new UnauthorizedException('کد تایید نادرست است');
    if (row.codeExpAt.getTime() < Date.now()) throw new UnauthorizedException('کد تایید منقضی شده است؛ کد تازه بگیرید');
    const used = await this.prisma.loginChallenge.deleteMany({ where: { id: row.id } }); // a code works once
    if (!used.count) throw new UnauthorizedException('این کد قبلاً استفاده شده است');
    const user = await this.prisma.user.findUnique({ where: { id: row.userId } });
    if (!user || user.disabled) throw new UnauthorizedException('حساب کاربری غیرفعال است');
    return this.signUser(user.id, user.email, user.role, {
      ...ctx, rememberMe: row.rememberMe, authMethod: 'password+otp', maxSessions: user.maxSessions, maxAppSessions: user.maxAppSessions,
    });
  }

  async resendLoginOtp(id: unknown) {
    const row = await this.openChallenge(id);
    const user = await this.prisma.user.findUnique({ where: { id: row.userId }, select: { phone: true } });
    const phone = this.challengePhone(user?.phone ?? null);
    const code = this.makeOtp();
    const codeExpAt = new Date(Math.min(Date.now() + CODE_MS, row.expiresAt.getTime()));
    const counted = await this.prisma.loginChallenge.updateMany({
      where: { id: row.id, sends: { lt: MAX_CODE_SENDS } }, data: { sends: { increment: 1 }, codeHash: this.hashCode(row.id, code), codeExpAt },
    });
    if (!counted.count) throw new ForbiddenException('کد بیش از این فرستاده نمی‌شود؛ دوباره رمز عبور را وارد کنید');
    await this.bale.sendOtp(phone, code);
    return { ok: true, expiresAt: codeExpAt };
  }

  /**
   * Called when the installed app or a phone browser opens: labels the session with the kind of client it runs in and
   * starts its (long) lifetime again, so a phone in use never has to sign in. Desktop browsers keep the lifetime they got.
   */
  async renew(auth: { userId: string; sessionId?: string }, ctx: LoginContext) {
    const session = auth.sessionId ? await this.prisma.session.findUnique({ where: { id: auth.sessionId } }) : null;
    if (!session || session.isRevoked || session.authMethod === 'impersonation') return { renewed: false };
    const clientType = this.clientType(ctx);
    if (clientType === 'WEB') return { renewed: false };
    const user = await this.prisma.user.findUnique({ where: { id: auth.userId } });
    if (!user || user.disabled) return { renewed: false };
    const settings = await this.authSettings.get();
    const ttlSec = clientType === 'APP' ? settings.appTtlSec : settings.mobileTtlSec;
    // Never shorten: a session signed in with a longer lifetime keeps it.
    const expiresAt = new Date(Math.max(Date.now() + ttlSec * 1000, session.expiresAt.getTime()));
    await this.sessions.relabel(session.id, clientType, expiresAt);
    if (session.clientType !== clientType) {
      this.sessions.enforceLimit(user.id, clientType === 'APP' ? user.maxAppSessions : user.maxSessions, session.id, clientType).catch(() => {});
    }
    const expires_in = Math.floor((expiresAt.getTime() - Date.now()) / 1000);
    const access_token = await this.jwt.signAsync(
      { sub: user.id, email: user.email, role: user.role, sid: session.id, gtv: settings.globalTokenVersion }, { expiresIn: expires_in },
    );
    return { renewed: true, access_token, expires_in };
  }

  private clientType(ctx: LoginContext): ClientType {
    if (ctx.isApp) return 'APP';
    const device = parseUserAgent(ctx.userAgent).deviceType;
    return device === 'mobile' || device === 'tablet' ? 'MOBILE' : 'WEB';
  }

  normalizePhone(input: string) {
    const digits = input.replace(/\D/g, '');
    if (digits.startsWith('98') && digits.length === 12) return digits;
    if (digits.startsWith('0') && digits.length === 11) return '98' + digits.slice(1);
    if (digits.length === 10) return '98' + digits;
    if (digits.startsWith('9') && digits.length === 10) return '98' + digits;
    throw new BadRequestException('Invalid phone number');
  }

  private makeOtp(): string {
    return randomInt(100000, 1000000).toString();
  }

  private messageTemplate(purpose: 'login' | 'forgot' | 'change' | 'signup', otp: string): string {
    if (purpose === 'login') return `کد ورود شما به حساب کاربری:\n${otp}\nلطفاً این کد را در صفحه ورود وارد کنید.\nاین کد فقط ۵ دقیقه اعتبار دارد.`;
    if (purpose === 'forgot') return `کد بازیابی رمز عبور شما:\n${otp}\nلطفاً این کد را در صفحه بازیابی رمز وارد کنید.\nتوجه: این کد فقط ۵ دقیقه معتبر است.`;
    if (purpose === 'signup') return `کد تأیید ثبت‌نام شما:\n${otp}\nبرای ادامه ثبت‌نام این کد را وارد کنید.\nاین کد ۵ دقیقه اعتبار دارد.`;
    return `برای تغییر رمز عبور، کد تأیید شما:\n${otp}\nلطفاً این کد را در بخش تغییر رمز وارد کنید.\nاین کد تنها ۵ دقیقه اعتبار دارد.`;
  }

  async sendOtp(dto: SendOtpDto) {
    const phone = this.normalizePhone(dto.phone);
    const verbose = (process.env.LOG_BALE_VERBOSE || '').toLowerCase() === 'true' || process.env.LOG_BALE_VERBOSE === '1';
    if (verbose) console.log(`[AUTH] sendOtp requested for ${phone} (purpose=${dto.purpose})`);
    const phoneAlt = phone.startsWith('98') ? '0' + phone.slice(2) : '98' + phone.slice(1);
    const existingUser = await this.prisma.user.findFirst({ where: { OR: [{ phone }, { phone: phoneAlt }] } });
    if (dto.purpose === 'signup') {
      if (existingUser) throw new BadRequestException('Phone already in use');
      if (verbose) console.log(`[AUTH] sendOtp permitted for unregistered phone ${phone} (purpose=signup)`);
    } else {
      if (!existingUser) throw new NotFoundException('کاربری با این شماره یافت نشد');
    }
    const cutoff = new Date(Date.now() - 60 * 60 * 1000);
    const count = await this.prisma.otp.count({ where: { phone, createdAt: { gt: cutoff } } as any });
    if (count >= 30) throw new ForbiddenException('OTP request limit reached');
    if (verbose) console.log(`[AUTH] OTPs sent in the last hour for ${phone}: ${count}`);

    const otp = this.makeOtp();
    const expiresAt = new Date(Date.now() + 60 * 1000); // 1 minute
    const otpRecord = await this.prisma.otp.create({ data: { phone, code: otp, expiresAt } });
    try {
      await this.bale.sendOtp(phone, otp);
    } catch (e) {
      // If the SMS send fails, remove the phantom OTP record so the user can retry cleanly
      await this.prisma.otp.delete({ where: { id: otpRecord.id } }).catch(() => {});
      throw e;
    }
    console.log(`[BALE${process.env.BALE_MOCK === 'true' ? '_MOCK' : ''}] OTP request accepted for ${phone}, expires at ${expiresAt.toISOString()}`);
    if (verbose) console.log('[AUTH] OTP created and stored; expiresAt:', expiresAt.toISOString());
    return { ok: true, expiresAt };
  }

  async verifyOtp(dto: VerifyOtpDto, ctx: LoginContext = {}) {
    const phone = this.normalizePhone(dto.phone);
    const phoneAlt = phone.startsWith('98') ? '0' + phone.slice(2) : '98' + phone.slice(1);
    const record = await this.prisma.otp.findFirst({
      where: { phone, code: dto.otp },
      orderBy: { createdAt: 'desc' },
    } as any);
    if (!record) throw new UnauthorizedException('کد تایید نامعتبر است');
    if (record.expiresAt.getTime() < Date.now()) throw new UnauthorizedException('کد تایید منقضی شده است');
    const user = await this.prisma.user.findFirst({ where: { OR: [{ phone }, { phone: phoneAlt }] } });
    if (!user) throw new UnauthorizedException('کد تایید نامعتبر است');
    if (user.disabled) throw new UnauthorizedException('حساب کاربری غیرفعال است');
    await this.prisma.otp.deleteMany({ where: { phone } });
    const result = await this.signUser(user.id, user.email, user.role, { ...ctx, rememberMe: false, maxSessions: user.maxSessions, maxAppSessions: user.maxAppSessions });
    return { ...result, user: { id: user.id, phone: user.phone, email: user.email } };
  }

  async forgotPassword(dto: ForgotPasswordDto) {
    const phone = this.normalizePhone(dto.phone);
    const phoneAlt = phone.startsWith('98') ? '0' + phone.slice(2) : '98' + phone.slice(1);
    const user = await this.prisma.user.findFirst({ where: { OR: [{ phone }, { phone: phoneAlt }] } });
    if (!user) throw new NotFoundException('کاربری با این شماره یافت نشد');
    const record = await this.prisma.otp.findFirst({
      where: { phone, code: dto.otp },
      orderBy: { createdAt: 'desc' },
    } as any);
    if (!record) throw new UnauthorizedException('کد تایید نامعتبر است');
    if (record.expiresAt.getTime() < Date.now()) throw new UnauthorizedException('کد تایید منقضی شده است');
    const hashed = await bcrypt.hash(dto.newPassword, 10);
    await this.prisma.user.update({ where: { id: user.id }, data: { password: hashed } });
    await this.prisma.otp.deleteMany({ where: { phone } });
    return { ok: true };
  }

  async changePassword(userId: string, dto: ChangePasswordDto) {
    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    if (!user || !user.phone) throw new NotFoundException('کاربر یافت نشد');
    const phone = user.phone;
    const record = await this.prisma.otp.findFirst({
      where: { phone, code: dto.otp },
      orderBy: { createdAt: 'desc' },
    } as any);
    if (!record) throw new UnauthorizedException('کد تایید نامعتبر است');
    if (record.expiresAt.getTime() < Date.now()) throw new UnauthorizedException('کد تایید منقضی شده است');
    const hashed = await bcrypt.hash(dto.newPassword, 10);
    // Increment tokenVersion to invalidate all existing tokens for this user
    await this.prisma.user.update({
      where: { id: user.id },
      data: { password: hashed, tokenVersion: { increment: 1 } },
    });
    await this.prisma.otp.deleteMany({ where: { phone } });
    // Revoke all active sessions for this user
    await this.sessions.revokeUserSessions(userId);
    return { ok: true };
  }

  /**
   * ADMIN signs in as another user ("ورود به‌جای کاربر") for support/troubleshooting. Issues a
   * 1-hour token on a separate session tagged authMethod='impersonation', never evicts the
   * target's own sessions, and writes an AuditLog row. Other admins and disabled accounts
   * can't be impersonated.
   */
  async impersonate(adminId: string, targetId: string, ctx: LoginContext = {}) {
    const [admin, target] = await Promise.all([
      this.prisma.user.findUnique({ where: { id: adminId }, select: { role: true, firstName: true, lastName: true } }),
      this.prisma.user.findUnique({ where: { id: targetId }, select: { id: true, email: true, role: true, disabled: true, firstName: true, lastName: true } }),
    ]);
    if (admin?.role !== 'ADMIN') throw new UnauthorizedException('فقط مدیر ارشد می‌تواند به‌جای کاربر وارد شود');
    if (!target) throw new UnauthorizedException('کاربر یافت نشد');
    if (target.role === 'ADMIN') throw new UnauthorizedException('ورود به‌جای مدیر ارشد مجاز نیست');
    if (target.disabled) throw new UnauthorizedException('این کاربر غیرفعال است');
    const tokens = await this.signUser(target.id, target.email, target.role, { ...ctx, authMethod: 'impersonation', ttlSec: 60 * 60, skipSessionLimit: true });
    await this.prisma.auditLog.create({
      data: {
        userId: target.id, adminId, action: 'IMPERSONATE', ipAddress: ctx.ip, userAgent: ctx.userAgent,
        details: { admin: `${admin.firstName} ${admin.lastName}`, target: `${target.firstName} ${target.lastName}` },
      },
    }).catch(() => undefined);
    return { ...tokens, user: { id: target.id, name: `${target.firstName} ${target.lastName}` } };
  }

  private async signUser(
    sub: string,
    email: string | null,
    role: string,
    ctx: LoginContext = {},
  ) {
    const settings = await this.authSettings.get();
    const clientType = this.clientType(ctx);
    const ttlSec = ctx.ttlSec ?? (clientType === 'APP' ? settings.appTtlSec
      : clientType === 'MOBILE' ? settings.mobileTtlSec
        : ctx.rememberMe ? settings.rememberMeTtlSec : settings.accessTokenTtlSec);
    const sessionId = randomUUID();
    const issuedAt = new Date();
    const expiresAt = new Date(issuedAt.getTime() + ttlSec * 1000);

    // Embed session ID and global token version in JWT so strategy can validate both
    const token = await this.jwt.signAsync(
      { sub, email, role, sid: sessionId, gtv: settings.globalTokenVersion },
      { expiresIn: ttlSec },
    );

    // Parse user-agent for device info
    const ua = parseUserAgent(ctx.userAgent);

    // Session must be written before returning the token; otherwise the client
    // can call /auth/me before the record exists and receive a spurious 401.
    await this.sessions.createSession({
      userId: sub,
      sessionId,
      expiresAt,
      ipAddress: ctx.ip,
      userAgent: ctx.userAgent,
      deviceType: ua.deviceType,
      deviceModel: ua.deviceModel,
      browser: ua.browser,
      browserVersion: ua.browserVersion,
      os: ua.os,
      platform: ua.platform,
      rememberMe: ctx.rememberMe ?? false,
      authMethod: ctx.authMethod ?? 'password',
      clientType,
    });

    // Evict oldest sessions beyond the per-user limit (non-blocking — don't await). App and browser are counted apart.
    const limit = (clientType === 'APP' ? ctx.maxAppSessions : ctx.maxSessions) ?? 1;
    if (!ctx.skipSessionLimit) this.sessions.enforceLimit(sub, limit, sessionId, clientType).catch(() => {});

    return { access_token: token, expires_in: ttlSec };
  }
}
