"use client";

import { type ReactNode, useEffect, useRef } from "react";

/**
 * Modal dialog on the native <dialog> element (focus trap and Escape built in).
 * It also closes when its page is hidden: Next keeps the previous page alive
 * after navigation, and a modal left open there would make the new page inert.
 */
/** `error` shows inside the modal, where it can be seen; the page behind is inert. */
export function Dialog({ open, title, onClose, error, children }: { open: boolean; title: string; onClose: () => void; error?: string | null; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (open && !el.open) el.showModal();
    if (!open && el.open) el.close();
    return () => {
      if (!el.open) return;
      // Hidden or unmounted, not closed by the person: don't report it as a close.
      el.dataset.silentClose = "1";
      el.close();
    };
  }, [open]);
  return (
    <dialog
      ref={ref}
      onClose={(e) => {
        if (e.currentTarget.dataset.silentClose) {
          delete e.currentTarget.dataset.silentClose;
          return;
        }
        onClose();
      }}
      onClick={(e) => e.target === e.currentTarget && onClose()}
      aria-label={title}
      className="m-auto w-[min(32rem,calc(100vw-2rem))] card p-0 text-text shadow-2xl backdrop:bg-[#0B1020]/50 backdrop:backdrop-blur-[2px]"
    >
      <div className="flex max-h-[85dvh] flex-col">
        <header className="flex items-center justify-between border-b border-border px-5 py-3">
          <h2 className="text-lg font-semibold">{title}</h2>
          <button type="button" onClick={onClose} aria-label="Close" className="rounded-lg p-2 text-muted hover:bg-surface-raised hover:text-text">
            ✕
          </button>
        </header>
        <div className="overflow-y-auto p-5">
          {error && (
            <div role="alert" className="mb-3 rounded-lg border border-danger/40 bg-danger/10 px-3 py-2 text-sm text-danger">
              {error}
            </div>
          )}
          {children}
        </div>
      </div>
    </dialog>
  );
}
