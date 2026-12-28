import React from 'react';

export function PageHeader({ title, description, badge, actions }) {
  return (
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-2">
          <h1 className="text-xl font-bold tracking-tight text-[#141715]">{title}</h1>
          {badge}
        </div>
        {description && <p className="mt-0.5 text-xs text-[#6e7671]">{description}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

export function StatTile({ label, value, sub, icon: Icon, tone = 'default' }) {
  const toneStyles = {
    default: 'border-[#e4e1d9] bg-white',
    success: 'border-emerald-200 bg-emerald-50/60',
    accent: 'border-[#eed3ca] bg-[#fbf3f0]/60',
    danger: 'border-red-200 bg-red-50/60',
  };
  return (
    <div className={`rounded-xl border p-4 ${toneStyles[tone] || toneStyles.default}`}>
      <div className="flex items-center justify-between gap-2 text-xs text-[#6e7671]">
        <span className="font-medium">{label}</span>
        {Icon && <Icon className="h-4 w-4 shrink-0 opacity-70" />}
      </div>
      <div className="font-mono-num mt-1.5 text-2xl font-bold tracking-tight text-[#141715]">{value}</div>
      {sub && <div className="mt-1.5 text-xs text-[#6e7671]">{sub}</div>}
    </div>
  );
}

export function EmptyState({ icon: Icon, title, description, action, dark = false }) {
  return (
    <div
      className={`flex flex-col items-center justify-center rounded-xl border border-dashed px-6 py-12 text-center ${
        dark ? 'border-[#253c31] bg-[#121c17]/60' : 'border-[#cfcac0] bg-[#faf9f6]'
      }`}
    >
      {Icon && <Icon className={`h-8 w-8 ${dark ? 'text-zinc-600' : 'text-[#969c98]'}`} />}
      <p className={`mt-3 text-sm font-semibold ${dark ? 'text-zinc-200' : 'text-[#141715]'}`}>{title}</p>
      {description && <p className={`mt-1 max-w-sm text-xs ${dark ? 'text-zinc-500' : 'text-[#6e7671]'}`}>{description}</p>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

export function LoadingRows({ count = 4 }) {
  return (
    <div className="space-y-3 p-4 lg:p-6" aria-busy="true" aria-label="Loading content">
      <div className="h-7 w-48 animate-pulse rounded-lg bg-[#e4e1d9]" />
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {Array.from({ length: count }).map((_, i) => (
          <div key={i} className="h-24 animate-pulse rounded-xl border border-[#e4e1d9] bg-white" />
        ))}
      </div>
      <div className="h-64 animate-pulse rounded-xl border border-[#e4e1d9] bg-white" />
    </div>
  );
}

export function SegmentedTabs({ options, value, onChange, dark = false }) {
  return (
    <div
      className={`inline-flex overflow-x-auto rounded-lg border p-0.5 ${
        dark ? 'border-[#253c31] bg-[#0e1712]' : 'border-[#e4e1d9] bg-[#efede7]'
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
                  ? 'bg-[#b84323] text-white'
                  : 'bg-white text-[#141715] shadow-xs'
                : dark
                  ? 'text-zinc-400 hover:text-white'
                  : 'text-[#6e7671] hover:text-[#141715]'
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
