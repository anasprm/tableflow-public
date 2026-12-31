import React, { useEffect, useRef } from 'react';
import { X } from 'lucide-react';

function useOverlayFocus(open, onClose) {
  const containerRef = useRef(null);
  useEffect(() => {
    if (!open) return;
    const container = containerRef.current;
    const focusables = () => [...(container?.querySelectorAll('button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), a[href], [tabindex]:not([tabindex="-1"])') || [])];
    const first = focusables()[0];
    first?.focus();
    const onKey = (e) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
        return;
      }
      if (e.key !== 'Tab') return;
      const items = focusables();
      if (!items.length) return;
      const firstItem = items[0];
      const lastItem = items[items.length - 1];
      if (e.shiftKey && document.activeElement === firstItem) {
        e.preventDefault();
        lastItem.focus();
      } else if (!e.shiftKey && document.activeElement === lastItem) {
        e.preventDefault();
        firstItem.focus();
      }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open, onClose]);
  return containerRef;
}

export function PremiumModal({
  open,
  onClose,
  title,
  description,
  children,
  footer,
  size = 'md',
  tone = 'default',
}) {
  const containerRef = useOverlayFocus(open, onClose);
  if (!open) return null;
  const width = {
    sm: 'max-w-sm',
    md: 'max-w-lg',
    lg: 'max-w-2xl',
    xl: 'max-w-4xl',
  }[size] || 'max-w-lg';
  const toneClass = tone === 'danger'
    ? 'border-red-200'
    : tone === 'dark'
      ? 'border-[#2f3542] bg-[#18202f] text-white'
      : 'border-[#e2e5ec] bg-white';
  return (
    <div
      ref={containerRef}
      className="tf-animate-fade fixed inset-0 z-[70] flex items-end justify-center bg-[#101828]/55 p-0 backdrop-blur-[2px] sm:items-center sm:p-5"
      role="dialog"
      aria-modal="true"
      aria-label={title}
      onMouseDown={(e) => e.target === e.currentTarget && onClose()}
    >
      <div
        className={`tf-animate-modal w-full ${width} overflow-hidden rounded-t-[22px] border shadow-[0_28px_90px_-42px_rgba(16,24,40,.55)] sm:rounded-[22px] ${toneClass}`}
        onMouseDown={(e) => e.stopPropagation()}
      >
        <div className={`flex items-start justify-between gap-4 border-b px-5 py-4 ${tone === 'dark' ? 'border-white/10' : 'border-[#eceef4]'}`}>
          <div className="min-w-0">
            <h2 className={`text-lg font-bold tracking-tight ${tone === 'dark' ? 'text-white' : 'text-[#18202f]'}`}>{title}</h2>
            {description && <p className={`mt-1 text-xs leading-relaxed ${tone === 'dark' ? 'text-slate-300' : 'text-[#667085]'}`}>{description}</p>}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close dialog"
            className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl transition ${tone === 'dark' ? 'text-slate-300 hover:bg-white/10 hover:text-white' : 'text-[#667085] hover:bg-[#f2f3f7] hover:text-[#18202f]'}`}
          >
            <X className="h-4 w-4" />
          </button>
        </div>
        <div className="max-h-[72vh] overflow-y-auto px-5 py-5">{children}</div>
        {footer && <div className={`border-t px-5 py-4 ${tone === 'dark' ? 'border-white/10' : 'border-[#eceef4]'}`}>{footer}</div>}
      </div>
    </div>
  );
}

export function PremiumDrawer({
  open,
  onClose,
  title,
  description,
  children,
  footer,
  width = 'max-w-md',
}) {
  const containerRef = useOverlayFocus(open, onClose);
  if (!open) return null;
  return (
    <div
      ref={containerRef}
      className="tf-animate-fade fixed inset-0 z-[70] flex justify-end bg-[#101828]/55 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-label={title}
      onMouseDown={(e) => e.target === e.currentTarget && onClose()}
    >
      <div
        className={`tf-animate-sheet-sm-modal flex h-full w-full ${width} flex-col border-l border-[#e2e5ec] bg-white shadow-[0_24px_70px_-38px_rgba(16,24,40,.45)]`}
        onMouseDown={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-4 border-b border-[#eceef4] px-5 py-4">
          <div className="min-w-0">
            <h2 className="text-lg font-bold tracking-tight text-[#18202f]">{title}</h2>
            {description && <p className="mt-1 text-xs leading-relaxed text-[#667085]">{description}</p>}
          </div>
          <button type="button" onClick={onClose} aria-label="Close drawer" className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-[#667085] hover:bg-[#f2f3f7] hover:text-[#18202f]">
            <X className="h-4 w-4" />
          </button>
        </div>
        <div className="flex-1 overflow-y-auto px-5 py-5">{children}</div>
        {footer && <div className="border-t border-[#eceef4] px-5 py-4">{footer}</div>}
      </div>
    </div>
  );
}
