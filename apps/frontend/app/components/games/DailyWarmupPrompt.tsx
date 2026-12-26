"use client";
import React from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Brain } from "lucide-react";

const API = process.env.NEXT_PUBLIC_API_URL || "/api";

// Shown once per day on the first dashboard page a user opens (“ذهنت رو گرم کن”).
// Dismissing or starting the game remembers today's date in localStorage.
export default function DailyWarmupPrompt() {
  const pathname = usePathname();
  const [open, setOpen] = React.useState(false);

  const todayKey = () => {
    const d = new Date();
    return `games:warmup-prompt:${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;
  };

  React.useEffect(() => {
    if (pathname?.startsWith("/dashboard/games")) return;
    if (localStorage.getItem(todayKey())) return;
    const token = localStorage.getItem("token");
    fetch(`${API}/games/daily-prompt`, { headers: { Authorization: `Bearer ${token}` } })
      .then(r => (r.ok ? r.json() : null))
      .then(d => { if (d?.show) setOpen(true); })
      .catch(() => {});
    // eslint-disable-next-line
  }, []);

  if (!open) return null;

  const close = () => { localStorage.setItem(todayKey(), "1"); setOpen(false); };

  return (
    <div dir="rtl" className="fixed inset-0 z-[9995] flex items-center justify-center bg-black/40 p-4">
      <div className="card-theme card-theme-body max-w-sm w-full text-center space-y-4">
        <Brain className="w-12 h-12 mx-auto text-fuchsia-500" />
        <h2 className="text-lg font-bold text-theme-primary">ذهنت رو گرم کن!</h2>
        <p className="text-sm text-theme-secondary">چند دقیقه محاسبه ذهنی، شروع خوبی برای امروز است.</p>
        <div className="flex justify-center gap-3">
          <button onClick={close} className="btn-theme-secondary px-4">بعداً</button>
          <Link href="/dashboard/games/mindwarmup" onClick={close} className="btn-theme-primary px-4">شروع ذهن‌گرم‌کن</Link>
        </div>
      </div>
    </div>
  );
}
