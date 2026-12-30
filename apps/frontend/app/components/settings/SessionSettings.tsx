"use client";
import React from "react";
import { Loader2, LogOut, Monitor, Smartphone, Globe } from "lucide-react";
import { useToast } from "../ui/Toast";
import { useConfirm } from "../ui/ConfirmDialog";
import { NumberField, SettingsBlock } from "./parts";
import { callApi, fa } from "./api";

const DAY = 86_400, HOUR = 3600;
// form key → [server field, seconds per unit]; limits have no unit
const FIELDS = {
  access: ["accessTokenTtlSec", HOUR], remember: ["rememberMeTtlSec", DAY], idle: ["idleTimeoutSec", HOUR], life: ["maxSessionLifetimeSec", DAY],
  app: ["appTtlSec", DAY], mobile: ["mobileTtlSec", DAY], webLimit: ["defaultMaxSessions", 1], appLimit: ["defaultMaxAppSessions", 1],
} as const;
type Key = keyof typeof FIELDS;
const DESKTOP: Key[] = ["access", "remember", "idle", "life"];

/** Session lifetimes and limits: desktop browser, phone browser and installed app each have their own. */
export default function SessionSettings() {
  const toast = useToast();
  const { confirm, Dialog } = useConfirm();
  const [saved, setSaved] = React.useState<Record<string, number> | null>(null);
  const [form, setForm] = React.useState<Record<Key, string> | null>(null);
  const [busy, setBusy] = React.useState(false);

  const fill = (s: any) => {
    setSaved(s);
    setForm(Object.fromEntries(Object.entries(FIELDS).map(([k, [f, u]]) => [k, String(+(s[f] / u).toFixed(2))])) as Record<Key, string>);
  };
  React.useEffect(() => { callApi("/auth-settings").then(fill).catch(e => toast.error(e.message)); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, []);

  if (!form || !saved) return <div className="flex justify-center py-16"><Loader2 className="w-6 h-6 animate-spin text-brand-500" /></div>;

  const seconds = (k: Key) => Math.round(Number(form[k]) * FIELDS[k][1]);
  const changed = (Object.keys(FIELDS) as Key[]).filter(k => seconds(k) !== saved[FIELDS[k][0]]);
  const signsOut = changed.some(k => DESKTOP.includes(k));
  const field = (k: Key, label: string, unit: string, hint?: React.ReactNode, min = 0) =>
    <NumberField label={label} unit={unit} hint={hint} min={min} value={form[k]} onChange={v => setForm(f => f && { ...f, [k]: v })} />;

  async function save() {
    if (signsOut && !(await confirm("ذخیره و خروج همه", "زمان نشست رایانه را تغییر داده‌اید. با ذخیره، همه کاربران از همه دستگاه‌ها خارج می‌شوند و باید دوباره وارد شوند.", "warning"))) return;
    setBusy(true);
    try {
      const s = await callApi("/auth-settings", "PATCH", Object.fromEntries(changed.map(k => [FIELDS[k][0], seconds(k)])));
      fill(s);
      toast.success(s.signedOut ? "ذخیره شد؛ همه باید دوباره وارد شوند" : "ذخیره شد؛ کسی از سامانه خارج نشد");
    } catch (e: any) { toast.error(e.message); } finally { setBusy(false); }
  }
  async function applyAll() {
    if (!(await confirm("اعمال برای همه کاربران", `سقف نشست همه کاربران فعلی برابر ${limitText(saved!.defaultMaxSessions)} برای مرورگر و ${limitText(saved!.defaultMaxAppSessions)} برای برنامه می‌شود. تنظیم جداگانه افراد از بین می‌رود.`, "warning"))) return;
    setBusy(true);
    try { const r = await callApi("/auth-settings/apply-limits", "POST"); toast.success(`برای ${fa(r.updated)} کاربر اعمال شد`); }
    catch (e: any) { toast.error(e.message); } finally { setBusy(false); }
  }
  async function signOutAll() {
    if (!(await confirm("خروج همه کاربران", "همه کاربران، از جمله خودتان، از همه دستگاه‌ها خارج می‌شوند.", "danger"))) return;
    try { await callApi("/auth-settings/force-logout", "POST"); window.location.href = "/"; } catch (e: any) { toast.error(e.message); }
  }
  const limitsDirty = changed.some(k => k === "webLimit" || k === "appLimit");

  return (
    <div>
      {Dialog}
      <SettingsBlock title="برنامه نصب‌شده (PWA)" hint="با هر بار باز شدن برنامه، این مدت از نو شروع می‌شود. حتی اگر کسی برنامه را باز نکند، تا پایان این مدت وارد می‌ماند.">
        <div className="flex items-start gap-4">
          <Smartphone className="w-5 h-5 mt-1 text-brand-600 dark:text-brand-400 shrink-0" />
          {field("app", "کاربر وارد بماند تا", "روز", undefined, 1)}
        </div>
      </SettingsBlock>

      <SettingsBlock title="مرورگر گوشی" hint="برای کسی که سامانه را در کروم یا سافاری گوشی باز می‌کند و برنامه را نصب نکرده است. این مدت هم با هر استفاده تازه می‌شود.">
        <div className="flex items-start gap-4">
          <Globe className="w-5 h-5 mt-1 text-brand-600 dark:text-brand-400 shrink-0" />
          {field("mobile", "کاربر وارد بماند تا", "روز", undefined, 1)}
        </div>
      </SettingsBlock>

      <SettingsBlock title="مرورگر رایانه" hint="این زمان‌ها فقط برای رایانه است و روی گوشی و برنامه اثری ندارد.">
        <div className="flex items-start gap-4">
          <Monitor className="w-5 h-5 mt-1 text-brand-600 dark:text-brand-400 shrink-0" />
          <div className="grid sm:grid-cols-2 gap-x-8 gap-y-5">
            {field("access", "ورود معمولی", "ساعت", undefined, 1)}
            {field("remember", "ورود با «مرا به خاطر بسپار»", "روز", undefined, 1)}
            {field("idle", "خروج بعد از بیکاری", "ساعت", "صفر یعنی خاموش")}
            {field("life", "بیشترین عمر نشست", "روز", "صفر یعنی بدون سقف")}
          </div>
        </div>
      </SettingsBlock>

      <SettingsBlock title="چند دستگاه هم‌زمان" hint="مرورگر و برنامه جدا شمرده می‌شوند؛ ورود در یکی، دیگری را نمی‌بندد. برای هر کاربر می‌توانید در صفحه کاربران عدد دیگری بگذارید.">
        <div className="grid sm:grid-cols-2 gap-x-8 gap-y-5 max-w-md">
          {field("webLimit", "سقف مرورگر", "نشست", "گوشی و رایانه با هم؛ صفر یعنی بدون سقف")}
          {field("appLimit", "سقف برنامه نصب‌شده", "نشست", "صفر یعنی بدون سقف")}
        </div>
        <p className="mt-4 text-xs leading-6 text-theme-muted">این دو عدد برای کاربران تازه است.</p>
        <button type="button" onClick={applyAll} disabled={busy || limitsDirty} className="btn-theme-secondary text-sm mt-2 disabled:opacity-50">
          {limitsDirty ? "اول ذخیره کنید، بعد برای همه اعمال کنید" : "اعمال برای همه کاربران فعلی"}
        </button>
      </SettingsBlock>

      <div className="flex flex-wrap items-center gap-3 pt-6">
        <button type="button" onClick={save} disabled={busy || !changed.length} className="btn-theme-primary text-sm disabled:opacity-50">{busy ? "در حال ذخیره..." : "ذخیره تنظیمات نشست"}</button>
        {signsOut && <span className="text-xs text-amber-700 dark:text-amber-400">با ذخیره، همه باید دوباره وارد شوند</span>}
        <button type="button" onClick={signOutAll} className="flex items-center gap-1.5 mr-auto px-3 py-2 rounded-lg text-sm text-red-600 hover:bg-red-500/10"><LogOut className="w-4 h-4" /> خروج همه کاربران</button>
      </div>
    </div>
  );
}
const limitText = (n: number) => (n ? `${fa(n)} نشست` : "بدون سقف");
