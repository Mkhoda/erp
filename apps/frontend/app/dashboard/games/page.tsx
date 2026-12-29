"use client";
import React from "react";
import Link from "next/link";
import { Gamepad2, Brain, Trophy, Medal, ChevronLeft } from "lucide-react";
import { pageTitle } from "../../../lib/branding";
import { readError } from "../../../lib/http";
import { useToast } from "../../components/ui/Toast";

const API = process.env.NEXT_PUBLIC_API_URL || "/api";
const faNum = (n: number | string) => String(n).replace(/[0-9]/g, (d) => "۰۱۲۳۴۵۶۷۸۹"[+d]);

const PERIODS = [
  { id: "day", label: "امروز" },
  { id: "month", label: "این ماه" },
  { id: "all", label: "همه‌ی زمان‌ها" },
] as const;

export default function GamesHubPage() {
  React.useEffect(() => { document.title = pageTitle("بازی‌ها"); }, []);
  const toast = useToast();
  const token = typeof window !== "undefined" ? localStorage.getItem("token") : null;
  const h = { Authorization: `Bearer ${token}` };

  const [period, setPeriod] = React.useState<"day" | "month" | "all">("month");
  const [level, setLevel] = React.useState("medium");
  const [levels, setLevels] = React.useState<{ key: string; label: string; enabled: boolean }[]>([]);
  const [board, setBoard] = React.useState<any>(null);
  const [loading, setLoading] = React.useState(true);
  const [mwEnabled, setMwEnabled] = React.useState(true);

  React.useEffect(() => {
    fetch(`${API}/games/settings`, { headers: h }).then(r => r.ok ? r.json() : null).then(s => {
      if (!s) return;
      setMwEnabled(!!s.enabled && !!s.mindwarmup?.enabled);
      const lv = Object.entries(s.mindwarmup?.levels ?? {}).map(([key, v]: any) => ({ key, label: v.label, enabled: v.enabled }));
      setLevels(lv);
      const first = lv.find(l => l.enabled);
      if (first && !lv.find(l => l.key === level && l.enabled)) setLevel(first.key);
    });
    // eslint-disable-next-line
  }, []);

  React.useEffect(() => {
    let alive = true;
    setLoading(true);
    fetch(`${API}/games/mindwarmup/leaderboard?period=${period}&level=${level}`, { headers: h })
      .then(async r => { if (!r.ok) { toast.error(await readError(r, "خطا در دریافت رتبه‌بندی")); return null; } return r.json(); })
      .then(d => { if (alive && d) setBoard(d); })
      .finally(() => { if (alive) setLoading(false); });
    return () => { alive = false; };
    // eslint-disable-next-line
  }, [period, level]);

  const medal = (rank: number) => rank === 1 ? "text-amber-500" : rank === 2 ? "text-slate-400" : rank === 3 ? "text-orange-600" : "text-theme-muted";

  return (
    <div dir="rtl" className="max-w-4xl mx-auto space-y-6">
      <div className="card-theme card-theme-body flex items-center gap-3">
        <div className="bg-gradient-to-r from-brand-500 to-fuchsia-500 p-2 rounded-lg"><Gamepad2 className="w-5 h-5 text-white" /></div>
        <div>
          <h1 className="text-xl font-bold text-theme-primary">بازی‌ها</h1>
          <p className="text-sm text-theme-secondary">بازی‌های ذهنی و رتبه‌بندی کاربران</p>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-4">
        {mwEnabled && (
          <Link href="/dashboard/games/mindwarmup" className="card-theme card-theme-body flex items-center justify-between hover:ring-2 hover:ring-fuchsia-400 transition">
            <div className="flex items-center gap-3">
              <Brain className="w-8 h-8 text-fuchsia-500" />
              <div>
                <p className="font-bold text-theme-primary">ذهن‌گرم‌کن</p>
                <p className="text-xs text-theme-secondary">محاسبه ذهنی با زمان؛ سه سطح آسان، متوسط و سخت</p>
              </div>
            </div>
            <ChevronLeft className="w-5 h-5 text-theme-muted" />
          </Link>
        )}
      </div>

      <div className="card-theme">
        <div className="card-theme-body space-y-4">
          <div className="flex items-center gap-2 text-theme-primary font-semibold"><Trophy className="w-5 h-5 text-amber-500" />رتبه‌بندی ذهن‌گرم‌کن</div>
          <div className="flex flex-wrap gap-2 justify-between">
            <div className="flex gap-1 p-1 rounded-lg bg-theme-secondary">
              {PERIODS.map(p => (
                <button key={p.id} onClick={() => setPeriod(p.id)}
                  className={`px-3 py-1.5 rounded-md text-sm ${period === p.id ? "bg-theme-card shadow font-semibold text-theme-primary" : "text-theme-secondary"}`}>{p.label}</button>
              ))}
            </div>
            <div className="flex gap-1 p-1 rounded-lg bg-theme-secondary">
              {levels.filter(l => l.enabled).map(l => (
                <button key={l.key} onClick={() => setLevel(l.key)}
                  className={`px-3 py-1.5 rounded-md text-sm ${level === l.key ? "bg-theme-card shadow font-semibold text-theme-primary" : "text-theme-secondary"}`}>{l.label}</button>
              ))}
            </div>
          </div>

          {loading && !board ? (
            <p className="text-center text-theme-muted py-8">در حال بارگذاری...</p>
          ) : board && board.rows.length === 0 ? (
            <p className="text-center text-theme-muted py-8">هنوز بازی‌ای ثبت نشده است.</p>
          ) : board && (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="text-theme-muted text-xs">
                  <tr><th className="text-right py-2 w-16">رتبه</th><th className="text-right">نام</th><th className="text-right">بهترین امتیاز</th><th className="text-right">تعداد بازی</th></tr>
                </thead>
                <tbody>
                  {board.rows.map((r: any) => (
                    <tr key={r.userId} className={`border-t border-theme ${r.isMe ? "bg-brand-50 dark:bg-brand-950/40" : ""}`}>
                      <td className="py-2">
                        <span className={`flex items-center gap-1 font-bold ${medal(r.rank)}`}>
                          {r.rank <= 3 ? <Medal className="w-4 h-4" /> : null}{faNum(r.rank)}
                        </span>
                      </td>
                      <td className="text-theme-primary">{r.name}{r.isMe ? " (شما)" : ""}</td>
                      <td className="font-semibold text-theme-primary">{faNum(r.best)}</td>
                      <td className="text-theme-secondary">{faNum(r.plays)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {board.me && board.me.rank > board.rows.length && (
                <p className="text-xs text-theme-muted mt-3">رتبه شما: {faNum(board.me.rank)} از {faNum(board.totalPlayers)} — بهترین امتیاز: {faNum(board.me.best)}</p>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
