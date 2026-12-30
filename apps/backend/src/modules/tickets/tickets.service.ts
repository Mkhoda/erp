import { Injectable, NotFoundException, ForbiddenException, BadRequestException, ConflictException } from '@nestjs/common';
import { PushService } from '../push/push.service';
import { PrismaService } from '../../prisma/prisma.service';
import { TicketStatus, TicketPriority, Role } from '@prisma/client';
import { SlaService } from './sla.service';
import { OPEN_STATUSES, TicketAccessService } from './ticket-access.service';
import { CreateTicketDto, UpdateTicketDto, AssignTicketDto, TransferTicketDto, TicketBoardDto, TicketFilterDto } from './dto/ticket.dto';
import { OTHER_CATEGORY_NAME } from './categories.service';
import { promises as fsp } from 'fs';
import { basename, join } from 'path';

const TICKET_INCLUDE = {
  department: { select: { id: true, name: true } },
  category: { select: { id: true, name: true, slaFirstResponseHours: true, slaResolutionHours: true } },
  requester: { select: { id: true, firstName: true, lastName: true, phone: true, email: true } },
  assignee: { select: { id: true, firstName: true, lastName: true, phone: true } },
  relatedUser: { select: { id: true, firstName: true, lastName: true } },
  _count: { select: { comments: true, attachments: true } },
  slaMetric: true,
} as const;

const STATUS_FA: Record<TicketStatus, string> = {
  OPEN: 'باز',
  ASSIGNED: 'تخصیص داده شده',
  IN_PROGRESS: 'در حال بررسی',
  WAITING_USER: 'منتظر کاربر',
  USER_REPLIED: 'کاربر پاسخ داد',
  RESOLVED: 'حل شده',
  CLOSED: 'بسته شده',
  CANCELLED: 'لغو شده',
  REJECTED: 'رد شده',
  REOPENED: 'بازگشایی شده',
};

@Injectable()
export class TicketsService {
  constructor(
    private prisma: PrismaService,
    private sla: SlaService,
    private access: TicketAccessService,
    private push: PushService,
  ) {}

  /** Which tickets this user may see. Shared by the lists and the open-ticket badge. */
  async scopeWhere(requestUser: { id: string; role: Role; departmentId?: string | null }): Promise<any> {
    const where: any = {};

    // Departments whose tickets this user may see through the per-department access list
    const grantedDeptIds = await this.access.viewableDeptIds(requestUser.id);

    // MANAGER can only see their department's tickets (plus departments that granted them access)
    if (requestUser.role === Role.MANAGER) {
      const deptIds = await this.access.ownDeptIds(requestUser.id);
      where.departmentId = { in: [...new Set([...deptIds, ...grantedDeptIds])] };
    }
    // USER/EXPERT sees their own tickets, plus every ticket of departments that granted them access
    if (requestUser.role === Role.USER || requestUser.role === Role.EXPERT) {
      where.AND = [{
        OR: [
          { requesterId: requestUser.id },
          ...(grantedDeptIds.length ? [{ departmentId: { in: grantedDeptIds } }] : []),
        ],
      }];
    }
    return where;
  }

  /** Sidebar badge: what waits for this person, i.e. their own desk plus the unassigned tickets they can take. */
  async openCount(user: { id: string; role: Role }) {
    const depts = await this.access.queueDeptIds(user);
    const w = this.boardWhere(user.id, depts);
    return { count: await this.prisma.ticket.count({ where: { OR: [w.inbox.open, w.dept.free!] } }) };
  }

  /** Filters of the "my tickets" page: what is on my desk, what I sent, and my departments' queue. */
  private boardWhere(me: string, depts: string[] | null) {
    const open = { status: { in: OPEN_STATUSES } };
    const done = { status: { notIn: OPEN_STATUSES } };
    const waiting = { requesterId: me, status: TicketStatus.WAITING_USER };
    const dept = depts ? { departmentId: { in: depts } } : {};
    return {
      inbox: { open: { OR: [{ ...open, assigneeId: me }, waiting] }, waiting, done: { ...done, assigneeId: me } },
      mine: { open: { ...open, requesterId: me }, waiting, done: { ...done, requesterId: me } },
      dept: {
        open: { ...open, ...dept }, free: { ...open, ...dept, assigneeId: null },
        taken: { ...open, ...dept, AND: [{ assigneeId: { not: null } }, { assigneeId: { not: me } }] }, done: { ...done, ...dept },
      },
    } as Record<TicketBoardDto['scope'], Partial<Record<NonNullable<TicketBoardDto['state']>, any>>>;
  }

  /** One list of the "my tickets" page, with the numbers shown on its tabs and filters. */
  async board(q: TicketBoardDto, user: { id: string; role: Role }) {
    const depts = await this.access.queueDeptIds(user);
    const all = this.boardWhere(user.id, depts);
    const states = all[q.scope];
    const state = q.state && states[q.state] ? q.state : 'open';
    const search = q.search?.trim();
    const where = search ? { AND: [states[state], this.searchWhere(search)] } : states[state];
    const page = q.page ?? 1;
    const limit = 25;
    const count = (w: any) => this.prisma.ticket.count({ where: w });
    const keys = Object.keys(states) as (keyof typeof states)[];
    const [inbox, mine, free, stateCounts, total, rows] = await Promise.all([
      count(all.inbox.open), count(all.mine.open), count(all.dept.free),
      Promise.all(keys.map((k) => count(states[k]))),
      count(where),
      this.prisma.ticket.findMany({
        where,
        select: {
          id: true, number: true, title: true, status: true, priority: true, isOverSla: true, createdAt: true, updatedAt: true,
          assigneeId: true, requesterId: true,
          category: { select: { name: true } }, department: { select: { name: true } },
          requester: { select: { firstName: true, lastName: true } }, assignee: { select: { firstName: true, lastName: true } },
          _count: { select: { comments: { where: { isDeleted: false, isInternal: false } } } },
        },
        orderBy: [{ isOverSla: 'desc' }, { updatedAt: 'desc' }, { id: 'asc' }],
        skip: (page - 1) * limit, take: limit,
      }),
    ]);
    return {
      tabs: { inbox, mine, free, hasDept: !depts || depts.length > 0 },
      states: Object.fromEntries(keys.map((k, i) => [k, stateCounts[i]])),
      state, page, limit, total,
      rows: rows.map((r) => ({ ...r, canClaim: !r.assigneeId && OPEN_STATUSES.includes(r.status) && q.scope === 'dept' })),
    };
  }

  private searchWhere(search: string) {
    // Persian digits too: numbers are shown that way on the page
    const n = parseInt(search.replace(/[۰-۹]/g, (d) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d))).replace(/\D/g, ''), 10);
    const has = { contains: search, mode: 'insensitive' as const };
    return {
      OR: [
        { description: has }, { title: has }, { category: { name: has } },
        ...(n && n < 2 ** 31 ? [{ number: n }] : []),
        ...['requester', 'assignee'].map((who) => ({ [who]: { OR: [{ firstName: has }, { lastName: has }] } })),
      ],
    };
  }

  /** "I'll take it": puts an unassigned ticket of the user's departments on their own desk. */
  async claim(id: string, user: { id: string; role: Role }) {
    const ticket = await this.prisma.ticket.findUnique({ where: { id } });
    if (!ticket) throw new NotFoundException('تیکت پیدا نشد');
    if (ticket.assigneeId === user.id) return { ok: true };
    const access = await this.access.forTicket(ticket, user);
    if (!access.canView) throw new ForbiddenException('دسترسی ندارید');
    if (ticket.assigneeId) throw new ConflictException('همکار دیگری این تیکت را برداشته است');
    if (!access.canClaim) throw new ForbiddenException('این تیکت را نمی‌توانید بردارید');
    const fresh = ticket.status === TicketStatus.OPEN || ticket.status === TicketStatus.REOPENED;
    // Conditional update: of two people pressing at the same time only one gets it.
    const { count } = await this.prisma.ticket.updateMany({
      where: { id, assigneeId: null, status: ticket.status },
      data: { assigneeId: user.id, ...(fresh ? { status: TicketStatus.ASSIGNED } : {}) },
    });
    if (!count) throw new ConflictException('همکار دیگری این تیکت را برداشته است');
    await this.prisma.ticketEvent.create({ data: { ticketId: id, actorId: user.id, type: 'ASSIGNED', meta: { from: null, to: user.id, self: true } } });
    return { ok: true };
  }

  /** Puts a ticket on the user's desk back in the department's queue. */
  async release(id: string, user: { id: string; role: Role }) {
    const ticket = await this.prisma.ticket.findUnique({ where: { id } });
    if (!ticket) throw new NotFoundException('تیکت پیدا نشد');
    if (ticket.assigneeId !== user.id || !OPEN_STATUSES.includes(ticket.status)) throw new ForbiddenException('این تیکت در دست شما نیست');
    const { count } = await this.prisma.ticket.updateMany({
      where: { id, assigneeId: user.id },
      data: { assigneeId: null, ...(ticket.status === TicketStatus.ASSIGNED ? { status: TicketStatus.OPEN } : {}) },
    });
    if (count) await this.prisma.ticketEvent.create({ data: { ticketId: id, actorId: user.id, type: 'RELEASED' } });
    return { ok: true };
  }

  async findAll(filter: TicketFilterDto, requestUser: { id: string; role: Role; departmentId?: string | null }) {
    const where: any = await this.scopeWhere(requestUser);

    if (filter.departmentId) where.departmentId = filter.departmentId;
    if (filter.categoryId) where.categoryId = filter.categoryId;
    if (filter.status) where.status = filter.status;
    if (filter.priority) where.priority = filter.priority;
    if (filter.requesterId) where.requesterId = filter.requesterId;
    if (filter.assigneeId) where.assigneeId = filter.assigneeId;
    if (filter.isOverSla !== undefined) where.isOverSla = filter.isOverSla;
    if (filter.dateFrom || filter.dateTo) {
      where.createdAt = {};
      if (filter.dateFrom) where.createdAt.gte = new Date(filter.dateFrom);
      if (filter.dateTo) where.createdAt.lte = new Date(filter.dateTo);
    }
    if (filter.search) {
      const n = parseInt(filter.search.replace(/\D/g, ''), 10);
      where.OR = [
        { description: { contains: filter.search, mode: 'insensitive' } },
        { title: { contains: filter.search, mode: 'insensitive' } },
        ...(n ? [{ number: n }] : []),
        { requester: { OR: [{ firstName: { contains: filter.search, mode: 'insensitive' } }, { lastName: { contains: filter.search, mode: 'insensitive' } }] } },
        { tags: { has: filter.search } },
      ];
    }

    const page = filter.page ?? 1;
    const limit = filter.limit ?? 50;
    const [total, rows] = await Promise.all([
      this.prisma.ticket.count({ where }),
      this.prisma.ticket.findMany({
        where,
        include: TICKET_INCLUDE,
        orderBy: [{ isOverSla: 'desc' }, { updatedAt: 'desc' }],
        skip: (page - 1) * limit,
        take: limit,
      }),
    ]);
    return { total, page, limit, rows };
  }

  // کارتابل: assigned to me, my own waiting for my reply, and tickets of my departments (admins: all)
  // nobody has picked up yet.
  async inbox(user: { id: string; role: Role }) {
    const open = { status: { in: OPEN_STATUSES } };
    const depts = await this.access.queueDeptIds(user);
    const queue: any = !depts ? { assigneeId: null } : depts.length ? { assigneeId: null, departmentId: { in: depts } } : null;
    const assigned: any = { ...open, assigneeId: user.id };
    const waiting: any = { requesterId: user.id, status: TicketStatus.WAITING_USER };
    const mine: any = { ...open, requesterId: user.id };
    const inboxWhere = { OR: [assigned, waiting, ...(queue ? [{ ...open, ...queue }] : [])] };
    const select = {
      id: true, number: true, title: true, status: true, priority: true, isOverSla: true, dueAt: true, updatedAt: true, assigneeId: true, requesterId: true,
      category: { select: { name: true } }, department: { select: { name: true } }, requester: { select: { firstName: true, lastName: true } },
    } as const;
    const orderBy: any = [{ isOverSla: 'desc' }, { updatedAt: 'desc' }];
    const [assignedCount, waitingCount, queueCount, inboxCount, mineCount, inbox, mineRows] = await Promise.all([
      this.prisma.ticket.count({ where: assigned }), this.prisma.ticket.count({ where: waiting }),
      queue ? this.prisma.ticket.count({ where: { ...open, ...queue } }) : Promise.resolve(0),
      this.prisma.ticket.count({ where: inboxWhere }), this.prisma.ticket.count({ where: mine }),
      this.prisma.ticket.findMany({ where: inboxWhere, select, orderBy, take: 20 }),
      this.prisma.ticket.findMany({ where: mine, select, orderBy, take: 20 }),
    ]);
    return {
      counts: { inbox: inboxCount, assigned: assignedCount, waiting: waitingCount, queue: queueCount, mine: mineCount },
      inbox: inbox.map((t) => ({ ...t, reason: t.assigneeId === user.id ? 'ASSIGNED' : t.requesterId === user.id && t.status === 'WAITING_USER' ? 'WAITING' : 'QUEUE' })),
      mine: mineRows,
    };
  }

  async findOne(id: string, requestUser: { id: string; role: Role }) {
    const ticket = await this.prisma.ticket.findUnique({
      where: { id },
      include: {
        ...TICKET_INCLUDE,
        comments: {
          where: { isDeleted: false },
          include: {
            author: { select: { id: true, firstName: true, lastName: true, role: true } },
            attachments: true,
            replyTo: { select: { id: true, content: true, author: { select: { id: true, firstName: true, lastName: true } } } },
          },
          orderBy: { createdAt: 'asc' },
        },
        attachments: { where: { commentId: null }, orderBy: { createdAt: 'asc' } },
        events: {
          include: { actor: { select: { id: true, firstName: true, lastName: true } } },
          orderBy: { createdAt: 'asc' },
        },
      },
    });
    if (!ticket) throw new NotFoundException('تیکت پیدا نشد');
    const access = await this.access.forTicket(ticket, requestUser);
    if (!access.canView) throw new ForbiddenException('دسترسی ندارید');

    const comments = access.seesInternal ? ticket.comments : ticket.comments.filter(c => !c.isInternal);
    const events = access.seesInternal ? ticket.events : ticket.events.filter(e => e.type !== 'INTERNAL_NOTE');
    return {
      ...ticket,
      comments,
      events: await this.enrichEvents(events),
      myAccess: access,
    };
  }

  /** Adds resolved user/department names to event meta so the timeline can be rendered without extra lookups. */
  private async enrichEvents<T extends { meta: any }>(events: T[]): Promise<(T & { names: Record<string, string> })[]> {
    const userIds = new Set<string>();
    const deptIds = new Set<string>();
    // from/to hold user ids only on (RE)ASSIGNED events; on status/priority events they are enum strings
    const isAssignEvent = (e: { type?: string }) => e.type === 'ASSIGNED' || e.type === 'REASSIGNED';
    for (const e of events) {
      const m = (e.meta ?? {}) as Record<string, any>;
      if (isAssignEvent(e as any)) {
        for (const k of ['assigneeId', 'from', 'to']) if (typeof m[k] === 'string') userIds.add(m[k]);
      }
      for (const k of ['fromDept', 'toDept']) if (typeof m[k] === 'string') deptIds.add(m[k]);
    }
    const [users, depts] = await Promise.all([
      userIds.size ? this.prisma.user.findMany({ where: { id: { in: [...userIds] } }, select: { id: true, firstName: true, lastName: true } }) : [],
      deptIds.size ? this.prisma.department.findMany({ where: { id: { in: [...deptIds] } }, select: { id: true, name: true } }) : [],
    ]);
    const nameOf = new Map<string, string>([
      ...users.map(u => [u.id, `${u.firstName} ${u.lastName}`.trim()] as [string, string]),
      ...depts.map(d => [d.id, d.name] as [string, string]),
    ]);
    return events.map(e => {
      const m = (e.meta ?? {}) as Record<string, any>;
      const names: Record<string, string> = {};
      const keys = isAssignEvent(e as any) ? ['assigneeId', 'from', 'to'] : ['fromDept', 'toDept'];
      for (const k of keys) {
        if (typeof m[k] === 'string' && nameOf.has(m[k])) names[k] = nameOf.get(m[k])!;
      }
      return { ...e, names };
    });
  }

  async create(dto: CreateTicketDto, requesterId: string) {
    const config = await this.prisma.ticketDepartmentConfig.findFirst({
      where: { departmentId: dto.departmentId, isEnabled: true },
      include: { defaultAssignees: { select: { userId: true } } },
    });
    if (!config) throw new BadRequestException('این دپارتمان تیکت‌پذیر نیست');

    const category = await this.prisma.ticketCategory.findFirst({
      where: { id: dto.categoryId, configId: config.id, isActive: true },
    });
    if (!category) throw new BadRequestException('موضوع انتخاب شده معتبر نیست');

    const title = dto.title?.trim() || undefined;
    if (category.name === OTHER_CATEGORY_NAME && !title) {
      throw new BadRequestException('برای موضوع «سایر» نوشتن عنوان الزامی است');
    }

    // Auto-assign via round-robin if configured
    let assigneeId: string | null = null;
    let manualAssign = false;
    if (dto.assigneeId) {
      const member = await this.prisma.user.findFirst({
        where: {
          id: dto.assigneeId,
          disabled: false,
          OR: [{ departmentId: dto.departmentId }, { userDepartments: { some: { departmentId: dto.departmentId } } }],
        },
        select: { id: true },
      });
      if (!member) throw new BadRequestException('کاربر انتخاب‌شده عضو این دپارتمان نیست');
      assigneeId = member.id;
      manualAssign = true;
    } else if (config.autoAssignRoundRobin && config.defaultAssignees.length > 0) {
      const lastTicket = await this.prisma.ticket.findFirst({
        where: { departmentId: dto.departmentId, assigneeId: { not: null } },
        orderBy: { createdAt: 'desc' },
        select: { assigneeId: true },
      });
      const ids = config.defaultAssignees.map(a => a.userId);
      const lastIdx = lastTicket?.assigneeId ? ids.indexOf(lastTicket.assigneeId) : -1;
      assigneeId = ids[(lastIdx + 1) % ids.length];
    }

    const { firstResponseDueAt, resolutionDueAt } = this.sla.calcDueDates(new Date(), config, category);

    const ticket = await this.prisma.ticket.create({
      data: {
        departmentId: dto.departmentId,
        categoryId: dto.categoryId,
        requesterId,
        title,
        description: dto.description,
        priority: dto.priority ?? TicketPriority.MEDIUM,
        relatedUserId: dto.relatedUserId,
        tags: dto.tags ?? [],
        ccUserIds: dto.ccUserIds ?? [],
        assigneeId,
        status: assigneeId ? TicketStatus.ASSIGNED : TicketStatus.OPEN,
        events: {
          create: [
            { type: 'CREATED', actorId: requesterId },
            ...(assigneeId ? [{ type: 'ASSIGNED', actorId: requesterId, meta: { assigneeId, auto: !manualAssign } }] : []),
          ],
        },
      },
      include: TICKET_INCLUDE,
    });

    await this.prisma.ticketSlaMetric.create({
      data: {
        ticketId: ticket.id,
        slaFirstResponseHours: category.slaFirstResponseHours ?? config.slaFirstResponseHours,
        slaResolutionHours: category.slaResolutionHours ?? config.slaResolutionHours,
        firstResponseDueAt,
        resolutionDueAt,
      },
    });

    if (assigneeId) await this.notifyUsers([assigneeId], ticket.id, 'ASSIGNED', `تیکت جدید به شما تخصیص یافت: #${ticket.number}`);
    if (config.notifyOnCreate) await this.notifyManagers(config.id, ticket.id, 'STATUS_CHANGED', `تیکت جدید دریافت شد: #${ticket.number}`);

    return ticket;
  }

  async update(id: string, dto: UpdateTicketDto, actor: { id: string; role: Role }) {
    const ticket = await this.prisma.ticket.findUnique({ where: { id } });
    if (!ticket) throw new NotFoundException();
    // Whoever has the ticket on their desk can move it along; assigning and transferring stay with managers.
    if (ticket.assigneeId !== actor.id || dto.assigneeId !== undefined) this.assertCanManage(ticket, actor);

    const events: any[] = [];
    if (dto.status && dto.status !== ticket.status) {
      events.push({ type: 'STATUS_CHANGED', actorId: actor.id, meta: { from: ticket.status, to: dto.status } });
    }
    if (dto.priority && dto.priority !== ticket.priority) {
      events.push({ type: 'PRIORITY_CHANGED', actorId: actor.id, meta: { from: ticket.priority, to: dto.priority } });
    }

    const resolvedAt = dto.status === TicketStatus.RESOLVED && !ticket.resolvedAt ? new Date() : undefined;
    const closedAt = dto.status === TicketStatus.CLOSED && !ticket.closedAt ? new Date() : undefined;

    const updated = await this.prisma.ticket.update({
      where: { id },
      data: {
        ...dto,
        ...(resolvedAt ? { resolvedAt } : {}),
        ...(closedAt ? { closedAt } : {}),
        events: events.length ? { create: events } : undefined,
      },
      include: TICKET_INCLUDE,
    });

    if (dto.status) await this.sla.refreshMetric(id);
    return updated;
  }

  async assign(id: string, dto: AssignTicketDto, actor: { id: string; role: Role }) {
    const ticket = await this.prisma.ticket.findUnique({ where: { id } });
    if (!ticket) throw new NotFoundException();
    this.assertCanManage(ticket, actor);

    const wasAssigned = !!ticket.assigneeId;
    const updated = await this.prisma.ticket.update({
      where: { id },
      data: {
        assigneeId: dto.assigneeId,
        status: TicketStatus.ASSIGNED,
        events: {
          create: {
            type: wasAssigned ? 'REASSIGNED' : 'ASSIGNED',
            actorId: actor.id,
            meta: { from: ticket.assigneeId, to: dto.assigneeId },
          },
        },
      },
      include: TICKET_INCLUDE,
    });

    await this.notifyUsers([dto.assigneeId], id, 'ASSIGNED', `تیکت #${ticket.number} به شما تخصیص یافت`);
    return updated;
  }

  async transfer(id: string, dto: TransferTicketDto, actor: { id: string; role: Role }) {
    const ticket = await this.prisma.ticket.findUnique({ where: { id } });
    if (!ticket) throw new NotFoundException();
    this.assertCanManage(ticket, actor);

    const config = await this.prisma.ticketDepartmentConfig.findFirst({
      where: { departmentId: dto.departmentId, isEnabled: true },
    });
    if (!config) throw new BadRequestException('دپارتمان مقصد تیکت‌پذیر نیست');

    const category = await this.prisma.ticketCategory.findFirst({
      where: { id: dto.categoryId, configId: config.id, isActive: true },
    });
    if (!category) throw new BadRequestException('موضوع معتبر نیست');

    const updated = await this.prisma.ticket.update({
      where: { id },
      data: {
        departmentId: dto.departmentId,
        categoryId: dto.categoryId,
        assigneeId: null,
        status: TicketStatus.OPEN,
        events: {
          create: {
            type: 'TRANSFERRED',
            actorId: actor.id,
            meta: { fromDept: ticket.departmentId, toDept: dto.departmentId, note: dto.note },
          },
        },
      },
      include: TICKET_INCLUDE,
    });

    await this.notifyManagers(config.id, id, 'TRANSFERRED', `تیکت #${ticket.number} منتقل شد`);
    await this.sla.refreshMetric(id);
    return updated;
  }

  async closeTicket(id: string, actor: { id: string; role: Role }) {
    return this.update(id, { status: TicketStatus.CLOSED }, actor);
  }

  async reopenTicket(id: string, actor: { id: string; role: Role }) {
    const ticket = await this.prisma.ticket.findUnique({ where: { id } });
    if (!ticket) throw new NotFoundException();
    const updated = await this.prisma.ticket.update({
      where: { id },
      data: {
        status: TicketStatus.REOPENED,
        resolvedAt: null,
        closedAt: null,
        events: { create: { type: 'REOPENED', actorId: actor.id } },
      },
      include: TICKET_INCLUDE,
    });
    await this.sla.refreshMetric(id);
    return updated;
  }

  async getMyNotifications(userId: string) {
    return this.prisma.ticketNotification.findMany({
      where: { userId },
      include: { ticket: { select: { id: true, number: true, status: true } } },
      orderBy: { createdAt: 'desc' },
      take: 50,
    });
  }

  async markNotificationRead(notifId: string, userId: string) {
    return this.prisma.ticketNotification.updateMany({
      where: { id: notifId, userId },
      data: { isRead: true },
    });
  }

  // Opening a ticket counts as seeing its updates, so they stop adding to the sidebar badge.
  async markTicketNotificationsRead(ticketId: string, userId: string) {
    return this.prisma.ticketNotification.updateMany({
      where: { ticketId, userId, isRead: false },
      data: { isRead: true },
    });
  }

  async markAllNotificationsRead(userId: string) {
    return this.prisma.ticketNotification.updateMany({
      where: { userId, isRead: false },
      data: { isRead: true },
    });
  }

  // ── Private helpers ──────────────────────────────────────────────

  private assertCanManage(ticket: any, user: { id: string; role: Role }) {
    if (user.role === Role.ADMIN || user.role === Role.MANAGER) return;
    // Users can only change their own ticket status to specific states
    if (ticket.requesterId === user.id) return;
    throw new ForbiddenException('دسترسی ندارید');
  }

  private async notifyUsers(userIds: string[], ticketId: string, type: string, body: string) {
    if (!userIds.length) return;
    const ticket = await this.prisma.ticket.findUnique({ where: { id: ticketId }, select: { number: true } });
    await this.prisma.ticketNotification.createMany({
      data: userIds.map(uid => ({
        userId: uid,
        ticketId,
        type,
        title: `تیکت #${ticket?.number ?? ''}`,
        body,
      })),
      skipDuplicates: true,
    });
    this.push.sendToUsers(userIds, { title: `تیکت #${ticket?.number ?? ''}`, body, url: `/dashboard/tickets/${ticketId}`, tag: `ticket-${ticketId}` });
  }

  private async notifyManagers(configId: string, ticketId: string, type: string, body: string) {
    const managers = await this.prisma.ticketDeptManager.findMany({
      where: { configId },
      select: { userId: true },
    });
    await this.notifyUsers(managers.map(m => m.userId), ticketId, type, body);
  }

  /** Permanently delete tickets by id (admin only, enforced in the controller). */
  async bulkDelete(ids?: string[]) {
    if (!Array.isArray(ids) || ids.length === 0) throw new BadRequestException('هیچ تیکتی انتخاب نشده است');
    const unique = Array.from(new Set(ids.filter((x) => typeof x === 'string' && x)));
    if (unique.length === 0) throw new BadRequestException('شناسه تیکت‌ها نامعتبر است');
    if (unique.length > 1000) throw new BadRequestException('حداکثر ۱۰۰۰ تیکت در هر بار قابل حذف است');

    const attachments = await this.prisma.ticketAttachment.findMany({
      where: { ticketId: { in: unique } },
      select: { url: true },
    });
    // Child rows (comments, attachments, events, notifications, SLA) cascade in the DB
    const res = await this.prisma.ticket.deleteMany({ where: { id: { in: unique } } });

    // Best-effort cleanup of the files on disk (basename only — no path traversal)
    const dir = join(process.cwd(), 'uploads', 'tickets');
    await Promise.all(
      attachments
        .filter((a) => a.url?.startsWith('/uploads/tickets/'))
        .map((a) => fsp.unlink(join(dir, basename(a.url))).catch(() => {})),
    );
    return { deleted: res.count };
  }
}
