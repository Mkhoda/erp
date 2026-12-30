"use client";
import React from "react";
import { createPortal } from "react-dom";
import { MoreVertical } from "lucide-react";

export type MenuItem = { label: string; icon: React.ElementType; onClick: () => void; danger?: boolean };

/** «⋯» menu of one row. Drawn on the page body, so the table's own scrolling cannot cut it off. */
export default function RowMenu({ items, label }: { items: MenuItem[]; label: string }) {
  const [at, setAt] = React.useState<{ top: number; left: number } | null>(null);
  const btn = React.useRef<HTMLButtonElement>(null);
  const menu = React.useRef<HTMLDivElement>(null);
  React.useEffect(() => {
    if (!at) return;
    menu.current?.querySelector("button")?.focus();
    const close = (e: Event) => { if (!(e.target instanceof Node && (menu.current?.contains(e.target) || btn.current?.contains(e.target)))) setAt(null); };
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") { setAt(null); btn.current?.focus(); }
      if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
      e.preventDefault();
      const all = [...menu.current!.querySelectorAll("button")];
      all[(all.indexOf(document.activeElement as HTMLButtonElement) + (e.key === "ArrowDown" ? 1 : -1) + all.length) % all.length]?.focus();
    };
    document.addEventListener("pointerdown", close); window.addEventListener("scroll", close, true); window.addEventListener("resize", close); document.addEventListener("keydown", key);
    return () => { document.removeEventListener("pointerdown", close); window.removeEventListener("scroll", close, true); window.removeEventListener("resize", close); document.removeEventListener("keydown", key); };
  }, [at]);
  if (!items.length) return null;
  function open() {
    if (at) return setAt(null);
    const r = btn.current!.getBoundingClientRect(), height = items.length * 44 + 12, width = 232;
    setAt({ top: r.bottom + height + 8 > window.innerHeight ? Math.max(8, r.top - height - 4) : r.bottom + 4, left: Math.min(Math.max(8, r.left), window.innerWidth - width - 8) });
  }
  return (
    <>
      <button ref={btn} type="button" aria-haspopup="menu" aria-expanded={!!at} aria-label={label} onClick={open} className="flex items-center justify-center w-9 h-9 rounded-lg text-theme-secondary hover:bg-theme-hover max-md:w-11 max-md:h-11"><MoreVertical className="w-4 h-4" /></button>
      {at && createPortal(
        <div ref={menu} role="menu" dir="rtl" style={{ top: at.top, left: at.left, width: 232 }} className="fixed z-[60] p-1.5 rounded-xl border border-theme bg-theme-card shadow-xl">
          {items.map(i => (
            <button key={i.label} type="button" role="menuitem" onClick={() => { setAt(null); i.onClick(); }} className={`flex items-center gap-2.5 w-full h-11 px-3 rounded-lg text-sm ${i.danger ? "text-red-600 hover:bg-red-500/10" : "text-theme-primary hover:bg-theme-hover"}`}><i.icon className="w-4 h-4 opacity-80" />{i.label}</button>
          ))}
        </div>, document.body)}
    </>
  );
}
