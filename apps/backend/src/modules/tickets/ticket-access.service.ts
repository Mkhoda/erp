import { Injectable } from '@nestjs/common';
import { Role, TicketStatus } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';

export type TicketAccess = {
  /** may open the ticket and read the public conversation */
  canView: boolean;
  /** may post replies (staff-level: internal notes included) */
  canReply: boolean;
  /** may read internal notes / internal events */
  seesInternal: boolean;
  /** may take it from the department's queue (open and nobody has it) */
  canClaim: boolean;
  /** has it on their desk: may change its status or put it back in the queue */
  isHandler: boolean;
};

/** Still being handled: not resolved, closed, cancelled or rejected. */
export const OPEN_STATUSES: TicketStatus[] = ['OPEN', 'ASSIGNED', 'IN_PROGRESS', 'WAITING_USER', 'USER_REPLIED', 'REOPENED'];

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

  /** The user's own departments: the primary one plus memberships. */
  async ownDeptIds(userId: string): Promise<string[]> {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { departmentId: true, userDepartments: { select: { departmentId: true } } },
    });
    if (!user) return [];
    const ids = user.userDepartments.map((d) => d.departmentId);
    if (user.departmentId) ids.push(user.departmentId);
    return [...new Set(ids)];
  }

  /** Departments whose queue the user works on: their own and those that granted them access. null = all (admin). */
  async queueDeptIds(user: AccessUser): Promise<string[] | null> {
    if (user.role === Role.ADMIN) return null;
    const [own, granted] = await Promise.all([this.ownDeptIds(user.id), this.viewableDeptIds(user.id)]);
    return [...new Set([...own, ...granted])];
  }

  async forTicket(
    ticket: { status: TicketStatus; departmentId: string; requesterId: string; assigneeId?: string | null; ccUserIds?: string[] },
    user: AccessUser,
  ): Promise<TicketAccess> {
    const depts = await this.queueDeptIds(user);
    const inQueueDept = !depts || depts.includes(ticket.departmentId);
    const canClaim = inQueueDept && !ticket.assigneeId && OPEN_STATUSES.includes(ticket.status);
    const isHandler = ticket.assigneeId === user.id;
    if (user.role === Role.ADMIN || user.role === Role.MANAGER) {
      return { canView: true, canReply: true, seesInternal: true, canClaim, isHandler };
    }
    const grant = (await this.deptGrants(user.id)).get(ticket.departmentId);
    const isRequester = ticket.requesterId === user.id;
    const isCc = !!ticket.ccUserIds?.includes(user.id);

    const canReply = !!grant?.canReply || isRequester || isHandler;
    const canView = canReply || !!grant?.canView || isCc || inQueueDept;
    return { canView, canReply, seesInternal: !!grant?.canReply || (isHandler && !isRequester), canClaim, isHandler };
  }
}
