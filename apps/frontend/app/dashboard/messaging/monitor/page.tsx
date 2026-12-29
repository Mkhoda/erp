"use client";
import React from "react";
import { Eye, Search, Users, User, Paperclip, Trash2, Ticket } from "lucide-react";
import { hoverTime } from "../../../../lib/push";

const API = process.env.NEXT_PUBLIC_API_URL || "/api";
const h = () => ({ Authorization: `Bearer ${localStorage.getItem("token") || ""}` });
const fa = (n: number) => n.toLocaleString("fa-IR");
const when = (iso: string) => new Date(iso).toLocaleString("fa-IR", { dateStyle: "short", timeStyle: "short" });

export default function MonitorPage() {
  const [tab, setTab] = React.useState<"chat" | "tickets">("chat");
  return (
    <div dir="rtl">
      <div className="flex gap-1 px-4 sm:px-6 pt-4">
        {([["chat", "گفتگوها"], ["tickets", "تیکت‌ها"]] as const).map(([k, l]) => (
          <button key={k} onClick={() => setTab(k)} className={`px-4 py-1.5 rounded-lg text-sm font-semibold ${tab === k ? "bg-brand-600 text-white" : "text-theme-secondary hover:bg-theme-hover"}`}>{l}</button>
        ))}
      </div>
      {tab === "chat" ? <ChatMonitor /> : <TicketMonitor />}
    </div>
  );
}

function ChatMonitor() {
  const [q, setQ] = React.useState("");
  const [type, setType] = React.useState("");
  const [page, setPage] = React.useState(1);
  const [list, setList] = React.useState<{ total: number; pageSize: number; rows: any[] }>({ total: 0, pageSize: 30, rows: [] });
  const [loading, setLoading] = React.useState(false);
  const [error, setError] = React.useState("");
  const [sel, setSel] = React.useState<any>(null);
  const [view, setView] = React.useState<{ conversation: any; messages: any[]; hasMore: boolean } | null>(null);
  const [vLoading, setVLoading] = React.useState(false);

  const load = React.useCallback(async () => {
    setLoading(true); setError("");
    try {
      const qs = new URLSearchParams({ page: String(page), ...(q.trim() ? { q: q.trim() } : {}), ...(type ? { type } : {}) });
      const r = await fetch(`${API}/messaging/admin/conversations?${qs}`, { headers: h() });
      if (!r.ok) throw new Error(r.status === 403 ? "دسترسی فقط برای ادمین است" : "خطا در دریافت گفتگوها");
      setList(await r.json());
    } catch (e: any) { setError(e.message); } finally { setLoading(false); }
  }, [q, type, page]);
  React.useEffect(() => { const t = setTimeout(load, 250); return () => clearTimeout(t); }, [load]);

  const open = async (c: any) => {
    setSel(c); setView(null); setVLoading(true);
    try {
      const r = await fetch(`${API}/messaging/admin/conversations/${c.id}/messages`, { headers: h() });
      if (r.ok) setView(await r.json());
    } finally { setVLoading(false); }
  };
  const older = async () => {
    if (!sel || !view?.messages.length) return;
    const r = await fetch(`${API}/messaging/admin/conversations/${sel.id}/messages?before=${encodeURIComponent(view.messages[0].createdAt)}`, { headers: h() });
    if (r.ok) { const d = await r.json(); setView(v => v && ({ ...v, messages: [...d.messages, ...v.messages], hasMore: d.hasMore })); }
  };

  const title = (c: any) => c.type === "GROUP" ? (c.name || "گروه") : c.members.map((m: any) => m.name).join(" ⇄ ");
  const pages = Math.max(1, Math.ceil(list.total / list.pageSize));

  return (
    <div dir="rtl" className="p-4 sm:p-6 space-y-4">
      <div className="flex items-center gap-2">
        <Eye className="w-5 h-5 text-brand-500" />
        <h1 className="text-lg font-bold text-theme-primary">نظارت بر گفتگوها</h1>
        <span className="text-xs text-theme-muted">فقط مشاهده — باز کردن هر گفتگو در گزارش حسابرسی ثبت می‌شود</span>
      </div>
      <div className="grid grid-cols-1 lg:grid-cols-[360px_1fr] gap-4">
        <div className="bg-theme-card border border-theme rounded-2xl p-3 space-y-3 h-[72vh] flex flex-col">
          <div className="flex gap-2">
            <div className="relative flex-1">
              <Search className="w-4 h-4 absolute top-1/2 -translate-y-1/2 right-3 text-theme-muted" />
              <input value={q} onChange={e => { setQ(e.target.value); setPage(1); }} placeholder="نام فرد یا گروه…" className="input-theme text-sm pr-9 w-full" />
            </div>
            <select value={type} onChange={e => { setType(e.target.value); setPage(1); }} className="input-theme text-sm w-28">
              <option value="">همه</option><option value="DIRECT">خصوصی</option><option value="GROUP">گروهی</option>
            </select>
          </div>
          {error && <div className="text-sm text-red-600">{error}</div>}
          <div className="flex-1 overflow-y-auto space-y-1">
            {loading && !list.rows.length && <div className="text-sm text-theme-muted p-3">در حال بارگذاری…</div>}
            {!loading && !list.rows.length && !error && <div className="text-sm text-theme-muted p-3">گفتگویی یافت نشد</div>}
            {list.rows.map(c => (
              <button key={c.id} onClick={() => open(c)} className={`w-full text-right rounded-xl p-2.5 border transition ${sel?.id === c.id ? "border-brand-400 bg-brand-50 dark:bg-brand-950/30" : "border-transparent hover:bg-theme-hover"}`}>
                <div className="flex items-center gap-2 text-sm font-semibold text-theme-primary">
                  {c.type === "GROUP" ? <Users className="w-4 h-4 text-purple-500 shrink-0" /> : <User className="w-4 h-4 text-brand-500 shrink-0" />}
                  <span className="truncate">{title(c)}</span>
                  <span className="mr-auto text-[10px] text-theme-muted shrink-0">{fa(c.messageCount)} پیام</span>
                </div>
                {c.last && <div className="text-xs text-theme-muted truncate mt-1">{c.last.sender}: {c.last.content || "—"}</div>}
                <div className="text-[10px] text-theme-muted mt-0.5" title={hoverTime(c.updatedAt)}>{when(c.updatedAt)}</div>
              </button>
            ))}
          </div>
          <div className="flex items-center justify-between text-xs text-theme-muted">
            <button disabled={page <= 1} onClick={() => setPage(p => p - 1)} className="btn-theme-secondary px-2 py-1 rounded-lg disabled:opacity-40">قبلی</button>
            <span>{fa(page)} / {fa(pages)} — {fa(list.total)} گفتگو</span>
            <button disabled={page >= pages} onClick={() => setPage(p => p + 1)} className="btn-theme-secondary px-2 py-1 rounded-lg disabled:opacity-40">بعدی</button>
          </div>
        </div>

        <div className="bg-theme-card border border-theme rounded-2xl p-4 h-[72vh] flex flex-col">
          {!sel && <div className="m-auto text-sm text-theme-muted">یک گفتگو را انتخاب کنید</div>}
          {sel && (
            <>
              <div className="pb-3 mb-3 border-b border-theme">
                <div className="font-bold text-theme-primary">{title(sel)}</div>
                <div className="text-xs text-theme-muted mt-0.5">اعضا: {sel.members.map((m: any) => m.name).join("، ")}</div>
              </div>
              <div className="flex-1 overflow-y-auto space-y-2">
                {vLoading && <div className="text-sm text-theme-muted">در حال بارگذاری…</div>}
                {view?.hasMore && <button onClick={older} className="block mx-auto btn-theme-secondary px-3 py-1 rounded-lg text-xs">پیام‌های قدیمی‌تر</button>}
                {view?.messages.map(m => (
                  <div key={m.id} className={`rounded-xl p-2.5 text-sm border border-theme ${m.isDeleted ? "opacity-60" : ""}`}>
                    <div className="flex items-center gap-2 text-xs mb-1">
                      <span className="font-semibold text-theme-primary">{m.senderName}</span>
                      <span className="text-theme-muted" title={hoverTime(m.createdAt)}>{when(m.createdAt)}</span>
                      {m.isEdited && <span className="text-theme-muted">(ویرایش‌شده)</span>}
                      {m.isDeleted && <span className="flex items-center gap-1 text-red-600"><Trash2 className="w-3 h-3" />حذف‌شده توسط فرستنده</span>}
                    </div>
                    {m.replyTo && <div className="text-xs text-theme-muted border-r-2 border-theme pr-2 mb-1 truncate">پاسخ به {m.replyTo.sender.firstName} {m.replyTo.sender.lastName}: {m.replyTo.content || "فایل"}</div>}
                    {m.content && <div className="whitespace-pre-wrap break-words text-theme-primary">{m.content}</div>}
                    {m.attachments?.map((a: any) => (
                      <a key={a.id} href={a.url} target="_blank" rel="noreferrer" className="flex items-center gap-1 text-xs text-brand-600 mt-1"><Paperclip className="w-3 h-3" />{a.name}</a>
                    ))}
                  </div>
                ))}
                {view && !view.messages.length && <div className="text-sm text-theme-muted">پیامی ندارد</div>}
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

const T_STATUS: Record<string, string> = {
  OPEN: "باز", ASSIGNED: "ارجاع‌شده", IN_PROGRESS: "در حال انجام", WAITING_USER: "منتظر کاربر", USER_REPLIED: "پاسخ کاربر",
  RESOLVED: "حل‌شده", CLOSED: "بسته", CANCELLED: "لغو", REJECTED: "رد", REOPENED: "بازگشایی",
};
const fullName = (u?: any) => (u ? `${u.firstName || ""} ${u.lastName || ""}`.trim() : "—");

function TicketMonitor() {
  const [q, setQ] = React.useState("");
  const [status, setStatus] = React.useState("");
  const [overSla, setOverSla] = React.useState(false);
  const [page, setPage] = React.useState(1);
  const [data, setData] = React.useState<{ total: number; limit: number; rows: any[] }>({ total: 0, limit: 30, rows: [] });
  const [loading, setLoading] = React.useState(false);
  const [error, setError] = React.useState("");
  const [sel, setSel] = React.useState<any>(null);
  const [detail, setDetail] = React.useState<any>(null);

  const load = React.useCallback(async () => {
    setLoading(true); setError("");
    try {
      const qs = new URLSearchParams({ page: String(page), limit: "30", ...(q.trim() ? { search: q.trim() } : {}), ...(status ? { status } : {}), ...(overSla ? { isOverSla: "true" } : {}) });
      const r = await fetch(`${API}/tickets?${qs}`, { headers: h() });
      if (!r.ok) throw new Error("خطا در دریافت تیکت‌ها");
      setData(await r.json());
    } catch (e: any) { setError(e.message); } finally { setLoading(false); }
  }, [q, status, overSla, page]);
  React.useEffect(() => { const t = setTimeout(load, 250); return () => clearTimeout(t); }, [load]);

  const open = async (t: any) => {
    setSel(t); setDetail(null);
    const r = await fetch(`${API}/tickets/${t.id}`, { headers: h() });
    if (r.ok) setDetail(await r.json());
  };
  const pages = Math.max(1, Math.ceil(data.total / data.limit));
  const title = (t: any) => t.title || t.category?.name || "تیکت";

  return (
    <div className="p-4 sm:p-6 space-y-4">
      <div className="flex items-center gap-2">
        <Ticket className="w-5 h-5 text-brand-500" />
        <h1 className="text-lg font-bold text-theme-primary">نظارت بر تیکت‌ها</h1>
        <span className="text-xs text-theme-muted">همه‌ی تیکت‌ها با یادداشت‌های داخلی؛ برای اقدام، تیکت را باز کنید</span>
      </div>
      <div className="grid grid-cols-1 lg:grid-cols-[380px_1fr] gap-4">
        <div className="bg-theme-card border border-theme rounded-2xl p-3 space-y-3 h-[72vh] flex flex-col">
          <div className="flex gap-2">
            <div className="relative flex-1">
              <Search className="w-4 h-4 absolute top-1/2 -translate-y-1/2 right-3 text-theme-muted" />
              <input value={q} onChange={e => { setQ(e.target.value); setPage(1); }} placeholder="شماره، عنوان، متن یا درخواست‌دهنده…" className="input-theme text-sm pr-9 w-full" />
            </div>
            <select value={status} onChange={e => { setStatus(e.target.value); setPage(1); }} className="input-theme text-sm w-28">
              <option value="">همه</option>
              {Object.entries(T_STATUS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </select>
          </div>
          <label className="flex items-center gap-2 text-xs text-theme-secondary"><input type="checkbox" checked={overSla} onChange={e => { setOverSla(e.target.checked); setPage(1); }} /> فقط خارج از SLA</label>
          {error && <div className="text-sm text-red-600">{error}</div>}
          <div className="flex-1 overflow-y-auto space-y-1">
            {loading && !data.rows.length && <div className="text-sm text-theme-muted p-3">در حال بارگذاری…</div>}
            {!loading && !data.rows.length && !error && <div className="text-sm text-theme-muted p-3">تیکتی یافت نشد</div>}
            {data.rows.map(t => (
              <button key={t.id} onClick={() => open(t)} className={`w-full text-right rounded-xl p-2.5 border transition ${sel?.id === t.id ? "border-brand-400 bg-brand-50 dark:bg-brand-950/30" : "border-transparent hover:bg-theme-hover"}`}>
                <div className="flex items-center gap-2 text-sm font-semibold text-theme-primary">
                  <span className="text-theme-muted text-xs shrink-0">#{fa(t.number)}</span>
                  <span className="truncate">{title(t)}</span>
                  {t.isOverSla && <span className="text-[10px] text-red-600 shrink-0">خارج از SLA</span>}
                  <span className="mr-auto text-[10px] px-1.5 py-0.5 rounded-full bg-theme-secondary text-theme-secondary shrink-0">{T_STATUS[t.status] || t.status}</span>
                </div>
                <div className="text-xs text-theme-muted mt-1 truncate">{fullName(t.requester)} ← {t.department?.name || "—"}{t.assignee ? ` · مسئول: ${fullName(t.assignee)}` : ""}</div>
                <div className="text-[10px] text-theme-muted mt-0.5" title={hoverTime(t.updatedAt)}>{fa(t._count?.comments ?? 0)} پاسخ · {when(t.updatedAt)}</div>
              </button>
            ))}
          </div>
          <div className="flex items-center justify-between text-xs text-theme-muted">
            <button disabled={page <= 1} onClick={() => setPage(p => p - 1)} className="btn-theme-secondary px-2 py-1 rounded-lg disabled:opacity-40">قبلی</button>
            <span>{fa(page)} / {fa(pages)} — {fa(data.total)} تیکت</span>
            <button disabled={page >= pages} onClick={() => setPage(p => p + 1)} className="btn-theme-secondary px-2 py-1 rounded-lg disabled:opacity-40">بعدی</button>
          </div>
        </div>

        <div className="bg-theme-card border border-theme rounded-2xl p-4 h-[72vh] flex flex-col">
          {!sel && <div className="m-auto text-sm text-theme-muted">یک تیکت را انتخاب کنید</div>}
          {sel && (
            <>
              <div className="pb-3 mb-3 border-b border-theme flex items-start gap-3">
                <div className="flex-1">
                  <div className="font-bold text-theme-primary">#{fa(sel.number)} — {title(sel)}</div>
                  <div className="text-xs text-theme-muted mt-0.5">{fullName(sel.requester)} · {sel.department?.name} · {T_STATUS[sel.status] || sel.status}</div>
                </div>
                <a href={`/dashboard/tickets/${sel.id}`} className="btn-theme-primary px-3 py-1.5 rounded-lg text-xs shrink-0">باز کردن برای اقدام</a>
              </div>
              <div className="flex-1 overflow-y-auto space-y-2">
                {!detail && <div className="text-sm text-theme-muted">در حال بارگذاری…</div>}
                {detail && (
                  <div className="rounded-xl p-2.5 text-sm border border-theme">
                    <div className="text-xs mb-1 font-semibold text-theme-primary">{fullName(detail.requester)} <span className="font-normal text-theme-muted" title={hoverTime(detail.createdAt)}>{when(detail.createdAt)}</span></div>
                    <div className="whitespace-pre-wrap break-words text-theme-primary">{detail.description}</div>
                    {detail.attachments?.map((a: any) => <a key={a.id} href={`${API.replace("/api", "")}${a.url}`} target="_blank" rel="noreferrer" className="flex items-center gap-1 text-xs text-brand-600 mt-1"><Paperclip className="w-3 h-3" />{a.name || "پیوست"}</a>)}
                  </div>
                )}
                {detail?.comments?.map((c: any) => (
                  <div key={c.id} className={`rounded-xl p-2.5 text-sm border ${c.isInternal ? "border-amber-300 bg-amber-50 dark:bg-amber-950/20" : "border-theme"}`}>
                    <div className="flex items-center gap-2 text-xs mb-1">
                      <span className="font-semibold text-theme-primary">{fullName(c.author)}</span>
                      <span className="text-theme-muted" title={hoverTime(c.createdAt)}>{when(c.createdAt)}</span>
                      {c.isInternal && <span className="text-amber-700">یادداشت داخلی</span>}
                    </div>
                    <div className="whitespace-pre-wrap break-words text-theme-primary">{c.content}</div>
                    {c.attachments?.map((a: any) => <a key={a.id} href={`${API.replace("/api", "")}${a.url}`} target="_blank" rel="noreferrer" className="flex items-center gap-1 text-xs text-brand-600 mt-1"><Paperclip className="w-3 h-3" />{a.name || "پیوست"}</a>)}
                  </div>
                ))}
                {detail && !detail.comments?.length && <div className="text-sm text-theme-muted">هنوز پاسخی ثبت نشده</div>}
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
