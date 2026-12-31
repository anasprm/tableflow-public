import React, { useState, useEffect, useCallback } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Search, QrCode, Printer, Ban, ChevronLeft, ChevronRight, X, Filter, Layers, Wallet, Download } from 'lucide-react';
import CustomSelect from '../components/CustomSelect.jsx';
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
  const todayIso = new Date().toISOString().slice(0, 10);
  const [dateFrom, setDateFrom] = useState(todayIso);
  const [dateTo, setDateTo] = useState(todayIso);
  const [page, setPage] = useState(1);
  const [q, setQ] = useState('');
  const [qrBill, setQrBill] = useState(null);
  const [receiptBill, setReceiptBill] = useState(null);
  const [detailBill, setDetailBill] = useState(null);
  const [voidModal, setVoidModal] = useState({
    open: false, bill: null, reason: '', managerPin: '', refundAmount: '', refundMethod: 'cash', refundReference: '', error: '', busy: false,
  });
  const [actionMsg, setActionMsg] = useState('');
  const [loadError, setLoadError] = useState('');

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
    try {
      const res = await apiFetch(`/api/admin/bills?${params.toString()}`);
      setBills(res.bills || []);
      if (res.summary) setSummary(res.summary);
      if (res.pagination) setPagination(res.pagination);
      setLoadError('');
    } catch (err) {
      setLoadError(err.message);
    }
  }, [status, channel, paymentMethod, dateFrom, dateTo, q, page]);

  useEffect(() => {
    const billIdParam = searchParams.get('bill');
    if (billIdParam) {
      apiFetch(`/api/admin/bills/${billIdParam}`)
        .then((r) => r?.bill && setDetailBill(r.bill))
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
    else if (target === 'detail') setDetailBill(res.bill);
    else setReceiptBill(res.bill);
  };

  const markPaid = async (amt, method) => {
    if (!qrBill) return;
    await apiFetch(`/api/admin/bills/${qrBill.id}/pay`, { method: 'POST', body: { amount: amt, method } });
    setQrBill(null);
    load();
  };

  const setQuickRange = (range) => {
    const toIso = (d) => d.toISOString().slice(0, 10);
    const now = new Date();
    if (range === 'today') {
      setDateFrom(toIso(now));
      setDateTo(toIso(now));
    } else if (range === 'yesterday') {
      const d = new Date(now);
      d.setDate(d.getDate() - 1);
      setDateFrom(toIso(d));
      setDateTo(toIso(d));
    } else if (range === '7days') {
      const d = new Date(now);
      d.setDate(d.getDate() - 6);
      setDateFrom(toIso(d));
      setDateTo(toIso(now));
    } else if (range === 'month') {
      setDateFrom(toIso(new Date(now.getFullYear(), now.getMonth(), 1)));
      setDateTo(toIso(now));
    } else {
      setDateFrom('');
      setDateTo('');
    }
    setPage(1);
  };

  const exportCsv = () => {
    const header = ['Invoice', 'Date', 'Guest', 'Table', 'Channel', 'Status', 'Payment', 'Total'];
    const rows = bills.map((b) => [
      b.invoice_no,
      b.opened_at || '',
      b.customer_name || '',
      b.table_code || '',
      b.channel || '',
      b.status || '',
      b.payment_method || '',
      b.total_amount || 0,
    ]);
    const csv = [header, ...rows]
      .map((row) => row.map((v) => `"${String(v ?? '').replaceAll('"', '""')}"`).join(','))
      .join('\n');
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = `tableflow-bills-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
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
          ...(voidModal.bill.status === 'paid'
            ? {
                refundAmount: Number(voidModal.refundAmount || voidModal.bill.paid_amount || voidModal.bill.total_amount),
                refundMethod: voidModal.refundMethod,
                refundReference: voidModal.refundReference.trim(),
              }
            : {}),
        },
      });
      setVoidModal({ open: false, bill: null, reason: '', managerPin: '', refundAmount: '', refundMethod: 'cash', refundReference: '', error: '', busy: false });
      setActionMsg(`Updated ${voidModal.bill.invoice_no}.`);
      setTimeout(() => setActionMsg(''), 3000);
      load();
    } catch (err) {
      setVoidModal((m) => ({ ...m, busy: false, error: err.message }));
    }
  };

  return (
    <div className="tf-page-shell mx-auto max-w-7xl space-y-5 p-4 lg:p-6">
      {loadError && <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs font-medium text-red-700">{loadError}</div>}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-[#635bdb]">Finance operations</p>
          <h1 className="mt-1 text-3xl font-bold tracking-tight text-[#18202f]">Bills &amp; Invoices</h1>
          <p className="mt-1 text-sm text-[#667085]">Search, collect, reprint, and review every bill from one ledger.</p>
        </div>
        <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto">
          <div className="relative flex-1 sm:flex-none">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#6c757d]" />
            <input
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Search invoice, guest, table…"
              className="tf-input h-9 w-full rounded-[10px] border-[#dfddd6] pl-9 pr-3 text-xs shadow-[0_1px_2px_rgba(20,22,24,0.04)] sm:w-56"
            />
          </div>
          <CustomSelect
            ariaLabel="Filter by bill status"
            icon={Filter}
            value={status}
            onChange={(val) => { setStatus(val); setPage(1); }}
            className="w-[146px]"
            options={[
              { value: 'all', label: 'All Status' },
              { value: 'unpaid', label: 'Unpaid / Open' },
              { value: 'paid', label: 'Paid' },
              { value: 'voided_refunded', label: 'Voided & Refunded' },
              { value: 'voided', label: 'Voided' },
              { value: 'refunded', label: 'Refunded' },
            ]}
          />
          <CustomSelect
            ariaLabel="Filter by channel"
            icon={Layers}
            value={channel}
            onChange={(val) => { setChannel(val); setPage(1); }}
            className="w-[138px]"
            options={[
              { value: 'all', label: 'All Channels' },
              { value: 'dine_in', label: 'Dine-In' },
              { value: 'delivery', label: 'Delivery' },
              { value: 'pickup', label: 'Pickup' },
            ]}
          />
          <CustomSelect
            ariaLabel="Filter by payment method"
            icon={Wallet}
            value={paymentMethod}
            onChange={(val) => { setPaymentMethod(val); setPage(1); }}
            className="w-[138px]"
            options={[
              { value: 'all', label: 'All Methods' },
              { value: 'cash', label: 'Cash' },
              { value: 'upi_qr', label: 'UPI' },
              { value: 'card', label: 'Card' },
              { value: 'split', label: 'Split' },
            ]}
          />
          <input type="date" aria-label="From date" value={dateFrom} onChange={(e) => { setDateFrom(e.target.value); setPage(1); }} className="tf-input h-9 w-auto rounded-[10px] border-[#dfddd6] px-2.5 text-xs" />
          <input type="date" aria-label="To date" value={dateTo} onChange={(e) => { setDateTo(e.target.value); setPage(1); }} className="tf-input h-9 w-auto rounded-[10px] border-[#dfddd6] px-2.5 text-xs" />
          <div className="flex w-full flex-wrap gap-1.5 sm:w-auto">
            {[
              ['today', 'Today'],
              ['yesterday', 'Yesterday'],
              ['7days', '7 days'],
              ['month', 'Month'],
              ['all', 'All'],
            ].map(([range, label]) => (
              <button key={range} type="button" onClick={() => setQuickRange(range)} className="rounded-lg border border-[#e5e3dc] px-2 py-1.5 text-xs text-zinc-700 hover:bg-[#efede8]">
                {label}
              </button>
            ))}
            <button type="button" onClick={exportCsv} className="tf-btn-secondary inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs">
              <Download className="h-3.5 w-3.5" /> CSV
            </button>
          </div>
        </div>
      </div>

      {actionMsg && (
        <div className="tf-animate-fade rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-2 text-xs font-medium text-emerald-800">
          {actionMsg}
        </div>
      )}

      {/* Summary Strip (C3: SQL totals across full matching range, not capped at 150) */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <div className="rounded-2xl border border-[#e2e5ec] bg-white px-5 py-4 shadow-[0_14px_35px_-28px_rgba(24,32,47,.35)]">
          <p className="text-xs text-zinc-600">Matching Bills</p>
          <p className="font-mono-num mt-0.5 text-lg font-bold text-zinc-950">{stats.total}</p>
        </div>
        <div className="rounded-2xl border border-[#d9d6f7] bg-[#635bdb] px-5 py-4 text-white shadow-[0_18px_40px_-28px_rgba(99,91,219,.6)]">
          <p className="text-xs text-white/70">Collected (Paid)</p>
          <p className="font-mono-num mt-1 text-xl font-bold">{formatMoney(stats.paidSum, sym)}</p>
        </div>
        <div className="rounded-2xl border border-[#e2e5ec] bg-white px-5 py-4 shadow-[0_14px_35px_-28px_rgba(24,32,47,.35)]">
          <p className="text-xs text-zinc-600">Open Balance ({stats.openCount})</p>
          <p className="font-mono-num mt-0.5 text-lg font-bold text-[#d9480f]">{formatMoney(stats.openSum, sym)}</p>
        </div>
        <div className="rounded-2xl border border-[#e2e5ec] bg-white px-5 py-4 shadow-[0_14px_35px_-28px_rgba(24,32,47,.35)]">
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
                <tr key={b.id} onClick={() => openFullBill(b.id, 'detail')} className="cursor-pointer transition hover:bg-[#f5f4f0]">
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
                          onClick={() => setVoidModal({ open: true, bill: b, reason: '', managerPin: '', refundAmount: b.paid_amount || b.total_amount, refundMethod: 'cash', refundReference: '', error: '', busy: false })}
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
          onClick={() => setVoidModal({ open: false, bill: null, reason: '', managerPin: '', refundAmount: '', refundMethod: 'cash', refundReference: '', error: '', busy: false })}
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
            {voidModal.bill.status === 'paid' && (
              <div className="mt-3 grid grid-cols-2 gap-2">
                <div>
                  <label className="tf-label">Refund amount *</label>
                  <input
                    required
                    type="number"
                    min="0.01"
                    step="0.01"
                    value={voidModal.refundAmount}
                    onChange={(e) => setVoidModal((m) => ({ ...m, refundAmount: e.target.value, error: '' }))}
                    className="tf-input px-3 py-2 text-xs"
                  />
                </div>
                <div>
                  <label className="tf-label">Refund method *</label>
                  <select
                    value={voidModal.refundMethod}
                    onChange={(e) => setVoidModal((m) => ({ ...m, refundMethod: e.target.value, error: '' }))}
                    className="tf-input px-3 py-2 text-xs"
                  >
                    <option value="cash">Cash</option>
                    <option value="upi">UPI</option>
                    <option value="card">Card</option>
                    <option value="bank">Bank transfer</option>
                  </select>
                </div>
                <div className="col-span-2">
                  <label className="tf-label">Refund reference</label>
                  <input
                    value={voidModal.refundReference}
                    onChange={(e) => setVoidModal((m) => ({ ...m, refundReference: e.target.value, error: '' }))}
                    placeholder="UPI UTR / bank reference / cash note"
                    className="tf-input px-3 py-2 text-xs"
                  />
                </div>
              </div>
            )}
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
              <button type="button" onClick={() => setVoidModal({ open: false, bill: null, reason: '', managerPin: '', refundAmount: '', refundMethod: 'cash', refundReference: '', error: '', busy: false })} className="tf-btn-secondary flex-1 py-2 text-xs">
                Cancel
              </button>
              <button type="submit" disabled={voidModal.busy} className="flex-1 rounded-lg bg-red-700 py-2 text-xs font-semibold text-white hover:bg-red-800 disabled:opacity-60">
                {voidModal.busy ? 'Processing…' : voidModal.bill.status === 'paid' ? 'Confirm Refund' : 'Confirm Void'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Bill Detail Slide-Over Drawer (Section 4.9) */}
      {detailBill && (
        <div className="fixed inset-0 z-50 flex justify-end bg-black/50" onClick={() => setDetailBill(null)}>
          <div onClick={(e) => e.stopPropagation()} className="flex h-full w-full max-w-md flex-col border-l border-[#e5e3dc] bg-white shadow-2xl">
            <div className="flex items-center justify-between border-b border-zinc-200 px-5 py-4">
              <div>
                <div className="flex items-center gap-2">
                  <h3 className="font-mono-num text-sm font-bold text-zinc-950">{detailBill.invoice_no}</h3>
                  <StatusPill status={detailBill.status} />
                </div>
                <p className="mt-0.5 text-xs text-zinc-600">{formatDateTime(detailBill.closed_at || detailBill.opened_at)} · {detailBill.customer_name}</p>
              </div>
              <button onClick={() => setDetailBill(null)} aria-label="Close"><X className="h-4 w-4 text-zinc-500" /></button>
            </div>
            <div className="flex-1 overflow-y-auto p-5 text-xs">
              {detailBill.void_reason && (
                <div className="mb-3 rounded-lg border border-red-200 bg-red-50 p-3 text-red-900">
                  <p className="font-semibold">{detailBill.status === 'refunded' ? 'Refund' : 'Void'} reason</p>
                  <p className="mt-0.5">{detailBill.void_reason}{detailBill.closed_by ? ` — by ${detailBill.closed_by}` : ''}</p>
                </div>
              )}
              <div className="divide-y divide-zinc-100 rounded-lg border border-[#e5e3dc]">
                {(detailBill.items || []).map((it) => (
                  <div key={it.id} className={`flex items-center justify-between px-3 py-2 ${it.item_status === 'voided' ? 'line-through opacity-50' : ''}`}>
                    <span>{it.quantity}× {it.name}</span>
                    <span className="font-mono-num font-semibold">{formatMoney(Number(it.unit_price) * Number(it.quantity), sym)}</span>
                  </div>
                ))}
              </div>
              <div className="mt-4 space-y-1 border-t border-dashed border-zinc-200 pt-3">
                <div className="flex justify-between text-zinc-600"><span>Subtotal</span><span className="font-mono-num">{formatMoney(detailBill.subtotal, sym)}</span></div>
                {Number(detailBill.discount_amount) > 0 && <div className="flex justify-between text-emerald-700"><span>Discount</span><span className="font-mono-num">-{formatMoney(detailBill.discount_amount, sym)}</span></div>}
                <div className="flex justify-between text-zinc-600"><span>GST / Tax</span><span className="font-mono-num">{formatMoney(detailBill.tax_amount, sym)}</span></div>
                {Number(detailBill.service_charge) > 0 && <div className="flex justify-between text-zinc-600"><span>Service charge</span><span className="font-mono-num">{formatMoney(detailBill.service_charge, sym)}</span></div>}
                {Number(detailBill.delivery_fee) > 0 && <div className="flex justify-between text-zinc-600"><span>Delivery fee</span><span className="font-mono-num">{formatMoney(detailBill.delivery_fee, sym)}</span></div>}
                {Math.abs(Number(detailBill.round_off || 0)) > 0.001 && <div className="flex justify-between text-zinc-600"><span>Round-off</span><span className="font-mono-num">{formatMoney(detailBill.round_off, sym)}</span></div>}
                <div className="flex justify-between border-t border-zinc-200 pt-2 text-sm font-bold text-zinc-950"><span>Total</span><span className="font-mono-num">{formatMoney(detailBill.total_amount, sym)}</span></div>
                {Number(detailBill.balance_due) > 0 && <div className="flex justify-between font-semibold text-[#d9480f]"><span>Balance Due</span><span className="font-mono-num">{formatMoney(detailBill.balance_due, sym)}</span></div>}
              </div>
              {(detailBill.payments || []).length > 0 && (
                <div className="mt-4">
                  <p className="mb-1.5 font-semibold text-zinc-800">Payments</p>
                  <div className="space-y-1">
                    {detailBill.payments.map((p) => (
                      <div key={p.id} className="flex justify-between rounded bg-[#f5f4f0] px-2.5 py-1.5">
                        <span className="uppercase">{String(p.method).replace('_', ' ')}{p.utr_ref ? ` · ${p.utr_ref}` : ''}</span>
                        <span className="font-mono-num font-semibold">{formatMoney(p.amount, sym)}</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
            <div className="flex gap-2 border-t border-zinc-200 p-4">
              {detailBill.status !== 'paid' && detailBill.status !== 'voided' && detailBill.status !== 'refunded' && (
                <button type="button" onClick={() => { setQrBill(detailBill); setDetailBill(null); }} className="tf-btn-primary flex-1 py-2 text-xs">
                  <QrCode className="h-3.5 w-3.5" /> Payment QR
                </button>
              )}
              <button type="button" onClick={() => { setReceiptBill(detailBill); setDetailBill(null); }} className="tf-btn-secondary flex-1 py-2 text-xs">
                <Printer className="h-3.5 w-3.5" /> Print Receipt
              </button>
              {detailBill.status !== 'voided' && detailBill.status !== 'refunded' && (
                <button type="button" onClick={() => { setVoidModal({ open: true, bill: detailBill, reason: '', managerPin: '', refundAmount: detailBill.paid_amount || detailBill.total_amount, refundMethod: 'cash', refundReference: '', error: '', busy: false }); setDetailBill(null); }} className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs font-semibold text-red-700 hover:bg-red-100">
                  {detailBill.status === 'paid' ? 'Refund' : 'Void'}
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      <QRModal open={!!qrBill} onClose={() => setQrBill(null)} mode="payment" restaurant={restaurant} bill={qrBill} onMarkPaid={markPaid} />
      <ReceiptPrintModal open={!!receiptBill} onClose={() => setReceiptBill(null)} bill={receiptBill} restaurant={restaurant} />
    </div>
  );
}
