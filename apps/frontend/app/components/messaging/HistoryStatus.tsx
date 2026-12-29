"use client";
import React from "react";
import { useMessaging } from "../../../lib/messaging";

/** Loading / failed state of the active conversation's history. Renders nothing once it is loaded. */
export default function HistoryStatus({ convId }: { convId: string }) {
  const { history, reloadHistory } = useMessaging();
  const state = history[convId];
  if (state === "loading") {
    return (
      <div className="flex justify-center py-3" role="status" aria-label="در حال بارگذاری پیام‌ها">
        <div className="w-5 h-5 border-2 border-brand-500 border-t-transparent rounded-full animate-spin" />
      </div>
    );
  }
  if (state === "error") {
    return (
      <div className="flex items-center justify-center gap-2 py-3 text-xs text-red-500">
        پیام‌ها بارگذاری نشد
        <button type="button" onClick={() => reloadHistory(convId)} className="px-2.5 py-1 rounded-lg bg-brand-600 hover:bg-brand-700 text-white">تلاش دوباره</button>
      </div>
    );
  }
  return null;
}
