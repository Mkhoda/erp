"use client";
import React from "react";
import { Building2, CheckCircle2, Loader2, Search, Sparkles, X } from "lucide-react";
import { useToast } from "../ui/Toast";
import { SettingsBlock, Switch } from "./parts";
import { callApi, fa } from "./api";

type Provider = { id: string; name: string; type: string; model: string | null };
type Saved = {
  enabled: boolean; providerId: string | null; model: string | null; allUsers: boolean; userIds: string[]; departmentIds: string[];
  improveText: boolean; reportChat: boolean; maxTokens: number; instructions: string | null;
  providers: Provider[]; current: { providerId: string; providerName: string; model: string | null } | null;
};
type Model = { id: string; group: string; contextLength: number | null };
type Person = { id: string; firstName: string; lastName: string; disabled?: boolean; department?: { name: string } | null };
const FIELDS = ["enabled", "providerId", "model", "allUsers", "userIds", "departmentIds", "improveText", "reportChat", "maxTokens", "instructions"] as const;
const LENGTHS = [[2048, "کوتاه"], [4096, "معمولی"], [8192, "بلند"], [16384, "خیلی بلند"]] as const;
const ctx = (n: number | null) => (n ? (n >= 1e6 ? `${fa(Math.round(n / 1e5) / 10)} میلیون توکن` : `${fa(Math.round(n / 1000))} هزار توکن`) : "ظرفیت نامشخص");

/** «دستیار هوشمند»: on/off, who has it, which model answers, what it does. */
export default function AssistantSettings() {
  const toast = useToast();
  const [saved, setSaved] = React.useState<Saved | null>(null);
  const [form, setForm] = React.useState<Saved | null>(null);
  const [people, setPeople] = React.useState<Person[]>([]);
  const [departments, setDepartments] = React.useState<{ id: string; name: string }[]>([]);
  const [models, setModels] = React.useState<{ models: Model[]; recommended: string | null } | null>(null);
  const [busy, setBusy] = React.useState<"save" | "test" | null>(null);
  const [result, setResult] = React.useState<{ text: string; seconds: number } | null>(null);

  const fill = (s: Saved) => { setSaved(s); setForm(s); };
  React.useEffect(() => {
    callApi<Saved>("/ai-assistant/settings").then(fill).catch(e => toast.error(e.message));
    callApi<Person[]>("/users").then(l => setPeople(l.filter(p => !p.disabled))).catch(() => {});
    callApi("/departments").then(d => setDepartments(Array.isArray(d) ? d : d.departments || [])).catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const provider = form?.providers.find(p => p.id === form.providerId) ?? (form && !form.providerId ? form.providers.find(p => p.type === "omni") ?? form.providers[0] : undefined);
  React.useEffect(() => {
    setModels(null);
    if (provider?.type === "omni") callApi(`/ai-assistant/models?providerId=${provider.id}`).then(setModels).catch(() => setModels({ models: [], recommended: null }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [provider?.id]);

  if (!form || !saved) return <div className="flex justify-center py-16"><Loader2 className="w-6 h-6 animate-spin text-brand-500" /></div>;
  const set = (p: Partial<Saved>) => setForm(f => f && { ...f, ...p });
  const dirty = FIELDS.some(k => JSON.stringify(form[k]) !== JSON.stringify(saved[k]));
  const nobody = form.enabled && !form.allUsers && !form.userIds.length && !form.departmentIds.length;

  async function save() {
    setBusy("save");
    try { fill(await callApi<Saved>("/ai-assistant/settings", "PATCH", Object.fromEntries(FIELDS.map(k => [k, form![k]])))); toast.success("تنظیمات دستیار ذخیره شد"); }
    catch (e: any) { toast.error(e.message); } finally { setBusy(null); }
  }
  async function test() {
    setBusy("test"); setResult(null);
    try { setResult(await callApi("/ai-assistant/test", "POST")); } catch (e: any) { toast.error(e.message); } finally { setBusy(null); }
  }

  return (
    <div>
      <SettingsBlock title="دستیار گزارش کار" hint="در صفحه «عملکرد من» کمک می‌کند کارهای روز و گزارش با متن درست نوشته شود. چیزی را بدون تأیید خود کاربر ثبت نمی‌کند.">
        <Switch checked={form.enabled} onChange={v => set({ enabled: v })} label="دستیار روشن باشد" hint="متن کار و گزارش کاربر برای نوشتن پاسخ به سرویس هوش مصنوعی انتخاب‌شده فرستاده می‌شود. مصرف توکن از سهم روزانه خود کاربر کم می‌شود." />
      </SettingsBlock>

      <SettingsBlock title="برای چه کسانی" hint="هر کسی که اینجا نباشد، دکمه‌های دستیار را نمی‌بیند.">
        <div className="inline-flex p-1 rounded-xl border border-theme bg-theme-secondary">
          {([[true, "همه کاربران"], [false, "فقط انتخاب‌شده‌ها"]] as const).map(([v, l]) => (
            <button key={l} type="button" aria-pressed={form.allUsers === v} onClick={() => set({ allUsers: v })} className={`h-9 px-4 rounded-lg text-sm ${form.allUsers === v ? "bg-brand-600 text-white" : "text-theme-secondary"}`}>{l}</button>
          ))}
        </div>
        {!form.allUsers && (
          <Members departments={departments} people={people} departmentIds={form.departmentIds} userIds={form.userIds} onChange={set} />
        )}
        {nobody && <p className="mt-3 text-xs text-amber-700 dark:text-amber-400">هنوز کسی انتخاب نشده؛ دستیار برای هیچ‌کس دیده نمی‌شود.</p>}
      </SettingsBlock>

      <SettingsBlock title="کارهایی که می‌کند">
        <div className="space-y-5">
          <Switch checked={form.improveText} onChange={v => set({ improveText: v })} label="بهتر بنویس" hint="کنار شرح کار، گزارش و عنوان وظیفه: متن بهتر با نگارش یکدست پیشنهاد می‌دهد." />
          <Switch checked={form.reportChat} onChange={v => set({ reportChat: v })} label="گفتگو برای پر کردن روز" hint="می‌پرسد باقی ساعت‌ها صرف چه شده، وظیفه و زمان پیشنهاد می‌دهد و گزارش روز را می‌نویسد." />
        </div>
      </SettingsBlock>

      <SettingsBlock title="مدل" hint="در حالت خودکار، از میان مدل‌های ترکیبی OmniRoute آن که بیشترین ظرفیت متن را دارد و گران نیست انتخاب می‌شود.">
        {form.providers.length === 0 ? (
          <p className="text-sm text-theme-muted">هنوز سرویس هوش مصنوعی فعالی ندارید. اول از بخش «هوش مصنوعی» یک سرویس اضافه کنید.</p>
        ) : (
          <div className="grid sm:grid-cols-2 gap-4 max-w-2xl">
            <label className="block">
              <span className="block mb-1.5 text-sm text-theme-primary">سرویس</span>
              <select value={form.providerId ?? ""} onChange={e => set({ providerId: e.target.value || null, model: null })} className="select-theme w-full text-sm">
                <option value="">خودکار (OmniRoute فعال)</option>
                {form.providers.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
              </select>
            </label>
            {provider?.type === "omni" && (
              <label className="block">
                <span className="block mb-1.5 text-sm text-theme-primary">مدل</span>
                <select value={form.model ?? ""} onChange={e => set({ model: e.target.value || null })} className="select-theme w-full text-sm">
                  <option value="">{models?.recommended ? `خودکار: ${models.recommended}` : "خودکار"}</option>
                  {form.model && !models?.models.some(m => m.id === form.model) && <option value={form.model}>{form.model}</option>}
                  {([["auto", "ترکیبی (پیشنهادی)"], ["models", "تکی"]] as const).map(([g, l]) => {
                    const list = models?.models.filter(m => m.group === g) ?? [];
                    return list.length > 0 && <optgroup key={g} label={l}>{list.map(m => <option key={m.id} value={m.id}>{m.id} ({ctx(m.contextLength)})</option>)}</optgroup>;
                  })}
                </select>
                <span className="block mt-1.5 text-xs text-theme-muted">
                  {!models ? "در حال گرفتن فهرست مدل‌ها..." : models.models.length === 0 ? "فهرست مدل‌ها از OmniRoute گرفته نشد" : ctx(models.models.find(m => m.id === (form.model ?? models.recommended))?.contextLength ?? null)}
                </span>
              </label>
            )}
            <label className="block">
              <span className="block mb-1.5 text-sm text-theme-primary">بلندی پاسخ</span>
              <select value={form.maxTokens} onChange={e => set({ maxTokens: Number(e.target.value) })} className="select-theme w-full text-sm">
                {!LENGTHS.some(([n]) => n === form.maxTokens) && <option value={form.maxTokens}>{fa(form.maxTokens)} توکن</option>}
                {LENGTHS.map(([n, l]) => <option key={n} value={n}>{l} ({fa(n)} توکن)</option>)}
              </select>
            </label>
          </div>
        )}
        <div className="mt-4">
          <button type="button" onClick={test} disabled={!!busy || dirty || !form.providers.length} className="btn-theme-secondary text-sm disabled:opacity-50">
            {busy === "test" ? <><Loader2 className="w-4 h-4 ml-1.5 animate-spin" />منتظر پاسخ مدل...</> : dirty ? "بعد از ذخیره می‌توانید آزمایش کنید" : "آزمایش مدل"}
          </button>
          {result && (
            <div className="flex items-start gap-2 mt-3 max-w-2xl rounded-xl border border-brand-500/40 bg-brand-500/10 px-4 py-3 text-sm leading-7 text-theme-primary">
              <CheckCircle2 className="w-4 h-4 mt-1.5 shrink-0 text-brand-600 dark:text-brand-400" />
              <span>{result.text}<span className="block text-xs text-theme-muted">پاسخ در {fa(result.seconds)} ثانیه</span></span>
            </div>
          )}
        </div>
      </SettingsBlock>

      <SettingsBlock title="قواعد نگارش سازمان" hint="هر چه اینجا بنویسید در همه پیشنهادها رعایت می‌شود.">
        <textarea rows={4} maxLength={2000} value={form.instructions ?? ""} onChange={e => set({ instructions: e.target.value })} className="input-theme w-full max-w-2xl text-sm leading-7"
          placeholder="مثلاً: نام پروژه‌ها کامل نوشته شود. گزارش با نام پروژه شروع شود. از واژه‌های انگلیسی پرهیز شود." />
      </SettingsBlock>

      <div className="flex items-center gap-3 pt-6">
        <button type="button" onClick={save} disabled={!!busy || !dirty} className="btn-theme-primary text-sm disabled:opacity-50"><Sparkles className="w-4 h-4 ml-1.5" />{busy === "save" ? "در حال ذخیره..." : "ذخیره تنظیمات دستیار"}</button>
        {dirty && <span className="text-xs text-theme-muted">تغییرات هنوز ذخیره نشده‌اند</span>}
      </div>
    </div>
  );
}

function Members({ departments, people, departmentIds, userIds, onChange }: { departments: { id: string; name: string }[]; people: Person[]; departmentIds: string[]; userIds: string[]; onChange: (p: Partial<Saved>) => void }) {
  const [q, setQ] = React.useState("");
  const name = (p: Person) => `${p.firstName} ${p.lastName}`;
  const term = q.trim();
  const found = term ? [
    ...departments.filter(d => d.name.includes(term) && !departmentIds.includes(d.id)).map(d => ({ id: d.id, label: d.name, note: "کل دپارتمان", add: () => onChange({ departmentIds: [...departmentIds, d.id] }) })),
    ...people.filter(p => name(p).includes(term) && !userIds.includes(p.id)).map(p => ({ id: p.id, label: name(p), note: p.department?.name ?? "", add: () => onChange({ userIds: [...userIds, p.id] }) })),
  ].slice(0, 8) : [];
  const chip = "flex items-center gap-1.5 h-9 pr-3.5 pl-1.5 rounded-full border border-theme bg-theme-card text-sm text-theme-primary";
  const remove = (label: string, onClick: () => void) => <button type="button" onClick={onClick} aria-label={`حذف ${label}`} className="flex items-center justify-center w-6 h-6 rounded-full text-theme-muted hover:bg-red-500/10 hover:text-red-600"><X className="w-3.5 h-3.5" /></button>;
  return (
    <div className="mt-4 max-w-2xl">
      <div className="relative">
        <Search className="absolute right-3 top-1/2 -translate-y-1/2 w-4 h-4 text-theme-muted" />
        <input value={q} onChange={e => setQ(e.target.value)} placeholder="نام کاربر یا دپارتمان را بنویسید" aria-label="افزودن کاربر یا دپارتمان" className="input-theme w-full text-sm" style={{ paddingRight: "2.25rem" }} />
      </div>
      {term && (
        <ul className="mt-1.5 rounded-xl border border-theme bg-theme-card overflow-hidden">
          {found.length === 0 && <li className="px-4 py-3 text-sm text-theme-muted">کسی با این نام پیدا نشد</li>}
          {found.map(f => <li key={f.id}><button type="button" onClick={() => { f.add(); setQ(""); }} className="flex items-center justify-between gap-3 w-full px-4 py-2.5 text-sm text-theme-primary hover:bg-theme-hover">{f.label}<span className="text-xs text-theme-muted">{f.note}</span></button></li>)}
        </ul>
      )}
      <div className="flex flex-wrap gap-2 mt-3">
        {departments.filter(d => departmentIds.includes(d.id)).map(d => <span key={d.id} className={chip}><Building2 className="w-3.5 h-3.5 text-brand-600 dark:text-brand-400" />{d.name}{remove(d.name, () => onChange({ departmentIds: departmentIds.filter(x => x !== d.id) }))}</span>)}
        {people.filter(p => userIds.includes(p.id)).map(p => <span key={p.id} className={chip}>{name(p)}{remove(name(p), () => onChange({ userIds: userIds.filter(x => x !== p.id) }))}</span>)}
      </div>
    </div>
  );
}
