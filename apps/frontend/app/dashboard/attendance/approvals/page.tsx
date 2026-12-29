"use client";
import React from "react";
import { Loader2, CheckCircle2, XCircle, ClipboardCheck, ArrowLeftRight } from "lucide-react";
import Modal from "../../../components/ui/Modal";
import JalaliDatePicker from "../../../components/ui/JalaliDatePicker";
import { Initials, PhoneChips, PhoneFilters } from "../../../components/mobile/PhoneParts";
import { pageTitle } from "../../../../lib/branding";

const API = process.env.NEXT_PUBLIC_API_URL || "/api";
const STATUS_FA: Record<string,string> = { LEAVE:"مرخصی", SICK_LEAVE:"استعلاجی", MISSION:"ماموریت", REMOTE_WORK:"دورکاری", PRESENT:"حاضر", LATE:"تاخیر", EARLY_LEAVE:"تعجیل", ABSENT:"غیبت", INCOMPLETE:"ناقص", HOLIDAY:"تعطیل رسمی", COMPANY_HOLIDAY:"تعطیل شرکت", WEEKEND:"آخر هفته" };
const TYPE_FA: Record<string,string> = { CHECK_IN_FIX:"اصلاح ورود", CHECK_OUT_FIX:"اصلاح خروج", FULL_DAY_FIX:"اصلاح ساعت", EXPLANATION:"توضیح", LEAVE:"مرخصی/ماموریت" };
const REQ_STATUS_FA: Record<string,string> = { PENDING:"در انتظار", APPROVED:"تایید شده", REJECTED:"رد شده" };
const faDate = (g: string) => new Date(g).toLocaleDateString("fa-IR", { timeZone:"UTC" });
const faTime = (iso: string | null) => iso ? new Date(iso).toLocaleTimeString("fa-IR", { hour:"2-digit", minute:"2-digit", timeZone:"Asia/Tehran", hour12:false }) : "—";
const faStamp = (iso: string) => new Date(iso).toLocaleString("fa-IR", { dateStyle: "short", timeStyle: "short", timeZone: "Asia/Tehran" });
const fmtMin = (m: number) => `${Math.floor((m || 0) / 60).toLocaleString("fa-IR", { useGrouping: false })}:${((m || 0) % 60).toLocaleString("fa-IR", { minimumIntegerDigits: 2 })}`;
// A root-relative /uploads/... path needs the site origin prefixed, not the API base (.../api has no static mount there).
const attachmentUrl = (raw: string) => raw.startsWith("http") ? raw : `${typeof window !== "undefined" ? window.location.origin : ""}${raw}`;

export default function ApprovalsPage() {
  React.useEffect(() => { document.title = pageTitle("صف تایید حضور"); }, []);
  const token = typeof window !== "undefined" ? localStorage.getItem("token") : null;
  const h = { Authorization: `Bearer ${token}`, "Content-Type": "application/json" };

  const [rows, setRows] = React.useState<any[]>([]);
  const [statusF, setStatusF] = React.useState("PENDING");
  const [typeF, setTypeF] = React.useState("ALL");
  const [search, setSearch] = React.useState("");
  const [dateFrom, setDateFrom] = React.useState("");
  const [dateTo, setDateTo] = React.useState("");
  const [sickOnly, setSickOnly] = React.useState(false);
  const [attF, setAttF] = React.useState<"" | "with" | "without">("");
  const [sortK, setSortK] = React.useState<null | "name" | "date" | "type" | "status">(null);
  const [sortDir, setSortDir] = React.useState<"asc" | "desc">("asc");
  const [loading, setLoading] = React.useState(true);
  const [busy, setBusy] = React.useState<string | null>(null);
  const [sel, setSel] = React.useState<any>(null); // { req, day }
  const [note, setNote] = React.useState("");
  const [force, setForce] = React.useState(false); // admin: approve sick leave even past the balance
  const [picked, setPicked] = React.useState<Set<string>>(new Set());
  const [bulkMsg, setBulkMsg] = React.useState<string[]>([]);
  React.useEffect(() => { setPicked(new Set()); }, [statusF, sickOnly, attF]);

  const load = React.useCallback(async () => {
    setLoading(true);
    try {
      const p = new URLSearchParams({ status: statusF });
      if (sickOnly) p.set("sick", "1");
      if (attF) p.set("attachment", attF);
      const r = await fetch(`${API}/attendance/requests?${p}`, { headers: h }).then(x => x.ok ? x.json() : []);
      setRows(Array.isArray(r) ? r : []);
    } finally { setLoading(false); }
    // eslint-disable-next-line
  }, [statusF, sickOnly, attF]);
  React.useEffect(() => { load(); }, [load]);

  function thSort(k: NonNullable<typeof sortK>) {
    if (sortK === k) setSortDir(d => d === "asc" ? "desc" : "asc");
    else { setSortK(k); setSortDir("asc"); }
  }
  const arrow = (k: string) => sortK === k ? (sortDir === "asc" ? " ↑" : " ↓") : "";

  const noticeNote = (q: any) => q.noticeDaysBefore == null ? "" : q.noticeDaysBefore >= 0 ? `ثبت ${q.noticeDaysBefore.toLocaleString("fa-IR")} روز قبل` : `ثبت ${(-q.noticeDaysBefore).toLocaleString("fa-IR")} روز بعد از روز مرخصی`;
  const reqTypeLabel = (q: any) => {
    if (q.targetStatus) return STATUS_FA[q.targetStatus] || q.targetStatus;
    if (q.type === "LEAVE" && q.leaveMinutes) return q.isSickLeave ? "استعلاجی (ساعتی)" : "مرخصی ساعتی";
    return TYPE_FA[q.type] || q.type;
  };

  // An hourly leave request carries a leave window, not check-in/check-out times.
  const isHourlyLeave = (q: any) => !!q.leaveMinutes && !q.targetStatus;

  const filteredRows = React.useMemo(() => {
    let arr = rows;
    if (typeF !== "ALL") arr = arr.filter(q => q.type === typeF);
    if (sickOnly) arr = arr.filter(q => q.isSickLeave);
    if (dateFrom) arr = arr.filter(q => q.gregDate.slice(0, 10) >= dateFrom);
    if (dateTo) arr = arr.filter(q => q.gregDate.slice(0, 10) <= dateTo);
    const s = search.trim().toLowerCase();
    if (s) {
      arr = arr.filter(q => {
        const name = q.user ? `${q.user.firstName || ""} ${q.user.lastName || ""}` : "";
        return name.toLowerCase().includes(s)
          || (q.user?.phone || "").includes(s)
          || (q.user?.attendanceCardNo || "").toLowerCase().includes(s);
      });
    }
    if (sortK) {
      const key = (q: any) => sortK === "name" ? (q.user ? `${q.user.firstName || ""} ${q.user.lastName || ""}` : "")
        : sortK === "date" ? q.gregDate
        : sortK === "type" ? reqTypeLabel(q)
        : (q.status || "");
      arr = [...arr].sort((a, b) => {
        const va = key(a), vb = key(b);
        return sortDir === "asc" ? (va > vb ? 1 : va < vb ? -1 : 0) : (va < vb ? 1 : va > vb ? -1 : 0);
      });
    }
    return arr;
  }, [rows, search, typeF, sortK, sortDir, dateFrom, dateTo, sickOnly]);

  async function openRow(q: any) {
    setNote(""); setForce(false); setSel({ req: q, day: null });
    const date = q.gregDate.slice(0, 10);
    const d = await fetch(`${API}/attendance/records/day?userId=${q.userId}&date=${date}`, { headers: h }).then(r => r.ok ? r.json() : null).catch(() => null);
    setSel({ req: q, day: d?.day || null });
  }

  async function decide(id: string, decision: "APPROVE" | "REJECT") {
    if (decision === "REJECT" && !note.trim()) { needNote(); return; }
    setBusy(id);
    try {
      const res = await fetch(`${API}/attendance/requests/${id}/decision`, { method: "PATCH", headers: h, body: JSON.stringify({ decision, note: note || undefined, force: force || undefined }) });
      if (!res.ok) { const e = await res.json().catch(() => ({})); alert(e.message || "خطا در ثبت تصمیم"); return; }
      setSel(null);
      await load();
    } finally { setBusy(null); }
  }

  // A rejection needs a reason: the person sees it next to the request.
  const [noteMissing, setNoteMissing] = React.useState(false);
  function needNote() { setNoteMissing(true); document.getElementById(sel ? "decision-note" : "bulk-note")?.focus(); }
  React.useEffect(() => { setNoteMissing(false); }, [note, sel?.req?.id]);

  // Range / multi-select decision: every pending request currently listed (so the date range, search and
  // type filters above define the range) or just the ticked rows.
  const pendingShown = filteredRows.filter(q => q.status === "PENDING");
  const toggle = (id: string) => setPicked(s => { const n = new Set(s); n.has(id) ? n.delete(id) : n.add(id); return n; });
  async function decideBulk(decision: "APPROVE" | "REJECT") {
    const ids = [...picked];
    if (!ids.length) return;
    if (decision === "REJECT" && !note.trim()) { needNote(); return; }
    if (!confirm(`${decision === "APPROVE" ? "تایید" : "رد"} ${ids.length.toLocaleString("fa-IR")} درخواست؟`)) return;
    setBusy("bulk"); setBulkMsg([]);
    try {
      const res = await fetch(`${API}/attendance/requests/decision-bulk`, { method: "PATCH", headers: h, body: JSON.stringify({ ids, decision, note: note || undefined, force: force || undefined }) });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) { alert(d.message || "خطا در ثبت تصمیم گروهی"); return; }
      const byId = new Map(rows.map(q => [q.id, q]));
      setBulkMsg([`${(d.ok || 0).toLocaleString("fa-IR")} درخواست ثبت شد${d.failed ? ` — ${d.failed.toLocaleString("fa-IR")} مورد انجام نشد:` : "."}`,
        ...(d.results || []).filter((r: any) => !r.ok).map((r: any) => { const q = byId.get(r.id); return `${q?.user ? q.user.firstName + " " + q.user.lastName : ""} ${q ? faDate(q.gregDate) : ""}: ${r.error}`; })]);
      setPicked(new Set()); setNote("");
      await load();
    } finally { setBusy(null); }
  }

  return (
    <div className="max-w-5xl mx-auto p-4 space-y-4" dir="rtl">
      <PhoneChips value={statusF} onChange={setStatusF}
        items={[{ key: "PENDING", label: "در انتظار" }, { key: "APPROVED", label: "تایید شده" }, { key: "REJECTED", label: "رد شده" }, { key: "ALL", label: "همه" }]} />
      <div className="flex flex-wrap items-center justify-between gap-3 max-md:hidden">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-brand-500 flex items-center justify-center"><ClipboardCheck className="w-5 h-5 text-white" /></div>
          <div><h1 className="text-xl font-bold text-theme-primary">صف تایید حضور</h1><p className="text-sm text-theme-muted">{filteredRows.length.toLocaleString("fa-IR")} از {rows.length.toLocaleString("fa-IR")} درخواست</p></div>
        </div>
        <PhoneFilters active={[search, typeF !== "ALL", dateFrom, dateTo, sickOnly, attF].filter(Boolean).length}>
        <div className="flex flex-wrap items-center gap-2">
          <input value={search} onChange={e => setSearch(e.target.value)} placeholder="جستجوی کارمند..." className="input-theme text-sm w-auto" />
          <select className="input-theme text-sm w-auto" value={typeF} onChange={e => setTypeF(e.target.value)}>
            <option value="ALL">همه انواع</option>
            <option value="CHECK_IN_FIX">اصلاح ورود</option>
            <option value="CHECK_OUT_FIX">اصلاح خروج</option>
            <option value="FULL_DAY_FIX">اصلاح ساعت</option>
            <option value="EXPLANATION">توضیح</option>
            <option value="LEAVE">مرخصی/ماموریت</option>
          </select>
          <select className="input-theme text-sm w-auto" value={statusF} onChange={e => setStatusF(e.target.value)}>
            <option value="PENDING">در انتظار</option>
            <option value="ALL">همه</option>
            <option value="APPROVED">تایید شده</option>
            <option value="REJECTED">رد شده</option>
          </select>
          <div className="flex items-center gap-1 text-sm text-theme-muted">
            <span>از</span>
            <JalaliDatePicker value={dateFrom} onChange={setDateFrom} className="input-theme text-sm w-36" />
          </div>
          <div className="flex items-center gap-1 text-sm text-theme-muted">
            <span>تا</span>
            <JalaliDatePicker value={dateTo} onChange={setDateTo} className="input-theme text-sm w-36" />
          </div>
          <label className="flex items-center gap-1.5 text-sm text-theme-primary cursor-pointer px-2">
            <input type="checkbox" checked={sickOnly} onChange={e => setSickOnly(e.target.checked)} />
            فقط استعلاجی
          </label>
          <select className="input-theme text-sm w-auto" value={attF} onChange={e => setAttF(e.target.value as any)}>
            <option value="">برگه مرخصی: همه</option>
            <option value="with">دارای برگه مرخصی</option>
            <option value="without">بدون برگه مرخصی</option>
          </select>
        </div>
        </PhoneFilters>
      </div>

      {statusF === "PENDING" && pendingShown.length > 0 && (
        <div className="flex flex-wrap items-center gap-2 px-4 py-2.5 rounded-xl bg-brand-500/10 border border-brand-500/30 text-sm">
          <button onClick={() => setPicked(new Set(pendingShown.map(q => q.id)))} className="text-xs px-3 py-1.5 rounded-lg bg-theme-secondary border border-theme text-theme-primary">انتخاب همه‌ی {pendingShown.length.toLocaleString("fa-IR")} درخواست (بازه‌ی فیلترشده)</button>
          {picked.size > 0 && <>
            <span className="text-theme-primary">{picked.size.toLocaleString("fa-IR")} انتخاب‌شده</span>
            <input id="bulk-note" value={note} onChange={e => setNote(e.target.value)} placeholder={noteMissing ? "دلیل رد را بنویسید" : "توضیح (برای رد الزامی)"} className={`input-theme text-xs !w-56 ${noteMissing ? "!border-red-500" : ""}`} />
            <label className="flex items-center gap-1 text-xs text-theme-muted cursor-pointer" title="فقط مدیر ارشد"><input type="checkbox" checked={force} onChange={e => setForce(e.target.checked)} /> تایید استعلاجی حتی بدون ظرفیت</label>
            <button onClick={() => setPicked(new Set())} className="text-xs text-theme-muted hover:underline mr-auto">لغو انتخاب</button>
            <button onClick={() => decideBulk("REJECT")} disabled={busy === "bulk"} className="flex items-center gap-1 px-3 py-1.5 rounded-lg bg-red-600 hover:bg-red-700 text-white text-xs disabled:opacity-50"><XCircle className="w-3.5 h-3.5" /> رد انتخاب‌شده‌ها</button>
            <button onClick={() => decideBulk("APPROVE")} disabled={busy === "bulk"} className="flex items-center gap-1 px-3 py-1.5 rounded-lg bg-green-600 hover:bg-green-700 text-white text-xs disabled:opacity-50">{busy === "bulk" ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <CheckCircle2 className="w-3.5 h-3.5" />} تایید انتخاب‌شده‌ها</button>
          </>}
        </div>
      )}
      {bulkMsg.length > 0 && (
        <div className="px-4 py-2.5 rounded-xl bg-amber-500/10 border border-amber-500/30 text-xs text-theme-primary space-y-0.5">
          {bulkMsg.map((m, i) => <div key={i}>{m}</div>)}
        </div>
      )}

      <div className="bg-theme-card border border-theme rounded-xl overflow-hidden">
        {loading ? <div className="flex items-center justify-center h-56"><Loader2 className="w-6 h-6 animate-spin text-brand-500" /></div> : (
          <>
          <ul className="md:hidden">
            {filteredRows.length === 0 && <li className="py-10 text-center text-sm text-theme-muted">درخواستی نیست</li>}
            {filteredRows.map(q => (
              <li key={q.id} className={`flex items-center gap-3 px-3 py-3 border-t border-theme first:border-t-0 ${picked.has(q.id) ? "bg-brand-500/10" : ""}`}>
                <button type="button" disabled={q.status !== "PENDING"} onClick={() => toggle(q.id)} aria-pressed={picked.has(q.id)} aria-label="انتخاب درخواست">
                  {picked.has(q.id)
                    ? <span className="flex items-center justify-center w-10 h-10 rounded-full bg-brand-600 text-white"><CheckCircle2 className="w-5 h-5" /></span>
                    : <Initials first={q.user?.firstName} last={q.user?.lastName} />}
                </button>
                <button type="button" onClick={() => openRow(q)} className="flex-1 min-w-0 text-right">
                  <span className="flex items-center gap-2">
                    <span className="flex-1 truncate text-[15px] font-medium text-theme-primary">{q.user ? `${q.user.firstName} ${q.user.lastName}` : "—"}</span>
                    <span className={`text-[11px] px-2 py-0.5 rounded-full shrink-0 ${q.status === "APPROVED" ? "bg-green-500/15 text-green-600" : q.status === "REJECTED" ? "bg-red-500/15 text-red-600" : "bg-amber-500/15 text-amber-600"}`}>{REQ_STATUS_FA[q.status] || q.status}</span>
                  </span>
                  <span className="block mt-0.5 text-xs text-theme-secondary">
                    {reqTypeLabel(q)}، {faDate(q.gregDate)}
                    {isHourlyLeave(q) && q.requestedIn && q.requestedOut ? `، ${faTime(q.requestedIn)} تا ${faTime(q.requestedOut)}` : ""}
                    {!isHourlyLeave(q) && (q.requestedIn || q.clearCheckIn) ? `، ورود ${q.clearCheckIn ? "حذف" : faTime(q.requestedIn)}` : ""}
                    {!isHourlyLeave(q) && (q.requestedOut || q.clearCheckOut) ? `، خروج ${q.clearCheckOut ? "حذف" : faTime(q.requestedOut)}` : ""}
                  </span>
                  {q.description && <span className="block mt-0.5 text-xs text-theme-muted truncate">{q.description}</span>}
                  {(q.isSickLeave || q.noticePenalty > 0) && (
                    <span className="flex flex-wrap gap-x-3 mt-0.5 text-[11px]">
                      {q.isSickLeave && <span className={q.attachment ? "text-green-600" : "text-red-600"}>{q.attachment ? "برگه‌ی مرخصی دارد" : "برگه‌ی مرخصی ندارد"}</span>}
                      {q.noticePenalty > 0 && <span className="text-red-600">{noticeNote(q)}، کسر {q.noticePenalty.toLocaleString("fa-IR")} امتیاز</span>}
                    </span>
                  )}
                </button>
              </li>
            ))}
          </ul>
          <div className="max-md:hidden overflow-x-auto">
            <table className="w-full text-sm text-center">
              <thead><tr className="text-theme-muted border-b border-theme bg-theme-secondary/30">
                <th className="py-2 px-2 w-8"><input type="checkbox" disabled={statusF !== "PENDING" || !pendingShown.length} checked={pendingShown.length > 0 && pendingShown.every(q => picked.has(q.id))} onChange={e => setPicked(e.target.checked ? new Set(pendingShown.map(q => q.id)) : new Set())} /></th>
                <th className="py-2 px-2 font-medium cursor-pointer hover:text-theme-primary" onClick={() => thSort("name")}>کارمند{arrow("name")}</th>
                <th className="px-2 font-medium cursor-pointer hover:text-theme-primary" onClick={() => thSort("date")}>تاریخ{arrow("date")}</th>
                <th className="px-2 font-medium cursor-pointer hover:text-theme-primary" onClick={() => thSort("type")}>نوع{arrow("type")}</th>
                <th className="px-2 font-medium">ورود</th><th className="px-2 font-medium">خروج</th><th className="px-2 font-medium">توضیح</th><th className="px-2 font-medium">برگه مرخصی</th>
                <th className="px-2 font-medium cursor-pointer hover:text-theme-primary" onClick={() => thSort("status")}>وضعیت{arrow("status")}</th>
                <th className="px-2 font-medium">اقدام</th>
              </tr></thead>
              <tbody>
                {filteredRows.length === 0 ? <tr><td colSpan={10} className="py-10 text-theme-muted">درخواستی نیست</td></tr> : filteredRows.map(q => (
                  <tr key={q.id} onClick={() => openRow(q)} className="border-b border-theme/40 hover:bg-theme-hover cursor-pointer">
                    <td className="px-2" onClick={e => e.stopPropagation()}><input type="checkbox" disabled={q.status !== "PENDING"} checked={picked.has(q.id)} onChange={() => toggle(q.id)} /></td>
                    <td className="py-1.5 px-2 text-theme-primary whitespace-nowrap">{q.user ? `${q.user.firstName} ${q.user.lastName}` : "—"}</td>
                    <td className="px-2 text-theme-muted" dir="ltr">{faDate(q.gregDate)}</td>
                    <td className="px-2 text-theme-muted">{reqTypeLabel(q)}{isHourlyLeave(q) && q.requestedIn && q.requestedOut && <div className="text-[11px] text-blue-600">از {faTime(q.requestedIn)} تا {faTime(q.requestedOut)}</div>}{q.noticeDaysBefore != null && <div className={`text-[10px] ${q.noticePenalty > 0 ? "text-red-600" : "text-green-600"}`}>{noticeNote(q)}{q.noticePenalty > 0 ? ` · کسر ${q.noticePenalty.toLocaleString("fa-IR")} امتیاز` : ""}</div>}</td>
                    <td className={`px-2 ${q.clearCheckIn ? "text-red-600 font-medium" : "text-theme-primary"}`} dir="ltr">{q.clearCheckIn ? "حذف" : isHourlyLeave(q) ? "—" : faTime(q.requestedIn)}</td>
                    <td className={`px-2 ${q.clearCheckOut ? "text-red-600 font-medium" : "text-theme-primary"}`} dir="ltr">{q.clearCheckOut ? "حذف" : isHourlyLeave(q) ? "—" : faTime(q.requestedOut)}</td>
                    <td className="px-2 text-theme-muted text-xs max-w-[180px] truncate" title={q.description}>{q.description || "—"}</td>
                    <td className="px-2" onClick={e => e.stopPropagation()}>
                      {q.attachment ? (
                        <a href={attachmentUrl(q.attachment)} target="_blank" rel="noopener noreferrer" title="مشاهده برگه مرخصی" className="inline-block">
                          <img src={attachmentUrl(q.attachment)} alt="برگه مرخصی" className="h-9 w-9 object-cover rounded border border-theme hover:opacity-80" />
                        </a>
                      ) : q.isSickLeave ? (
                        <span className="text-[11px] text-red-600">ندارد</span>
                      ) : <span className="text-theme-muted">—</span>}
                    </td>
                    <td className="px-2"><span className={`text-xs px-2 py-0.5 rounded-full ${q.status === "APPROVED" ? "bg-green-500/15 text-green-600" : q.status === "REJECTED" ? "bg-red-500/15 text-red-600" : "bg-amber-500/15 text-amber-600"}`}>{REQ_STATUS_FA[q.status] || q.status}</span></td>
                    <td className="px-2">
                      <button onClick={(e) => { e.stopPropagation(); openRow(q); }} className="inline-flex items-center gap-1 text-xs px-3 py-1.5 rounded-lg bg-theme-secondary border border-theme text-theme-primary hover:bg-theme-hover">
                        <ArrowLeftRight className="w-3.5 h-3.5" /> بررسی
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          </>
        )}
      </div>

      {/* Review modal: current vs requested */}
      <Modal
        open={!!sel}
        onClose={() => setSel(null)}
        title={sel ? `بررسی درخواست — ${sel.req.user ? `${sel.req.user.firstName} ${sel.req.user.lastName}` : ""}` : ""}
        subtitle={sel ? faDate(sel.req.gregDate) : undefined}
        size="md"
        footer={sel && sel.req.status === "PENDING" && (
          <div className="flex items-center justify-end gap-2">
            <button onClick={() => decide(sel.req.id, "REJECT")} disabled={busy === sel.req.id} className="flex items-center gap-1 px-4 py-2 rounded-lg bg-red-600 hover:bg-red-700 text-white text-sm disabled:opacity-50"><XCircle className="w-4 h-4" /> رد</button>
            <button onClick={() => decide(sel.req.id, "APPROVE")} disabled={busy === sel.req.id} className="flex items-center gap-1 px-4 py-2 rounded-lg bg-green-600 hover:bg-green-700 text-white text-sm disabled:opacity-50">{busy === sel.req.id ? <Loader2 className="w-4 h-4 animate-spin" /> : <CheckCircle2 className="w-4 h-4" />} تایید</button>
          </div>
        )}
      >
        {sel && (
          <div className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-6">
              <Row label="نوع" value={reqTypeLabel(sel.req)} />
              <Row label="روز" value={new Date(sel.req.gregDate).toLocaleDateString("fa-IR", { weekday: "long", timeZone: "UTC" })} />
              <Row label="واحد" value={sel.req.user?.department?.name || "—"} />
              <Row label="شماره کارت" value={sel.req.user?.attendanceCardNo || "—"} />
              <Row label="زمان ثبت" value={faStamp(sel.req.createdAt)} />
              {sel.req.leaveMinutes ? <Row label="مدت مرخصی" value={fmtMin(sel.req.leaveMinutes)} /> : null}
            </div>
            <div className="grid grid-cols-2 gap-3">
              {/* Current */}
              <div className="border border-theme rounded-lg p-3">
                <div className="text-xs font-semibold text-theme-secondary mb-2">وضعیت فعلی</div>
                <Row label="ورود" value={faTime(sel.day?.firstCheckIn)} />
                <Row label="خروج" value={faTime(sel.day?.lastCheckOut)} />
                <Row label="وضعیت" value={sel.day ? (STATUS_FA[sel.day.status] || sel.day.status) : "—"} />
                {sel.day && <>
                  <Row label="کارکرد" value={fmtMin(sel.day.workedMinutes)} />
                  {sel.day.delayMinutes > 0 && <Row label="تاخیر" value={fmtMin(sel.day.delayMinutes)} />}
                  {sel.day.earlyLeaveMinutes > 0 && <Row label="تعجیل" value={fmtMin(sel.day.earlyLeaveMinutes)} />}
                  {sel.day.deficitMinutes > 0 && <Row label="کسری" value={fmtMin(sel.day.deficitMinutes)} />}
                  {sel.day.leaveMinutes > 0 && <Row label={sel.day.autoConvertedLeave ? "مرخصی (خودکار)" : "مرخصی"} value={fmtMin(sel.day.leaveMinutes)} />}
                </>}
              </div>
              {/* Requested */}
              <div className="border border-brand-500/40 bg-brand-500/5 rounded-lg p-3">
                <div className="text-xs font-semibold text-brand-600 mb-2">درخواست</div>
                {isHourlyLeave(sel.req) ? (<>
                <Row label="مرخصی از" value={faTime(sel.req.requestedIn)} changed />
                <Row label="مرخصی تا" value={faTime(sel.req.requestedOut)} changed />
                <Row label="ورود و خروج" value="بدون تغییر" />
                </>) : (<>
                <Row label="ورود" value={sel.req.clearCheckIn ? "حذف رکورد" : sel.req.requestedIn ? faTime(sel.req.requestedIn) : "بدون تغییر"} changed={!!sel.req.requestedIn || sel.req.clearCheckIn} />
                <Row label="خروج" value={sel.req.clearCheckOut ? "حذف رکورد" : sel.req.requestedOut ? faTime(sel.req.requestedOut) : "بدون تغییر"} changed={!!sel.req.requestedOut || sel.req.clearCheckOut} />
                </>)}
                <Row label="وضعیت" value={sel.req.targetStatus ? STATUS_FA[sel.req.targetStatus] : "بدون تغییر"} changed={!!sel.req.targetStatus} />
              </div>
            </div>
            {sel.req.noticeDaysBefore != null && <div className={`text-sm ${sel.req.noticePenalty > 0 ? "text-red-600" : "text-green-600"}`}>{noticeNote(sel.req)}{sel.req.noticePenalty > 0 ? ` — در صورت تایید ${sel.req.noticePenalty.toLocaleString("fa-IR")} امتیاز منفی ثبت می‌شود` : " — بدون امتیاز منفی"}</div>}
            <div className="text-sm whitespace-pre-wrap break-words"><span className="text-theme-muted">توضیح کارمند: </span><span className="text-theme-primary">{sel.req.description || "ننوشته است"}</span></div>
            {sel.req.attachment && (
              <div>
                <div className="text-xs text-theme-muted mb-1">برگه مرخصی / مدرک پیوست‌شده (برای بزرگ‌نمایی کلیک کنید)</div>
                <a href={attachmentUrl(sel.req.attachment)} target="_blank" rel="noopener noreferrer">
                  <img src={attachmentUrl(sel.req.attachment)} alt="مدرک پیوست‌شده" className="max-h-48 rounded-lg border border-theme hover:opacity-90 transition-opacity" />
                </a>
              </div>
            )}
            {sel.req.status === "PENDING" ? (
              <div className="space-y-2">
                <label htmlFor="decision-note" className="block mb-1 text-theme-secondary text-xs">توضیح تصمیم <span className="text-red-500">(برای رد الزامی است و به کارمند نمایش داده می‌شود)</span></label>
                <textarea id="decision-note" rows={2} value={note} onChange={e => setNote(e.target.value)} className={`input-theme text-sm ${noteMissing ? "!border-red-500" : ""}`} placeholder="مثلاً مدرک ناقص است / با برنامه‌ی واحد تداخل دارد" />
                {noteMissing && <p className="text-xs text-red-600">برای رد درخواست، دلیل آن را بنویسید.</p>}
                {sel.req.isSickLeave && <label className="flex items-center gap-1.5 text-xs text-theme-muted cursor-pointer"><input type="checkbox" checked={force} onChange={e => setForce(e.target.checked)} /> تایید حتی در صورت نبود ظرفیت استعلاجی (فقط مدیر ارشد)</label>}
              </div>
            ) : (
              <div className={`text-sm rounded-lg p-3 space-y-1 ${sel.req.status === "REJECTED" ? "bg-red-500/10" : "bg-green-500/10"}`}>
                <div className="text-theme-primary">{REQ_STATUS_FA[sel.req.status] || sel.req.status}{sel.req.decidedByName ? ` توسط ${sel.req.decidedByName}` : ""}{sel.req.decidedAt ? ` — ${faStamp(sel.req.decidedAt)}` : ""}</div>
                <div className="text-theme-muted whitespace-pre-wrap break-words">{sel.req.status === "REJECTED" ? "دلیل رد" : "یادداشت"}: {sel.req.decisionNote || "ثبت نشده"}</div>
              </div>
            )}
          </div>
        )}
      </Modal>
    </div>
  );
}

function Row({ label, value, changed }: { label: string; value: string; changed?: boolean }) {
  return (
    <div className="flex items-center justify-between text-sm py-0.5">
      <span className="text-theme-muted text-xs">{label}</span>
      <span className={changed ? "text-brand-600 font-medium" : "text-theme-primary"} dir="ltr">{value}</span>
    </div>
  );
}
