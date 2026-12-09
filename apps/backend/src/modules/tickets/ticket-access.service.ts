import { Injectable } from '@nestjs/common';
import { Role } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';

export type TicketAccess = {
  /** may open the ticket and read the public conversation */
  canView: boolean;
  /** may post replies (staff-level: internal notes included) */
  canReply: boolean;
  /** may read internal notes / internal events */
  seesInternal: boolean;
};

type AccessUser = { id: string; role: Role };

/**
 * Per-department ticket access list (TicketDeptMember: canView / canReply) layered on top of the
 * role-based rules. Membership only ADDS access; it never removes what a role/requester/assignee already has.
 */
@Injectable()
export class TicketAccessService {
  constructor(private prisma: PrismaService) {}

  /** departmentId -> flags, for every department whose ticket access list contains this user. */
  async deptGrants(userId: string): Promise<Map<string, { canView: boolean; canReply: boolean }>> {
    const rows = await this.prisma.ticketDeptMember.findMany({
      where: { userId, config: { isEnabled: true } },
      select: { canView: true, canReply: true, config: { select: { departmentId: true } } },
    });
    const map = new Map<string, { canView: boolean; canReply: boolean }>();
    for (const r of rows) {
      // replying implies seeing
      map.set(r.config.departmentId, { canView: r.canView || r.canReply, canReply: r.canReply });
    }
    return map;
  }

  /** Department ids whose tickets this user may see through the access list. */
  async viewableDeptIds(userId: string): Promise<string[]> {
    const grants = await this.deptGrants(userId);
    return [...grants.entries()].filter(([, g]) => g.canView).map(([id]) => id);
  }

  async forTicket(
    ticket: { departmentId: string; requesterId: string; assigneeId?: string | null; ccUserIds?: string[] },
    user: AccessUser,
  ): Promise<TicketAccess> {
    if (user.role === Role.ADMIN || user.role === Role.MANAGER) {
      return { canView: true, canReply: true, seesInternal: true };
    }
    const grant = (await this.deptGrants(user.id)).get(ticket.departmentId);
    const isRequester = ticket.requesterId === user.id;
    const isAssignee = ticket.assigneeId === user.id;
    const isCc = !!ticket.ccUserIds?.includes(user.id);

    const canReply = !!grant?.canReply || isRequester || isAssignee;
    const canView = canReply || !!grant?.canView || isCc;
    return { canView, canReply, seesInternal: !!grant?.canReply };
  }
}
