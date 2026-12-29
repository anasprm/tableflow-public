import React, { useState, useEffect, useCallback } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Search, QrCode, Printer, Ban, ChevronLeft, ChevronRight } from 'lucide-react';
import { apiFetch } from '../lib/api.js';
import { useAuth } from '../context/AuthContext.jsx';
import { useRealtime } from '../context/RealtimeContext.jsx';
import { formatMoney, formatDateTime } from '../lib/format.js';
import { StatusPill, ChannelBadge } from '../components/Badges.jsx';
import QRModal from '../components/QRModal.jsx';
import { ReceiptPrintModal } from '../components/ReceiptPrint.jsx';

export default function BillingHistory() {
  const { restaurant } = useAuth();
  const { subscribe } = useRealtime();
  const sym = restaurant?.currency_symbol || '₹';

  const [searchParams] = useSearchParams();
  const [bills, setBills] = useState([]);
  const [summary, setSummary] = useState({ totalCount: 0, paidCount: 0, paidSum: 0, openCount: 0, openSum: 0, voidedCount: 0, voidedSum: 0, avgPaid: 0 });
  const [pagination, setPagination] = useState({ page: 1, pageSize: 50, totalCount: 0, totalPages: 1 });
  const [status, setStatus] = useState(searchParams.get('status') || 'all');
  const [channel, setChannel] = useState('all');
  const [paymentMethod, setPaymentMethod] = useState('all');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [page, setPage] = useState(1);
  const [q, setQ] = useState('');
  const [qrBill, setQrBill] = useState(null);
  const [receiptBill, setReceiptBill] = useState(null);
  const [voidModal, setVoidModal] = useState({ open: false, bill: null, reason: '', managerPin: '', error: '', busy: false });
  const [actionMsg, setActionMsg] = useState('');

  const load = useCallback(async () => {
    const params = new URLSearchParams({
      status,
      channel,
      paymentMethod,
      q,
      page: String(page),
      pageSize: '50',
    });
    if (dateFrom) params.set('dateFrom', dateFrom);
    if (dateTo) params.set('dateTo', dateTo);
    const res = await apiFetch(`/api/admin/bills?${params.toString()}`);
    setBills(res.bills || []);
    if (res.summary) setSummary(res.summary);
    if (res.pagination) setPagination(res.pagination);
  }, [status, channel, paymentMethod, dateFrom, dateTo, q, page]);

  useEffect(() => {
    const billIdParam = searchParams.get('bill');
    if (billIdParam) {
      apiFetch(`/api/admin/bills/${billIdParam}`)
        .then((r) => r?.bill && setQrBill(r.bill))
        .catch(() => {});
    }
  }, [searchParams]);

  useEffect(() => {
    load();
    return subscribe((evt) => {
      if (['bill_updated', 'bill_paid', 'order_created'].includes(evt.type)) load();
    });
  }, [load, subscribe]);

  const stats = {
    total: summary.totalCount,
    paidSum: summary.paidSum,
    openSum: summary.openSum,
    openCount: summary.openCount,
    avg: summary.avgPaid,
    voidedCount: summary.voidedCount,
  };

  const openFullBill = async (id, target) => {
    const res = await apiFetch(`/api/admin/bills/${id}`);
    if (target === 'qr') setQrBill(res.bill);
    else setReceiptBill(res.bill);
  };

  const markPaid = async (amt, method) => {
    if (!qrBill) return;
    await apiFetch(`/api/admin/bills/${qrBill.id}/pay`, { method: 'POST', body: { amount: amt, method } });
    setQrBill(null);
    load();
  };

  const submitVoid = async (e) => {
    e.preventDefault();
    if (!voidModal.bill) return;
    setVoidModal((m) => ({ ...m, busy: true, error: '' }));
    try {
      await apiFetch(`/api/admin/bills/${voidModal.bill.id}/void`, {
        method: 'POST',
        body: {
          reason: voidModal.reason.trim(),
          ...(voidModal.managerPin.trim() ? { managerPin: voidModal.managerPin.trim() } : {}),
        },
      });
      setVoidModal({ open: false, bill: null, reason: '', managerPin: '', error: '', busy: false });
      setActionMsg(`Updated ${voidModal.bill.invoice_no}.`);
      setTimeout(() => setActionMsg(''), 3000);
      load();
    } catch (err) {
      setVoidModal((m) => ({ ...m, busy: false, error: err.message }));
    }
  };

  return (
    <div className="mx-auto max-w-7xl space-y-5 p-4 lg:p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-zinc-950">Bills &amp; Invoices</h1>
          <p className="text-xs text-zinc-500">Search, collect via QR, reprint, or void invoices</p>
        </div>
        <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto">
          <div className="relative flex-1 sm:flex-none">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-zinc-400" />
            <input
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Search invoice, guest, table…"
              className="tf-input w-full py-2 pl-8 pr-3 text-xs sm:w-56 sm:py-1.5"
            />
          </div>
          <select value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }} className="tf-input w-auto px-3 py-1.5 text-xs font-medium">
            <option value="all">All Status</option>
            <option value="unpaid">Unpaid / Open</option>
            <option value="paid">Paid</option>
            <option value="voided_refunded">Voided &amp; Refunded</option>
            <option value="voided">Voided</option>
            <option value="refunded">Refunded</option>
          </select>
          <select value={channel} onChange={(e) => { setChannel(e.target.value); setPage(1); }} className="tf-input w-auto px-3 py-1.5 text-xs font-medium">
            <option value="all">All Channels</option>
            <option value="dine_in">Dine-In</option>
            <option value="delivery">Delivery</option>
            <option value="pickup">Pickup</option>
          </select>
          <select value={paymentMethod} onChange={(e) => { setPaymentMethod(e.target.value); setPage(1); }} className="tf-input w-auto px-3 py-1.5 text-xs font-medium">
            <option value="all">All Methods</option>
            <option value="cash">Cash</option>
            <option value="upi_qr">UPI</option>
            <option value="card">Card</option>
            <option value="split">Split</option>
          </select>
          <input type="date" aria-label="From date" value={dateFrom} onChange={(e) => { setDateFrom(e.target.value); setPage(1); }} className="tf-input w-auto px-2.5 py-1.5 text-xs" />
          <input type="date" aria-label="To date" value={dateTo} onChange={(e) => { setDateTo(e.target.value); setPage(1); }} className="tf-input w-auto px-2.5 py-1.5 text-xs" />
        </div>
      </div>

      {actionMsg && (
        <div className="tf-animate-fade rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-2 text-xs font-medium text-emerald-800">
          {actionMsg}
        </div>
      )}

      {/* Summary Strip (C3: SQL totals across full matching range, not capped at 150) */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <div className="tf-card px-4 py-3">
          <p className="text-xs text-zinc-600">Matching Bills</p>
          <p className="font-mono-num mt-0.5 text-lg font-bold text-zinc-950">{stats.total}</p>
        </div>
        <div className="tf-card px-4 py-3">
          <p className="text-xs text-zinc-600">Collected (Paid)</p>
          <p className="font-mono-num mt-0.5 text-lg font-bold text-emerald-700">{formatMoney(stats.paidSum, sym)}</p>
        </div>
        <div className="tf-card px-4 py-3">
          <p className="text-xs text-zinc-600">Open Balance ({stats.openCount})</p>
          <p className="font-mono-num mt-0.5 text-lg font-bold text-[#d9480f]">{formatMoney(stats.openSum, sym)}</p>
        </div>
        <div className="tf-card px-4 py-3">
          <p className="text-xs text-zinc-600">Avg Paid · Voided ({stats.voidedCount})</p>
          <p className="font-mono-num mt-0.5 text-lg font-bold text-zinc-900">{formatMoney(stats.avg, sym)}</p>
        </div>
      </div>

      {/* Explanation legend for Open vs Pending Payment (Section 4.9) */}
      <p className="text-xs text-zinc-600">
        <strong>Open:</strong> active order, guest still dining. <strong>Pending Payment:</strong> bill requested or partial payment recorded, awaiting final settlement.
      </p>

      <div className="tf-card overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-zinc-200 bg-[#f5f4f0] text-xs font-medium uppercase tracking-wide text-zinc-600">
              <tr>
                <th className="px-4 py-3">Invoice</th>
                <th className="px-4 py-3">Date</th>
                <th className="px-4 py-3">Channel</th>
                <th className="px-4 py-3">Guest / Table</th>
                <th className="px-4 py-3">Payment</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3 text-right">Total</th>
                <th className="px-4 py-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-100">
              {bills.map((b) => (
                <tr key={b.id} onClick={() => openFullBill(b.id, 'receipt')} className="cursor-pointer transition hover:bg-[#f5f4f0]">
                  <td className="font-mono-num whitespace-nowrap px-4 py-3 font-semibold text-zinc-900">{b.invoice_no}</td>
                  <td className="whitespace-nowrap px-4 py-3 text-zinc-500">{formatDateTime(b.closed_at || b.opened_at)}</td>
                  <td className="px-4 py-3"><ChannelBadge channel={b.channel} /></td>
                  <td className="px-4 py-3 font-medium text-zinc-700">
                    {b.table_code ? `${b.table_code} · ` : ''}{b.customer_name}
                  </td>
                  <td className="px-4 py-3 text-xs font-medium uppercase text-zinc-500">
                    {String(b.payment_method || 'unpaid').replace('_', ' ')}
                  </td>
                  <td className="px-4 py-3"><StatusPill status={b.status} /></td>
                  <td className="font-mono-num px-4 py-3 text-right font-semibold text-zinc-950">
                    {formatMoney(b.total_amount, sym)}
                  </td>
                  <td className="px-4 py-3 text-right">
                    <div className="inline-flex items-center gap-1" onClick={(e) => e.stopPropagation()}>
                      {b.status !== 'paid' && b.status !== 'voided' && b.status !== 'refunded' && (
                        <button
                          onClick={() => openFullBill(b.id, 'qr')}
                          title="Generate Payment QR"
                          className="rounded-md border border-[#ffd8c4] bg-[#fff4ee] p-1.5 text-[#d9480f] hover:bg-[#f5dfd8]"
                        >
                          <QrCode className="h-3.5 w-3.5" />
                        </button>
                      )}
                      <button
                        onClick={() => openFullBill(b.id, 'receipt')}
                        title="Print Receipt"
                        className="rounded-md border border-[#e5e3dc] bg-white p-1.5 text-zinc-600 hover:bg-zinc-50"
                      >
                        <Printer className="h-3.5 w-3.5" />
                      </button>
                      {b.status !== 'voided' && b.status !== 'refunded' && (
                        <button
                          onClick={() => setVoidModal({ open: true, bill: b, reason: '', managerPin: '', error: '', busy: false })}
                          title="Void / Refund"
                          aria-label={`Void or refund ${b.invoice_no}`}
                          className="rounded-md border border-transparent p-1.5 text-zinc-500 hover:border-red-200 hover:bg-red-50 hover:text-red-700"
                        >
                          <Ban className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
              {bills.length === 0 && (
                <tr>
                  <td colSpan={8} className="px-4 py-12 text-center text-xs text-zinc-400">
                    No invoices match these filters.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
        {pagination.totalPages > 1 && (
          <div className="flex items-center justify-between border-t border-[#e5e3dc] bg-[#faf9f7] px-4 py-2.5 text-xs text-zinc-600">
            <span>
              Page <strong className="text-zinc-950">{pagination.page}</strong> of <strong className="text-zinc-950">{pagination.totalPages}</strong> ({pagination.totalCount} total bills)
            </span>
            <div className="flex gap-1.5">
              <button
                type="button"
                disabled={pagination.page <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                className="tf-btn-secondary px-2.5 py-1 text-xs disabled:opacity-40"
              >
                <ChevronLeft className="h-3.5 w-3.5" /> Prev
              </button>
              <button
                type="button"
                disabled={pagination.page >= pagination.totalPages}
                onClick={() => setPage((p) => Math.min(pagination.totalPages, p + 1))}
                className="tf-btn-secondary px-2.5 py-1 text-xs disabled:opacity-40"
              >
                Next <ChevronRight className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        )}
      </div>

      {voidModal.open && voidModal.bill && (
        <div
          className="tf-animate-fade fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Void or refund invoice"
          onClick={() => setVoidModal({ open: false, bill: null, reason: '', managerPin: '', error: '', busy: false })}
        >
          <form onSubmit={submitVoid} onClick={(e) => e.stopPropagation()} className="tf-animate-modal w-full max-w-sm rounded-xl border border-[#e5e3dc] bg-white p-5 shadow-xl">
            <h3 className="text-sm font-semibold text-zinc-950">
              {voidModal.bill.status === 'paid' ? 'Refund' : 'Void'} {voidModal.bill.invoice_no}?
            </h3>
            <p className="mt-1 text-xs text-zinc-600">
              Total: <strong className="font-mono-num">{formatMoney(voidModal.bill.total_amount, sym)}</strong>. The invoice number stays in records for auditing.
            </p>
            <label className="tf-label mt-3">Reason *</label>
            <input
              required
              autoFocus
              value={voidModal.reason}
              onChange={(e) => setVoidModal((m) => ({ ...m, reason: e.target.value, error: '' }))}
              placeholder="e.g. Guest cancelled, duplicate bill"
              className="tf-input px-3 py-2 text-xs"
            />
            <label className="tf-label mt-3">Manager / Owner PIN (if required)</label>
            <input
              type="password"
              inputMode="numeric"
              value={voidModal.managerPin}
              onChange={(e) => setVoidModal((m) => ({ ...m, managerPin: e.target.value, error: '' }))}
              placeholder="4–6 digit PIN"
              className="tf-input font-mono-num px-3 py-2 text-xs"
            />
            {voidModal.error && <p className="mt-2 text-xs font-medium text-red-700">{voidModal.error}</p>}
            <div className="mt-4 flex gap-2">
              <button type="button" onClick={() => setVoidModal({ open: false, bill: null, reason: '', managerPin: '', error: '', busy: false })} className="tf-btn-secondary flex-1 py-2 text-xs">
                Cancel
              </button>
              <button type="submit" disabled={voidModal.busy} className="flex-1 rounded-lg bg-red-700 py-2 text-xs font-semibold text-white hover:bg-red-800 disabled:opacity-60">
                {voidModal.busy ? 'Processing…' : voidModal.bill.status === 'paid' ? 'Confirm Refund' : 'Confirm Void'}
              </button>
            </div>
          </form>
        </div>
      )}

      <QRModal open={!!qrBill} onClose={() => setQrBill(null)} mode="payment" restaurant={restaurant} bill={qrBill} onMarkPaid={markPaid} />
      <ReceiptPrintModal open={!!receiptBill} onClose={() => setReceiptBill(null)} bill={receiptBill} restaurant={restaurant} />
    </div>
  );
}
