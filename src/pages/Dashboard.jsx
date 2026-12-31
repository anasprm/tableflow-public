import React, { useState, useEffect, useCallback } from 'react';
import { Link } from 'react-router-dom';
import {
  TrendingUp,
  ChefHat,
  UtensilsCrossed,
  Bike,
  QrCode,
  ReceiptText,
  ArrowRight,
  AlertTriangle,
  Bell,
} from 'lucide-react';
import { ResponsiveContainer, BarChart, Bar, XAxis, YAxis, Tooltip, CartesianGrid } from 'recharts';
import { apiFetch } from '../lib/api.js';
import { useAuth } from '../context/AuthContext.jsx';
import { useRealtime } from '../context/RealtimeContext.jsx';
import { formatMoney, formatMoneyCompact, formatElapsed } from '../lib/format.js';
import { ChannelBadge, StatusPill } from '../components/Badges.jsx';
import { getPlan, planHasFeature } from '../lib/plans.js';
import { LoadingRows } from '../components/ui.jsx';

export default function Dashboard() {
  const { restaurant } = useAuth();
  const { subscribe } = useRealtime();
  const [data, setData] = useState(null);
  const [loadError, setLoadError] = useState('');
  const sym = restaurant?.currency_symbol || '₹';

  const load = useCallback(async () => {
    try {
      const res = await apiFetch('/api/admin/dashboard');
      setData(res);
    } catch (err) {
      setLoadError(err.message);
    }
  }, []);

  useEffect(() => {
    load();
    return subscribe(() => load());
  }, [load, subscribe]);

  if (!data) {
    return <LoadingRows count={4} />;
  }

  const netMonth = data.month.netSales ?? data.month.revenue;
  const targetPct = Math.min(100, Math.round((netMonth / Math.max(1, data.month.target)) * 100));
  const kitchenTotal = (data.kitchen.newCount || 0) + (data.kitchen.preparingCount || 0) + (data.kitchen.readyCount || 0);
  const currentPlan = getPlan(restaurant?.plan);
  const hasKitchen = planHasFeature(restaurant?.plan, 'kitchen');
  const hasRevenue = planHasFeature(restaurant?.plan, 'revenue');
  const hasDelivery = planHasFeature(restaurant?.plan, 'delivery');
  const hasInventory = planHasFeature(restaurant?.plan, 'inventory');
  const closeStale = async (o) => {
    const reason = window.prompt(`Reason for closing stale ticket ${o.order_no}:`);
    if (!reason?.trim()) return;
    try {
      await apiFetch(`/api/admin/orders/${o.id}/stale-close`, { method: 'POST', body: { reason: reason.trim() } });
      load();
    } catch (err) {
      window.alert(err.message);
    }
  };
  const resolvePendingAlert = async (id) => {
    try {
      await apiFetch(`/api/admin/alerts/${id}/resolve`, { method: 'POST' });
      load();
    } catch (err) {
      window.alert(err.message);
    }
  };
  const formatDayTick = (d) => {
    if (!d) return '';
    const dt = new Date(`${d}T12:00:00Z`);
    return isNaN(dt.getTime()) ? d.slice(5) : dt.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
  };
  const needsAttentionCount = (data.unpaidCompletedDeliveries?.length || 0) + (data.staleOrders?.length || 0) + (data.staleTables?.length || 0);

  return (
    <div className="tf-page-shell mx-auto max-w-7xl space-y-5 p-4 lg:p-6">
      {loadError && <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs font-medium text-red-700">{loadError}</div>}
      {/* Header actions */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2.5">
            <div>
              <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[#635bdb]">Shift overview</p>
              <h1 className="mt-1 text-[22px] font-bold tracking-tight text-zinc-950">{restaurant?.name}</h1>
            </div>
          </div>
          <p className="mt-1.5 text-xs text-zinc-600">{data.businessDate || 'Today'} · {data.timezone || 'Asia/Kolkata'}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link to="/app/tables" className="tf-btn-primary px-3.5 py-2 text-xs">
            <UtensilsCrossed className="h-3.5 w-3.5" /> Tables &amp; POS
          </Link>
          {hasKitchen && (
            <Link to="/app/kitchen" className="tf-btn-dark px-3.5 py-2 text-xs">
              <ChefHat className="h-3.5 w-3.5" /> Kitchen Display
            </Link>
          )}
          <Link to="/app/qr-studio" className="tf-btn-secondary px-3.5 py-2 text-xs">
            <QrCode className="h-3.5 w-3.5 text-zinc-500" /> QR Codes
          </Link>
        </div>
      </div>

      {/* Needs Attention banner (C6 unpaid completed deliveries + H4 stale orders/tables) */}
      {needsAttentionCount > 0 && (
        <section className="overflow-hidden rounded-xl border border-amber-200 bg-white shadow-sm" aria-labelledby="needs-attention-title">
          <div className="flex items-center justify-between border-b border-amber-100 bg-amber-50/70 px-4 py-3">
            <h2 id="needs-attention-title" className="flex items-center gap-2 text-sm font-semibold text-amber-950">
              <span className="flex h-7 w-7 items-center justify-center rounded-full bg-amber-100 text-amber-700">
                <AlertTriangle className="h-3.5 w-3.5" />
              </span>
              Needs Attention
            </h2>
            <span className="font-mono-num rounded-full bg-amber-100 px-2.5 py-1 text-xs font-bold text-amber-900">
              {needsAttentionCount}
            </span>
          </div>
          <div className="grid max-h-[288px] gap-2 overflow-y-auto p-3 sm:grid-cols-2 lg:grid-cols-3">
            {(data.unpaidCompletedDeliveries || []).map((o) => (
              <Link
                key={`ud-${o.id}`}
                to={`/app/billing?bill=${o.bill_id}`}
                className="group flex min-h-[68px] items-center gap-3 rounded-lg border border-red-100 bg-red-50/50 px-3 py-2.5 transition hover:border-red-200 hover:bg-red-50"
              >
                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-white text-red-700 shadow-sm">
                  <ReceiptText className="h-4 w-4" />
                </span>
                <div className="min-w-0 flex-1">
                  <p className="text-[11px] font-bold uppercase tracking-wide text-red-700">Payment pending</p>
                  <p className="mt-0.5 truncate text-xs font-semibold text-zinc-900">{o.invoice_no} · {formatMoney(o.total_amount, sym)}</p>
                  <p className="truncate text-xs text-zinc-500">{o.customer_name}</p>
                </div>
                <ArrowRight className="h-3.5 w-3.5 shrink-0 text-zinc-400 transition group-hover:translate-x-0.5 group-hover:text-red-700" />
              </Link>
            ))}
            {(data.staleOrders || []).slice(0, 4).map((o) => (
              <div
                key={`so-${o.id}`}
                className="flex min-h-[68px] items-center gap-3 rounded-lg border border-amber-100 bg-amber-50/50 px-3 py-2.5"
              >
                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-white text-amber-700 shadow-sm">
                  <ChefHat className="h-4 w-4" />
                </span>
                <div className="min-w-0 flex-1">
                  <p className="text-[11px] font-bold uppercase tracking-wide text-amber-700">Stale ticket</p>
                  <p className="mt-0.5 truncate text-xs font-semibold text-zinc-900">{o.order_no} · {o.table_code || o.channel}</p>
                  <p className="truncate text-xs text-zinc-500">{formatElapsed(o.created_at)}</p>
                </div>
                <button onClick={() => closeStale(o)} className="shrink-0 rounded-md border border-amber-200 bg-white px-2 py-1.5 text-xs font-semibold text-amber-900 hover:border-amber-300 hover:bg-amber-100">
                  Close
                </button>
              </div>
            ))}
            {(data.staleTables || []).slice(0, 3).map((t) => (
              <Link
                key={`st-${t.id}`}
                to="/app/tables"
                className="group flex min-h-[68px] items-center gap-3 rounded-lg border border-zinc-200 bg-zinc-50/70 px-3 py-2.5 transition hover:border-zinc-300"
              >
                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-white text-zinc-600 shadow-sm">
                  <UtensilsCrossed className="h-4 w-4" />
                </span>
                <div className="min-w-0 flex-1">
                  <p className="text-[11px] font-bold uppercase tracking-wide text-zinc-600">Open table</p>
                  <p className="mt-0.5 truncate text-xs font-semibold text-zinc-900">{t.code} · {t.status}</p>
                  <p className="truncate text-xs text-zinc-500">{formatElapsed(t.seated_at)}</p>
                </div>
                <ArrowRight className="h-3.5 w-3.5 shrink-0 text-zinc-400 transition group-hover:translate-x-0.5" />
              </Link>
            ))}
            {(data.staleOrders || []).length > 4 && (
              <Link to="/app/kitchen" className="flex min-h-[68px] items-center justify-center rounded-lg border border-dashed border-amber-300 bg-white px-3 text-xs font-semibold text-amber-900 hover:bg-amber-50">
                View all {data.staleOrders.length} stale tickets
              </Link>
            )}
          </div>
        </section>
      )}

      {/* KPI Strip (all cards link to matching screen) */}
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Link to="/app/revenue" className="tf-card tf-card-interactive block p-5">
          <div className="flex items-center justify-between text-xs text-[#5c646c]">
            <span className="font-semibold">Month Net Sales</span>
            <span className="tf-icon-box border-emerald-200/80 bg-emerald-50 text-emerald-700">
              <TrendingUp className="h-4 w-4" />
            </span>
          </div>
          <p className="font-mono-num mt-2.5 text-[26px] font-bold leading-none tracking-tight text-zinc-950">
            {formatMoneyCompact(netMonth, sym)}
          </p>
          <p className="mt-1.5 text-xs text-zinc-600">
            Collected (incl. GST/tips): <span className="font-mono-num font-semibold text-zinc-900">{formatMoneyCompact(data.month.revenue, sym)}</span>
          </p>
          <div className="mt-2.5">
            <div className="mb-1 flex justify-between text-xs text-[#5c646c]">
              <span>{targetPct}% of target</span>
              <span className="font-mono-num font-medium">{formatMoneyCompact(data.month.target, sym)}</span>
            </div>
            <div className="h-2 overflow-hidden rounded-full bg-[#efede8]">
              <div className="h-full rounded-full bg-[#d9480f] transition-all duration-300" style={{ width: `${targetPct}%` }} />
            </div>
          </div>
        </Link>

        <Link to="/app/billing?status=unpaid" className="tf-card tf-card-interactive block p-5">
          <div className="flex items-center justify-between text-xs text-[#5c646c]">
            <span className="font-semibold">Open Bills</span>
            <span className="tf-icon-box border-[#ffd8c4] bg-[#fff4ee] text-[#d9480f]">
              <ReceiptText className="h-4 w-4" />
            </span>
          </div>
          <p className="font-mono-num mt-2.5 text-[26px] font-bold leading-none tracking-tight text-zinc-950">
            {formatMoney(data.openBills.pendingAmount, sym)}
          </p>
          <p className="mt-3 text-xs text-[#5c646c]">
            <span className="font-semibold text-zinc-950">{data.openBills.count}</span> active · {data.tables.billing || 0} requesting bill
          </p>
        </Link>

        {hasKitchen && (
        <Link to="/app/kitchen" className="tf-card tf-card-interactive block p-5">
          <div className="flex items-center justify-between text-xs text-[#5c646c]">
            <span className="font-semibold">Kitchen Queue</span>
            <span className="tf-icon-box">
              <ChefHat className="h-4 w-4" />
            </span>
          </div>
          <p className="font-mono-num mt-2.5 text-[26px] font-bold leading-none tracking-tight text-zinc-950">{kitchenTotal}</p>
          <div className="mt-3 flex flex-wrap gap-1.5 text-xs font-medium">
            <span className="rounded-md border border-[#ffd8c4] bg-[#fff4ee] px-2 py-0.5 text-[#b83c0c]">{data.kitchen.newCount || 0} new</span>
            <span className="rounded-md border border-[#e5e3dc] bg-[#f5f4f0] px-2 py-0.5 text-zinc-800">{data.kitchen.preparingCount || 0} cooking</span>
            <span className="rounded-md border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-emerald-800">{data.kitchen.readyCount || 0} ready</span>
          </div>
        </Link>
        )}

        <Link to={hasDelivery ? '/app/delivery' : '/app/tables'} className="tf-card tf-card-interactive block p-5">
          <div className="flex items-center justify-between text-xs text-[#5c646c]">
            <span className="font-semibold">{hasDelivery ? 'Tables & Delivery' : 'Tables Occupied'}</span>
            <span className="tf-icon-box">
              <Bike className="h-4 w-4" />
            </span>
          </div>
          <p className="font-mono-num mt-2.5 text-[26px] font-bold leading-none tracking-tight text-zinc-950">
            {(data.tables.occupied || 0) + (data.tables.billing || 0)}/{data.tables.total || 0}
          </p>
          <p className="mt-3 text-xs text-[#5c646c]">
            {hasDelivery ? (
              <>seated · <span className="font-semibold text-zinc-950">{data.deliveryActive}</span> active online</>
            ) : (
              <>{data.tables.available || 0} available</>
            )}
          </p>
        </Link>
      </div>

      {/* Main Split */}
      <div className="grid gap-5 lg:grid-cols-12">
        {hasRevenue ? (
        <div className="tf-card min-w-0 overflow-hidden p-5 lg:col-span-7">
          <div className="mb-4 flex items-center justify-between">
            <div>
              <h2 className="text-sm font-semibold text-zinc-900">Last 7 Days Net Sales</h2>
              <p className="text-xs text-zinc-600">Excludes GST &amp; tips · all 7 days including today</p>
            </div>
            <Link to="/app/revenue" className="inline-flex items-center gap-1 text-xs font-semibold text-[#d9480f] hover:underline">
              Full report <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </div>
          <div className="h-64 w-full min-w-0">
            <ResponsiveContainer width="100%" height="100%" debounce={60}>
              <BarChart data={data.dailyTrend} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e8e6df" vertical={false} />
                <XAxis dataKey="day" tickFormatter={formatDayTick} tick={{ fontSize: 12, fill: '#4b5563' }} axisLine={false} tickLine={false} />
                <YAxis tickFormatter={(v) => formatMoneyCompact(v, sym)} tick={{ fontSize: 12, fill: '#5b635e' }} axisLine={false} tickLine={false} width={56} />
                <Tooltip formatter={(val) => formatMoney(val, sym)} contentStyle={{ borderRadius: 8, borderColor: '#e5e3dc', fontSize: 12 }} />
                <Bar dataKey="dine_in" name="Dine-In" stackId="a" fill="#d9480f" maxBarSize={38} isAnimationActive={false} />
                {hasDelivery && <Bar dataKey="online" name="Delivery / Pickup" stackId="a" fill="#171a1c" maxBarSize={38} radius={[3, 3, 0, 0]} isAnimationActive={false} />}
              </BarChart>
            </ResponsiveContainer>
          </div>
          <div className={`mt-4 grid gap-3 border-t border-zinc-100 pt-4 text-center ${hasDelivery ? 'grid-cols-3' : 'grid-cols-1'}`}>
            <div>
              <p className="text-xs text-zinc-600">Dine-In (Month)</p>
              <p className="font-mono-num text-sm font-semibold text-[#d9480f]">{formatMoneyCompact(data.month.dineIn, sym)}</p>
            </div>
            {hasDelivery && (
              <>
                <div>
                  <p className="text-xs text-zinc-600">Delivery (Month)</p>
                  <p className="font-mono-num text-sm font-semibold text-zinc-900">{formatMoneyCompact(data.month.delivery, sym)}</p>
                </div>
                <div>
                  <p className="text-xs text-zinc-600">Pickup (Month)</p>
                  <p className="font-mono-num text-sm font-semibold text-zinc-700">{formatMoneyCompact(data.month.pickup, sym)}</p>
                </div>
              </>
            )}
          </div>
        </div>
        ) : (
        <div className="tf-card flex flex-col justify-between p-5 lg:col-span-7">
          <div>
            <h2 className="text-sm font-semibold text-zinc-900">Quick Actions</h2>
            <p className="mt-1 text-xs text-zinc-600">Core digital menu, QR, and billing tools for your active package.</p>
          </div>
          <div className="mt-4 grid gap-2.5 sm:grid-cols-3">
            <Link to="/app/tables" className="tf-btn-dark px-3 py-2.5 text-xs">Open Billing</Link>
            <Link to="/app/menu" className="tf-btn-secondary px-3 py-2.5 text-xs">Edit Menu</Link>
            <Link to="/app/qr-studio" className="tf-btn-secondary px-3 py-2.5 text-xs">Print QR Codes</Link>
          </div>
        </div>
        )}

        <div className="space-y-5 lg:col-span-5">
          <div className="tf-card p-5">
            <div className="mb-3 flex items-center justify-between">
              <h2 className="flex items-center gap-2 text-sm font-semibold text-zinc-900">
                <Bell className="h-4 w-4 text-[#d9480f]" /> Pending Alerts
              </h2>
              <span className="font-mono-num rounded-md bg-[#fff4ee] px-2 py-0.5 text-xs font-semibold text-[#d9480f]">
                {data.alerts.length}
              </span>
            </div>
            {data.alerts.length === 0 ? (
              <p className="rounded-lg bg-[#faf9f7] py-6 text-center text-xs text-zinc-500">No pending alerts.</p>
            ) : (
              <div className="space-y-2">
                {data.alerts.slice(0, 5).map((a) => (
                  <div key={a.id} className="flex items-start justify-between gap-3 rounded-lg border border-[#e7e9f2] bg-white p-3 shadow-sm">
                    <span className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[#f0efff] text-[#6d5dfc]">
                      <Bell className="h-3.5 w-3.5" />
                    </span>
                    <div className="min-w-0">
                      <p className="text-xs font-medium text-zinc-900">{a.message}</p>
                      <p className="mt-0.5 text-xs text-zinc-500">{formatElapsed(a.created_at)}</p>
                    </div>
                    <button onClick={() => resolvePendingAlert(a.id)} className="shrink-0 rounded-md border border-[#e7e9f2] px-2.5 py-1 text-xs font-semibold text-zinc-700 hover:bg-zinc-50">
                      Done
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          {hasInventory && data.lowStock.length > 0 && (
            <div className="rounded-xl border border-amber-200 bg-amber-50/70 p-4">
              <h3 className="flex items-center gap-2 text-xs font-semibold text-amber-900">
                <AlertTriangle className="h-4 w-4" /> Low Stock
              </h3>
              <div className="mt-2.5 space-y-1.5">
                {data.lowStock.map((it) => (
                  <div key={it.id} className="flex items-center justify-between text-xs">
                    <span className="font-medium text-zinc-800">{it.name}</span>
                    <span className="font-mono-num rounded-md border border-amber-200 bg-white px-2 py-0.5 text-xs font-semibold text-amber-800">
                      {it.stock_count} left
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Recent Orders */}
      <div className="tf-card overflow-hidden">
        <div className="flex items-center justify-between border-b border-zinc-100 px-5 py-3.5">
          <h2 className="text-sm font-semibold text-zinc-900">Recent Orders</h2>
          {hasKitchen ? (
            <Link to="/app/kitchen" className="text-xs font-semibold text-[#d9480f] hover:underline">
              Open kitchen →
            </Link>
          ) : (
            <Link to="/app/billing" className="text-xs font-semibold text-[#d9480f] hover:underline">
              View bills →
            </Link>
          )}
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-zinc-100 bg-[#f5f4f0] text-xs font-medium uppercase tracking-wide text-zinc-600">
              <tr>
                <th className="px-5 py-2.5">Order</th>
                <th className="px-5 py-2.5">Channel</th>
                <th className="px-5 py-2.5">Table / Guest</th>
                <th className="px-5 py-2.5">Kitchen</th>
                <th className="px-5 py-2.5">Bill</th>
                <th className="px-5 py-2.5 text-right">Total</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-100">
              {data.recentOrders.map((o) => (
                <tr key={o.id} className="hover:bg-[#f5f4f0]">
                  <td className="font-mono-num px-5 py-3 font-semibold text-zinc-900">{o.order_no}</td>
                  <td className="px-5 py-3"><ChannelBadge channel={o.channel} source={o.source} /></td>
                  <td className="px-5 py-3 font-medium text-zinc-700">
                    {o.table_code ? `Table ${o.table_code} · ` : ''}{o.customer_name}
                  </td>
                  <td className="px-5 py-3"><StatusPill status={o.kitchen_status} /></td>
                  <td className="px-5 py-3"><StatusPill status={o.bill_status} /></td>
                  <td className="font-mono-num px-5 py-3 text-right font-semibold text-zinc-900">{formatMoney(o.ticket_amount ?? o.total_amount, sym)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
