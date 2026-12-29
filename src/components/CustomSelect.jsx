import React, { useState, useRef, useEffect, useId } from 'react';
import { ChevronDown, Check } from 'lucide-react';

/**
 * Accessible custom dropdown select styled to match TableFlow's design system.
 * Eliminates harsh native OS select triangles and black-bordered popups.
 */
export default function CustomSelect({
  value,
  onChange,
  options = [],
  placeholder = 'Select…',
  ariaLabel,
  icon: Icon,
  dark = false,
  className = '',
  buttonClassName = '',
  menuAlign = 'left',
  disabled = false,
}) {
  const [open, setOpen] = useState(false);
  const [activeIdx, setActiveIdx] = useState(-1);
  const rootRef = useRef(null);
  const listId = useId();

  const normalized = options.map((opt) =>
    typeof opt === 'object' && opt !== null ? opt : { value: opt, label: String(opt) }
  );
  const selected = normalized.find((o) => String(o.value) === String(value));

  useEffect(() => {
    if (!open) return;
    const onDocDown = (e) => {
      if (rootRef.current && !rootRef.current.contains(e.target)) {
        setOpen(false);
      }
    };
    const onKey = (e) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onDocDown);
    window.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDocDown);
      window.removeEventListener('keydown', onKey);
    };
  }, [open]);

  const handleToggle = () => {
    if (disabled) return;
    setOpen((prev) => {
      const next = !prev;
      if (next) {
        const idx = normalized.findIndex((o) => String(o.value) === String(value));
        setActiveIdx(idx >= 0 ? idx : 0);
      }
      return next;
    });
  };

  const choose = (opt) => {
    onChange(opt.value);
    setOpen(false);
  };

  const onButtonKeyDown = (e) => {
    if (disabled) return;
    if (!open && (e.key === 'ArrowDown' || e.key === 'ArrowUp' || e.key === 'Enter' || e.key === ' ')) {
      e.preventDefault();
      handleToggle();
      return;
    }
    if (!open) return;
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActiveIdx((i) => Math.min(normalized.length - 1, i + 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActiveIdx((i) => Math.max(0, i - 1));
    } else if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      if (normalized[activeIdx]) choose(normalized[activeIdx]);
    }
  };

  const triggerStyle = dark
    ? 'border-[#333940] bg-[#181c1f] text-[#eef0f2] hover:border-[#495057] hover:bg-[#1f2428] focus-visible:border-[#d9480f]'
    : open
      ? 'border-[#171a1c] bg-white text-[#141618] shadow-[0_0_0_3px_rgba(23,26,28,0.08)]'
      : 'border-[#dfddd6] bg-white text-[#141618] shadow-[0_1px_2px_rgba(20,22,24,0.04)] hover:border-[#c9c6bd] hover:bg-[#fcfbf9]';

  const menuStyle = dark
    ? 'border-[#333940] bg-[#1a1e22] text-[#eef0f2] shadow-[0_12px_32px_-8px_rgba(0,0,0,0.55)]'
    : 'border-[#e0ded7] bg-white text-[#141618] shadow-[0_12px_32px_-8px_rgba(20,22,24,0.16),0_2px_6px_rgba(20,22,24,0.06)]';

  return (
    <div ref={rootRef} className={`relative inline-block ${className}`}>
      <button
        type="button"
        disabled={disabled}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={listId}
        aria-label={ariaLabel}
        onClick={handleToggle}
        onKeyDown={onButtonKeyDown}
        className={`flex h-9 w-full items-center justify-between gap-2.5 rounded-[10px] border px-3 text-xs font-medium transition-all duration-150 focus:outline-none disabled:opacity-50 ${triggerStyle} ${buttonClassName}`}
      >
        <span className="flex min-w-0 items-center gap-2 truncate">
          {Icon && <Icon className={`h-3.5 w-3.5 shrink-0 ${dark ? 'text-[#9aa3ad]' : 'text-[#6c757d]'}`} />}
          <span className={`truncate ${selected ? '' : 'text-[#8c949c]'}`}>
            {selected ? selected.label : placeholder}
          </span>
        </span>
        <ChevronDown
          className={`h-3.5 w-3.5 shrink-0 transition-transform duration-150 ${open ? 'rotate-180' : ''} ${
            dark ? 'text-[#9aa3ad]' : 'text-[#6c757d]'
          }`}
        />
      </button>

      {open && (
        <ul
          id={listId}
          role="listbox"
          className={`tf-animate-modal absolute z-50 mt-1.5 max-h-64 min-w-full w-max max-w-[260px] overflow-y-auto rounded-[12px] border p-1.5 ${
            menuAlign === 'right' ? 'right-0' : 'left-0'
          } ${menuStyle}`}
        >
          {normalized.map((opt, idx) => {
            const isSelected = String(opt.value) === String(value);
            const isActive = idx === activeIdx;
            const OptIcon = opt.icon;
            return (
              <li key={String(opt.value)} role="option" aria-selected={isSelected}>
                <button
                  type="button"
                  onMouseEnter={() => setActiveIdx(idx)}
                  onClick={() => choose(opt)}
                  className={`flex w-full items-center justify-between gap-3 rounded-[8px] px-2.5 py-2 text-left text-xs transition-colors ${
                    dark
                      ? isSelected
                        ? 'bg-[#2a3036] font-semibold text-white'
                        : isActive
                          ? 'bg-[#23282d] text-white'
                          : 'text-[#d0d5db]'
                      : isSelected
                        ? 'bg-[#fff4ee] font-semibold text-[#b83c0c]'
                        : isActive
                          ? 'bg-[#f5f4f0] text-[#141618]'
                          : 'text-[#343a40]'
                  }`}
                >
                  <span className="flex min-w-0 items-center gap-2 truncate">
                    {OptIcon && <OptIcon className="h-3.5 w-3.5 shrink-0 opacity-75" />}
                    <span className="truncate">{opt.label}</span>
                  </span>
                  {isSelected && (
                    <Check className={`h-3.5 w-3.5 shrink-0 ${dark ? 'text-[#ff922b]' : 'text-[#d9480f]'}`} />
                  )}
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
