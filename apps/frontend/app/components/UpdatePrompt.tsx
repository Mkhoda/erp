"use client";
import React from "react";
import { RefreshCw } from "lucide-react";
import { applyUpdate, isUpdateAvailable, onUpdateOffered } from "../../lib/appUpdate";

const CHECK_EVERY = 5 * 60_000;
const MIN_GAP = 30_000;
const SNOOZE = 60 * 60_000;

/** «نسخه جدید آماده است»: nothing reloads until the person agrees, so half-written forms are not lost. */
export default function UpdatePrompt() {
  const [open, setOpen] = React.useState(false);
  const [updating, setUpdating] = React.useState(false);
  const snoozedUntil = React.useRef(0);

  React.useEffect(() => {
    let last = 0;
    const check = async () => {
      const now = Date.now();
      if (document.hidden || now - last < MIN_GAP || now < snoozedUntil.current) return;
      last = now;
      if (await isUpdateAvailable()) setOpen(true);
    };
    check();
    const timer = setInterval(check, CHECK_EVERY);
    // Phones keep the installed app in memory for days: check when it comes back to the screen.
    document.addEventListener("visibilitychange", check);
    const off = onUpdateOffered(() => setOpen(true));
    return () => { clearInterval(timer); document.removeEventListener("visibilitychange", check); off(); };
  }, []);

  if (!open) return null;
  return (
    <div role="alertdialog" aria-labelledby="update-title" aria-describedby="update-text" dir="rtl"
      className="print:hidden fixed inset-x-4 top-[calc(1rem+env(safe-area-inset-top))] z-[10040] mx-auto max-w-md rounded-2xl border border-theme bg-theme-card p-4 shadow-2xl">
      <div className="flex items-start gap-3">
        <span className="flex items-center justify-center w-10 h-10 rounded-xl bg-brand-500/15 text-brand-700 dark:text-brand-400 shrink-0">
          <RefreshCw className={`w-5 h-5 ${updating ? "animate-spin" : ""}`} />
        </span>
        <div className="min-w-0">
          <p id="update-title" className="text-sm font-bold text-theme-primary">نسخه جدید آماده است</p>
          <p id="update-text" className="mt-1 text-xs leading-6 text-theme-secondary">با به‌روزرسانی، برنامه دوباره باز می‌شود. اگر فرمی نیمه‌کاره دارید، اول آن را ذخیره کنید.</p>
        </div>
      </div>
      <div className="flex justify-end gap-2 mt-3">
        <button type="button" disabled={updating} className="btn-theme-secondary text-sm"
          onClick={() => { snoozedUntil.current = Date.now() + SNOOZE; setOpen(false); }}>بعداً</button>
        <button type="button" disabled={updating} className="btn-theme-primary text-sm"
          onClick={() => { setUpdating(true); applyUpdate(); }}>{updating ? "در حال به‌روزرسانی…" : "به‌روزرسانی"}</button>
      </div>
    </div>
  );
}
