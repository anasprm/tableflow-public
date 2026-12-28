import React, { useState, useEffect, useCallback } from 'react';
import {
  ChefHat,
  Check,
  Flame,
  Clock,
  RotateCcw,
  Bike,
  ShoppingBag,
  UtensilsCrossed,
  QrCode,
  Printer,
} from 'lucide-react';
import { apiFetch } from '../lib/api.js';
import { useRealtime } from '../context/RealtimeContext.jsx';
import { SlaBadge } from '../components/Badges.jsx';
import { formatTime } from '../lib/format.js';

export default function KitchenDisplay() {
  const { subscribe } = useRealtime();
  const [orders, setOrders] = useState([]);
  const [channelFilter, setChannelFilter] = useState('all');
  const [scope, setScope] = useState('kitchen');
  const [, setTick] = useState(0);

  const load = useCallback(async () => {
    try {
      const res = await apiFetch(`/api/admin/orders?scope=${scope}&channel=${channelFilter}`);
      setOrders(res.orders || []);
    } catch {}
  }, [scope, channelFilter]);

  useEffect(() => {
    load();
    const unsub = subscribe((evt) => {
      if (['order_created', 'order_updated'].includes(evt.type)) load();
    });
    const timer = setInterval(() => setTick((t) => t + 1), 30000);
    return () => {
      unsub();
      clearInterval(timer);
    };
  }, [load, subscribe]);

  const updateOrderStatus = async (orderId, kitchen_status) => {
    await apiFetch(`/api/admin/orders/${orderId}/status`, { method: 'PATCH', body: { kitchen_status } });
    load();
  };

  const toggleItemReady = async (item) => {
    const next = item.item_status === 'ready' ? 'preparing' : 'ready';
    await apiFetch(`/api/admin/order-items/${item.id}`, { method: 'PATCH', body: { item_status: next } });
    load();
  };

  const newCount = orders.filter((o) => o.kitchen_status === 'new').length;
  const prepCount = orders.filter((o) => o.kitchen_status === 'preparing').length;
  const readyCount = orders.filter((o) => o.kitchen_status === 'ready').length;

  return (
    <div className="min-h-[calc(100vh-3.25rem)] bg-[#0c110e] p-4 text-zinc-100 lg:p-6">
      <div className="mb-5 flex flex-wrap items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2.5">
            <h1 className="text-lg font-bold tracking-tight text-white">Kitchen Queue</h1>
            <span className="font-mono-num rounded-md border border-[#223229] bg-[#122019] px-2 py-0.5 text-[11px] font-medium text-zinc-400">
              {newCount} new · {prepCount} cooking · {readyCount} ready
            </span>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex rounded-lg border border-[#223229] bg-[#122019] p-0.5">
            {[
              ['kitchen', 'Active'],
              ['served', 'Completed'],
            ].map(([val, label]) => (
              <button
                key={val}
                onClick={() => setScope(val)}
                className={`rounded-md px-3 py-1.5 text-xs font-medium transition ${
                  scope === val ? 'bg-zinc-100 text-zinc-950' : 'text-zinc-400 hover:text-white'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <div className="flex rounded-lg border border-[#223229] bg-[#122019] p-0.5">
            {[
              ['all', `All (${orders.length})`],
              ['dine_in', 'Dine-In'],
              ['delivery', 'Delivery'],
              ['pickup', 'Pickup'],
            ].map(([val, label]) => (
              <button
                key={val}
                onClick={() => setChannelFilter(val)}
                className={`rounded-md px-3 py-1.5 text-xs font-medium transition ${
                  channelFilter === val ? 'bg-[#b84323] text-white' : 'text-zinc-400 hover:text-white'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {orders.length === 0 ? (
        <div className="flex h-72 flex-col items-center justify-center rounded-xl border border-dashed border-[#223229] text-center">
          <ChefHat className="h-9 w-9 text-zinc-700" />
          <p className="mt-3 text-sm font-semibold text-zinc-300">No active orders</p>
          <p className="mt-1 text-xs text-zinc-500">New table QR and online orders appear here.</p>
        </div>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
          {orders.map((order) => {
            const stripe =
              order.kitchen_status === 'new'
                ? 'border-t-[#e05b42]'
                : order.kitchen_status === 'preparing'
                  ? 'border-t-amber-400'
                  : order.kitchen_status === 'ready'
                    ? 'border-t-emerald-400'
                    : 'border-t-zinc-600';

            const ChannelIcon = order.channel === 'delivery' ? Bike : order.channel === 'pickup' ? ShoppingBag : UtensilsCrossed;

            return (
              <div key={order.id} className={`flex flex-col overflow-hidden rounded-xl border border-[#223229] border-t-[3px] bg-[#131b17] ${stripe}`}>
                <div className="border-b border-[#223229]/80 px-4 py-3">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span className="font-mono-num text-base font-bold text-white">{order.order_no}</span>
                      <span className="rounded bg-[#223229] px-1.5 py-0.5 text-[10px] font-semibold uppercase text-[#d1ddd6]">
                        {order.kitchen_status}
                      </span>
                      {order.source === 'qr_menu' && (
                        <span className="inline-flex items-center gap-1 rounded bg-[#1a2d24] px-1.5 py-0.5 text-[10px] font-medium text-[#b3c3ba]">
                          <QrCode className="h-2.5 w-2.5" /> QR
                        </span>
                      )}
                    </div>
                    {order.kitchen_status !== 'served' && order.kitchen_status !== 'cancelled' ? (
                      <SlaBadge createdAt={order.created_at} dark />
                    ) : null}
                  </div>
                  <div className="mt-1.5 flex items-center justify-between text-sm">
                    <span className="inline-flex items-center gap-1.5 font-semibold text-white">
                      <ChannelIcon className="h-4 w-4 text-[#8fa599]" />
                      {order.table_code ? `Table ${order.table_code}` : order.channel === 'delivery' ? 'Delivery' : 'Pickup'}
                    </span>
                    <span className="font-mono-num inline-flex items-center gap-1 text-[11px] text-[#8fa599]">
                      <Clock className="h-3 w-3" /> {formatTime(order.created_at)}
                    </span>
                  </div>
                </div>

                <div className="border-b border-[#223229]/60 px-4 py-2 text-[11px] text-zinc-400">
                  <span className="font-medium text-zinc-300">{order.customer_name}</span>
                  {order.customer_address && <span className="block truncate text-zinc-500">{order.customer_address}</span>}
                  {order.notes && <span className="mt-0.5 block text-amber-300/90">Note: {order.notes}</span>}
                </div>

                <div className="flex-1 divide-y divide-zinc-800/60 px-4 py-1">
                  {(order.items || []).filter((i) => i.item_status !== 'voided').map((item) => {
                    const done = item.item_status === 'ready' || item.item_status === 'served';
                    return (
                      <button
                        key={item.id}
                        onClick={() => toggleItemReady(item)}
                        className="flex w-full items-start gap-2.5 py-2.5 text-left transition hover:opacity-90"
                      >
                        <span
                          className={`font-mono-num mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-md border text-[11px] font-semibold ${
                            done ? 'border-emerald-500 bg-emerald-500 text-zinc-950' : 'border-zinc-700 bg-[#122019] text-zinc-300'
                          }`}
                        >
                          {done ? <Check className="h-3 w-3" /> : item.quantity}
                        </span>
                        <div className="min-w-0 flex-1">
                          <p className={`text-sm font-medium leading-snug ${done ? 'text-zinc-500 line-through' : 'text-zinc-100'}`}>
                            {item.name}
                          </p>
                          {(item.modifiers || []).length > 0 && (
                            <p className="text-[11px] text-zinc-400">+ {item.modifiers.map((m) => m.name).join(', ')}</p>
                          )}
                          {item.notes && <p className="text-[11px] text-amber-300">Note: {item.notes}</p>}
                        </div>
                      </button>
                    );
                  })}
                </div>

                <div className="flex gap-2 border-t border-[#223229]/80 bg-[#0e1512] p-3">
                  {order.kitchen_status === 'new' && (
                    <button onClick={() => updateOrderStatus(order.id, 'preparing')} className="flex flex-1 items-center justify-center gap-1.5 rounded-lg bg-[#b84323] py-2 text-xs font-semibold text-white hover:bg-[#96341a]">
                      <Flame className="h-3.5 w-3.5" /> Start Cooking
                    </button>
                  )}
                  {order.kitchen_status === 'preparing' && (
                    <button onClick={() => updateOrderStatus(order.id, 'ready')} className="flex flex-1 items-center justify-center gap-1.5 rounded-lg bg-emerald-600 py-2 text-xs font-semibold text-white hover:bg-emerald-500">
                      <Check className="h-3.5 w-3.5" /> Mark Ready
                    </button>
                  )}
                  {order.kitchen_status === 'ready' && (
                    <button onClick={() => updateOrderStatus(order.id, 'served')} className="flex flex-1 items-center justify-center gap-1.5 rounded-lg bg-white py-2 text-xs font-semibold text-zinc-950 hover:bg-zinc-200">
                      {order.channel === 'dine_in' ? 'Mark Served' : 'Handed Off'}
                    </button>
                  )}
                  {order.kitchen_status === 'served' && (
                    <button onClick={() => updateOrderStatus(order.id, 'preparing')} className="flex flex-1 items-center justify-center gap-1.5 rounded-lg border border-zinc-700 bg-[#122019] py-2 text-xs font-medium text-zinc-200 hover:bg-zinc-800">
                      <RotateCcw className="h-3.5 w-3.5" /> Recall
                    </button>
                  )}
                  <button onClick={() => window.print()} title="Print KOT" className="rounded-lg border border-[#223229] bg-[#122019] px-2.5 text-zinc-400 hover:bg-zinc-800 hover:text-white">
                    <Printer className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
