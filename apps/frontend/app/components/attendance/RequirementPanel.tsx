"use client";
import React from "react";

const toFa = (s: string) => s.replace(/[0-9]/g, (d) => "۰۱۲۳۴۵۶۷۸۹"[+d]);
const fmtMin = (m: number) => toFa(`${Math.floor((m || 0) / 60)}:${String((m || 0) % 60).padStart(2, "0")}`);
const faNum = (n: number) => (n ?? 0).toLocaleString("fa-IR");

type Props = {
  summary: {
    requiredDays?: number; requiredMinutes?: number; shortfallMinutes?: number;
    shortfallLeaveMinutes?: number; unresolvedDays?: number;
  };
  /** Opens the day-by-day breakdown of the shortfall. */
  onShortfallClick?: () => void;
};

/** حضور لازم در برابر کارکرد: required presence on the counted days, what was worked of it, and what is missing. */
export default function RequirementPanel({ summary, onShortfallClick }: Props) {
  const required = summary.requiredMinutes || 0;
  const unresolved = summary.unresolvedDays || 0;
  if (!required && !unresolved) return null; // hourly staff, or nothing counted yet
  const short = summary.shortfallMinutes || 0;
  const byLeave = summary.shortfallLeaveMinutes || 0;
  const done = required - short;
  const pct = required ? Math.round((done / required) * 100) : 0;
  const items = [
    { label: `حضور لازم (${faNum(summary.requiredDays || 0)} روز)`, value: fmtMin(required), cls: "text-theme-primary" },
    { label: "کارکرد موظفی", value: fmtMin(done), cls: "text-emerald-600" },
    { label: "کسر از حضور لازم", value: fmtMin(short), cls: short ? "text-red-600" : "text-emerald-600", onClick: short ? onShortfallClick : undefined },
    { label: "جبران‌شده با مرخصی", value: fmtMin(byLeave), cls: "text-blue-600" },
    { label: "کسری باقی‌مانده", value: fmtMin(short - byLeave), cls: short - byLeave ? "text-orange-600" : "text-emerald-600" },
  ];
  return (
    <div className="bg-theme-card border border-theme rounded-xl p-4 space-y-3">
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-sm font-semibold text-theme-primary">کارکرد در برابر حضور لازم</h2>
        <span className="text-xs text-theme-muted">{faNum(pct)}٪ حضور لازم انجام شده</span>
      </div>
      <div className="h-2 rounded-full bg-theme-secondary overflow-hidden flex">
        <div className="h-full bg-emerald-500" style={{ width: `${pct}%` }} />
        <div className="h-full bg-blue-400" style={{ width: `${required ? (byLeave / required) * 100 : 0}%` }} />
      </div>
      <div className="grid grid-cols-2 md:grid-cols-5 gap-2">
        {items.map((i) => {
          const body = (
            <>
              <div className={`text-lg font-bold ${i.cls}`} dir="ltr">{i.value}</div>
              <div className="text-[11px] text-theme-muted">{i.label}</div>
            </>
          );
          return i.onClick
            ? <button key={i.label} type="button" onClick={i.onClick} title="مشاهده روز به روز" className="rounded-lg bg-theme-secondary/50 hover:bg-theme-hover p-2 text-center">{body}</button>
            : <div key={i.label} className="rounded-lg bg-theme-secondary/50 p-2 text-center">{body}</div>;
        })}
      </div>
      <p className="text-[11px] text-theme-muted leading-5">
        روزهای کاری گذشته حساب می‌شوند، از جمله غیبتی که سامانه به مرخصی تبدیل کرده است. مرخصی روزانه‌ی تاییدشده، استعلاجی، ماموریت، دورکاری، تعطیلات و روز جاری حساب نمی‌شوند. اضافه‌کار، کسری روزهای دیگر را جبران نمی‌کند.
        {unresolved > 0 && <span className="text-orange-600"> {faNum(unresolved)} روز «ناقص» تا تعیین وضعیت حساب نشده است.</span>}
      </p>
    </div>
  );
}
