"use client";
import React from "react";
import {
  SlidersHorizontal, Globe, Smartphone, Database,
  Save, MessageSquare, Eye, EyeOff, AlertCircle,
  Loader2, Shield, Clock, RefreshCw, Info, Send,
  CheckCircle, XCircle, Tag, GitCommit, Maximize2, CheckCircle2, History, Gamepad2, Rocket,
} from "lucide-react";
import { useToast } from "../../components/ui/Toast";
import { useConfirm } from "../../components/ui/ConfirmDialog";
import { readError } from "../../../lib/http";
import Modal from "../../components/ui/Modal";
import { DEFAULT_SYSTEM_NAME, pageTitle, refreshSystemName } from "../../../lib/branding";

const API = process.env.NEXT_PUBLIC_API_URL || "/api";
function ah() {
  const t = typeof window !== "undefined" ? localStorage.getItem("token") : "";
  return { Authorization: `Bearer ${t}`, "Content-Type": "application/json" };
}

// ── Helpers ───────────────────────────────────────────────────────────
function secToHours(s: number) { return Math.round(s / 3600); }
function hourToSec(h: number)  { return h * 3600; }
function secToDays(s: number)  { return Math.round(s / 86400); }
function daysToSec(d: number)  { return d * 86400; }
function faNum(n: number | string) {
  return String(n).replace(/\d/g, (d) => "۰۱۲۳۴۵۶۷۸۹"[+d]);
}

// ── Bale Tab ──────────────────────────────────────────────────────────
function BaleTab() {
  const toast = useToast();
  const [bale, setBale] = React.useState({ baleSafirApiKey: "", baleBotId: "", baleMock: false });
  const [loading, setLoading] = React.useState(true);
  const [saving, setSaving] = React.useState(false);
  const [showKey, setShowKey] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  // Test OTP
  const [testPhone, setTestPhone] = React.useState("");
  const [testOtp, setTestOtp] = React.useState("123456");
  const [testing, setTesting] = React.useState(false);
  const [testResult, setTestResult] = React.useState<{ ok: boolean; msg: string } | null>(null);

  React.useEffect(() => {
    setLoading(true); setError(null);
    fetch(`${API}/system-settings`, { headers: ah() })
      .then(r => r.ok ? r.json() : Promise.reject(r.status))
      .then(d => setBale({ baleSafirApiKey: d.baleSafirApiKey || "", baleBotId: d.baleBotId || "", baleMock: d.baleMock ?? false }))
      .catch(() => setError("دریافت تنظیمات ناموفق بود"))
      .finally(() => setLoading(false));
  }, []);

  async function save(e: React.FormEvent) {
    e.preventDefault(); setSaving(true);
    try {
      const r = await fetch(`${API}/system-settings`, { method: "PATCH", headers: ah(), body: JSON.stringify(bale) });
      if (!r.ok) throw new Error();
      toast.success("تنظیمات بیل ذخیره شد");
    } catch { toast.error("خطا در ذخیره"); }
    finally { setSaving(false); }
  }

  async function runTest() {
    if (!testPhone) { toast.error("شماره تلفن را وارد کنید"); return; }
    setTesting(true); setTestResult(null);
    try {
      const r = await fetch(`${API}/system-settings/test-bale`, {
        method: "POST", headers: ah(),
        body: JSON.stringify({ phone: testPhone.replace(/\D/g, ""), otp: testOtp }),
      });
      const d = await r.json();
      if (d.ok) {
        setTestResult({ ok: true, msg: `ارسال موفق — HTTP ${d.status}` });
      } else {
        const raw = d.data?.error_data?.[0]?.description || (typeof d.data === "string" ? d.data : JSON.stringify(d.data ?? d.message ?? ""));
        const errMsg = `${raw || "خطا"} (HTTP ${d.status ?? r.status})${d.status === 403 ? " — api-access-key نادرست است" : ""}`;
        setTestResult({ ok: false, msg: errMsg });
      }
    } catch { setTestResult({ ok: false, msg: "خطای شبکه" }); }
    finally { setTesting(false); }
  }

  if (loading) return <div className="flex items-center gap-2 py-12 justify-center text-theme-muted text-sm"><Loader2 className="w-4 h-4 animate-spin" />در حال بارگذاری...</div>;
  if (error)   return <div className="flex items-center gap-2 p-4 rounded-xl bg-red-50 dark:bg-red-950/30 text-red-600 text-sm"><AlertCircle className="w-4 h-4 shrink-0" />{error}</div>;

  return (
    <div className="space-y-6">
      <div className="p-4 rounded-xl bg-brand-50 dark:bg-brand-950/30 border border-brand-200 dark:border-brand-800 text-sm text-brand-800 dark:text-brand-200">
        تنظیمات ارسال OTP از طریق <strong>Bale Safir</strong>.
        مقادیر را از <strong>پنل بیل → تنظیمات Safir</strong> دریافت کنید.
        تغییرات بلافاصله اعمال می‌شوند — نیازی به ری‌استارت سرور نیست.
      </div>

      <form onSubmit={save} className="space-y-5">
        {/* Mock toggle */}
        <label className="flex items-center justify-between p-4 rounded-xl border border-theme cursor-pointer hover:bg-theme-hover transition-colors">
          <div>
            <p className="text-sm font-medium text-theme-primary">حالت آزمایشی (Mock)</p>
            <p className="text-xs text-theme-muted mt-0.5">OTP واقعی ارسال نمی‌شود — کد در لاگ سرور چاپ می‌شود</p>
          </div>
          <button type="button" onClick={() => setBale(s => ({ ...s, baleMock: !s.baleMock }))}
            className={`relative w-11 h-6 rounded-full transition-colors ${bale.baleMock ? "bg-amber-500" : "bg-slate-300 dark:bg-slate-600"}`}>
            <span className={`absolute top-0.5 w-5 h-5 rounded-full bg-white shadow transition-all ${bale.baleMock ? "right-0.5" : "left-0.5"}`} />
          </button>
        </label>

        {/* API Key */}
        <div>
          <label className="block text-sm font-medium text-theme-secondary mb-1.5">api-access-key <span className="text-red-500">*</span></label>
          <div className="relative">
            <input type={showKey ? "text" : "password"} value={bale.baleSafirApiKey}
              onChange={e => setBale(s => ({ ...s, baleSafirApiKey: e.target.value }))}
              className="input-theme w-full pl-10" placeholder="مثال: BbGvuEzn8Nwh3cfP" dir="ltr" disabled={bale.baleMock} />
            <button type="button" onClick={() => setShowKey(v => !v)}
              className="absolute left-3 top-1/2 -translate-y-1/2 text-theme-muted hover:text-theme-secondary">
              {showKey ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
            </button>
          </div>
        </div>

        {/* Bot ID */}
        <div>
          <label className="block text-sm font-medium text-theme-secondary mb-1.5">Bot ID <span className="text-red-500">*</span></label>
          <input type="text" inputMode="numeric" value={bale.baleBotId}
            onChange={e => setBale(s => ({ ...s, baleBotId: e.target.value.replace(/\D/g, "") }))}
            className="input-theme w-full" placeholder="مثال: 361469114" dir="ltr" disabled={bale.baleMock} />
          <p className="mt-1 text-xs text-theme-muted">شناسه عددی ربات از پنل Safir</p>
        </div>

        <div className="flex justify-end">
          <button type="submit" disabled={saving || (!bale.baleMock && (!bale.baleSafirApiKey || !bale.baleBotId))}
            className="btn-theme-primary flex items-center gap-2 disabled:opacity-50">
            {saving ? <><Loader2 className="w-4 h-4 animate-spin" />در حال ذخیره...</> : <><Save className="w-4 h-4" />ذخیره تنظیمات</>}
          </button>
        </div>
      </form>

      {/* ── Test Section ── */}
      <div className="border-t border-theme pt-6 space-y-4">
        <div className="flex items-center gap-2">
          <Send className="w-4 h-4 text-theme-muted" />
          <h3 className="text-sm font-semibold text-theme-primary">تست ارسال OTP</h3>
        </div>
        <p className="text-xs text-theme-muted">برای تست اتصال به Bale Safir، شماره و کد دلخواه را وارد کنید. این تست مستقیماً به API بیل ارسال می‌شود.</p>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="block text-xs font-medium text-theme-secondary mb-1">شماره تلفن (98XXXXXXXXXX)</label>
            <input type="text" inputMode="numeric" value={testPhone}
              onChange={e => setTestPhone(e.target.value.replace(/\D/g, "").slice(0, 12))}
              className="input-theme w-full" placeholder="989120000000" dir="ltr" />
          </div>
          <div>
            <label className="block text-xs font-medium text-theme-secondary mb-1">کد آزمایشی</label>
            <input type="text" inputMode="numeric" maxLength={6} value={testOtp}
              onChange={e => setTestOtp(e.target.value.replace(/\D/g, "").slice(0, 6))}
              className="input-theme w-full" placeholder="123456" dir="ltr" />
          </div>
        </div>

        <button onClick={runTest} disabled={testing || !testPhone}
          className="flex items-center gap-2 px-5 py-2.5 rounded-xl bg-green-600 hover:bg-green-700 text-white text-sm font-medium transition-colors disabled:opacity-50">
          {testing ? <><Loader2 className="w-4 h-4 animate-spin" />در حال ارسال...</> : <><Send className="w-4 h-4" />ارسال تست</>}
        </button>

        {testResult && (
          <div className={`flex items-start gap-2 p-3 rounded-xl text-sm border ${testResult.ok
            ? "bg-green-50 dark:bg-green-950/30 border-green-200 dark:border-green-800 text-green-800 dark:text-green-200"
            : "bg-red-50 dark:bg-red-950/30 border-red-200 dark:border-red-800 text-red-800 dark:text-red-200"}`}>
            {testResult.ok ? <CheckCircle className="w-4 h-4 shrink-0 mt-0.5" /> : <XCircle className="w-4 h-4 shrink-0 mt-0.5" />}
            <span dir="ltr" className="font-mono text-xs break-all">{testResult.msg}</span>
          </div>
        )}
      </div>
    </div>
  );
}

// ── Security Tab ──────────────────────────────────────────────────────
function SecurityTab() {
  const toast = useToast();
  type SecSettings = { accessTokenTtlSec: number; rememberMeTtlSec: number; idleTimeoutSec: number; maxSessionLifetimeSec: number; globalTokenVersion: number };
  const [settings, setSettings] = React.useState<SecSettings | null>(null);
  const [form, setForm] = React.useState({ accessHours: "24", rememberDays: "30", idleHours: "0", maxDays: "0" });
  const [loading, setLoading] = React.useState(true);
  const [saving, setSaving] = React.useState(false);

  async function load() {
    setLoading(true);
    try {
      const r = await fetch(`${API}/auth-settings`, { headers: ah() });
      if (!r.ok) throw new Error();
      const s: SecSettings = await r.json();
      setSettings(s);
      setForm({ accessHours: String(secToHours(s.accessTokenTtlSec)), rememberDays: String(secToDays(s.rememberMeTtlSec)), idleHours: String(secToHours(s.idleTimeoutSec)), maxDays: String(secToDays(s.maxSessionLifetimeSec)) });
    } catch { toast.error("خطا در بارگذاری تنظیمات امنیتی"); }
    finally { setLoading(false); }
  }

  React.useEffect(() => { load(); }, []);

  async function save() {
    setSaving(true);
    try {
      const body = { accessTokenTtlSec: hourToSec(Number(form.accessHours) || 24), rememberMeTtlSec: daysToSec(Number(form.rememberDays) || 30), idleTimeoutSec: hourToSec(Number(form.idleHours) || 0), maxSessionLifetimeSec: daysToSec(Number(form.maxDays) || 0) };
      const r = await fetch(`${API}/auth-settings`, { method: "PATCH", headers: ah(), body: JSON.stringify(body) });
      if (!r.ok) throw new Error();
      toast.success("تنظیمات امنیتی ذخیره شد — همه کاربران باید مجدداً وارد شوند");
      load();
    } catch { toast.error("خطا در ذخیره"); }
    finally { setSaving(false); }
  }

  function Field({ label, name, unit, hint, helpZero }: { label: string; name: keyof typeof form; unit: string; hint: string; helpZero?: string }) {
    return (
      <div className="space-y-1.5">
        <label className="block text-sm font-medium text-theme-primary">{label}</label>
        <div className="flex items-center gap-2">
          <input type="number" min={0} value={form[name]} onChange={e => setForm(f => ({ ...f, [name]: e.target.value }))} className="input-theme w-28 text-center" dir="ltr" />
          <span className="text-sm text-theme-muted">{unit}</span>
        </div>
        {helpZero && Number(form[name]) === 0 && <p className="text-xs text-brand-600 dark:text-brand-400 flex items-center gap-1"><Info className="w-3 h-3" />{helpZero}</p>}
        <p className="text-xs text-theme-muted">{hint}</p>
      </div>
    );
  }

  if (loading) return <div className="flex items-center justify-center py-12 text-theme-muted"><RefreshCw className="w-5 h-5 animate-spin" /></div>;

  return (
    <div className="space-y-6">
      {settings && (
        <div className="bg-brand-50 dark:bg-brand-950/30 border border-brand-200 dark:border-brand-800 rounded-xl p-4 flex items-start gap-3">
          <Shield className="w-5 h-5 text-brand-500 shrink-0 mt-0.5" />
          <div className="text-sm text-brand-800 dark:text-brand-200">
            <p className="font-medium">نسخه توکن سراسری: {faNum(settings.globalTokenVersion)}</p>
            <p className="text-xs text-brand-600 dark:text-brand-300 mt-0.5">با هر ذخیره این عدد افزایش می‌یابد و توکن‌های قدیمی باطل می‌شوند.</p>
          </div>
        </div>
      )}
      <div className="border border-theme rounded-xl p-6 space-y-6">
        <div className="flex items-center gap-2 pb-3 border-b border-theme">
          <Clock className="w-4 h-4 text-theme-muted" />
          <h2 className="font-semibold text-theme-primary text-sm">مدت اعتبار توکن</h2>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-6">
          <Field label="توکن ورود معمولی"         name="accessHours"  unit="ساعت" hint="ورود بدون «مرا به خاطر بسپار»" />
          <Field label="توکن «مرا به خاطر بسپار»" name="rememberDays" unit="روز"  hint="ورود با گزینه «مرا به خاطر بسپار»" />
          <Field label="تایم‌اوت بیکاری"           name="idleHours"   unit="ساعت" hint="لغو نشست بیکار" helpZero="غیرفعال" />
          <Field label="حداکثر عمر نشست"           name="maxDays"     unit="روز"  hint="انقضای اجباری نشست قدیمی"       helpZero="غیرفعال" />
        </div>
        <div className="pt-3 border-t border-theme">
          <div className="p-3 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 text-xs text-amber-800 dark:text-amber-200 mb-4">
            ⚠️ ذخیره این تنظیمات نسخه توکن را افزایش می‌دهد و همه کاربران خارج می‌شوند.
          </div>
          <button onClick={save} disabled={saving}
            className="flex items-center gap-2 px-6 py-2.5 rounded-xl bg-brand-600 hover:bg-brand-700 text-white font-medium text-sm disabled:opacity-50">
            {saving ? <><RefreshCw className="w-4 h-4 animate-spin" />در حال ذخیره...</> : <><Save className="w-4 h-4" />ذخیره تنظیمات</>}
          </button>
        </div>
      </div>
    </div>
  );
}

// ── Messaging Tab ─────────────────────────────────────────────────────
function MessagingTab() {
  const toast = useToast();
  const [loading, setLoading] = React.useState(true);
  const [saving, setSaving] = React.useState(false);
  const [form, setForm] = React.useState({ maxFileSizeMb: "100", messageEditWindowSec: "300", messageDeleteWindowSec: "300", retentionDays: "0", allowedExtensions: "jpg,jpeg,png,gif,pdf,doc,docx,xls,xlsx,zip,mp4,mp3" });

  async function load() {
    setLoading(true);
    try {
      const r = await fetch(`${API}/messaging/settings`, { headers: ah() });
      if (!r.ok) throw new Error();
      const s = await r.json();
      setForm({ maxFileSizeMb: String(s.maxFileSizeMb), messageEditWindowSec: String(s.messageEditWindowSec), messageDeleteWindowSec: String(s.messageDeleteWindowSec), retentionDays: String(s.retentionDays), allowedExtensions: s.allowedExtensions.join(",") });
    } catch { toast.error("خطا در بارگذاری تنظیمات"); }
    finally { setLoading(false); }
  }

  React.useEffect(() => { load(); }, []);

  async function save() {
    setSaving(true);
    try {
      const body = { maxFileSizeMb: parseInt(form.maxFileSizeMb) || 100, messageEditWindowSec: parseInt(form.messageEditWindowSec) || 300, messageDeleteWindowSec: parseInt(form.messageDeleteWindowSec) || 300, retentionDays: parseInt(form.retentionDays) || 0, allowedExtensions: form.allowedExtensions.split(",").map(e => e.trim().replace(/^\./, "")).filter(Boolean) };
      const r = await fetch(`${API}/messaging/settings`, { method: "PATCH", headers: ah(), body: JSON.stringify(body) });
      if (!r.ok) throw new Error();
      toast.success("تنظیمات پیام‌رسانی ذخیره شد");
      load();
    } catch { toast.error("خطا در ذخیره"); }
    finally { setSaving(false); }
  }

  function Field({ label, name, unit, hint, helpZero }: { label: string; name: keyof typeof form; unit: string; hint: string; helpZero?: string }) {
    return (
      <div className="space-y-1.5">
        <label className="block text-sm font-medium text-theme-primary">{label}</label>
        <div className="flex items-center gap-2">
          <input type="number" min={0} value={form[name]} onChange={e => setForm(f => ({ ...f, [name]: e.target.value }))} className="input-theme w-28 text-center" dir="ltr" />
          <span className="text-sm text-theme-muted">{unit}</span>
        </div>
        {helpZero && Number(form[name]) === 0 && <p className="text-xs text-brand-600 dark:text-brand-400 flex items-center gap-1"><Info className="w-3 h-3" />{helpZero}</p>}
        <p className="text-xs text-theme-muted">{hint}</p>
      </div>
    );
  }

  if (loading) return <div className="flex items-center justify-center py-12 text-theme-muted"><RefreshCw className="w-5 h-5 animate-spin" /></div>;

  return (
    <div className="space-y-5">
      <div className="border border-theme rounded-xl p-5 space-y-5">
        <h3 className="text-sm font-semibold text-theme-primary pb-2 border-b border-theme">محدودیت فایل</h3>
        <Field label="حداکثر حجم فایل" name="maxFileSizeMb" unit="مگابایت" hint="فایل‌های بزرگ‌تر رد می‌شوند" />
        <div className="space-y-1.5">
          <label className="block text-sm font-medium text-theme-primary">پسوندهای مجاز</label>
          <input type="text" value={form.allowedExtensions} onChange={e => setForm(f => ({ ...f, allowedExtensions: e.target.value }))} className="input-theme w-full font-mono text-sm" dir="ltr" placeholder="jpg,png,pdf,doc" />
          <p className="text-xs text-theme-muted">با کاما جدا کنید، بدون نقطه</p>
        </div>
      </div>
      <div className="border border-theme rounded-xl p-5 space-y-5">
        <h3 className="text-sm font-semibold text-theme-primary pb-2 border-b border-theme">ویرایش و حذف پیام</h3>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
          <Field label="پنجره ویرایش"  name="messageEditWindowSec"   unit="ثانیه" hint="مدت مجاز برای ویرایش" helpZero="غیرمحدود" />
          <Field label="پنجره حذف"     name="messageDeleteWindowSec" unit="ثانیه" hint="مدت مجاز برای حذف"    helpZero="غیرمحدود" />
        </div>
      </div>
      <div className="border border-theme rounded-xl p-5 space-y-5">
        <h3 className="text-sm font-semibold text-theme-primary pb-2 border-b border-theme">نگهداری داده</h3>
        <Field label="نگهداری پیام‌ها" name="retentionDays" unit="روز" hint="پیام‌های قدیمی‌تر حذف می‌شوند" helpZero="بدون محدودیت" />
      </div>
      <button onClick={save} disabled={saving} className="flex items-center gap-2 px-6 py-2.5 rounded-xl bg-brand-600 hover:bg-brand-700 text-white font-medium text-sm disabled:opacity-50">
        {saving ? <><RefreshCw className="w-4 h-4 animate-spin" />در حال ذخیره...</> : <><Save className="w-4 h-4" />ذخیره تنظیمات</>}
      </button>
    </div>
  );
}

// ── General Tab ───────────────────────────────────────────────────────
function GeneralTab() {
  const toast = useToast();
  const [loading, setLoading] = React.useState(true);
  const [saving, setSaving] = React.useState(false);
  const [orgName, setOrgName] = React.useState("");

  React.useEffect(() => {
    setLoading(true);
    fetch(`${API}/system-settings`, { headers: ah() })
      .then(r => r.ok ? r.json() : Promise.reject())
      .then(d => setOrgName(d.orgName || ""))
      .catch(() => toast.error("دریافت تنظیمات ناموفق بود"))
      .finally(() => setLoading(false));
  }, []);

  async function save() {
    setSaving(true);
    try {
      const r = await fetch(`${API}/system-settings`, { method: "PATCH", headers: ah(), body: JSON.stringify({ orgName: orgName.trim() }) });
      if (!r.ok) throw new Error();
      toast.success("تنظیمات عمومی ذخیره شد");
      await refreshSystemName();
    } catch { toast.error("خطا در ذخیره"); }
    finally { setSaving(false); }
  }

  if (loading) return <div className="flex items-center justify-center py-12 text-theme-muted"><RefreshCw className="w-5 h-5 animate-spin" /></div>;

  return (
    <div className="space-y-5">
      <div>
        <label className="block text-sm font-medium text-theme-secondary mb-1.5">نام سامانه</label>
        <input
          className="input-theme w-full"
          value={orgName}
          onChange={e => setOrgName(e.target.value)}
          placeholder={DEFAULT_SYSTEM_NAME}
        />
        <p className="text-xs text-theme-muted mt-1.5 flex items-center gap-1">
          <Info className="w-3 h-3 shrink-0" />
          در همه صفحات سامانه (عنوان تب مرورگر، نوار کناری و...) نمایش داده می‌شود. اگر خالی بگذارید، «{DEFAULT_SYSTEM_NAME}» استفاده می‌شود.
        </p>
      </div>
      <div>
        <label className="block text-sm font-medium text-theme-secondary mb-1.5">واحد پول</label>
        <select className="select-theme w-full" defaultValue="IRR">
          <option value="IRR">ریال ایران (IRR)</option>
          <option value="IRT">تومان</option>
        </select>
      </div>
      <div className="flex justify-end">
        <button onClick={save} disabled={saving} className="btn-theme-primary flex items-center gap-2 disabled:opacity-50">
          {saving ? <RefreshCw className="w-4 h-4 animate-spin" /> : <CheckCircle className="w-4 h-4" />}ذخیره
        </button>
      </div>
    </div>
  );
}

const faDate = (iso: string) => iso ? new Date(iso).toLocaleDateString("fa-IR", { year: "numeric", month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" }) : "—";

// ── Run update now (progress from update.sh markers) ──────────────────
function UpdateRunPanel() {
  const toast = useToast();
  const { confirm, Dialog: ConfirmDlg } = useConfirm();
  const [st, setSt] = React.useState<any>(null);
  const [starting, setStarting] = React.useState(false);
  const [unreachable, setUnreachable] = React.useState(false);
  const logRef = React.useRef<HTMLPreElement>(null);

  const load = React.useCallback(async () => {
    try {
      const r = await fetch(`${API}/system-info/update/status`, { headers: ah() });
      if (!r.ok) throw new Error();
      setSt(await r.json());
      setUnreachable(false);
    } catch {
      // The backend restarts itself during the update; keep polling.
      setUnreachable(true);
    }
  }, []);

  React.useEffect(() => { load(); }, [load]);

  const running = st?.state === "running";
  React.useEffect(() => {
    if (!running) return;
    const t = setInterval(load, 2000);
    return () => clearInterval(t);
  }, [running, load]);

  React.useEffect(() => {
    if (logRef.current) logRef.current.scrollTop = logRef.current.scrollHeight;
  }, [st?.log]);

  async function start() {
    const ok = await confirm(
      "اجرای آپدیت الان",
      "آخرین کد شاخه main گرفته، نصب، بیلد و اعمال مهاجرت دیتابیس انجام و سرویس‌ها ری‌استارت می‌شوند. در این مدت سامانه چند دقیقه کند یا در دسترس نیست. ادامه می‌دهید؟",
      "warning",
    );
    if (!ok) return;
    setStarting(true);
    try {
      const r = await fetch(`${API}/system-info/update/run`, { method: "POST", headers: ah() });
      if (!r.ok) { toast.error(await readError(r, "شروع آپدیت ناموفق بود")); return; }
      toast.success("آپدیت شروع شد");
      load();
    } catch {
      toast.error("شروع آپدیت ناموفق بود");
    } finally { setStarting(false); }
  }

  const stateLabel: Record<string, { text: string; cls: string }> = {
    idle: { text: "آماده", cls: "bg-theme-secondary text-theme-secondary" },
    running: { text: "در حال اجرا", cls: "bg-blue-50 dark:bg-blue-950/40 text-blue-600 dark:text-blue-300" },
    success: { text: "موفق", cls: "bg-green-50 dark:bg-green-950/40 text-green-700 dark:text-green-300" },
    failed: { text: "ناموفق", cls: "bg-red-50 dark:bg-red-950/40 text-red-600 dark:text-red-300" },
    stale: { text: "متوقف‌شده (بدون پایان)", cls: "bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-300" },
  };
  const meta = stateLabel[st?.state ?? "idle"];

  return (
    <div className="rounded-xl border border-theme p-4 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="text-sm font-semibold text-theme-primary flex items-center gap-2"><Rocket className="w-4 h-4 text-theme-muted" /> اجرای آپدیت الان</p>
          <p className="text-xs text-theme-muted mt-0.5">همان کاری که آپدیت خودکار انجام می‌دهد، همین حالا و با نمایش پیشرفت</p>
        </div>
        <button onClick={start} disabled={running || starting}
          className="flex items-center gap-2 px-4 py-2 rounded-xl bg-brand-600 hover:bg-brand-700 text-white text-sm font-medium disabled:opacity-50">
          {running || starting ? <Loader2 className="w-4 h-4 animate-spin" /> : <Rocket className="w-4 h-4" />}
          {running ? "در حال اجرا..." : "اجرای آپدیت الان"}
        </button>
      </div>

      {unreachable && (
        <div className="text-xs p-2.5 rounded-lg bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-300">
          ارتباط با سرور قطع است؛ احتمالاً سرویس در حال ری‌استارت است. تا برگشتن خودکار صبر کنید.
        </div>
      )}

      {st && st.state !== "idle" && (
        <>
          <div className="flex items-center justify-between text-sm">
            <span className={`px-2 py-0.5 rounded-md text-xs font-medium ${meta.cls}`}>{meta.text}</span>
            <span className="font-mono text-theme-primary" dir="ltr">{st.percent}%</span>
          </div>
          <div className="h-2.5 rounded-full bg-theme-secondary overflow-hidden" role="progressbar" aria-valuenow={st.percent} aria-valuemin={0} aria-valuemax={100}>
            <div className={`h-full transition-all duration-500 ${st.state === "failed" || st.state === "stale" ? "bg-red-500" : "bg-gradient-to-r from-brand-500 to-brand-700"}`}
              style={{ width: `${st.percent}%` }} />
          </div>

          <ol className="space-y-1.5 text-sm">
            {st.steps.map((s: any, i: number) => (
              <li key={`${s.name}-${i}`} className="flex items-center gap-2">
                {s.status === "running" && <Loader2 className="w-4 h-4 animate-spin text-brand-500" />}
                {s.status === "ok" && <CheckCircle2 className="w-4 h-4 text-green-600" />}
                {s.status === "fail" && <XCircle className="w-4 h-4 text-red-600" />}
                <span className="text-theme-primary">{s.name}</span>
                <span className="text-[11px] text-theme-muted">
                  {s.status === "running" ? "در حال اجرا" : s.status === "ok" ? "انجام شد" : "خطا"}
                </span>
              </li>
            ))}
          </ol>

          <pre ref={logRef} dir="ltr" className="max-h-72 overflow-auto whitespace-pre-wrap break-all text-xs font-mono bg-slate-950 text-slate-100 p-3 rounded-lg">
            {(st.log ?? []).join("\n") || "—"}
          </pre>
        </>
      )}
      {ConfirmDlg}
    </div>
  );
}

// ── Version Tab ───────────────────────────────────────────────────────
function VersionTab() {
  const [info, setInfo] = React.useState<any>(null);
  const [commits, setCommits] = React.useState<any[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);
  const [selected, setSelected] = React.useState<any>(null);

  async function load() {
    setLoading(true); setError(null);
    try {
      const [v, c] = await Promise.all([
        fetch(`${API}/system-info/version`, { headers: ah() }).then(r => r.ok ? r.json() : Promise.reject()),
        fetch(`${API}/system-info/commits?limit=30`, { headers: ah() }).then(r => r.ok ? r.json() : Promise.reject()),
      ]);
      setInfo(v); setCommits(Array.isArray(c) ? c : []);
    } catch { setError("دریافت اطلاعات نسخه ناموفق بود"); }
    finally { setLoading(false); }
  }
  React.useEffect(() => { load(); }, []);

  if (loading) return <div className="flex items-center justify-center py-12 text-theme-muted"><RefreshCw className="w-5 h-5 animate-spin" /></div>;
  if (error) return <div className="flex items-center gap-2 p-4 rounded-xl bg-red-50 dark:bg-red-950/30 text-red-600 text-sm"><AlertCircle className="w-4 h-4 shrink-0" />{error}</div>;

  return (
    <div className="space-y-5">
      <UpdateRunPanel />
      {info && (
        <div className="rounded-xl border border-theme p-4 flex flex-wrap items-center gap-x-6 gap-y-3">
          <div>
            <p className="text-xs text-theme-muted mb-0.5">نسخه فعلی</p>
            <p className="text-lg font-bold text-theme-primary font-mono" dir="ltr">{info.version}</p>
          </div>
          <div className="h-8 w-px bg-theme hidden sm:block" />
          <div className="min-w-0">
            <p className="text-xs text-theme-muted mb-0.5">آخرین کامیت</p>
            <div className="flex items-center gap-2 min-w-0">
              <span className="font-mono text-xs px-1.5 py-0.5 rounded bg-theme-secondary text-theme-primary shrink-0" dir="ltr">{info.commitShort}</span>
              <span className="text-sm text-theme-primary truncate max-w-[280px]" title={info.commitMessage}>{info.commitMessage}</span>
            </div>
          </div>
          <div className="h-8 w-px bg-theme hidden sm:block" />
          <div>
            <p className="text-xs text-theme-muted mb-0.5">شاخه</p>
            <p className="text-sm text-theme-primary font-mono" dir="ltr">{info.branch}</p>
          </div>
          <button onClick={load} className="ms-auto flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs text-theme-secondary hover:bg-theme-hover border border-theme">
            <RefreshCw className="w-3.5 h-3.5" /> به‌روزرسانی
          </button>
        </div>
      )}

      <div className="rounded-xl border border-theme overflow-hidden">
        <div className="px-4 py-2.5 border-b border-theme text-sm font-medium text-theme-primary flex items-center gap-2">
          <GitCommit className="w-4 h-4 text-theme-muted" /> تاریخچه کامیت‌ها
        </div>
        <div className="divide-y divide-theme max-h-[480px] overflow-y-auto">
          {commits.map(c => (
            <div key={c.hash} className="flex items-center gap-3 px-4 py-2 text-sm hover:bg-theme-hover">
              <span className="font-mono text-[11px] px-1.5 py-0.5 rounded bg-theme-secondary text-theme-muted shrink-0" dir="ltr">{c.shortHash}</span>
              <span className="font-mono text-[10px] px-1.5 py-0.5 rounded bg-brand-50 dark:bg-brand-950/40 text-brand-600 dark:text-brand-300 shrink-0 hidden md:inline" dir="ltr">v{c.version}</span>
              <span className="flex-1 min-w-0 truncate text-theme-primary" title={c.message}>{c.message}</span>
              <span className="text-xs text-theme-muted shrink-0 hidden sm:inline">{c.author}</span>
              <span className="text-xs text-theme-muted shrink-0 w-24 text-left hidden sm:inline" dir="ltr">{faDate(c.date)}</span>
              <button onClick={() => setSelected(c)} title="جزئیات بیشتر"
                className="shrink-0 p-1.5 rounded-lg text-theme-muted hover:text-brand-600 hover:bg-brand-50 dark:hover:bg-brand-950/30 transition-colors">
                <Maximize2 className="w-3.5 h-3.5" />
              </button>
            </div>
          ))}
          {!commits.length && <div className="px-4 py-6 text-center text-sm text-theme-muted">کامیتی یافت نشد</div>}
        </div>
      </div>

      <CommitDetailModal commit={selected} isDeployed={!!selected && !!info && selected.hash === info.commitHash} onClose={() => setSelected(null)} />
    </div>
  );
}

// ── Commit detail modal ──────────────────────────────────────────────
function CommitDetailModal({ commit, isDeployed, onClose }: { commit: any; isDeployed: boolean; onClose: () => void }) {
  return (
    <Modal open={!!commit} onClose={onClose} title="جزئیات کامیت" size="md">
      {commit && (
        <div className="space-y-4">
          <div className={`flex items-center gap-2 p-3 rounded-xl text-sm border ${isDeployed
            ? "bg-green-50 dark:bg-green-950/30 border-green-200 dark:border-green-800 text-green-800 dark:text-green-200"
            : "bg-theme-secondary border-theme text-theme-secondary"}`}>
            {isDeployed ? <CheckCircle2 className="w-4 h-4 shrink-0" /> : <History className="w-4 h-4 shrink-0" />}
            {isDeployed ? "نسخه در حال اجرا روی سرور — همین کامیت هم‌اکنون دیپلوی شده است" : "این کامیت قبلاً دیپلوی شده و با کامیت‌های بعدی جایگزین شده است"}
          </div>

          <div>
            <p className="text-xs text-theme-muted mb-1">پیام کامیت</p>
            <p className="text-sm text-theme-primary whitespace-pre-wrap leading-relaxed">{commit.message}</p>
          </div>

          <div className="grid grid-cols-2 gap-4">
            <div>
              <p className="text-xs text-theme-muted mb-1">نسخه</p>
              <p className="text-sm font-mono text-theme-primary" dir="ltr">v{commit.version}</p>
            </div>
            <div>
              <p className="text-xs text-theme-muted mb-1">هش کامل</p>
              <p className="text-xs font-mono text-theme-primary break-all" dir="ltr">{commit.hash}</p>
            </div>
            <div>
              <p className="text-xs text-theme-muted mb-1">نویسنده</p>
              <p className="text-sm text-theme-primary">{commit.author}</p>
            </div>
            <div>
              <p className="text-xs text-theme-muted mb-1">تاریخ</p>
              <p className="text-sm text-theme-primary" dir="ltr">{faDate(commit.date)}</p>
            </div>
          </div>
        </div>
      )}
    </Modal>
  );
}

// ── Games Tab (بازی‌ها: ذهن‌گرم‌کن) ───────────────────────────────────
const GAME_OPS = ["+", "-", "×", "÷"] as const;
const GAME_FIELDS: { key: string; label: string; min: number; max: number }[] = [
  { key: "steps", label: "تعداد عملگر در هر سوال", min: 1, max: 4 },
  { key: "operandMin", label: "کوچک‌ترین عدد", min: 1, max: 999 },
  { key: "operandMax", label: "بزرگ‌ترین عدد", min: 1, max: 999 },
  { key: "questionCount", label: "تعداد سوال", min: 1, max: 50 },
  { key: "timeLimitSec", label: "زمان کل (ثانیه)", min: 10, max: 3600 },
  { key: "pointsPerCorrect", label: "امتیاز هر پاسخ درست", min: 0, max: 1000 },
  { key: "wrongPenalty", label: "کسر امتیاز هر پاسخ غلط", min: 0, max: 1000 },
  { key: "timeBonusPerSec", label: "امتیاز هر ثانیه باقی‌مانده", min: 0, max: 100 },
];

function GamesTab() {
  const toast = useToast();
  const [cfg, setCfg] = React.useState<any>(null);
  const [saving, setSaving] = React.useState(false);

  async function load() {
    try {
      const r = await fetch(`${API}/games/settings`, { headers: ah() });
      if (!r.ok) throw new Error();
      setCfg(await r.json());
    } catch { toast.error("خطا در بارگذاری تنظیمات بازی‌ها"); }
  }
  React.useEffect(() => { load(); }, []);

  function setLevel(key: string, patch: any) {
    setCfg((c: any) => ({ ...c, mindwarmup: { ...c.mindwarmup, levels: { ...c.mindwarmup.levels, [key]: { ...c.mindwarmup.levels[key], ...patch } } } }));
  }
  function toggleOp(key: string, op: string) {
    const cur: string[] = cfg.mindwarmup.levels[key].ops;
    const next = cur.includes(op) ? cur.filter(o => o !== op) : [...cur, op];
    if (next.length) setLevel(key, { ops: next });
  }

  async function save() {
    setSaving(true);
    try {
      const r = await fetch(`${API}/games/settings`, { method: "PATCH", headers: ah(), body: JSON.stringify(cfg) });
      if (!r.ok) throw new Error();
      setCfg(await r.json());
      toast.success("تنظیمات بازی‌ها ذخیره شد");
    } catch { toast.error("خطا در ذخیره"); }
    finally { setSaving(false); }
  }

  if (!cfg) return <div className="flex items-center justify-center py-12 text-theme-muted"><RefreshCw className="w-5 h-5 animate-spin" /></div>;

  const levels = Object.keys(cfg.mindwarmup.levels);
  const Toggle = ({ value, onChange, label }: { value: boolean; onChange: (v: boolean) => void; label: string }) => (
    <label className="flex items-center justify-between gap-3 text-sm text-theme-primary cursor-pointer">
      {label}
      <input type="checkbox" checked={value} onChange={e => onChange(e.target.checked)} className="w-4 h-4" />
    </label>
  );

  return (
    <div className="space-y-5">
      <div className="border border-theme rounded-xl p-5 space-y-4">
        <h3 className="text-sm font-semibold text-theme-primary pb-2 border-b border-theme">کلی</h3>
        <Toggle label="فعال بودن بخش بازی‌ها" value={cfg.enabled} onChange={v => setCfg({ ...cfg, enabled: v })} />
        <Toggle label="نمایش یادآور «ذهنت رو گرم کن» در اولین ورود هر روز" value={cfg.dailyPrompt} onChange={v => setCfg({ ...cfg, dailyPrompt: v })} />
        <Toggle label="فعال بودن ذهن‌گرم‌کن" value={cfg.mindwarmup.enabled} onChange={v => setCfg({ ...cfg, mindwarmup: { ...cfg.mindwarmup, enabled: v } })} />
      </div>

      <div className="border border-theme rounded-xl p-5 space-y-4 overflow-x-auto">
        <h3 className="text-sm font-semibold text-theme-primary pb-2 border-b border-theme">ذهن‌گرم‌کن — سطوح</h3>
        <table className="w-full text-sm">
          <thead className="text-theme-muted text-xs">
            <tr>
              <th className="text-right py-2">تنظیم</th>
              {levels.map(k => <th key={k} className="text-right">{cfg.mindwarmup.levels[k].label}</th>)}
            </tr>
          </thead>
          <tbody className="align-top">
            <tr className="border-t border-theme">
              <td className="py-2 text-theme-primary">سطح فعال</td>
              {levels.map(k => (
                <td key={k}><input type="checkbox" checked={cfg.mindwarmup.levels[k].enabled}
                  onChange={e => setLevel(k, { enabled: e.target.checked })} className="w-4 h-4" /></td>
              ))}
            </tr>
            <tr className="border-t border-theme">
              <td className="py-2 text-theme-primary">عملگرها</td>
              {levels.map(k => (
                <td key={k} className="space-y-1">
                  {GAME_OPS.map(op => (
                    <label key={op} className="flex items-center gap-2 text-xs">
                      <input type="checkbox" checked={cfg.mindwarmup.levels[k].ops.includes(op)} onChange={() => toggleOp(k, op)} />
                      <span dir="ltr" className="font-mono">{op}</span>
                    </label>
                  ))}
                </td>
              ))}
            </tr>
            {GAME_FIELDS.map(f => (
              <tr key={f.key} className="border-t border-theme">
                <td className="py-2 text-theme-primary">{f.label}</td>
                {levels.map(k => (
                  <td key={k}>
                    <input type="number" min={f.min} max={f.max} value={cfg.mindwarmup.levels[k][f.key]}
                      onChange={e => setLevel(k, { [f.key]: Number(e.target.value) })}
                      className="input-theme w-20 text-center" dir="ltr" />
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
        <p className="text-xs text-theme-muted">امتیاز نهایی = درست × امتیاز هر پاسخ − غلط × کسر − (ثانیه باقی‌مانده × امتیاز هر ثانیه). اگر زمان تمام شود امتیاز صفر است.</p>
      </div>

      <button onClick={save} disabled={saving} className="flex items-center gap-2 px-6 py-2.5 rounded-xl bg-brand-600 hover:bg-brand-700 text-white font-medium text-sm disabled:opacity-50">
        {saving ? <><RefreshCw className="w-4 h-4 animate-spin" />در حال ذخیره...</> : <><Save className="w-4 h-4" />ذخیره تنظیمات</>}
      </button>
    </div>
  );
}

// ── Main Page ─────────────────────────────────────────────────────────
export default function SettingsPage() {
  React.useEffect(() => { document.title = pageTitle("تنظیمات سامانه"); }, []);
  const [tab, setTab] = React.useState("bale");

  const tabs = [
    { id: "bale",      label: "پیامک OTP",     icon: MessageSquare },
    { id: "security",  label: "امنیت",          icon: Shield },
    { id: "messaging", label: "پیام‌رسانی",     icon: MessageSquare },
    { id: "games",     label: "بازی‌ها",        icon: Gamepad2 },
    { id: "general",   label: "عمومی",          icon: Globe },
    { id: "database",  label: "پایگاه داده",    icon: Database },
    { id: "version",   label: "نسخه",           icon: Tag },
  ];

  return (
    <div className="space-y-6 w-full" dir="rtl">
      <div className="card-theme card-theme-body flex items-center gap-3">
        <div className="bg-gradient-to-r from-purple-500 to-pink-500 p-2 rounded-lg">
          <SlidersHorizontal className="w-5 h-5 text-white" />
        </div>
        <div>
          <h1 className="text-xl font-bold text-theme-primary">تنظیمات سامانه</h1>
          <p className="text-sm text-theme-secondary">پیکربندی عمومی، امنیتی، پیام‌رسانی و OTP</p>
        </div>
      </div>

      <div className="card-theme">
        <div className="flex border-b border-theme overflow-x-auto">
          {tabs.map(t => (
            <button key={t.id} onClick={() => setTab(t.id)}
              className={`flex items-center gap-2 px-5 py-3 text-sm font-medium border-b-2 transition-colors whitespace-nowrap -mb-px ${
                tab === t.id ? "border-brand-500 text-brand-600 dark:text-brand-400" : "border-transparent text-theme-secondary hover:text-theme-primary"}`}>
              <t.icon className="w-4 h-4" />
              {t.label}
            </button>
          ))}
        </div>

        <div className="card-theme-body">
          {tab === "bale"      && <BaleTab />}
          {tab === "security"  && <SecurityTab />}
          {tab === "messaging" && <MessagingTab />}
          {tab === "games" && <GamesTab />}

          {tab === "general" && <GeneralTab />}
          {tab === "version" && <VersionTab />}

          {tab === "database" && (
            <div className="space-y-4">
              <div className="p-4 rounded-lg bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 text-sm text-amber-800 dark:text-amber-200">
                پشتیبان‌گیری از دیتابیس را از سرور با دستور{" "}
                <code className="font-mono bg-amber-100 dark:bg-amber-900 px-1 rounded">./backup.sh</code> انجام دهید.
              </div>
              <button className="btn-theme-secondary flex items-center gap-2 opacity-50 cursor-not-allowed text-sm" disabled>
                بازیابی پشتیبان (غیرفعال)
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
