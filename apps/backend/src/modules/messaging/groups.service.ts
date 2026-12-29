import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { MessagesService } from './messages.service';
import { MessagingGateway } from './messaging.gateway';

type GroupRole = 'OWNER' | 'ADMIN' | 'MEMBER';
const RANK: Record<string, number> = { OWNER: 2, ADMIN: 1, MEMBER: 0 };
const MAX_MEMBERS = 200;
const MAX_FORWARD_MESSAGES = 30;
const MAX_FORWARD_TARGETS = 20;

const fullName = (u?: { firstName: string | null; lastName: string | null } | null) =>
  [u?.firstName, u?.lastName].filter(Boolean).join(' ') || 'کاربر';
const idList = (v: unknown, field: string): string[] => {
  if (v === undefined || v === null) return [];
  if (!Array.isArray(v) || v.some((x) => typeof x !== 'string' || !x)) throw new BadRequestException(`${field} نامعتبر است`);
  return [...new Set(v as string[])];
};

/**
 * Group chats and forwarding. The role lives in ChatMember.role: one OWNER (the creator), any number of ADMINs, and
 * MEMBERs. Admins rename the group and add or remove members; only the owner appoints admins. Each change is written
 * into the chat as a SYSTEM message, so everybody can see who did what.
 */
@Injectable()
export class GroupsService {
  constructor(private prisma: PrismaService, private msgs: MessagesService, private gateway: MessagingGateway) {}

  async create(actorId: string, body: { name?: unknown; userIds?: unknown }) {
    const name = this.cleanName(body?.name);
    const ids = idList(body?.userIds, 'فهرست اعضا').filter((id) => id !== actorId);
    if (!ids.length) throw new BadRequestException('دست‌کم یک عضو انتخاب کنید');
    if (ids.length + 1 > MAX_MEMBERS) throw new BadRequestException(`گروه حداکثر ${MAX_MEMBERS} عضو می‌تواند داشته باشد`);
    await this.activeUsers(ids);
    const conv = await this.prisma.chatConversation.create({
      data: {
        type: 'GROUP',
        name,
        members: { create: [{ userId: actorId, role: 'OWNER' }, ...ids.map((userId) => ({ userId, role: 'MEMBER' }))] },
      },
      select: { id: true },
    });
    [actorId, ...ids].forEach((id) => this.gateway.joinAllSockets(id, conv.id));
    await this.note(conv.id, actorId, `${await this.nameOf(actorId)} گروه «${name}» را ساخت`);
    this.gateway.pushGroupInvite(ids, conv.id, name);
    return { id: conv.id };
  }

  async rename(actorId: string, convId: string, rawName: unknown) {
    const { conv } = await this.requireRole(convId, actorId, 'ADMIN');
    const name = this.cleanName(rawName);
    if (name === conv.name) return { ok: true };
    await this.prisma.chatConversation.update({ where: { id: convId }, data: { name } });
    await this.note(convId, actorId, `${await this.nameOf(actorId)} نام گروه را به «${name}» تغییر داد`);
    return { ok: true };
  }

  async addMembers(actorId: string, convId: string, rawIds: unknown) {
    const { conv } = await this.requireRole(convId, actorId, 'ADMIN');
    const present = new Set(conv.members.map((m) => m.userId));
    const ids = idList(rawIds, 'فهرست اعضا').filter((id) => !present.has(id));
    if (!ids.length) throw new BadRequestException('عضو جدیدی انتخاب نشده است');
    if (present.size + ids.length > MAX_MEMBERS) throw new BadRequestException(`گروه حداکثر ${MAX_MEMBERS} عضو می‌تواند داشته باشد`);
    const users = await this.activeUsers(ids);
    // lastReadAt: a newcomer can read the history, but it does not count as unread for them.
    await this.prisma.chatMember.createMany({
      data: ids.map((userId) => ({ conversationId: convId, userId, role: 'MEMBER', lastReadAt: new Date() })),
      skipDuplicates: true,
    });
    ids.forEach((id) => this.gateway.joinAllSockets(id, convId));
    await this.note(convId, actorId, `${await this.nameOf(actorId)}، ${users.map(fullName).join('، ')} را به گروه اضافه کرد`);
    this.gateway.pushGroupInvite(ids, convId, conv.name ?? 'گروه');
    return { ok: true };
  }

  /** Removes someone else (admins) or yourself (anyone). A leaving owner hands the group to the next in line. */
  async removeMember(actorId: string, convId: string, userId: string) {
    const { conv, role } = await this.requireRole(convId, actorId, 'MEMBER');
    const target = conv.members.find((m) => m.userId === userId);
    if (!target) throw new NotFoundException('این کاربر عضو گروه نیست');
    const leaving = userId === actorId;
    if (!leaving && (RANK[role] < RANK.ADMIN || RANK[role] <= RANK[target.role])) throw new ForbiddenException('اجازه‌ی حذف این عضو را ندارید');

    const heir = leaving && role === 'OWNER'
      ? conv.members.filter((m) => m.userId !== userId).sort((a, b) => (RANK[b.role] ?? 0) - (RANK[a.role] ?? 0) || a.joinedAt.getTime() - b.joinedAt.getTime())[0]
      : undefined;
    await this.prisma.$transaction([
      this.prisma.chatMember.delete({ where: { conversationId_userId: { conversationId: convId, userId } } }),
      ...(heir ? [this.prisma.chatMember.update({ where: { id: heir.id }, data: { role: 'OWNER' } })] : []),
    ]);
    await this.gateway.leaveAllSockets(userId, convId);
    this.gateway.notifyUser(userId, 'conversation:removed', { conversationId: convId });
    const actor = await this.nameOf(actorId);
    const text = leaving ? `${actor} گروه را ترک کرد` : `${actor}، ${await this.nameOf(userId)} را از گروه حذف کرد`;
    await this.note(convId, actorId, heir ? `${text}؛ ${await this.nameOf(heir.userId)} مالک گروه شد` : text);
    return { ok: true };
  }

  async setRole(actorId: string, convId: string, userId: string, role: unknown) {
    const { conv } = await this.requireRole(convId, actorId, 'OWNER');
    if (role !== 'ADMIN' && role !== 'MEMBER') throw new BadRequestException('نقش نامعتبر است');
    const target = conv.members.find((m) => m.userId === userId);
    if (!target) throw new NotFoundException('این کاربر عضو گروه نیست');
    if (target.role === 'OWNER') throw new BadRequestException('نقش مالک گروه قابل تغییر نیست');
    if (target.role === role) return { ok: true };
    await this.prisma.chatMember.update({ where: { id: target.id }, data: { role } });
    await this.note(convId, actorId, `${await this.nameOf(userId)} ${role === 'ADMIN' ? 'مدیر گروه شد' : 'دیگر مدیر گروه نیست'}`);
    return { ok: true };
  }

  /**
   * Copies messages, with their files, into other conversations. The sender must be a member of the source and of
   * every target. "Forwarded from" always names the original writer, also when a forwarded message is forwarded again.
   */
  async forward(actorId: string, body: { messageIds?: unknown; conversationIds?: unknown }) {
    const messageIds = idList(body?.messageIds, 'پیام‌ها');
    const targets = idList(body?.conversationIds, 'گفتگوها');
    if (!messageIds.length || !targets.length) throw new BadRequestException('پیام و مقصد را انتخاب کنید');
    if (messageIds.length > MAX_FORWARD_MESSAGES) throw new BadRequestException(`هر بار حداکثر ${MAX_FORWARD_MESSAGES} پیام فوروارد می‌شود`);
    if (targets.length > MAX_FORWARD_TARGETS) throw new BadRequestException(`هر بار حداکثر ${MAX_FORWARD_TARGETS} گفتگو انتخاب کنید`);

    const source = await this.prisma.chatMessage.findMany({
      where: { id: { in: messageIds }, isDeleted: false, type: { not: 'SYSTEM' }, conversation: { members: { some: { userId: actorId } } } },
      include: { attachments: true, sender: { select: { id: true, firstName: true, lastName: true } } },
      orderBy: { createdAt: 'asc' },
    });
    if (source.length !== messageIds.length) throw new NotFoundException('بعضی از پیام‌ها پیدا نشدند یا حذف شده‌اند');
    const allowed = await this.prisma.chatMember.count({ where: { userId: actorId, conversationId: { in: targets } } });
    if (allowed !== targets.length) throw new ForbiddenException('عضو یکی از گفتگوهای مقصد نیستید');

    for (const conversationId of targets) {
      for (const m of source) {
        const original = (m.metadata as any)?.forwardedFrom ?? { id: m.sender.id, name: fullName(m.sender) };
        const msg = await this.msgs.create({
          conversationId,
          senderId: actorId,
          content: m.content ?? undefined,
          type: m.type,
          metadata: { forwardedFrom: original },
          attachments: m.attachments.map((a) => ({ url: a.url, name: a.name, size: a.size, mimeType: a.mimeType ?? '', type: a.type })),
        });
        this.gateway.announceMessage(conversationId, actorId, msg);
      }
    }
    return { ok: true, count: source.length * targets.length };
  }

  private cleanName(raw: unknown) {
    const name = typeof raw === 'string' ? raw.replace(/\s+/g, ' ').trim() : '';
    if (name.length < 2 || name.length > 60) throw new BadRequestException('نام گروه باید بین ۲ تا ۶۰ نویسه باشد');
    return name;
  }

  private async activeUsers(ids: string[]) {
    const users = await this.prisma.user.findMany({ where: { id: { in: ids }, disabled: false }, select: { id: true, firstName: true, lastName: true } });
    if (users.length !== ids.length) throw new BadRequestException('بعضی از کاربران پیدا نشدند یا غیرفعال هستند');
    return users;
  }

  private async nameOf(userId: string) {
    return fullName(await this.prisma.user.findUnique({ where: { id: userId }, select: { firstName: true, lastName: true } }));
  }

  private async requireRole(convId: string, userId: string, min: GroupRole) {
    const conv = await this.prisma.chatConversation.findUnique({ where: { id: convId }, include: { members: true } });
    const role = conv?.members.find((m) => m.userId === userId)?.role;
    if (!conv || role === undefined) throw new ForbiddenException('عضو این گفتگو نیستید');
    if (conv.type !== 'GROUP') throw new BadRequestException('این گفتگو گروه نیست');
    if ((RANK[role] ?? 0) < RANK[min]) throw new ForbiddenException(min === 'OWNER' ? 'فقط مالک گروه این اجازه را دارد' : 'فقط مدیران گروه این اجازه را دارند');
    return { conv, role };
  }

  /** A line in the chat about the group itself. Members reload the conversation; nobody's phone rings for it. */
  private async note(convId: string, actorId: string, content: string) {
    const msg = await this.msgs.create({ conversationId: convId, senderId: actorId, type: 'SYSTEM', content });
    this.gateway.notifyConversation(convId, 'message:new', msg);
    this.gateway.notifyConversation(convId, 'conversation:updated', { conversationId: convId });
  }
}
