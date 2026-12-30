"use client";
import React from "react";
import { Check, Loader2, RotateCcw, Sparkles, X } from "lucide-react";
import { callApi } from "../settings/api";

/** Which assistant features the signed-in person has; all off until the server says otherwise. */
export function useAssistant() {
  const [me, setMe] = React.useState({ improveText: false, reportChat: false });
  React.useEffect(() => { callApi("/ai-assistant/me").then(setMe).catch(() => {}); }, []);
  return me;
}

/** «بهتر بنویس» under a text field: shows a better wording beside the person's own, and replaces it only on their word. */
export default function ImproveText({ value, kind, onUse, className = "" }: { value: string; kind: "note" | "report" | "task"; onUse: (text: string) => void; className?: string }) {
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [offer, setOffer] = React.useState<{ text: string; tips: string[] } | null>(null);
  const [before, setBefore] = React.useState<string | null>(null);
  const ready = value.trim().length >= 3;

  async function ask() {
    setBusy(true); setError(null); setOffer(null); setBefore(null);
    try { setOffer(await callApi("/ai-assistant/improve", "POST", { text: value, kind })); }
    catch (e: any) { setError(e.message); } finally { setBusy(false); }
  }

  return (
    <div className={className}>
      {!offer && (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <button type="button" onClick={ask} disabled={busy || !ready} title={ready ? undefined : "اول چند کلمه بنویسید"}
            className="inline-flex items-center gap-1.5 h-8 px-2.5 -mr-2.5 rounded-lg text-xs font-medium text-brand-700 dark:text-brand-400 hover:bg-brand-500/10 disabled:opacity-50 max-md:h-10">
            {busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5" />}{busy ? "در حال نوشتن..." : "بهتر بنویس"}
          </button>
          {before !== null && <button type="button" onClick={() => { onUse(before); setBefore(null); }} className="inline-flex items-center gap-1 h-8 text-xs text-theme-muted hover:text-theme-primary"><RotateCcw className="w-3.5 h-3.5" />برگرداندن متن خودم</button>}
          {error && <span role="alert" className="text-xs text-red-600">{error}</span>}
        </div>
      )}
      {offer && (
        <div className="mt-1.5 rounded-xl border border-brand-500/40 bg-brand-500/5 p-3" role="status">
          <p className="text-sm leading-7 text-theme-primary whitespace-pre-wrap">{offer.text}</p>
          {offer.tips.map(t => <p key={t} className="mt-1 text-xs leading-6 text-theme-muted">{t}</p>)}
          <div className="flex gap-2 mt-2.5">
            <button type="button" onClick={() => { setBefore(value); onUse(offer.text); setOffer(null); }} className="btn-theme-primary text-xs"><Check className="w-3.5 h-3.5 ml-1" />استفاده از این متن</button>
            <button type="button" onClick={() => setOffer(null)} className="btn-theme-secondary text-xs"><X className="w-3.5 h-3.5 ml-1" />متن خودم بماند</button>
          </div>
        </div>
      )}
    </div>
  );
}
