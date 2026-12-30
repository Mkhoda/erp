"use client";
import React from "react";
import Link from "next/link";
import { AlertTriangle, Clock, Loader2, Pencil, Plus, Trash2 } from "lucide-react";
import Modal from "../../../components/ui/Modal";
import JalaliDatePicker from "../../../components/ui/JalaliDatePicker";
import { useToast } from "../../../components/ui/Toast";

const API = process.env.NEXT_PUBLIC_API_URL || "/api";
const fa = (n: number) => n.toLocaleString("fa-IR", { useGrouping: false });
const WEEK = [{ d: 6, n: "شنبه" }, { d: 0, n: "یکشنبه" }, { d: 1, n: "دوشنبه" }, { d: 2, n: "سه‌شنبه" }, { d: 3, n: "چهارشنبه" }, { d: 4, n: "پنجشنبه" }, { d: 5, n: "جمعه" }];
const GENDER: Record<string, string> = { FEMALE: "خانم‌ها", MALE: "آقایان" };
const faDate = (iso: string) => new Date(iso).toLocaleDateString("fa-IR", { timeZone: "UTC" });
const dur = (m: number) => [Math.floor(m / 60) && `${fa(Math.floor(m / 60))} ساعت`, m % 60 && `${fa(m % 60)} دقیقه`].filter(Boolean).join(" و ");

type Rule = { id: string; title: string; minutes: number; gender: "FEMALE" | "MALE" | null; weekdays: number[]; scheduleIds: string[]; startDate: string; endDate: string | null; active: boolean };
type Form = Omit<Rule, "id" | "gender" | "endDate"> & { id?: string; gender: string; endDate: string };
const today = () => new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Tehran" });
const blank = (): Form => ({ title: "خروج زودتر خانم‌ها در چهارشنبه", minutes: 90, gender: "FEMALE", weekdays: [3], scheduleIds: [], startDate: today(), endDate: "", active: true });

/** «خروج زودتر»: who may leave early on which weekdays without تعجیل, shortfall or leave being charged. */
export default function EarlyExitTab({ groups, headers }: { groups: any[]; headers: Record<string, string> }) {
  const toast = useToast();
  const [data, setData] = React.useState<{ rules: Rule[]; people: { women: number; men: number; unset: number } } | null>(null);
  const [form, setForm] = React.useState<Form | null>(null);
  const [saving, setSaving] = React.useState(false);

  const load = React.useCallback(async () => {
    const r = await fetch(`${API}/attendance/early-exit-rules`, { headers }).catch(() => null);
    if (r?.ok) setData(await r.json()); else toast.error("قانون‌های خروج زودتر بارگذاری نشد");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  React.useEffect(() => { load(); }, [load]);

  async function send(method: string, id: string | undefined, body: unknown, ok: string) {
    setSaving(true);
    try {
      const r = await fetch(`${API}/attendance/early-exit-rules${id ? `/${id}` : ""}`, { method, headers, body: body ? JSON.stringify(body) : undefined });
      if (!r.ok) throw new Error((await r.json().catch(() => ({}))).message);
      toast.success(ok);
      setForm(null);
      await load();
    } catch (e: any) { toast.error(e.message || "ذخیره نشد"); } finally { setSaving(false); }
  }
  const remove = (r: Rule) => {
    if (confirm(`قانون «${r.title}» حذف شود؟ روزهایی که با این قانون محاسبه شده‌اند دوباره تعجیل یا مرخصی می‌گیرند.`)) send("DELETE", r.id, null, "قانون حذف شد؛ روزها دوباره محاسبه می‌شوند");
  };
  const edit = (r: Rule) => setForm({ ...r, gender: r.gender ?? "", startDate: r.startDate.slice(0, 10), endDate: r.endDate?.slice(0, 10) ?? "" });
  const set = (p: Partial<Form>) => setForm(f => f && { ...f, ...p });
  const groupName = (id: string) => { const g = groups.find(x => x.id === id); return g ? (g.isDefault ? "پیش‌فرض" : g.name) : "گروه حذف‌شده"; };

  if (!data) return <div className="flex justify-center py-16"><Loader2 className="w-6 h-6 animate-spin text-brand-500" /></div>;
  const needsGender = data.people.unset > 0 && data.rules.some(r => r.active && r.gender);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <p className="text-sm leading-7 text-theme-muted max-w-xl">کسی که قانون شامل حالش می‌شود می‌تواند تا همین مدت زودتر برود؛ برایش تعجیل، کسری و مرخصی ثبت نمی‌شود و درخواستی هم لازم نیست. بیشتر از این مدت مثل قبل حساب می‌شود.</p>
        <button onClick={() => setForm(blank())} className="btn-theme-primary text-sm gap-1.5"><Plus className="w-4 h-4" /> قانون تازه</button>
      </div>

      {needsGender && (
        <div className="flex items-start gap-2 rounded-xl border border-amber-500/40 bg-amber-500/10 px-4 py-3 text-sm leading-7 text-amber-800 dark:text-amber-300">
          <AlertTriangle className="w-4 h-4 mt-1.5 shrink-0" />
          <span>جنسیت {fa(data.people.unset)} نفر مشخص نیست و قانون برای آن‌ها اعمال نمی‌شود. در <Link href="/dashboard/users?missing=gender" className="font-medium underline">صفحه کاربران</Link> چند نفر را با هم انتخاب و جنسیتشان را ثبت کنید.</span>
        </div>
      )}

      {data.rules.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-theme py-12 text-center">
          <Clock className="w-8 h-8 mx-auto text-theme-muted" />
          <p className="mt-3 text-sm text-theme-secondary">هنوز قانونی ثبت نشده است؛ هر خروج زودتری تعجیل حساب می‌شود.</p>
          <button onClick={() => setForm(blank())} className="btn-theme-secondary text-sm mt-4">ثبت «خانم‌ها، چهارشنبه، یک ساعت و نیم»</button>
        </div>
      ) : (
        <ul className="rounded-2xl border border-theme bg-theme-card divide-y divide-theme">
          {data.rules.map(r => (
            <li key={r.id} className="flex flex-wrap items-center gap-3 px-4 py-3">
              <div className="flex-1 min-w-[220px]">
                <div className="flex flex-wrap items-center gap-2">
                  <span className={`text-sm font-medium ${r.active ? "text-theme-primary" : "text-theme-muted"}`}>{r.title}</span>
                  {!r.active && <span className="badge badge-neutral">خاموش</span>}
                </div>
                <div className="flex flex-wrap gap-1.5 mt-2">
                  <span className="badge badge-success">{dur(r.minutes)}</span>
                  <span className="badge badge-purple">{r.gender ? GENDER[r.gender] : "همه"}</span>
                  <span className="badge badge-info">{r.weekdays.length ? r.weekdays.map(d => WEEK.find(w => w.d === d)?.n).join("، ") : "همه روزها"}</span>
                  <span className="badge badge-neutral">{r.scheduleIds.length ? r.scheduleIds.map(groupName).join("، ") : "همه گروه‌ها"}</span>
                </div>
                <p className="mt-2 text-xs text-theme-muted">از {faDate(r.startDate)} {r.endDate ? `تا ${faDate(r.endDate)}` : "به بعد"}</p>
              </div>
              <button onClick={() => edit(r)} aria-label={`ویرایش ${r.title}`} className="p-2 rounded-lg text-theme-secondary hover:bg-theme-hover"><Pencil className="w-4 h-4" /></button>
              <button onClick={() => remove(r)} aria-label={`حذف ${r.title}`} className="p-2 rounded-lg text-red-600 hover:bg-red-500/10"><Trash2 className="w-4 h-4" /></button>
            </li>
          ))}
        </ul>
      )}

      <Modal open={!!form} onClose={() => setForm(null)} title={form?.id ? "ویرایش قانون خروج زودتر" : "قانون خروج زودتر"} size="lg"
        footer={<>
          <button onClick={() => setForm(null)} className="btn-theme-secondary text-sm">انصراف</button>
          <button disabled={saving} onClick={() => form && send(form.id ? "PUT" : "POST", form.id, { ...form, gender: form.gender || null, endDate: form.endDate || null }, "قانون ذخیره شد؛ روزهای گذشته‌ی این بازه دوباره محاسبه می‌شوند")} className="btn-theme-primary text-sm disabled:opacity-50">{saving ? "در حال ذخیره..." : "ذخیره قانون"}</button>
        </>}>
        {form && (
          <div className="space-y-5">
            <label className="block"><span className="block mb-1.5 text-sm font-medium text-theme-primary">عنوان</span>
              <input className="input-theme text-sm" value={form.title} onChange={e => set({ title: e.target.value })} maxLength={120} /></label>
            <div>
              <span className="block mb-1.5 text-sm font-medium text-theme-primary">چقدر زودتر</span>
              <div className="flex flex-wrap items-center gap-2">
                {[30, 60, 90, 120].map(m => <Chip key={m} on={form.minutes === m} onClick={() => set({ minutes: m })}>{dur(m)}</Chip>)}
                <input type="number" min={5} max={300} dir="ltr" aria-label="مدت به دقیقه" className="input-theme w-24! text-center text-sm" value={form.minutes || ""} onChange={e => set({ minutes: +e.target.value })} />
                <span className="text-xs text-theme-muted">دقیقه</span>
              </div>
            </div>
            <div>
              <span className="block mb-1.5 text-sm font-medium text-theme-primary">برای چه کسانی</span>
              <div className="flex flex-wrap gap-2">
                {[["FEMALE", `خانم‌ها (${fa(data.people.women)})`], ["MALE", `آقایان (${fa(data.people.men)})`], ["", "همه"]].map(([k, l]) => <Chip key={k} on={form.gender === k} onClick={() => set({ gender: k })}>{l}</Chip>)}
              </div>
            </div>
            <div>
              <span className="block mb-1.5 text-sm font-medium text-theme-primary">روزهای هفته</span>
              <div className="flex flex-wrap gap-2">
                {WEEK.map(w => <Chip key={w.d} on={form.weekdays.includes(w.d)} onClick={() => set({ weekdays: form.weekdays.includes(w.d) ? form.weekdays.filter(x => x !== w.d) : [...form.weekdays, w.d] })}>{w.n}</Chip>)}
              </div>
              {!form.weekdays.length && <p className="mt-1.5 text-xs text-theme-muted">روزی انتخاب نشده؛ برای همه روزهای کاری اعمال می‌شود.</p>}
            </div>
            <div>
              <span className="block mb-1.5 text-sm font-medium text-theme-primary">گروه‌های کاری</span>
              <div className="flex flex-wrap gap-2">
                <Chip on={!form.scheduleIds.length} onClick={() => set({ scheduleIds: [] })}>همه گروه‌ها</Chip>
                {groups.map(g => <Chip key={g.id} on={form.scheduleIds.includes(g.id)} onClick={() => set({ scheduleIds: form.scheduleIds.includes(g.id) ? form.scheduleIds.filter(x => x !== g.id) : [...form.scheduleIds, g.id] })}>{g.isDefault ? "پیش‌فرض" : g.name}</Chip>)}
              </div>
            </div>
            <div className="grid sm:grid-cols-2 gap-4">
              <div><span className="block mb-1.5 text-sm font-medium text-theme-primary">از تاریخ</span>
                <JalaliDatePicker className="input-theme text-sm" value={form.startDate} onChange={v => set({ startDate: v || form.startDate })} /></div>
              <div><span className="block mb-1.5 text-sm font-medium text-theme-primary">تا تاریخ (اختیاری)</span>
                <JalaliDatePicker className="input-theme text-sm" value={form.endDate} onChange={v => set({ endDate: v })} clearable placeholder="بدون پایان" /></div>
            </div>
            {form.startDate < today() && <p className="rounded-xl bg-amber-500/10 px-3 py-2 text-xs leading-6 text-amber-800 dark:text-amber-300">تاریخ شروع در گذشته است: تعجیل و مرخصی خودکار روزهای مشمول از آن تاریخ برداشته می‌شود و مانده مرخصی افراد تغییر می‌کند.</p>}
            <label className="flex items-center gap-2 text-sm text-theme-primary"><input type="checkbox" className="w-4 h-4 accent-brand-600" checked={form.active} onChange={e => set({ active: e.target.checked })} /> قانون روشن باشد</label>
          </div>
        )}
      </Modal>
    </div>
  );
}

function Chip({ on, onClick, children }: { on: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button type="button" onClick={onClick} aria-pressed={on}
      className={`h-9 px-3.5 rounded-full border text-[13px] transition-colors ${on ? "border-brand-600 bg-brand-600 text-white" : "border-theme bg-theme-card text-theme-secondary hover:border-brand-500"}`}>{children}</button>
  );
}
