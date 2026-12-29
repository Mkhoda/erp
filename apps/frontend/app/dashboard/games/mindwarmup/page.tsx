"use client";
import React from "react";
import Link from "next/link";
import { Brain, Timer, Play, Trophy, RotateCcw, CheckCircle2, XCircle, MinusCircle, Loader2, ChevronRight } from "lucide-react";
import { pageTitle } from "../../../../lib/branding";
import { readError } from "../../../../lib/http";
import { useToast } from "../../../components/ui/Toast";

const API = process.env.NEXT_PUBLIC_API_URL || "/api";
const faNum = (n: number | string) => String(n).replace(/[0-9]/g, (d) => "۰۱۲۳۴۵۶۷۸۹"[+d]);
const fmtSec = (s: number) => faNum(`${Math.floor(s / 60)}:${String(Math.max(0, s) % 60).padStart(2, "0")}`);
const fmtDate = (iso: string) => new Date(iso).toLocaleString("fa-IR", { dateStyle: "short", timeStyle: "short" });

type Level = { key: string; label: string; enabled: boolean };
type Session = { sessionId: string; level: string; levelLabel: string; timeLimitSec: number; startedAt: string; questions: string[] };
type Result = {
  levelLabel: string; score: number; correct: number; wrong: number; skipped: number; total: number;
  timedOut: boolean; durationMs: number;
  answers: { expr: string; correctAnswer: number; given: number | null }[];
};

export default function MindWarmupPage() {
  React.useEffect(() => { document.title = pageTitle("ذهن‌گرم‌کن"); }, []);
  const toast = useToast();
  const token = typeof window !== "undefined" ? localStorage.getItem("token") : null;
  const h = { Authorization: `Bearer ${token}`, "Content-Type": "application/json" };

  const [enabled, setEnabled] = React.useState<boolean | null>(null);
  const [levels, setLevels] = React.useState<Level[]>([]);
  const [me, setMe] = React.useState<any>(null);
  const [stage, setStage] = React.useState<"select" | "playing" | "result">("select");
  const [starting, setStarting] = React.useState(false);
  const [session, setSession] = React.useState<Session | null>(null);
  const [endAt, setEndAt] = React.useState(0);
  const [now, setNow] = React.useState(Date.now());
  const [idx, setIdx] = React.useState(0);
  const [input, setInput] = React.useState("");
  const answersRef = React.useRef<(number | null)[]>([]);
  const [result, setResult] = React.useState<Result | null>(null);
  const finishingRef = React.useRef(false);
  const inputRef = React.useRef<HTMLInputElement>(null);

  const loadMe = React.useCallback(async () => {
    const [s, m] = await Promise.all([
      fetch(`${API}/games/settings`, { headers: h }).then(r => r.ok ? r.json() : null),
      fetch(`${API}/games/mindwarmup/me`, { headers: h }).then(r => r.ok ? r.json() : null),
    ]);
    if (s) {
      setEnabled(!!s.enabled && !!s.mindwarmup?.enabled);
      setLevels(Object.entries(s.mindwarmup?.levels ?? {}).map(([key, v]: any) => ({ key, label: v.label, enabled: v.enabled })));
    }
    if (m) setMe(m);
  }, []);
  React.useEffect(() => { loadMe(); }, [loadMe]);

  const finish = React.useCallback(async (sess: Session, answers: (number | null)[]) => {
    if (finishingRef.current) return;
    finishingRef.current = true;
    try {
      const res = await fetch(`${API}/games/mindwarmup/finish`, {
        method: "POST", headers: h, body: JSON.stringify({ sessionId: sess.sessionId, answers }),
      });
      if (!res.ok) { toast.error(await readError(res, "خطا در ثبت امتیاز")); setStage("select"); return; }
      setResult(await res.json());
      setStage("result");
      loadMe();
    } finally { finishingRef.current = false; }
    // eslint-disable-next-line
  }, [loadMe]);

  // Countdown; when it hits zero the game is submitted with what was answered.
  React.useEffect(() => {
    if (stage !== "playing" || !session) return;
    const t = setInterval(() => {
      const n = Date.now();
      setNow(n);
      if (n >= endAt) { clearInterval(t); finish(session, answersRef.current); }
    }, 250);
    return () => clearInterval(t);
  }, [stage, session, endAt, finish]);

  React.useEffect(() => { if (stage === "playing") inputRef.current?.focus(); }, [stage, idx]);

  async function start(level: string) {
    setStarting(true);
    try {
      const res = await fetch(`${API}/games/mindwarmup/start`, { method: "POST", headers: h, body: JSON.stringify({ level }) });
      if (!res.ok) { toast.error(await readError(res, "خطا در شروع بازی")); return; }
      const s: Session = await res.json();
      answersRef.current = Array(s.questions.length).fill(null);
      setSession(s);
      setIdx(0);
      setInput("");
      setResult(null);
      setNow(Date.now());
      setEndAt(Date.now() + s.timeLimitSec * 1000);
      setStage("playing");
    } finally { setStarting(false); }
  }

  function advance(value: number | null) {
    if (!session) return;
    answersRef.current[idx] = value;
    setInput("");
    if (idx + 1 >= session.questions.length) { finish(session, answersRef.current); return; }
    setIdx(idx + 1);
  }

  function submit(e: React.FormEvent) {
    e.preventDefault();
    if (input.trim() === "") return;
    advance(Number(input));
  }

  function quit() {
    // Leaving mid-game discards the session (it was never finished, so nothing is scored).
    setStage("select");
    setSession(null);
    loadMe();
  }

  if (enabled === false) {
    return (
      <div dir="rtl" className="max-w-3xl mx-auto card-theme card-theme-body text-center text-theme-secondary">
        این بازی در حال حاضر فعال نیست.
      </div>
    );
  }

  const remainingSec = Math.max(0, Math.ceil((endAt - now) / 1000));
  const total = session?.questions.length ?? 0;
  const urgent = remainingSec <= 10 && stage === "playing";

  return (
    <div dir="rtl" className="max-w-3xl mx-auto space-y-6">
      <div className="card-theme card-theme-body flex items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="bg-gradient-to-r from-fuchsia-500 to-brand-500 p-2 rounded-lg"><Brain className="w-5 h-5 text-white" /></div>
          <div>
            <h1 className="text-xl font-bold text-theme-primary">ذهن‌گرم‌کن</h1>
            <p className="text-sm text-theme-secondary">محاسبه ذهنی در زمان محدود؛ هر روز قبل از شروع کار</p>
          </div>
        </div>
        <Link href="/dashboard/games" className="text-sm text-brand-600 dark:text-brand-400 flex items-center gap-1 whitespace-nowrap">
          رتبه‌بندی <ChevronRight className="w-4 h-4 rotate-180" />
        </Link>
      </div>

      {stage === "select" && (
        <>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            {levels.filter(l => l.enabled).map(l => (
              <button key={l.key} onClick={() => start(l.key)} disabled={starting}
                className="card-theme card-theme-body text-right hover:ring-2 hover:ring-brand-400 transition disabled:opacity-50">
                <div className="flex items-center justify-between">
                  <span className="font-bold text-theme-primary">سطح {l.label}</span>
                  {starting ? <Loader2 className="w-4 h-4 animate-spin" /> : <Play className="w-4 h-4 text-brand-500" />}
                </div>
                <p className="text-xs text-theme-muted mt-2">رکورد شما: {faNum(me?.bestByLevel?.[l.key] ?? 0)} امتیاز</p>
              </button>
            ))}
          </div>

          <div className="card-theme card-theme-body space-y-3">
            <div className="flex flex-wrap gap-4 text-sm text-theme-secondary">
              <span>تعداد بازی‌ها: <b className="text-theme-primary">{faNum(me?.playsTotal ?? 0)}</b></span>
              <span>امروز: <b className="text-theme-primary">{me?.playedToday ? "بازی کردید ✓" : "هنوز بازی نکرده‌اید"}</b></span>
            </div>
            {me?.history?.length > 0 && (
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead className="text-theme-muted text-xs">
                    <tr><th className="text-right py-2">تاریخ</th><th className="text-right">سطح</th><th className="text-right">درست</th><th className="text-right">امتیاز</th></tr>
                  </thead>
                  <tbody>
                    {me.history.map((r: any) => (
                      <tr key={r.id} className="border-t border-theme">
                        <td className="py-2">{fmtDate(r.finishedAt)}</td>
                        <td>{levels.find(l => l.key === r.level)?.label ?? r.level}</td>
                        <td>{faNum(`${r.correct}/${r.total}`)}{r.timedOut ? " (وقت تمام شد)" : ""}</td>
                        <td className="font-semibold text-theme-primary">{faNum(r.score ?? 0)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </>
      )}

      {stage === "playing" && session && (
        <div className="card-theme card-theme-body space-y-6">
          <div className="flex items-center justify-between text-sm">
            <span className="text-theme-secondary">سوال {faNum(idx + 1)} از {faNum(total)}</span>
            <span className={`flex items-center gap-1 font-mono text-lg font-bold ${urgent ? "text-red-600 animate-pulse" : "text-theme-primary"}`} dir="ltr">
              <Timer className="w-5 h-5" />{fmtSec(remainingSec)}
            </span>
          </div>
          <div className="h-2 rounded-full bg-theme-secondary overflow-hidden">
            <div className="h-full bg-gradient-to-r from-fuchsia-500 to-brand-500 transition-all"
              style={{ width: `${(idx / total) * 100}%` }} />
          </div>

          <div className="text-center py-6 text-4xl sm:text-5xl font-bold text-theme-primary" dir="ltr">
            {session.questions[idx].replace(/−/g, "-")} <span className="text-theme-muted">=</span> ?
          </div>

          <form onSubmit={submit} className="flex items-center gap-3 justify-center">
            <input ref={inputRef} type="number" inputMode="numeric" dir="ltr" value={input}
              onChange={e => setInput(e.target.value)} placeholder="جواب"
              className="input-theme w-48 text-center text-2xl font-bold" />
            <button type="submit" disabled={input.trim() === ""} className="btn-theme-primary px-6 disabled:opacity-50">ثبت</button>
            <button type="button" onClick={() => advance(null)} className="btn-theme-secondary px-4">رد کردن</button>
          </form>

          <div className="text-center">
            <button onClick={quit} className="text-xs text-theme-muted hover:text-red-600">انصراف از این بازی (امتیازی ثبت نمی‌شود)</button>
          </div>
        </div>
      )}

      {stage === "result" && result && (
        <div className="card-theme card-theme-body space-y-6">
          <div className="text-center space-y-2">
            <Trophy className="w-10 h-10 mx-auto text-amber-500" />
            <p className="text-sm text-theme-secondary">امتیاز شما در سطح {result.levelLabel}</p>
            <p className="text-5xl font-extrabold text-theme-primary">{faNum(result.score)}</p>
            {result.timedOut && <p className="text-sm text-red-600">زمان تمام شد؛ این بازی امتیازی ندارد.</p>}
          </div>
          <div className="grid grid-cols-3 gap-3 text-center">
            <div className="rounded-xl p-3 bg-green-50 dark:bg-green-950/40"><CheckCircle2 className="w-5 h-5 mx-auto text-green-600" /><div className="font-bold">{faNum(result.correct)}</div><div className="text-xs text-theme-muted">درست</div></div>
            <div className="rounded-xl p-3 bg-red-50 dark:bg-red-950/40"><XCircle className="w-5 h-5 mx-auto text-red-600" /><div className="font-bold">{faNum(result.wrong)}</div><div className="text-xs text-theme-muted">نادرست</div></div>
            <div className="rounded-xl p-3 bg-theme-secondary"><MinusCircle className="w-5 h-5 mx-auto text-theme-muted" /><div className="font-bold">{faNum(result.skipped)}</div><div className="text-xs text-theme-muted">بی‌پاسخ</div></div>
          </div>
          <div className="overflow-x-auto max-h-80 overflow-y-auto">
            <table className="w-full text-sm" dir="ltr">
              <tbody>
                {result.answers.map((a, i) => {
                  const ok = a.given !== null && Number(a.given) === a.correctAnswer;
                  return (
                    <tr key={i} className="border-t border-theme">
                      <td className="py-1.5 text-theme-secondary">{faNum(i + 1)}</td>
                      <td className="py-1.5 font-mono">{a.expr.replace(/−/g, "-")} = {faNum(a.correctAnswer)}</td>
                      <td className={`py-1.5 font-mono ${ok ? "text-green-600" : "text-red-600"}`}>{a.given === null ? "—" : faNum(a.given)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <div className="flex justify-center gap-3">
            <button onClick={() => setStage("select")} className="btn-theme-secondary flex items-center gap-2"><RotateCcw className="w-4 h-4" />بازگشت</button>
            <button onClick={() => { const lv = session?.level; if (lv) start(lv); }} className="btn-theme-primary flex items-center gap-2"><Play className="w-4 h-4" />بازی دوباره</button>
          </div>
        </div>
      )}
    </div>
  );
}
