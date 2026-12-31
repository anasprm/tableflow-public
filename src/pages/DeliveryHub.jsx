import React, { useState, useEffect, useCallback } from 'react';
import { Bike, ShoppingBag, Phone, MapPin, ExternalLink, QrCode, ArrowRight, CheckCircle2 } from 'lucide-react';
import { apiFetch } from '../lib/api.js';
import { useAuth } from '../context/AuthContext.jsx';
import { useRealtime } from '../context/RealtimeContext.jsx';
import { formatMoney, formatElapsed } from '../lib/format.js';
import { StatusPill } from '../components/Badges.jsx';
import { buildDeliveryUrl } from '../lib/qr.js';
import QRModal from '../components/QRModal.jsx';
import { PremiumModal } from '../components/PremiumOverlay.jsx';

const STAGES = [
  { key: 'pending', label: 'New', next: 'preparing', nextLabel: 'Start Prep' },
  { key: 'preparing', label: 'Preparing', next: 'ready', nextLabel: 'Mark Ready' },
  { key: 'ready', label: 'Ready', next: 'out_for_delivery', nextLabel: 'Dispatch' },
  { key: 'out_for_delivery', label: 'Out for Delivery', next: 'delivered', nextLabel: 'Delivered' },
  { key: 'delivered', label: 'Awaiting payment / Completed', next: null, nextLabel: '' },
];

export default function DeliveryHub() {
  const { restaurant } = useAuth();
  const { subscribe } = useRealtime();
  const sym = restaurant?.currency_symbol || '₹';
  const [orders, setOrders] = useState([]);
  const [view, setView] = useState('active'); // active | today | history
  const [searchQ, setSearchQ] = useState('');
  const [qrBill, setQrBill] = useState(null);
  const [unpaidError, setUnpaidError] = useState('');
  const [unpaidConfirm, setUnpaidConfirm] = useState(null);
  const [loadError, setLoadError] = useState('');

  const load = useCallback(async () => {
    try {
      const qs = new URLSearchParams({ scope: 'delivery' });
      if (view === 'today') {
        qs.set('includeCompleted', '1');
        qs.set('todayOnly', '1');
      } else if (view === 'history') {
        qs.set('includeCompleted', '1');
      }
      if (searchQ.trim()) qs.set('q', searchQ.trim());
      const res = await apiFetch(`/api/admin/orders?${qs.toString()}`);
      setOrders(res.orders || []);
    } catch (err) {
      setLoadError(err.message);
    }
  }, [view, searchQ]);

  useEffect(() => {
    load();
    return subscribe((evt) => {
      if (['order_created', 'order_updated', 'bill_paid'].includes(evt.type)) load();
    });
  }, [load, subscribe]);

  const moveStage = async (order, nextStatus, confirmUnpaid = false) => {
    const finalStatus = order.channel === 'pickup' && nextStatus === 'out_for_delivery' ? 'delivered' : nextStatus;
    setUnpaidError('');
    try {
      await apiFetch(`/api/admin/orders/${order.id}/status`, {
        method: 'PATCH',
        body: { delivery_status: finalStatus, ...(confirmUnpaid ? { confirmUnpaid: true } : {}) },
      });
      load();
    } catch (err) {
      if (err.data?.requiresConfirmation || err.status === 409) {
        setUnpaidConfirm({ order, nextStatus: finalStatus, message: err.message });
        return;
      } else {
        setUnpaidError(err.message);
      }
    }
  };

  const openPaymentQr = async (billId) => {
    const res = await apiFetch(`/api/admin/bills/${billId}`);
    setQrBill(res.bill);
  };

  const markPaid = async (amt, method) => {
    if (!qrBill) return;
    await apiFetch(`/api/admin/bills/${qrBill.id}/pay`, { method: 'POST', body: { amount: amt, method } });
    setQrBill(null);
    load();
  };

  return (
    <div className="tf-page-shell mx-auto max-w-7xl space-y-5 p-4 lg:p-6">
      {loadError && <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs font-medium text-red-700">{loadError}</div>}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-[#635bdb]">Dispatch control</p>
          <h1 className="mt-1 text-3xl font-bold tracking-tight text-[#18202f]">Delivery &amp; Pickup</h1>
          <p className="mt-1 text-sm text-[#667085]">One dispatch board, synced with the kitchen.</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <input
            value={searchQ}
            onChange={(e) => setSearchQ(e.target.value)}
            placeholder="Search order / guest…"
            className="tf-input w-44 px-3 py-1.5 text-xs"
          />
          <div className="flex rounded-lg border border-[#e5e3dc] bg-white p-0.5">
            {[
              ['active', 'Active'],
              ['today', 'Today Done'],
              ['history', 'All History'],
            ].map(([val, label]) => (
              <button
                key={val}
                type="button"
                onClick={() => setView(val)}
                className={`rounded-md px-3 py-1.5 text-xs font-medium transition ${view === val ? 'bg-[#171a1c] text-white' : 'text-zinc-600 hover:text-zinc-950'}`}
              >
                {label}
              </button>
            ))}
          </div>
          <a href={buildDeliveryUrl(restaurant?.slug || '')} target="_blank" rel="noreferrer" className="tf-btn-primary px-3.5 py-2 text-xs">
            <Bike className="h-3.5 w-3.5" /> Open Storefront <ExternalLink className="h-3 w-3" />
          </a>
        </div>
      </div>

      {unpaidError && (
        <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-2 text-xs font-medium text-red-800">{unpaidError}</div>
      )}

      {unpaidConfirm && (
        <PremiumModal
          open
          onClose={() => setUnpaidConfirm(null)}
          title="Mark delivered with unpaid bill?"
          description={unpaidConfirm.message}
          tone="danger"
          size="sm"
          footer={
            <div className="flex gap-2">
              <button type="button" onClick={() => setUnpaidConfirm(null)} className="tf-btn-secondary flex-1 py-2 text-xs">Cancel</button>
              <button type="button" onClick={async () => { await moveStage(unpaidConfirm.order, unpaidConfirm.nextStatus, true); setUnpaidConfirm(null); }} className="flex-1 rounded-lg bg-amber-700 py-2 text-xs font-semibold text-white">Mark Delivered Unpaid</button>
            </div>
          }
        >
          <p className="text-xs leading-relaxed text-zinc-600">The order will remain visible in Active until payment is collected or the staff resolves the payment claim.</p>
        </PremiumModal>
      )}

      <div className="grid gap-3.5 md:grid-cols-2 xl:grid-cols-5">
        {STAGES.map((stage) => {
          const list = orders.filter((o) => (o.delivery_status || 'pending') === stage.key);
          return (
            <div key={stage.key} className={`flex flex-col rounded-2xl border border-[#dfe3eb] bg-[#f8f9fc] p-3 shadow-[0_16px_40px_-34px_rgba(24,32,47,.25)] ${list.length === 0 ? 'min-h-0 md:min-h-[240px]' : 'min-h-[240px]'}`}>
              <div className="mb-2.5 flex items-center justify-between px-1.5 pt-0.5">
                <span className="text-xs font-semibold text-zinc-800">{stage.label}</span>
                <span className="font-mono-num rounded-md bg-white px-1.5 py-0.5 text-xs font-semibold text-zinc-600">
                  {list.length}
                </span>
              </div>
              <div className="space-y-2.5">
                {list.length === 0 ? (
                  <div className="rounded-lg border border-dashed border-[#d0cec6] py-8 text-center text-xs text-zinc-400">
                    None
                  </div>
                ) : (
                  list.map((o) => (
                    <div key={o.id} className="rounded-xl border border-[#e3e6ed] bg-white p-3 shadow-[0_12px_28px_-24px_rgba(24,32,47,.3)]">
                      <div className="flex items-center justify-between">
                        <span className="font-mono-num text-xs font-bold text-zinc-900">{o.order_no}</span>
                        <span className="inline-flex items-center gap-1 rounded-md border border-zinc-200 bg-zinc-50 px-1.5 py-0.5 text-xs font-medium capitalize text-zinc-700">
                          {o.channel === 'pickup' ? <ShoppingBag className="h-2.5 w-2.5" /> : <Bike className="h-2.5 w-2.5" />}
                          {o.channel}
                        </span>
                      </div>
                      <p className="mt-2 text-xs font-semibold text-zinc-900">{o.customer_name}</p>
                      {o.customer_phone && (
                        <p className="mt-0.5 flex items-center gap-1 text-xs text-zinc-500">
                          <Phone className="h-3 w-3" /> {o.customer_phone}
                        </p>
                      )}
                      {o.customer_address && (
                        <p className="mt-0.5 flex items-start gap-1 text-xs text-zinc-500">
                          <MapPin className="mt-0.5 h-3 w-3 shrink-0" /> <span className="line-clamp-2">{o.customer_address}</span>
                        </p>
                      )}

                      <div className="mt-2 space-y-0.5 border-t border-zinc-100 pt-2 text-xs text-zinc-600">
                        {(o.items || []).slice(0, 4).map((it) => (
                          <div key={it.id} className="truncate">{it.quantity}× {it.name}</div>
                        ))}
                        {(o.items || []).length > 4 && <div className="text-zinc-400">+{o.items.length - 4} more</div>}
                      </div>

                      <div className="mt-2.5 flex items-center justify-between border-t border-zinc-100 pt-2">
                        <span className="font-mono-num text-xs font-semibold text-zinc-950">{formatMoney(o.total_amount, sym)}</span>
                        <StatusPill status={o.bill_status} />
                      </div>
                      <p className="mt-1 text-xs text-zinc-500">{formatElapsed(o.created_at)}</p>

                      <div className="mt-2.5 flex gap-1.5">
                        {o.bill_status !== 'paid' && (
                          <button onClick={() => openPaymentQr(o.bill_id)} title="Payment QR" className="tf-btn-secondary px-2 py-1.5">
                            <QrCode className="h-3.5 w-3.5 text-[#d9480f]" />
                          </button>
                        )}
                        {stage.next ? (
                          <button onClick={() => moveStage(o, stage.next)} className="tf-btn-dark flex-1 py-1.5 text-xs">
                            {o.channel === 'pickup' && stage.key === 'ready' ? 'Handed Over' : stage.nextLabel}
                            <ArrowRight className="h-3 w-3" />
                          </button>
                        ) : o.bill_status !== 'paid' ? (
                          <button onClick={() => openPaymentQr(o.bill_id)} className="flex-1 rounded-lg bg-red-700 py-1.5 text-xs font-semibold text-white hover:bg-red-800">
                            Collect Payment
                          </button>
                        ) : (
                          <span className="flex flex-1 items-center justify-center gap-1 text-xs font-medium text-emerald-700">
                            <CheckCircle2 className="h-3.5 w-3.5" /> Paid &amp; Done
                          </span>
                        )}
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>
          );
        })}
      </div>

      <QRModal open={!!qrBill} onClose={() => setQrBill(null)} mode="payment" restaurant={restaurant} bill={qrBill} onMarkPaid={markPaid} />
    </div>
  );
}
