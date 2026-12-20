"use client";
import React from "react";
import Link from "next/link";
import { motion } from "framer-motion";
import { pageTitle } from "../../lib/branding";
import TicketInboxCard from "../components/tickets/TicketInboxCard";
import Modal from "../components/ui/Modal";
import { readError } from "../../lib/http";
import {
  ArrowLeft, Boxes, Users, Handshake, Building, BarChart3, Plus, Activity, ArrowUpRight,
  Loader2, Check, Trash2, ChevronLeft, ChevronRight, CalendarDays, Fingerprint, Bell, Ticket,
  ListTodo, PieChart, Trophy,
} from "lucide-react";

const API = process.env.NEXT_PUBLIC_API_URL || "/api";

// ── Helpers ────────────────────────────────────────────────────────────────
const toFa   = (s: string) => s.replace(/[0-9]/g, d => "۰۱۲۳۴۵۶۷۸۹"[+d]);
const faNum  = (n: number) => (n ?? 0).toLocaleString("fa-IR");

function splitDaysHours(days: number): { d: number; h: number } {
  const d = Math.floor(days);
  const h = Math.round((days - d) * 8);
  return { d, h };
}
const fmtMin = (m: number) => { const h = Math.floor(Math.abs(m||0)/60); const mm = Math.abs(m||0)%60; return toFa(`${h}:${String(mm).padStart(2,"0")}`); };

// ── Jalali calendar algorithm (jdf, no dependency) ────────────────────────
function toJalali(gy0: number, gm: number, gd: number) {
  const gdm = [0,31,59,90,120,151,181,212,243,273,304,334];
  let jy: number, gy: number;
  if (gy0 > 1600) { jy = 979; gy = gy0 - 1600; } else { jy = 0; gy = gy0 - 621; }
  const gy2 = gm > 2 ? gy + 1 : gy;
  let days = 365*gy + Math.floor((gy2+3)/4) - Math.floor((gy2+99)/100) + Math.floor((gy2+399)/400) - 80 + gd + gdm[gm-1];
  jy += 33 * Math.floor(days/12053); days %= 12053;
  jy += 4 * Math.floor(days/1461); days %= 1461;
  if (days > 365) { jy += Math.floor((days-1)/365); days = (days-1)%365; }
  const jm = days < 186 ? 1+Math.floor(days/31) : 7+Math.floor((days-186)/30);
  const jd = 1 + (days < 186 ? days%31 : (days-186)%30);
  return { jy, jm, jd };
}
function jalaliMonthLen(jy: number, jm: number) { return jm<=6?31:jm<=11?30:jy%4===3?30:29; }
function jalaliToGregorian(jy0: number, jm: number, jd: number) {
  let gy: number, jy: number;
  if (jy0 > 979) { gy = 1600; jy = jy0 - 979; } else { gy = 621; jy = jy0; }
  let days = 365*jy + Math.floor(jy/33)*8 + Math.floor(((jy%33)+3)/4) + 78 + jd + (jm<7?(jm-1)*31:(jm-7)*30+186);
  gy += 400*Math.floor(days/146097); days %= 146097;
  if (days > 36524) { gy += 100*Math.floor(--days/36524); days %= 36524; if (days >= 365) days++; }
  gy += 4*Math.floor(days/1461); days %= 1461;
  if (days > 365) { gy += Math.floor((days-1)/365); days = (days-1)%365; }
  let gd = days+1;
  const sal = [0,31,(gy%4===0&&gy%100!==0)||gy%400===0?29:28,31,30,31,30,31,31,30,31,30,31];
  let gm = 1; for(; gm<=12; gm++) { if (gd <= sal[gm]) break; gd -= sal[gm]; }
  return new Date(gy, gm-1, gd);
}
function jalaliFirstWeekday(jy: number, jm: number) {
  const g = jalaliToGregorian(jy, jm, 1);
  return (g.getDay() + 1) % 7;
}
const J_MONTH_NAMES = ["فروردین","اردیبهشت","خرداد","تیر","مرداد","شهریور","مهر","آبان","آذر","دی","بهمن","اسفند"];
const J_DAYS = ["ش","ی","د","س","چ","پ","ج"];

function todayJalaliStr() {
  const t = new Date();
  const { jy, jm, jd } = toJalali(t.getFullYear(), t.getMonth()+1, t.getDate());
  const dow = t.toLocaleDateString("fa-IR", { weekday: "long" });
  return `${dow}، ${toFa(String(jd))} ${J_MONTH_NAMES[jm-1]} ${toFa(String(jy))}`;
}
function currentJYear(): number {
  const t = new Date();
  return toJalali(t.getFullYear(), t.getMonth()+1, t.getDate()).jy;
}

// ── Todo Widget ──────────────────────────────────────────────────────────
type Todo = { id: string; title: string; done: boolean };

function TodoWidget({ token }: { token: string }) {
  const h = { Authorization: `Bearer ${token}` };
  const [todos, setTodos] = React.useState<Todo[]>([]);
  const [input, setInput] = React.useState("");
  const [adding, setAdding] = React.useState(false);

  React.useEffect(() => {
    fetch(`${API}/todos`, { headers: h }).then(r => r.ok ? r.json() : []).then(setTodos).catch(() => {});
  }, []);

  const add = async () => {
    const title = input.trim();
    if (!title || adding) return;
    setAdding(true);
    try {
      const res = await fetch(`${API}/todos`, { method: "POST", headers: { ...h, "Content-Type": "application/json" }, body: JSON.stringify({ title }) });
      if (res.ok) { const t = await res.json(); setTodos(prev => [...prev, t]); setInput(""); }
    } finally { setAdding(false); }
  };

  const toggle = async (id: string) => {
    const res = await fetch(`${API}/todos/${id}/toggle`, { method: "PATCH", headers: h });
    if (res.ok) { const t = await res.json(); setTodos(prev => prev.map(x => x.id === id ? { ...x, ...t } : x)); }
  };

  const remove = async (id: string) => {
    await fetch(`${API}/todos/${id}`, { method: "DELETE", headers: h });
    setTodos(prev => prev.filter(x => x.id !== id));
  };

  const done = todos.filter(t => t.done).length;
  const total = todos.length;

  return (
    <div className="p-4 card-theme" dir="rtl">
      <div className="flex items-center justify-between mb-3">
        <h3 className="font-bold text-theme-muted text-xs uppercase tracking-wider flex items-center gap-1.5">
          <Activity className="w-3.5 h-3.5" /> یادداشت‌های من
        </h3>
        {total > 0 && (
          <span className="text-[10px] text-theme-muted">{toFa(String(done))}/{toFa(String(total))}</span>
        )}
      </div>

      {/* Progress bar */}
      {total > 0 && (
        <div className="h-1 bg-theme-secondary rounded-full mb-3 overflow-hidden">
          <div className="h-full bg-emerald-500 rounded-full transition-all" style={{ width: `${(done/total)*100}%` }} />
        </div>
      )}

      <div className="flex gap-1.5 mb-3">
        <input
          value={input}
          onChange={e => setInput(e.target.value)}
          onKeyDown={e => e.key === "Enter" && add()}
          placeholder="اضافه کردن وظیفه..."
          className="flex-1 bg-theme-secondary border border-theme rounded-lg px-2.5 py-1.5 text-xs text-theme-primary placeholder:text-theme-muted outline-none focus:border-blue-500 transition-colors"
        />
        <button onClick={add} disabled={!input.trim() || adding}
          className="flex items-center justify-center w-7 h-7 rounded-lg bg-blue-600 text-white hover:bg-blue-700 disabled:opacity-40 transition-colors shrink-0">
          {adding ? <Loader2 className="w-3 h-3 animate-spin" /> : <Plus className="w-3 h-3" />}
        </button>
      </div>

      {todos.length === 0 ? (
        <p className="text-center text-theme-muted text-xs py-3">هیچ وظیفه‌ای ندارید</p>
      ) : (
        <div className="space-y-1.5 max-h-44 overflow-y-auto">
          {todos.map(t => (
            <div key={t.id} className={`flex items-center gap-2 group rounded-lg px-1.5 py-1 transition-colors ${t.done ? "bg-emerald-500/5" : "hover:bg-theme-hover"}`}>
              <button onClick={() => toggle(t.id)}
                className={`flex items-center justify-center w-4 h-4 rounded border shrink-0 transition-all ${t.done ? "bg-emerald-500 border-emerald-500 text-white" : "border-theme hover:border-blue-400"}`}>
                {t.done && <Check className="w-2.5 h-2.5" />}
              </button>
              <span className={`flex-1 text-xs leading-snug transition-all ${t.done ? "line-through text-theme-primary opacity-50" : "text-theme-secondary"}`}>
                {t.title}
              </span>
              <button onClick={() => remove(t.id)} className="opacity-0 group-hover:opacity-100 text-theme-muted hover:text-red-500 transition-all shrink-0">
                <Trash2 className="w-3 h-3" />
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

// ── Leave Balance Card ────────────────────────────────────────────────────
function LeaveCard({ leave }: { leave: any }) {
  const used = leave.usedDays || 0;
  const total = leave.entitlement || 30;
  const remaining = leave.remainingDays || 0;
  const usedPct = Math.min(100, (used / total) * 100);

  return (
    <div className="card-theme p-4" dir="rtl">
      <div className="flex items-center justify-between mb-3">
        <div className="flex items-center gap-2">
          <div className="w-8 h-8 rounded-lg bg-blue-500/15 flex items-center justify-center">
            <CalendarDays className="w-4 h-4 text-blue-500" />
          </div>
          <span className="font-semibold text-theme-primary text-sm">مرخصی سال {toFa(String(leave.jYear))}</span>
        </div>
        <Link href="/dashboard/attendance/my" className="text-blue-500 text-xs hover:underline flex items-center gap-0.5">
          جزئیات <ArrowLeft className="w-3 h-3" />
        </Link>
      </div>

      {/* Balance display */}
      {(() => {
        const { d, h } = splitDaysHours(remaining);
        return (
          <div className="flex items-end justify-between mb-2">
            <div className="flex items-baseline gap-1 flex-wrap">
              <span className="text-2xl font-bold text-blue-600">{faNum(d)}</span>
              <span className="text-theme-muted text-sm">روز</span>
              {h > 0 && (
                <>
                  <span className="text-theme-muted text-xs">و</span>
                  <span className="text-base font-semibold text-blue-500">{faNum(h)}</span>
                  <span className="text-theme-muted text-xs">ساعت</span>
                </>
              )}
              <span className="text-theme-muted text-sm">مانده</span>
            </div>
            <span className="text-xs text-theme-muted shrink-0">از {faNum(total)} روز</span>
          </div>
        );
      })()}

      {/* Progress bar: remaining = blue, consumed = segmented */}
      <div className="h-2.5 bg-theme-secondary rounded-full overflow-hidden mb-3 flex gap-px">
        {/* Leaves taken */}
        {leave.fullDays > 0 && (
          <div className="h-full bg-blue-400 rounded-r-full" style={{ width: `${(leave.fullDays/total)*100}%` }} title="مرخصی روزانه" />
        )}
        {/* Absences */}
        {(leave.absentDays||0) > 0 && (
          <div className="h-full bg-red-400" style={{ width: `${((leave.absentDays||0)/total)*100}%` }} title="غیبت" />
        )}
        {/* Tardy */}
        {leave.tardyMinutes > 0 && (
          <div className="h-full bg-amber-400" style={{ width: `${Math.max(1,(leave.tardyMinutes/(leave.dailyReq||500))/total*100)}%` }} title="تاخیر/تعجیل" />
        )}
        {/* Remaining */}
        <div className="h-full bg-emerald-400 flex-1 rounded-l-full" />
      </div>

      {/* Legend row */}
      <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs">
        <span className="flex items-center gap-1"><span className="w-2 h-2 rounded-sm bg-blue-400 shrink-0" />مرخصی: <b className="text-blue-600">{faNum(leave.fullDays)} روز</b></span>
        {(leave.absentDays||0) > 0 && <span className="flex items-center gap-1"><span className="w-2 h-2 rounded-sm bg-red-400 shrink-0" />غیبت: <b className="text-red-600">{faNum(leave.absentDays)} روز</b></span>}
        {leave.tardyMinutes > 0 && <span className="flex items-center gap-1"><span className="w-2 h-2 rounded-sm bg-amber-400 shrink-0" />کسر تاخیر: <b className="text-amber-600">{fmtMin(leave.tardyMinutes)}</b></span>}
        {(() => { const { d, h } = splitDaysHours(remaining); return (
          <span className="flex items-center gap-1"><span className="w-2 h-2 rounded-sm bg-emerald-400 shrink-0" />مانده: <b className="text-emerald-600">{faNum(d)} روز{h > 0 ? ` و ${faNum(h)} ساعت` : ""}</b></span>
        ); })()}
      </div>
    </div>
  );
}

// ── Types ──────────────────────────────────────────────────────────────────
type Stats = { totalUsers: number; totalDepartments: number; unreadNotifications: number; myOpenTickets: number };

const ROLE_FA: Record<string, string>  = { ADMIN: "مدیر سیستم", MANAGER: "مدیر", USER: "کاربر", EXPERT: "کارشناس" };
const STATUS_FA: Record<string, string> = { PRESENT: "حاضر", LATE: "تاخیر", EARLY_LEAVE: "تعجیل", ABSENT: "غیبت", INCOMPLETE: "ناقص", LEAVE: "مرخصی", SICK_LEAVE: "استعلاجی", MISSION: "ماموریت", REMOTE_WORK: "دورکاری", HOLIDAY: "تعطیل", COMPANY_HOLIDAY: "تعطیل شرکت", WEEKEND: "تعطیل", OFF_DUTY: "استراحت" };
const OFF_STATUS = new Set(["WEEKEND", "HOLIDAY", "COMPANY_HOLIDAY", "OFF_DUTY", "LEAVE", "SICK_LEAVE"]);
const REPORT_STATE: Record<string, { label: string; cls: string; dot: string }> = {
  SUBMITTED: { label: "گزارش ثبت شده", cls: "text-green-600", dot: "bg-green-500" },
  LATE: { label: "گزارش با تأخیر ثبت شده", cls: "text-amber-600", dot: "bg-amber-500" },
  MISSING: { label: "گزارش ثبت نشده", cls: "text-red-600", dot: "bg-red-500" },
  PENDING: { label: "گزارش هنوز ثبت نشده", cls: "text-blue-600", dot: "bg-blue-400" },
  NOT_REQUIRED: { label: "گزارش الزامی نیست", cls: "text-theme-muted", dot: "bg-transparent" },
};
const faClock = (iso?: string | null) => iso ? new Date(iso).toLocaleTimeString("fa-IR", { hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "Asia/Tehran" }) : "—";
const pad2 = (n: number) => String(n).padStart(2, "0");
const isoOf = (d: Date) => `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
const faLongDate = (iso: string) => {
  const [y, m, d] = iso.split("-").map(Number);
  const j = toJalali(y, m, d);
  const dow = new Date(y, m - 1, d).toLocaleDateString("fa-IR", { weekday: "long" });
  return `${dow}، ${toFa(String(j.jd))} ${J_MONTH_NAMES[j.jm - 1]} ${toFa(String(j.jy))}`;
};

// ── A dashboard tile: a number, one line of context, click for the details modal ──
function Tile({ title, icon: Icon, value, sub, onClick, tone = "text-blue-500" }: {
  title: string; icon: any; value: React.ReactNode; sub?: React.ReactNode; onClick: () => void; tone?: string;
}) {
  return (
    <button type="button" onClick={onClick}
      className="card-theme p-3.5 flex flex-col gap-1 text-right min-h-0 overflow-hidden hover:border-blue-500/50 focus-visible:outline-2 focus-visible:outline-blue-500">
      <span className="flex items-center justify-between text-xs font-medium text-theme-secondary">
        {title}<Icon className={`w-4 h-4 ${tone}`} />
      </span>
      <span className="text-2xl font-semibold text-theme-primary leading-tight mt-1 truncate">{value}</span>
      <span className="text-[11px] text-theme-muted truncate">{sub}</span>
      <span className="mt-auto text-[11px] text-blue-600 dark:text-blue-400 flex items-center gap-1">جزئیات <ArrowLeft className="w-3 h-3" /></span>
    </button>
  );
}

// ── Work-log calendar: each day shaded by logged time, dotted by report state ──
function WorkCalendar({ token, board, onOpenDay }: { token: string; board: any; onOpenDay: (iso: string) => void }) {
  const t = new Date();
  const todayJ = toJalali(t.getFullYear(), t.getMonth() + 1, t.getDate());
  const [vy, setVy] = React.useState(todayJ.jy);
  const [vm, setVm] = React.useState(todayJ.jm);
  const [fetched, setFetched] = React.useState<any[] | null>(null);
  const isCurrent = vy === todayJ.jy && vm === todayJ.jm;

  React.useEffect(() => {
    if (isCurrent) { setFetched(null); return; }
    let live = true;
    setFetched(null);
    fetch(`${API}/work-log/me/board?date=${isoOf(jalaliToGregorian(vy, vm, 1))}`, { headers: { Authorization: `Bearer ${token}` } })
      .then(r => r.ok ? r.json() : null).then(b => { if (live) setFetched(b?.days || []); }).catch(() => { if (live) setFetched([]); });
    return () => { live = false; };
  }, [vy, vm, isCurrent, token]);

  const days: any[] = (isCurrent ? board?.days : fetched) || [];
  const byDay = new Map<number, any>(days.map(d => [d.jDay, d]));
  const loading = isCurrent ? !board : fetched === null;

  const prev = () => { if (vm === 1) { setVm(12); setVy(y => y - 1); } else setVm(m => m - 1); };
  const next = () => { if (vm === 12) { setVm(1); setVy(y => y + 1); } else setVm(m => m + 1); };
  const len = jalaliMonthLen(vy, vm);
  const cells: (number | null)[] = [...Array(jalaliFirstWeekday(vy, vm)).fill(null), ...Array.from({ length: len }, (_, i) => i + 1)];
  while (cells.length % 7 !== 0) cells.push(null);
  const weeks = cells.length / 7;

  const totalMin = days.reduce((s, d) => s + (d.loggedMinutes || 0), 0);
  const missing = days.filter(d => d.state === "MISSING").length;

  return (
    <div className="card-theme p-4 flex flex-col min-h-0 h-full">
      <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
        <div className="flex items-center gap-1">
          <button onClick={prev} aria-label="ماه قبل" className="p-1.5 rounded-lg hover:bg-theme-hover text-theme-muted"><ChevronRight className="w-4 h-4" /></button>
          <div className="min-w-28 text-center">
            <div className="font-semibold text-theme-primary text-base leading-tight">{J_MONTH_NAMES[vm - 1]} {toFa(String(vy))}</div>
            <div className="text-[11px] text-theme-muted">تقویم عملکرد</div>
          </div>
          <button onClick={next} aria-label="ماه بعد" className="p-1.5 rounded-lg hover:bg-theme-hover text-theme-muted"><ChevronLeft className="w-4 h-4" /></button>
          {!isCurrent && <button onClick={() => { setVy(todayJ.jy); setVm(todayJ.jm); }} className="text-xs text-blue-600 dark:text-blue-400 hover:underline mr-2">امروز</button>}
        </div>
        <div className="flex items-center gap-4 text-xs text-theme-secondary">
          <span>جمع ثبت‌شده: <b className="text-theme-primary" dir="ltr">{fmtMin(totalMin)}</b></span>
          <span>بدون گزارش: <b className={missing ? "text-red-600" : "text-theme-primary"}>{faNum(missing)} روز</b></span>
        </div>
      </div>

      <div className="grid grid-cols-7 gap-1.5 mb-1">
        {J_DAYS.map(d => <div key={d} className="text-center text-[11px] font-medium text-theme-muted">{d}</div>)}
      </div>
      <div className="grid grid-cols-7 gap-1.5 flex-1 min-h-0 relative" style={{ gridTemplateRows: `repeat(${weeks}, minmax(0, 1fr))` }}>
        {loading && <div className="absolute inset-0 z-10 flex items-center justify-center bg-theme-card/60 rounded-lg"><Loader2 className="w-5 h-5 animate-spin text-blue-500" /></div>}
        {cells.map((day, i) => {
          if (!day) return <div key={i} />;
          const d = byDay.get(day);
          const iso = isoOf(jalaliToGregorian(vy, vm, day));
          const isToday = isCurrent && day === todayJ.jd;
          const future = isCurrent ? day > todayJ.jd : (vy > todayJ.jy || (vy === todayJ.jy && vm > todayJ.jm));
          const off = d && OFF_STATUS.has(d.status) && !(d.loggedMinutes > 0);
          const mins = d?.loggedMinutes || 0;
          const alpha = mins > 0 ? 0.14 + 0.38 * Math.min(1, mins / 480) : 0;
          const rs = d ? REPORT_STATE[d.state] : null;
          return (
            <button key={i} type="button" onClick={() => onOpenDay(iso)} disabled={future && !isToday}
              title={future ? "" : `${faLongDate(iso)}${d ? ` — ${fmtMin(mins)} ثبت‌شده` : ""}`}
              style={alpha ? { backgroundColor: `rgba(59,130,246,${alpha})` } : undefined}
              className={`relative flex flex-col items-center justify-between rounded-xl border px-1 py-1.5 min-h-0 overflow-hidden transition-colors
                ${isToday ? "border-blue-600 ring-2 ring-blue-600/40" : d?.state === "MISSING" ? "border-red-500/50" : "border-theme"}
                ${off ? "bg-theme-secondary/60" : !alpha ? "bg-theme-card" : ""}
                ${future ? "opacity-40 cursor-default" : "hover:border-blue-500 cursor-pointer"}`}>
              <span className="flex items-center justify-between w-full px-1">
                <span className={`text-sm font-semibold leading-none ${off ? "text-theme-muted" : "text-theme-primary"}`}>{toFa(String(day))}</span>
                {rs && d.state !== "NOT_REQUIRED" && <span className={`w-2 h-2 rounded-full ${rs.dot}`} title={rs.label} />}
              </span>
              <span className="text-[11px] leading-none text-theme-secondary" dir="ltr">
                {off ? <span className="text-theme-muted" dir="rtl">{STATUS_FA[d.status] || ""}</span> : mins > 0 ? fmtMin(mins) : ""}
              </span>
            </button>
          );
        })}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 mt-2 text-[11px] text-theme-muted">
        <span className="flex items-center gap-3">
          <span className="flex items-center gap-1"><span className="w-2 h-2 rounded-full bg-green-500" />ثبت شده</span>
          <span className="flex items-center gap-1"><span className="w-2 h-2 rounded-full bg-amber-500" />با تأخیر</span>
          <span className="flex items-center gap-1"><span className="w-2 h-2 rounded-full bg-red-500" />ثبت نشده</span>
          <span>رنگ آبی = مقدار زمان ثبت‌شده</span>
        </span>
        <Link href="/dashboard/work-log/my" className="text-blue-600 dark:text-blue-400 hover:underline flex items-center gap-1">گزارش کامل عملکرد <ArrowLeft className="w-3 h-3" /></Link>
      </div>
    </div>
  );
}

// ── One day of the calendar in a modal: attendance, logged time, report ──
function DayModal({ iso, token, onClose }: { iso: string | null; token: string; onClose: () => void }) {
  const [b, setB] = React.useState<any>(null);
  const [err, setErr] = React.useState(false);
  React.useEffect(() => {
    if (!iso) return;
    let live = true;
    setB(null); setErr(false);
    fetch(`${API}/work-log/me/board?date=${iso}`, { headers: { Authorization: `Bearer ${token}` } })
      .then(r => r.ok ? r.json() : Promise.reject()).then(x => { if (live) setB(x); }).catch(() => { if (live) setErr(true); });
    return () => { live = false; };
  }, [iso, token]);
  const att = b?.attendance;
  const rs = b ? REPORT_STATE[b.state] : null;
  return (
    <Modal open={!!iso} onClose={onClose} size="lg" title={iso ? faLongDate(iso) : ""} subtitle="عملکرد این روز"
      footer={<>
        <button onClick={onClose} className="btn-theme-secondary text-sm">بستن</button>
        <Link href="/dashboard/work-log/my" className="btn-theme-primary text-sm flex items-center gap-1">ثبت و ویرایش عملکرد <ArrowLeft className="w-3.5 h-3.5" /></Link>
      </>}>
      {err ? <p className="text-sm text-red-600">دریافت اطلاعات این روز ممکن نشد. دوباره تلاش کنید.</p>
        : !b ? <div className="flex justify-center py-10"><Loader2 className="w-5 h-5 animate-spin text-blue-500" /></div> : (
        <div className="space-y-4">
          <div className="grid grid-cols-2 md:grid-cols-4 gap-2 text-sm">
            <div className="bg-theme-secondary/50 rounded-xl px-3 py-2"><div className="text-[11px] text-theme-muted">حضور</div><div className="font-semibold text-theme-primary">{att ? STATUS_FA[att.status] || att.status : "ثبت نشده"}</div></div>
            <div className="bg-theme-secondary/50 rounded-xl px-3 py-2"><div className="text-[11px] text-theme-muted">ورود / خروج</div><div className="font-semibold text-theme-primary" dir="ltr">{faClock(att?.firstCheckIn)} — {faClock(att?.lastCheckOut)}</div></div>
            <div className="bg-theme-secondary/50 rounded-xl px-3 py-2"><div className="text-[11px] text-theme-muted">کارکرد</div><div className="font-semibold text-theme-primary" dir="ltr">{fmtMin(att?.workedMinutes || 0)}</div></div>
            <div className="bg-theme-secondary/50 rounded-xl px-3 py-2"><div className="text-[11px] text-theme-muted">زمان ثبت‌شده در عملکرد</div><div className="font-semibold text-theme-primary" dir="ltr">{fmtMin(b.capacity?.used || 0)}{b.capacity?.allowed != null ? ` / ${fmtMin(b.capacity.allowed)}` : ""}</div></div>
          </div>
          <div>
            <div className="text-xs text-theme-muted mb-1.5">کارهای ثبت‌شده</div>
            {(b.entries || []).length === 0 ? <p className="text-sm text-theme-muted">در این روز زمانی ثبت نشده است.</p> : (
              <ul className="divide-y divide-theme border border-theme rounded-xl overflow-hidden">
                {b.entries.map((e: any) => (
                  <li key={e.id} className="flex items-center gap-2 px-3 py-2 text-sm">
                    <span className="w-2 h-2 rounded-full shrink-0" style={{ background: e.task?.category?.color || "#94a3b8" }} />
                    <span className="flex-1 truncate text-theme-primary">{e.task?.title}</span>
                    {e.task?.category?.name && <span className="text-[11px] text-theme-muted">{e.task.category.name}</span>}
                    <span className="text-xs text-blue-600" dir="ltr">{fmtMin(e.minutes)}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>
          <div>
            <div className="text-xs text-theme-muted mb-1.5 flex items-center gap-2">گزارش کار روزانه <span className={rs?.cls}>{rs?.label}</span></div>
            {b.report?.content
              ? <p className="text-sm text-theme-primary whitespace-pre-wrap bg-theme-secondary/50 rounded-xl px-3 py-2">{b.report.content}</p>
              : <p className="text-sm text-theme-muted">متنی ثبت نشده است.</p>}
          </div>
        </div>
      )}
    </Modal>
  );
}

// ── Main Page ──────────────────────────────────────────────────────────────
type Panel = "today" | "tickets" | "tasks" | "leave" | "org" | null;

export default function WorkspacePage() {
  const [me, setMe] = React.useState<any>(null);
  const [stats, setStats] = React.useState<Stats>({ totalUsers:0, totalDepartments:0, unreadNotifications:0, myOpenTickets:0 });
  const [statsLoading, setStatsLoading] = React.useState(true);
  const [leave, setLeave] = React.useState<any>(null);
  // Today at a glance: my attendance + work log (one call), and — for whoever can see the
  // management dashboard — an organisation snapshot.
  const [board, setBoard] = React.useState<any>(null);
  const [org, setOrg] = React.useState<any>(null);
  const [tickets, setTickets] = React.useState<any>(null);
  const [panel, setPanel] = React.useState<Panel>(null);
  const [dayIso, setDayIso] = React.useState<string | null>(null);
  const todayStr = React.useMemo(() => todayJalaliStr(), []);

  React.useEffect(() => { document.title = pageTitle("فضای کاری"); }, []);

  const token = typeof window !== "undefined" ? localStorage.getItem("token") || "" : "";

  React.useEffect(() => {
    if (!token) return;
    const h = { Authorization: `Bearer ${token}` };

    Promise.all([
      fetch(`${API}/auth/me`,       { headers: h }).then(r => r.ok ? r.json() : null),
      fetch(`${API}/users`,         { headers: h }).then(r => r.ok ? r.json() : []),
      fetch(`${API}/departments`,   { headers: h }).then(r => r.ok ? r.json() : []),
      fetch(`${API}/attendance/me/leave-balance?jYear=${currentJYear()}`, { headers: h }).then(r => r.ok ? r.json() : null),
      fetch(`${API}/notifications/unread-count`, { headers: h }).then(r => r.ok ? r.json() : { count: 0 }),
      fetch(`${API}/tickets/inbox`, { headers: h }).then(r => r.ok ? r.json() : null),
    ]).then(([meData, users, depts, lb, notifCount, inbox]) => {
      setTickets(inbox);
      setMe(meData);
      setLeave(lb);
      setStats({
        totalUsers:           Array.isArray(users) ? users.length : (users?.data?.length ?? 0),
        totalDepartments:     Array.isArray(depts) ? depts.length : (depts?.data?.length ?? 0),
        unreadNotifications:  notifCount?.count ?? 0,
        myOpenTickets:        inbox?.counts?.mine ?? 0,
      });
    }).catch(console.error).finally(() => setStatsLoading(false));
    fetch(`${API}/work-log/me/board`, { headers: h }).then(r => r.ok ? r.json() : null).then(setBoard).catch(() => {});
    // 403 for people without the management dashboard — the tile simply stays hidden.
    fetch(`${API}/analytics/overview`, { headers: h }).then(r => r.ok ? r.json() : null).then(setOrg).catch(() => {});
  }, [token]);

  const role = me?.role;
  const isAdminOrManager = role === "ADMIN" || role === "MANAGER";
  const isPrivileged     = role === "ADMIN" || role === "MANAGER" || role === "EXPERT";

  const quickActions = [
    { title: "ثبت عملکرد",     href: "/dashboard/work-log/my",        icon: ListTodo },
    { title: "حضور من",        href: "/dashboard/attendance/my",      icon: Fingerprint },
    { title: "تیکت جدید",      href: "/dashboard/tickets/new",        icon: Ticket },
    isPrivileged && { title: "دارایی‌ها",    href: "/dashboard/assets",             icon: Boxes },
    isPrivileged && { title: "واگذاری جدید", href: "/dashboard/assets/assignments", icon: Handshake },
    role === "ADMIN" && { title: "کاربران", href: "/dashboard/users",              icon: Users },
  ].filter(Boolean) as Array<{ title: string; href: string; icon: any }>;

  // My open tasks: overdue first, then by deadline.
  const openTasks = ((board?.tasks || []) as any[]).filter(t => !t.done && !t.archived)
    .sort((a, b) => Number(b.overdue) - Number(a.overdue) || String(a.deadline || "9").localeCompare(String(b.deadline || "9")));
  const overdueCount = openTasks.filter(t => t.overdue).length;
  const att = board?.attendance;
  const rs = board ? REPORT_STATE[board.state] : null;
  const wl = org?.workLogToday;
  const tc = tickets?.counts;
  const leaveSplit = leave ? splitDaysHours(leave.remainingDays || 0) : null;
  const orgRows = org ? [
    { l: "حاضر امروز", v: faNum(org.attendanceToday?.present || 0) },
    { l: "غایب", v: faNum(org.attendanceToday?.statuses?.ABSENT || 0) },
    { l: "گزارش عملکرد ثبت‌شده", v: wl?.required ? `${faNum(Math.round(((wl.submitted + wl.late) / wl.required) * 100))}٪` : "—" },
    { l: "تیکت‌های باز", v: `${faNum(org.tickets?.open || 0)}${org.tickets?.overdue ? ` (${faNum(org.tickets.overdue)} دیرکرد)` : ""}` },
    { l: "درخواست حضور در انتظار", v: faNum(org.attendanceRequestsPending || 0) },
  ] : [];

  const tiles: React.ReactNode[] = [
    <Tile key="today" title="امروز من" icon={Fingerprint} tone="text-cyan-500" onClick={() => setPanel("today")}
      value={board ? <span dir="ltr">{fmtMin(board.capacity?.used || 0)}</span> : "—"}
      sub={board ? `${att ? (att.firstCheckIn && !att.lastCheckOut ? "در حال کار" : STATUS_FA[att.status] || att.status) : "حضور ثبت نشده"} · ${rs?.label || ""}` : ""} />,
    <Tile key="tickets" title="تیکت‌ها" icon={Ticket} tone="text-amber-500" onClick={() => setPanel("tickets")}
      value={tc ? faNum((tc.inbox || 0) + (tc.mine || 0)) : "—"}
      sub={tc ? `کارتابل ${faNum(tc.inbox || 0)} · ثبت‌شده ${faNum(tc.mine || 0)}` : ""} />,
    <Tile key="tasks" title="کارها و یادداشت‌ها" icon={ListTodo} tone="text-violet-500" onClick={() => setPanel("tasks")}
      value={board ? faNum(openTasks.length) : "—"}
      sub={board ? (overdueCount ? `${faNum(overdueCount)} کار عقب‌افتاده` : "وظیفه‌ی باز") : ""} />,
    <Tile key="leave" title={leave ? `مرخصی ${toFa(String(leave.jYear))}` : "مرخصی"} icon={CalendarDays} tone="text-blue-500" onClick={() => setPanel("leave")}
      value={leaveSplit ? `${faNum(leaveSplit.d)} روز` : "—"}
      sub={leave ? `مانده از ${faNum(leave.entitlement || 0)} روز` : ""} />,
    orgRows.length > 0 && <Tile key="org" title="وضعیت امروز سازمان" icon={Activity} tone="text-emerald-500" onClick={() => setPanel("org")}
      value={orgRows[0].v} sub={`حاضر · ${orgRows[1].v} غایب`} />,
    <Link key="notif" href="/dashboard/notifications"
      className="card-theme p-3.5 flex flex-col gap-1 text-right min-h-0 overflow-hidden hover:border-blue-500/50">
      <span className="flex items-center justify-between text-xs font-medium text-theme-secondary">اعلان‌ها<Bell className="w-4 h-4 text-rose-500" /></span>
      <span className="text-2xl font-semibold text-theme-primary leading-tight mt-1">{statsLoading ? "—" : faNum(stats.unreadNotifications)}</span>
      <span className="text-[11px] text-theme-muted">خوانده‌نشده</span>
      <span className="mt-auto text-[11px] text-blue-600 dark:text-blue-400 flex items-center gap-1">مرکز اعلان‌ها <ArrowLeft className="w-3 h-3" /></span>
    </Link>,
  ].filter(Boolean) as React.ReactNode[];

  const panelFooter = (href: string, label: string) => (
    <>
      <button onClick={() => setPanel(null)} className="btn-theme-secondary text-sm">بستن</button>
      <Link href={href} className="btn-theme-primary text-sm flex items-center gap-1">{label} <ArrowLeft className="w-3.5 h-3.5" /></Link>
    </>
  );

  return (
    <div className="flex flex-col gap-3 lg:h-[calc(100vh-88px)] lg:overflow-hidden" dir="rtl">

      {/* ── Greeting + quick actions ── */}
      <div className="card-theme px-4 py-3 flex flex-wrap items-center justify-between gap-3 shrink-0">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-10 h-10 rounded-full bg-blue-500/15 text-blue-600 dark:text-blue-400 flex items-center justify-center font-semibold text-base shrink-0">
            {me?.firstName?.[0] || "؟"}
          </div>
          <div className="min-w-0">
            <h1 className="text-base font-semibold text-theme-primary leading-tight truncate">
              {statsLoading ? <span className="block w-36 h-5 skeleton rounded" /> : `سلام، ${me?.firstName || ""} ${me?.lastName || ""}`}
            </h1>
            <div className="text-xs text-theme-muted truncate">
              {todayStr}{role ? ` · ${ROLE_FA[role] || role}` : ""}{me?.department?.name ? ` · ${me.department.name}` : ""}
            </div>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          {quickActions.map(qa => (
            <Link key={qa.title} href={qa.href}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-theme bg-theme-secondary/50 hover:bg-theme-hover text-xs text-theme-primary transition-colors">
              <qa.icon className="w-3.5 h-3.5 text-theme-muted" />{qa.title}
            </Link>
          ))}
        </div>
      </div>

      {/* ── Calendar (the main thing) + tiles ── */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-3 lg:flex-1 lg:min-h-0">
        <div className="lg:col-span-7 min-h-[26rem] lg:min-h-0">
          {token && <WorkCalendar token={token} board={board} onOpenDay={setDayIso} />}
        </div>
        <div className="lg:col-span-5 grid grid-cols-2 auto-rows-fr gap-3 min-h-0">
          {tiles.map((t, i) => (
            <div key={i} className={`min-h-0 flex flex-col [&>*]:flex-1 ${i === tiles.length - 1 && tiles.length % 2 === 1 ? "col-span-2" : ""}`}>{t}</div>
          ))}
        </div>
      </div>

      <DayModal iso={dayIso} token={token} onClose={() => setDayIso(null)} />

      <Modal open={panel === "today"} onClose={() => setPanel(null)} size="lg" title="امروز من" subtitle={todayStr}
        footer={panelFooter("/dashboard/attendance/my", "حضور من")}>
        {board && (
          <div className="space-y-3">
            <div className="grid grid-cols-2 gap-2 text-sm">
              <div className="bg-theme-secondary/50 rounded-xl px-3 py-2"><div className="text-[11px] text-theme-muted">حضور</div><div className="font-semibold text-theme-primary">{att ? (att.firstCheckIn && !att.lastCheckOut ? "در حال کار" : STATUS_FA[att.status] || att.status) : "ثبت نشده"}</div></div>
              <div className="bg-theme-secondary/50 rounded-xl px-3 py-2"><div className="text-[11px] text-theme-muted">ورود / خروج</div><div className="font-semibold text-theme-primary" dir="ltr">{faClock(att?.firstCheckIn)} — {faClock(att?.lastCheckOut)}</div></div>
              <div className="bg-theme-secondary/50 rounded-xl px-3 py-2"><div className="text-[11px] text-theme-muted">زمان ثبت‌شده امروز</div><div className="font-semibold text-theme-primary" dir="ltr">{fmtMin(board.capacity?.used || 0)}{board.capacity?.allowed != null ? ` / ${fmtMin(board.capacity.allowed)}` : ""}</div></div>
              <div className="bg-theme-secondary/50 rounded-xl px-3 py-2"><div className="text-[11px] text-theme-muted">گزارش کار روزانه</div><div className={`font-semibold text-xs mt-0.5 ${rs?.cls || ""}`}>{rs?.label}</div></div>
            </div>
            <button onClick={() => { setPanel(null); setDayIso(board.date); }} className="text-xs text-blue-600 dark:text-blue-400 hover:underline">مشاهده کارهای ثبت‌شده‌ی امروز</button>
          </div>
        )}
      </Modal>

      <Modal open={panel === "tickets"} onClose={() => setPanel(null)} size="xl" title="تیکت‌ها"
        footer={panelFooter(role === "ADMIN" ? "/dashboard/tickets" : "/dashboard/tickets/my", "همه‌ی تیکت‌ها")}>
        {tickets && <TicketInboxCard data={tickets} role={role} />}
      </Modal>

      <Modal open={panel === "tasks"} onClose={() => setPanel(null)} size="lg" title="کارها و یادداشت‌ها"
        footer={panelFooter("/dashboard/work-log/my", "عملکرد من")}>
        <div className="space-y-4">
          <div>
            <div className="text-xs text-theme-muted mb-1.5">وظایف باز من</div>
            {openTasks.length === 0 ? <div className="text-sm text-theme-muted">وظیفه‌ی بازی ندارید</div> : (
              <ul className="space-y-1">
                {openTasks.slice(0, 12).map(t => (
                  <li key={t.id} className="flex items-center gap-2 text-sm">
                    <span className="w-2 h-2 rounded-full shrink-0" style={{ background: t.category?.color || "#94a3b8" }} />
                    <span className="flex-1 truncate text-theme-primary">{t.title}</span>
                    {t.deadline && <span className={`text-[11px] ${t.overdue ? "text-red-600" : "text-theme-muted"}`}>مهلت {new Date(t.deadline).toLocaleDateString("fa-IR", { timeZone: "UTC" })}{t.overdue ? " (گذشته)" : ""}</span>}
                  </li>
                ))}
              </ul>
            )}
          </div>
          {token && <TodoWidget token={token} />}
        </div>
      </Modal>

      <Modal open={panel === "leave"} onClose={() => setPanel(null)} size="lg" title="مرخصی"
        footer={panelFooter("/dashboard/attendance/my", "حضور من")}>
        {leave && <LeaveCard leave={leave} />}
      </Modal>

      <Modal open={panel === "org"} onClose={() => setPanel(null)} size="lg" title="وضعیت امروز سازمان"
        footer={panelFooter("/dashboard/analytics", "داشبورد مدیریتی")}>
        <div className="grid grid-cols-2 md:grid-cols-3 gap-2 text-sm">
          {orgRows.map(x => (
            <div key={x.l} className="bg-theme-secondary/50 rounded-xl px-3 py-2">
              <div className="text-[11px] text-theme-muted">{x.l}</div>
              <div className="font-semibold text-theme-primary">{x.v}</div>
            </div>
          ))}
        </div>
      </Modal>
    </div>
  );
}
