"use client";
import React from "react";
import { Bell, X } from "lucide-react";
import { enablePush, IOS_INSTALL_HINT, iosNeedsInstall, PUSH_FAILED_HINT, pushSupported, syncPushSubscription } from "../../lib/push";

const DISMISS_KEY = "push.dismissedAt";

/** Asks once (re-asks after 7 days if dismissed) to allow browser notifications; keeps the subscription fresh when already allowed. */
export default function PushPrompt() {
  const [show, setShow] = React.useState(false);
  const [denied, setDenied] = React.useState(false);
  const [failed, setFailed] = React.useState(false);
  const [ios, setIos] = React.useState(false); // iPhone browser tab: only the installed app can receive push

  React.useEffect(() => {
    // Signed in as someone else: registering now would hand this device's notifications to that person.
    if (localStorage.getItem("impersonator")) return;
    const install = iosNeedsInstall();
    setIos(install);
    if (!install && !pushSupported()) return;
    if (!install && Notification.permission === "granted") { syncPushSubscription().catch(() => undefined); return; }
    if (!install && Notification.permission === "denied") return;
    const at = +(localStorage.getItem(DISMISS_KEY) || 0);
    if (Date.now() - at > 7 * 86_400_000) setShow(true);
  }, []);

  if (!show) return null;
  const dismiss = () => { localStorage.setItem(DISMISS_KEY, String(Date.now())); setShow(false); };
  return (
    <div dir="rtl" className="fixed bottom-4 max-md:bottom-[calc(var(--m-tab)+0.75rem)] max-md:left-4 right-4 z-[9995] max-w-sm flex items-start gap-3 rounded-2xl border border-theme bg-theme-card p-4 shadow-xl">
      <Bell className="w-5 h-5 text-brand-500 mt-0.5 shrink-0" />
      <div className="flex-1 text-sm">
        <div className="font-bold text-theme-primary">اعلان‌های مرورگر را فعال کنید</div>
        <p className="text-theme-muted text-xs mt-1">پیام‌های جدید و تیکت‌ها حتی وقتی این صفحه بسته است به شما اطلاع داده می‌شود.{ios && ` ${IOS_INSTALL_HINT}.`}</p>
        {failed && <p className="text-red-600 text-xs mt-1">{PUSH_FAILED_HINT}</p>}
        {denied && <p className="text-red-600 text-xs mt-1">اجازه داده نشد؛ از تنظیمات مرورگر (آیکن قفل کنار آدرس) آن را فعال کنید.</p>}
        <div className="flex gap-2 mt-2">
          {!ios && <button className="btn-theme-primary px-3 py-1 rounded-lg text-xs" onClick={async () => { setFailed(false); const r = await enablePush(); if (r === "failed") setFailed(true); else if (r === "granted") setShow(false); else if (r === "denied") setDenied(true); else dismiss(); }}>فعال‌سازی</button>}
          <button className="btn-theme-secondary px-3 py-1 rounded-lg text-xs" onClick={dismiss}>بعداً</button>
        </div>
      </div>
      <button onClick={dismiss} aria-label="بستن" className="text-theme-muted"><X className="w-4 h-4" /></button>
    </div>
  );
}
