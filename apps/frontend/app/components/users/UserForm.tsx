"use client";
import React from "react";
import { Eye, EyeOff, Loader2 } from "lucide-react";
import Modal from "../ui/Modal";
import JalaliDatePicker from "../ui/JalaliDatePicker";
import { useToast } from "../ui/Toast";
import { isValidPhone } from "../../../lib/phone";
import { callApi } from "../settings/api";
import BirthDateField from "./BirthDateField";
import { GENDERS, ROLES, User, fullName } from "./user-meta";

const TABS = { profile: "مشخصات", access: "دسترسی و ورود", attendance: "حضور و غیاب" } as const;
type Tab = keyof typeof TABS;
const DEFAULT_RULE = { employeeType: "FULL_TIME", scheduleId: "", otAllowed: true, noTimeWindow: false, checkInEnd: "", checkOutStart: "", dailyMinutes: "", otMaxDaily: "", otMaxMonthly: "" };

const Field = ({ label, hint, children }: { label: string; hint?: React.ReactNode; children: React.ReactNode }) => (
  <div>
    <label className="block">
      <span className="block mb-1.5 text-xs font-medium text-theme-secondary">{label}</span>
      {children}
    </label>
    {hint && <p className="mt-1 text-xs leading-5 text-theme-muted">{hint}</p>}
  </div>
);

/** Add or edit one person. `user` null = a new person. */
export default function UserForm({ user, departments, schedules, onClose, onSaved }: {
  user: User | null; departments: { id: string; name: string }[]; schedules: { id: string; name: string; isDefault: boolean }[]; onClose: () => void; onSaved: () => void;
}) {
  const toast = useToast();
  const [tab, setTab] = React.useState<Tab>("profile");
  const [f, setF] = React.useState<any>(() => user
    ? { ...user, departmentIds: (user.userDepartments ?? []).map(d => d.departmentId), password: "" }
    : { firstName: "", lastName: "", phone: "", email: "", role: "USER", departmentIds: [], password: "" });
  // The attendance rule is saved only after it was read and then changed: saving it recomputes the person's days.
  const [rule, setRule] = React.useState<any>(user ? null : DEFAULT_RULE);
  const [ruleError, setRuleError] = React.useState(false);
  const [ruleChanged, setRuleChanged] = React.useState(!user);
  const [showPassword, setShowPassword] = React.useState(false);
  const [deptQuery, setDeptQuery] = React.useState("");
  const [saving, setSaving] = React.useState(false);
  const set = (p: any) => setF((s: any) => ({ ...s, ...p }));
  const setR = (p: any) => { setRule((s: any) => ({ ...s, ...p })); setRuleChanged(true); };

  React.useEffect(() => {
    if (!user) return;
    callApi(`/attendance/user-rules/${user.id}`)
      .then(r => setRule({ ...DEFAULT_RULE, ...Object.fromEntries(Object.entries(r ?? {}).map(([k, v]) => [k, v ?? (DEFAULT_RULE as any)[k] ?? ""])) }))
      .catch(() => setRuleError(true));
  }, [user]);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const stop = (t: Tab, msg: string) => { setTab(t); toast.warning(msg); };
    if (!f.firstName.trim() || !f.lastName.trim()) return stop("profile", "نام و نام خانوادگی را وارد کنید");
    if (!user && !f.phone?.trim()) return stop("profile", "شماره موبایل برای کاربر جدید لازم است");
    if (f.phone?.trim() && f.phone !== user?.phone && !isValidPhone(f.phone)) return stop("profile", "شماره موبایل درست نیست");
    if (!user && !f.password.trim()) return stop("access", "رمز عبور برای کاربر جدید لازم است");
    setSaving(true);
    try {
      const body: any = {
        firstName: f.firstName.trim(), lastName: f.lastName.trim(), phone: f.phone || null, email: f.email || null, role: f.role,
        attendanceCardNo: f.attendanceCardNo || null, departmentIds: f.departmentIds,
        birthDate: f.birthDate ? String(f.birthDate).slice(0, 10) : null, gender: f.gender || null,
        cooperationStartDate: f.cooperationStartDate ? String(f.cooperationStartDate).slice(0, 10) : null,
      };
      for (const k of ["maxSessions", "maxAppSessions"]) if (f[k] !== undefined && f[k] !== "") body[k] = Number(f[k]); // empty = the system default
      if (f.password.trim()) body.password = f.password;
      const saved = await callApi(user ? `/users/${user.id}` : "/users", user ? "PATCH" : "POST", body);
      const id = user?.id ?? saved?.id;
      if (id && rule && ruleChanged) await callApi(`/attendance/user-rules/${id}`, "PUT", rule).catch(err => toast.error(`مشخصات ذخیره شد، ولی تنظیمات حضور و غیاب ذخیره نشد: ${err.message}`));
      toast.success(user ? "تغییرات کاربر ذخیره شد" : "کاربر اضافه شد");
      onSaved();
    } catch (err: any) { toast.error(err.message); } finally { setSaving(false); }
  }

  const hourly = rule?.employeeType === "HOURLY";
  const chosen = departments.filter(d => f.departmentIds.includes(d.id));
  const toggleDept = (id: string) => set({ departmentIds: f.departmentIds.includes(id) ? f.departmentIds.filter((x: string) => x !== id) : [...f.departmentIds, id] });
  const limit = (key: "maxSessions" | "maxAppSessions", label: string, hint: string) => (
    <Field label={label} hint={f[key] === undefined || f[key] === "" ? "خالی یعنی مقدار پیش‌فرض سامانه" : Number(f[key]) === 0 ? "بدون سقف" : hint}>
      <input type="number" inputMode="numeric" min={0} max={50} dir="ltr" value={f[key] ?? ""} onChange={e => set({ [key]: e.target.value })} className="input-theme text-sm" />
    </Field>
  );

  return (
    <Modal open onClose={onClose} title={user ? fullName(user) : "افزودن کاربر"} size="lg" closeOnBackdrop={false}
      footer={<>
        <button type="button" onClick={onClose} className="btn-theme-secondary text-sm">انصراف</button>
        <button form="user-form" type="submit" disabled={saving} className="btn-theme-primary text-sm disabled:opacity-50">{saving ? "در حال ذخیره..." : user ? "ذخیره تغییرات" : "افزودن کاربر"}</button>
      </>}>
      <div role="tablist" className="flex gap-1 mb-5 border-b border-theme overflow-x-auto [scrollbar-width:none]">
        {(Object.keys(TABS) as Tab[]).map(t => (
          <button key={t} type="button" role="tab" aria-selected={tab === t} onClick={() => setTab(t)}
            className={`shrink-0 px-4 h-11 -mb-px border-b-2 text-sm ${tab === t ? "border-brand-600 text-brand-700 dark:text-brand-400 font-medium" : "border-transparent text-theme-muted hover:text-theme-primary"}`}>{TABS[t]}</button>
        ))}
      </div>

      <form id="user-form" onSubmit={submit} noValidate className="min-h-[340px]">
        {tab === "profile" && (
          <div className="grid sm:grid-cols-2 gap-x-4 gap-y-4">
            <Field label="نام *"><input value={f.firstName} onChange={e => set({ firstName: e.target.value })} className="input-theme text-sm" /></Field>
            <Field label="نام خانوادگی *"><input value={f.lastName} onChange={e => set({ lastName: e.target.value })} className="input-theme text-sm" /></Field>
            <Field label={user ? "شماره موبایل" : "شماره موبایل *"} hint="ورود به سامانه و کد بله با همین شماره است"><input type="tel" dir="ltr" value={f.phone ?? ""} onChange={e => set({ phone: e.target.value })} placeholder="09123456789" className="input-theme text-sm" /></Field>
            <Field label="ایمیل"><input type="email" dir="ltr" value={f.email ?? ""} onChange={e => set({ email: e.target.value })} placeholder="email@example.com" className="input-theme text-sm" /></Field>
            <div>
              <span className="block mb-1.5 text-xs font-medium text-theme-secondary">تاریخ تولد</span>
              <BirthDateField value={f.birthDate} onChange={v => set({ birthDate: v || null })} />
            </div>
            <div>
              <span className="block mb-1.5 text-xs font-medium text-theme-secondary">جنسیت</span>
              <div className="flex gap-2">
                {(Object.keys(GENDERS) as (keyof typeof GENDERS)[]).map(g => (
                  <button key={g} type="button" aria-pressed={f.gender === g} onClick={() => set({ gender: f.gender === g ? null : g })}
                    className={`flex-1 h-10 rounded-lg border text-sm ${f.gender === g ? "border-brand-500 bg-brand-500/10 text-brand-700 dark:text-brand-400 font-medium" : "border-theme text-theme-secondary hover:bg-theme-hover"}`}>{GENDERS[g]}</button>
                ))}
              </div>
              <p className="mt-1 text-xs leading-5 text-theme-muted">برای قانون‌هایی مثل خروج زودتر بانوان</p>
            </div>
            <div>
              <span className="block mb-1.5 text-xs font-medium text-theme-secondary">شروع همکاری</span>
              <JalaliDatePicker className="input-theme text-sm" value={f.cooperationStartDate ? String(f.cooperationStartDate).slice(0, 10) : ""} onChange={v => set({ cooperationStartDate: v || null })} />
            </div>
            <div className="sm:col-span-2">
              <span className="block mb-1.5 text-xs font-medium text-theme-secondary">دپارتمان‌ها{chosen.length > 0 && ` (${chosen.length.toLocaleString("fa-IR")} انتخاب شده)`}</span>
              {departments.length > 8 && <input value={deptQuery} onChange={e => setDeptQuery(e.target.value)} placeholder="جستجوی دپارتمان" aria-label="جستجوی دپارتمان" className="input-theme text-sm mb-2" />}
              <div className="flex flex-wrap gap-2 max-h-40 overflow-y-auto">
                {departments.filter(d => f.departmentIds.includes(d.id) || d.name.includes(deptQuery.trim())).map(d => {
                  const on = f.departmentIds.includes(d.id);
                  return <button key={d.id} type="button" aria-pressed={on} onClick={() => toggleDept(d.id)} className={`h-9 px-3.5 rounded-full border text-sm ${on ? "border-brand-500 bg-brand-500/10 text-brand-700 dark:text-brand-400 font-medium" : "border-theme text-theme-secondary hover:bg-theme-hover"}`}>{d.name}</button>;
                })}
              </div>
            </div>
          </div>
        )}

        {tab === "access" && (
          <div className="grid sm:grid-cols-2 gap-x-4 gap-y-4">
            <Field label="نقش">
              <select value={f.role} onChange={e => set({ role: e.target.value })} className="select-theme text-sm">
                {(["USER", "EXPERT", "MANAGER", "MANAGEMENT", "ADMIN"] as const).map(r => <option key={r} value={r}>{ROLES[r].label}</option>)}
              </select>
            </Field>
            <Field label={user ? "رمز عبور تازه" : "رمز عبور *"} hint={user ? "خالی بماند، رمز عوض نمی‌شود" : "حداقل ۶ نویسه"}>
              <span className="relative block">
                <input type={showPassword ? "text" : "password"} autoComplete="new-password" dir="ltr" value={f.password} onChange={e => set({ password: e.target.value })} className="input-theme text-sm" style={{ paddingLeft: "2.5rem" }} />
                <button type="button" aria-label={showPassword ? "پنهان کردن رمز" : "نمایش رمز"} onClick={() => setShowPassword(v => !v)} className="absolute left-2 top-1/2 -translate-y-1/2 p-1.5 text-theme-muted">{showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}</button>
              </span>
            </Field>
            {limit("maxSessions", "سقف نشست مرورگر (گوشی و رایانه)", "با ورود تازه، قدیمی‌ترین نشست مرورگر بسته می‌شود")}
            {limit("maxAppSessions", "سقف نشست برنامه نصب‌شده", "جدا از مرورگر شمرده می‌شود")}
          </div>
        )}

        {tab === "attendance" && (
          <div className="space-y-4">
            <div className="grid sm:grid-cols-2 gap-x-4">
              <Field label="کد کارت حضور و غیاب"><input dir="ltr" value={f.attendanceCardNo ?? ""} onChange={e => set({ attendanceCardNo: e.target.value })} placeholder="1024" className="input-theme text-sm" /></Field>
            </div>
            {!rule ? (
              ruleError ? <p className="text-sm text-red-600">تنظیمات حضور و غیاب این کاربر خوانده نشد. پنجره را ببندید و دوباره باز کنید.</p>
                : <Loader2 className="w-5 h-5 animate-spin text-brand-500" />
            ) : (
              <div className="grid sm:grid-cols-2 gap-x-4 gap-y-4">
                <Field label="نوع همکاری">
                  <select value={rule.employeeType} onChange={e => setR({ employeeType: e.target.value })} className="select-theme text-sm">
                    <option value="FULL_TIME">تمام‌وقت (اضافه‌کار و تأخیر حساب می‌شود)</option>
                    <option value="HOURLY">ساعتی (فقط ساعت حضور)</option>
                  </select>
                </Field>
                <Field label="گروه یا برنامه کاری">
                  <select value={rule.scheduleId || ""} onChange={e => setR({ scheduleId: e.target.value })} className="select-theme text-sm">
                    <option value="">پیش‌فرض سازمان</option>
                    {schedules.filter(s => !s.isDefault).map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
                  </select>
                </Field>
                {!hourly && (
                  <div>
                    <span className="block mb-1.5 text-xs font-medium text-theme-secondary">تاریخ تبدیل از ساعتی به تمام‌وقت</span>
                    <JalaliDatePicker className="input-theme text-sm" value={rule.fullTimeFrom ? String(rule.fullTimeFrom).slice(0, 10) : ""} onChange={v => setR({ fullTimeFrom: v || null })} />
                    <p className="mt-1 text-xs leading-5 text-theme-muted">روزهای قبل از این تاریخ ساعتی حساب می‌شوند. خالی یعنی از ابتدا تمام‌وقت.</p>
                  </div>
                )}
                <div className="sm:col-span-2 flex flex-wrap gap-x-6 gap-y-3">
                  <Check checked={!!rule.flexEnabled} onChange={v => setR({ flexEnabled: v })} label="شناوری" />
                  <Check checked={!!rule.noTimeWindow} onChange={v => setR({ noTimeWindow: v })} label="بدون محدودیت ساعت ورود و خروج" title="ورود از همان ساعت واقعی حساب می‌شود، بدون تأخیر و تعجیل؛ اضافه‌کار فقط مازاد ساعت موظف است" />
                  {!hourly && <Check checked={rule.otAllowed !== false} onChange={v => setR({ otAllowed: v })} label="اضافه‌کار مجاز" />}
                </div>
                {rule.flexEnabled && <Field label="مهلت تکمیلی شناوری (دقیقه)"><input type="number" dir="ltr" value={rule.graceMinutes ?? ""} onChange={e => setR({ graceMinutes: e.target.value })} placeholder="پیش‌فرض گروه" className="input-theme text-sm" /></Field>}
                <Field label="پایان بازه ورود"><input type="time" dir="ltr" value={rule.checkInEnd || ""} onChange={e => setR({ checkInEnd: e.target.value })} className="input-theme text-sm" /></Field>
                <Field label="شروع بازه خروج"><input type="time" dir="ltr" value={rule.checkOutStart || ""} onChange={e => setR({ checkOutStart: e.target.value })} className="input-theme text-sm" /></Field>
                <Field label="ساعت کار موظف (دقیقه در روز)"><input type="number" dir="ltr" value={rule.dailyMinutes ?? ""} onChange={e => setR({ dailyMinutes: e.target.value })} placeholder="پیش‌فرض گروه" className="input-theme text-sm" /></Field>
                {!hourly && <>
                  <Field label="سقف اضافه‌کار روزانه (دقیقه)"><input type="number" dir="ltr" value={rule.otMaxDaily ?? ""} onChange={e => setR({ otMaxDaily: e.target.value })} placeholder="پیش‌فرض سازمان" className="input-theme text-sm" /></Field>
                  <Field label="سقف اضافه‌کار ماهانه (دقیقه)"><input type="number" dir="ltr" value={rule.otMaxMonthly ?? ""} onChange={e => setR({ otMaxMonthly: e.target.value })} placeholder="پیش‌فرض سازمان" className="input-theme text-sm" /></Field>
                </>}
                <p className="sm:col-span-2 text-xs text-theme-muted">هر خانه‌ای که خالی باشد از «قوانین و تقویم کاری» خوانده می‌شود.</p>
              </div>
            )}
          </div>
        )}
      </form>
    </Modal>
  );
}

const Check = ({ checked, onChange, label, title }: { checked: boolean; onChange: (v: boolean) => void; label: string; title?: string }) => (
  <label title={title} className="flex items-center gap-2 text-sm text-theme-primary cursor-pointer"><input type="checkbox" checked={checked} onChange={e => onChange(e.target.checked)} className="w-4 h-4 accent-brand-600" />{label}</label>
);
