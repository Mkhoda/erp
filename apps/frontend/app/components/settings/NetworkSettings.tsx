"use client";
import React from "react";
import { AlertTriangle, Loader2, Plus, ShieldCheck, Wifi, X } from "lucide-react";
import { useToast } from "../ui/Toast";
import { useConfirm } from "../ui/ConfirmDialog";
import { latinDigits } from "../../../lib/phone";
import { SettingsBlock, Switch } from "./parts";
import { callApi, fa } from "./api";

type Range = { text: string; count: number; mine: boolean };
type Net = {
  otpOutsideEnabled: boolean; ranges: Range[]; gatewayIps: string[]; yourIp: string; yourIpPrivate: boolean; trusted: boolean; chain: string[];
  withoutPhone: { count: number; names: string[] }; recentIps: { ip: string; count: number; last: string; trusted: boolean }[];
};

// Same rules as the server (common/ip-range.util.ts), so a wrong range is explained before saving.
const toInt = (ip: string) => {
  const m = ip.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (!m) return null;
  const p = m.slice(1).map(Number);
  return p.some(x => x > 255) ? null : p[0] * 2 ** 24 + p[1] * 2 ** 16 + p[2] * 2 ** 8 + p[3];
};
function bounds(text: string): [number, number] | null {
  const c = text.match(/^([\d.]+)\/(\d{1,2})$/);
  if (c) {
    const b = toInt(c[1]);
    if (b == null || +c[2] > 32) return null;
    const size = 2 ** (32 - +c[2]), from = Math.floor(b / size) * size;
    return [from, from + size - 1];
  }
  const [a, b, x] = text.split("-");
  const from = toInt(a);
  if (from == null || x !== undefined) return null;
  if (b === undefined) return [from, from];
  const to = /^\d{1,3}$/.test(b) ? toInt(a.replace(/\d+$/, b)) : toInt(b);
  return to == null || to < from ? null : [from, to];
}
const PRIVATE = ["10.0.0.0/8", "172.16.0.0/12", "192.168.0.0/16"].map(t => bounds(t)!);
const isPrivate = ([a, b]: [number, number]) => PRIVATE.some(([x, y]) => a >= x && b <= y);

/** «شبکه و ورود»: password alone inside the organisation's ranges; outside them a Bale code too. */
export default function NetworkSettings() {
  const toast = useToast();
  const { confirm, Dialog } = useConfirm();
  const [net, setNet] = React.useState<Net | null>(null);
  const [ranges, setRanges] = React.useState<Range[]>([]);
  const [gateways, setGateways] = React.useState<string[]>([]);
  const [otp, setOtp] = React.useState(false);
  const [busy, setBusy] = React.useState(false);

  const fill = (n: Net) => { setNet(n); setRanges(n.ranges); setGateways(n.gatewayIps); setOtp(n.otpOutsideEnabled); };
  React.useEffect(() => { callApi<Net>("/auth-settings/network").then(fill).catch(e => toast.error(e.message)); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, []);
  if (!net) return <div className="flex justify-center py-16"><Loader2 className="w-6 h-6 animate-spin text-brand-500" /></div>;

  const me = toInt(net.yourIp);
  const covers = (list: Range[]) => me != null && list.some(r => { const b = bounds(r.text); return !!b && me >= b[0] && me <= b[1]; });
  // Every sign-in arriving from one address means a gateway hides the real ones, so inside and outside look the same.
  const only = net.recentIps.length === 1 && net.recentIps[0].count >= 20 ? net.recentIps[0] : null;
  const dirty = otp !== net.otpOutsideEnabled || JSON.stringify(ranges.map(r => r.text)) !== JSON.stringify(net.ranges.map(r => r.text)) || JSON.stringify(gateways) !== JSON.stringify(net.gatewayIps);

  function parse(raw: string): Range | string {
    const text = latinDigits(raw).replace(/\s+/g, "");
    const b = bounds(text);
    if (!b) return "رنج را به یکی از شکل‌های نمونه بنویسید";
    if (!isPrivate(b)) return "فقط آی‌پی‌های شبکه داخلی مجازند (۱۰، ۱۷۲.۱۶ تا ۱۷۲.۳۱ و ۱۹۲.۱۶۸)";
    return { text, count: b[1] - b[0] + 1, mine: me != null && me >= b[0] && me <= b[1] };
  }
  function removeRange(r: Range) {
    const rest = ranges.filter(x => x.text !== r.text);
    if (net!.trusted && !covers(rest)) return toast.error("شما الان از همین شبکه وصل هستید؛ این رنج را نمی‌توان حذف کرد");
    setRanges(rest);
  }
  async function save() {
    if (otp && !net!.otpOutsideEnabled) {
      const ok = await confirm("روشن کردن کد تأیید", `از این به بعد هر کسی بیرون از این رنج‌ها، بعد از رمز عبور باید کد بله را هم وارد کند.${net!.withoutPhone.count ? ` ${fa(net!.withoutPhone.count)} کاربر شماره موبایل ندارند و از بیرون نمی‌توانند وارد شوند.` : ""} کسانی که الان وارد هستند خارج نمی‌شوند.`, "warning");
      if (!ok) return;
    }
    setBusy(true);
    try { fill(await callApi<Net>("/auth-settings/network", "PATCH", { otpOutsideEnabled: otp, ranges: ranges.map(r => r.text), gatewayIps: gateways })); toast.success("تنظیمات شبکه ذخیره شد"); }
    catch (e: any) { toast.error(e.message); } finally { setBusy(false); }
  }

  return (
    <div>
      {Dialog}
      {only && (
        <div role="alert" className="flex items-start gap-3 mb-6 rounded-2xl border border-amber-500/40 bg-amber-500/10 px-4 py-3 text-sm leading-7 text-amber-800 dark:text-amber-300">
          <AlertTriangle className="w-5 h-5 mt-1 shrink-0" />
          <div>
            <p className="font-semibold">سامانه داخل و بیرون سازمان را از هم تشخیص نمی‌دهد</p>
            <p>
              هر {fa(only.count)} ورود دو هفته اخیر با آی‌پی <Code>{only.ip}</Code> دیده شده است؛ این آدرس درگاه است، نه کاربر.{" "}
              {only.trusted ? "چون در رنج‌های داخلی است، از کسی کد بله خواسته نمی‌شود، حتی از بیرون." : "برای همین از همه کد بله خواسته می‌شود، حتی داخل سازمان."}{" "}
              درگاه باید آی‌پی واقعی کاربر را در هدر <Code>X-Forwarded-For</Code> بفرستد.
            </p>
          </div>
        </div>
      )}
      <SettingsBlock title="آی‌پی شما" hint="اگر داخل سازمان هستید باید آی‌پی همین دستگاه را ببینید. اگر از بیرون وصل هستید باید آی‌پی اینترنتی خودتان را ببینید، نه یک آی‌پی داخلی.">
        <div className="flex flex-wrap items-center gap-3">
          <span className={`flex items-center justify-center w-11 h-11 rounded-2xl ${net.trusted ? "bg-brand-500/15 text-brand-700 dark:text-brand-400" : "bg-amber-500/15 text-amber-700 dark:text-amber-400"}`}><Wifi className="w-5 h-5" /></span>
          <div>
            <div dir="ltr" className="text-right text-lg font-semibold text-theme-primary tabular-nums">{net.yourIp || "ناشناخته"}</div>
            <div className="text-xs text-theme-muted">{net.trusted ? "داخل شبکه سازمان؛ ورود فقط با رمز عبور" : "بیرون از رنج‌ها؛ ورود با رمز عبور و کد بله"}</div>
          </div>
        </div>
      </SettingsBlock>

      <SettingsBlock title="رنج‌های داخلی" hint="از این رنج‌ها فقط با رمز عبور وارد می‌شوند.">
        <RangeList items={ranges} onRemove={removeRange} />
        <AddRange placeholder="192.168.10.0/24" onAdd={raw => {
          const r = parse(raw);
          if (typeof r === "string") return r;
          if (ranges.some(x => x.text === r.text)) return "این رنج از قبل هست";
          setRanges([...ranges, r]);
          return null;
        }} />
        <div className="mt-3 text-xs leading-7 text-theme-muted">
          نمونه: ساب‌نت <Code>192.168.10.0/24</Code>، بازه <Code>172.17.100.20-172.17.100.200</Code> یا کوتاه <Code>172.17.100.20-200</Code>، یا یک آی‌پی تنها.
        </div>
      </SettingsBlock>

      <SettingsBlock title="ورود از بیرون">
        <Switch checked={otp} onChange={setOtp} label="بیرون از رنج‌ها کد بله هم لازم باشد"
          hint="بعد از رمز عبور درست، یک کد ۶ رقمی به بله کاربر فرستاده می‌شود و بدون آن وارد نمی‌شود." />
        {net.withoutPhone.count > 0 && (
          <div className="flex items-start gap-2 mt-4 rounded-xl border border-amber-500/40 bg-amber-500/10 px-4 py-3 text-xs leading-6 text-amber-800 dark:text-amber-300">
            <AlertTriangle className="w-4 h-4 mt-1 shrink-0" />
            <span>{fa(net.withoutPhone.count)} کاربر فعال شماره موبایل ندارند و با روشن شدن این گزینه از بیرون نمی‌توانند وارد شوند: {net.withoutPhone.names.slice(0, 6).join("، ")}{net.withoutPhone.count > 6 ? " و دیگران" : ""}.</span>
          </div>
        )}
      </SettingsBlock>

      <SettingsBlock title="آدرس درگاه" hint="اگر سامانه پشت یک درگاه (گیت‌وی یا پروکسی) است، آی‌پی داخلی آن را اینجا بنویسید. ورودی که فقط آی‌پی درگاه از آن دیده شود، بیرونی حساب می‌شود.">
        <RangeList items={gateways.map(text => ({ text, count: 1, mine: false }))} onRemove={r => setGateways(gateways.filter(x => x !== r.text))} empty="درگاهی ثبت نشده است" hideCount />
        <AddRange placeholder="172.17.100.1" onAdd={raw => {
          const r = parse(raw);
          if (typeof r === "string") return r;
          if (gateways.includes(r.text)) return "این آدرس از قبل هست";
          setGateways([...gateways, r.text]);
          return null;
        }} />
        {net.chain.length > 0 && <p className="mt-3 text-xs leading-7 text-theme-muted">مسیر همین درخواست شما: <Code>{net.chain.join("  →  ")}</Code></p>}
      </SettingsBlock>

      {net.recentIps.length > 0 && (
        <SettingsBlock title="ورودهای دو هفته اخیر" hint="پیش از روشن کردن کد، نگاه کنید کارکنان داخل سازمان با چه آی‌پی‌هایی دیده می‌شوند. اگر همه یک آی‌پی دارند، آن آی‌پی درگاه است.">
          <ul className="grid sm:grid-cols-2 gap-x-8">
            {net.recentIps.map(r => (
              <li key={r.ip} className="flex items-center gap-2 py-2 border-b border-theme text-sm">
                <span dir="ltr" className="text-theme-primary tabular-nums truncate">{r.ip}</span>
                <span className={`badge ${r.trusted ? "badge-success" : "badge-warning"}`}>{r.trusted ? "داخلی" : "بیرونی"}</span>
                <span className="mr-auto text-xs text-theme-muted shrink-0">{fa(r.count)} ورود</span>
              </li>
            ))}
          </ul>
        </SettingsBlock>
      )}

      <div className="flex items-center gap-3 pt-6">
        <button type="button" onClick={save} disabled={busy || !dirty} className="btn-theme-primary text-sm disabled:opacity-50"><ShieldCheck className="w-4 h-4 ml-1.5" />{busy ? "در حال ذخیره..." : "ذخیره تنظیمات شبکه"}</button>
        {dirty && <span className="text-xs text-theme-muted">تغییرات هنوز ذخیره نشده‌اند</span>}
      </div>
    </div>
  );
}

const Code = ({ children }: { children: React.ReactNode }) => <bdi dir="ltr" className="px-1.5 py-0.5 rounded-md bg-slate-500/10 text-theme-secondary tabular-nums">{children}</bdi>;

function RangeList({ items, onRemove, empty = "رنجی ثبت نشده است", hideCount }: { items: Range[]; onRemove: (r: Range) => void; empty?: string; hideCount?: boolean }) {
  if (!items.length) return <p className="text-sm text-theme-muted">{empty}</p>;
  return (
    <ul className="flex flex-wrap gap-2">
      {items.map(r => (
        <li key={r.text} className={`flex items-center gap-2 h-10 pr-4 pl-1.5 rounded-full border ${r.mine ? "border-brand-500 bg-brand-500/10" : "border-theme bg-theme-card"}`}>
          <span dir="ltr" className="text-sm text-theme-primary tabular-nums">{r.text}</span>
          {!hideCount && <span className="text-xs text-theme-muted">{fa(r.count)} آی‌پی</span>}
          {r.mine && <span className="badge badge-success">شبکه شما</span>}
          <button type="button" onClick={() => onRemove(r)} aria-label={`حذف ${r.text}`} className="flex items-center justify-center w-7 h-7 rounded-full text-theme-muted hover:bg-red-500/10 hover:text-red-600"><X className="w-4 h-4" /></button>
        </li>
      ))}
    </ul>
  );
}

function AddRange({ placeholder, onAdd }: { placeholder: string; onAdd: (raw: string) => string | null }) {
  const [value, setValue] = React.useState("");
  const [error, setError] = React.useState<string | null>(null);
  const add = (e: React.FormEvent) => { e.preventDefault(); if (!value.trim()) return; const err = onAdd(value); setError(err); if (!err) setValue(""); };
  return (
    <form onSubmit={add} className="mt-4">
      <div className="flex gap-2 max-w-md">
        <input dir="ltr" value={value} onChange={e => { setValue(e.target.value); setError(null); }} placeholder={placeholder} aria-label="رنج تازه" aria-invalid={!!error} className="input-theme text-sm flex-1" />
        <button type="submit" className="btn-theme-secondary text-sm shrink-0"><Plus className="w-4 h-4 ml-1" />افزودن</button>
      </div>
      {error && <p role="alert" className="mt-1.5 text-xs text-red-600">{error}</p>}
    </form>
  );
}
