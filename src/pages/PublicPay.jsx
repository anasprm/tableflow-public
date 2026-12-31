import React, { useState, useEffect, useCallback } from 'react';
import { useParams, Link } from 'react-router-dom';
import { CheckCircle2, Smartphone, CreditCard, ShieldCheck, ExternalLink } from 'lucide-react';
import { apiFetch } from '../lib/api.js';
import { formatMoney, formatDateTime } from '../lib/format.js';
import { generateQrDataUrl } from '../lib/qr.js';

export default function PublicPay() {
  const { paymentToken } = useParams();
  const [data, setData] = useState(null);
  const [tip, setTip] = useState(0);
  const [qrUrl, setQrUrl] = useState('');
  const [paying, setPaying] = useState(false);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    try {
      const res = await apiFetch(`/api/public/bill/${paymentToken}`);
      setData(res);
    } catch (err) {
      setError(err.message);
    }
  }, [paymentToken]);

  useEffect(() => {
    load();
  }, [load]);

  const bill = data?.bill;
  const restaurant = data?.restaurant;
  const sym = restaurant?.currency_symbol || '₹';
  const baseDue = bill ? Math.max(0, Number(bill.total_amount) - Number(bill.paid_amount)) : 0;
  const finalDue = Math.round((baseDue + tip) * 100) / 100;

  const upiUri = (() => {
    if (!restaurant?.upi_id || !bill) return '';
    const params = new URLSearchParams({
      pa: restaurant.upi_id.trim(),
      pn: restaurant.upi_name || restaurant.name,
      tn: `Bill ${bill.invoice_no}`,
      cu: 'INR',
      am: finalDue.toFixed(2),
    });
    return `upi://pay?${params.toString()}`;
  })();

  useEffect(() => {
    if (!upiUri) return;
    generateQrDataUrl(upiUri, { width: 260, margin: 2 }).then(setQrUrl).catch(() => {});
  }, [upiUri]);

  const [pendingMsg, setPendingMsg] = useState('');
  const [reference, setReference] = useState('');

  const confirmPay = async (method) => {
    setPaying(true);
    setError('');
    setPendingMsg('');
    try {
      const res = await apiFetch(`/api/public/bill/${paymentToken}/pay`, {
        method: 'POST',
        body: { method, tip, amount: finalDue, reference: reference.trim() },
      });
      if (res.pendingVerification) {
        setPendingMsg(res.message);
      } else {
        setData((prev) => ({ ...prev, bill: res.bill }));
      }
    } catch (err) {
      setError(err.message);
    } finally {
      setPaying(false);
    }
  };

  if (error && !bill) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#faf9f7] p-6 text-center">
        <div>
          <p className="font-semibold text-zinc-900">Bill not found</p>
          <p className="mt-1 text-sm text-zinc-500">{error}</p>
        </div>
      </div>
    );
  }
  if (!bill) {
    return <div className="flex min-h-screen items-center justify-center bg-[#faf9f7] text-sm text-zinc-500">Loading bill…</div>;
  }

  const initials = (restaurant?.name || 'TF').split(/\s+/).slice(0, 2).map((w) => w[0]).join('').toUpperCase();

  return (
    <main className="tf-public-shell grid min-h-screen bg-[#f5f7fb] lg:grid-cols-[1fr_1fr]">
      <div className="hidden min-h-screen flex-col justify-between bg-[#18202f] p-10 text-white lg:flex">
        <div className="flex items-center gap-3">
          <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-white text-sm font-bold text-[#18202f]">TF</span>
          <span className="text-lg font-bold tracking-tight">TableFlow Pay</span>
        </div>
        <div className="max-w-lg">
          <p className="mb-4 text-xs font-semibold uppercase tracking-[0.16em] text-[#aaa5ff]">Secure guest payment</p>
          <h1 className="text-4xl font-bold leading-[1.08] tracking-tight">Pay the bill and keep the table order in sync.</h1>
          <p className="mt-5 text-base leading-relaxed text-slate-300">UPI and card claims stay pending until restaurant staff verify them.</p>
        </div>
        <p className="text-xs text-slate-400">Staff verification · Live bill status · Local-first restaurant</p>
      </div>
      <div className="flex min-h-screen items-center justify-center p-5 sm:p-8">
      <div className="tf-card-elevated w-full max-w-md overflow-hidden">
        <div className="bg-[#18202f] px-6 py-5 text-center text-white">
          <div className="mx-auto flex h-9 w-9 items-center justify-center rounded-xl bg-[#635bdb] text-xs font-bold">
            {initials}
          </div>
          <h1 className="mt-2.5 text-lg font-bold tracking-tight">{restaurant?.name}</h1>
          <p className="font-mono-num mt-0.5 text-xs text-[#c7cdd2]">
            {bill.invoice_no} {bill.table?.code ? `· Table ${bill.table.code}` : ''}
          </p>
        </div>

        <div className="p-6">
          {bill.status === 'paid' ? (
            <div className="py-6 text-center">
              <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-emerald-50 text-emerald-700">
                <CheckCircle2 className="h-6 w-6" />
              </div>
              <h2 className="mt-4 text-lg font-bold text-zinc-900">Payment received</h2>
              <p className="mt-1 text-sm text-zinc-500">
                Paid {formatMoney(bill.total_amount, sym)} via {String(bill.payment_method).replace('_', ' ').toUpperCase()}.
              </p>
              <p className="mt-1 text-xs text-zinc-400">{formatDateTime(bill.closed_at)}</p>
              <Link to={`/menu/${restaurant?.slug}`} className="tf-btn-dark mt-6 px-5 py-2 text-xs">
                Back to Menu
              </Link>
            </div>
          ) : (
            <>
              <div className="space-y-1.5 border-b border-dashed border-zinc-200 pb-4 text-xs">
                {(bill.items || []).filter((i) => i.item_status !== 'voided').map((it) => (
                  <div key={it.id} className="flex justify-between">
                    <span className="text-zinc-700">{it.quantity}× {it.name}</span>
                    <span className="font-mono-num font-semibold text-zinc-900">
                      {formatMoney(Number(it.unit_price) * Number(it.quantity), sym)}
                    </span>
                  </div>
                ))}
              </div>

              <div className="mt-3 space-y-1 text-xs">
                <div className="flex justify-between text-zinc-500"><span>Subtotal</span><span className="font-mono-num">{formatMoney(bill.subtotal, sym)}</span></div>
                {Number(bill.discount_amount) > 0 && (
                  <div className="flex justify-between text-emerald-700"><span>Discount</span><span className="font-mono-num">-{formatMoney(bill.discount_amount, sym)}</span></div>
                )}
                <div className="flex justify-between text-zinc-500"><span>{restaurant?.tax_label || 'Tax'} ({restaurant?.tax_rate}%)</span><span className="font-mono-num">{formatMoney(bill.tax_amount, sym)}</span></div>
                {Number(bill.service_charge) > 0 && (
                  <div className="flex justify-between text-zinc-500"><span>Service</span><span className="font-mono-num">{formatMoney(bill.service_charge, sym)}</span></div>
                )}
                {Number(bill.delivery_fee) > 0 && (
                  <div className="flex justify-between text-zinc-500"><span>Delivery</span><span className="font-mono-num">{formatMoney(bill.delivery_fee, sym)}</span></div>
                )}
                {tip > 0 && (
                  <div className="flex justify-between text-[#d9480f]"><span>Tip</span><span className="font-mono-num">+{formatMoney(tip, sym)}</span></div>
                )}
                <div className="flex justify-between border-t border-zinc-200 pt-2.5 text-base font-bold text-zinc-950">
                  <span>Total Due</span><span className="font-mono-num">{formatMoney(finalDue, sym)}</span>
                </div>
              </div>

              <div className="mt-4">
                <p className="mb-1.5 text-xs font-medium text-zinc-500">Add tip (optional)</p>
                <div className="grid grid-cols-4 gap-1.5">
                  {[0, 50, 100, 150].map((amt) => (
                    <button
                      key={amt}
                      onClick={() => setTip(amt)}
                      className={`font-mono-num rounded-lg border py-1.5 text-xs font-semibold transition ${
                        tip === amt ? 'border-zinc-900 bg-zinc-900 text-white' : 'border-[#e5e3dc] bg-white text-zinc-700 hover:bg-zinc-50'
                      }`}
                    >
                      {amt === 0 ? 'None' : `+${sym}${amt}`}
                    </button>
                  ))}
                </div>
              </div>

              {upiUri && qrUrl && (
                <div className="mt-5 rounded-xl border border-[#e5e3dc] bg-[#faf9f7] p-4 text-center">
                  <img src={qrUrl} alt="UPI QR" className="mx-auto h-44 w-44 rounded-lg bg-white p-1.5" />
                  <p className="mt-2 font-mono-num text-xs text-zinc-500">{restaurant.upi_id}</p>
                  <a
                    href={upiUri}
                    className="mt-2 inline-flex items-center gap-1.5 rounded-lg border border-[#f4cfc8] bg-[#fdf3f1] px-3 py-1.5 text-xs font-semibold text-[#d9480f] hover:bg-[#fae6e2]"
                  >
                    <Smartphone className="h-3.5 w-3.5" /> Open UPI App <ExternalLink className="h-3 w-3" />
                  </a>
                </div>
              )}

              {pendingMsg && (
                <div className="mt-4 rounded-lg border border-amber-300 bg-amber-50 p-3 text-xs font-medium text-amber-950">
                  {pendingMsg}
                </div>
              )}
              <div className="mt-4 space-y-2">
                <input
                  value={reference}
                  onChange={(e) => setReference(e.target.value)}
                  placeholder="UPI transaction ref / UTR (optional)"
                  className="tf-input font-mono-num px-3 py-2 text-xs"
                />
                <button
                  onClick={() => confirmPay('upi_qr')}
                  disabled={paying}
                  className="flex w-full items-center justify-center gap-2 rounded-lg bg-[#166534] py-2.5 text-sm font-semibold text-white hover:bg-[#14532d] disabled:opacity-60"
                >
                  <Smartphone className="h-4 w-4" /> {paying ? 'Notifying staff…' : `I've paid ${formatMoney(finalDue, sym)} via UPI`}
                </button>
                <button
                  onClick={() => confirmPay('card')}
                  disabled={paying}
                  className="tf-btn-secondary w-full py-2.5 text-xs disabled:opacity-60"
                >
                  <CreditCard className="h-4 w-4" /> Request card machine at table
                </button>
              </div>
              <p className="mt-3 flex items-center justify-center gap-1 text-xs text-zinc-500">
                <ShieldCheck className="h-3 w-3 text-emerald-600" /> Synced live with {restaurant?.name}
              </p>
            </>
          )}
        </div>
      </div>
      </div>
    </main>
  );
}
