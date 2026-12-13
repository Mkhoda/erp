"use client";
import React from "react";
import { Eye, Search, Users, User, Paperclip, Trash2 } from "lucide-react";
import { hoverTime } from "../../../../lib/push";

const API = process.env.NEXT_PUBLIC_API_URL || "/api";
const h = () => ({ Authorization: `Bearer ${localStorage.getItem("token") || ""}` });
const fa = (n: number) => n.toLocaleString("fa-IR");
const when = (iso: string) => new Date(iso).toLocaleString("fa-IR", { dateStyle: "short", timeStyle: "short" });

export default function ChatMonitorPage() {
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
        <Eye className="w-5 h-5 text-blue-500" />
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
              <button key={c.id} onClick={() => open(c)} className={`w-full text-right rounded-xl p-2.5 border transition ${sel?.id === c.id ? "border-blue-400 bg-blue-50 dark:bg-blue-950/30" : "border-transparent hover:bg-theme-hover"}`}>
                <div className="flex items-center gap-2 text-sm font-semibold text-theme-primary">
                  {c.type === "GROUP" ? <Users className="w-4 h-4 text-purple-500 shrink-0" /> : <User className="w-4 h-4 text-blue-500 shrink-0" />}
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
                      <a key={a.id} href={a.url} target="_blank" rel="noreferrer" className="flex items-center gap-1 text-xs text-blue-600 mt-1"><Paperclip className="w-3 h-3" />{a.name}</a>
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
