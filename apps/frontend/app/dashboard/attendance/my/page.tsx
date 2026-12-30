"use client";
import React from "react";
import { Loader2, Fingerprint, Pencil, AlertTriangle, Send, Hourglass, Eye, Paperclip, Upload, X, ChevronDown, Check } from "lucide-react";
import Modal from "../../../components/ui/Modal";
import TimeSelect from "../../../components/ui/TimeSelect";
import JalaliDatePicker from "../../../components/ui/JalaliDatePicker";
import JalaliPeriodPicker from "../../../components/ui/JalaliPeriodPicker";
import { jalaliToGregorian as j2iso, parseIso } from "../../../components/ui/jalali-calendar";
import { earlyExitNote, NOTE_TONE } from "../../../components/attendance/early-note";
import DayDetailModal from "../../../components/attendance/DayDetailModal";
import RequirementPanel from "../../../components/attendance/RequirementPanel";
import { PhoneChips, PhoneFilters, PhoneFold } from "../../../components/mobile/PhoneParts";
import { useQuickAction } from "../../../../lib/phone-ui";
import { pageTitle } from "../../../../lib/branding";

const API = process.env.NEXT_PUBLIC_API_URL || "/api";
const STATUS_FA: Record<string,string> = { PRESENT:"حاضر", LATE:"تاخیر", EARLY_LEAVE:"تعجیل", ABSENT:"غیبت", INCOMPLETE:"ناقص", LEAVE:"مرخصی", SICK_LEAVE:"استعلاجی", MISSION:"ماموریت", REMOTE_WORK:"دورکاری", HOLIDAY:"تعطیل", COMPANY_HOLIDAY:"تعطیل شرکت", WEEKEND:"آخر هفته", OFF_DUTY:"استراحت (شیفت)", WORKING:"در حال کار" };
const STATUS_CLS: Record<string,string> = { PRESENT:"bg-green-500/15 text-green-600", LATE:"bg-amber-500/15 text-amber-600", EARLY_LEAVE:"bg-yellow-500/15 text-yellow-600", ABSENT:"bg-red-500/15 text-red-600", INCOMPLETE:"bg-orange-500/15 text-orange-600", LEAVE:"bg-blue-500/15 text-blue-600", SICK_LEAVE:"bg-rose-500/15 text-rose-600", MISSION:"bg-violet-500/15 text-violet-600", REMOTE_WORK:"bg-cyan-500/15 text-cyan-600", HOLIDAY:"bg-slate-400/15 text-slate-500", COMPANY_HOLIDAY:"bg-slate-400/15 text-slate-500", WEEKEND:"bg-slate-300/20 text-slate-500", OFF_DUTY:"bg-slate-300/20 text-slate-500", WORKING:"bg-teal-500/15 text-teal-600" };
const TODAY_ISO = new Date().toISOString().slice(0, 10);
function liveStatus(r: any): string {
  if (r.status === "INCOMPLETE" && r.firstCheckIn && !r.lastCheckOut && r.gregDate?.slice(0, 10) === TODAY_ISO) return "WORKING";
  return r.status;
}
const REQ_STATUS_FA: Record<string,string> = { PENDING:"در انتظار", APPROVED:"تایید شده", REJECTED:"رد شده", MANAGER_APPROVED:"تایید مدیر", HR_APPROVED:"تایید HR" };
const faNum = (n: number) => (n ?? 0).toLocaleString("fa-IR");
const fmtDH = (days: number) => { const d = Math.floor(days); const h = Math.round((days - d) * 8); return h > 0 ? `${faNum(d)} روز و ${faNum(h)} ساعت` : `${faNum(d)} روز`; };
const toFa = (s: string) => s.replace(/[0-9]/g, (d) => "۰۱۲۳۴۵۶۷۸۹"[+d]);
const fmtMin = (m: number) => toFa(`${Math.floor(Math.abs(m||0)/60)}:${String(Math.abs(m||0)%60).padStart(2,"0")}`);
const faTime = (iso: string | null) => iso ? new Date(iso).toLocaleTimeString("fa-IR", { hour:"2-digit", minute:"2-digit", timeZone:"Asia/Tehran", hour12:false }) : "—";
const faDate = (g: string) => new Date(g).toLocaleDateString("fa-IR", { timeZone:"UTC" });
const faDOW  = (g: string) => new Date(g).toLocaleDateString("fa-IR", { weekday:"long", timeZone:"UTC" });
function toJalali(gy0: number, gm: number, gd: number) {
  const gdm = [0,31,59,90,120,151,181,212,243,273,304,334]; let jy: number, gy: number;
  if (gy0>1600){jy=979;gy=gy0-1600;}else{jy=0;gy=gy0-621;}
  const gy2=gm>2?gy+1:gy; let days=365*gy+Math.floor((gy2+3)/4)-Math.floor((gy2+99)/100)+Math.floor((gy2+399)/400)-80+gd+gdm[gm-1];
  jy+=33*Math.floor(days/12053);days%=12053;jy+=4*Math.floor(days/1461);days%=1461;
  if(days>365){jy+=Math.floor((days-1)/365);days=(days-1)%365;}
  const jm=days<186?1+Math.floor(days/31):7+Math.floor((days-186)/30);
  const jd=1+(days<186?days%31:(days-186)%30);return{jy,jm,jd};
}
const todayJ=()=>{const t=new Date();return toJalali(t.getFullYear(),t.getMonth()+1,t.getDate());};

// Minutes between two "HH:MM" clock times on the same day; null if incomplete/invalid.
function rangeMinutes(start?: string, end?: string): number | null {
  if (!start || !end) return null;
  const [sh, sm] = start.split(":").map(Number);
  const [eh, em] = end.split(":").map(Number);
  if ([sh, sm, eh, em].some(n => Number.isNaN(n))) return null;
  const diff = (eh * 60 + em) - (sh * 60 + sm);
  return diff > 0 ? diff : null;
}

// A root-relative /uploads/... path from the backend needs the site origin
// prefixed, NOT the API base (which is .../api and has no static mount there).
const attachmentUrl = (raw: string) => raw.startsWith("http") ? raw : `${typeof window !== "undefined" ? window.location.origin : ""}${raw}`;

const LEAVE_SRC_FA: Record<string, string> = { REQUEST: "ضمیمه درخواست", OVERRIDE: "ثبت توسط مدیر", SELF: "بارگذاری توسط شما" };
const jStr = (j: { jYear: number; jMonth: number; jDay: number }) =>
  toFa(`${j.jYear}/${String(j.jMonth).padStart(2, "0")}/${String(j.jDay).padStart(2, "0")}`);

/** Every leave / sick day of the Jalali year with its documents. Documents are view-only, except that a
 *  sick day without any document can get one uploaded (once). */
function LeaveDaysSection({ ledger, uploading, onUpload }: {
  ledger: any; uploading: string | null; onUpload: (date: string, file: File) => void;
}) {
  const days: any[] = ledger.days || [];
  const [open, setOpen] = React.useState(false);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)}
        className="w-full flex items-center justify-between gap-3 px-4 py-3 rounded-xl bg-theme-card border border-theme hover:bg-theme-hover transition-colors text-right">
        <span className="text-theme-primary font-semibold text-sm">روزهای مرخصی و استعلاجی سال {toFa(String(ledger.jYear))}</span>
        <span className="flex items-center gap-2 text-theme-muted text-xs">{faNum(days.length)} روز <Eye className="w-4 h-4" /></span>
      </button>
      <Modal open={open} onClose={() => setOpen(false)} size="xl"
        title={`روزهای مرخصی و استعلاجی سال ${toFa(String(ledger.jYear))}`} subtitle={`${faNum(days.length)} روز`}>
        <div className="border border-theme rounded-xl overflow-hidden">
      {days.length === 0 ? (
        <p className="p-4 text-sm text-theme-muted text-center">روز مرخصی یا استعلاجی در این سال ثبت نشده است</p>
      ) : (
        <div className="divide-y divide-theme">
          {days.map((d) => (
            <div key={d.date} className="p-3 flex flex-wrap items-start gap-3">
              <div className="min-w-[8rem]">
                <div className="text-theme-primary text-sm font-semibold">{jStr(d.jalali)}</div>
                <span className={`inline-block mt-0.5 text-[11px] px-1.5 py-0.5 rounded ${d.kind === "SICK" ? "bg-rose-500/10 text-rose-600" : "bg-brand-500/10 text-brand-600"}`}>
                  {d.kind === "SICK" ? "استعلاجی" : "مرخصی"} {d.fullDay ? "روزانه" : "ساعتی"}
                </span>
              </div>
              <div className="text-xs text-theme-muted min-w-[5rem] pt-1">{fmtMin(d.minutes)}</div>
              <div className="flex flex-wrap items-center gap-2 flex-1">
                {d.attachments.map((a: any) => (
                  <a key={a.url} href={attachmentUrl(a.url)} target="_blank" rel="noopener noreferrer" className="flex flex-col items-center gap-0.5">
                    <img src={attachmentUrl(a.url)} alt="برگه" className="h-16 w-16 object-cover rounded border border-theme hover:opacity-80" />
                    <span className="text-[10px] text-theme-muted">{LEAVE_SRC_FA[a.source]}{a.status === "PENDING" ? " · در انتظار تایید" : ""}</span>
                  </a>
                ))}
                {d.canUpload && (
                  <label className={`flex items-center gap-1.5 border-2 border-dashed border-rose-300 dark:border-rose-800 rounded-lg px-3 py-2 text-xs text-theme-muted ${uploading === d.date ? "opacity-60" : "cursor-pointer hover:bg-theme-hover"}`}>
                    {uploading === d.date ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Upload className="w-3.5 h-3.5" />}
                    {uploading === d.date ? "در حال بارگذاری..." : "بارگذاری برگه استعلاجی"}
                    <input type="file" accept="image/*" className="hidden" disabled={!!uploading}
                      onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) onUpload(d.date, f); }} />
                  </label>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
      <p className="px-4 py-2 text-[11px] text-theme-muted bg-theme-secondary border-t border-theme">
        برگه‌های ثبت‌شده قابل ویرایش یا حذف نیستند. برای روز استعلاجی که برگه ندارد، می‌توانید یک تصویر بارگذاری کنید.
      </p>
        </div>
      </Modal>
    </>
  );
}

/** Required doctor's-note image for sick-leave requests: pick → upload → preview. */
function SickNoteField({ value, uploading, onPick, onClear }: {
  value: string; uploading: boolean;
  onPick: (e: React.ChangeEvent<HTMLInputElement>) => void; onClear: () => void;
}) {
  return (
    <div>
      <label className="block mb-1 text-theme-secondary text-xs">
        برگه مرخصی / گواهی پزشک <span className="text-red-500">* الزامی</span>
      </label>
      {value ? (
        <div className="flex items-start gap-2">
          <a href={attachmentUrl(value)} target="_blank" rel="noopener noreferrer">
            <img src={attachmentUrl(value)} alt="برگه مرخصی" className="h-24 rounded-lg border border-theme object-cover" />
          </a>
          <button type="button" onClick={onClear} className="flex items-center gap-1 text-xs text-red-500 hover:underline">
            <X className="w-3 h-3" /> حذف و انتخاب دوباره
          </button>
        </div>
      ) : (
        <label className={`flex items-center justify-center gap-2 border-2 border-dashed border-rose-300 dark:border-rose-800 rounded-xl px-4 py-4 text-sm text-theme-muted ${uploading ? "opacity-60" : "cursor-pointer hover:bg-theme-hover"}`}>
          {uploading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Upload className="w-4 h-4" />}
          {uploading ? "در حال بارگذاری..." : "انتخاب تصویر برگه مرخصی (JPG/PNG تا ۱۰ مگابایت)"}
          <input type="file" accept="image/*" className="hidden" disabled={uploading} onChange={onPick} />
        </label>
      )}
    </div>
  );
}

// Current Jalali year/month (Tehran) — used to default the filters on load.
function currentJalali() {
  const p = new Intl.DateTimeFormat("en-US-u-ca-persian-nu-latn", { year: "numeric", month: "numeric", timeZone: "Asia/Tehran" }).formatToParts(new Date());
  return { jYear: +(p.find(x => x.type === "year")?.value || 0), jMonth: +(p.find(x => x.type === "month")?.value || 0) };
}

// Today's Tehran calendar day as YYYY-MM-DD.
const tehranToday = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Tehran" }).format(new Date());
const LEAVE_KINDS = ["LEAVE", "HOURLY_LEAVE"];

export default function MyAttendancePage() {
  React.useEffect(() => { document.title = pageTitle("حضور من"); }, []);
  const token = typeof window !== "undefined" ? localStorage.getItem("token") : null;
  const h = { Authorization: `Bearer ${token}`, "Content-Type": "application/json" };

  const [rows, setRows] = React.useState<any[]>([]);
  const [summary, setSummary] = React.useState<any>(null);
  const [myReqs, setMyReqs] = React.useState<any[]>([]);
  const [leave, setLeave] = React.useState<any>(null);
  const [ledger, setLedger] = React.useState<any>(null);
  const [docUploading, setDocUploading] = React.useState<string | null>(null);
  const [jYear, setJYear] = React.useState(() => currentJalali().jYear);
  const [jMonth, setJMonth] = React.useState(() => currentJalali().jMonth);
  const [jDay, setJDay] = React.useState(0);
  const [loading, setLoading] = React.useState(true);
  const [page, setPage] = React.useState(1);
  const [pageSize, setPageSize] = React.useState(50);
  React.useEffect(() => { setPage(1); }, [jYear, jMonth, jDay, pageSize, rows.length]);
  const [modal, setModal] = React.useState<any>(null); // { row }
  const [reqForm, setReqForm] = React.useState<any>({ kind: "FIX", fixIn: false, inTime: "", delIn: false, fixOut: false, outTime: "", delOut: false, description: "", attachment: "" });
  const [sending, setSending] = React.useState(false);
  const [reqUploading, setReqUploading] = React.useState(false);
  const [leaveModal, setLeaveModal] = React.useState(false);
  const [leaveForm, setLeaveForm] = React.useState({ jy: 0, jm: 0, jd: 0, type: "LEAVE", leaveStart: "", leaveEnd: "", description: "", attachment: "" });
  const [leaveSending, setLeaveSending] = React.useState(false);
  const [leaveUploading, setLeaveUploading] = React.useState(false);

  // Uploads a sick-leave doctor's-note image, returns its /uploads/... url.
  async function uploadAttachment(file: File): Promise<string | null> {
    const fd = new FormData();
    fd.append("file", file);
    try {
      const res = await fetch(`${API}/attendance/me/requests/attachment`, {
        method: "POST",
        headers: { Authorization: `Bearer ${token}` },
        body: fd,
      });
      if (!res.ok) { const e = await res.json().catch(() => ({})); alert(e.message || "خطا در آپلود عکس"); return null; }
      const d = await res.json();
      return d.url as string;
    } catch { alert("خطا در آپلود عکس"); return null; }
  }
  // Group request: selected work dates (YYYY-MM-DD). Only days of the CURRENT Jalali month are selectable.
  const [selected, setSelected] = React.useState<Set<string>>(new Set());
  const curJ = React.useMemo(() => currentJalali(), []);
  const prevJ = { jYear: curJ.jMonth === 1 ? curJ.jYear - 1 : curJ.jYear, jMonth: curJ.jMonth === 1 ? 12 : curJ.jMonth - 1 };
  const isCurMonthDay = (g: string) => { const p = toJalali(+g.slice(0, 4), +g.slice(5, 7), +g.slice(8, 10)); return p.jy === curJ.jYear && p.jm === curJ.jMonth; };
  React.useEffect(() => { setSelected(new Set()); }, [jYear, jMonth, jDay]);
  const [detail, setDetail] = React.useState<any>(null);
  const [reqStatusFilter, setReqStatusFilter] = React.useState("ALL");

  // Which request types the server accepts for a day. Past days: no annual/hourly leave (the system settles them),
  // unless the group keeps system-granted leave provisional until a request is filed.
  const [rules, setRules] = React.useState<{ today: string; autoLeaveNeedsRequest: boolean; sickRequestDeadlineDays: number | null }>({ today: tehranToday(), autoLeaveNeedsRequest: false, sickRequestDeadlineDays: null });
  React.useEffect(() => {
    fetch(`${API}/attendance/me/request-rules`, { headers: h }).then(r => r.ok ? r.json() : null).then(r => { if (r) setRules(r); }).catch(() => {});
    // eslint-disable-next-line
  }, []);
  const hasRequest = (d: string) => myReqs.some((q: any) => q.gregDate.slice(0, 10) === d && q.status !== "REJECTED");
  const earlyNote = (r: any) => {
    const n = earlyExitNote(r, rules.autoLeaveNeedsRequest, hasRequest(r.gregDate.slice(0, 10)));
    return n && <span className={`block mt-1 text-[11px] leading-5 ${NOTE_TONE[n.tone]}`}>{n.text}</span>;
  };
  const isPast = (d: string) => d < rules.today;
  const leaveAllowed = (d: string) => !isPast(d) || (rules.autoLeaveNeedsRequest && rows.some(r => r.gregDate.slice(0, 10) === d && r.autoConvertedLeave));

  // Days that already have an open (pending) request — block re-submitting.
  const pendingDates = React.useMemo(
    () => new Set(myReqs.filter((q: any) => q.status === "PENDING").map((q: any) => q.gregDate.slice(0, 10))),
    [myReqs],
  );
  const toHHmm = (iso: string | null) => iso ? new Date(iso).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", timeZone: "Asia/Tehran", hour12: false }) : "";

  const filteredReqs = React.useMemo(
    () => reqStatusFilter === "ALL" ? myReqs : myReqs.filter((q: any) => q.status === reqStatusFilter),
    [myReqs, reqStatusFilter],
  );

  async function openDetail(row: any) {
    const date = row.gregDate.slice(0, 10);
    const d = await fetch(`${API}/attendance/me/day?date=${date}`, { headers: h }).then(r => r.ok ? r.json() : null);
    setDetail({ row, ...d });
  }

  const qs = () => { const p = new URLSearchParams(); if (jYear) p.set("jYear", String(jYear)); if (jMonth) p.set("jMonth", String(jMonth)); if (jDay) p.set("jDay", String(jDay)); return p.toString(); };

  const load = React.useCallback(async () => {
    setLoading(true);
    try {
      const [d, s, r, lb, lg] = await Promise.all([
        fetch(`${API}/attendance/me/days?${qs()}`, { headers: h }).then(x => x.ok ? x.json() : []),
        fetch(`${API}/attendance/me/summary?${qs()}`, { headers: h }).then(x => x.ok ? x.json() : null),
        fetch(`${API}/attendance/me/requests`, { headers: h }).then(x => x.ok ? x.json() : []),
        fetch(`${API}/attendance/me/leave-balance${jYear ? `?jYear=${jYear}` : ""}`, { headers: h }).then(x => x.ok ? x.json() : null),
        fetch(`${API}/attendance/me/leave-ledger${jYear ? `?jYear=${jYear}` : ""}`, { headers: h }).then(x => x.ok ? x.json() : null),
      ]);
      setRows(Array.isArray(d) ? d : []); setSummary(s); setMyReqs(Array.isArray(r) ? r : []); setLeave(lb); setLedger(lg);
    } finally { setLoading(false); }
    // eslint-disable-next-line
  }, [jYear, jMonth, jDay]);

  React.useEffect(() => { load(); }, [load]);

  // Adds the doctor's note to a sick day that has none yet. The server refuses a second one; no edit/delete.
  async function uploadLeaveDoc(date: string, file: File) {
    setDocUploading(date);
    try {
      const fd = new FormData();
      fd.append("file", file);
      fd.append("date", date);
      const res = await fetch(`${API}/attendance/me/leave-documents`, { method: "POST", headers: { Authorization: `Bearer ${localStorage.getItem("token") || ""}` }, body: fd });
      if (!res.ok) { const e2 = await res.json().catch(() => ({})); alert(e2.message || "خطا در بارگذاری برگه"); return; }
      await load();
    } catch { alert("خطا در بارگذاری برگه"); }
    finally { setDocUploading(null); }
  }

  function openLeaveModal() {
    const { jy, jm, jd } = todayJ();
    setLeaveForm({ jy, jm, jd, type: "LEAVE", leaveStart: "", leaveEnd: "", description: "", attachment: "" });
    setLeaveModal(true);
  }

  useQuickAction("leave", openLeaveModal);

  async function onPickLeaveAttachment(e: React.ChangeEvent<HTMLInputElement>) {
    const f = e.target.files?.[0];
    e.target.value = "";
    if (!f) return;
    setLeaveUploading(true);
    const url = await uploadAttachment(f);
    setLeaveUploading(false);
    if (url) setLeaveForm(s => ({ ...s, attachment: url }));
  }

  async function submitLeaveRequest() {
    if (!leaveForm.jy || !leaveForm.jm || !leaveForm.jd) { alert("تاریخ را انتخاب کنید"); return; }
    if (LEAVE_KINDS.includes(leaveForm.type) && !leaveAllowed(leaveFormDate)) { alert("برای روزهای گذشته فقط تبدیل به استعلاجی (یا ماموریت/دورکاری) ممکن است"); return; }
    const isSick = leaveForm.type === "SICK_LEAVE" || leaveForm.type === "SICK_HOURLY";
    if (isSick && !leaveForm.attachment) { alert("برای مرخصی استعلاجی، بارگذاری تصویر مدرک پزشکی الزامی است"); return; }
    let hourlyMinutes: number | null = null;
    if (leaveForm.type === "HOURLY_LEAVE" || leaveForm.type === "SICK_HOURLY") {
      hourlyMinutes = rangeMinutes(leaveForm.leaveStart, leaveForm.leaveEnd);
      if (hourlyMinutes == null) { alert("بازه زمانی مرخصی را کامل و درست انتخاب کنید"); return; }
    }
    setLeaveSending(true);
    try {
      const date = leaveFormDate;
      const body: any = { date, description: leaveForm.description };
      if (leaveForm.type === "HOURLY_LEAVE") {
        body.type = "LEAVE";
        body.leaveMinutes = hourlyMinutes;
        body.inTime = leaveForm.leaveStart;
        body.outTime = leaveForm.leaveEnd;
      } else if (leaveForm.type === "SICK_HOURLY") {
        body.type = "LEAVE";
        body.leaveMinutes = hourlyMinutes;
        body.inTime = leaveForm.leaveStart;
        body.outTime = leaveForm.leaveEnd;
        body.isSickLeave = true;
        body.attachment = leaveForm.attachment;
      } else if (leaveForm.type === "SICK_LEAVE") {
        body.type = "LEAVE";
        body.targetStatus = "SICK_LEAVE";
        body.isSickLeave = true;
        body.attachment = leaveForm.attachment;
      } else {
        body.type = "LEAVE";
        body.targetStatus = leaveForm.type;
      }
      const res = await fetch(`${API}/attendance/me/requests`, { method: "POST", headers: h, body: JSON.stringify(body) });
      if (res.ok) { setLeaveModal(false); await load(); }
      else { const e = await res.json().catch(() => ({})); alert(e.message || "خطا در ثبت درخواست"); }
    } finally { setLeaveSending(false); }
  }

  const leaveFormDate = leaveForm.jy && leaveForm.jm && leaveForm.jd ? j2iso(leaveForm.jy, leaveForm.jm, leaveForm.jd) : "";
  const modalDates: string[] = modal ? modal.dates || [modal.row.gregDate.slice(0, 10)] : [];
  const modalLeaveOk = modalDates.every(leaveAllowed);

  const canSelect = (r: any) => { const d = r.gregDate.slice(0, 10); return isCurMonthDay(d) && !pendingDates.has(d); };
  function toggleSel(d: string) { setSelected(s => { const n = new Set(s); n.has(d) ? n.delete(d) : n.add(d); return n; }); }
  function openBulkRequest() {
    const dates = [...selected].sort();
    const first = rows.find(r => r.gregDate.slice(0, 10) === dates[0]);
    if (!first) return;
    setReqForm({ kind: "FIX", fixIn: true, inTime: "", delIn: false, fixOut: true, outTime: "", delOut: false, description: "", attachment: "" });
    setModal({ row: first, dates });
  }

  function openRequest(row: any) {
    const hasIn = !!row.firstCheckIn, hasOut = !!row.lastCheckOut;
    setReqForm({
      kind: "FIX",
      // Pre-fill existing times; default to correcting the MISSING side.
      fixIn: !hasIn, inTime: toHHmm(row.firstCheckIn), delIn: false,
      fixOut: !hasOut, outTime: toHHmm(row.lastCheckOut), delOut: false,
      description: "", attachment: "",
    });
    setModal({ row });
  }

  async function onPickReqAttachment(e: React.ChangeEvent<HTMLInputElement>) {
    const f = e.target.files?.[0];
    e.target.value = "";
    if (!f) return;
    setReqUploading(true);
    const url = await uploadAttachment(f);
    setReqUploading(false);
    if (url) setReqForm((s: any) => ({ ...s, attachment: url }));
  }

  async function submitRequest() {
    const isSick = reqForm.kind === "SICK_LEAVE" || reqForm.kind === "SICK_HOURLY";
    if (isSick && !reqForm.attachment) { alert("برای مرخصی استعلاجی، بارگذاری تصویر مدرک پزشکی الزامی است"); return; }
    let hourlyMinutes: number | null = null;
    if (reqForm.kind === "HOURLY_LEAVE" || reqForm.kind === "SICK_HOURLY") {
      hourlyMinutes = rangeMinutes(reqForm.leaveStart, reqForm.leaveEnd);
      if (hourlyMinutes == null) { alert("بازه زمانی مرخصی را کامل و درست انتخاب کنید"); return; }
    }
    if (modal.dates && reqForm.kind === "FIX") {
      const okIn = reqForm.fixIn && (reqForm.delIn || reqForm.inTime), okOut = reqForm.fixOut && (reqForm.delOut || reqForm.outTime);
      if ((reqForm.fixIn && !okIn) || (reqForm.fixOut && !okOut) || (!reqForm.fixIn && !reqForm.fixOut)) { alert("ساعت ورود/خروج مورد نظر را مشخص کنید"); return; }
    }
    setSending(true);
    try {
      const k = reqForm.kind;
      const body: any = modal.dates ? { dates: modal.dates, description: reqForm.description } : { date: modal.row.gregDate.slice(0, 10), description: reqForm.description };
      if (k === "FIX") {
        const doIn = reqForm.fixIn, doOut = reqForm.fixOut;
        body.type = doIn && doOut ? "FULL_DAY_FIX" : doOut ? "CHECK_OUT_FIX" : "CHECK_IN_FIX";
        if (doIn) { if (reqForm.delIn) body.clearCheckIn = true; else body.inTime = reqForm.inTime; }
        if (doOut) { if (reqForm.delOut) body.clearCheckOut = true; else body.outTime = reqForm.outTime; }
      } else if (k === "EXPLANATION") { body.type = "EXPLANATION"; }
      else if (k === "HOURLY_LEAVE") { body.type = "LEAVE"; body.leaveMinutes = hourlyMinutes; body.inTime = reqForm.leaveStart; body.outTime = reqForm.leaveEnd; }
      else if (k === "SICK_HOURLY") { body.type = "LEAVE"; body.leaveMinutes = hourlyMinutes; body.inTime = reqForm.leaveStart; body.outTime = reqForm.leaveEnd; body.isSickLeave = true; body.attachment = reqForm.attachment; }
      else if (k === "SICK_LEAVE") { body.type = "LEAVE"; body.targetStatus = "SICK_LEAVE"; body.isSickLeave = true; body.attachment = reqForm.attachment; }
      else { body.type = "LEAVE"; body.targetStatus = k; } // LEAVE | MISSION | REMOTE_WORK
      const res = await fetch(`${API}/attendance/me/requests${modal.dates ? "/bulk" : ""}`, { method: "POST", headers: h, body: JSON.stringify(body) });
      if (res.ok) { setModal(null); setSelected(new Set()); await load(); }
      else { const e = await res.json().catch(() => ({})); alert(e.message || "خطا در ثبت درخواست"); }
    } finally { setSending(false); }
  }

  return (
    <div className="max-w-[100rem] mx-auto p-4 space-y-4" dir="rtl">
      <PhoneChips value={jDay ? null : jYear === curJ.jYear && jMonth === curJ.jMonth ? "this" : jYear === prevJ.jYear && jMonth === prevJ.jMonth ? "prev" : null}
        items={[{ key: "this", label: "این ماه" }, { key: "prev", label: "ماه قبل" }]}
        onChange={k => { const p = k === "this" ? curJ : prevJ; setJYear(p.jYear); setJMonth(p.jMonth); setJDay(0); }} />
      <div className="flex flex-wrap items-center justify-between gap-3 max-md:hidden">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-brand-500 flex items-center justify-center"><Fingerprint className="w-5 h-5 text-white" /></div>
          <div><h1 className="text-xl font-bold text-theme-primary">حضور من</h1><p className="text-sm text-theme-muted">کارکرد روزانه و درخواست اصلاح</p></div>
        </div>
        <PhoneFilters active={jDay ? 1 : 0}>
          <div className="flex items-center gap-2">
            <JalaliPeriodPicker className="min-w-44" value={{ jYear, jMonth, jDay }}
              onChange={p => { setJYear(p.jYear); setJMonth(p.jMonth); setJDay(p.jDay); }} />
          </div>
        </PhoneFilters>
      </div>

      <PhoneFold title="مانده‌ی مرخصی" hint={leave ? fmtDH(leave.remainingDays) : undefined}>
      {leave && (
        <div className="border border-brand-500/30 rounded-xl overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 px-4 py-2.5 bg-brand-500/10 border-b border-brand-500/20">
            <span className="text-theme-primary font-semibold text-sm">مرخصی سال {toFa(String(leave.jYear))}</span>
            <div className="flex items-center gap-2 text-sm">
              <span className="text-blue-600 font-bold">{fmtDH(leave.remainingDays)} مانده</span>
              <span className="text-theme-muted text-xs">از {faNum(leave.entitlement)} روز</span>
            </div>
          </div>
          <div className="flex flex-wrap items-stretch bg-brand-500/5 text-xs">
            {([
              { lbl: "مرخصی روزانه", val: `${faNum(leave.fullDays)} روز`, cls: "text-blue-600" },
              { lbl: "مرخصی ساعتی", val: fmtMin(leave.hourlyLeaveMinutes), cls: "text-blue-600" },
              { lbl: "غیبت", val: `${faNum(leave.absentDays)} روز`, cls: "text-red-600" },
              { lbl: "کسر تاخیر/تعجیل", val: fmtMin(leave.tardyMinutes), cls: "text-amber-600" },
              { lbl: "مصرف کل", val: `${faNum(leave.usedDays)} روز`, cls: "text-orange-600" },
              { lbl: "ماموریت", val: `${faNum(leave.mission)} روز`, cls: "text-violet-600" },
              { lbl: "دورکاری", val: `${faNum(leave.remote)} روز`, cls: "text-cyan-600" },
            ] as { lbl: string; val: string; cls: string }[]).map((item, i) => (
              <React.Fragment key={item.lbl}>
                {i > 0 && <div className="w-px bg-brand-500/20 self-stretch" />}
                <div className="flex flex-col items-center justify-center px-3 py-2 text-center">
                  <span className="text-theme-muted whitespace-nowrap">{item.lbl}</span>
                  <span className={`font-semibold whitespace-nowrap mt-0.5 ${item.cls}`}>{item.val}</span>
                </div>
              </React.Fragment>
            ))}
          </div>
        </div>
      )}

      {leave && (
        <div className="border border-rose-500/30 rounded-xl overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 px-4 py-2.5 bg-rose-500/10 border-b border-rose-500/20">
            <span className="text-theme-primary font-semibold text-sm">مرخصی استعلاجی سال {toFa(String(leave.jYear))}</span>
            <div className="flex items-center gap-2 text-sm">
              <span className="text-rose-600 font-bold">{fmtDH(leave.sickRemainingDays)} مانده</span>
              <span className="text-theme-muted text-xs">از {faNum(leave.sickEntitlement)} روز</span>
            </div>
          </div>
          <div className="flex flex-wrap items-stretch bg-rose-500/5 text-xs">
            {([
              { lbl: "استعلاجی روزانه", val: `${faNum(leave.sickFullDays)} روز`, cls: "text-rose-600" },
              { lbl: "استعلاجی ساعتی", val: fmtMin(leave.sickHourlyMinutes), cls: "text-rose-600" },
              { lbl: "مصرف کل", val: `${faNum(leave.sickUsedDays)} روز`, cls: "text-orange-600" },
            ] as { lbl: string; val: string; cls: string }[]).map((item, i) => (
              <React.Fragment key={item.lbl}>
                {i > 0 && <div className="w-px bg-rose-500/20 self-stretch" />}
                <div className="flex flex-col items-center justify-center px-3 py-2 text-center">
                  <span className="text-theme-muted whitespace-nowrap">{item.lbl}</span>
                  <span className={`font-semibold whitespace-nowrap mt-0.5 ${item.cls}`}>{item.val}</span>
                </div>
              </React.Fragment>
            ))}
          </div>
        </div>
      )}

      {ledger && <LeaveDaysSection ledger={ledger} uploading={docUploading} onUpload={uploadLeaveDoc} />}
      </PhoneFold>

      {summary && (
        <PhoneFold title="جمع این دوره" hint={`کارکرد ${fmtMin(summary.workedMinutes)}`}>
        <RequirementPanel summary={summary} />
        <div className="grid grid-cols-2 md:grid-cols-4 lg:grid-cols-6 gap-2">
          <Sum label="روزها" value={faNum(summary.days)} />
          <Sum label="کارکرد" value={fmtMin(summary.workedMinutes)} />
          <Sum label="تاخیر" value={fmtMin(summary.delayMinutes)} cls="text-amber-600" />
          <Sum label="تعجیل" value={fmtMin(summary.earlyLeaveMinutes)} cls="text-yellow-600" />
          <Sum label="کسری" value={fmtMin(summary.deficitMinutes || 0)} cls="text-orange-600" />
          <Sum label="مرخصی ساعتی" value={fmtMin(summary.hourlyLeaveMinutes || 0)} cls="text-blue-600" />
          <Sum label="مرخصی روزانه" value={`${faNum(summary.leaveDays || 0)} روز`} cls="text-blue-600" />
          <Sum label="اضافه‌کار عادی" value={fmtMin(summary.overtimeMinutes)} cls="text-violet-600" />
          <Sum label="تعطیل‌کاری" value={fmtMin(summary.holidayOvertimeMinutes)} cls="text-rose-600" />
          <Sum label="شب‌کاری" value={fmtMin(summary.nightMinutes)} cls="text-slate-600" />
          <Sum label={`دورکاری (${faNum(summary.remoteDays || 0)} روز)`} value={fmtMin(summary.remoteMinutes || 0)} cls="text-cyan-600" />
          <Sum label="اضافه‌کار دورکاری" value={fmtMin(summary.remoteOvertimeMinutes || 0)} cls="text-cyan-700" />
        </div>
        </PhoneFold>
      )}

      {(() => {
        const unresolved = rows.filter(r => (liveStatus(r) === "INCOMPLETE" || liveStatus(r) === "ABSENT") && !pendingDates.has(r.gregDate.slice(0, 10)));
        return unresolved.length > 0 ? (
          <div className="flex items-center gap-2 text-sm text-orange-700 bg-orange-500/10 rounded-xl px-4 py-3">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>{faNum(unresolved.length)} روز نیاز به تعیین وضعیت دارد (ناقص یا غیبت). با دکمه‌ی درخواست هر روز، اصلاح ساعت، ماموریت یا تبدیل به استعلاجی ثبت کنید.</span>
          </div>
        ) : null;
      })()}

      {selected.size > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 rounded-xl bg-brand-500/10 border border-brand-500/30 text-sm">
          <span className="text-theme-primary">{faNum(selected.size)} روز انتخاب شده (فقط روزهای ماه جاری)</span>
          <div className="flex items-center gap-2">
            <button onClick={() => setSelected(new Set())} className="btn-theme-secondary text-xs">لغو انتخاب</button>
            <button onClick={openBulkRequest} className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-brand-600 hover:bg-brand-700 text-white text-xs">
              <Send className="w-3.5 h-3.5" /> درخواست گروهی
            </button>
          </div>
        </div>
      )}

      <div className="bg-theme-card border border-theme rounded-xl overflow-hidden">
        {loading ? <div className="flex items-center justify-center h-56"><Loader2 className="w-6 h-6 animate-spin text-brand-500" /></div> : (
          <>
          <ul className="md:hidden">
            {rows.length === 0 && <li className="py-10 text-center text-sm text-theme-muted">رکوردی نیست</li>}
            {rows.slice((page - 1) * pageSize, page * pageSize).map(r => {
              const date = r.gregDate.slice(0, 10);
              const ls = liveStatus(r);
              const isPending = pendingDates.has(date);
              const needs = (ls === "INCOMPLETE" || ls === "ABSENT") && !isPending;
              const chips = ([["تاخیر", r.delayMinutes, "text-amber-600"], ["تعجیل", r.earlyLeaveMinutes, "text-yellow-600"], ["کسری", r.deficitMinutes, "text-orange-600"], ["مرخصی", r.leaveMinutes, "text-blue-600"], ["اضافه‌کار", r.overtimeMinutes, "text-violet-600"], ["تعطیل‌کاری", r.holidayOvertimeMinutes, "text-rose-600"]] as [string, number, string][]).filter(c => c[1]);
              const provisional = rules.autoLeaveNeedsRequest && r.autoConvertedLeave && ls === "LEAVE" && !isPending && !myReqs.some((q: any) => q.gregDate.slice(0, 10) === date && q.status !== "REJECTED");
              return (
                <li key={r.id} className={`flex gap-3 px-3 py-3 border-t border-theme first:border-t-0 ${needs ? "bg-orange-500/5" : ""}`}>
                  <button type="button" disabled={!canSelect(r)} onClick={() => toggleSel(date)} aria-pressed={selected.has(date)}
                    aria-label={`انتخاب ${faDOW(r.gregDate)} ${faDate(r.gregDate)} برای درخواست گروهی`}
                    className={`flex flex-col items-center justify-center w-12 h-12 rounded-2xl shrink-0 ${selected.has(date) ? "bg-brand-600 text-white" : "bg-slate-500/10 text-theme-primary"}`}>
                    {selected.has(date) ? <Check className="w-5 h-5" /> : <>
                      <span className="text-base font-semibold leading-none">{new Date(r.gregDate).toLocaleDateString("fa-IR", { day: "numeric", timeZone: "UTC" })}</span>
                      <span className="mt-1 text-[10px] leading-none opacity-70">{faDOW(r.gregDate)}</span>
                    </>}
                  </button>
                  <button type="button" onClick={() => openDetail(r)} className="flex-1 min-w-0 text-right">
                    <span className="flex items-center gap-2">
                      <span className="text-[15px] font-medium text-theme-primary" >{r.firstCheckIn && r.lastCheckOut ? `${faTime(r.firstCheckIn)} تا ${faTime(r.lastCheckOut)}` : r.firstCheckIn ? `از ${faTime(r.firstCheckIn)}` : r.lastCheckOut ? `تا ${faTime(r.lastCheckOut)}` : "بدون تردد"}</span>
                      <span className={`text-[11px] px-2 py-0.5 rounded-full ${STATUS_CLS[ls] || ""}`}>{STATUS_FA[ls] || r.status}</span>
                    </span>
                    <span className="flex flex-wrap gap-x-3 mt-1 text-xs text-theme-muted">
                      <span>کارکرد <span className="text-theme-secondary" dir="ltr">{fmtMin(r.workedMinutes)}</span></span>
                      {chips.map(([l, v, c]) => <span key={l} className={c}>{l} <span dir="ltr">{fmtMin(v)}</span></span>)}
                    </span>
                    {provisional && <span className="block mt-1 text-[11px] text-orange-600">مرخصی موقت، نیازمند درخواست</span>}
                    {earlyNote(r)}
                  </button>
                  {isPending
                    ? <span className="self-center flex items-center gap-1 text-xs text-amber-600 shrink-0"><Hourglass className="w-3.5 h-3.5" /> در انتظار</span>
                    : <button type="button" onClick={() => openRequest(r)} className={`self-center h-9 px-3 rounded-full text-xs shrink-0 ${needs ? "bg-orange-500/15 text-orange-600" : "bg-brand-500/10 text-brand-700 dark:text-brand-400"}`}>درخواست</button>}
                </li>
              );
            })}
          </ul>
          <div className="max-md:hidden overflow-x-auto">
            <table className="w-full text-sm text-center">
              <thead><tr className="text-theme-muted border-b border-theme bg-theme-secondary/30">
                <th className="py-2 px-2 w-8">
                  <input type="checkbox" title="انتخاب همه روزهای قابل درخواست"
                    checked={(() => { const el = rows.filter(canSelect); return el.length > 0 && el.every(r => selected.has(r.gregDate.slice(0, 10))); })()}
                    disabled={!rows.some(canSelect)}
                    onChange={e => setSelected(e.target.checked ? new Set(rows.filter(canSelect).map(r => r.gregDate.slice(0, 10))) : new Set())} />
                </th>
                <th className="py-2 px-2 font-medium">تاریخ</th><th className="px-2 font-medium">ورود</th><th className="px-2 font-medium">خروج</th>
                <th className="px-2 font-medium">کارکرد</th><th className="px-2 font-medium">تاخیر</th><th className="px-2 font-medium">تعجیل</th>
                <th className="px-2 font-medium">کسری</th><th className="px-2 font-medium">مرخصی</th><th className="px-2 font-medium">اضافه‌کار</th><th className="px-2 font-medium">تعطیل‌کاری</th>
                <th className="px-2 font-medium">وضعیت</th><th className="px-2 font-medium">درخواست</th><th className="px-2 font-medium">جزئیات</th>
              </tr></thead>
              <tbody>
                {rows.length === 0 ? <tr><td colSpan={14}className="py-10 text-theme-muted">رکوردی نیست</td></tr> : rows.slice((page-1)*pageSize, page*pageSize).map(r => {
                  const ls = liveStatus(r);
                  const needsResolve = (ls === "INCOMPLETE" || ls === "ABSENT");
                  const isPending = pendingDates.has(r.gregDate.slice(0, 10));
                  return (
                    <tr key={r.id} className={`border-b border-theme/40 ${needsResolve && !isPending ? "bg-orange-500/5" : ""}`}>
                      <td className="px-2">
                        <input type="checkbox" disabled={!canSelect(r)} checked={selected.has(r.gregDate.slice(0, 10))}
                          title={canSelect(r) ? "انتخاب برای درخواست گروهی" : "فقط روزهای ماه جاری و بدون درخواست باز قابل انتخاب‌اند"}
                          onChange={() => toggleSel(r.gregDate.slice(0, 10))} />
                      </td>
                      <td className="py-1.5 px-2">
                        <div className="text-theme-primary text-xs" dir="ltr">{faDate(r.gregDate)}</div>
                        <div className="text-[10px] text-theme-muted">{faDOW(r.gregDate)}</div>
                      </td>
                      <td className="px-2 text-theme-primary" dir="ltr">{faTime(r.firstCheckIn)}</td>
                      <td className="px-2 text-theme-primary" dir="ltr">{faTime(r.lastCheckOut)}</td>
                      <td className="px-2 text-theme-primary" dir="ltr">{fmtMin(r.workedMinutes)}</td>
                      <td className="px-2 text-amber-600" dir="ltr">{r.delayMinutes ? fmtMin(r.delayMinutes) : "—"}</td>
                      <td className="px-2 text-yellow-600" dir="ltr">{r.earlyLeaveMinutes ? fmtMin(r.earlyLeaveMinutes) : "—"}</td>
                      <td className="px-2 text-orange-600 font-medium" dir="ltr">{r.deficitMinutes ? fmtMin(r.deficitMinutes) : "—"}</td>
                      <td className="px-2 text-blue-600" dir="ltr">
                        {r.leaveMinutes ? fmtMin(r.leaveMinutes) : "—"}
                        {r.hourlyLeaveFrom && r.hourlyLeaveTo && <div className="text-[10px] text-blue-500/80" title="بازه مرخصی ساعتی تاییدشده (جایگزین ورود و خروج نیست)">{faTime(r.hourlyLeaveFrom)}–{faTime(r.hourlyLeaveTo)}</div>}
                      </td>
                      <td className="px-2 text-violet-600" dir="ltr">{r.overtimeMinutes ? fmtMin(r.overtimeMinutes) : "—"}</td>
                      <td className="px-2 text-rose-600" dir="ltr">{r.holidayOvertimeMinutes ? fmtMin(r.holidayOvertimeMinutes) : "—"}</td>
                      <td className="px-2"><span className={`inline-flex items-center gap-1 text-xs px-2 py-0.5 rounded-full ${STATUS_CLS[ls] || ""}`}>{needsResolve && <AlertTriangle className="w-3 h-3" />}{STATUS_FA[ls] || r.status}</span>{rules.autoLeaveNeedsRequest && r.autoConvertedLeave && ls === "LEAVE" && !isPending && !myReqs.some((q: any) => q.gregDate.slice(0, 10) === r.gregDate.slice(0, 10) && q.status !== "REJECTED") && <div className="text-[10px] text-orange-600 mt-0.5" title="این مرخصی را سامانه داده؛ برای قطعی شدن درخواست مرخصی ثبت کنید، وگرنه غیبت می‌شود">موقت — نیازمند درخواست</div>}<div className="max-w-[180px] mx-auto">{earlyNote(r)}</div></td>
                      <td className="px-2">
                        {isPending ? (
                          <span className="inline-flex items-center gap-1 text-xs text-amber-600" title="درخواست در حال بررسی"><Hourglass className="w-3.5 h-3.5" /> در انتظار</span>
                        ) : (
                          <button onClick={() => openRequest(r)} title={needsResolve ? "نیاز به تعیین وضعیت" : isPast(r.gregDate.slice(0, 10)) ? "درخواست اصلاح / تبدیل به استعلاجی" : "درخواست اصلاح/مرخصی"}
                            className={`inline-flex items-center justify-center w-7 h-7 rounded-lg ${needsResolve ? "text-orange-600 hover:bg-orange-500/10" : "text-brand-500 hover:bg-brand-500/10"}`}>
                            <Pencil className="w-4 h-4" />
                          </button>
                        )}
                      </td>
                      <td className="px-2">
                        <button onClick={() => openDetail(r)} title="مشاهده جزئیات"
                          className="inline-flex items-center justify-center w-7 h-7 rounded-lg text-theme-muted hover:bg-theme-hover hover:text-theme-primary">
                          <Eye className="w-4 h-4" />
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          </>
        )}
        {/* Pagination */}
        {!loading && rows.length > 0 && (
          <div className={`flex flex-wrap items-center justify-between gap-3 px-3 py-2 border-t border-theme text-sm ${rows.length <= pageSize ? "max-md:hidden" : ""}`}>
            <div className="flex items-center gap-2 text-theme-muted max-md:hidden">
              <span>نمایش</span>
              <select value={pageSize} onChange={e => setPageSize(+e.target.value)} className="input-theme text-sm w-auto py-1">
                {[25, 50, 100, 200].map(n => <option key={n} value={n}>{faNum(n)}</option>)}
              </select>
              <span>از {faNum(rows.length)} رکورد</span>
            </div>
            <div className="flex items-center gap-2">
              <button disabled={page <= 1} onClick={() => setPage(p => Math.max(1, p - 1))} className="px-3 py-1 rounded-lg bg-theme-secondary border border-theme text-theme-primary disabled:opacity-40">قبلی</button>
              <span className="text-theme-muted">صفحه {faNum(page)} از {faNum(Math.max(1, Math.ceil(rows.length / pageSize)))}</span>
              <button disabled={page >= Math.ceil(rows.length / pageSize)} onClick={() => setPage(p => p + 1)} className="px-3 py-1 rounded-lg bg-theme-secondary border border-theme text-theme-primary disabled:opacity-40">بعدی</button>
            </div>
          </div>
        )}
      </div>

      {/* My requests */}
      <div className="bg-theme-card border border-theme rounded-xl p-4">
        <div className="flex items-center justify-between mb-3 gap-2 flex-wrap">
          <h2 className="font-semibold text-theme-primary text-sm">درخواست‌های من</h2>
          <div className="flex items-center gap-2">
            <select className="input-theme text-xs w-auto py-1" value={reqStatusFilter} onChange={e => setReqStatusFilter(e.target.value)}>
              <option value="ALL">همه وضعیت‌ها</option>
              <option value="PENDING">در انتظار</option>
              <option value="MANAGER_APPROVED">تایید مدیر</option>
              <option value="HR_APPROVED">تایید HR</option>
              <option value="APPROVED">تایید شده</option>
              <option value="REJECTED">رد شده</option>
            </select>
            <button onClick={openLeaveModal} className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-brand-600 hover:bg-brand-700 text-white text-xs">
              <Send className="w-3.5 h-3.5" /> ثبت مرخصی جدید
            </button>
          </div>
        </div>
        {filteredReqs.length === 0 ? <p className="text-theme-muted text-sm">درخواستی یافت نشد</p> : (
          <div className="space-y-2">
            {filteredReqs.map(q => <MyRequestCard key={q.id} q={q} />)}
          </div>
        )}
      </div>

      {/* New leave request modal (for upcoming days) */}
      <Modal
        open={leaveModal}
        onClose={() => setLeaveModal(false)}
        title="ثبت مرخصی / ماموریت جدید"
        size="md"
        footer={
          <div className="flex items-center justify-end gap-2">
            <button onClick={() => setLeaveModal(false)} className="btn-theme-secondary text-sm">انصراف</button>
            <button onClick={submitLeaveRequest} disabled={leaveSending || leaveUploading}className="flex items-center gap-2 px-4 py-2 rounded-lg bg-brand-600 hover:bg-brand-700 text-white text-sm disabled:opacity-50">
              {leaveSending ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />} ثبت درخواست
            </button>
          </div>
        }
      >
        <div className="space-y-4">
          <div>
            <label className="block mb-1 text-theme-secondary text-xs">تاریخ مرخصی</label>
            <JalaliDatePicker clearable={false}
              value={leaveForm.jy && leaveForm.jm && leaveForm.jd ? j2iso(leaveForm.jy, leaveForm.jm, leaveForm.jd) : ""}
              onChange={v => { const p = parseIso(v); if (p) setLeaveForm(s => ({ ...s, jy: p.jy, jm: p.jm, jd: p.jd, type: LEAVE_KINDS.includes(s.type) && !leaveAllowed(j2iso(p.jy, p.jm, p.jd)) ? "SICK_LEAVE" : s.type })); }} />
          </div>
          <div>
            <label className="block mb-1 text-theme-secondary text-xs">نوع درخواست</label>
            <select value={leaveForm.type} onChange={e => setLeaveForm(s => ({ ...s, type: e.target.value }))} className="input-theme text-sm">
              {leaveAllowed(leaveFormDate) && <option value="LEAVE">مرخصی (کل روز)</option>}
              {leaveAllowed(leaveFormDate) && <option value="HOURLY_LEAVE">مرخصی ساعتی</option>}
              <option value="SICK_LEAVE">استعلاجی (کل روز)</option>
              <option value="SICK_HOURLY">استعلاجی ساعتی</option>
              <option value="MISSION">ماموریت (کل روز)</option>
              <option value="REMOTE_WORK">دورکاری (کل روز)</option>
            </select>
            {!leaveAllowed(leaveFormDate) && <PastDayNote deadline={rules.sickRequestDeadlineDays} />}
          </div>
          {(leaveForm.type === "HOURLY_LEAVE" || leaveForm.type === "SICK_HOURLY") && (
            <div>
              <label className="block mb-1 text-theme-secondary text-xs">بازه مرخصی</label>
              <div className="flex items-center gap-2">
                <TimeSelect value={leaveForm.leaveStart} onChange={v => setLeaveForm(s => ({ ...s, leaveStart: v }))} />
                <span className="text-theme-muted text-xs">تا</span>
                <TimeSelect value={leaveForm.leaveEnd} onChange={v => setLeaveForm(s => ({ ...s, leaveEnd: v }))} />
              </div>
              <p className="mt-1 text-[11px] text-theme-muted">
                {(() => { const m = rangeMinutes(leaveForm.leaveStart, leaveForm.leaveEnd); return m != null ? `مدت: ${fmtMin(m)}` : ""; })()}
                {" "}بیشتر از سقف روزانه گروه = کل روز {leaveForm.type === "SICK_HOURLY" ? "استعلاجی" : "مرخصی"}
              </p>
            </div>
          )}
          <div>
            <label className="block mb-1 text-theme-secondary text-xs">توضیحات</label>
            <textarea value={leaveForm.description} onChange={e => setLeaveForm(s => ({ ...s, description: e.target.value }))}
              className="input-theme text-sm" rows={2} placeholder="دلیل یا توضیح درخواست..." />
          </div>
          {(leaveForm.type === "SICK_LEAVE" || leaveForm.type === "SICK_HOURLY") && (
            <SickNoteField value={leaveForm.attachment} uploading={leaveUploading} onPick={onPickLeaveAttachment}
              onClear={() => setLeaveForm(s => ({ ...s, attachment: "" }))} />
          )}
        </div>
      </Modal>

      {/* Request modal (unified full-screen Modal) */}
      <Modal
        open={!!modal}
        onClose={() => setModal(null)}
        title={modal ? (modal.dates ? `درخواست گروهی برای ${faNum(modal.dates.length)} روز` : `درخواست برای ${faDate(modal.row.gregDate)}`) : ""}
        subtitle={modal?.dates ? "همین تغییر برای همه‌ی روزهای انتخابی ثبت می‌شود (برای هر روز یک درخواست)" : modal ? `وضعیت فعلی: ${STATUS_FA[modal.row.status] || modal.row.status} · ورود ${faTime(modal.row.firstCheckIn)} · خروج ${faTime(modal.row.lastCheckOut)}` : undefined}
        size="md"
        footer={modal && (
          <div className="flex items-center justify-end gap-2">
            <button onClick={() => setModal(null)} className="btn-theme-secondary text-sm">انصراف</button>
            <button onClick={submitRequest} disabled={sending || reqUploading}className="flex items-center gap-2 px-4 py-2 rounded-lg bg-brand-600 hover:bg-brand-700 text-white text-sm disabled:opacity-50">
              {sending ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />} ثبت درخواست
            </button>
          </div>
        )}
      >
        {modal && (
          <div className="space-y-3">
            <div>
              <label className="block mb-1 text-theme-secondary text-xs">نوع درخواست</label>
              <select value={reqForm.kind} onChange={e => setReqForm((s: any) => ({ ...s, kind: e.target.value }))} className="input-theme text-sm">
                <option value="FIX">اصلاح ساعت ورود/خروج</option>
                {modalLeaveOk && <option value="HOURLY_LEAVE">مرخصی ساعتی</option>}
                {modalLeaveOk && <option value="LEAVE">مرخصی (کل روز)</option>}
                <option value="SICK_LEAVE">{modalLeaveOk ? "استعلاجی (کل روز)" : "تبدیل به استعلاجی (کل روز)"}</option>
                <option value="SICK_HOURLY">{modalLeaveOk ? "استعلاجی ساعتی" : "تبدیل به استعلاجی ساعتی"}</option>
                <option value="MISSION">ماموریت (کل روز)</option>
                <option value="REMOTE_WORK">دورکاری (کل روز)</option>
                <option value="EXPLANATION">توضیح</option>
              </select>
              {!modalLeaveOk && <PastDayNote deadline={rules.sickRequestDeadlineDays} />}
            </div>
            {(reqForm.kind === "HOURLY_LEAVE" || reqForm.kind === "SICK_HOURLY") && (
              <div>
                <label className="block mb-1 text-theme-secondary text-xs">بازه مرخصی</label>
                <div className="flex items-center gap-2">
                  <TimeSelect value={reqForm.leaveStart || ""} onChange={v => setReqForm((s: any) => ({ ...s, leaveStart: v }))} />
                  <span className="text-theme-muted text-xs">تا</span>
                  <TimeSelect value={reqForm.leaveEnd || ""} onChange={v => setReqForm((s: any) => ({ ...s, leaveEnd: v }))} />
                </div>
                <p className="mt-1 text-[11px] text-theme-muted">
                  {(() => { const m = rangeMinutes(reqForm.leaveStart, reqForm.leaveEnd); return m != null ? `مدت: ${fmtMin(m)} — ` : ""; })()}
                  بیشتر از سقف روزانه گروه = کل روز {reqForm.kind === "SICK_HOURLY" ? "استعلاجی" : "مرخصی"} و ساعات حضور اضافه‌کار محاسبه می‌شود.
                </p>
              </div>
            )}
            {reqForm.kind === "FIX" && (
              <div className="space-y-2">
                <p className="text-[11px] text-theme-muted">فقط بخشی که می‌خواهید اصلاح شود را تیک بزنید؛ بخش بدون تیک دست‌نخورده می‌ماند.</p>
                <div className="space-y-1">
                  <div className="flex items-center gap-2">
                    <label className="flex items-center gap-2 text-sm text-theme-primary w-32 shrink-0">
                      <input type="checkbox" checked={reqForm.fixIn} onChange={e => setReqForm((s: any) => ({ ...s, fixIn: e.target.checked }))} /> اصلاح ورود
                    </label>
                    {reqForm.fixIn && reqForm.delIn ? (
                      <div className="input-theme text-sm text-theme-muted flex items-center justify-center flex-1">حذف می‌شود</div>
                    ) : (
                      <TimeSelect disabled={!reqForm.fixIn} value={reqForm.inTime} onChange={v => setReqForm((s: any) => ({ ...s, inTime: v }))} />
                    )}
                  </div>
                  {reqForm.fixIn && (
                    <label className="flex items-center gap-1.5 text-[11px] text-red-500 cursor-pointer mr-32 pr-2">
                      <input type="checkbox" checked={reqForm.delIn} onChange={e => setReqForm((s: any) => ({ ...s, delIn: e.target.checked }))} />
                      به‌جای اصلاح، حذف رکورد ورود درخواست شود
                    </label>
                  )}
                </div>
                <div className="space-y-1">
                  <div className="flex items-center gap-2">
                    <label className="flex items-center gap-2 text-sm text-theme-primary w-32 shrink-0">
                      <input type="checkbox" checked={reqForm.fixOut} onChange={e => setReqForm((s: any) => ({ ...s, fixOut: e.target.checked }))} /> اصلاح خروج
                    </label>
                    {reqForm.fixOut && reqForm.delOut ? (
                      <div className="input-theme text-sm text-theme-muted flex items-center justify-center flex-1">حذف می‌شود</div>
                    ) : (
                      <TimeSelect disabled={!reqForm.fixOut} value={reqForm.outTime} onChange={v => setReqForm((s: any) => ({ ...s, outTime: v }))} />
                    )}
                  </div>
                  {reqForm.fixOut && (
                    <label className="flex items-center gap-1.5 text-[11px] text-red-500 cursor-pointer mr-32 pr-2">
                      <input type="checkbox" checked={reqForm.delOut} onChange={e => setReqForm((s: any) => ({ ...s, delOut: e.target.checked }))} />
                      به‌جای اصلاح، حذف رکورد خروج درخواست شود
                    </label>
                  )}
                </div>
              </div>
            )}
            <div>
              <label className="block mb-1 text-theme-secondary text-xs">توضیحات</label>
              <textarea value={reqForm.description} onChange={e => setReqForm((s: any) => ({ ...s, description: e.target.value }))} className="input-theme text-sm" rows={2} placeholder="دلیل درخواست..." />
            </div>
            {(reqForm.kind === "SICK_LEAVE" || reqForm.kind === "SICK_HOURLY") && (
              <SickNoteField value={reqForm.attachment} uploading={reqUploading} onPick={onPickReqAttachment}
                onClear={() => setReqForm((s: any) => ({ ...s, attachment: "" }))} />
            )}
          </div>
        )}
      </Modal>

      <DayDetailModal
        open={!!detail}
        onClose={() => setDetail(null)}
        detail={detail}
        leaveAllowed={!detail?.row || leaveAllowed(detail.row.gregDate.slice(0, 10))}
        onRequestKind={(kind) => {
          const row = detail.row;
          setDetail(null);
          setReqForm((s: any) => ({ ...s, kind }));
          setModal({ row });
        }}
      />
    </div>
  );
}

function PastDayNote({ deadline }: { deadline: number | null }) {
  return (
    <p className="mt-1.5 text-[11px] text-orange-700 dark:text-orange-300 leading-5">
      برای روز گذشته درخواست مرخصی لازم نیست؛ سامانه خودش آن را محاسبه می‌کند. اگر بیمار بوده‌اید، روز را با گواهی پزشک به استعلاجی تبدیل کنید
      {deadline != null ? ` (تا ${faNum(deadline)} روز پس از همان روز)` : ""}.
    </p>
  );
}

const reqLabel = (q: any) => q.targetStatus ? STATUS_FA[q.targetStatus] || q.targetStatus
  : q.leaveMinutes ? (q.isSickLeave ? "استعلاجی ساعتی" : "مرخصی ساعتی")
  : q.type === "EXPLANATION" ? "توضیح"
  : q.clearCheckIn || q.clearCheckOut ? "حذف رکورد ورود/خروج" : "اصلاح ساعت";
const faStamp = (iso: string) => new Date(iso).toLocaleString("fa-IR", { dateStyle: "short", timeStyle: "short", timeZone: "Asia/Tehran" });

/** One of the person's own requests with everything that was asked and what was decided. */
function MyRequestCard({ q }: { q: any }) {
  const hourly = !!q.leaveMinutes && !q.targetStatus;
  const parts: string[] = [];
  if (hourly) parts.push(`${q.requestedIn && q.requestedOut ? `از ${faTime(q.requestedIn)} تا ${faTime(q.requestedOut)} · ` : ""}${fmtMin(q.leaveMinutes)} ساعت`);
  else {
    if (q.clearCheckIn) parts.push("حذف ورود"); else if (q.requestedIn) parts.push(`ورود ${faTime(q.requestedIn)}`);
    if (q.clearCheckOut) parts.push("حذف خروج"); else if (q.requestedOut) parts.push(`خروج ${faTime(q.requestedOut)}`);
  }
  const rejected = q.status === "REJECTED";
  return (
    <div className="text-sm border border-theme rounded-lg px-3 py-2 space-y-1">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <span className="text-theme-primary">{faDOW(q.gregDate)} <span dir="ltr">{faDate(q.gregDate)}</span></span>
        <span className="text-theme-primary font-medium">{reqLabel(q)}</span>
        {parts.length > 0 && <span className="text-theme-muted text-xs">{parts.join(" · ")}</span>}
        {q.attachment && (
          <a href={attachmentUrl(q.attachment)} target="_blank" rel="noopener noreferrer" className="flex items-center gap-1 text-xs text-brand-600 hover:underline">
            <Paperclip className="w-3 h-3" /> برگه مرخصی
          </a>
        )}
        <span className="ms-auto flex items-center gap-2">
          {q.noticePenalty > 0 && <span className="text-[11px] text-red-600" title="کسر امتیاز پیش‌اعلام (در صورت تایید)">{faNum(q.noticePenalty)}- امتیاز</span>}
          <span className={`text-xs px-2 py-0.5 rounded-full ${q.status === "APPROVED" ? "bg-green-500/15 text-green-600" : rejected ? "bg-red-500/15 text-red-600" : "bg-amber-500/15 text-amber-600"}`}>{REQ_STATUS_FA[q.status] || q.status}</span>
        </span>
      </div>
      {q.description && <div className="text-xs text-theme-muted whitespace-pre-wrap break-words">توضیح شما: <span className="text-theme-primary">{q.description}</span></div>}
      {(q.decisionNote || rejected) && (
        <div className={`text-xs rounded-md px-2 py-1.5 whitespace-pre-wrap break-words ${rejected ? "bg-red-500/10 text-red-600" : "bg-green-500/10 text-green-700 dark:text-green-400"}`}>
          {rejected ? "دلیل رد" : "یادداشت"}: {q.decisionNote || "توضیحی ثبت نشده است"}
        </div>
      )}
      <div className="text-[11px] text-theme-muted">
        ثبت: {faStamp(q.createdAt)}
        {q.decidedAt && <> · بررسی: {faStamp(q.decidedAt)}{q.decidedByName ? ` توسط ${q.decidedByName}` : ""}</>}
      </div>
    </div>
  );
}

function Sum({ label, value, cls }: { label: string; value: string; cls?: string }) {
  return (
    <div className="bg-theme-card border border-theme rounded-xl p-3 text-center">
      <div className={`text-lg font-bold ${cls || "text-theme-primary"}`} dir="ltr">{value}</div>
      <div className="text-[11px] text-theme-muted">{label}</div>
    </div>
  );
}
