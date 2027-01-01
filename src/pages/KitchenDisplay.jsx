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
  Maximize2,
  Minimize2,
} from 'lucide-react';
import { apiFetch } from '../lib/api.js';
import { useRealtime } from '../context/RealtimeContext.jsx';
import { SlaBadge } from '../components/Badges.jsx';
import CustomSelect from '../components/CustomSelect.jsx';
import { formatTime } from '../lib/format.js';
import { preserveKitchenCardPositions } from '../lib/kitchenQueue.js';

export default function KitchenDisplay() {
  const { subscribe } = useRealtime();
  const [orders, setOrders] = useState([]);
  const [channelFilter, setChannelFilter] = useState('all');
  const [stationFilter, setStationFilter] = useState('all');
  const [fullscreen, setFullscreen] = useState(false);
  const [scope, setScope] = useState('kitchen');
  const [undoInfo, setUndoInfo] = useState(null);
  const [, setTick] = useState(0);
  const [actionError, setActionError] = useState('');

  const load = useCallback(async () => {
    try {
      const res = await apiFetch(`/api/admin/orders?scope=${scope}&channel=${channelFilter}`);
      // Preserve current card slots across status refreshes and insert newly arrived orders at the top.
      setOrders((currentOrders) => preserveKitchenCardPositions(currentOrders, res.orders || []));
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

  const updateOrderStatus = async (orderId, kitchen_status, options = {}) => {
    const prev = orders.find((o) => o.id === orderId);
    setActionError('');
    try {
      await apiFetch(`/api/admin/orders/${orderId}/status`, { method: 'PATCH', body: { kitchen_status, ...options } });
    } catch (err) {
      setActionError(err.message);
      return;
    }
    if (options.recall) {
      setUndoInfo(null);
    } else if (prev && prev.kitchen_status !== kitchen_status) {
      setUndoInfo({ orderId, orderNo: prev.order_no, prevStatus: prev.kitchen_status, nextStatus: kitchen_status });
      setTimeout(() => {
        setUndoInfo((curr) => (curr && curr.orderId === orderId && curr.nextStatus === kitchen_status ? null : curr));
      }, 10000);
    }
    load();
  };

  const undoLastMove = async () => {
    if (!undoInfo) return;
    await apiFetch(`/api/admin/orders/${undoInfo.orderId}/status`, { method: 'PATCH', body: { kitchen_status: undoInfo.prevStatus } });
    setUndoInfo(null);
    load();
  };

  const allDayTotals = scope === 'kitchen'
    ? Object.values(
        orders.reduce((acc, o) => {
          (o.items || []).filter((i) => i.item_status !== 'voided' && i.item_status !== 'ready').forEach((it) => {
            acc[it.name] = acc[it.name] || { name: it.name, qty: 0 };
            acc[it.name].qty += Number(it.quantity || 1);
          });
          return acc;
        }, {})
      ).sort((a, b) => b.qty - a.qty).slice(0, 8)
    : [];

  const toggleItemReady = async (item) => {
    const next = item.item_status === 'ready' ? 'preparing' : 'ready';
    await apiFetch(`/api/admin/order-items/${item.id}`, { method: 'PATCH', body: { item_status: next } });
    load();
  };

  const visibleOrders = stationFilter === 'all'
    ? orders
    : orders.filter((o) => (o.items || []).some((i) => (i.station || 'main') === stationFilter));

  const newCount = visibleOrders.filter((o) => o.kitchen_status === 'new').length;
  const prepCount = visibleOrders.filter((o) => o.kitchen_status === 'preparing').length;
  const readyCount = visibleOrders.filter((o) => o.kitchen_status === 'ready').length;

  const toggleFullscreen = () => {
    if (!document.fullscreenElement) {
      document.documentElement.requestFullscreen?.().then(() => setFullscreen(true)).catch(() => {});
    } else {
      document.exitFullscreen?.().then(() => setFullscreen(false)).catch(() => {});
    }
  };

  return (
    <div className="min-h-[calc(100vh-3.25rem)] bg-[#101827] p-4 text-zinc-100 lg:p-6">
      {actionError && <div className="mb-3 rounded-lg border border-red-300 bg-red-950 px-3 py-2 text-xs font-medium text-red-200">{actionError}</div>}
      <div className="mb-5 flex flex-wrap items-center justify-between gap-4">
        <div className="min-w-0">
          <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-[#aaa5ff]">Live production</p>
          <h1 className="mt-1 text-3xl font-bold tracking-tight text-white">Kitchen Queue</h1>
          <div aria-label="Kitchen order counts" className="mt-3 flex flex-wrap gap-2">
            <span className="inline-flex items-center gap-1.5 rounded-full border border-red-300/20 bg-red-400/10 px-2.5 py-1 text-xs font-medium text-red-100">
              <strong className="font-mono-num">{newCount}</strong> New
            </span>
            <span className="inline-flex items-center gap-1.5 rounded-full border border-amber-300/20 bg-amber-400/10 px-2.5 py-1 text-xs font-medium text-amber-100">
              <strong className="font-mono-num">{prepCount}</strong> Cooking
            </span>
            <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-300/20 bg-emerald-400/10 px-2.5 py-1 text-xs font-medium text-emerald-100">
              <strong className="font-mono-num">{readyCount}</strong> Ready
            </span>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div role="group" aria-label="Order status" className="flex rounded-lg border border-[#2a2f33] bg-[#171a1c] p-0.5">
            {[
              ['kitchen', 'Active'],
              ['served', 'Completed'],
            ].map(([val, label]) => (
              <button
                key={val}
                aria-pressed={scope === val}
                onClick={() => setScope(val)}
                className={`rounded-md px-3 py-1.5 text-xs font-medium transition ${
                  scope === val ? 'bg-zinc-100 text-zinc-950' : 'text-[#475467] hover:bg-white hover:text-[#18202f]'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <div role="group" aria-label="Filter by order type" className="tf-segment-control flex rounded-lg border border-[#2a2f33] bg-[#171a1c] p-0.5">
            {[
              ['all', `All (${visibleOrders.length})`],
              ['dine_in', 'Dine-In'],
              ['delivery', 'Delivery'],
              ['pickup', 'Pickup'],
            ].map(([val, label]) => (
              <button
                key={val}
                aria-pressed={channelFilter === val}
                onClick={() => setChannelFilter(val)}
                className={`rounded-md px-3 py-1.5 text-xs font-medium transition ${
                  channelFilter === val ? 'bg-[#d9480f] text-white shadow-sm' : 'text-[#475467] hover:bg-white hover:text-[#18202f]'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <CustomSelect
            dark
            ariaLabel="Filter by kitchen station"
            icon={ChefHat}
            value={stationFilter}
            onChange={setStationFilter}
            className="w-[152px]"
            menuAlign="right"
            options={[
              { value: 'all', label: 'All Stations' },
              { value: 'main', label: 'Main Kitchen' },
              { value: 'tandoor', label: 'Tandoor / Grill' },
              { value: 'drinks', label: 'Drinks / Bar' },
              { value: 'dessert', label: 'Dessert' },
            ]}
          />

          <button
            type="button"
            onClick={toggleFullscreen}
            title={fullscreen ? 'Exit full screen' : 'Full screen'}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#2a2f33] bg-[#171a1c] px-2.5 py-1.5 text-xs font-medium text-zinc-200 hover:bg-zinc-800"
          >
            {fullscreen ? <Minimize2 className="h-3.5 w-3.5" /> : <Maximize2 className="h-3.5 w-3.5" />}
            <span className="hidden sm:inline">{fullscreen ? 'Exit' : 'Full Screen'}</span>
          </button>
        </div>
      </div>

      {undoInfo && (
        <div className="mb-4 flex items-center justify-between gap-3 rounded-lg border border-amber-500/40 bg-amber-950/50 px-4 py-2.5 text-xs text-amber-100">
          <span>Moved <strong>{undoInfo.orderNo}</strong> to <strong className="capitalize">{undoInfo.nextStatus}</strong>.</span>
          <button onClick={undoLastMove} className="inline-flex items-center gap-1 rounded-md bg-amber-400 px-3 py-1 font-semibold text-zinc-950 hover:bg-amber-300">
            <RotateCcw className="h-3.5 w-3.5" /> Undo
          </button>
        </div>
      )}

      {allDayTotals.length > 0 && (
        <div className="tf-kitchen-prep-summary mb-4 flex flex-wrap items-center gap-2 rounded-xl border border-[#2a2f33] bg-[#171a1c] px-3.5 py-2.5 text-xs">
          <span className="font-semibold uppercase tracking-wide text-[#9ca3aa]">All-day prep:</span>
          {allDayTotals.map((t) => (
            <span key={t.name} className="tf-kitchen-prep-pill inline-flex items-center gap-1.5 rounded-md border border-[#343a40] bg-[#1f2326] px-2.5 py-1 text-zinc-100">
              <strong className="font-mono-num text-[#ff922b]">{t.qty}×</strong> {t.name}
            </span>
          ))}
        </div>
      )}

      {orders.length === 0 ? (
        <div className="flex h-72 flex-col items-center justify-center rounded-xl border border-dashed border-[#2a2f33] text-center">
          <ChefHat className="h-9 w-9 text-zinc-700" />
          <p className="mt-3 text-sm font-semibold text-zinc-300">No active orders</p>
          <p className="mt-1 text-xs text-zinc-500">New table QR and online orders appear here.</p>
        </div>
      ) : (
        <div className="grid items-start gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
          {visibleOrders.map((order) => {
            const stripe =
              order.kitchen_status === 'new'
                ? 'border-t-[#fa5252]'
                : order.kitchen_status === 'preparing'
                  ? 'border-t-amber-400'
                  : order.kitchen_status === 'ready'
                    ? 'border-t-emerald-400'
                    : 'border-t-zinc-600';

            const ChannelIcon = order.channel === 'delivery' ? Bike : order.channel === 'pickup' ? ShoppingBag : UtensilsCrossed;

            return (
              <div key={order.id} className={`flex max-h-[34rem] min-w-0 flex-col overflow-hidden rounded-xl border border-[#2a2f33] border-t-[3px] bg-[#181b1e] ${stripe}`}>
                <div className="border-b border-[#2a2f33]/80 px-4 py-3">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex min-w-0 flex-wrap items-center gap-2">
                      <span className="font-mono-num whitespace-nowrap text-base font-bold text-white">{order.order_no}</span>
                      <span className="rounded bg-[#2a2f33] px-1.5 py-0.5 text-xs font-semibold uppercase text-[#e8ebee]">
                        {order.kitchen_status}
                      </span>
                      {order.bill_status === 'paid' && (
                        <span className="rounded bg-emerald-600/25 px-1.5 py-0.5 text-xs font-semibold uppercase text-emerald-300 ring-1 ring-emerald-500/40">
                          Paid
                        </span>
                      )}
                      {order.source === 'qr_menu' && (
                        <span className="inline-flex items-center gap-1 rounded bg-[#222629] px-1.5 py-0.5 text-xs font-medium text-[#d8dce0]">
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
                      <ChannelIcon className="h-4 w-4 text-[#98a0a8]" />
                      {order.table_code ? `Table ${order.table_code}` : order.channel === 'delivery' ? 'Delivery' : 'Pickup'}
                    </span>
                    <span className="font-mono-num inline-flex items-center gap-1 text-xs text-[#98a0a8]">
                      <Clock className="h-3 w-3" /> {formatTime(order.created_at)}
                    </span>
                  </div>
                </div>

                <div className="border-b border-[#2a2f33]/60 px-4 py-2 text-xs text-zinc-400">
                  <span className="font-medium text-zinc-300">{order.customer_name}</span>
                  {order.customer_address && <span className="block truncate text-zinc-500">{order.customer_address}</span>}
                  {order.notes && <span className="mt-0.5 block text-amber-300/90">Note: {order.notes}</span>}
                </div>

                <div className="min-h-0 flex-1 divide-y divide-zinc-800/60 overflow-y-auto px-4 py-1">
                  {(order.items || []).filter((i) => i.item_status !== 'voided').map((item) => {
                    const done = item.item_status === 'ready' || item.item_status === 'served';
                    return (
                      <button
                        key={item.id}
                        onClick={() => toggleItemReady(item)}
                        className="flex w-full items-start gap-2.5 py-2.5 text-left transition hover:opacity-90"
                      >
                        <span
                          className={`font-mono-num mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-md border text-sm font-bold ${
                            done ? 'border-emerald-500 bg-emerald-500 text-zinc-950' : 'border-zinc-600 bg-[#171a1c] text-white'
                          }`}
                        >
                          {done ? <Check className="h-4 w-4" /> : item.quantity}
                        </span>
                        <div className="min-w-0 flex-1">
                          <p className={`text-sm font-medium leading-snug ${done ? 'text-zinc-500 line-through' : 'text-zinc-100'}`}>
                            {item.name}
                          </p>
                          {(item.modifiers || []).length > 0 && (
                            <p className="text-xs text-zinc-300">+ {item.modifiers.map((m) => m.name).join(', ')}</p>
                          )}
                          {item.allergens && (
                            <p className="mt-0.5 inline-block rounded bg-red-900/50 px-1.5 py-0.5 text-xs font-medium text-red-200">Allergen: {item.allergens}</p>
                          )}
                          {item.notes && <p className="text-xs text-amber-300">Note: {item.notes}</p>}
                        </div>
                      </button>
                    );
                  })}
                </div>

                <div className="flex gap-2 border-t border-[#2a2f33]/80 bg-[#0e1512] p-3">
                  {order.kitchen_status === 'new' && (
                    <button onClick={() => updateOrderStatus(order.id, 'preparing')} className="flex flex-1 items-center justify-center gap-1.5 rounded-lg bg-[#d9480f] py-2 text-xs font-semibold text-white hover:bg-[#b83c0c]">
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
                      {order.channel === 'dine_in' ? 'Mark Served' : order.channel === 'delivery' ? 'Out for Delivery' : 'Picked Up'}
                    </button>
                  )}
                  {order.kitchen_status === 'served' && (
                    <button onClick={() => updateOrderStatus(order.id, 'preparing', { recall: true })} className="flex flex-1 items-center justify-center gap-1.5 rounded-lg border border-zinc-700 bg-[#171a1c] py-2 text-xs font-medium text-zinc-200 hover:bg-zinc-800">
                      <RotateCcw className="h-3.5 w-3.5" /> Recall
                    </button>
                  )}
                  <button onClick={() => window.print()} title="Print KOT" className="rounded-lg border border-[#2a2f33] bg-[#171a1c] px-2.5 text-zinc-400 hover:bg-zinc-800 hover:text-white">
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
