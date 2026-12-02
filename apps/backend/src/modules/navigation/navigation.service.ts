import { BadRequestException, Injectable } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';

export type NavOverrideInput = { itemId?: unknown; label?: unknown; icon?: unknown };

const ID_RE = /^[A-Za-z0-9._-]{1,100}$/;
const ICON_RE = /^[A-Za-z0-9]{1,40}$/;
const MAX_LABEL = 40;
const MAX_ITEMS = 300;

@Injectable()
export class NavigationService {
  constructor(private readonly prisma: PrismaService) {}

  list() {
    return this.prisma.navigationOverride.findMany({
      select: { itemId: true, label: true, icon: true },
      orderBy: { itemId: 'asc' },
    });
  }

  /**
   * Replaces all overrides with the given set (the admin page always sends the full state).
   * Entries that do not customise anything are not stored, so removing a customisation
   * restores the built-in label and icon.
   */
  async replace(items: NavOverrideInput[], adminId: string, ip?: string, userAgent?: string) {
    if (!Array.isArray(items)) throw new BadRequestException('فرمت داده نامعتبر است');
    if (items.length > MAX_ITEMS) throw new BadRequestException('تعداد موارد بیش از حد مجاز است');

    const clean = new Map<string, { label: string | null; icon: string | null }>();
    for (const raw of items) {
      const itemId = typeof raw?.itemId === 'string' ? raw.itemId.trim() : '';
      if (!ID_RE.test(itemId)) throw new BadRequestException('شناسه گزینه نامعتبر است');
      const label = typeof raw.label === 'string' ? raw.label.trim().slice(0, MAX_LABEL) : '';
      const icon = typeof raw.icon === 'string' ? raw.icon.trim() : '';
      if (icon && !ICON_RE.test(icon)) throw new BadRequestException('نام آیکون نامعتبر است');
      if (!label && !icon) continue;
      clean.set(itemId, { label: label || null, icon: icon || null });
    }

    const ids = [...clean.keys()];
    await this.prisma.$transaction([
      this.prisma.navigationOverride.deleteMany({ where: { itemId: { notIn: ids } } }),
      ...ids.map(itemId => {
        const v = clean.get(itemId)!;
        return this.prisma.navigationOverride.upsert({
          where: { itemId },
          create: { itemId, ...v, updatedBy: adminId },
          update: { ...v, updatedBy: adminId },
        });
      }),
    ]);

    await this.prisma.auditLog.create({
      data: {
        adminId,
        action: 'NAVIGATION_UPDATE',
        ipAddress: ip ?? null,
        userAgent: userAgent ?? null,
        details: { customised: ids.length },
      },
    }).catch(() => { /* audit failure must not block the change */ });

    return this.list();
  }
}
