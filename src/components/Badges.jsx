import React from 'react';
import {
  CheckCircle2,
  Clock,
  Flame,
  AlertCircle,
  Truck,
  Ban,
  ReceiptText,
  CalendarClock,
  Bike,
  ShoppingBag,
  QrCode,
  UtensilsCrossed,
} from 'lucide-react';
import { elapsedMinutes } from '../lib/format.js';

export function DietaryDot({ dietary = 'veg' }) {
  const isNonVeg = dietary === 'non_veg';
  const isEgg = dietary === 'egg';
  const isVegan = dietary === 'vegan';
  const borderColor = isNonVeg ? 'border-[#991b1b]' : isEgg ? 'border-[#92400e]' : 'border-[#166534]';
  const dotColor = isNonVeg ? 'bg-[#991b1b]' : isEgg ? 'bg-[#92400e]' : 'bg-[#166534]';
  const title = isVegan ? 'Vegan' : isNonVeg ? 'Non-Vegetarian' : isEgg ? 'Contains Egg' : 'Vegetarian';

  return (
    <span
      title={title}
      aria-label={title}
      className={`inline-flex h-3.5 w-3.5 shrink-0 items-center justify-center rounded-[3px] border ${borderColor} bg-white`}
    >
      <span className={`h-1.5 w-1.5 rounded-full ${dotColor}`} />
    </span>
  );
}

const STATUS_META = {
  available: { cls: 'bg-emerald-50 text-emerald-800 border-emerald-200', icon: CheckCircle2 },
  occupied: { cls: 'bg-amber-50 text-amber-900 border-amber-200', icon: Clock },
  billing: { cls: 'bg-[#fbf3f0] text-[#96341a] border-[#eed3ca]', icon: ReceiptText },
  reserved: { cls: 'bg-blue-50 text-blue-800 border-blue-200', icon: CalendarClock },
  open: { cls: 'bg-amber-50 text-amber-900 border-amber-200', icon: Clock },
  pending_payment: { cls: 'bg-[#fbf3f0] text-[#96341a] border-[#eed3ca]', icon: ReceiptText },
  paid: { cls: 'bg-emerald-50 text-emerald-800 border-emerald-200', icon: CheckCircle2 },
  voided: { cls: 'bg-zinc-100 text-zinc-600 border-zinc-200', icon: Ban },
  refunded: { cls: 'bg-red-50 text-red-800 border-red-200', icon: AlertCircle },
  new: { cls: 'bg-[#fbf3f0] text-[#96341a] border-[#eed3ca]', icon: AlertCircle },
  pending: { cls: 'bg-amber-50 text-amber-900 border-amber-200', icon: Clock },
  preparing: { cls: 'bg-blue-50 text-blue-800 border-blue-200', icon: Flame },
  ready: { cls: 'bg-emerald-50 text-emerald-800 border-emerald-200', icon: CheckCircle2 },
  out_for_delivery: { cls: 'bg-[#122019] text-white border-[#122019]', icon: Truck },
  delivered: { cls: 'bg-zinc-100 text-zinc-700 border-zinc-200', icon: CheckCircle2 },
  served: { cls: 'bg-zinc-100 text-zinc-700 border-zinc-200', icon: CheckCircle2 },
  cancelled: { cls: 'bg-red-50 text-red-800 border-red-200', icon: Ban },
};

export function StatusPill({ status, className = '' }) {
  const meta = STATUS_META[status] || { cls: 'bg-zinc-100 text-zinc-700 border-zinc-200', icon: null };
  const Icon = meta.icon;
  const label = String(status || '').replace(/_/g, ' ');
  return (
    <span
      className={`inline-flex items-center gap-1 whitespace-nowrap rounded-md border px-2 py-0.5 text-[11px] font-medium capitalize ${meta.cls} ${className}`}
    >
      {Icon && <Icon className="h-3 w-3 shrink-0" aria-hidden="true" />}
      <span>{label}</span>
    </span>
  );
}

export function ChannelBadge({ channel, source }) {
  if (channel === 'delivery') {
    return (
      <span className="inline-flex items-center gap-1 whitespace-nowrap rounded-md border border-blue-200 bg-blue-50 px-2 py-0.5 text-[11px] font-medium text-blue-800">
        <Bike className="h-3 w-3 shrink-0" aria-hidden="true" /> Delivery
      </span>
    );
  }
  if (channel === 'pickup') {
    return (
      <span className="inline-flex items-center gap-1 whitespace-nowrap rounded-md border border-[#e4e1d9] bg-[#faf9f6] px-2 py-0.5 text-[11px] font-medium text-[#4a524d]">
        <ShoppingBag className="h-3 w-3 shrink-0" aria-hidden="true" /> Pickup
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 whitespace-nowrap rounded-md border border-[#eed3ca] bg-[#fbf3f0] px-2 py-0.5 text-[11px] font-medium text-[#96341a]">
      {source === 'qr_menu' ? <QrCode className="h-3 w-3 shrink-0" aria-hidden="true" /> : <UtensilsCrossed className="h-3 w-3 shrink-0" aria-hidden="true" />}
      {source === 'qr_menu' ? 'Dine-In · QR' : 'Dine-In · POS'}
    </span>
  );
}

export function SlaBadge({ createdAt, dark = false }) {
  const mins = elapsedMinutes(createdAt);
  const urgent = mins >= 20;
  const warn = mins >= 10 && mins < 20;
  const label = urgent ? 'Delayed' : warn ? 'Watch' : 'On time';
  const cls = dark
    ? urgent
      ? 'bg-red-500/20 text-red-200 border-red-400/40'
      : warn
        ? 'bg-amber-500/20 text-amber-200 border-amber-400/40'
        : 'bg-emerald-500/20 text-emerald-200 border-emerald-400/40'
    : urgent
      ? 'bg-red-50 text-red-800 border-red-200'
      : warn
        ? 'bg-amber-50 text-amber-800 border-amber-200'
        : 'bg-emerald-50 text-emerald-800 border-emerald-200';
  return (
    <span
      title={label}
      className={`font-mono-num inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[11px] font-semibold ${cls}`}
    >
      <Clock className="h-3 w-3 shrink-0" aria-hidden="true" />
      <span>{mins < 1 ? '<1m' : `${mins}m`}</span>
    </span>
  );
}
