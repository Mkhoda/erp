"use client";
// Small building blocks shared by the phone layout of the dashboard pages. On md+ they render nothing extra.
import React from "react";
import { createPortal } from "react-dom";
import { ChevronDown, SlidersHorizontal } from "lucide-react";
import Modal from "../ui/Modal";
import { useIsPhone } from "../../../lib/phone-ui";

/** Puts buttons in the app header next to the bell (phones only). */
export function HeaderActions({ children }: { children: React.ReactNode }) {
  const phone = useIsPhone();
  const [slot, setSlot] = React.useState<HTMLElement | null>(null);
  React.useEffect(() => { setSlot(phone ? document.getElementById("m-header-actions") : null); }, [phone]);
  return slot ? createPortal(children, slot) : null;
}

/** Filters stay inline on md+; on phones they move into a bottom sheet opened from the header. */
export function PhoneFilters({ children, active = 0 }: { children: React.ReactNode; active?: number }) {
  const phone = useIsPhone();
  const [open, setOpen] = React.useState(false);
  if (!phone) return <>{children}</>;
  return (
    <>
      <HeaderActions>
        <button type="button" onClick={() => setOpen(true)} aria-label="فیلترها"
          className="relative flex items-center justify-center w-10 h-10 rounded-full text-theme-secondary active:bg-slate-500/10">
          <SlidersHorizontal className="w-5 h-5" />
          {active > 0 && <span className="absolute top-1.5 left-1.5 w-2 h-2 rounded-full bg-brand-500" />}
        </button>
      </HeaderActions>
      <Modal open={open} onClose={() => setOpen(false)} title="فیلترها" closeOnBackdrop
        footer={<button type="button" onClick={() => setOpen(false)} className="btn-theme-primary w-full justify-center py-3 text-sm">نمایش نتیجه</button>}>
        <div className="phone-filters">{children}</div>
      </Modal>
    </>
  );
}

/** One-tap choices in a row that scrolls sideways (phones only). */
export function PhoneChips<T extends string>({ items, value, onChange }: {
  items: { key: T; label: string }[]; value: T | null; onChange: (key: T) => void;
}) {
  return (
    <div className="md:hidden phone-scroll-row flex gap-2">
      {items.map(i => (
        <button key={i.key} type="button" onClick={() => onChange(i.key)} aria-pressed={value === i.key}
          className={`shrink-0 px-4 h-9 rounded-full text-[13px] transition-colors ${value === i.key
            ? "bg-brand-600 text-white font-medium" : "bg-theme-card border border-theme text-theme-secondary"}`}>
          {i.label}
        </button>
      ))}
    </div>
  );
}

/** A long secondary block, collapsed on phones and always open on md+. */
export function PhoneFold({ title, hint, children }: { title: string; hint?: string; children: React.ReactNode }) {
  const phone = useIsPhone();
  const [open, setOpen] = React.useState(false);
  if (!phone) return <>{children}</>;
  return (
    <section className="bg-theme-card border border-theme rounded-2xl overflow-hidden">
      <button type="button" onClick={() => setOpen(o => !o)} aria-expanded={open} className="w-full flex items-center gap-2 px-4 min-h-12 text-sm text-right">
        <span className="flex-1 font-medium text-theme-primary">{title}</span>
        {hint && <span className="text-xs text-theme-muted">{hint}</span>}
        <ChevronDown className={`w-4 h-4 text-theme-muted transition-transform ${open ? "rotate-180" : ""}`} />
      </button>
      {open && <div className="px-3 pb-3 space-y-3">{children}</div>}
    </section>
  );
}

/** Initials circle used on phone cards. */
export function Initials({ first, last }: { first?: string; last?: string }) {
  return (
    <span className="flex items-center justify-center w-10 h-10 rounded-full bg-brand-500/15 text-brand-700 dark:text-brand-400 text-sm font-semibold shrink-0">
      {first?.[0] || last?.[0] || "؟"}
    </span>
  );
}
