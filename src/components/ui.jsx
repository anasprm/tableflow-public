import React from 'react';

export function PageHeader({ title, description, badge, actions }) {
  return (
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-2">
          <h1 className="text-xl font-bold tracking-tight text-[#141618]">{title}</h1>
          {badge}
        </div>
        {description && <p className="mt-0.5 text-xs text-[#636b73]">{description}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

export function StatTile({ label, value, sub, icon: Icon, tone = 'default' }) {
  const toneStyles = {
    default: 'tf-card',
    success: 'rounded-[14px] border border-emerald-200/90 bg-emerald-50/75 shadow-[0_1px_2px_rgba(22,101,52,0.05),0_6px_16px_-10px_rgba(22,101,52,0.16)]',
    accent: 'rounded-[14px] border border-[#ffd8c4] bg-[#fff4ee] shadow-[0_1px_2px_rgba(184,67,35,0.06),0_6px_16px_-10px_rgba(184,67,35,0.16)]',
    danger: 'rounded-[14px] border border-red-200/90 bg-red-50/75 shadow-[0_1px_2px_rgba(153,27,27,0.05),0_6px_16px_-10px_rgba(153,27,27,0.16)]',
  };
  return (
    <div className={`p-4 sm:p-5 ${toneStyles[tone] || toneStyles.default}`}>
      <div className="flex items-center justify-between gap-2 text-xs text-[#5c646c]">
        <span className="font-semibold tracking-[0.01em]">{label}</span>
        {Icon && (
          <span className="tf-icon-box">
            <Icon className="h-4 w-4" />
          </span>
        )}
      </div>
      <div className="font-mono-num mt-2 text-[26px] font-bold leading-none tracking-tight text-[#141618]">{value}</div>
      {sub && <div className="mt-2.5 text-xs text-[#5c646c]">{sub}</div>}
    </div>
  );
}

export function EmptyState({ icon: Icon, title, description, action, dark = false }) {
  return (
    <div
      className={`flex flex-col items-center justify-center rounded-xl border border-dashed px-6 py-12 text-center ${
        dark ? 'border-[#2f3439] bg-[#16191c]/60' : 'border-[#d0cec6] bg-[#f5f4f0]'
      }`}
    >
      {Icon && <Icon className={`h-8 w-8 ${dark ? 'text-zinc-600' : 'text-[#8c949c]'}`} />}
      <p className={`mt-3 text-sm font-semibold ${dark ? 'text-zinc-200' : 'text-[#141618]'}`}>{title}</p>
      {description && <p className={`mt-1 max-w-sm text-xs ${dark ? 'text-zinc-500' : 'text-[#636b73]'}`}>{description}</p>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

export function LoadingRows({ count = 4 }) {
  return (
    <div className="space-y-3 p-4 lg:p-6" aria-busy="true" aria-label="Loading content">
      <div className="h-7 w-48 animate-pulse rounded-lg bg-[#e5e3dc]" />
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {Array.from({ length: count }).map((_, i) => (
          <div key={i} className="h-24 animate-pulse rounded-xl border border-[#e5e3dc] bg-white" />
        ))}
      </div>
      <div className="h-64 animate-pulse rounded-xl border border-[#e5e3dc] bg-white" />
    </div>
  );
}

export function SegmentedTabs({ options, value, onChange, dark = false }) {
  return (
    <div
      className={`inline-flex overflow-x-auto rounded-lg border p-0.5 ${
        dark ? 'border-[#2f3439] bg-[#0f1113]' : 'border-[#e5e3dc] bg-[#efede8]'
      }`}
      role="tablist"
    >
      {options.map((opt) => {
        const active = value === opt.value;
        return (
          <button
            key={opt.value}
            type="button"
            role="tab"
            aria-selected={active}
            onClick={() => onChange(opt.value)}
            className={`inline-flex shrink-0 items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition ${
              active
                ? dark
                  ? 'bg-[#d9480f] text-white'
                  : 'bg-white text-[#141618] shadow-xs'
                : dark
                  ? 'text-zinc-400 hover:text-white'
                  : 'text-[#636b73] hover:text-[#141618]'
            }`}
          >
            {opt.icon && <opt.icon className="h-3.5 w-3.5" />}
            <span>{opt.label}</span>
          </button>
        );
      })}
    </div>
  );
}
