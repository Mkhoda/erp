"use client";
// App-like frame of the dashboard on phones: header, bottom bar, "all pages" and "create" sheets, pull to refresh.
import React from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  ChevronRight, Fingerprint, Home, LayoutGrid, ListTodo, Loader2, LogOut, MessageCircle, Monitor, Moon, Plus,
  Search, Sun, Ticket, CalendarPlus, UserCog,
} from "lucide-react";
import Modal from "../ui/Modal";
import { useMenuPages } from "../TwoLayerSidebar";
import MENU, { type MenuItem, type Role } from "../../../lib/menu";
import { applyNavOverrides, useNavOverrides } from "../../../lib/navOverrides";
import { fireQuickAction, isPhone } from "../../../lib/phone-ui";

type Theme = "light" | "dark" | "system";
type Person = { firstName?: string; lastName?: string } | null;

const under = (pathname: string, page: string) => pathname === page || pathname.startsWith(page + "/");

/* ── Titles ── */

const EXTRA_TITLES: [RegExp, string][] = [
  [/^\/dashboard\/profile$/, "پروفایل"],
  [/^\/dashboard\/attendance\/records\/new$/, "ثبت ورود/خروج"],
  [/^\/dashboard\/tickets\/[^/]+$/, "جزئیات تیکت"],
  [/^\/dashboard\/assets\/[^/]+$/, "جزئیات دارایی"],
  [/^\/dashboard\/messaging\/admin$/, "تنظیمات پیام‌رسانی"],
];

function usePageTitle(pathname: string): string {
  const overrides = useNavOverrides();
  return React.useMemo(() => {
    const leaves = applyNavOverrides(MENU, overrides).flatMap((m: MenuItem) => m.children?.length ? m.children : [m]);
    const exact = leaves.find(l => l.page === pathname);
    if (exact) return exact.title;
    const extra = EXTRA_TITLES.find(([re]) => re.test(pathname));
    if (extra) return extra[1];
    const parent = leaves.filter(l => l.page && l.page !== "/dashboard" && under(pathname, l.page))
      .sort((a, b) => b.page!.length - a.page!.length)[0];
    return parent?.title ?? "";
  }, [overrides, pathname]);
}

/* ── Header ── */

// Opened from the bottom bar, so like in any app they have no "back" of their own.
const TAB_ROOTS = ["/dashboard/messaging", "/dashboard/attendance/my"];

export function MobileHeader({ me, bell }: { me: Person; bell: React.ReactNode }) {
  const pathname = usePathname() || "/dashboard";
  const router = useRouter();
  const title = usePageTitle(pathname);

  // In-app history, so "back" never leaves the app: with nothing to go back to it opens the parent page.
  const trail = React.useRef<string[]>([]);
  React.useEffect(() => {
    const t = trail.current;
    if (t[t.length - 1] === pathname) return;
    if (t[t.length - 2] === pathname) t.pop(); else t.push(pathname);
  }, [pathname]);
  const back = () => {
    if (trail.current.length > 1) { router.back(); return; }
    const parent = pathname.slice(0, pathname.lastIndexOf("/"));
    const known = MENU.some(m => m.page === parent || m.children?.some(c => c.page === parent));
    router.push(known ? parent : "/dashboard");
  };

  const home = pathname === "/dashboard";
  return (
    <header className="mobile-header md:hidden shrink-0 z-30 relative bg-theme-base">
      <div className="flex items-center gap-1 h-14 px-2">
        {home ? (
          <>
            <Link href="/dashboard/profile" aria-label="پروفایل"
              className="flex items-center justify-center w-10 h-10 mx-1 rounded-full bg-brand-500/15 text-brand-700 dark:text-brand-400 font-semibold shrink-0">
              {me?.firstName?.[0] || "؟"}
            </Link>
            <div className="flex-1 min-w-0 px-1">
              <div className="text-[11px] text-theme-muted leading-tight">
                {new Date().toLocaleDateString("fa-IR", { weekday: "long", month: "long", day: "numeric", timeZone: "Asia/Tehran" })}
              </div>
              <h1 className="text-[15px] font-semibold text-theme-primary truncate leading-snug">سلام، {me?.firstName || "همکار"}</h1>
            </div>
          </>
        ) : (
          <>
            {TAB_ROOTS.includes(pathname) ? <span className="w-2 shrink-0" /> : (
              <button type="button" onClick={back} aria-label="بازگشت"
                className="flex items-center justify-center w-10 h-10 rounded-full text-theme-primary active:bg-slate-500/10 shrink-0">
                <ChevronRight className="w-6 h-6" />
              </button>
            )}
            <div className="flex-1 min-w-0 text-[17px] font-semibold text-theme-primary truncate">{title}</div>
          </>
        )}
        <div id="m-header-actions" className="flex items-center shrink-0" />
        {bell}
      </div>
    </header>
  );
}

/* ── Bottom bar with its two sheets ── */

export function MobileNav({ me, role, roleLabel, allowedPages, counts, theme, onTheme, onLogout }: {
  me: Person; role: Role | null; roleLabel?: string; allowedPages: string[] | null; counts: Record<string, number>;
  theme: Theme; onTheme: (t: Theme) => void; onLogout: () => void;
}) {
  const pathname = usePathname() || "/dashboard";
  const router = useRouter();
  const [sheet, setSheet] = React.useState<null | "all" | "new">(null);
  React.useEffect(() => { setSheet(null); }, [pathname]);

  const can = (page: string) => (allowedPages ?? []).includes(page);
  // MANAGEMENT users have no attendance of their own; the daily list is their attendance page.
  const work = role === "MANAGEMENT" && can("/dashboard/attendance/records") ? "/dashboard/attendance/records" : "/dashboard/attendance/my";

  const tab = (page: string, label: string, Icon: React.ElementType, count = 0) => {
    const active = !sheet && (page === "/dashboard" ? pathname === page : under(pathname, page));
    return (
      <Link href={page} aria-current={active ? "page" : undefined}
        className={`flex flex-1 flex-col items-center justify-center gap-1 text-[11px] transition-colors ${active ? "text-brand-600 dark:text-brand-400 font-semibold" : "text-theme-muted"}`}>
        <span className="relative">
          <Icon className="w-[22px] h-[22px]" strokeWidth={active ? 2.25 : 1.75} />
          {count > 0 && <Badge n={count} />}
        </span>
        {label}
      </Link>
    );
  };

  const create = [
    { title: "درخواست مرخصی", note: "روزانه، ساعتی، استعلاجی یا ماموریت", Icon: CalendarPlus, page: "/dashboard/attendance/my", action: "leave", show: role !== "MANAGEMENT" },
    { title: "گزارش کار امروز", note: "وظایف، زمان و متن گزارش", Icon: ListTodo, page: "/dashboard/work-log/my", show: role !== "MANAGEMENT" },
    { title: "تیکت جدید", note: "درخواست از واحدهای دیگر", Icon: Ticket, page: "/dashboard/tickets/new", show: can("/dashboard/tickets/new") || can("/dashboard/tickets") },
    { title: "پیام جدید", note: "انتخاب همکار و شروع گفتگو", Icon: MessageCircle, page: "/dashboard/messaging", action: "message", show: true },
  ].filter(c => c.show);
  const go = (c: { page: string; action?: string }) => {
    setSheet(null);
    if (pathname === c.page) { if (c.action) fireQuickAction(c.action); return; }
    router.push(c.action ? `${c.page}?new=${c.action}` : c.page);
  };

  return (
    <>
      <nav aria-label="ناوبری پایین" className="mobile-tabbar md:hidden fixed inset-x-0 bottom-0 z-40 bg-theme-card rounded-t-[18px]">
        <div className="flex items-stretch h-16">
          {tab("/dashboard", "خانه", Home)}
          {tab(work, "کارکرد", Fingerprint)}
          <div className="flex flex-1 items-center justify-center">
            <button type="button" onClick={() => setSheet("new")} aria-label="ایجاد"
              className="flex items-center justify-center w-12 h-12 rounded-[14px] bg-brand-600 text-white active:scale-95 transition-transform">
              <Plus className="w-6 h-6" />
            </button>
          </div>
          {tab("/dashboard/messaging", "پیام", MessageCircle, counts.messaging)}
          <button type="button" onClick={() => setSheet("all")}
            className={`flex flex-1 flex-col items-center justify-center gap-1 text-[11px] ${sheet === "all" ? "text-brand-600 dark:text-brand-400 font-semibold" : "text-theme-muted"}`}>
            <span className="relative">
              <LayoutGrid className="w-[22px] h-[22px]" strokeWidth={1.75} />
              {(counts.announcements || 0) > 0 && <span className="absolute -top-0.5 -right-1 w-2 h-2 rounded-full bg-red-500" />}
            </span>
            همه
          </button>
        </div>
      </nav>

      <Modal open={sheet === "new"} onClose={() => setSheet(null)} title="ایجاد" closeOnBackdrop>
        <ul className="-mx-2">
          {create.map(c => (
            <li key={c.title}>
              <button type="button" onClick={() => go(c)} className="flex items-center gap-3 w-full px-2 py-3 rounded-2xl text-right active:bg-slate-500/10">
                <span className="flex items-center justify-center w-11 h-11 rounded-2xl bg-brand-500/15 text-brand-700 dark:text-brand-400 shrink-0"><c.Icon className="w-5 h-5" /></span>
                <span className="flex-1 min-w-0">
                  <span className="block text-[15px] font-medium text-theme-primary">{c.title}</span>
                  <span className="block text-xs text-theme-muted truncate">{c.note}</span>
                </span>
              </button>
            </li>
          ))}
        </ul>
      </Modal>

      <Modal open={sheet === "all"} onClose={() => setSheet(null)} title="همه‌ی بخش‌ها" closeOnBackdrop>
        <AllPages me={me} role={role} roleLabel={roleLabel} allowedPages={allowedPages} counts={counts} theme={theme} onTheme={onTheme}
          onLogout={onLogout} pathname={pathname} close={() => setSheet(null)} />
      </Modal>
    </>
  );
}

function Badge({ n }: { n: number }) {
  return (
    <span className="absolute -top-1.5 -right-2.5 flex items-center justify-center min-w-[17px] h-[17px] px-1 rounded-full bg-red-500 text-white text-[10px] font-bold leading-none">
      {n > 99 ? "۹۹+" : n.toLocaleString("fa-IR")}
    </span>
  );
}

const THEMES: { key: Theme; label: string; Icon: React.ElementType }[] = [
  { key: "light", label: "روشن", Icon: Sun },
  { key: "dark", label: "تاریک", Icon: Moon },
  { key: "system", label: "مثل گوشی", Icon: Monitor },
];

function AllPages({ me, role, roleLabel, allowedPages, counts, theme, onTheme, onLogout, pathname, close }: {
  me: Person; role: Role | null; roleLabel?: string; allowedPages: string[] | null; counts: Record<string, number>;
  theme: Theme; onTheme: (t: Theme) => void; onLogout: () => void; pathname: string; close: () => void;
}) {
  const [q, setQ] = React.useState("");
  const sections = useMenuPages(allowedPages, role);
  const needle = q.trim();
  const shown = sections
    .map(s => ({ ...s, items: s.items.filter(i => i.page !== "/dashboard") })) // home has its own tab
    .map(s => ({ ...s, items: needle ? s.items.filter(i => i.title.includes(needle) || (s.title || "").includes(needle)) : s.items }))
    .filter(s => s.items.length);

  return (
    <div className="space-y-5 min-h-[70dvh]">
      <label className="flex items-center gap-2 h-11 px-3.5 rounded-2xl bg-theme-secondary border border-theme">
        <Search className="w-4 h-4 text-theme-muted shrink-0" />
        <input value={q} onChange={e => setQ(e.target.value)} placeholder="جستجوی بخش" aria-label="جستجوی بخش"
          className="flex-1 min-w-0 bg-transparent text-sm text-theme-primary outline-none" />
      </label>

      {shown.length === 0 && <p className="py-8 text-center text-sm text-theme-muted">بخشی با این نام نیست.</p>}
      {shown.map(s => (
        <section key={s.title || "top"}>
          {s.title && <h4 className="mb-2.5 text-xs font-medium text-theme-muted">{s.title}</h4>}
          <div className="grid grid-cols-4 gap-x-2 gap-y-4">
            {s.items.map(i => {
              const active = pathname === i.page;
              return (
                <Link key={i.id} href={i.page!} onClick={close} className="flex flex-col items-center gap-1.5 active:opacity-60 transition-opacity">
                  <span className={`relative flex items-center justify-center w-[52px] h-[52px] rounded-2xl ${active ? "bg-brand-600 text-white" : "bg-brand-500/10 text-brand-700 dark:text-brand-400"}`}>
                    {i.icon && <i.icon className="w-[22px] h-[22px]" strokeWidth={1.75} />}
                    {counts[i.id] > 0 && <Badge n={counts[i.id]} />}
                  </span>
                  <span className="text-[11px] leading-4 text-center text-theme-secondary line-clamp-2">{i.title}</span>
                </Link>
              );
            })}
          </div>
        </section>
      ))}

      {!needle && (
        <section className="pt-4 border-t border-theme space-y-3">
          <Link href="/dashboard/profile" onClick={close} className="flex items-center gap-3 py-1">
            <span className="flex items-center justify-center w-11 h-11 rounded-full bg-brand-500/15 text-brand-700 dark:text-brand-400 font-semibold">{me?.firstName?.[0] || "؟"}</span>
            <span className="flex-1 min-w-0">
              <span className="block text-sm font-medium text-theme-primary truncate">{`${me?.firstName || ""} ${me?.lastName || ""}`.trim() || "حساب من"}</span>
              <span className="block text-xs text-theme-muted">{roleLabel}</span>
            </span>
            <UserCog className="w-5 h-5 text-theme-muted" />
          </Link>
          <div className="flex gap-1 p-1 rounded-2xl bg-theme-secondary" role="group" aria-label="ظاهر برنامه">
            {THEMES.map(t => (
              <button key={t.key} type="button" onClick={() => onTheme(t.key)} aria-pressed={theme === t.key}
                className={`flex-1 flex items-center justify-center gap-1.5 h-9 rounded-xl text-xs ${theme === t.key ? "bg-brand-600 text-white" : "text-theme-secondary"}`}>
                <t.Icon className="w-4 h-4" /> {t.label}
              </button>
            ))}
          </div>
          <button type="button" onClick={onLogout} className="flex items-center justify-center gap-2 w-full h-11 rounded-2xl text-sm text-red-600 dark:text-red-400 bg-red-500/10">
            <LogOut className="w-4 h-4" /> خروج از سیستم
          </button>
        </section>
      )}
    </div>
  );
}

/* ── Pull to refresh ── */

const PULL_AT = 70;

/**
 * Pulling the scroll area down from its top calls `onRefresh` (phones only). Off while something is typed on the
 * page (a refresh would drop it) and inside full-screen views that scroll on their own.
 */
export function PullToRefresh({ scroller, onRefresh }: { scroller: React.RefObject<HTMLElement | null>; onRefresh: () => void }) {
  const [pull, setPull] = React.useState(0);
  const [busy, setBusy] = React.useState(false);
  const cb = React.useRef(onRefresh);
  cb.current = onRefresh;

  React.useEffect(() => {
    const el = scroller.current;
    if (!el) return;
    let startY: number | null = null, startX = 0, dist = 0;
    const blocked = (t: EventTarget | null) => {
      if (!isPhone() || el.scrollTop > 0 || el.querySelector(".m-fill")) return true;
      for (const f of el.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>("textarea, input[type=text], input:not([type])")) if (f.value.trim()) return true;
      for (let n = t as HTMLElement | null; n && n !== el; n = n.parentElement) if (n.scrollTop > 0) return true;
      return false;
    };
    const start = (e: TouchEvent) => {
      startY = e.touches.length === 1 && el.contains(e.target as Node) && !blocked(e.target) ? e.touches[0].clientY : null;
      startX = e.touches[0].clientX; dist = 0;
    };
    const move = (e: TouchEvent) => {
      if (startY === null) return;
      const dy = e.touches[0].clientY - startY;
      if (dist === 0 && Math.abs(e.touches[0].clientX - startX) > Math.abs(dy)) { startY = null; return; } // sideways swipe
      dist = el.scrollTop > 0 ? 0 : Math.max(0, Math.min(dy * 0.45, PULL_AT + 20));
      setPull(dist);
    };
    const end = () => {
      if (startY === null) return;
      startY = null;
      setPull(0);
      if (dist < PULL_AT) return;
      setBusy(true);
      cb.current();
      setTimeout(() => setBusy(false), 700);
    };
    el.addEventListener("touchstart", start, { passive: true });
    el.addEventListener("touchmove", move, { passive: true });
    el.addEventListener("touchend", end);
    el.addEventListener("touchcancel", end);
    return () => {
      el.removeEventListener("touchstart", start);
      el.removeEventListener("touchmove", move);
      el.removeEventListener("touchend", end);
      el.removeEventListener("touchcancel", end);
    };
  }, [scroller]);

  if (!pull && !busy) return null;
  const y = busy ? 48 : pull;
  return (
    <div aria-hidden className="md:hidden absolute inset-x-0 top-0 z-20 flex justify-center pointer-events-none" style={{ transform: `translateY(${y - 36}px)` }}>
      <span className="flex items-center justify-center w-9 h-9 rounded-full bg-theme-card shadow-md text-brand-600 dark:text-brand-400">
        <Loader2 className={`w-4 h-4 ${busy ? "animate-spin" : ""}`} style={busy ? undefined : { transform: `rotate(${pull * 4}deg)`, opacity: Math.min(1, pull / PULL_AT) }} />
      </span>
    </div>
  );
}

/** Marks <body> while a text field has focus, so the bottom bar does not sit on top of the on-screen keyboard. */
export function useTypingFlag() {
  React.useEffect(() => {
    let t: ReturnType<typeof setTimeout> | undefined;
    const typed = (n: EventTarget | null) => n instanceof HTMLElement &&
      n.matches("textarea, [contenteditable=true], input:not([type=checkbox]):not([type=radio]):not([type=file]):not([type=button]):not([type=color]):not([type=range])");
    const on = (e: FocusEvent) => { if (typed(e.target)) { clearTimeout(t); document.body.dataset.typing = "1"; } };
    // Delayed: bringing the bar back at once would move the button being tapped from under the finger.
    const off = () => { clearTimeout(t); t = setTimeout(() => { delete document.body.dataset.typing; }, 250); };
    document.addEventListener("focusin", on);
    document.addEventListener("focusout", off);
    return () => { clearTimeout(t); document.removeEventListener("focusin", on); document.removeEventListener("focusout", off); };
  }, []);
}
