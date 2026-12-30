"use client";
import React from "react";

/** One block of a settings tab: title and explanation beside the controls on wide screens, above them on phones. */
export function SettingsBlock({ title, hint, children }: { title: string; hint?: React.ReactNode; children: React.ReactNode }) {
  return (
    <section className="grid lg:grid-cols-[260px_1fr] gap-x-10 gap-y-4 py-7 first:pt-1 border-b border-theme last:border-b-0">
      <div>
        <h2 className="text-sm font-semibold text-theme-primary">{title}</h2>
        {hint && <p className="mt-1.5 text-xs leading-6 text-theme-muted">{hint}</p>}
      </div>
      <div className="min-w-0">{children}</div>
    </section>
  );
}

export function Switch({ checked, onChange, label, hint, disabled }: { checked: boolean; onChange: (v: boolean) => void; label: string; hint?: React.ReactNode; disabled?: boolean }) {
  return (
    <button type="button" role="switch" aria-checked={checked} disabled={disabled} onClick={() => onChange(!checked)}
      className="flex items-start gap-3 w-full text-right disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-400 rounded-lg">
      <span className={`relative mt-0.5 w-11 h-6 rounded-full shrink-0 transition-colors ${checked ? "bg-brand-600" : "bg-slate-400/50"}`}>
        <span className={`absolute top-0.5 w-5 h-5 rounded-full bg-white shadow transition-all ${checked ? "right-[1.375rem]" : "right-0.5"}`} />
      </span>
      <span>
        <span className="block text-sm font-medium text-theme-primary">{label}</span>
        {hint && <span className="block mt-1 text-xs leading-6 text-theme-muted">{hint}</span>}
      </span>
    </button>
  );
}

export function NumberField({ label, unit, value, onChange, min = 0, max, hint }: { label: string; unit: string; value: string; onChange: (v: string) => void; min?: number; max?: number; hint?: React.ReactNode }) {
  return (
    <label className="block">
      <span className="block text-sm text-theme-primary">{label}</span>
      <span className="flex items-center gap-2 mt-1.5">
        <input type="number" inputMode="numeric" min={min} max={max} dir="ltr" value={value} onChange={e => onChange(e.target.value)} className="input-theme w-24! px-2! text-center" />
        <span className="text-sm text-theme-muted">{unit}</span>
      </span>
      {hint && <span className="block mt-1.5 text-xs leading-6 text-theme-muted">{hint}</span>}
    </label>
  );
}
