import { PrismaService } from '../../prisma/prisma.service';

export type PageFlags = { canRead: boolean; canCreate: boolean; canWrite: boolean; canDelete: boolean };
export const NO_FLAGS: PageFlags = { canRead: false, canCreate: false, canWrite: false, canDelete: false };
export const ALL_FLAGS: PageFlags = { canRead: true, canCreate: true, canWrite: true, canDelete: true };

// A row's action flags only count together with its own canRead — so an edit flag on a
// row without view can't combine with view granted by some other department.
const pick = (r: PageFlags): PageFlags => r.canRead
  ? { canRead: true, canCreate: !!r.canCreate, canWrite: !!r.canWrite, canDelete: !!r.canDelete }
  : { ...NO_FLAGS };
const or = (a: PageFlags, b: PageFlags): PageFlags => ({
  canRead: a.canRead || b.canRead, canCreate: a.canCreate || b.canCreate,
  canWrite: a.canWrite || b.canWrite, canDelete: a.canDelete || b.canDelete,
});

/**
 * Effective page permissions of one user, keyed by page path. Single source of truth for
 * PagePermissionGuard, PageAccessGuard and the sidebar menu:
 *   1. Department rows — the user's primary department plus every UserDepartment membership.
 *      Within one department a role-specific row overrides the wildcard ('*') row; results are
 *      then OR-ed across departments.
 *   2. Per-person UserPagePermission rows, OR-ed on top (they only ever add access).
 * ADMIN is not handled here — callers short-circuit it.
 */
export async function resolvePagePermissions(
  prisma: PrismaService,
  user: { userId?: string; id?: string; role?: string },
  pages?: string[],
): Promise<Map<string, PageFlags>> {
  const uid = user.userId ?? user.id;
  const result = new Map<string, PageFlags>();
  if (!uid) return result;
  const pageFilter = pages?.length ? { page: { in: pages } } : {};

  const [dbUser, memberships, personal] = await Promise.all([
    prisma.user.findUnique({ where: { id: uid }, select: { departmentId: true } }),
    prisma.userDepartment.findMany({ where: { userId: uid }, select: { departmentId: true, role: true } }),
    prisma.userPagePermission.findMany({ where: { userId: uid, ...pageFilter } }),
  ]);
  // Each department contributes rows for: '*', the user's global role, and the user's
  // position in THAT department (معاون / عضو / مدیر دپارتمان ...).
  const deptRoles = new Map<string, Set<string>>();
  for (const m of memberships) {
    const set = deptRoles.get(m.departmentId) ?? new Set<string>();
    set.add(m.role);
    deptRoles.set(m.departmentId, set);
  }
  if (dbUser?.departmentId && !deptRoles.has(dbUser.departmentId)) deptRoles.set(dbUser.departmentId, new Set());
  for (const set of deptRoles.values()) if (user.role) set.add(user.role);
  const deptIds = [...deptRoles.keys()];

  if (deptIds.length) {
    const roles = new Set<string>(['*']);
    for (const set of deptRoles.values()) for (const r of set) roles.add(r);
    const rows = await prisma.pagePermission.findMany({
      where: { departmentId: { in: deptIds }, role: { in: [...roles] }, ...pageFilter },
    });
    // Per department and page: role-specific rows (from the user's global role or position)
    // are OR-ed together and take precedence over the '*' row.
    const perKey = new Map<string, { spec: PageFlags | null; wild: PageFlags | null }>();
    for (const r of rows) {
      if (r.role !== '*' && !deptRoles.get(r.departmentId)?.has(r.role)) continue;
      const key = `${r.departmentId}|${r.page}`;
      const cur = perKey.get(key) ?? { spec: null, wild: null };
      if (r.role === '*') cur.wild = or(cur.wild ?? NO_FLAGS, pick(r));
      else cur.spec = or(cur.spec ?? NO_FLAGS, pick(r));
      perKey.set(key, cur);
    }
    for (const [key, v] of perKey) {
      const flags = v.spec ?? v.wild;
      if (!flags) continue;
      const page = key.slice(key.indexOf('|') + 1);
      result.set(page, or(result.get(page) ?? NO_FLAGS, flags));
    }
  }
  for (const p of personal) result.set(p.page, or(result.get(p.page) ?? NO_FLAGS, pick(p)));
  return result;
}
