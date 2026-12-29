"use client";
import React from "react";
import { useRouter } from "next/navigation";
import { Bell, X, Volume2, VolumeX } from "lucide-react";

type Alert = { id: number; title: string; body: string; url: string };

const SOUND_KEY = "alerts.sound";
const MAX_VISIBLE = 4;
const AUTO_HIDE_MS = 7000;

/** Short two-tone chime made with Web Audio, so no sound file has to be shipped. */
function playChime() {
  try {
    const Ctx = window.AudioContext || (window as any).webkitAudioContext;
    if (!Ctx) return;
    const ctx: AudioContext = new Ctx();
    const tone = (freq: number, start: number) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "sine";
      osc.frequency.value = freq;
      gain.gain.setValueAtTime(0.0001, ctx.currentTime + start);
      gain.gain.exponentialRampToValueAtTime(0.25, ctx.currentTime + start + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + start + 0.35);
      osc.connect(gain).connect(ctx.destination);
      osc.start(ctx.currentTime + start);
      osc.stop(ctx.currentTime + start + 0.4);
    };
    tone(880, 0);
    tone(1175, 0.16);
    setTimeout(() => ctx.close().catch(() => undefined), 800);
  } catch {
    // Browsers block audio until the user has interacted with the page; a silent popup is fine then.
  }
}

/** Pop-up cards for new chat messages while the user is somewhere else in the app. Sound can be muted. */
export default function IncomingAlerts() {
  const router = useRouter();
  const [alerts, setAlerts] = React.useState<Alert[]>([]);
  const [soundOn, setSoundOn] = React.useState(true);
  const seq = React.useRef(0);

  React.useEffect(() => {
    setSoundOn(localStorage.getItem(SOUND_KEY) !== "0");
  }, []);

  const dismiss = React.useCallback((id: number) => {
    setAlerts((list) => list.filter((a) => a.id !== id));
  }, []);

  React.useEffect(() => {
    const onIncoming = (e: Event) => {
      const d = (e as CustomEvent).detail || {};
      const id = ++seq.current;
      setAlerts((list) => [{ id, title: d.title || "پیام جدید", body: d.body || "", url: d.url || "/dashboard/messaging" }, ...list].slice(0, MAX_VISIBLE));
      if (localStorage.getItem(SOUND_KEY) !== "0") playChime();
      setTimeout(() => dismiss(id), AUTO_HIDE_MS);
    };
    window.addEventListener("erp:incoming", onIncoming);
    return () => window.removeEventListener("erp:incoming", onIncoming);
  }, [dismiss]);

  const toggleSound = () => {
    const next = !soundOn;
    setSoundOn(next);
    localStorage.setItem(SOUND_KEY, next ? "1" : "0");
    if (next) playChime();
  };

  if (alerts.length === 0) return null;
  return (
    <div dir="rtl" className="fixed top-4 max-md:top-[calc(env(safe-area-inset-top)+0.5rem)] right-4 z-[9996] flex flex-col gap-2 w-80 max-w-[calc(100vw-2rem)]" aria-live="polite">
      {alerts.map((a) => (
        <div
          key={a.id}
          role="button"
          tabIndex={0}
          onClick={() => { dismiss(a.id); router.push(a.url); }}
          onKeyDown={(e) => { if (e.key === "Enter") { dismiss(a.id); router.push(a.url); } }}
          className="flex items-start gap-3 rounded-2xl border border-theme bg-theme-card p-3 shadow-xl cursor-pointer hover:bg-theme-hover"
        >
          <div className="w-9 h-9 rounded-full bg-brand-500/15 text-brand-500 flex items-center justify-center shrink-0">
            <Bell className="w-4 h-4" />
          </div>
          <div className="flex-1 min-w-0">
            <div className="font-bold text-sm text-theme-primary truncate">{a.title}</div>
            <div className="text-xs text-theme-secondary line-clamp-2 mt-0.5">{a.body}</div>
          </div>
          <div className="flex flex-col items-center gap-1 shrink-0">
            <button
              onClick={(e) => { e.stopPropagation(); dismiss(a.id); }}
              aria-label="بستن"
              className="text-theme-muted hover:text-theme-primary"
            >
              <X className="w-4 h-4" />
            </button>
            <button
              onClick={(e) => { e.stopPropagation(); toggleSound(); }}
              aria-label={soundOn ? "قطع صدا" : "روشن کردن صدا"}
              title={soundOn ? "قطع صدای اعلان" : "روشن کردن صدای اعلان"}
              className="text-theme-muted hover:text-theme-primary"
            >
              {soundOn ? <Volume2 className="w-4 h-4" /> : <VolumeX className="w-4 h-4" />}
            </button>
          </div>
        </div>
      ))}
    </div>
  );
}
