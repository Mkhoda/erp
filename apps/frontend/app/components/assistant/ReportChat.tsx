"use client";
import React from "react";
import { CheckCircle2, Loader2, Plus, SendHorizontal, Sparkles, Trash2 } from "lucide-react";
import Modal from "../ui/Modal";
import { callApi, fa } from "../settings/api";

type Entry = { taskId?: string; taskTitle: string; newTask: boolean; categoryId?: string; categoryName?: string; minutes: number; note: string };
type Turn = { role: "user" | "assistant"; content: string; entries?: Entry[]; report?: string; state?: "saving" | "saved" | "dropped" };

const inWords = (m: number) => [Math.floor(m / 60) && `${fa(Math.floor(m / 60))} ساعت`, m % 60 && `${fa(m % 60)} دقیقه`].filter(Boolean).join(" و ") || "صفر دقیقه";

/**
 * The work-report conversation. The first message is written here from the day's own numbers (no model
 * call); every proposal is a form the person can change, and only their click saves it.
 */
export default function ReportChat({ open, onClose, board, remaining, onSaved }: { open: boolean; onClose: () => void; board: any; remaining: number | null; onSaved: () => void }) {
  const [turns, setTurns] = React.useState<Turn[]>([]);
  const [text, setText] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const end = React.useRef<HTMLDivElement>(null);

  const date = board?.date;
  React.useEffect(() => { setTurns([]); setError(null); }, [date]);
  React.useEffect(() => { end.current?.scrollIntoView({ block: "end" }); }, [turns, busy, open]);
  if (!board) return null;

  const used = board.capacity.used as number;
  const day = date === board.today ? "امروز" : "این روز";
  const opening = remaining === null
    ? (used ? `برای ${day} ${inWords(used)} کار ثبت کرده‌اید. دیگر چه کارهایی انجام دادید؟` : `${day} چه کارهایی انجام دادید؟ ساده بنویسید، من مرتبش می‌کنم.`)
    : remaining === 0
      ? (used ? `همه زمان ${day} ثبت شده است. می‌خواهید گزارش را از روی کارهای ثبت‌شده بنویسم؟` : `هنوز کارکردی برای ${day} ثبت نشده که بشود زمانی به آن داد. می‌توانیم متن گزارش را بنویسیم.`)
      : used
        ? `از ${inWords(remaining + used)} کارکرد ${day}، ${inWords(used)} ثبت شده است. ${inWords(remaining)} باقی مانده را با چه کاری پر کنم؟`
        : `${inWords(remaining)} کارکرد دارید و هنوز کاری ثبت نشده است. چه کارهایی انجام دادید؟`;
  const starters = [
    ...(used ? [`گزارش ${day} را از روی کارهای ثبت‌شده بنویس`] : []),
    ...(remaining !== 0 ? ["کارهای روز قبل را ادامه دادم", "یک نمونه بنویس که چطور بگویم"] : []),
  ];

  async function send(content: string) {
    if (!content.trim() || busy) return;
    const next: Turn[] = [...turns, { role: "user", content: content.trim() }];
    setTurns(next); setText(""); setBusy(true); setError(null);
    try {
      const history = [{ role: "assistant", content: opening }, ...next].map(t => ({
        role: t.role,
        // The model has to know what happened to its earlier proposals
        content: t.content + ("entries" in t && (t as Turn).entries?.length ? `\n[پیشنهاد: ${(t as Turn).entries!.map(e => `${e.taskTitle} ${e.minutes} دقیقه`).join("، ")}؛ ${(t as Turn).state === "saved" ? "کاربر ثبت کرد" : "ثبت نشد"}]` : ""),
      }));
      const r = await callApi("/ai-assistant/report-chat", "POST", { date, messages: history });
      setTurns([...next, { role: "assistant", content: r.reply, entries: r.entries, report: r.report }]);
    } catch (e: any) { setTurns(turns); setText(content); setError(e.message); } finally { setBusy(false); }
  }

  const patch = (i: number, p: Partial<Turn>) => setTurns(l => l.map((t, k) => (k === i ? { ...t, ...p } : t)));

  async function save(i: number) {
    const t = turns[i];
    patch(i, { state: "saving" }); setError(null);
    let left = [...(t.entries ?? [])];
    let report = t.report;
    try {
      // One at a time: each counts against the day's remaining time, and what is saved leaves the list,
      // so trying again after an error never saves anything twice.
      while (left.length) {
        const e = left[0];
        let taskId = e.taskId;
        if (!taskId) {
          taskId = (await callApi("/work-log/me/tasks", "POST", { title: e.taskTitle, categoryId: e.categoryId })).id as string;
          left[0] = { ...e, taskId };
        }
        await callApi("/work-log/me/entries", "POST", { taskId, date, minutes: e.minutes, note: e.note });
        left = left.slice(1);
      }
      if (report) { await callApi("/work-log/me/report", "PUT", { date, content: report }); report = ""; }
      patch(i, { state: "saved" });
    } catch (e: any) { patch(i, { state: undefined, entries: left, report }); setError(e.message); }
    onSaved();
  }

  return (
    <Modal open={open} onClose={onClose} title="دستیار گزارش کار" subtitle="هر پیشنهاد فقط با تأیید شما ثبت می‌شود" size="lg" closeOnBackdrop={false}
      footer={
        <form onSubmit={e => { e.preventDefault(); send(text); }} className="flex items-end gap-2 w-full">
          <textarea rows={1} value={text} onChange={e => setText(e.target.value)} aria-label="پیام به دستیار" placeholder="مثلاً: دو ساعت جلسه پروژه بود، بعد گزارش مالی را تمام کردم"
            onKeyDown={e => { if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); send(text); } }}
            className="input-theme flex-1 text-sm resize-none max-h-32 [field-sizing:content]" />
          <button type="submit" disabled={busy || !text.trim()} aria-label="فرستادن" className="flex items-center justify-center w-11 h-11 shrink-0 rounded-xl bg-brand-600 hover:bg-brand-700 text-white disabled:opacity-50"><SendHorizontal className="w-5 h-5 -scale-x-100" /></button>
        </form>
      }>
      <div className="space-y-4 min-h-[45vh]" aria-live="polite">
        <Bubble><span>{opening}</span></Bubble>
        {turns.length === 0 && starters.length > 0 && (
          <div className="flex flex-wrap gap-2 pr-10">
            {starters.map(s => <button key={s} type="button" onClick={() => send(s)} className="h-10 px-4 rounded-full border border-theme text-sm text-theme-primary hover:bg-theme-hover">{s}</button>)}
          </div>
        )}
        {turns.map((t, i) => t.role === "user"
          ? <p key={i} className="mr-auto w-fit max-w-[85%] rounded-2xl rounded-bl-md bg-brand-600 px-4 py-2.5 text-sm leading-7 text-white whitespace-pre-wrap">{t.content}</p>
          : (
            <Bubble key={i}>
              <span>{t.content}</span>
              {(t.entries?.length || t.report) && t.state !== "dropped" ? <Proposal turn={t} onChange={p => patch(i, p)} onSave={() => save(i)} /> : null}
              {t.state === "dropped" && <span className="block mt-1 text-xs text-theme-muted">این پیشنهاد کنار گذاشته شد.</span>}
            </Bubble>
          ))}
        {busy && <Bubble><span className="flex items-center gap-2 text-theme-muted"><Loader2 className="w-4 h-4 animate-spin" />در حال نوشتن...</span></Bubble>}
        {error && <p role="alert" className="rounded-xl border border-red-500/40 bg-red-500/10 px-4 py-3 text-sm leading-7 text-red-700 dark:text-red-300">{error}</p>}
        <div ref={end} />
      </div>
    </Modal>
  );
}

const Bubble = ({ children }: { children: React.ReactNode }) => (
  <div className="flex items-start gap-2.5">
    <span className="flex items-center justify-center w-8 h-8 mt-0.5 rounded-full bg-brand-500/15 text-brand-700 dark:text-brand-400 shrink-0"><Sparkles className="w-4 h-4" /></span>
    <div className="flex-1 min-w-0 pt-1 text-sm leading-7 text-theme-primary whitespace-pre-wrap">{children}</div>
  </div>
);

function Proposal({ turn, onChange, onSave }: { turn: Turn; onChange: (p: Partial<Turn>) => void; onSave: () => void }) {
  const entries = turn.entries ?? [];
  const locked = turn.state === "saving" || turn.state === "saved";
  const edit = (k: number, p: Partial<Entry>) => onChange({ entries: entries.map((e, n) => (n === k ? { ...e, ...p } : e)) });
  const total = entries.reduce((s, e) => s + e.minutes, 0);
  const empty = !entries.length && !turn.report?.trim();
  return (
    <div className="mt-3 rounded-2xl border border-theme bg-theme-card overflow-hidden whitespace-normal">
      <ul className="divide-y">
        {entries.map((e, k) => (
          <li key={k} className="px-4 py-3">
            <div className="flex items-center gap-2">
              <span className="flex-1 min-w-0 font-medium">{e.taskTitle}</span>
              {e.newTask && <span className="badge badge-info shrink-0"><Plus className="w-3 h-3 ml-0.5" />وظیفه تازه{e.categoryName ? ` در ${e.categoryName}` : ""}</span>}
              {!locked && <button type="button" aria-label={`برداشتن ${e.taskTitle}`} onClick={() => onChange({ entries: entries.filter((_, n) => n !== k) })} className="p-1.5 rounded-lg text-theme-muted hover:text-red-600"><Trash2 className="w-4 h-4" /></button>}
            </div>
            <div className="flex items-center gap-2 mt-2">
              <Amount label="ساعت" value={Math.floor(e.minutes / 60)} max={23} disabled={locked} onChange={h => edit(k, { minutes: h * 60 + (e.minutes % 60) })} />
              <Amount label="دقیقه" value={e.minutes % 60} max={59} disabled={locked} onChange={m => edit(k, { minutes: Math.floor(e.minutes / 60) * 60 + m })} />
            </div>
            <textarea rows={2} value={e.note} disabled={locked} aria-label="شرح کار" placeholder="شرح کار" onChange={ev => edit(k, { note: ev.target.value })} className="input-theme w-full mt-2 text-sm leading-7 resize-y [field-sizing:content] disabled:opacity-80" />
          </li>
        ))}
        {turn.report !== undefined && turn.report !== "" && (
          <li className="px-4 py-3">
            <span className="block mb-2 font-medium">گزارش کار روز</span>
            <textarea rows={5} value={turn.report} disabled={locked} aria-label="گزارش کار روز" onChange={ev => onChange({ report: ev.target.value })} className="input-theme w-full text-sm leading-7 resize-y [field-sizing:content] disabled:opacity-80" />
            {!locked && <span className="block mt-1 text-xs text-theme-muted">جای گزارش فعلی این روز را می‌گیرد.</span>}
          </li>
        )}
      </ul>
      <div className="flex flex-wrap items-center gap-2 px-4 py-3 border-t border-theme bg-theme-secondary">
        {turn.state === "saved" ? <span className="flex items-center gap-1.5 text-brand-700 dark:text-brand-400"><CheckCircle2 className="w-4 h-4" />ثبت شد</span> : <>
          <button type="button" onClick={onSave} disabled={locked || empty || entries.some(e => e.minutes <= 0)} className="btn-theme-primary text-sm disabled:opacity-50">
            {turn.state === "saving" ? "در حال ثبت..." : entries.length ? `ثبت ${inWords(total)}${turn.report ? " و گزارش" : ""}` : "ثبت گزارش"}
          </button>
          {!locked && <button type="button" onClick={() => onChange({ state: "dropped" })} className="px-3 py-2 rounded-lg text-sm text-theme-muted hover:bg-theme-hover">نمی‌خواهم</button>}
        </>}
      </div>
    </div>
  );
}

const Amount = ({ label, value, max, disabled, onChange }: { label: string; value: number; max: number; disabled?: boolean; onChange: (n: number) => void }) => (
  <label className="flex items-center gap-1.5 text-xs text-theme-muted">
    <input type="number" inputMode="numeric" min={0} max={max} dir="ltr" value={value} disabled={disabled} onChange={e => onChange(Math.min(max, Math.max(0, Math.round(Number(e.target.value) || 0))))} className="input-theme w-16! px-2! text-center text-sm" />{label}
  </label>
);
