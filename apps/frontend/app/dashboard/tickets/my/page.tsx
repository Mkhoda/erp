"use client";
import React from "react";
import Link from "next/link";
import { AlertTriangle, Hand, Inbox, Loader2, MessageSquare, Plus, Search, Send, TicketCheck, UserRound, Users } from "lucide-react";
import { useToast } from "../../../components/ui/Toast";
import { pageTitle } from "../../../../lib/branding";

const API = process.env.NEXT_PUBLIC_API_URL || "/api";

const STATUS_FA: Record<string, string> = {
  OPEN: "باز", ASSIGNED: "تخصیص‌یافته", IN_PROGRESS: "در جریان",
  WAITING_USER: "منتظر کاربر", USER_REPLIED: "پاسخ کاربر", RESOLVED: "حل‌شده",
  CLOSED: "بسته", CANCELLED: "لغو", REJECTED: "رد", REOPENED: "بازگشایی",
};
const STATUS_CLS: Record<string, string> = {
  OPEN: "bg-blue-500/15 text-blue-700 dark:text-blue-300",
  ASSIGNED: "bg-indigo-500/15 text-indigo-700 dark:text-indigo-300",
  IN_PROGRESS: "bg-violet-500/15 text-violet-700 dark:text-violet-300",
  WAITING_USER: "bg-amber-500/15 text-amber-700 dark:text-amber-300",
  USER_REPLIED: "bg-cyan-500/15 text-cyan-700 dark:text-cyan-300",
  RESOLVED: "bg-green-500/15 text-green-700 dark:text-green-300",
  CLOSED: "bg-slate-400/15 text-theme-muted",
  CANCELLED: "bg-red-400/15 text-red-600 dark:text-red-400",
  REJECTED: "bg-red-600/15 text-red-700 dark:text-red-400",
  REOPENED: "bg-orange-500/15 text-orange-700 dark:text-orange-300",
};
// Only the priorities worth a second look are written out.
const PRIORITY: Record<string, { label: string; cls: string }> = {
  HIGH: { label: "اولویت بالا", cls: "text-amber-700 dark:text-amber-400" },
  CRITICAL: { label: "بحرانی", cls: "text-red-600 dark:text-red-400 font-semibold" },
};

type Scope = "inbox" | "mine" | "dept";
type State = "open" | "free" | "taken" | "waiting" | "done";
type Person = { firstName?: string; lastName?: string } | null;
type Row = {
  id: string; number: number; title?: string | null; status: string; priority: string; isOverSla: boolean; updatedAt: string;
  assigneeId?: string | null; requesterId: string; category?: { name: string } | null; department?: { name: string } | null;
  requester?: Person; assignee?: Person; _count?: { comments: number }; canClaim?: boolean;
};
type Board = {
  tabs: { inbox: number; mine: number; free: number; hasDept: boolean };
  states: Partial<Record<State, number>>; state: State; total: number; limit: number; rows: Row[];
};

const TABS: { key: Scope; label: string; note: string; Icon: React.ElementType }[] = [
  { key: "inbox", label: "کارتابل من", note: "تیکت‌هایی که باید شما رسیدگی کنید یا جواب بدهید", Icon: Inbox },
  { key: "mine", label: "فرستاده‌ام", note: "تیکت‌هایی که خودتان ثبت کرده‌اید", Icon: Send },
  { key: "dept", label: "دپارتمان", note: "تیکت‌های دپارتمان شما؛ هر کدام را که مسئول ندارد می‌توانید بردارید", Icon: Users },
];
const STATES: Record<Scope, { key: State; label: string }[]> = {
  inbox: [{ key: "open", label: "باز" }, { key: "waiting", label: "منتظر پاسخ من" }, { key: "done", label: "انجام‌شده" }],
  mine: [{ key: "open", label: "باز" }, { key: "waiting", label: "منتظر پاسخ من" }, { key: "done", label: "تمام‌شده" }],
  dept: [{ key: "open", label: "همه‌ی بازها" }, { key: "free", label: "بدون مسئول" }, { key: "taken", label: "در دست همکاران" }, { key: "done", label: "تمام‌شده" }],
};
const EMPTY: Record<Scope, Partial<Record<State, string>>> = {
  inbox: { open: "کارتابل شما خالی است", waiting: "تیکتی منتظر پاسخ شما نیست", done: "هنوز تیکتی را تمام نکرده‌اید" },
  mine: { open: "تیکت بازی ندارید", waiting: "تیکتی منتظر پاسخ شما نیست", done: "تیکت تمام‌شده‌ای ندارید" },
  dept: { open: "دپارتمان تیکت بازی ندارد", free: "همه‌ی تیکت‌ها مسئول دارند", taken: "تیکتی در دست همکاران نیست", done: "تیکت تمام‌شده‌ای نیست" },
};

const fa = (n: number) => (n ?? 0).toLocaleString("fa-IR", { useGrouping: false });
const name = (p?: Person) => `${p?.firstName ?? ""} ${p?.lastName ?? ""}`.trim();
function ago(iso: string) {
  const m = Math.max(0, Math.floor((Date.now() - Date.parse(iso)) / 60_000));
  if (m < 1) return "همین حالا";
  if (m < 60) return `${fa(m)} دقیقه پیش`;
  if (m < 1440) return `${fa(Math.floor(m / 60))} ساعت پیش`;
  if (m < 10080) return `${fa(Math.floor(m / 1440))} روز پیش`;
  return new Date(iso).toLocaleDateString("fa-IR", { timeZone: "Asia/Tehran" });
}
function myUserId(): string {
  try { return JSON.parse(atob((localStorage.getItem("token") || "").split(".")[1].replace(/-/g, "+").replace(/_/g, "/"))).sub ?? ""; }
  catch { return ""; }
}
const headers = () => ({ Authorization: `Bearer ${localStorage.getItem("token")}`, "Content-Type": "application/json" });

function TicketItem({ t, scope, me, busy, onClaim }: { t: Row; scope: Scope; me: string; busy: boolean; onClaim: () => void }) {
  const answer = t.status === "WAITING_USER" && t.requesterId === me;
  const holder = t.assigneeId === me ? "شما" : name(t.assignee);
  return (
    <li className="flex items-center gap-3 px-4 py-3 border-t border-theme first:border-t-0 hover:bg-theme-hover transition-colors">
      <Link href={`/dashboard/tickets/${t.id}`} className="flex-1 min-w-0">
        <span className="flex items-center gap-2">
          <span className="truncate text-[15px] font-medium text-theme-primary">{t.title || t.category?.name || "بدون عنوان"}</span>
          <span className={`shrink-0 text-[11px] px-2 py-0.5 rounded-full ${answer ? STATUS_CLS.WAITING_USER : STATUS_CLS[t.status] ?? ""}`}>
            {answer ? "منتظر پاسخ شما" : STATUS_FA[t.status] ?? t.status}
          </span>
        </span>
        <span className="flex flex-wrap items-center gap-x-3 gap-y-0.5 mt-1 text-xs text-theme-secondary">
          {t.requesterId !== me && <span>از {name(t.requester) || "نامشخص"}</span>}
          {(scope !== "inbox" || t.assigneeId !== me) && (
            <span className="flex items-center gap-1"><UserRound className="w-3.5 h-3.5 text-theme-muted" />{holder ? `مسئول: ${holder}` : "هنوز مسئول ندارد"}</span>
          )}
          {PRIORITY[t.priority] && <span className={PRIORITY[t.priority].cls}>{PRIORITY[t.priority].label}</span>}
          {t.isOverSla && <span className="flex items-center gap-1 text-red-600 dark:text-red-400"><AlertTriangle className="w-3.5 h-3.5" /> دیرکرد</span>}
        </span>
        <span className="flex flex-wrap items-center gap-x-3 mt-1 text-[11px] text-theme-muted">
          <span>#{fa(t.number)}</span>
          {t.department?.name && <span>{t.department.name}</span>}
          <span>{ago(t.updatedAt)}</span>
          {(t._count?.comments ?? 0) > 0 && <span className="flex items-center gap-1"><MessageSquare className="w-3 h-3" />{fa(t._count!.comments)}</span>}
        </span>
      </Link>
      {t.canClaim && (
        <button type="button" onClick={onClaim} disabled={busy}
          className="shrink-0 flex items-center gap-1.5 h-9 px-3 rounded-full bg-brand-600 hover:bg-brand-700 text-white text-xs font-medium disabled:opacity-50">
          {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Hand className="w-4 h-4" />} برمی‌دارم
        </button>
      )}
    </li>
  );
}

export default function MyTicketsPage() {
  const toast = useToast();
  const [me, setMe] = React.useState("");
  const [scope, setScope] = React.useState<Scope | null>(null); // null until the address or the first answer decides
  const [state, setState] = React.useState<State>("open");
  const [text, setText] = React.useState("");
  const [search, setSearch] = React.useState("");
  const [page, setPage] = React.useState(1);
  const [data, setData] = React.useState<Board | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [claiming, setClaiming] = React.useState("");
  const req = React.useRef(0);

  React.useEffect(() => {
    document.title = pageTitle("تیکت‌های من");
    setMe(myUserId());
    // Viewing the ticket lists counts as seeing the updates
    fetch(`${API}/tickets/notifications/read-all`, { method: "PATCH", headers: headers() }).catch(() => undefined);
    const wanted = new URLSearchParams(window.location.search).get("tab") as Scope | null;
    if (wanted && STATES[wanted]) { setScope(wanted); return; }
    // Start where there is something to do: my desk, then the department's queue, then what I sent
    fetch(`${API}/tickets/board?scope=inbox`, { headers: headers() }).then(r => r.ok ? r.json() : null)
      .then((d: Board | null) => setScope(!d || d.tabs.inbox > 0 ? "inbox" : d.tabs.free > 0 ? "dept" : d.tabs.mine > 0 ? "mine" : "inbox"))
      .catch(() => setScope("inbox"));
  }, []);

  React.useEffect(() => {
    const t = setTimeout(() => { setSearch(text.trim()); setPage(1); }, 300);
    return () => clearTimeout(t);
  }, [text]);

  const load = React.useCallback(async (quiet = false) => {
    if (!scope) return;
    const id = ++req.current; // only the newest answer may be shown
    if (!quiet) setLoading(true);
    try {
      const p = new URLSearchParams({ scope, state, page: String(page), ...(search ? { search } : {}) });
      const r = await fetch(`${API}/tickets/board?${p}`, { headers: headers() });
      if (id !== req.current) return;
      if (!r.ok) { toast.error("تیکت‌ها دریافت نشد؛ دوباره تلاش کنید"); return; }
      const d = await r.json();
      if (id === req.current) setData(d);
    } catch {
      if (id === req.current) toast.error("تیکت‌ها دریافت نشد؛ اتصال اینترنت را بررسی کنید");
    } finally { if (id === req.current) setLoading(false); }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scope, state, page, search]);
  React.useEffect(() => { load(); }, [load]);

  const pick = (s: Scope) => {
    if (s === scope) return;
    setScope(s); setState("open"); setPage(1); setData(d => d && { ...d, rows: [], states: {} });
    window.history.replaceState(window.history.state, "", `?tab=${s}`); // so "back" from a ticket returns to the same tab
  };

  const claim = async (t: Row) => {
    setClaiming(t.id);
    try {
      const r = await fetch(`${API}/tickets/${t.id}/claim`, { method: "PATCH", headers: headers() });
      if (r.ok) toast.success(`تیکت #${fa(t.number)} به کارتابل شما رفت`);
      else toast.error((await r.json().catch(() => null))?.message || "تیکت برداشته نشد؛ دوباره تلاش کنید");
      await load(true);
    } catch { toast.error("تیکت برداشته نشد؛ اتصال اینترنت را بررسی کنید"); }
    finally { setClaiming(""); }
  };

  const tabs = TABS.filter(t => t.key !== "dept" || data?.tabs.hasDept);
  const badge = (k: Scope) => k === "inbox" ? data?.tabs.inbox : k === "mine" ? data?.tabs.mine : data?.tabs.free;
  const pages = Math.max(1, Math.ceil((data?.total ?? 0) / (data?.limit || 25)));
  const rows = data?.rows ?? [];

  return (
    <div className="max-w-5xl mx-auto p-4 space-y-4" dir="rtl">
      <div className="flex items-center justify-between gap-3 max-md:hidden">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-brand-500 flex items-center justify-center"><TicketCheck className="w-5 h-5 text-white" /></div>
          <div>
            <h1 className="text-xl font-bold text-theme-primary">تیکت‌های من</h1>
            <p className="text-sm text-theme-muted">{TABS.find(t => t.key === scope)?.note}</p>
          </div>
        </div>
        <Link href="/dashboard/tickets/new" className="flex items-center gap-2 px-4 py-2 rounded-xl bg-brand-600 hover:bg-brand-700 text-white text-sm font-medium">
          <Plus className="w-4 h-4" /> تیکت جدید
        </Link>
      </div>

      <div className="flex gap-1 p-1 rounded-2xl bg-theme-card border border-theme" role="tablist" aria-label="فهرست تیکت‌ها">
        {tabs.map(({ key, label, Icon }) => {
          const n = badge(key) ?? 0;
          const on = scope === key;
          return (
            <button key={key} type="button" role="tab" aria-selected={on} onClick={() => pick(key)}
              className={`flex-1 min-w-0 flex items-center justify-center gap-1.5 h-11 px-2 rounded-xl text-[13px] md:text-sm transition-colors ${on ? "bg-brand-600 text-white font-medium" : "text-theme-secondary hover:bg-theme-hover"}`}>
              <Icon className="w-4 h-4 shrink-0 max-sm:hidden" />
              <span className="truncate">{label}</span>
              {n > 0 && <span title={key === "dept" ? "بدون مسئول" : "باز"} className={`min-w-5 px-1.5 rounded-full text-[11px] leading-5 ${on ? "bg-white/20" : "bg-slate-500/15"}`}>{fa(n)}</span>}
            </button>
          );
        })}
      </div>

      {scope && (
        <div className="flex flex-col md:flex-row md:items-center gap-3">
          <div className="phone-scroll-row flex gap-2 md:flex-1" role="group" aria-label="وضعیت">
            {STATES[scope].map(s => (
              <button key={s.key} type="button" aria-pressed={state === s.key} onClick={() => { setState(s.key); setPage(1); }}
                className={`shrink-0 h-9 px-4 rounded-full text-[13px] border transition-colors ${state === s.key ? "border-brand-500 bg-brand-500/15 text-brand-700 dark:text-brand-400 font-medium" : "border-theme bg-theme-card text-theme-secondary hover:bg-theme-hover"}`}>
                {s.label}{(data?.states[s.key] ?? 0) > 0 && s.key !== "done" && <span className="ms-1.5 opacity-70">{fa(data!.states[s.key]!)}</span>}
              </button>
            ))}
          </div>
          <label className="flex items-center gap-2 h-10 px-3 rounded-xl bg-theme-card border border-theme md:w-72">
            <Search className="w-4 h-4 text-theme-muted shrink-0" />
            <input value={text} onChange={e => setText(e.target.value)} placeholder="شماره، موضوع یا نام شخص" aria-label="جستجوی تیکت"
              className="flex-1 min-w-0 bg-transparent text-sm text-theme-primary outline-none" />
          </label>
        </div>
      )}

      <div className="bg-theme-card border border-theme rounded-2xl overflow-hidden">
        {loading || !scope ? (
          <div className="flex items-center justify-center h-48"><Loader2 className="w-6 h-6 animate-spin text-brand-500" /></div>
        ) : rows.length === 0 ? (
          <div className="flex flex-col items-center gap-3 py-14 text-sm text-theme-muted">
            <TicketCheck className="w-9 h-9 opacity-30" />
            {search ? "تیکتی با این جستجو پیدا نشد" : EMPTY[scope][state]}
            {scope === "mine" && !search && state === "open" && <Link href="/dashboard/tickets/new" className="text-brand-600 dark:text-brand-400">ثبت تیکت جدید</Link>}
          </div>
        ) : (
          <ul>{rows.map(t => <TicketItem key={t.id} t={t} scope={scope} me={me} busy={claiming === t.id} onClaim={() => claim(t)} />)}</ul>
        )}
        {!loading && pages > 1 && (
          <div className="flex items-center justify-between px-4 py-2 border-t border-theme text-xs text-theme-muted">
            <span>{fa(data!.total)} تیکت</span>
            <div className="flex items-center gap-2">
              <button disabled={page <= 1} onClick={() => setPage(p => p - 1)} className="px-3 py-1.5 rounded-lg bg-theme-secondary border border-theme disabled:opacity-40">قبلی</button>
              <span>صفحه {fa(page)} از {fa(pages)}</span>
              <button disabled={page >= pages} onClick={() => setPage(p => p + 1)} className="px-3 py-1.5 rounded-lg bg-theme-secondary border border-theme disabled:opacity-40">بعدی</button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
