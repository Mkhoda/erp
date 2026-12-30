"use client";
import React from "react";
import Link from "next/link";
import { CalendarPlus, ChevronLeft, CircleCheck, ClipboardCheck, ListTodo, MessageCircle, Sparkles, Ticket, TicketCheck } from "lucide-react";
import { useMessagingOptional } from "../../../lib/messaging";
import { usePagePerms } from "../../../lib/permissions";

const API = process.env.NEXT_PUBLIC_API_URL || "/api";
const APPROVALS = "/dashboard/attendance/approvals";
const fa = (n: number) => n.toLocaleString("fa-IR");
const toFa = (s: string) => s.replace(/[0-9]/g, d => "۰۱۲۳۴۵۶۷۸۹"[+d]);
const hm = (m: number) => toFa(`${Math.floor(m / 60)}:${String(m % 60).padStart(2, "0")}`);
const clock = (iso: string) => new Date(iso).toLocaleTimeString("fa-IR", { hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "Asia/Tehran" });
const words = (m: number) => [m >= 60 && `${fa(Math.floor(m / 60))} ساعت`, m % 60 > 0 && `${fa(m % 60)} دقیقه`].filter(Boolean).join(" و ");

/** Today's attendance at a glance. `target` is the presence expected today (lunch included), null when there is none. */
function TodayCard({ board, target, statusFa }: { board: any; target: number | null; statusFa: Record<string, string> }) {
  const [now, setNow] = React.useState(() => Date.now());
  React.useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(t);
  }, []);
  if (!board) return <div className="skeleton h-[136px] !rounded-[22px]" />;

  const att = board.attendance;
  const working = !!att?.firstCheckIn && !att.lastCheckOut;
  const present = working ? Math.max(0, Math.floor((now - Date.parse(att.firstCheckIn)) / 60_000)) : 0;
  const left = target ? target - present : 0;
  const tinted = working || !!att?.lastCheckOut;

  let head = "هنوز ورودی برای امروز ثبت نشده", big = "—", foot: React.ReactNode = "پس از ثبت ورود، ساعت‌ها همین‌جا نشان داده می‌شود";
  if (working) {
    head = `حاضر از ${clock(att.firstCheckIn)}`;
    big = hm(present);
    foot = !target ? "زمان حضور از لحظه‌ی ورود" : left > 0 ? `${words(left)} تا پایان ساعت کار` : "ساعت کار امروز کامل شده";
  } else if (att?.lastCheckOut) {
    head = `خروج ${clock(att.lastCheckOut)}`;
    big = hm(att.workedMinutes || 0);
    foot = <>کارکرد امروز، ورود <span dir="ltr">{clock(att.firstCheckIn || att.lastCheckOut)}</span></>;
  } else if (att && !["ABSENT", "INCOMPLETE"].includes(att.status)) {
    head = "امروز";
    big = statusFa[att.status] || att.status;
    foot = "برای امروز حضوری لازم نیست";
  }

  return (
    <Link href="/dashboard/attendance/my" className={`block rounded-[22px] p-5 ${tinted ? "bg-brand-100 dark:bg-[#2b4a1a]" : "bg-theme-card"}`}>
      <div className={`flex items-center gap-2 text-[13px] ${tinted ? "text-brand-800 dark:text-[#cfe6b3]" : "text-theme-secondary"}`}>
        {working && <span className="w-2 h-2 rounded-full bg-brand-500 dark:bg-brand-400" />}
        {head}
      </div>
      <div className={`mt-1 text-[34px] leading-tight font-semibold tabular-nums ${tinted ? "text-[#1f420a] dark:text-white" : "text-theme-primary"}`}>{big}</div>
      {working && !!target && (
        <div className="mt-3 h-1.5 rounded-full bg-black/10 dark:bg-white/15 overflow-hidden" role="progressbar" aria-valuemin={0} aria-valuemax={target} aria-valuenow={Math.min(present, target)}>
          <div className="h-full rounded-full bg-brand-600 dark:bg-brand-400" style={{ width: `${Math.min(100, (present / target) * 100)}%` }} />
        </div>
      )}
      <div className={`mt-2 text-xs ${tinted ? "text-brand-800 dark:text-[#cfe6b3]" : "text-theme-muted"}`}>{foot}</div>
    </Link>
  );
}

const QUICK = [
  { label: "مرخصی", href: "/dashboard/attendance/my?new=leave", Icon: CalendarPlus },
  { label: "گزارش", href: "/dashboard/work-log/my", Icon: ListTodo },
  { label: "تیکت", href: "/dashboard/tickets/my", Icon: Ticket },
  { label: "هوش AI", href: "/dashboard/chat", Icon: Sparkles },
];

/** The dashboard home on phones: today, quick actions, what waits for the user, then the page's own cards (`children`). */
export default function MobileHome({ role, board, tickets, token, statusFa, children }: {
  role?: string; board: any; tickets: any; token: string; statusFa: Record<string, string>; children: React.ReactNode;
}) {
  const [target, setTarget] = React.useState<number | null>(null);
  const [approvals, setApprovals] = React.useState(0);
  const unread = useMessagingOptional()?.unreadTotal ?? 0;
  const canApprove = usePagePerms(APPROVALS)?.canRead ?? false;

  React.useEffect(() => {
    if (!token) return;
    const h = { Authorization: `Bearer ${token}` };
    fetch(`${API}/attendance/me/request-rules`, { headers: h }).then(r => r.ok ? r.json() : null).then(r => setTarget(r?.todayMinutes ?? null)).catch(() => {});
    if (canApprove) fetch(`${API}/attendance/requests?status=PENDING`, { headers: h }).then(r => r.ok ? r.json() : []).then(r => setApprovals(Array.isArray(r) ? r.length : 0)).catch(() => {});
  }, [token, canApprove]);

  const missing = (board?.days || []).filter((d: any) => d.state === "MISSING").length;
  const queue = tickets?.counts?.queue || 0;
  const inbox = (tickets?.counts?.inbox || 0) - queue;
  const desk = tickets?.inbox?.find((t: any) => t.reason !== "QUEUE");
  const todo = [
    missing > 0 && { href: "/dashboard/work-log/my", Icon: ListTodo, title: `گزارش کار ${fa(missing)} روز ثبت نشده`, note: "در همین ماه", tone: "bg-amber-500/15 text-amber-700 dark:text-amber-400" },
    approvals > 0 && { href: APPROVALS, Icon: ClipboardCheck, title: `${fa(approvals)} درخواست منتظر تایید شما`, note: "مرخصی و اصلاح ساعت", tone: "bg-violet-500/15 text-violet-700 dark:text-violet-400" },
    inbox > 0 && { href: "/dashboard/tickets/my?tab=inbox", Icon: TicketCheck, title: `${fa(inbox)} تیکت در کارتابل شما`, note: desk?.title || desk?.category?.name || "منتظر رسیدگی", tone: "bg-blue-500/15 text-blue-700 dark:text-blue-400" },
    queue > 0 && { href: "/dashboard/tickets/my?tab=dept", Icon: Ticket, title: `${fa(queue)} تیکت بدون مسئول`, note: "در دپارتمان شما", tone: "bg-orange-500/15 text-orange-700 dark:text-orange-400" },
    unread > 0 && { href: "/dashboard/messaging", Icon: MessageCircle, title: `${fa(unread)} پیام خوانده‌نشده`, note: "پیام‌رسانی", tone: "bg-brand-500/15 text-brand-700 dark:text-brand-400" },
  ].filter(Boolean) as { href: string; Icon: React.ElementType; title: string; note: string; tone: string }[];

  return (
    <div className="space-y-5" dir="rtl">
      {role !== "MANAGEMENT" && <TodayCard board={board} target={target} statusFa={statusFa} />}

      <div className="grid grid-cols-4 gap-2">
        {QUICK.map(q => (
          <Link key={q.label} href={q.href} className="flex flex-col items-center gap-1.5 text-xs text-theme-secondary active:opacity-60 transition-opacity">
            <span className="flex items-center justify-center w-14 h-14 rounded-[18px] bg-theme-card text-brand-700 dark:text-brand-400"><q.Icon className="w-[22px] h-[22px]" strokeWidth={1.75} /></span>
            {q.label}
          </Link>
        ))}
      </div>

      <section>
        <h2 className="mb-2 px-1 text-[13px] font-medium text-theme-secondary">نیاز به اقدام</h2>
        <div className="bg-theme-card rounded-[20px] overflow-hidden">
          {todo.length === 0 ? (
            <div className="flex items-center gap-3 px-4 py-4 text-sm text-theme-secondary"><CircleCheck className="w-5 h-5 text-brand-500" /> کاری منتظر شما نیست</div>
          ) : todo.map((t, i) => (
            <Link key={t.title} href={t.href} className={`flex items-center gap-3 px-4 py-3 active:bg-slate-500/10 ${i ? "border-t border-theme" : ""}`}>
              <span className={`flex items-center justify-center w-10 h-10 rounded-[14px] shrink-0 ${t.tone}`}><t.Icon className="w-5 h-5" strokeWidth={1.75} /></span>
              <span className="flex-1 min-w-0">
                <span className="block text-sm text-theme-primary truncate">{t.title}</span>
                <span className="block text-xs text-theme-muted truncate">{t.note}</span>
              </span>
              <ChevronLeft className="w-4 h-4 text-theme-muted shrink-0" />
            </Link>
          ))}
        </div>
      </section>

      {children}
    </div>
  );
}
