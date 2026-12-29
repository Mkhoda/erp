"use client";
import React from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";
import { motion, AnimatePresence, useDragControls } from "framer-motion";
import { useIsPhone } from "../../../lib/phone-ui";

type Props = {
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  children: React.ReactNode;
  size?: "sm" | "md" | "lg" | "xl" | "full";
  footer?: React.ReactNode;
  /** Tapping outside closes it. Off by default so a half-filled form is not lost by a stray tap. */
  closeOnBackdrop?: boolean;
};

const sizeMap = {
  sm: "max-w-sm",
  md: "max-w-md",
  lg: "max-w-lg",
  xl: "max-w-3xl",
  full: "max-w-7xl",
};

/** Centred dialog on md+; on phones a bottom sheet that can be dragged down to close. */
export default function Modal({ open, onClose, title, subtitle, children, size = "md", footer, closeOnBackdrop }: Props) {
  const [mounted, setMounted] = React.useState(false);
  const panelRef = React.useRef<HTMLDivElement>(null);
  const phone = useIsPhone();
  const drag = useDragControls();
  const openRef = React.useRef(open);
  openRef.current = open;

  React.useEffect(() => { setMounted(true); }, []);

  React.useEffect(() => {
    if (!open) return;
    const h = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    document.addEventListener("keydown", h);
    return () => document.removeEventListener("keydown", h);
  }, [open, onClose]);

  // Chromium refuses to open native <select> dropdowns when an ancestor has any `transform`
  // set (even an at-rest identity one). Framer Motion leaves that inline transform in place
  // after the enter animation or a drag, so clear it once settled: visually identical, but
  // unblocks <select>s. Not while closing: that would flash the sheet back up.
  const settle = () => { if (openRef.current && panelRef.current) panelRef.current.style.transform = "none"; };

  if (!mounted) return null;

  const motionProps = phone
    ? { initial: { y: "100%" }, animate: { y: 0 }, exit: { y: "100%" }, transition: { duration: 0.28, ease: [0.32, 0.72, 0, 1] as const } }
    : {
        initial: { opacity: 0, scale: 0.95, y: 16 }, animate: { opacity: 1, scale: 1, y: 0 }, exit: { opacity: 0, scale: 0.95, y: 16 },
        transition: { duration: 0.2, ease: [0.16, 1, 0.3, 1] as const },
      };

  return createPortal(
    <AnimatePresence>
      {open && (
        <motion.div
          key="modal-backdrop"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: phone ? 0.25 : 0.15 }}
          onClick={closeOnBackdrop ? (e => { if (e.target === e.currentTarget) onClose(); }) : undefined}
          className="fixed inset-0 z-[9999] flex items-end md:items-center justify-center bg-black/50 md:backdrop-blur-sm md:p-4"
        >
          <motion.div
            ref={panelRef}
            key="modal-panel"
            role="dialog"
            aria-modal="true"
            aria-label={title}
            {...motionProps}
            onAnimationComplete={settle}
            drag={phone ? "y" : false}
            dragControls={drag}
            dragListener={false}
            dragConstraints={{ top: 0, bottom: 0 }}
            dragElastic={{ top: 0, bottom: 1 }}
            onDragEnd={(_, info) => { if (info.offset.y > 110 || info.velocity.y > 600) onClose(); }}
            onDragTransitionEnd={settle}
            className={`bg-theme-primary border-theme shadow-2xl w-full ${sizeMap[size]} flex flex-col max-md:max-w-none max-md:max-h-[92dvh] max-md:rounded-t-[24px] max-md:border-t md:border md:rounded-2xl md:max-h-[90vh]`}
            dir="rtl"
          >
            {/* Grab area: the handle and the title bar drag the sheet on phones */}
            <div className="shrink-0 max-md:touch-none" onPointerDown={phone ? (e => drag.start(e)) : undefined}>
              <div className="md:hidden flex justify-center pt-2.5"><span className="w-10 h-1 rounded-full bg-slate-300 dark:bg-slate-600" /></div>
              <div className="flex items-start justify-between px-5 pt-3 pb-3 md:px-6 md:py-4 md:border-b border-theme">
                <div>
                  <h3 className="font-semibold text-theme-primary text-base">{title}</h3>
                  {subtitle && <p className="text-theme-muted text-xs mt-0.5">{subtitle}</p>}
                </div>
                <button
                  onClick={onClose}
                  onPointerDown={e => e.stopPropagation()}
                  aria-label="بستن"
                  className="p-1.5 max-md:p-2 max-md:-my-1 hover:bg-theme-hover rounded-lg max-md:rounded-full max-md:bg-slate-500/10 text-theme-muted transition-colors mt-0.5 shrink-0"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            {/* Body */}
            <div className="sheet-body flex-1 overflow-y-auto overscroll-contain px-5 pt-1 pb-[calc(1.25rem+env(safe-area-inset-bottom))] md:px-6 md:py-5">
              {children}
            </div>

            {/* Footer */}
            {footer && (
              <div className="sheet-footer flex items-center justify-end gap-3 px-5 pt-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))] md:px-6 md:py-4 border-t border-theme shrink-0">
                {footer}
              </div>
            )}
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>,
    document.body,
  );
}
