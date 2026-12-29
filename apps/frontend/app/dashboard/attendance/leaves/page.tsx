"use client";
import React from "react";
import { CalendarRange, Loader2, Paperclip } from "lucide-react";
import SearchSelect from "../../../components/ui/SearchSelect";
const API = process.env.NEXT_PUBLIC_API_URL || "/api";

function currentJalali() {
  const p = new Intl.DateTimeFormat("en-US-u-ca-persian-nu-latn", { year: "numeric", timeZone: "Asia/Tehran" }).formatToParts(new Date());
  return { jYear: +(p.find((x) => x.type === "year")?.value || 0) };
}
const toFa = (s: string) => s.replace(/[0-9]/g, (d) => "۰۱۲۳۴۵۶۷۸۹"[+d]);
const faNum = (n: number) => toFa(String(Math.round((n ?? 0) * 100) / 100));
const fmtMin = (m: number) => toFa(`${Math.floor(Math.abs(m || 0) / 60)}:${String(Math.abs(m || 0) % 60).padStart(2, "0")}`);
const jStr = (j: { jYear: number; jMonth: number; jDay: number }) =>
  toFa(`${j.jYear}/${String(j.jMonth).padStart(2, "0")}/${String(j.jDay).padStart(2, "0")}`);
const attachmentUrl = (raw: string) => raw.startsWith("http") ? raw : `${typeof window !== "undefined" ? window.location.origin : ""}${raw}`;
const SRC_FA: Record<string, string> = { REQUEST: "ضمیمه درخواست", OVERRIDE: "ثبت توسط مدیر", SELF: "بارگذاری توسط کارمند" };
const STATUS_FA: Record<string, string> = { LEAVE: "مرخصی", SICK_LEAVE: "استعلاجی" };

/** Admin: one person's leave year — balances, every leave/sick day, and the documents on file. Read-only. */
export default function LeavesPage() {
  const [users, setUsers] = React.useState<any[]>([]);
  const [userId, setUserId] = React.useState("");
  const [jYear, setJYear] = React.useState(() => currentJalali().jYear);
  const [ledger, setLedger] = React.useState<any>(null);
  const [loading, setLoading] = React.useState(false);
  const [error, setError] = React.useState("");
  const token = typeof window !== "undefined" ? localStorage.getItem("token") || "" : "";
  const h = { Authorization: `Bearer ${token}` };

  React.useEffect(() => {
    fetch(`${API}/attendance/leaves/users`, { headers: h })
      .then((r) => (r.ok ? r.json() : []))
      .then((list) => setUsers(Array.isArray(list) ? list : []))
      .catch(() => setUsers([]));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  React.useEffect(() => {
    if (!userId) { setLedger(null); return; }
    setLoading(true); setError("");
    fetch(`${API}/attendance/leaves/ledger?userId=${encodeURIComponent(userId)}&jYear=${jYear}`, { headers: h })
      .then(async (r) => {
        if (!r.ok) { const e = await r.json().catch(() => ({})); throw new Error(e.message || "خطا در دریافت اطلاعات"); }
        return r.json();
      })
      .then((d) => setLedger(d))
      .catch((e: any) => { setLedger(null); setError(e.message || "خطا"); })
      .finally(() => setLoading(false));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [userId, jYear]);

  const personOptions = users.map((u) => ({ id: u.id, fullName: `${u.firstName ?? ""} ${u.lastName ?? ""}`.trim() || u.id }));
  const years = [0, 1, 2, -1].map((d) => currentJalali().jYear + d).sort((a, b) => b - a);
  const b = ledger?.balance;

  return (
    <div dir="rtl" className="p-4 md:p-6 space-y-4 text-theme-primary">
      <div className="flex flex-wrap items-center gap-3 justify-between">
        <h1 className="flex items-center gap-2 text-lg font-bold"><CalendarRange className="w-5 h-5 text-brand-500" /> مرخصی‌های کاربران</h1>
        <div className="flex flex-wrap items-center gap-2">
          <div className="w-72"><SearchSelect options={personOptions} value={userId} onChange={setUserId} displayKey="fullName" searchKey="fullName" placeholder="انتخاب کاربر" /></div>
          <select value={jYear} onChange={(e) => setJYear(+e.target.value)} className="input-theme text-sm">
            {years.map((y) => <option key={y} value={y}>{toFa(String(y))}</option>)}
          </select>
        </div>
      </div>

      {!userId && <p className="text-sm text-theme-muted">یک کاربر را انتخاب کنید تا مرخصی‌های سال او نمایش داده شود.</p>}
      {loading && <div className="flex items-center gap-2 text-sm text-theme-muted"><Loader2 className="w-4 h-4 animate-spin" /> در حال بارگذاری...</div>}
      {error && <div className="text-sm text-red-600">{error}</div>}

      {ledger && b && (
        <>
          <div className="grid grid-cols-2 md:grid-cols-4 gap-2 text-xs">
            {[
              { lbl: "مرخصی استحقاقی سال", val: `${faNum(b.entitlement)} روز`, cls: "text-blue-600" },
              { lbl: "مصرف مرخصی", val: `${faNum(b.usedDays)} روز`, cls: "text-orange-600" },
              { lbl: "مانده مرخصی", val: `${faNum(b.remainingDays)} روز`, cls: "text-blue-700 font-bold" },
              { lbl: "غیبت (کسر از مرخصی)", val: `${faNum(b.absentDays)} روز`, cls: "text-red-600" },
              { lbl: "مرخصی روزانه", val: `${faNum(b.fullDays)} روز`, cls: "text-blue-600" },
              { lbl: "مرخصی ساعتی", val: fmtMin(b.hourlyLeaveMinutes), cls: "text-blue-600" },
              { lbl: "کسر تاخیر/تعجیل", val: fmtMin(b.tardyMinutes), cls: "text-amber-600" },
              { lbl: "ماموریت / دورکاری", val: `${faNum(b.mission)} / ${faNum(b.remote)}`, cls: "text-violet-600" },
              { lbl: "استعلاجی سال", val: `${faNum(b.sickEntitlement)} روز`, cls: "text-rose-600" },
              { lbl: "مصرف استعلاجی", val: `${faNum(b.sickUsedDays)} روز`, cls: "text-orange-600" },
              { lbl: "مانده استعلاجی", val: `${faNum(b.sickRemainingDays)} روز`, cls: "text-rose-700 font-bold" },
              { lbl: "استعلاجی روزانه / ساعتی", val: `${faNum(b.sickFullDays)} / ${fmtMin(b.sickHourlyMinutes)}`, cls: "text-rose-600" },
            ].map((it) => (
              <div key={it.lbl} className="border border-theme rounded-lg bg-theme-card px-3 py-2">
                <div className="text-theme-muted">{it.lbl}</div>
                <div className={`mt-0.5 font-semibold ${it.cls}`}>{it.val}</div>
              </div>
            ))}
          </div>

          <div className="border border-theme rounded-xl overflow-hidden bg-theme-card">
            <div className="px-4 py-2.5 bg-theme-secondary border-b border-theme text-sm font-semibold">
              روزهای مرخصی و استعلاجی ({faNum(ledger.days.length)} روز)
            </div>
            {ledger.days.length === 0 ? (
              <p className="p-4 text-sm text-theme-muted text-center">روز مرخصی یا استعلاجی در این سال ثبت نشده است</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead className="bg-theme-secondary text-theme-muted text-xs">
                    <tr>
                      <th className="px-3 py-2 text-right font-medium">تاریخ</th>
                      <th className="px-3 py-2 text-right font-medium">نوع</th>
                      <th className="px-3 py-2 text-right font-medium">مدت</th>
                      <th className="px-3 py-2 text-right font-medium">وضعیت</th>
                      <th className="px-3 py-2 text-right font-medium">برگه / مدرک</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-theme">
                    {ledger.days.map((d: any) => (
                      <tr key={d.date} className="align-top">
                        <td className="px-3 py-2 whitespace-nowrap">{jStr(d.jalali)}</td>
                        <td className="px-3 py-2 whitespace-nowrap">
                          <span className={`text-xs px-1.5 py-0.5 rounded ${d.kind === "SICK" ? "bg-rose-500/10 text-rose-600" : "bg-brand-500/10 text-brand-600"}`}>
                            {d.kind === "SICK" ? "استعلاجی" : "مرخصی"} {d.fullDay ? "روزانه" : "ساعتی"}
                          </span>
                        </td>
                        <td className="px-3 py-2 whitespace-nowrap">{fmtMin(d.minutes)}</td>
                        <td className="px-3 py-2 whitespace-nowrap text-xs text-theme-muted">
                          {STATUS_FA[d.status] ?? d.status}{d.autoConverted ? " · تبدیل خودکار" : ""}
                        </td>
                        <td className="px-3 py-2">
                          {d.attachments.length === 0 ? (
                            <span className="text-xs text-amber-600 flex items-center gap-1"><Paperclip className="w-3.5 h-3.5" /> بدون برگه</span>
                          ) : (
                            <div className="flex flex-wrap gap-2">
                              {d.attachments.map((a: any) => (
                                <a key={a.url} href={attachmentUrl(a.url)} target="_blank" rel="noopener noreferrer" className="flex flex-col items-center gap-0.5">
                                  <img src={attachmentUrl(a.url)} alt="برگه" className="h-14 w-14 object-cover rounded border border-theme hover:opacity-80" />
                                  <span className="text-[10px] text-theme-muted">{SRC_FA[a.source]}{a.status === "PENDING" ? " · در انتظار" : ""}</span>
                                </a>
                              ))}
                            </div>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
}
