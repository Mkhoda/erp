"use client";
import React from "react";
import { Ban, Cake, CheckCircle, Download, FolderTree, LayoutGrid, List, LogIn, LogOut, Monitor, Pencil, Plus, Smartphone, Upload, Users as UsersIcon, X } from "lucide-react";
import PageHeader from "../../components/ui/PageHeader";
import SearchBar from "../../components/ui/SearchBar";
import SkeletonTable, { SkeletonCards } from "../../components/ui/SkeletonTable";
import { EmptyStateBox } from "../../components/ui/EmptyState";
import { useConfirm } from "../../components/ui/ConfirmDialog";
import { useToast } from "../../components/ui/Toast";
import { PhoneFilters } from "../../components/mobile/PhoneParts";
import { pageTitle } from "../../../lib/branding";
import { useIsPhone } from "../../../lib/phone-ui";
import { storeToken } from "../../../lib/session";
import { latinDigits, normalizeTo98 } from "../../../lib/phone";
import { callApi, fa } from "../../components/settings/api";
import BulkImportModal from "../../components/users/BulkImportModal";
import RowMenu, { MenuItem } from "../../components/users/RowMenu";
import UserForm from "../../components/users/UserForm";
import { GENDERS, MISSING, MissingKey, ROLES, User, ageOf, birthdayIn, faDay, fullName, isOnline, isPlaceholder, lastSeen, showPhone, usersCsv } from "../../components/users/user-meta";

type Group = "active" | "online" | "app" | "birthday" | "incomplete" | "placeholder" | "disabled";
const needsData = (u: User) => Object.values(MISSING).some(m => m.test(u));
const GROUPS: { key: Group; label: string; test: (u: User) => boolean; optional?: boolean }[] = [
  { key: "active", label: "فعال", test: u => !u.disabled },
  { key: "online", label: "آنلاین", test: u => !u.disabled && isOnline(u) },
  { key: "app", label: "برنامه نصب‌شده", test: u => !u.disabled && !!u.appSessions },
  { key: "birthday", label: "تولد تا یک هفته", test: u => !u.disabled && birthdayIn(u.birthDate) !== null },
  { key: "incomplete", label: "اطلاعات ناقص", test: u => !u.disabled && needsData(u) },
  { key: "disabled", label: "غیرفعال", test: u => !!u.disabled && !isPlaceholder(u), optional: true },
  { key: "placeholder", label: "کارت‌های بی‌نام", test: isPlaceholder, optional: true },
];
const SORTS = {
  name: ["نام", (a: User, b: User) => fullName(a).localeCompare(fullName(b), "fa")],
  seen: ["آخرین بازدید", (a: User, b: User) => (b.lastSeenAt ?? "").localeCompare(a.lastSeenAt ?? "")],
  newest: ["تازه‌ترین عضو", (a: User, b: User) => (b.createdAt ?? "").localeCompare(a.createdAt ?? "")],
  joined: ["سابقه همکاری", (a: User, b: User) => (a.cooperationStartDate ?? "9").localeCompare(b.cooperationStartDate ?? "9")],
} as const;
const BULK = {
  addDepartment: "افزودن به دپارتمان", moveDepartment: "انتقال به دپارتمان (فقط همین)", removeDepartment: "حذف از دپارتمان", setRole: "تغییر نقش",
  setGender: "ثبت جنسیت", setLimits: "سقف نشست‌ها", signOut: "خروج از همه دستگاه‌ها", enable: "فعال کردن", disable: "غیرفعال کردن", purgeCards: "حذف کامل از سامانه",
} as const;
type BulkAction = keyof typeof BULK;

export default function UsersPage() {
  React.useEffect(() => { document.title = pageTitle("مدیریت کاربران"); }, []);
  const toast = useToast();
  const { confirm, Dialog } = useConfirm();
  const phone = useIsPhone();

  const [users, setUsers] = React.useState<User[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [failed, setFailed] = React.useState<string | null>(null);
  const [departments, setDepartments] = React.useState<{ id: string; name: string }[]>([]);
  const [schedules, setSchedules] = React.useState<{ id: string; name: string; isDefault: boolean }[]>([]);
  const [me, setMe] = React.useState<{ id: string; role: string } | null>(null);
  const [view, setView] = React.useState<"list" | "grid">("list");
  const [query, setQuery] = React.useState("");
  const [group, setGroup] = React.useState<Group>("active");
  const [missing, setMissing] = React.useState<MissingKey | null>(null);
  const [role, setRole] = React.useState("");
  const [department, setDepartment] = React.useState("");
  const [sort, setSort] = React.useState<keyof typeof SORTS>("name");
  const [page, setPage] = React.useState(1);
  const [pageSize, setPageSize] = React.useState(25);
  const [selected, setSelected] = React.useState<Set<string>>(new Set());
  const [bulk, setBulk] = React.useState({ action: "" as BulkAction | "", departmentId: "", role: "USER", gender: "FEMALE", maxSessions: "", maxAppSessions: "" });
  const [bulkBusy, setBulkBusy] = React.useState(false);
  const [form, setForm] = React.useState<{ user: User | null } | null>(null);
  const [importing, setImporting] = React.useState(false);
  const isAdmin = me?.role === "ADMIN"; // only an admin may change people; others see the list

  const load = React.useCallback(async () => {
    try { setUsers(await callApi<User[]>("/users")); setFailed(null); }
    catch (e: any) { setFailed(e.message); } finally { setLoading(false); }
  }, []);
  React.useEffect(() => {
    load();
    callApi("/departments").then(d => setDepartments(Array.isArray(d) ? d : [])).catch(() => {});
    callApi("/attendance/schedules-lite").then(d => setSchedules(Array.isArray(d) ? d : [])).catch(() => {});
    callApi("/auth/me").then(d => setMe({ id: d.id, role: d.role })).catch(() => {});
    // Other pages link here to a list of people with something missing (/dashboard/users?missing=gender)
    const m = new URLSearchParams(window.location.search).get("missing");
    if (m && m in MISSING) { setGroup("incomplete"); setMissing(m as MissingKey); }
  }, [load]);

  const counts = React.useMemo(() => Object.fromEntries(GROUPS.map(g => [g.key, users.filter(g.test).length])) as Record<Group, number>, [users]);
  const filtered = React.useMemo(() => {
    const q = latinDigits(query).trim().toLowerCase();
    const digits = q.replace(/\D/g, "");
    const asPhone = /^0\d+$/.test(digits) ? (digits.length >= 11 ? normalizeTo98(digits) : `98${digits.slice(1)}`) : digits; // stored as 98912…, typed as 0912…
    const test = GROUPS.find(g => g.key === group)!.test;
    return users.filter(u =>
      test(u) && (group !== "incomplete" || !missing || MISSING[missing].test(u)) && (!role || u.role === role) && (!department || u.userDepartments?.some(d => d.departmentId === department))
      && (!q || fullName(u).toLowerCase().includes(q) || (u.email ?? "").toLowerCase().includes(q) || (u.attendanceCardNo ?? "").includes(q) || (!!digits && (u.phone ?? "").includes(asPhone))),
    ).sort(SORTS[sort][1]);
  }, [users, query, group, missing, role, department, sort]);

  React.useEffect(() => { setPage(1); setSelected(new Set()); }, [query, group, missing, role, department, pageSize]);
  const pages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const current = Math.min(page, pages);
  const shown = filtered.slice((current - 1) * pageSize, current * pageSize);
  const allShown = shown.length > 0 && shown.every(u => selected.has(u.id));
  const toggle = (id: string) => setSelected(s => { const n = new Set(s); if (!n.delete(id)) n.add(id); return n; });
  const toggleShown = () => setSelected(s => { const n = new Set(s); shown.forEach(u => (allShown ? n.delete(u.id) : n.add(u.id))); return n; });

  // ── actions ─────────────────────────────────────────────────────────────
  async function run(work: () => Promise<unknown>, done: string) {
    try { await work(); toast.success(done); await load(); } catch (e: any) { toast.error(e.message); }
  }
  async function toggleDisabled(u: User) {
    const ok = u.disabled || await confirm("غیرفعال کردن کاربر", `«${fullName(u)}» دیگر نمی‌تواند وارد سامانه شود. سوابقش می‌ماند.`, "warning");
    if (ok) run(() => callApi(`/users/${u.id}`, "PATCH", { disabled: !u.disabled }), u.disabled ? "کاربر فعال شد" : "کاربر غیرفعال شد");
  }
  async function signOut(u: User) {
    if (await confirm("خروج از همه دستگاه‌ها", `همه نشست‌های «${fullName(u)}» بسته می‌شود و باید دوباره وارد شود.`, "warning")) run(() => callApi("/users/bulk-action", "POST", { ids: [u.id], action: "signOut" }), "از همه دستگاه‌ها خارج شد");
  }
  // The admin token is kept so the dashboard can switch back.
  async function impersonate(u: User) {
    if (!(await confirm("ورود به‌جای کاربر", `با حساب «${fullName(u)}» وارد می‌شوید (حداکثر یک ساعت). این ورود ثبت می‌شود.`, "warning"))) return;
    try {
      const d = await callApi(`/auth/impersonate/${u.id}`, "POST");
      localStorage.setItem("impersonator", JSON.stringify({ token: localStorage.getItem("token"), name: fullName(u) }));
      storeToken(d.access_token);
      window.location.href = "/dashboard";
    } catch (e: any) { toast.error(e.message); }
  }
  async function runBulk() {
    const ids = [...selected], { action, ...values } = bulk;
    if (!action || !ids.length) return;
    if (action.endsWith("Department") && !values.departmentId) return toast.warning("دپارتمان را انتخاب کنید");
    if (action === "setLimits" && values.maxSessions === "" && values.maxAppSessions === "") return toast.warning("دست‌کم یکی از دو سقف را وارد کنید");
    const purge = action === "purgeCards", n = fa(ids.length);
    if (!(await confirm(BULK[action], purge
      ? `${n} کاربر همراه همه سوابق حضور و ثبت‌های کارتشان برای همیشه حذف می‌شوند و کارتشان دیگر در گزارش‌ها نمی‌آید. این کار برگشت ندارد.`
      : `«${BULK[action]}» برای ${n} کاربر انتخاب‌شده انجام شود؟`, purge ? "danger" : "warning"))) return;
    setBulkBusy(true);
    try {
      const limits = Object.fromEntries((["maxSessions", "maxAppSessions"] as const).filter(k => values[k] !== "").map(k => [k, Number(values[k])]));
      const d = await callApi("/users/bulk-action", "POST", { ids, action, departmentId: values.departmentId, role: values.role, gender: values.gender, ...limits });
      if (purge) {
        toast.success(`${fa(d.deleted || 0)} کاربر حذف شد`);
        if (d.failed?.length) toast.warning(`${fa(d.failed.length)} مورد حذف نشد: ${d.failed.slice(0, 3).map((f: any) => `${f.name} (${f.reason})`).join("، ")}`);
      } else toast.success("انجام شد");
      setSelected(new Set()); setBulk(b => ({ ...b, action: "" }));
      await load();
    } catch (e: any) { toast.error(e.message); } finally { setBulkBusy(false); }
  }
  function exportCsv() {
    const list = selected.size ? filtered.filter(u => selected.has(u.id)) : filtered;
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([usersCsv(list)], { type: "text/csv;charset=utf-8" }));
    a.download = "users.csv"; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    toast.success(`${fa(list.length)} کاربر در فایل ذخیره شد`);
  }

  const menu = (u: User): MenuItem[] => !isAdmin ? [] : [
    ...(phone ? [{ label: "ویرایش", icon: Pencil, onClick: () => setForm({ user: u }) }] : []),
    ...(u.role !== "ADMIN" && !u.disabled && u.id !== me!.id ? [{ label: "ورود به‌جای این کاربر", icon: LogIn, onClick: () => impersonate(u) }] : []),
    ...(u.id !== me!.id && (u.appSessions || u.browserSessions) ? [{ label: "خروج از همه دستگاه‌ها", icon: LogOut, onClick: () => signOut(u) }] : []),
    ...(u.id !== me!.id ? [u.disabled ? { label: "فعال کردن", icon: CheckCircle, onClick: () => toggleDisabled(u) } : { label: "غیرفعال کردن", icon: Ban, onClick: () => toggleDisabled(u), danger: true }] : []),
  ];

  const filterCount = [role, department, sort !== "name"].filter(Boolean).length;
  const empty = failed
    ? <EmptyStateBox icon={UsersIcon} title="فهرست کاربران خوانده نشد" description={failed} actionLabel="تلاش دوباره" onAction={load} />
    : <EmptyStateBox icon={UsersIcon} title={group === "birthday" ? "تا یک هفته آینده تولدی نیست" : "کاربری با این مشخصات نیست"} description={query || role || department ? "جستجو یا فیلترها را عوض کنید" : undefined} />;

  return (
    <div className="space-y-4" dir="rtl">
      {Dialog}
      <PageHeader title="مدیریت کاربران" subtitle={loading ? undefined : `${fa(counts.active)} کاربر فعال`} icon={UsersIcon}
        extra={
          <div className="flex p-1 rounded-xl border border-theme bg-theme-secondary max-md:hidden">
            {([["list", "فهرست", List], ["grid", "کارت", LayoutGrid]] as const).map(([v, l, Icon]) => (
              <button key={v} type="button" aria-pressed={view === v} onClick={() => setView(v)} className={`flex items-center gap-1.5 px-3 h-8 rounded-lg text-xs font-medium ${view === v ? "bg-theme-card shadow text-theme-primary" : "text-theme-muted hover:text-theme-secondary"}`}><Icon className="w-3.5 h-3.5" />{l}</button>
            ))}
          </div>
        }
        actions={[
          ...(phone ? [] : [{ label: "دپارتمان‌ها", icon: FolderTree, onClick: () => { window.location.href = "/dashboard/departments"; }, variant: "secondary" as const }]),
          { label: "خروجی اکسل", icon: Download, onClick: exportCsv, variant: "secondary", disabled: !filtered.length },
          ...(isAdmin ? [...(phone ? [] : [{ label: "ورود از فایل", icon: Upload, onClick: () => setImporting(true), variant: "secondary" as const }]), { label: "افزودن کاربر", icon: Plus, onClick: () => setForm({ user: null }) }] : []),
        ]} />

      {/* Groups: each is a count and a filter in one */}
      <div className="flex flex-wrap gap-2 max-md:flex-nowrap max-md:overflow-x-auto max-md:-mx-4 max-md:px-4 max-md:[scrollbar-width:none]" role="group" aria-label="دسته کاربران">
        {GROUPS.filter(g => !g.optional || counts[g.key] > 0).map(g => (
          <button key={g.key} type="button" aria-pressed={group === g.key} onClick={() => { setGroup(g.key); setMissing(null); }}
            className={`shrink-0 flex items-center gap-2 h-11 px-4 rounded-xl border text-sm transition-colors ${group === g.key ? "border-brand-600 bg-brand-600 text-white" : "border-theme bg-theme-card text-theme-secondary hover:bg-theme-hover"}`}>
            {g.key === "online" && <span className={`w-2 h-2 rounded-full ${group === g.key ? "bg-white" : "bg-emerald-500"}`} />}
            {g.key === "birthday" && <Cake className="w-4 h-4" />}
            {g.label}<strong className="tabular-nums">{loading ? "…" : fa(counts[g.key])}</strong>
          </button>
        ))}
      </div>
      {group === "incomplete" && (
        <div className="flex flex-wrap gap-2" role="group" aria-label="چه چیزی کم است">
          {(Object.keys(MISSING) as MissingKey[]).map(k => {
            const n = users.filter(u => !u.disabled && MISSING[k].test(u)).length;
            return n > 0 && <button key={k} type="button" aria-pressed={missing === k} onClick={() => setMissing(missing === k ? null : k)} className={`h-9 px-3.5 rounded-full border text-xs ${missing === k ? "border-amber-500 bg-amber-500/15 text-amber-800 dark:text-amber-300 font-medium" : "border-theme text-theme-secondary hover:bg-theme-hover"}`}>{MISSING[k].label} ({fa(n)})</button>;
          })}
        </div>
      )}

      <SearchBar value={query} onChange={setQuery} placeholder="نام، موبایل، ایمیل یا کد کارت" count={loading ? undefined : filtered.length} countLabel="کاربر">
        <PhoneFilters active={filterCount}>
          <select aria-label="نقش" value={role} onChange={e => setRole(e.target.value)} className="select-theme text-sm md:w-auto!"><option value="">همه نقش‌ها</option>{Object.entries(ROLES).map(([k, r]) => <option key={k} value={k}>{r.label}</option>)}</select>
          <select aria-label="دپارتمان" value={department} onChange={e => setDepartment(e.target.value)} className="select-theme text-sm md:w-auto!"><option value="">همه دپارتمان‌ها</option>{departments.map(d => <option key={d.id} value={d.id}>{d.name}</option>)}</select>
          <select aria-label="ترتیب" value={sort} onChange={e => setSort(e.target.value as keyof typeof SORTS)} className="select-theme text-sm md:w-auto!">{Object.entries(SORTS).map(([k, [l]]) => <option key={k} value={k}>ترتیب: {l}</option>)}</select>
        </PhoneFilters>
      </SearchBar>

      {selected.size > 0 && (
        <div className="sticky top-2 z-20 flex flex-wrap items-center gap-2 px-4 py-3 rounded-xl border border-brand-500 bg-theme-card shadow-lg text-sm">
          <span className="font-medium text-brand-700 dark:text-brand-400">{fa(selected.size)} نفر انتخاب شده</span>
          <select aria-label="کار گروهی" value={bulk.action} onChange={e => setBulk(b => ({ ...b, action: e.target.value as BulkAction | "" }))} className="select-theme text-sm w-auto!"><option value="">چه کاری انجام شود؟</option>{Object.entries(BULK).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
          {bulk.action.endsWith("Department") && <select aria-label="دپارتمان مقصد" value={bulk.departmentId} onChange={e => setBulk(b => ({ ...b, departmentId: e.target.value }))} className="select-theme text-sm w-auto!"><option value="">دپارتمان</option>{departments.map(d => <option key={d.id} value={d.id}>{d.name}</option>)}</select>}
          {bulk.action === "setRole" && <select aria-label="نقش تازه" value={bulk.role} onChange={e => setBulk(b => ({ ...b, role: e.target.value }))} className="select-theme text-sm w-auto!">{Object.entries(ROLES).map(([k, r]) => <option key={k} value={k}>{r.label}</option>)}</select>}
          {bulk.action === "setGender" && <select aria-label="جنسیت" value={bulk.gender} onChange={e => setBulk(b => ({ ...b, gender: e.target.value }))} className="select-theme text-sm w-auto!">{Object.entries(GENDERS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>}
          {bulk.action === "setLimits" && (["maxSessions", "maxAppSessions"] as const).map(k => (
            <label key={k} className="flex items-center gap-1.5 text-xs text-theme-secondary">{k === "maxSessions" ? "مرورگر" : "برنامه"}<input type="number" min={0} max={50} dir="ltr" value={bulk[k]} onChange={e => setBulk(b => ({ ...b, [k]: e.target.value }))} placeholder="بی‌تغییر" className="input-theme text-sm w-24!" /></label>
          ))}
          <button type="button" onClick={runBulk} disabled={!bulk.action || bulkBusy} className={`text-sm disabled:opacity-50 ${bulk.action === "purgeCards" ? "btn-theme-danger" : "btn-theme-primary"}`}>{bulkBusy ? "در حال انجام..." : "انجام بده"}</button>
          <button type="button" onClick={() => setSelected(new Set())} className="flex items-center gap-1 mr-auto h-9 px-2 text-xs text-theme-muted hover:text-theme-primary"><X className="w-3.5 h-3.5" />لغو انتخاب</button>
        </div>
      )}

      {!loading && shown.length === 0 ? empty : phone ? (
        <ul className="rounded-2xl border border-theme bg-theme-card divide-y overflow-hidden">
          {loading ? <li className="p-4"><SkeletonCards count={3} /></li> : shown.map(u => (
            <li key={u.id} className={`flex items-start gap-3 py-3 pr-4 pl-1 ${u.disabled ? "opacity-60" : ""}`}>
              <Avatar u={u} />
              <button type="button" disabled={!isAdmin} onClick={() => setForm({ user: u })} className="flex-1 min-w-0 text-right">
                <span className="block text-[15px] font-medium text-theme-primary truncate">{fullName(u)}</span>
                <span className="block mt-0.5 text-xs text-theme-muted truncate">{[u.userDepartments?.[0]?.department?.name, lastSeen(u)].filter(Boolean).join("، ")}</span>
                <span className="flex flex-wrap gap-1 mt-1.5"><RoleBadge u={u} /><Badges u={u} /></span>
              </button>
              <RowMenu items={menu(u)} label={`کارهای بیشتر برای ${fullName(u)}`} />
            </li>
          ))}
        </ul>
      ) : view === "list" ? (
        <div className="table-theme-container">
          <div className="overflow-x-auto">
            <table className="table-theme [&_:is(td,th)]:px-3!">
              <thead><tr>
                {isAdmin && <th className="w-10"><input type="checkbox" checked={allShown} onChange={toggleShown} aria-label="انتخاب همه این صفحه" className="w-4 h-4 accent-brand-600" /></th>}
                <th style={{ textAlign: "right" }}>کاربر</th><th>نقش و دپارتمان</th><th>تماس</th><th>تولد</th><th>آخرین بازدید</th>{isAdmin && <th><span className="sr-only">کارها</span></th>}
              </tr></thead>
              {loading ? <SkeletonTable cols={7} rows={8} /> : (
                <tbody>
                  {shown.map(u => (
                    <tr key={u.id} className={selected.has(u.id) ? "bg-brand-500/5" : ""}>
                      {isAdmin && <td className="text-center"><input type="checkbox" checked={selected.has(u.id)} onChange={() => toggle(u.id)} aria-label={`انتخاب ${fullName(u)}`} className="w-4 h-4 accent-brand-600" /></td>}
                      <td>
                        <div className={`flex items-center gap-3 ${u.disabled ? "opacity-60" : ""}`}>
                          <Avatar u={u} />
                          <div className="min-w-0">
                            <div className="font-medium text-theme-primary whitespace-nowrap">{fullName(u)}</div>
                            <div className="flex flex-wrap gap-1 mt-1 [&>.badge]:whitespace-nowrap"><Badges u={u} />{u.attendanceCardNo ? <span className="badge badge-neutral">کارت <bdi dir="ltr">{u.attendanceCardNo}</bdi></span> : <Missing>بدون کارت</Missing>}</div>
                          </div>
                        </div>
                      </td>
                      <td>
                        <div className="flex flex-wrap justify-center gap-1 min-w-[150px] max-w-[240px] mx-auto [&>.badge]:whitespace-nowrap">
                          <RoleBadge u={u} />
                          {u.userDepartments?.slice(0, 2).map(d => <span key={d.departmentId} className="badge badge-teal">{d.department?.name}</span>)}
                          {(u.userDepartments?.length ?? 0) > 2 && <span className="badge badge-neutral" title={u.userDepartments!.slice(2).map(d => d.department?.name).join("، ")}>{fa(u.userDepartments!.length - 2)} دپارتمان دیگر</span>}
                        </div>
                      </td>
                      <td className="text-center">
                        {u.phone ? <a href={`tel:+${u.phone.replace(/^\+/, "")}`} dir="ltr" className="block whitespace-nowrap tabular-nums text-theme-primary hover:text-brand-600">{showPhone(u.phone)}</a> : <Missing>موبایل ندارد</Missing>}
                        {u.email && <span dir="ltr" title={u.email} className="block max-w-[170px] mx-auto truncate text-xs text-theme-muted">{u.email}</span>}
                      </td>
                      <td className="text-center whitespace-nowrap">
                        {u.birthDate ? <>{faDay(u.birthDate)}<span className="block text-xs text-theme-muted">{fa(ageOf(u.birthDate)!)} ساله</span></> : isAdmin ? <button type="button" onClick={() => setForm({ user: u })} className="text-xs text-brand-700 dark:text-brand-400 hover:underline">ثبت تاریخ تولد</button> : <Missing>ثبت نشده</Missing>}
                      </td>
                      <td><Seen u={u} /></td>
                      {isAdmin && (
                        <td>
                          <div className="flex items-center justify-end gap-1">
                            <button type="button" onClick={() => setForm({ user: u })} className="btn-theme-secondary text-xs whitespace-nowrap"><Pencil className="w-3.5 h-3.5 ml-1" />ویرایش</button>
                            <RowMenu items={menu(u)} label={`کارهای بیشتر برای ${fullName(u)}`} />
                          </div>
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              )}
            </table>
          </div>
        </div>
      ) : (
        <div className="grid sm:grid-cols-2 xl:grid-cols-3 gap-4">
          {loading ? <SkeletonCards count={6} /> : shown.map(u => (
            <article key={u.id} className={`flex flex-col rounded-2xl border border-theme bg-theme-card p-4 ${u.disabled ? "opacity-70" : ""}`}>
              <div className="flex items-start gap-3">
                <Avatar u={u} />
                <div className="flex-1 min-w-0">
                  <h2 className="font-semibold text-theme-primary truncate">{fullName(u)}</h2>
                  <div className="flex flex-wrap gap-1 mt-1.5"><RoleBadge u={u} /><Badges u={u} /></div>
                </div>
                <RowMenu items={menu(u)} label={`کارهای بیشتر برای ${fullName(u)}`} />
              </div>
              <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 my-4 text-sm">
                <dt className="text-theme-muted">موبایل</dt><dd className="text-theme-primary" >{u.phone ? <bdi dir="ltr" className="tabular-nums">{showPhone(u.phone)}</bdi> : <Missing>ندارد</Missing>}</dd>
                <dt className="text-theme-muted">تولد</dt><dd className="text-theme-primary">{u.birthDate ? `${faDay(u.birthDate)} (${fa(ageOf(u.birthDate)!)} ساله)` : <Missing>ثبت نشده</Missing>}</dd>
                <dt className="text-theme-muted">دپارتمان</dt><dd className="text-theme-primary">{u.userDepartments?.map(d => d.department?.name).join("، ") || <Missing>ندارد</Missing>}</dd>
                {u.cooperationStartDate && <><dt className="text-theme-muted">شروع همکاری</dt><dd className="text-theme-primary">{faDay(u.cooperationStartDate)}</dd></>}
              </dl>
              <div className="flex items-center justify-between gap-2 mt-auto pt-3 border-t border-theme">
                <Seen u={u} />
                {isAdmin && <button type="button" onClick={() => setForm({ user: u })} className="btn-theme-secondary text-xs"><Pencil className="w-3.5 h-3.5 ml-1" />ویرایش</button>}
              </div>
            </article>
          ))}
        </div>
      )}

      {!loading && filtered.length > 25 && (
        <div className="flex flex-wrap items-center justify-between gap-3 px-1 text-sm">
          <label className="flex items-center gap-2 text-theme-muted">در هر صفحه<select value={pageSize} onChange={e => setPageSize(+e.target.value)} className="select-theme text-sm w-auto!">{[25, 50, 100, 200].map(n => <option key={n} value={n}>{fa(n)}</option>)}</select></label>
          <div className="flex items-center gap-2">
            <button type="button" disabled={current <= 1} onClick={() => setPage(current - 1)} className="btn-theme-secondary text-sm disabled:opacity-40">قبلی</button>
            <span className="text-theme-muted">صفحه {fa(current)} از {fa(pages)}</span>
            <button type="button" disabled={current >= pages} onClick={() => setPage(current + 1)} className="btn-theme-secondary text-sm disabled:opacity-40">بعدی</button>
          </div>
        </div>
      )}

      {form && <UserForm user={form.user} departments={departments} schedules={schedules} onClose={() => setForm(null)} onSaved={() => { setForm(null); load(); }} />}
      {importing && <BulkImportModal departments={departments} onClose={() => setImporting(false)} onImported={async () => { setImporting(false); await load(); }} />}
    </div>
  );
}

const Missing = ({ children }: { children: React.ReactNode }) => <span className="text-xs text-theme-muted">{children}</span>;
const RoleBadge = ({ u }: { u: User }) => <span className={`badge ${ROLES[u.role]?.badge ?? "badge-neutral"}`}>{ROLES[u.role]?.label ?? u.role}</span>;

function Avatar({ u }: { u: User }) {
  return (
    <span className="relative flex items-center justify-center w-10 h-10 rounded-full bg-brand-500/15 text-brand-700 dark:text-brand-400 text-sm font-semibold shrink-0">
      {u.firstName?.[0] || u.lastName?.[0] || "؟"}
      {!u.disabled && isOnline(u) && <span className="absolute bottom-0 left-0 w-3 h-3 rounded-full bg-emerald-500 border-2 border-white dark:border-slate-800" />}
    </span>
  );
}

/** What stands out about this person right now. */
function Badges({ u }: { u: User }) {
  const days = birthdayIn(u.birthDate);
  return <>
    {u.disabled && <span className="badge badge-danger">غیرفعال</span>}
    {!u.disabled && days !== null && <span className="badge badge-warning"><Cake className="w-3 h-3 ml-0.5" />{days === 0 ? "امروز تولدش است" : days === 1 ? "فردا تولدش است" : `تولد ${fa(days)} روز دیگر`}</span>}
    {u.gender && <span className="badge badge-neutral">{GENDERS[u.gender]}</span>}
  </>;
}

function Seen({ u }: { u: User }) {
  return (
    <div className="flex items-center justify-center gap-2 text-xs whitespace-nowrap">
      <span className={isOnline(u) ? "text-emerald-700 dark:text-emerald-400 font-medium" : "text-theme-muted"}>{lastSeen(u)}</span>
      {!!u.appSessions && <span title={`برنامه نصب‌شده: ${fa(u.appSessions)} نشست`} className="flex items-center gap-0.5 text-brand-700 dark:text-brand-400"><Smartphone className="w-3.5 h-3.5" />{u.appSessions > 1 && fa(u.appSessions)}</span>}
      {!!u.browserSessions && <span title={`مرورگر: ${fa(u.browserSessions)} نشست`} className="flex items-center gap-0.5 text-theme-secondary"><Monitor className="w-3.5 h-3.5" />{u.browserSessions > 1 && fa(u.browserSessions)}</span>}
    </div>
  );
}
