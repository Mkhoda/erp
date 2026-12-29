"use client";
import React from "react";
import { Compass, Loader2, RefreshCw, RotateCcw, Save, Search, Sparkles, Undo2 } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import MENU, { MenuItem } from "../../../lib/menu";
import { ICON_CHOICES, iconNameOf, refreshNavOverrides, suggestIcons } from "../../../lib/navOverrides";
import { readError } from "../../../lib/http";
import { useToast } from "../../components/ui/Toast";

const API = process.env.NEXT_PUBLIC_API_URL || "/api";
const hdr = () => ({ Authorization: `Bearer ${localStorage.getItem("token") || ""}`, "Content-Type": "application/json" });

type Row = {
  id: string;
  depth: 0 | 1;
  title: string;
  page?: string;
  section?: string;
  isGroup: boolean;
  defaultIconName: string;
  DefaultIcon?: LucideIcon;
};
/** Admin edits per menu id. A missing field means "built-in value". */
type Edit = { label?: string; icon?: string };
type Draft = Record<string, Edit>;
type SavedItem = { itemId: string; label: string | null; icon: string | null };

function flatten(items: MenuItem[], depth: 0 | 1 = 0, out: Row[] = []): Row[] {
  for (const item of items) {
    out.push({
      id: item.id,
      depth,
      title: item.title,
      page: item.page,
      section: depth === 0 ? item.section : undefined,
      isGroup: !!item.children?.length,
      defaultIconName: iconNameOf(item.icon),
      DefaultIcon: item.icon,
    });
    if (item.children) flatten(item.children, 1, out);
  }
  return out;
}

const ROWS = flatten(MENU);

/** Only what differs from the built-in menu is sent and stored. */
function toPayload(draft: Draft): SavedItem[] {
  const items: SavedItem[] = [];
  for (const r of ROWS) {
    const e = draft[r.id] ?? {};
    const label = (e.label ?? "").trim();
    const icon = e.icon ?? "";
    const labelOverride = label && label !== r.title ? label : null;
    const iconOverride = icon && icon !== r.defaultIconName ? icon : null;
    if (labelOverride || iconOverride) items.push({ itemId: r.id, label: labelOverride, icon: iconOverride });
  }
  return items;
}

export default function NavigationPage() {
  const toast = useToast();
  const [draft, setDraft] = React.useState<Draft>({});
  const [baseline, setBaseline] = React.useState<string>("[]");
  const [loading, setLoading] = React.useState(true);
  const [saving, setSaving] = React.useState(false);
  const [openId, setOpenId] = React.useState<string | null>(null);
  const [iconQuery, setIconQuery] = React.useState("");

  const load = React.useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch(`${API}/navigation/overrides`, { headers: hdr() });
      if (!res.ok) throw new Error(await readError(res, "بارگذاری تنظیمات ناوبری ناموفق بود"));
      const data: SavedItem[] = await res.json();
      const d: Draft = {};
      for (const o of data) d[o.itemId] = { label: o.label ?? undefined, icon: o.icon ?? undefined };
      setDraft(d);
      setBaseline(JSON.stringify(toPayload(d)));
    } catch (e: any) {
      toast.error(e?.message || "بارگذاری تنظیمات ناوبری ناموفق بود");
    } finally {
      setLoading(false);
    }
    // Load once on mount: `toast` changes identity on every provider render and must not refetch here.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  React.useEffect(() => { void load(); }, [load]);

  const payload = toPayload(draft);
  const dirty = JSON.stringify(payload) !== baseline;
  const customCount = payload.length;

  const patch = (id: string, p: Edit) => setDraft(d => ({ ...d, [id]: { ...d[id], ...p } }));
  const resetRow = (id: string) => setDraft(d => { const n = { ...d }; delete n[id]; return n; });

  const autoSuggest = () => {
    const next: Draft = { ...draft };
    let n = 0;
    for (const r of ROWS) {
      if (next[r.id]?.icon) continue; // keep icons the admin already chose
      const label = (next[r.id]?.label ?? "").trim() || r.title;
      const [first] = suggestIcons(label, r.page, r.defaultIconName);
      if (first) { next[r.id] = { ...next[r.id], icon: first }; n++; }
    }
    setDraft(next);
    toast.success(n > 0
      ? `آیکون پیشنهادی برای ${n.toLocaleString("fa-IR")} گزینه اعمال شد. برای ثبت، ذخیره کنید.`
      : "پیشنهادی برای اعمال وجود نداشت");
  };

  const resetAll = () => {
    if (!window.confirm("همهٔ تغییرات برچسب و آیکون به حالت پیش‌فرض برمی‌گردد (پس از ذخیره). ادامه می‌دهید؟")) return;
    setDraft({});
  };

  const save = async () => {
    setSaving(true);
    try {
      const res = await fetch(`${API}/navigation/overrides`, { method: "PUT", headers: hdr(), body: JSON.stringify({ items: payload }) });
      if (!res.ok) throw new Error(await readError(res, "ذخیره نشد"));
      setBaseline(JSON.stringify(payload));
      toast.success("تنظیمات ناوبری ذخیره شد");
      refreshNavOverrides();
    } catch (e: any) {
      toast.error(e?.message || "ذخیره نشد");
    } finally {
      setSaving(false);
    }
  };

  const q = iconQuery.trim();
  const iconNames = Object.keys(ICON_CHOICES).filter(n => !q || n.toLowerCase().includes(q.toLowerCase()));

  return (
    <div className="space-y-4 max-w-4xl" dir="rtl">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="flex items-center gap-2 text-xl font-bold text-theme-primary">
            <Compass className="w-5 h-5 text-brand-600" />
            مدیریت ناوبری
          </h1>
          <p className="mt-0.5 text-sm text-theme-muted">برچسب و آیکون گزینه‌های منوی کناری را تغییر دهید. فقط مدیر ارشد به این صفحه دسترسی دارد.</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button onClick={() => void load()} disabled={loading}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-theme text-theme-secondary text-sm hover:bg-theme-hover">
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`} /> بروزرسانی
          </button>
          <button onClick={autoSuggest} disabled={loading}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-theme text-theme-secondary text-sm hover:bg-theme-hover">
            <Sparkles className="w-3.5 h-3.5 text-brand-500" /> پیشنهاد خودکار آیکون
          </button>
          <button onClick={resetAll} disabled={loading || (customCount === 0 && !dirty)}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-theme text-theme-secondary text-sm hover:bg-theme-hover disabled:opacity-40">
            <Undo2 className="w-3.5 h-3.5" /> بازگردانی همه
          </button>
          <button onClick={save} disabled={!dirty || saving || loading}
            className="btn-theme-primary flex items-center gap-1.5 px-4 py-1.5 text-sm disabled:opacity-40">
            {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />} ذخیره تغییرات
          </button>
        </div>
      </div>

      <div className="rounded-xl border border-brand-200 dark:border-brand-800 bg-brand-50/50 dark:bg-brand-950/20 px-4 py-3 text-sm text-brand-700 dark:text-brand-300 leading-7">
        این صفحه فقط ظاهر منو را تغییر می‌دهد. اینکه هر کاربر کدام صفحه را ببیند همچنان در <strong>دسترسی صفحات</strong> تعیین می‌شود.
        ترتیب و ساختار گروه‌ها ثابت است. گزینه‌های سفارشی‌شده: {customCount.toLocaleString("fa-IR")}
        {dirty && <span className="ms-2 font-medium text-amber-600 dark:text-amber-400">• تغییرات ذخیره‌نشده دارید</span>}
      </div>

      {loading ? (
        <div className="rounded-xl border border-theme bg-theme-card py-16 text-center text-sm text-theme-muted">در حال بارگذاری...</div>
      ) : (
        <div className="rounded-xl border border-theme bg-theme-card overflow-hidden">
          {ROWS.map(r => {
            const e = draft[r.id] ?? {};
            const label = (e.label ?? "").trim() || r.title;
            const iconName = e.icon || r.defaultIconName;
            const Icon = ICON_CHOICES[iconName] ?? r.DefaultIcon;
            const customLabel = (e.label ?? "").trim();
            const custom = (!!customLabel && customLabel !== r.title) || (!!e.icon && e.icon !== r.defaultIconName);
            const open = openId === r.id;
            const suggestions = suggestIcons(label, r.page, iconName);

            return (
              <React.Fragment key={r.id}>
                {r.section && (
                  <div className="px-4 py-1.5 bg-theme-secondary/60 border-b border-theme text-[11px] font-bold tracking-widest text-theme-muted">
                    {r.section}
                  </div>
                )}
                <div className={`flex items-center gap-3 px-4 py-2.5 border-b border-theme ${r.depth === 1 ? "ps-10" : ""} ${custom ? "bg-amber-50/40 dark:bg-amber-950/10" : ""}`}>
                  <button type="button" onClick={() => { setOpenId(open ? null : r.id); setIconQuery(""); }}
                    title="تغییر آیکون"
                    className="w-9 h-9 shrink-0 rounded-lg border border-theme bg-theme-secondary flex items-center justify-center text-brand-600 dark:text-brand-400 hover:border-brand-500/50">
                    {Icon && <Icon className="w-4 h-4" />}
                  </button>
                  <div className="flex-1 min-w-0">
                    <input value={e.label ?? ""} maxLength={40} placeholder={r.title}
                      onChange={ev => patch(r.id, { label: ev.target.value })}
                      className="input-theme w-full text-sm" aria-label={`برچسب ${r.title}`} />
                    <div className="mt-1 text-[11px] text-theme-muted truncate" dir="ltr">
                      {r.isGroup ? "گروه" : r.page} · پیش‌فرض: {r.title}
                    </div>
                  </div>
                  {custom && (
                    <button type="button" onClick={() => resetRow(r.id)} title="بازگردانی به پیش‌فرض"
                      className="shrink-0 flex items-center gap-1 px-2 py-1 rounded-lg text-xs text-theme-muted hover:text-red-500 hover:bg-theme-hover">
                      <RotateCcw className="w-3.5 h-3.5" /> پیش‌فرض
                    </button>
                  )}
                </div>

                {open && (
                  <div className="px-4 py-3 border-b border-theme bg-theme-secondary/40 space-y-3">
                    {suggestions.length > 0 && (
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-xs text-theme-muted">پیشنهاد:</span>
                        {suggestions.map(n => {
                          const S = ICON_CHOICES[n];
                          return (
                            <button key={n} type="button" onClick={() => patch(r.id, { icon: n })}
                              className="flex items-center gap-1.5 px-2.5 py-1 rounded-full border border-brand-500/30 bg-brand-500/10 text-xs text-brand-700 dark:text-brand-300 hover:bg-brand-500/20">
                              <S className="w-3.5 h-3.5" /> {n}
                            </button>
                          );
                        })}
                      </div>
                    )}
                    <div className="flex flex-wrap items-center gap-2">
                      <div className="relative flex-1 min-w-[180px] max-w-xs">
                        <Search className="absolute right-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-theme-muted" />
                        <input value={iconQuery} onChange={ev => setIconQuery(ev.target.value)} placeholder="جستجوی آیکون (مثلاً user)"
                          dir="ltr" className="input-theme w-full text-sm pr-8" />
                      </div>
                      {e.icon && (
                        <button type="button" onClick={() => patch(r.id, { icon: "" })}
                          className="text-xs text-theme-muted hover:text-red-500 px-2 py-1">
                          آیکون پیش‌فرض ({r.title})
                        </button>
                      )}
                    </div>
                    <div className="grid grid-cols-[repeat(auto-fill,minmax(2.5rem,1fr))] gap-1.5 max-h-56 overflow-y-auto">
                      {iconNames.map(n => {
                        const C = ICON_CHOICES[n];
                        const selected = iconName === n;
                        return (
                          <button key={n} type="button" title={n} onClick={() => patch(r.id, { icon: n })}
                            className={`h-10 rounded-lg border flex items-center justify-center transition-colors ${selected ? "border-brand-500 bg-brand-500/15 text-brand-600 dark:text-brand-300" : "border-theme text-theme-secondary hover:bg-theme-hover"}`}>
                            <C className="w-4 h-4" />
                          </button>
                        );
                      })}
                      {iconNames.length === 0 && <span className="col-span-full text-xs text-theme-muted">آیکونی پیدا نشد</span>}
                    </div>
                    <div className="flex justify-end">
                      <button type="button" onClick={() => setOpenId(null)} className="text-xs text-theme-muted hover:text-theme-primary px-2 py-1">بستن</button>
                    </div>
                  </div>
                )}
              </React.Fragment>
            );
          })}
        </div>
      )}
    </div>
  );
}
