import { Controller, Get, NotFoundException, Param, Query, Req, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../auth/jwt.guard';
import { RolesGuard } from '../auth/roles.guard';
import { Roles } from '../auth/roles.decorator';
import { PrismaService } from '../../prisma/prisma.service';

// Read-only oversight of every conversation, ADMIN only. Opening a conversation is written to the
// audit log so reading other people's chats is itself traceable.
@Controller('messaging/admin')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('ADMIN')
export class ChatMonitorController {
  constructor(private prisma: PrismaService) {}

  @Get('conversations')
  async list(@Query('q') q?: string, @Query('type') type?: string, @Query('userId') userId?: string, @Query('page') page = '1') {
    const take = 30, skip = (Math.max(1, +page || 1) - 1) * take;
    const and: any[] = [];
    if (type === 'DIRECT' || type === 'GROUP') and.push({ type });
    if (userId) and.push({ members: { some: { userId } } });
    const term = (q || '').trim();
    if (term) {
      and.push({ OR: [
        { name: { contains: term, mode: 'insensitive' } },
        { members: { some: { user: { OR: [{ firstName: { contains: term, mode: 'insensitive' } }, { lastName: { contains: term, mode: 'insensitive' } }] } } } },
      ] });
    }
    const where = and.length ? { AND: and } : {};
    const [total, rows] = await Promise.all([
      this.prisma.chatConversation.count({ where }),
      this.prisma.chatConversation.findMany({
        where, orderBy: { updatedAt: 'desc' }, skip, take,
        include: {
          members: { select: { user: { select: { id: true, firstName: true, lastName: true } } } },
          _count: { select: { messages: true } },
          messages: { orderBy: { createdAt: 'desc' }, take: 1, select: { content: true, type: true, createdAt: true, sender: { select: { firstName: true, lastName: true } } } },
        },
      }),
    ]);
    return {
      total, page: +page || 1, pageSize: take,
      rows: rows.map((c) => ({
        id: c.id, type: c.type, name: c.name, updatedAt: c.updatedAt, messageCount: c._count.messages,
        members: c.members.map((m) => ({ id: m.user.id, name: `${m.user.firstName} ${m.user.lastName}`.trim() })),
        last: c.messages[0] ? { content: c.messages[0].type === 'TEXT' ? c.messages[0].content : 'فایل/رسانه', at: c.messages[0].createdAt, sender: `${c.messages[0].sender.firstName} ${c.messages[0].sender.lastName}`.trim() } : null,
      })),
    };
  }

  @Get('conversations/:id/messages')
  async messages(@Req() req: any, @Param('id') id: string, @Query('before') before?: string) {
    const conv = await this.prisma.chatConversation.findUnique({
      where: { id },
      select: { id: true, type: true, name: true, members: { select: { user: { select: { id: true, firstName: true, lastName: true } } } } },
    });
    if (!conv) throw new NotFoundException('گفتگو یافت نشد');
    const rows = await this.prisma.chatMessage.findMany({
      where: { conversationId: id, ...(before ? { createdAt: { lt: new Date(before) } } : {}) },
      orderBy: { createdAt: 'desc' }, take: 50,
      select: {
        id: true, type: true, content: true, isEdited: true, isDeleted: true, createdAt: true,
        sender: { select: { id: true, firstName: true, lastName: true } },
        attachments: { select: { id: true, name: true, url: true, type: true, size: true } },
        replyTo: { select: { content: true, sender: { select: { firstName: true, lastName: true } } } },
      },
    });
    if (!before) {
      await this.prisma.auditLog.create({
        data: { adminId: req.user.id, userId: req.user.id, action: 'CHAT_ADMIN_VIEW', details: { conversationId: id, members: conv.members.map((m) => m.user.id) } },
      }).catch(() => undefined);
    }
    return {
      conversation: { id: conv.id, type: conv.type, name: conv.name, members: conv.members.map((m) => ({ id: m.user.id, name: `${m.user.firstName} ${m.user.lastName}`.trim() })) },
      messages: rows.reverse().map((m) => ({ ...m, senderName: `${m.sender.firstName} ${m.sender.lastName}`.trim() })),
      hasMore: rows.length === 50,
    };
  }
}
