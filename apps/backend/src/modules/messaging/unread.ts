import type { PrismaService } from '../../prisma/prisma.service';

/** Same rule as the conversation list: nothing from before lastReadAt (e.g. history from before joining a group). */
export async function countUnreadMessages(prisma: PrismaService, userId: string): Promise<number> {
  const memberships = await prisma.chatMember.findMany({ where: { userId }, select: { conversationId: true, lastReadAt: true } });
  if (!memberships.length) return 0;
  return prisma.chatMessage.count({
    where: {
      OR: memberships.map((m) => ({ conversationId: m.conversationId, ...(m.lastReadAt ? { createdAt: { gt: m.lastReadAt } } : {}) })),
      senderId: { not: userId },
      type: { not: 'SYSTEM' },
      isDeleted: false,
      readBy: { none: { userId } },
    },
  });
}
