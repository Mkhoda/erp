"use client";
import React from "react";
import Link from "next/link";
import { pageTitle } from "../../lib/branding";
import TicketInboxCard from "../components/tickets/TicketInboxCard";
import Modal from "../components/ui/Modal";
import MobileHome from "../components/mobile/MobileHome";
import { useIsPhone } from "../../lib/phone-ui";
import {
  ArrowLeft, Boxes, Users, Handshake, Loader2, Check, Trash2, Plus, CalendarDays,
  Fingerprint, Bell, ListTodo, ChevronRight, ChevronLeft, Ticket, StickyNote, Brain, Play,
} from "lucide-react";

const API = process.env.NEXT_PUBLIC_API_URL || "/api";

// ── Helpers ────────────────────────────────────────────────────────────────
const toFa   = (s: string) => s.replace(/[0-9]/g, d => "۰۱۲۳۴۵۶۷۸۹"[+d]);
const faNum  = (n: number) => (n ?? 0).toLocaleString("fa-IR");
const pad2 = (n: number) => String(n).padStart(2, "0");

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

// ── Constants ────────────────────────────────────────────────────────────
const ROLE_FA: Record<string, string>  = { ADMIN: "مدیر سیستم", MANAGER: "مدیر", USER: "کاربر", EXPERT: "کارشناس" };
const STATUS_FA: Record<string, string> = { PRESENT: "حاضر", LATE: "تاخیر", EARLY_LEAVE: "تعجیل", ABSENT: "غیبت", INCOMPLETE: "ناقص", LEAVE: "مرخصی", SICK_LEAVE: "استعلاجی", MISSION: "ماموریت", REMOTE_WORK: "دورکاری", HOLIDAY: "تعطیل", COMPANY_HOLIDAY: "تعطیل شرکت", WEEKEND: "تعطیل", OFF_DUTY: "استراحت" };
const OFF_STATUS = new Set(["WEEKEND", "HOLIDAY", "COMPANY_HOLIDAY", "OFF_DUTY", "LEAVE", "SICK_LEAVE"]);
const REPORT_STATE: Record<string, { label: string; cls: string; dot: string }> = {
  SUBMITTED: { label: "ثبت شده", cls: "text-green-600", dot: "bg-green-500" },
  LATE: { label: "ثبت شده با تأخیر", cls: "text-amber-600", dot: "bg-amber-500" },
  MISSING: { label: "ثبت نشده", cls: "text-red-600", dot: "bg-red-500" },
  PENDING: { label: "هنوز ثبت نشده", cls: "text-blue-600", dot: "bg-blue-400" },
  NOT_REQUIRED: { label: "الزامی نیست", cls: "text-theme-muted", dot: "bg-transparent" },
};
const faClock = (iso?: string | null) => iso ? new Date(iso).toLocaleTimeString("fa-IR", { hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "Asia/Tehran" }) : "—";
const isoOf = (d: Date) => `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
const faLongDate = (iso: string) => {
  const [y, m, d] = iso.split("-").map(Number);
  const j = toJalali(y, m, d);
  const dow = new Date(y, m - 1, d).toLocaleDateString("fa-IR", { weekday: "long" });
  return `${dow}، ${toFa(String(j.jd))} ${J_MONTH_NAMES[j.jm - 1]} ${toFa(String(j.jy))}`;
};
const faShortTime = (iso: string) => new Date(iso).toLocaleString("fa-IR", { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "Asia/Tehran" });

// Small coloured pill used on calendar days (hidden on phones).
const DAY_BADGE = {
  violet: "bg-violet-500/15 text-violet-700 dark:text-violet-300",
  blue: "bg-blue-500/15 text-blue-700 dark:text-blue-300",
  orange: "bg-orange-500/15 text-orange-700 dark:text-orange-300",
} as const;
function DayBadge({ tone, children }: { tone: keyof typeof DAY_BADGE; children: React.ReactNode }) {
  return <span className={`text-[10px] leading-none px-1 py-0.5 rounded ${DAY_BADGE[tone]}`}>{children}</span>;
}

// ── Personal notes (inline) ───────────────────────────────────────────────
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
  const shown = todos.slice(0, 4);

  return (
    <div className="card-theme p-4 h-full flex flex-col overflow-hidden" dir="rtl">
      <div className="flex items-center justify-between mb-2">
        <h2 className="font-semibold text-theme-primary text-sm flex items-center gap-1.5"><StickyNote className="w-4 h-4 text-amber-500" /> یادداشت‌ها</h2>
        {todos.length > 0 && <span className="text-[11px] text-theme-muted">{faNum(done)}/{faNum(todos.length)} انجام شده</span>}
      </div>
      <div className="flex gap-1.5 mb-2">
        <input
          value={input}
          onChange={e => setInput(e.target.value)}
          onKeyDown={e => e.key === "Enter" && add()}
          placeholder="یادداشت جدید بنویسید و Enter بزنید"
          className="flex-1 bg-theme-secondary border border-theme rounded-lg px-2.5 py-1.5 text-xs text-theme-primary placeholder:text-theme-muted outline-none focus:border-brand-500 transition-colors"
        />
        <button onClick={add} disabled={!input.trim() || adding} aria-label="افزودن یادداشت"
          className="flex items-center justify-center w-8 h-8 rounded-lg bg-brand-600 text-white hover:bg-brand-700 disabled:opacity-40 transition-colors shrink-0">
          {adding ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Plus className="w-3.5 h-3.5" />}
        </button>
      </div>
      {todos.length === 0 ? (
        <p className="text-xs text-theme-muted py-2">هنوز یادداشتی ندارید.</p>
      ) : (
        <ul className="space-y-1">
          {shown.map(t => (
            <li key={t.id} className={`flex items-center gap-2 group rounded-lg px-1.5 py-1 transition-colors ${t.done ? "bg-emerald-500/5" : "hover:bg-theme-hover"}`}>
              <button onClick={() => toggle(t.id)} aria-label={t.done ? "برگرداندن" : "انجام شد"}
                className={`flex items-center justify-center w-4 h-4 rounded border shrink-0 transition-all ${t.done ? "bg-emerald-500 border-emerald-500 text-white" : "border-theme hover:border-brand-400"}`}>
                {t.done && <Check className="w-2.5 h-2.5" />}
              </button>
              <span className={`flex-1 truncate text-xs transition-all ${t.done ? "line-through text-theme-primary opacity-50" : "text-theme-secondary"}`}>{t.title}</span>
              <button onClick={() => remove(t.id)} aria-label="حذف یادداشت" className="opacity-0 group-hover:opacity-100 text-theme-muted hover:text-red-500 transition-all shrink-0">
                <Trash2 className="w-3 h-3" />
              </button>
            </li>
          ))}
        </ul>
      )}
      {todos.length > shown.length && <div className="text-[11px] text-theme-muted mt-1">و {faNum(todos.length - shown.length)} یادداشت دیگر</div>}
    </div>
  );
}

// ── Latest notifications (inline) ─────────────────────────────────────────
function NotificationsCard({ token }: { token: string }) {
  const [rows, setRows] = React.useState<any[] | null>(null);
  const [unread, setUnread] = React.useState(0);
  React.useEffect(() => {
    if (!token) return;
    fetch(`${API}/notifications/recent`, { headers: { Authorization: `Bearer ${token}` } })
      .then(r => r.ok ? r.json() : null)
      .then(d => { setRows(d?.rows ?? []); setUnread(d?.unreadCount ?? 0); })
      .catch(() => setRows([]));
  }, [token]);
  const shown = (rows || []).slice(0, 4);
  return (
    <div className="card-theme p-4 h-full flex flex-col overflow-hidden" dir="rtl">
      <div className="flex items-center justify-between mb-2">
        <h2 className="font-semibold text-theme-primary text-sm flex items-center gap-1.5">
          <Bell className="w-4 h-4 text-rose-500" /> آخرین اعلان‌ها
          {unread > 0 && <span className="text-[10px] px-1.5 rounded-full bg-rose-500/15 text-rose-700 dark:text-rose-300">{faNum(unread)} جدید</span>}
        </h2>
        <Link href="/dashboard/notifications" className="text-brand-600 dark:text-brand-400 text-xs hover:underline flex items-center gap-1">همه <ArrowLeft className="w-3 h-3" /></Link>
      </div>
      {rows === null ? <div className="flex justify-center py-4"><Loader2 className="w-4 h-4 animate-spin text-brand-500" /></div>
        : shown.length === 0 ? <p className="text-xs text-theme-muted py-2">اعلانی ندارید.</p>
        : (
          <ul className="divide-y divide-theme">
            {shown.map(n => (
              <li key={n.id}>
                <Link href={typeof n.link === "string" && n.link.startsWith("/") ? n.link : "/dashboard/notifications"}
                  className="block py-2 px-1 rounded-lg hover:bg-theme-hover">
                  <div className="flex items-center gap-2">
                    <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${n.isRead ? "bg-transparent" : "bg-brand-500"}`} />
                    <span className="flex-1 truncate text-sm text-theme-primary">{n.title}</span>
                    <span className="text-[10px] text-theme-muted shrink-0">{faShortTime(n.createdAt)}</span>
                  </div>
                  <div className="truncate text-[11px] text-theme-muted mt-0.5 pr-3.5">{n.body}</div>
                </Link>
              </li>
            ))}
          </ul>
        )}
    </div>
  );
}

// ── Tickets (inline, same two tabs as before) ─────────────────────────────
function TicketsCard({ data, role }: { data: any; role?: string }) {
  return (
    <div className="card-theme p-4 h-full flex flex-col overflow-hidden">
      {data ? <TicketInboxCard data={data} role={role} compact /> : <Loader2 className="w-4 h-4 animate-spin text-brand-500 mx-auto" />}
    </div>
  );
}

// ── Leave summary (inline, clicks through to my attendance) ───────────────
function LeaveSummary({ leave }: { leave: any }) {
  const { d, h } = splitDaysHours(leave.remainingDays || 0);
  const total = leave.entitlement || 1;
  const usedPct = Math.min(100, ((leave.usedDays || 0) / total) * 100);
  return (
    <Link href="/dashboard/attendance/my" className="card-theme p-4 h-full flex flex-col gap-2 overflow-hidden hover:border-brand-500/50">
      <div className="flex items-center justify-between text-xs text-theme-secondary">
        <span className="flex items-center gap-1.5"><CalendarDays className="w-4 h-4 text-brand-500" /> مرخصی {toFa(String(leave.jYear))}</span>
        <ArrowLeft className="w-3.5 h-3.5 text-theme-muted" />
      </div>
      <div className="flex flex-wrap items-baseline gap-x-2">
        <span className="text-2xl font-semibold text-theme-primary leading-tight">{faNum(d)} روز</span>
        {h > 0 && <span className="text-sm text-theme-muted">و {faNum(h)} ساعت</span>}
        <span className="text-xs text-theme-muted">مانده از {faNum(leave.entitlement || 0)}</span>
      </div>
      <div className="h-2 rounded-full bg-theme-secondary overflow-hidden"><div className="h-full bg-blue-500 rounded-full" style={{ width: `${usedPct}%` }} /></div>
      <div className="flex flex-wrap gap-x-4 gap-y-0.5 text-[11px] text-theme-muted">
        <span>مصرف: <b className="text-theme-primary">{faNum(leave.usedDays || 0)} روز</b></span>
        <span>ساعتی: <b className="text-theme-primary" dir="ltr">{fmtMin(leave.hourlyLeaveMinutes || 0)}</b></span>
        <span>استعلاجی مانده: <b className="text-theme-primary">{faNum(leave.sickRemainingDays || 0)} روز</b></span>
      </div>
    </Link>
  );
}

// ── Games snapshot: my ذهن‌گرم‌کن status (hidden when games are disabled) ─────
function GamesCard({ token }: { token: string }) {
  const [data, setData] = React.useState<any>(null);
  const [enabled, setEnabled] = React.useState<boolean | null>(null);
  React.useEffect(() => {
    if (!token) return;
    const h = { Authorization: `Bearer ${token}` };
    fetch(`${API}/games/settings`, { headers: h }).then(r => r.ok ? r.json() : null).then(s => {
      setEnabled(!!s?.enabled && !!s?.mindwarmup?.enabled);
    }).catch(() => setEnabled(false));
    fetch(`${API}/games/mindwarmup/me`, { headers: h }).then(r => r.ok ? r.json() : null).then(setData).catch(() => {});
  }, [token]);
  if (enabled === false) return null;
  const levels: { key: string; label: string; enabled: boolean }[] = data?.levels ?? [];
  return (
    <div className="card-theme p-4 h-full flex flex-col gap-2 overflow-hidden">
      <div className="flex items-center justify-between">
        <h2 className="font-semibold text-theme-primary text-sm flex items-center gap-1.5"><Brain className="w-4 h-4 text-fuchsia-500" /> ذهن‌گرم‌کن</h2>
        <Link href="/dashboard/games" className="text-brand-600 dark:text-brand-400 text-xs hover:underline flex items-center gap-1">رتبه‌بندی <ArrowLeft className="w-3 h-3" /></Link>
      </div>
      <div className="text-xs text-theme-secondary">
        {data ? (data.playedToday ? "امروز بازی کرده‌اید ✓" : "امروز هنوز بازی نکرده‌اید") : "در حال بارگذاری..."}
        {data && <span className="text-theme-muted"> · تعداد بازی‌ها: {faNum(data.playsTotal ?? 0)}</span>}
      </div>
      <div className="grid grid-cols-3 gap-2 text-sm">
        {levels.filter(l => l.enabled).map(l => (
          <div key={l.key} className="rounded-lg bg-theme-secondary p-2 text-center">
            <div className="text-[11px] text-theme-muted">{l.label}</div>
            <div className="font-semibold text-theme-primary">{faNum(data?.bestByLevel?.[l.key] ?? 0)}</div>
          </div>
        ))}
      </div>
      <Link href="/dashboard/games/mindwarmup" className="mt-auto btn-theme-primary text-center text-sm py-1.5 rounded-lg flex items-center justify-center gap-1.5">
        <Play className="w-4 h-4" /> شروع بازی
      </Link>
    </div>
  );
}

// ── Work-log calendar: the main card. Shading = logged time; dot = report state;
//    on sm+ screens each day also shows entry/exit, overtime, leave and shortfall.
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
    <div className="card-theme p-4 flex flex-col min-h-0 h-full overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
        <div className="flex items-center gap-1">
          <button onClick={prev} aria-label="ماه قبل" className="p-1.5 rounded-lg hover:bg-theme-hover text-theme-muted"><ChevronRight className="w-4 h-4" /></button>
          <div className="min-w-28 text-center">
            <div className="font-semibold text-theme-primary text-base leading-tight">{J_MONTH_NAMES[vm - 1]} {toFa(String(vy))}</div>
            <div className="text-[11px] text-theme-muted">تقویم عملکرد</div>
          </div>
          <button onClick={next} aria-label="ماه بعد" className="p-1.5 rounded-lg hover:bg-theme-hover text-theme-muted"><ChevronLeft className="w-4 h-4" /></button>
          {!isCurrent && <button onClick={() => { setVy(todayJ.jy); setVm(todayJ.jm); }} className="text-xs text-brand-600 dark:text-brand-400 hover:underline mr-2">امروز</button>}
        </div>
        <div className="flex items-center gap-4 text-xs text-theme-secondary">
          <span>ثبت‌شده: <b className="text-theme-primary" dir="ltr">{fmtMin(totalMin)}</b></span>
          <span>بدون گزارش: <b className={missing ? "text-red-600" : "text-theme-primary"}>{faNum(missing)} روز</b></span>
        </div>
      </div>

      <div className="grid grid-cols-7 gap-1.5 mb-1">
        {J_DAYS.map(d => <div key={d} className="text-center text-[11px] font-medium text-theme-muted">{d}</div>)}
      </div>
      <div className="grid grid-cols-7 gap-1.5 flex-1 min-h-0 relative" style={{ gridTemplateRows: `repeat(${weeks}, minmax(0, 1fr))` }}>
        {loading && <div className="absolute inset-0 z-10 flex items-center justify-center bg-theme-card/60 rounded-lg"><Loader2 className="w-5 h-5 animate-spin text-brand-500" /></div>}
        {cells.map((day, i) => {
          if (!day) return <div key={i} />;
          const d = byDay.get(day);
          const iso = isoOf(jalaliToGregorian(vy, vm, day));
          const isToday = isCurrent && day === todayJ.jd;
          const future = isCurrent ? day > todayJ.jd : (vy > todayJ.jy || (vy === todayJ.jy && vm > todayJ.jm));
          const off = !!d && OFF_STATUS.has(d.status) && !(d.loggedMinutes > 0);
          const mins = d?.loggedMinutes || 0;
          const alpha = mins > 0 ? 0.14 + 0.38 * Math.min(1, mins / 480) : 0;
          const rs = d ? REPORT_STATE[d.state] : null;
          return (
            <button key={i} type="button" onClick={() => onOpenDay(iso)} disabled={future && !isToday}
              title={future ? "" : `${faLongDate(iso)}${d ? ` — ${fmtMin(mins)} ثبت‌شده` : ""}`}
              style={alpha ? { backgroundColor: `rgba(95,163,18,${alpha})` } : undefined}
              className={`relative flex flex-col justify-between rounded-xl border px-1.5 py-1 min-h-0 overflow-hidden text-right transition-colors
                ${isToday ? "border-brand-600 ring-2 ring-brand-600/40" : d?.state === "MISSING" ? "border-red-500/50" : "border-theme"}
                ${off ? "bg-theme-secondary/60" : !alpha ? "bg-theme-card" : ""}
                ${future ? "opacity-40 cursor-default" : "hover:border-brand-500 cursor-pointer"}`}>
              <span className="flex items-center justify-between">
                <span className={`text-sm font-semibold leading-none ${off ? "text-theme-muted" : "text-theme-primary"}`}>{toFa(String(day))}</span>
                {rs && d.state !== "NOT_REQUIRED" && <span className={`w-2 h-2 rounded-full ${rs.dot}`} title={rs.label} />}
              </span>
              {off
                ? <span className="text-[10px] leading-none text-theme-muted truncate">{STATUS_FA[d.status] || ""}</span>
                : d?.in
                  ? <span className="hidden sm:block text-[10px] leading-none text-theme-secondary" dir="ltr">{faClock(d.in)}–{faClock(d.out)}</span>
                  : null}
              <span className="flex flex-col gap-0.5 min-w-0">
                {mins > 0 && <span className="text-[11px] leading-none font-medium text-theme-primary" dir="ltr">{fmtMin(mins)}</span>}
                <span className="hidden sm:flex flex-wrap gap-0.5">
                  {d?.overtimeMinutes > 0 && <DayBadge tone="violet">+{fmtMin(d.overtimeMinutes)}</DayBadge>}
                  {d?.leaveMinutes > 0 && <DayBadge tone="blue">مرخصی {fmtMin(d.leaveMinutes)}</DayBadge>}
                  {d?.deficitMinutes > 0 && <DayBadge tone="orange">کسری {fmtMin(d.deficitMinutes)}</DayBadge>}
                </span>
              </span>
            </button>
          );
        })}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 mt-2 text-[11px] text-theme-muted">
        <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <span className="flex items-center gap-1"><span className="w-2 h-2 rounded-full bg-green-500" />ثبت شده</span>
          <span className="flex items-center gap-1"><span className="w-2 h-2 rounded-full bg-amber-500" />با تأخیر</span>
          <span className="flex items-center gap-1"><span className="w-2 h-2 rounded-full bg-red-500" />ثبت نشده</span>
          <span className="hidden sm:inline">ورود–خروج · <DayBadge tone="violet">اضافه‌کار</DayBadge> <DayBadge tone="blue">مرخصی</DayBadge> <DayBadge tone="orange">کسری</DayBadge></span>
        </span>
        <Link href="/dashboard/work-log/my" className="text-brand-600 dark:text-brand-400 hover:underline flex items-center gap-1">گزارش کامل عملکرد <ArrowLeft className="w-3 h-3" /></Link>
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
        : !b ? <div className="flex justify-center py-10"><Loader2 className="w-5 h-5 animate-spin text-brand-500" /></div> : (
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
                    <span className="text-xs text-brand-600" dir="ltr">{fmtMin(e.minutes)}</span>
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
export default function WorkspacePage() {
  const [me, setMe] = React.useState<any>(null);
  const [unread, setUnread] = React.useState<number | null>(null);
  const [leave, setLeave] = React.useState<any>(null);
  const [board, setBoard] = React.useState<any>(null);
  const [tickets, setTickets] = React.useState<any>(null);
  const [dayIso, setDayIso] = React.useState<string | null>(null);
  const todayStr = React.useMemo(() => todayJalaliStr(), []);

  React.useEffect(() => { document.title = pageTitle("فضای کاری"); }, []);

  const token = typeof window !== "undefined" ? localStorage.getItem("token") || "" : "";

  React.useEffect(() => {
    if (!token) return;
    const h = { Authorization: `Bearer ${token}` };
    Promise.all([
      fetch(`${API}/auth/me`,       { headers: h }).then(r => r.ok ? r.json() : null),
      fetch(`${API}/attendance/me/leave-balance?jYear=${currentJYear()}`, { headers: h }).then(r => r.ok ? r.json() : null),
      fetch(`${API}/notifications/unread-count`, { headers: h }).then(r => r.ok ? r.json() : { count: 0 }),
      fetch(`${API}/tickets/inbox`, { headers: h }).then(r => r.ok ? r.json() : null),
    ]).then(([meData, lb, notifCount, inbox]) => {
      setMe(meData);
      setLeave(lb);
      setUnread(notifCount?.count ?? 0);
      setTickets(inbox);
    }).catch(console.error);
    fetch(`${API}/work-log/me/board`, { headers: h }).then(r => r.ok ? r.json() : null).then(setBoard).catch(() => {});
  }, [token]);

  const phone = useIsPhone();
  const role = me?.role;
  const isPrivileged = role === "ADMIN" || role === "MANAGER" || role === "EXPERT";

  const quickActions = [
    { title: "ثبت عملکرد", href: "/dashboard/work-log/my",        icon: ListTodo },
    { title: "حضور من",    href: "/dashboard/attendance/my",      icon: Fingerprint },
    { title: "تیکت جدید",  href: "/dashboard/tickets/new",        icon: Ticket },
    isPrivileged && { title: "دارایی‌ها",    href: "/dashboard/assets",             icon: Boxes },
    isPrivileged && { title: "واگذاری جدید", href: "/dashboard/assets/assignments", icon: Handshake },
    role === "ADMIN" && { title: "کاربران", href: "/dashboard/users",              icon: Users },
  ].filter(Boolean) as Array<{ title: string; href: string; icon: any }>;

  const att = board?.attendance;
  const rs = board ? REPORT_STATE[board.state] : null;
  const attLabel = att ? (att.firstCheckIn && !att.lastCheckOut ? "در حال کار" : STATUS_FA[att.status] || att.status) : "ثبت نشده";

  if (phone) return (
    <>
      <MobileHome role={role} board={board} tickets={tickets} token={token} statusFa={STATUS_FA}>
        {leave && role !== "MANAGEMENT" && <LeaveSummary leave={leave} />}
        {token && role !== "MANAGEMENT" && <div className="h-[26rem]"><WorkCalendar token={token} board={board} onOpenDay={setDayIso} /></div>}
        {token && <TodoWidget token={token} />}
        {token && <GamesCard token={token} />}
      </MobileHome>
      <DayModal iso={dayIso} token={token} onClose={() => setDayIso(null)} />
    </>
  );

  return (
    <div className="flex flex-col gap-3 lg:h-[calc(100vh-7.5rem)] lg:overflow-hidden" dir="rtl">

      {/* ── Header: greeting, today's facts, quick actions ── */}
      <div className="card-theme px-4 py-3 flex flex-wrap items-center justify-between gap-x-6 gap-y-3 shrink-0">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-10 h-10 rounded-full bg-brand-500/15 text-brand-600 dark:text-brand-400 flex items-center justify-center font-semibold text-base shrink-0">
            {me?.firstName?.[0] || "؟"}
          </div>
          <div className="min-w-0">
            <h1 className="text-base font-semibold text-theme-primary leading-tight truncate">
              {me ? `سلام، ${me.firstName || ""} ${me.lastName || ""}` : <span className="block w-36 h-5 skeleton rounded" />}
            </h1>
            <div className="text-xs text-theme-muted truncate">
              {todayStr}{role ? ` · ${ROLE_FA[role] || role}` : ""}{me?.department?.name ? ` · ${me.department.name}` : ""}
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-xs">
          <div className="flex flex-col"><span className="text-[11px] text-theme-muted">حضور امروز</span><span className="font-semibold text-theme-primary">{board ? attLabel : "—"}</span></div>
          <div className="flex flex-col"><span className="text-[11px] text-theme-muted">ورود / خروج</span><span className="font-semibold text-theme-primary" dir="ltr">{faClock(att?.firstCheckIn)} — {faClock(att?.lastCheckOut)}</span></div>
          <div className="flex flex-col"><span className="text-[11px] text-theme-muted">زمان ثبت‌شده</span><span className="font-semibold text-theme-primary" dir="ltr">{board ? `${fmtMin(board.capacity?.used || 0)}${board.capacity?.allowed != null ? ` / ${fmtMin(board.capacity.allowed)}` : ""}` : "—"}</span></div>
          <div className="flex flex-col"><span className="text-[11px] text-theme-muted">گزارش امروز</span><span className={`font-semibold ${rs?.cls || "text-theme-primary"}`}>{rs?.label || "—"}</span></div>
          {unread !== null && unread > 0 && <div className="flex flex-col"><span className="text-[11px] text-theme-muted">اعلان خوانده‌نشده</span><span className="font-semibold text-rose-600">{faNum(unread)}</span></div>}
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

      {/* ── Body ── */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-3 lg:flex-1 lg:min-h-0">
        <div className="lg:col-span-8 flex flex-col gap-3 min-h-0">
          <div className="flex-1 min-h-[28rem] lg:min-h-0">
            {token && <WorkCalendar token={token} board={board} onOpenDay={setDayIso} />}
          </div>
          {(leave || token) && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3 shrink-0 lg:h-44">
              {leave && <LeaveSummary leave={leave} />}
              {token && <GamesCard token={token} />}
            </div>
          )}
        </div>
        <div className="lg:col-span-4 flex flex-col gap-3 min-h-0">
          <div className="flex-1 min-h-[12rem] lg:min-h-0"><NotificationsCard token={token} /></div>
          <div className="flex-[1.3] min-h-[16rem] lg:min-h-0"><TicketsCard data={tickets} role={role} /></div>
          <div className="flex-1 min-h-[12rem] lg:min-h-0">{token && <TodoWidget token={token} />}</div>
        </div>
      </div>

      <DayModal iso={dayIso} token={token} onClose={() => setDayIso(null)} />
    </div>
  );
}
