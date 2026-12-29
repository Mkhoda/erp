"use client";
import React from "react";
import { pageTitle } from "../../../lib/branding";
import {
  Lock, ShieldCheck, Building2, Check, X, RefreshCw, ChevronDown, Eye, Pencil, Trash2,
  Boxes, Users, BarChart3, Fingerprint, MapPin, Navigation,
  LayoutDashboard, MessageSquare, User, Globe, Biohazard, PlusCircle, ListTodo, PieChart, Layers, UserCheck,
} from "lucide-react";
import SearchSelect from "../../components/ui/SearchSelect";
import { useToast } from "../../components/ui/Toast";

const API = process.env.NEXT_PUBLIC_API_URL || "/api";

type Dept = { id: string; name: string };
type KnownPage = { page: string; label: string };
type PermRow = { page: string; role: string; canRead: boolean; canCreate?: boolean; canWrite: boolean; canDelete: boolean };

const ADMIN_LOCKED = [
  "/dashboard/ai-settings",
  "/dashboard/access",
  "/dashboard/system-logs",
  "/dashboard/attendance/settings",
  "/dashboard/attendance/sync",
  "/dashboard/attendance/work-rules",
  "/dashboard/performance/settings",
];

const UNIVERSAL_PAGES = [
  "/dashboard",
  "/dashboard/chat",
  "/dashboard/profile",
  "/dashboard/attendance/my",
  "/dashboard/work-log/my",
  "/dashboard/tickets/my",
  "/dashboard/messaging",
  "/dashboard/worldmonitor",
  "/dashboard/biosecurity",
];

const ROLE_LABELS: Record<string, string> = {
  ADMIN: "مدیر ارشد", MANAGER: "مدیر", EXPERT: "کارشناس", USER: "کاربر", MANAGEMENT: "مدیریت",
  // Positions inside a department (set per member in /dashboard/departments)
  DEPUTY: "معاون", MEMBER: "عضو",
};
// Columns of the matrix: global roles plus department positions. A grant on a position
// applies to members holding that position in the department.
const CONFIGURABLE_ROLES = ["MANAGEMENT", "MANAGER", "DEPUTY", "EXPERT", "MEMBER", "USER"] as const;
type CRole = typeof CONFIGURABLE_ROLES[number];

const ROLE_COLORS: Record<string, string> = {
  MANAGEMENT: "bg-amber-100 dark:bg-amber-900/30 text-amber-700 dark:text-amber-300 border-amber-200 dark:border-amber-700",
  MANAGER: "bg-purple-100 dark:bg-purple-900/30 text-purple-700 dark:text-purple-300 border-purple-200 dark:border-purple-700",
  EXPERT: "bg-blue-100 dark:bg-blue-900/30 text-blue-700 dark:text-blue-300 border-blue-200 dark:border-blue-700",
  USER: "bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700",
};

type Flags = { canRead: boolean; canCreate: boolean; canWrite: boolean; canDelete: boolean };
type Matrix = Record<string, Record<CRole, Flags>>;

const NONE: Flags = { canRead: false, canCreate: false, canWrite: false, canDelete: false };
const emptyRow = (): Record<CRole, Flags> => ({
  MANAGEMENT: { ...NONE }, MANAGER: { ...NONE }, DEPUTY: { ...NONE }, EXPERT: { ...NONE }, MEMBER: { ...NONE }, USER: { ...NONE },
});

// Pages whose API enforces actions separately (PageAccessGuard on the backend), and which
// actions each one distinguishes. Every other page is a single view on/off switch.
const PAGE_ACTIONS: Record<string, (keyof Flags)[]> = {
  "/dashboard/assets":             ["canRead", "canWrite", "canDelete"],
  "/dashboard/assets/types":       ["canRead", "canWrite", "canDelete"],
  "/dashboard/assets/categories":  ["canRead", "canWrite", "canDelete"],
  "/dashboard/assets/assignments": ["canRead", "canWrite", "canDelete"],
  "/dashboard/attendance/records": ["canRead", "canCreate", "canWrite"],
};
const actionsOf = (page: string): (keyof Flags)[] => PAGE_ACTIONS[page] ?? ["canRead"];
const isActionPage = (page: string) => actionsOf(page).length > 1;

const ACTION_META: Record<keyof Flags, { label: string; icon: React.ElementType; on: string }> = {
  canRead:   { label: "مشاهده", icon: Eye,        on: "bg-emerald-500 border-emerald-400 text-white hover:bg-emerald-600" },
  canCreate: { label: "ثبت",    icon: PlusCircle, on: "bg-violet-500 border-violet-400 text-white hover:bg-violet-600" },
  canWrite:  { label: "ویرایش", icon: Pencil,     on: "bg-blue-500 border-blue-400 text-white hover:bg-blue-600" },
  canDelete: { label: "حذف",    icon: Trash2,     on: "bg-red-500 border-red-400 text-white hover:bg-red-600" },
};
// Pages without a separate create flag use canWrite for both adding and editing.
const actionLabel = (page: string, key: keyof Flags) =>
  key === "canWrite" && !actionsOf(page).includes("canCreate") ? "ثبت و ویرایش" : ACTION_META[key].label;

/** Whether a role/person is fully granted on a page (every action the page has) */
const isFull = (page: string, f: Flags) => actionsOf(page).every(k => f[k]);

/** Flags that grant/revoke a whole page */
const fullFlags = (page: string, on: boolean): Partial<Flags> =>
  Object.fromEntries(actionsOf(page).map(k => [k, on]));

type PageGroup = { id: string; title: string; icon: React.ElementType; pages: string[] };
type Section = { id: string; title: string; groups: PageGroup[] };

const SECTIONS: Section[] = [
  {
    id: "erp",
    title: "ERP",
    groups: [
      {
        id: "erp-assets",
        title: "مدیریت دارایی",
        icon: Boxes,
        pages: [
          "/dashboard/assets",
          "/dashboard/assets/types",
          "/dashboard/assets/categories",
          "/dashboard/assets/assignments",
        ],
      },
      {
        id: "erp-org",
        title: "مدیریت سازمان",
        icon: MapPin,
        pages: [
          "/dashboard/departments",
          "/dashboard/buildings",
          "/dashboard/floors",
          "/dashboard/rooms",
        ],
      },
      { id: "erp-users", title: "کاربران", icon: Users, pages: ["/dashboard/users"] },
    ],
  },
  {
    id: "analysis",
    title: "تحلیل",
    groups: [
      { id: "analytics", title: "داشبورد مدیریتی", icon: PieChart, pages: ["/dashboard/analytics"] },
      { id: "performance", title: "امتیاز عملکرد", icon: PieChart, pages: ["/dashboard/performance"] },
    ],
  },
  {
    id: "attendance",
    title: "حضور و غیاب",
    groups: [
      {
        id: "attendance",
        title: "حضور و غیاب",
        icon: Fingerprint,
        pages: [
          "/dashboard/attendance/records",
          "/dashboard/attendance/monthly",
          "/dashboard/attendance/calendar",
          "/dashboard/attendance/requests",
          "/dashboard/attendance/approvals",
          "/dashboard/attendance/holidays",
          "/dashboard/attendance/shifts",
          "/dashboard/attendance/reports",
        ],
      },
    ],
  },
  {
    id: "worklog",
    title: "عملکرد",
    groups: [
      { id: "worklog", title: "ثبت عملکرد", icon: ListTodo, pages: ["/dashboard/work-log/reports"] },
    ],
  },
];

const ADMIN_LOCKED_DISPLAY = [
  { page: "/dashboard/ai-settings",          label: "هوش مصنوعی" },
  { page: "/dashboard/access",               label: "دسترسی صفحات" },
  { page: "/dashboard/system-logs",          label: "لاگ سیستم" },
  { page: "/dashboard/attendance/settings",  label: "تنظیمات حضور و غیاب" },
  { page: "/dashboard/attendance/sync",      label: "پایش همگام‌سازی" },
  { page: "/dashboard/attendance/work-rules",label: "قوانین کارکرد" },
];

const UNIVERSAL_DISPLAY = [
  { page: "/dashboard",                   label: "نمای کلی",          icon: LayoutDashboard },
  { page: "/dashboard/chat",              label: "گفتگو با AI",       icon: MessageSquare },
  { page: "/dashboard/profile",           label: "پروفایل",           icon: User },
  { page: "/dashboard/attendance/my",     label: "حضور من",           icon: Fingerprint },
  { page: "/dashboard/work-log/my",       label: "عملکرد من",         icon: ListTodo },
  { page: "/dashboard/worldmonitor",      label: "پایش جهانی",        icon: Globe },
  { page: "/dashboard/biosecurity",       label: "پایش امنیت زیستی",  icon: Biohazard },
];

export default function AccessPage() {
  React.useEffect(() => { document.title = pageTitle("دسترسی صفحات"); }, []);
  const toast = useToast();
  const token = typeof window !== "undefined" ? localStorage.getItem("token") : null;
  const authH = { Authorization: `Bearer ${token}` };

  const [pages, setPages] = React.useState<KnownPage[]>([]);
  const [depts, setDepts] = React.useState<Dept[]>([]);
  const [selectedDept, setSelectedDept] = React.useState<string>("");
  const [matrix, setMatrix] = React.useState<Matrix>({});
  const [loading, setLoading] = React.useState(true);
  const [saving, setSaving] = React.useState<string | null>(null);
  const [deptOpen, setDeptOpen] = React.useState(false);
  const [openGroups, setOpenGroups] = React.useState<Set<string>>(
    () => new Set(SECTIONS.flatMap(s => s.groups.map(g => g.id)))
  );
  const deptRef = React.useRef<HTMLDivElement>(null);
  // "dept" = department/role matrix; "person" = per-person grants (added on top of the department result).
  const [mode, setMode] = React.useState<"dept" | "person">("dept");

  React.useEffect(() => {
    const h = (e: MouseEvent) => { if (!deptRef.current?.contains(e.target as Node)) setDeptOpen(false); };
    document.addEventListener("mousedown", h);
    return () => document.removeEventListener("mousedown", h);
  }, []);

  async function loadAll() {
    setLoading(true);
    try {
      const [pRes, dRes] = await Promise.all([
        fetch(`${API}/permissions/pages`, { headers: authH }),
        fetch(`${API}/departments`, { headers: authH }),
      ]);
      const rawPages = pRes.ok ? await pRes.json() : [];
      const pageList: KnownPage[] = rawPages.map((p: any) => ({ page: p.path ?? p.page, label: p.label }));
      const deptList: Dept[] = dRes.ok ? await dRes.json() : [];
      setPages(pageList.filter(p => !ADMIN_LOCKED.includes(p.page) && !UNIVERSAL_PAGES.includes(p.page)));
      setDepts(deptList);
      if (deptList.length > 0 && !selectedDept) setSelectedDept(deptList[0].id);
    } finally { setLoading(false); }
  }

  React.useEffect(() => { loadAll(); }, []);

  React.useEffect(() => {
    if (!selectedDept) return;
    loadDeptPerms(selectedDept);
  }, [selectedDept]);

  const pagesRef = React.useRef<KnownPage[]>([]);
  React.useEffect(() => { pagesRef.current = pages; }, [pages]);

  async function loadDeptPerms(deptId: string) {
    const res = await fetch(`${API}/permissions?departmentId=${deptId}`, { headers: authH });
    if (!res.ok) return;
    const rows: PermRow[] = await res.json();
    const m: Matrix = {};
    const flagsOf = (r: PermRow): Flags => ({ canRead: r.canRead, canCreate: !!r.canCreate, canWrite: !!r.canWrite, canDelete: !!r.canDelete });
    for (const p of pagesRef.current) m[p.page] = emptyRow();
    const wildcardValues: Record<string, Flags> = {};
    for (const r of rows) {
      if (r.role === "*") wildcardValues[r.page] = flagsOf(r);
    }
    for (const page of Object.keys(m)) {
      if (wildcardValues[page] !== undefined) {
        CONFIGURABLE_ROLES.forEach(ro => { m[page][ro] = { ...wildcardValues[page] }; });
      }
    }
    for (const r of rows) {
      if (CONFIGURABLE_ROLES.includes(r.role as CRole)) {
        if (!m[r.page]) m[r.page] = emptyRow();
        m[r.page][r.role as CRole] = flagsOf(r);
      }
    }
    setMatrix(m);
  }

  async function savePermission(page: string, role: CRole, flags: Partial<Flags>) {
    const res = await fetch(`${API}/permissions`, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...authH },
      body: JSON.stringify({ departmentId: selectedDept, page, role, ...flags }),
    });
    if (!res.ok) throw new Error("save failed");
  }

  async function toggle(page: string, role: CRole, action: keyof Flags = "canRead") {
    if (!selectedDept) return;
    const next = !(matrix[page]?.[role] ?? NONE)[action];
    const key = `${page}|${role}|${action}`;
    setSaving(key);
    try {
      // Add/edit and delete need the page to be visible, so granting them also grants view
      await savePermission(page, role, action === "canRead" ? { canRead: next } : { [action]: next, ...(next ? { canRead: true } : {}) });
      await loadDeptPerms(selectedDept);
    } catch { toast.error("خطا در ذخیره"); }
    finally { setSaving(null); }
  }

  async function toggleAll(page: string) {
    if (!selectedDept) return;
    const cur = matrix[page] ?? emptyRow();
    const newVal = !CONFIGURABLE_ROLES.every(r => isFull(page, cur[r]));
    const key = `${page}|all`;
    setSaving(key);
    try {
      await Promise.all(CONFIGURABLE_ROLES.map(r => savePermission(page, r, fullFlags(page, newVal))));
      await loadDeptPerms(selectedDept);
    } catch { toast.error("خطا در ذخیره"); }
    finally { setSaving(null); }
  }

  async function toggleGroupAll(groupPages: string[], enable: boolean) {
    if (!selectedDept) return;
    const key = `group|${groupPages[0]}`;
    setSaving(key);
    try {
      await Promise.all(
        groupPages.flatMap(page =>
          CONFIGURABLE_ROLES.map(role => savePermission(page, role, fullFlags(page, enable)))
        )
      );
      await loadDeptPerms(selectedDept);
    } catch { toast.error("خطا در ذخیره"); }
    finally { setSaving(null); }
  }

  // Any configurable page not placed in SECTIONS still gets a row, so a newly added page is
  // never silently unmanageable from this screen.
  const allSections = React.useMemo(() => {
    const placed = new Set(SECTIONS.flatMap(sec => sec.groups.flatMap(g => g.pages)));
    const rest = pages.map(p => p.page).filter(p => !placed.has(p));
    return rest.length
      ? [...SECTIONS, { id: "other", title: "سایر صفحات", groups: [{ id: "other", title: "سایر صفحات", icon: Layers, pages: rest }] }]
      : SECTIONS;
  }, [pages]);

  const pageMap = React.useMemo(() => {
    const m = new Map<string, string>();
    pages.forEach(p => m.set(p.page, p.label));
    return m;
  }, [pages]);

  const toggleGroup = (groupId: string) => {
    setOpenGroups(prev => {
      const next = new Set(prev);
      if (next.has(groupId)) next.delete(groupId); else next.add(groupId);
      return next;
    });
  };

  const selectedDeptName = depts.find(d => d.id === selectedDept)?.name || "انتخاب بخش";

  return (
    <div className="space-y-4 max-w-5xl" dir="rtl">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-xl font-bold text-theme-primary flex items-center gap-2">
            <ShieldCheck className="w-5 h-5 text-brand-600" />
            مدیریت دسترسی و ناوبری
          </h1>
          <p className="text-theme-muted text-sm mt-0.5">کنترل دسترسی هر بخش به صفحات و منوی ناوبری سامانه</p>
        </div>
        <button onClick={loadAll} disabled={loading}
          className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-theme text-theme-secondary text-sm hover:bg-theme-hover transition-colors">
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`} />
          بروزرسانی
        </button>
      </div>

      {/* Mode switch */}
      <div className="flex bg-theme-secondary border border-theme p-1 rounded-xl w-fit">
        {([["dept", "بر اساس بخش و نقش", Building2], ["person", "دسترسی اختصاصی افراد", UserCheck]] as const).map(([k, l, I]) => (
          <button key={k} onClick={() => setMode(k)} className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium ${mode === k ? "bg-theme-card shadow text-theme-primary" : "text-theme-muted"}`}>
            <I className="w-3.5 h-3.5" /> {l}
          </button>
        ))}
      </div>

      {mode === "person" ? (
        <PersonAccess sections={allSections} pageMap={pageMap} authH={authH} />
      ) : (<>
      {/* Department selector */}
      {/* relative z-30: own stacking layer so the dropdown opens above the cards below */}
      <div className="relative z-30 flex items-center gap-3 px-4 py-3 rounded-xl border border-theme bg-theme-card">
        <Building2 className="w-4 h-4 text-brand-500 shrink-0" />
        <span className="text-sm font-medium text-theme-primary">بخش سازمانی:</span>
        <div className="relative" ref={deptRef}>
          <button onClick={() => setDeptOpen(!deptOpen)}
            className="flex items-center gap-2 px-3 py-1.5 rounded-lg border border-theme bg-theme-secondary text-sm text-theme-primary hover:bg-theme-hover transition-colors min-w-[160px]">
            <span className="flex-1 text-right">{selectedDeptName}</span>
            <ChevronDown className={`w-3.5 h-3.5 text-theme-muted transition-transform ${deptOpen ? "rotate-180" : ""}`} />
          </button>
          {deptOpen && (
            <div className="absolute top-full right-0 mt-1 z-50 bg-theme-card border border-theme rounded-xl shadow-xl w-56 overflow-hidden">
              {depts.map(d => (
                <button key={d.id} onClick={() => { setSelectedDept(d.id); setDeptOpen(false); }}
                  className={`w-full text-right px-3 py-2.5 text-sm transition-colors hover:bg-theme-hover ${d.id === selectedDept ? "bg-brand-50 dark:bg-brand-900/20 text-brand-600 dark:text-brand-400 font-medium" : "text-theme-secondary"}`}>
                  {d.name}
                </button>
              ))}
            </div>
          )}
        </div>
        <span className="text-xs text-theme-muted mr-auto flex items-center gap-1.5">
          <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
          تغییرات فوری اعمال می‌شوند
        </span>
      </div>

      {/* Navigation info note */}
      <div className="flex items-start gap-2.5 px-4 py-3 rounded-xl border border-brand-200 dark:border-brand-800 bg-brand-50/50 dark:bg-brand-950/20 text-sm">
        <Navigation className="w-4 h-4 text-brand-500 mt-0.5 shrink-0" />
        <span className="text-brand-700 dark:text-brand-300">
          دسترسی به هر صفحه، نمایش آن در <strong>منوی ناوبری سمت راست</strong> کاربران آن بخش را نیز کنترل می‌کند.
        </span>
      </div>

      {/* Admin locked section */}
      <div className="rounded-xl border border-amber-200 dark:border-amber-800 overflow-hidden">
        <div className="flex items-center gap-2 px-4 py-2.5 bg-amber-50/80 dark:bg-amber-950/30 border-b border-amber-200 dark:border-amber-800">
          <Lock className="w-4 h-4 text-amber-600 dark:text-amber-400" />
          <span className="font-semibold text-sm text-amber-700 dark:text-amber-300">صفحات سیستمی</span>
          <span className="text-xs text-amber-600/70 dark:text-amber-400/70">— فقط مدیر ارشد، غیرقابل تغییر</span>
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-px bg-amber-100/50 dark:bg-amber-900/10">
          {ADMIN_LOCKED_DISPLAY.map(p => (
            <div key={p.page} className="flex items-center gap-2 px-3 py-2 bg-theme-card">
              <Lock className="w-3 h-3 text-amber-400 shrink-0" />
              <span className="text-xs text-theme-secondary truncate">{p.label}</span>
            </div>
          ))}
        </div>
      </div>

      {/* Universal pages section */}
      <div className="rounded-xl border border-emerald-200 dark:border-emerald-800 overflow-hidden">
        <div className="flex items-center gap-2 px-4 py-2.5 bg-emerald-50/80 dark:bg-emerald-950/30 border-b border-emerald-200 dark:border-emerald-800">
          <Check className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
          <span className="font-semibold text-sm text-emerald-700 dark:text-emerald-300">صفحات عمومی</span>
          <span className="text-xs text-emerald-600/70 dark:text-emerald-400/70">— همه کاربران احراز هویت‌شده، غیرقابل تغییر</span>
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-5 gap-px bg-emerald-100/30 dark:bg-emerald-900/10">
          {UNIVERSAL_DISPLAY.map(p => (
            <div key={p.page} className="flex items-center gap-2 px-3 py-2 bg-theme-card">
              <p.icon className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
              <span className="text-xs text-theme-secondary truncate">{p.label}</span>
            </div>
          ))}
        </div>
      </div>

      {/* Configurable sections */}
      {loading ? (
        <div className="rounded-xl border border-theme bg-theme-card py-16 text-center text-theme-muted text-sm">
          در حال بارگذاری...
        </div>
      ) : (
        <div className="space-y-6">
          {allSections.map(section => {
            const resolvedGroups = section.groups.map(group => ({
              ...group,
              resolvedPages: group.pages
                .filter(path => pageMap.has(path))
                .map(path => ({ page: path, label: pageMap.get(path)! })),
            })).filter(g => g.resolvedPages.length > 0);

            if (resolvedGroups.length === 0) return null;

            return (
              <div key={section.id}>
                {/* Section label */}
                <div className="flex items-center gap-2 mb-2 px-1">
                  <span className="text-xs font-bold text-theme-muted uppercase tracking-widest">{section.title}</span>
                  <div className="flex-1 h-px bg-theme-secondary/50" />
                </div>

                <div className="space-y-2">
                  {resolvedGroups.map(group => {
                    const isOpen = openGroups.has(group.id);
                    const GroupIcon = group.icon;

                    // Compute group-level stats
                    const totalCells = group.resolvedPages.length * CONFIGURABLE_ROLES.length;
                    const grantedCells = group.resolvedPages.reduce((acc, p) => {
                      const cur = matrix[p.page] ?? emptyRow();
                      return acc + CONFIGURABLE_ROLES.filter(r => isFull(p.page, cur[r])).length;
                    }, 0);
                    const groupAllOn = grantedCells === totalCells;
                    const groupSomeOn = grantedCells > 0;
                    const groupKey = `group|${group.pages[0]}`;
                    const isGroupSaving = saving === groupKey;

                    return (
                      <div key={group.id} className="rounded-xl border border-theme overflow-hidden bg-theme-card">
                        {/* Group header */}
                        <div className={`flex items-center gap-3 px-4 py-3 border-b border-theme cursor-pointer select-none transition-colors
                          ${isOpen ? "bg-theme-secondary/50" : "hover:bg-theme-hover"}`}
                          onClick={() => toggleGroup(group.id)}>
                          <GroupIcon className="w-4 h-4 text-brand-500 shrink-0" />
                          <span className="font-medium text-sm text-theme-primary flex-1">{group.title}</span>
                          <span className="text-xs text-theme-muted">
                            {group.resolvedPages.length} صفحه
                          </span>

                          {/* Group quick-toggle */}
                          <button
                            onClick={e => { e.stopPropagation(); toggleGroupAll(group.pages.filter(p => pageMap.has(p)), !groupAllOn); }}
                            disabled={!!saving}
                            title={groupAllOn ? "حذف همه دسترسی‌های گروه" : "دسترسی کامل برای گروه"}
                            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-xs font-medium transition-all ${
                              isGroupSaving ? "opacity-60 cursor-wait" :
                              groupAllOn
                                ? "bg-emerald-500 border-emerald-400 text-white hover:bg-emerald-600"
                                : groupSomeOn
                                ? "bg-brand-100 dark:bg-brand-900/30 border-brand-300 dark:border-brand-700 text-brand-600 dark:text-brand-400"
                                : "bg-theme-secondary border-theme text-theme-muted hover:border-brand-400 hover:text-brand-500"
                            }`}
                          >
                            {isGroupSaving
                              ? <div className="w-3 h-3 border-2 border-current border-t-transparent rounded-full animate-spin" />
                              : groupAllOn ? <Check className="w-3 h-3" /> : <span className="w-3 h-3 flex items-center justify-center">{groupAllOn ? "✓" : groupSomeOn ? "−" : "+"}</span>
                            }
                            {groupAllOn ? "همه دسترسی دارند" : groupSomeOn ? `${grantedCells}/${totalCells} دسترسی` : "بدون دسترسی"}
                          </button>

                          <ChevronDown className={`w-4 h-4 text-theme-muted transition-transform duration-200 ${isOpen ? "rotate-180" : ""}`} />
                        </div>

                        {/* Permission matrix */}
                        {isOpen && (
                          <div className="overflow-x-auto">
                            <table className="w-full text-sm">
                              <thead>
                                <tr className="border-b border-theme bg-theme-secondary/30">
                                  <th className="text-right px-4 py-2 font-medium text-theme-muted text-xs">صفحه</th>
                                  {CONFIGURABLE_ROLES.map(r => (
                                    <th key={r} className="text-center px-3 py-2 font-medium text-xs w-32">
                                      <span className={`inline-flex items-center px-2 py-0.5 rounded-full border text-xs font-medium ${ROLE_COLORS[r]}`}>
                                        {ROLE_LABELS[r]}
                                      </span>
                                    </th>
                                  ))}
                                  <th className="text-center px-3 py-2 font-medium text-theme-muted text-xs w-14">همه</th>
                                </tr>
                              </thead>
                              <tbody className="divide-y divide-theme">
                                {group.resolvedPages.map(({ page, label }) => {
                                  const cur = matrix[page] ?? emptyRow();
                                  const allOn = CONFIGURABLE_ROLES.every(r => isFull(page, cur[r]));
                                  const someOn = CONFIGURABLE_ROLES.some(r => cur[r].canRead);
                                  const allKey = `${page}|all`;
                                  return (
                                    <tr key={page} className="hover:bg-theme-hover/50 transition-colors group">
                                      <td className="px-4 py-2.5">
                                        <div className="flex items-center gap-2">
                                          <span className="font-medium text-theme-primary text-sm">{label}</span>
                                          <code className="text-[10px] text-theme-muted font-mono bg-theme-hover px-1.5 py-0.5 rounded hidden group-hover:inline">{page}</code>
                                        </div>
                                      </td>
                                      {CONFIGURABLE_ROLES.map(role => {
                                        const on = cur[role].canRead;
                                        const key = `${page}|${role}|canRead`;
                                        const isSaving = saving === key || saving === allKey || saving === groupKey;
                                        if (isActionPage(page)) return (
                                          <td key={role} className="px-3 py-2.5 text-center">
                                            <div className="inline-flex items-center gap-1">
                                              {actionsOf(page).map(k => ({ key: k, ...ACTION_META[k], label: actionLabel(page, k) })).map(a => {
                                                const aOn = cur[role][a.key];
                                                const aSaving = saving === `${page}|${role}|${a.key}` || saving === allKey || saving === groupKey;
                                                return (
                                                  <button
                                                    key={a.key}
                                                    onClick={() => toggle(page, role, a.key)}
                                                    disabled={!!saving}
                                                    title={`${a.label}: ${aOn ? "دارد" : "ندارد"}`}
                                                    className={`inline-flex items-center justify-center w-7 h-7 rounded-md border transition-all ${
                                                      aSaving ? "opacity-60 cursor-wait" :
                                                      aOn ? a.on : "bg-theme-secondary border-theme text-theme-muted hover:border-slate-400 hover:text-theme-secondary"
                                                    }`}
                                                  >
                                                    {aSaving
                                                      ? <div className="w-3 h-3 border-2 border-current border-t-transparent rounded-full animate-spin" />
                                                      : <a.icon className="w-3.5 h-3.5" />
                                                    }
                                                  </button>
                                                );
                                              })}
                                            </div>
                                          </td>
                                        );
                                        return (
                                          <td key={role} className="px-3 py-2.5 text-center">
                                            <button
                                              onClick={() => toggle(page, role)}
                                              disabled={!!saving}
                                              className={`inline-flex items-center justify-center w-8 h-8 rounded-lg border transition-all ${
                                                isSaving ? "opacity-60 cursor-wait" :
                                                on
                                                  ? "bg-emerald-500 border-emerald-400 text-white hover:bg-emerald-600"
                                                  : "bg-theme-secondary border-theme text-theme-muted hover:border-slate-400 hover:text-theme-secondary"
                                              }`}
                                            >
                                              {isSaving
                                                ? <div className="w-3 h-3 border-2 border-current border-t-transparent rounded-full animate-spin" />
                                                : on ? <Check className="w-3.5 h-3.5" /> : <X className="w-3.5 h-3.5" />
                                              }
                                            </button>
                                          </td>
                                        );
                                      })}
                                      {/* Row all-toggle */}
                                      <td className="px-3 py-2.5 text-center">
                                        <button
                                          onClick={() => toggleAll(page)}
                                          disabled={!!saving}
                                          title={allOn ? "حذف دسترسی همه نقش‌ها" : "دسترسی همه نقش‌ها"}
                                          className={`inline-flex items-center justify-center w-8 h-8 rounded-lg border transition-all ${
                                            saving === allKey ? "opacity-60 cursor-wait" :
                                            allOn
                                              ? "bg-brand-500 border-brand-400 text-white hover:bg-brand-600"
                                              : someOn
                                              ? "bg-brand-100 dark:bg-brand-900/30 border-brand-300 dark:border-brand-700 text-brand-600 dark:text-brand-400"
                                              : "bg-theme-secondary border-theme text-theme-muted hover:border-brand-400 hover:text-brand-500"
                                          }`}
                                        >
                                          {saving === allKey
                                            ? <div className="w-3 h-3 border-2 border-current border-t-transparent rounded-full animate-spin" />
                                            : allOn
                                            ? <Check className="w-3.5 h-3.5" />
                                            : someOn
                                            ? <span className="w-2 h-0.5 bg-current rounded block" />
                                            : <Check className="w-3.5 h-3.5 opacity-30" />
                                          }
                                        </button>
                                      </td>
                                    </tr>
                                  );
                                })}
                              </tbody>
                            </table>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>
      )}

      </>)}

      {/* Legend */}
      <div className="flex flex-wrap items-center gap-4 px-4 py-2.5 rounded-xl border border-theme bg-theme-secondary/30">
        <span className="flex items-center gap-1.5 text-xs text-theme-muted">
          <span className="w-4 h-4 rounded bg-emerald-500 flex items-center justify-center"><Check className="w-2.5 h-2.5 text-white" /></span>
          دسترسی دارد — در منوی کاربر نمایش داده می‌شود
        </span>
        <span className="flex items-center gap-1.5 text-xs text-theme-muted">
          <span className="w-4 h-4 rounded bg-theme-secondary border border-theme flex items-center justify-center"><X className="w-2.5 h-2.5" /></span>
          بدون دسترسی — از منوی کاربر پنهان می‌شود
        </span>
        {(Object.keys(ACTION_META) as (keyof Flags)[]).map(k => ({ key: k, ...ACTION_META[k] })).map(a => (
          <span key={a.key} className="flex items-center gap-1.5 text-xs text-theme-muted">
            <span className={`w-4 h-4 rounded flex items-center justify-center ${a.on}`}><a.icon className="w-2.5 h-2.5" /></span>
            {a.label}
          </span>
        ))}
        <span className="text-xs text-theme-muted mr-auto">مدیر ارشد (ADMIN) همیشه به تمام صفحات دسترسی دارد</span>
      </div>
    </div>
  );
}

// ═════════════════════ Per-person grants (UserPagePermission) ═════════════════════
// A grant here only ADDS to what the person's department/role already allows — it never
// takes access away. Removing every flag on a page deletes the grant row.
type Grant = { userId: string; page: string } & Flags & { user?: { firstName: string; lastName: string; department?: { name: string } | null } };

function PersonAccess({ sections, pageMap, authH }: { sections: Section[]; pageMap: Map<string, string>; authH: Record<string, string> }) {
  const toast = useToast();
  const [users, setUsers] = React.useState<any[]>([]);
  const [userId, setUserId] = React.useState("");
  const [all, setAll] = React.useState<Grant[]>([]);
  const [saving, setSaving] = React.useState<string | null>(null);

  React.useEffect(() => {
    fetch(`${API}/users/brief`, { headers: authH }).then(r => r.ok ? r.json() : []).then(u => setUsers(Array.isArray(u) ? u : [])).catch(() => {});
    // eslint-disable-next-line
  }, []);

  const loadAll = React.useCallback(async () => {
    const r = await fetch(`${API}/permissions/users`, { headers: authH });
    setAll(r.ok ? await r.json() : []);
    // eslint-disable-next-line
  }, []);
  React.useEffect(() => { loadAll(); }, [loadAll]);

  // ADMIN already has everything, so admins aren't offered here.
  const personOptions = users.filter(u => u.role !== "ADMIN").map(u => ({
    id: u.id, name: `${u.firstName} ${u.lastName}${u.department?.name ? ` — ${u.department.name}` : ""}`,
    search: `${u.firstName} ${u.lastName} ${u.phone || ""} ${u.attendanceCardNo || ""}`,
  }));
  const grantOf = (page: string): Flags => {
    const g = all.find(x => x.userId === userId && x.page === page);
    return g ? { canRead: g.canRead, canCreate: !!g.canCreate, canWrite: !!g.canWrite, canDelete: !!g.canDelete } : { ...NONE };
  };

  async function save(page: string, next: Flags) {
    setSaving(page);
    try {
      const empty = !next.canRead && !next.canCreate && !next.canWrite && !next.canDelete;
      const res = empty
        ? await fetch(`${API}/permissions/users/${userId}?page=${encodeURIComponent(page)}`, { method: "DELETE", headers: authH })
        : await fetch(`${API}/permissions/users`, { method: "POST", headers: { "Content-Type": "application/json", ...authH }, body: JSON.stringify({ userId, page, ...next }) });
      if (!res.ok) throw new Error();
      await loadAll();
    } catch { toast.error("خطا در ذخیره"); }
    finally { setSaving(null); }
  }

  function toggle(page: string, k: keyof Flags) {
    const cur = grantOf(page);
    const next: Flags = { ...cur, [k]: !cur[k] };
    if (k !== "canRead" && next[k]) next.canRead = true;            // any action implies view
    if (k === "canRead" && !next.canRead) Object.assign(next, NONE);  // no view ⇒ nothing
    save(page, next);
  }

  const byUser = React.useMemo(() => {
    const m = new Map<string, Grant[]>();
    for (const g of all) { const a = m.get(g.userId) || []; a.push(g); m.set(g.userId, a); }
    return [...m.entries()];
  }, [all]);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3 px-4 py-3 rounded-xl border border-theme bg-theme-card">
        <UserCheck className="w-4 h-4 text-brand-500 shrink-0" />
        <span className="text-sm font-medium text-theme-primary">شخص:</span>
        <div className="w-80 max-w-full"><SearchSelect options={personOptions} value={userId} onChange={setUserId} searchKey="search" placeholder="جستجوی کاربر (نام/موبایل/کارت)" /></div>
        <span className="text-xs text-theme-muted mr-auto">این دسترسی‌ها به دسترسی بخش و نقش شخص اضافه می‌شوند و چیزی را از او نمی‌گیرند.</span>
      </div>

      {userId ? (
        <div className="space-y-3">
          {sections.map(section => {
            const rows = section.groups.flatMap(g => g.pages).filter(p => pageMap.has(p));
            if (!rows.length) return null;
            return (
              <div key={section.id} className="rounded-xl border border-theme overflow-hidden bg-theme-card">
                <div className="px-4 py-2 bg-theme-secondary/40 border-b border-theme text-xs font-bold text-theme-muted">{section.title}</div>
                <div className="divide-y divide-theme">
                  {rows.map(page => {
                    const f = grantOf(page);
                    const busy = saving === page;
                    return (
                      <div key={page} className="flex flex-wrap items-center gap-3 px-4 py-2.5">
                        <span className="flex-1 text-sm text-theme-primary">{pageMap.get(page)}</span>
                        <div className="inline-flex items-center gap-1">
                          {actionsOf(page).map(k => {
                            const m = ACTION_META[k]; const on = f[k];
                            return (
                              <button key={k} onClick={() => toggle(page, k)} disabled={!!saving} title={`${actionLabel(page, k)}: ${on ? "دارد" : "ندارد"}`}
                                className={`inline-flex items-center gap-1 h-7 px-2 rounded-md border text-[11px] transition-all ${busy ? "opacity-60 cursor-wait" : on ? m.on : "bg-theme-secondary border-theme text-theme-muted hover:border-slate-400"}`}>
                                <m.icon className="w-3.5 h-3.5" /> {actionLabel(page, k)}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        <div className="rounded-xl border border-theme bg-theme-card py-10 text-center text-sm text-theme-muted">یک کاربر انتخاب کنید تا دسترسی‌های اختصاصی او را تنظیم کنید.</div>
      )}

      {/* Every per-person grant, for an at-a-glance audit */}
      <div className="rounded-xl border border-theme overflow-hidden bg-theme-card">
        <div className="px-4 py-2.5 border-b border-theme text-sm font-semibold text-theme-primary">همه دسترسی‌های اختصاصی ({all.length.toLocaleString("fa-IR")})</div>
        {byUser.length === 0 ? (
          <div className="py-6 text-center text-xs text-theme-muted">هنوز دسترسی اختصاصی ثبت نشده</div>
        ) : (
          <ul className="divide-y divide-theme">
            {byUser.map(([uid, gs]) => (
              <li key={uid} className="px-4 py-2.5 flex flex-wrap items-center gap-2 text-sm">
                <button onClick={() => setUserId(uid)} className="font-medium text-brand-600 hover:underline">{gs[0].user ? `${gs[0].user.firstName} ${gs[0].user.lastName}` : uid}</button>
                {gs[0].user?.department?.name && <span className="text-xs text-theme-muted">({gs[0].user.department.name})</span>}
                <span className="flex flex-wrap gap-1">
                  {gs.map(g => (
                    <span key={g.page} className="text-[11px] px-2 py-0.5 rounded-full bg-theme-secondary border border-theme text-theme-secondary">
                      {pageMap.get(g.page) || g.page}
                      {isActionPage(g.page) && `: ${actionsOf(g.page).filter(k => g[k]).map(k => actionLabel(g.page, k)).join("، ")}`}
                    </span>
                  ))}
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
