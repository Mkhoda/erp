"use client";
import React from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { motion, AnimatePresence } from "framer-motion";
import { ChevronDown } from "lucide-react";
import MENU, { MenuItem, Role } from "../../lib/menu";
import { applyNavOverrides, useNavOverrides } from "../../lib/navOverrides";

type Props = {
  allowedPages: string[] | null;
  role: Role | null;
  collapsed?: boolean;
  onNavigate?: () => void;
  counts?: Record<string, number>;
};

function isAllowed(page: string | undefined, allowedPages: string[] | null): boolean {
  if (!page) return true;
  if (allowedPages === null) return true; // optimistic while loading
  return allowedPages.includes(page);
}

/** Check if item is allowed based on its roles constraint. */
function isRoleAllowed(itemRoles: Role[] | undefined, userRole: Role | null): boolean {
  if (!itemRoles || itemRoles.length === 0) return true; // no restriction = visible to all
  if (!userRole) return false;
  return itemRoles.includes(userRole);
}

/**
 * Should this item be shown?
 * - Groups: visible if role matches OR if any child page is explicitly in allowedPages (API grant overrides hard-coded roles)
 * - Leaf items without roles → visible when the page is in allowedPages (base pages always are)
 * - Leaf items with roles → visible only if role matches AND page is in allowedPages
 */
function shouldShow(item: MenuItem, allowedPages: string[] | null, userRole: Role | null): boolean {
  if (item.children && item.children.length > 0) {
    if (isRoleAllowed(item.roles, userRole)) return true;
    // Role doesn't match hard-coded list, but check if any child has an explicit API permission
    if (allowedPages === null) return false;
    return item.children.some(c => c.page && allowedPages.includes(c.page));
  }
  const hasRoles = item.roles && item.roles.length > 0;
  // No role restriction: still needs the page in the user's allowed pages (the page itself is gated the same way)
  if (!hasRoles) return isAllowed(item.page, allowedPages);
  return isRoleAllowed(item.roles, userRole) && isAllowed(item.page, allowedPages);
}

function CountBadge({ count }: { count?: number }) {
  if (!count) return null;
  return (
    <span className="flex items-center justify-center min-w-[18px] h-[18px] px-1 rounded-full bg-red-500 text-white text-[10px] font-bold leading-none">
      {count > 99 ? "۹۹+" : count.toLocaleString("fa-IR")}
    </span>
  );
}

function SidebarItem({
  item,
  allowedPages,
  role,
  collapsed,
  onNavigate,
  counts,
}: {
  item: MenuItem;
  allowedPages: string[] | null;
  role: Role | null;
  collapsed?: boolean;
  onNavigate?: () => void;
  counts?: Record<string, number>;
}) {
  const pathname = usePathname();

  const [open, setOpen] = React.useState(() => {
    if (!item.children) return false;
    try {
      const saved = localStorage.getItem("menu.expanded");
      return saved ? JSON.parse(saved)[item.id] ?? false : false;
    } catch { return false; }
  });

  const isActive = (page?: string) => {
    if (!page) return false;
    if (page === "/dashboard") return pathname === "/dashboard";
    return pathname === page || pathname.startsWith(page + "/");
  };

  const hasActiveChild = item.children?.some(c => isActive(c.page)) ?? false;

  React.useEffect(() => {
    if (hasActiveChild && !open) setOpen(true);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  React.useEffect(() => {
    try {
      const saved = localStorage.getItem("menu.expanded");
      const state = saved ? JSON.parse(saved) : {};
      state[item.id] = open;
      localStorage.setItem("menu.expanded", JSON.stringify(state));
    } catch {}
  }, [open, item.id]);

  // Group with children
  if (item.children && item.children.length > 0) {
    // Show group if role matches OR if any child page is explicitly granted via API
    const hasExplicitChildAccess = allowedPages !== null &&
      item.children.some(c => c.page && allowedPages.includes(c.page));
    if (!isRoleAllowed(item.roles, role) && !hasExplicitChildAccess) return null;

    // Filter children by allowedPages (children rarely have their own roles)
    const visibleChildren = item.children.filter(c => {
      if (c.roles && c.roles.length > 0) return shouldShow(c, allowedPages, role);
      if (!c.page) return true;
      return allowedPages === null || allowedPages.includes(c.page);
    });
    if (visibleChildren.length === 0) return null;

    // Collapsed: show icon-only button with tooltip
    if (collapsed) {
      return (
        <div className="group relative">
          <button
            title={item.title}
            className={`w-full flex items-center justify-center p-3 rounded-xl transition-all duration-200
              ${hasActiveChild ? "bg-blue-50 dark:bg-blue-950/40 text-blue-600 dark:text-blue-300" : "text-theme-muted hover:bg-theme-hover"}`}
          >
            {item.icon && <item.icon className="w-5 h-5" />}
          </button>
          {/* Tooltip */}
          <div className="top-1/2 right-full z-50 absolute opacity-0 group-hover:opacity-100 mr-2 transition-opacity -translate-y-1/2 pointer-events-none">
            <div className="bg-theme-primary shadow-lg px-2 py-1 rounded-lg text-white text-xs whitespace-nowrap">
              {item.title}
            </div>
          </div>
        </div>
      );
    }

    return (
      <div>
        <button
          onClick={() => setOpen(v => !v)}
          className={`w-full flex items-center gap-2.5 px-3 py-2.5 rounded-xl text-sm font-medium transition-all duration-200 group
            ${hasActiveChild
              ? "bg-blue-50 dark:bg-blue-950/40 text-blue-700 dark:text-blue-300"
              : "text-theme-secondary hover:bg-theme-hover hover:text-theme-primary"
            }`}
        >
          {item.icon && (
            <item.icon className={`w-4 h-4 flex-shrink-0 ${hasActiveChild ? "text-blue-600 dark:text-blue-400" : "text-theme-muted group-hover:text-theme-secondary"}`} />
          )}
          <span className="flex-1 text-right">{item.title}</span>
          {item.isNew && <span className="badge-new">جدید</span>}
          <motion.span
            animate={{ rotate: open ? 180 : 0 }}
            transition={{ duration: 0.2 }}
            className={`flex-shrink-0 ${hasActiveChild ? "text-blue-500" : "text-theme-muted"}`}
          >
            <ChevronDown className="w-3.5 h-3.5" />
          </motion.span>
        </button>

        <AnimatePresence initial={false}>
          {open && (
            <motion.div
              initial={{ height: 0, opacity: 0 }}
              animate={{ height: "auto", opacity: 1 }}
              exit={{ height: 0, opacity: 0 }}
              transition={{ duration: 0.2, ease: "easeInOut" }}
              className="overflow-hidden"
            >
              <div className="relative space-y-0.5 mt-0.5 mb-1 pr-5">
                <div className="top-1 right-[18px] bottom-1 absolute bg-theme-secondary/50 w-px" />
                {visibleChildren.map(child => {
                  const active = isActive(child.page);
                  return (
                    <Link
                      key={child.id}
                      href={child.page || "#"}
                      onClick={onNavigate}
                      className={`flex items-center gap-2 px-3 py-2 rounded-lg text-sm transition-all duration-150
                        ${active
                          ? "bg-blue-600 text-white shadow-sm shadow-blue-500/30"
                          : "text-theme-secondary hover:bg-theme-hover hover:text-theme-primary"
                        }`}
                    >
                      {child.icon && <child.icon className={`w-3.5 h-3.5 flex-shrink-0 ${active ? "text-white" : "text-theme-muted"}`} />}
                      <span>{child.title}</span>
                    </Link>
                  );
                })}
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    );
  }

  // Leaf item — check visibility
  if (!shouldShow(item, allowedPages, role)) return null;
  const active = isActive(item.page);

  // Collapsed leaf
  if (collapsed) {
    return (
      <div className="group relative">
        <Link
          href={item.page || "#"}
          onClick={onNavigate}
          title={item.title}
          className={`flex items-center justify-center p-3 rounded-xl transition-all duration-200
            ${active ? "bg-blue-600 text-white shadow-md shadow-blue-500/30" : "text-theme-muted hover:bg-theme-hover"}`}
        >
          {item.icon && <item.icon className="w-5 h-5" />}
        </Link>
        {!!counts?.[item.id] && (
          <span className="absolute -top-0.5 -left-0.5 flex items-center justify-center min-w-[16px] h-[16px] px-0.5 rounded-full bg-red-500 text-white text-[9px] font-bold leading-none">
            {counts[item.id] > 99 ? "۹۹+" : counts[item.id].toLocaleString("fa-IR")}
          </span>
        )}
        <div className="top-1/2 right-full z-50 absolute opacity-0 group-hover:opacity-100 mr-2 transition-opacity -translate-y-1/2 pointer-events-none">
          <div className="flex items-center gap-1.5 bg-theme-primary shadow-lg px-2 py-1 rounded-lg text-white text-xs whitespace-nowrap">
            {item.title}
            {item.isNew && <span className="badge-new">جدید</span>}
          </div>
        </div>
      </div>
    );
  }

  return (
    <Link
      href={item.page || "#"}
      onClick={onNavigate}
      className={`flex items-center gap-2.5 px-3 py-2.5 rounded-xl text-sm font-medium transition-all duration-200 group
        ${active
          ? "bg-blue-600 text-white shadow-md shadow-blue-500/30"
          : "text-theme-secondary hover:bg-theme-hover hover:text-theme-primary"
        }`}
    >
      {item.icon && (
        <item.icon className={`w-4 h-4 flex-shrink-0 ${active ? "text-white" : "text-theme-muted group-hover:text-theme-secondary"}`} />
      )}
      <span className="flex-1">{item.title}</span>
      {item.isNew && <span className="badge-new">جدید</span>}
      <CountBadge count={counts?.[item.id]} />
    </Link>
  );
}

// Menu items the MANAGEMENT role never sees (its pages are still governed by the grants).
const MANAGEMENT_HIDDEN = ["assets", "attendance.my", "worklog.my"];

/** MANAGEMENT users get a single level: every group's children become top-level items. */
function flattenMenu(items: MenuItem[]): MenuItem[] {
  return items.flatMap(item =>
    item.children && item.children.length > 0
      ? item.children.map((c, i) => ({ ...c, section: i === 0 ? item.section : undefined }))
      : [item],
  );
}

export default function TwoLayerSidebar({ allowedPages, role, collapsed, onNavigate, counts }: Props) {
  // Admin-customised labels and icons (Navigation management page) on top of the built-in MENU
  const overrides = useNavOverrides();
  const menu = React.useMemo(() => {
    const withOverrides = applyNavOverrides(MENU, overrides);
    if (role !== "MANAGEMENT") return withOverrides;
    return flattenMenu(withOverrides.filter(item => !MANAGEMENT_HIDDEN.includes(item.id)));
  }, [overrides, role]);

  // An item belongs to the last section declared at or above it in MENU, so a section's
  // label appears above its first VISIBLE item even when the item declaring it is hidden.
  let current: string | undefined;
  const sectionOf = new Map<string, string | undefined>();
  for (const item of menu) { if (item.section) current = item.section; sectionOf.set(item.id, current); }
  let lastShown: string | undefined;

  return (
    <nav className="space-y-0.5" aria-label="ناوبری">
      {menu.map(item => {
        // Skip items not allowed for the user's role
        if (!shouldShow(item, allowedPages, role)) return null;

        const section = sectionOf.get(item.id);
        const showSection = !!section && section !== lastShown;
        lastShown = section;

        return (
          <React.Fragment key={item.id}>
            {showSection && !collapsed && (
              <div className="sidebar-section-label">{section}</div>
            )}
            {showSection && collapsed && (
              <div className="opacity-50 mx-2 my-1 border-theme border-t" />
            )}
            <SidebarItem
              item={item}
              allowedPages={allowedPages}
              role={role}
              collapsed={collapsed}
              onNavigate={onNavigate}
              counts={counts}
            />
          </React.Fragment>
        );
      })}
    </nav>
  );
}
