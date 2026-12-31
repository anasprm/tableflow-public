import React, { useState, useEffect, useCallback } from 'react';
import { Link } from 'react-router-dom';
import { ClipboardCheck, AlertTriangle, CheckCircle2, Clock } from 'lucide-react';
import { apiFetch } from '../lib/api.js';
import { useAuth } from '../context/AuthContext.jsx';
import { formatMoney, formatElapsed } from '../lib/format.js';
import { LoadingRows } from '../components/ui.jsx';

export default function DayClose() {
  const { restaurant } = useAuth();
  const sym = restaurant?.currency_symbol || '₹';
  const [preview, setPreview] = useState(null);
  const [history, setHistory] = useState([]);
  const [form, setForm] = useState({ openingCash: '0', cashPaidOut: '0', countedCash: '', notes: '' });
  const [msg, setMsg] = useState({ type: '', text: '' });
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const [dc, hist] = await Promise.all([
        apiFetch('/api/admin/day-close/preview'),
        apiFetch('/api/admin/day-close/history').catch(() => ({ history: [] })),
      ]);
      setPreview(dc);
      setHistory(hist.dayCloses || hist.history || []);
    } catch (err) {
      setMsg({ type: 'error', text: err.message });
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const expectedCash = preview
    ? Math.round((Number(form.openingCash || 0) + Number(preview.cashSales || 0) - Number(preview.cashRefunds || 0) - Number(form.cashPaidOut || 0)) * 100) / 100
    : 0;
  const hasCounted = form.countedCash !== '';
  const liveVariance = hasCounted ? Math.round((Number(form.countedCash) - expectedCash) * 100) / 100 : 0;
  const noteRequired = hasCounted && Math.abs(liveVariance) >= 0.01;

  const submit = async (e) => {
    e.preventDefault();
    if (noteRequired && form.notes.trim().length < 3) {
      setMsg({ type: 'error', text: 'Enter a brief note explaining the cash difference before closing.' });
      return;
    }
    setBusy(true);
    setMsg({ type: '', text: '' });
    try {
      const res = await apiFetch('/api/admin/day-close', {
        method: 'POST',
        body: {
          openingCash: Number(form.openingCash || 0),
          cashPaidOut: Number(form.cashPaidOut || 0),
          countedCash: Number(form.countedCash || 0),
          notes: form.notes.trim(),
        },
      });
      setMsg({ type: 'ok', text: `Day closed for ${res.dayClose.business_date}. Variance: ${formatMoney(res.dayClose.variance, sym)}.` });
      setForm({ openingCash: '0', cashPaidOut: '0', countedCash: '', notes: '' });
      load();
    } catch (err) {
      setMsg({ type: 'error', text: err.message });
    } finally {
      setBusy(false);
    }
  };

  if (!preview) return <LoadingRows count={4} />;

  return (
    <div className="tf-page-shell mx-auto max-w-7xl space-y-5 p-4 lg:p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-[#635bdb]">Shift control</p>
          <h1 className="mt-1 flex items-center gap-2 text-3xl font-bold tracking-tight text-[#18202f]">
            <ClipboardCheck className="h-6 w-6 text-[#635bdb]" /> Day Close / Z-Report
          </h1>
          <p className="mt-1 text-sm text-[#667085]">
            Business date: <strong>{preview.businessDate}</strong> ({preview.timeZone || 'Asia/Kolkata'})
          </p>
        </div>
        <Link to="/app/billing" className="tf-btn-secondary px-3 py-2 text-xs">
          Review Bills
        </Link>
      </div>

      {/* Clear bill counts separated by status */}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
        <div className="rounded-2xl border border-[#dfe3eb] bg-white p-5 shadow-[0_16px_40px_-32px_rgba(24,32,47,.32)]">
          <p className="text-xs font-medium text-zinc-600">Paid Bills (Today)</p>
          <p className="font-mono-num mt-1 text-2xl font-bold text-zinc-950">{preview.paidCount ?? preview.billCount}</p>
        </div>
        <div className="rounded-2xl border border-[#dfe3eb] bg-white p-5 shadow-[0_16px_40px_-32px_rgba(24,32,47,.32)]">
          <p className="text-xs font-medium text-zinc-600">Open Bills (Total)</p>
          <p className={`font-mono-num mt-1 text-2xl font-bold ${preview.openBillCount > 0 ? 'text-amber-700' : 'text-zinc-950'}`}>
            {preview.openBillCount}
          </p>
        </div>
        <div className="rounded-2xl border border-[#dfe3eb] bg-white p-5 shadow-[0_16px_40px_-32px_rgba(24,32,47,.32)]">
          <p className="text-xs font-medium text-zinc-600">Voided / Refunded</p>
          <p className="font-mono-num mt-1 text-2xl font-bold text-zinc-800">{preview.voidedCount || 0}</p>
          <p className="font-mono-num mt-0.5 text-xs text-zinc-500">{formatMoney(preview.voidedAmount || 0, sym)}</p>
        </div>
        <div className="rounded-2xl border border-[#635bdb]/20 bg-[#635bdb] p-5 text-white shadow-[0_18px_40px_-28px_rgba(99,91,219,.55)]">
          <p className="text-xs font-medium text-zinc-600">Total Collected</p>
          <p className="font-mono-num mt-1 text-2xl font-bold text-zinc-950">{formatMoney(preview.totalSales, sym)}</p>
        </div>
        <div className="rounded-2xl border border-[#dfe3eb] bg-white p-5 shadow-[0_16px_40px_-32px_rgba(24,32,47,.32)]">
          <p className="text-xs font-medium text-zinc-600">Cash Sales</p>
          <p className="font-mono-num mt-1 text-2xl font-bold text-[#166534]">{formatMoney(preview.cashSales, sym)}</p>
        </div>
      </div>

      {/* Stale orders needing staff resolution before close */}
      {preview.staleOrders?.length > 0 && (
        <div className="rounded-xl border border-amber-300 bg-amber-50 p-4 text-xs text-amber-950">
          <div className="flex items-center justify-between gap-2">
            <h2 className="flex items-center gap-1.5 font-semibold">
              <AlertTriangle className="h-4 w-4 text-amber-700" /> {preview.staleOrders.length} stale order ticket(s) open &gt; 4 hours
            </h2>
            <Link to="/app/kitchen" className="font-semibold text-[#d9480f] hover:underline">Open Kitchen</Link>
          </div>
          <div className="mt-2.5 flex flex-wrap gap-2">
            {preview.staleOrders.map((o) => (
              <span key={o.id} className="inline-flex items-center gap-1.5 rounded-md border border-amber-300 bg-white px-2.5 py-1 font-medium">
                <Clock className="h-3 w-3 text-amber-700" />
                {o.order_no} {o.table_code ? `(${o.table_code})` : `(${o.channel})`} · {formatElapsed(o.created_at)}
              </span>
            ))}
          </div>
        </div>
      )}

      {/* Drawer reconciliation form with explicit labels */}
      <form onSubmit={submit} className="tf-card p-5">
        <h2 className="text-sm font-semibold text-zinc-900">Cash Drawer Reconciliation</h2>
        <p className="mt-0.5 text-xs text-zinc-600">Count drawer cash and verify against expected cash before closing the shift.</p>

        <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <div>
            <label htmlFor="dc-opening" className="tf-label">Opening cash ({sym})</label>
            <input
              id="dc-opening"
              type="number"
              min="0"
              step="0.01"
              value={form.openingCash}
              onChange={(e) => setForm({ ...form, openingCash: e.target.value })}
              className="tf-input px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label htmlFor="dc-payout" className="tf-label">Cash paid out ({sym})</label>
            <input
              id="dc-payout"
              type="number"
              min="0"
              step="0.01"
              value={form.cashPaidOut}
              onChange={(e) => setForm({ ...form, cashPaidOut: e.target.value })}
              className="tf-input px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label htmlFor="dc-counted" className="tf-label">Counted cash ({sym}) *</label>
            <input
              id="dc-counted"
              required
              type="number"
              min="0"
              step="0.01"
              placeholder="Enter drawer total"
              value={form.countedCash}
              onChange={(e) => setForm({ ...form, countedCash: e.target.value })}
              className="tf-input px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label htmlFor="dc-note" className="tf-label">Note {noteRequired ? '(required for variance) *' : '(optional)'}</label>
            <input
              id="dc-note"
              required={noteRequired}
              placeholder={noteRequired ? 'Reason for cash difference' : 'Shift handover note'}
              value={form.notes}
              onChange={(e) => setForm({ ...form, notes: e.target.value })}
              className="tf-input px-3 py-2 text-sm"
            />
          </div>
        </div>

        <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[#e5e3dc] bg-[#f5f4f0] px-4 py-3 text-xs">
          <div className="flex flex-wrap items-center gap-6">
            <div>
              <span className="text-zinc-600">Expected cash: </span>
              <span className="font-mono-num font-bold text-zinc-950">{formatMoney(expectedCash, sym)}</span>
            </div>
            <div>
              <span className="text-zinc-600">Difference (variance): </span>
              <span className={`font-mono-num font-bold ${!hasCounted ? 'text-zinc-500' : Math.abs(liveVariance) < 0.01 ? 'text-emerald-700' : 'text-red-700'}`}>
                {hasCounted ? formatMoney(liveVariance, sym) : 'Enter counted cash'}
              </span>
            </div>
          </div>
          <button type="submit" disabled={busy} className="tf-btn-dark px-5 py-2 text-xs disabled:opacity-50">
            {busy ? 'Closing…' : 'Close Day'}
          </button>
        </div>

        {msg.text && (
          <p className={`mt-3 flex items-center gap-1.5 text-xs font-medium ${msg.type === 'error' ? 'text-red-700' : 'text-emerald-800'}`}>
            {msg.type === 'ok' ? <CheckCircle2 className="h-4 w-4" /> : <AlertTriangle className="h-4 w-4" />}
            {msg.text}
          </p>
        )}
      </form>

      {/* Past closes */}
      <div className="tf-card overflow-hidden">
        <div className="border-b border-[#e5e3dc] px-5 py-3.5">
          <h2 className="text-sm font-semibold text-zinc-900">Recent Day Closes</h2>
        </div>
        {history.length === 0 ? (
          <p className="py-8 text-center text-xs text-zinc-500">No day close records saved yet.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-[#e5e3dc] bg-[#f5f4f0] text-xs font-semibold text-zinc-600">
                <tr>
                  <th className="px-4 py-2.5">Date</th>
                  <th className="px-4 py-2.5 text-right">Bills</th>
                  <th className="px-4 py-2.5 text-right">Collected</th>
                  <th className="px-4 py-2.5 text-right">Expected Cash</th>
                  <th className="px-4 py-2.5 text-right">Counted Cash</th>
                  <th className="px-4 py-2.5 text-right">Variance</th>
                  <th className="px-4 py-2.5">Closed By</th>
                  <th className="px-4 py-2.5">Note</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-100">
                {history.map((h) => (
                  <tr key={h.id}>
                    <td className="font-mono-num px-4 py-2.5 font-semibold text-zinc-900">{h.business_date}</td>
                    <td className="font-mono-num px-4 py-2.5 text-right">{h.bill_count}</td>
                    <td className="font-mono-num px-4 py-2.5 text-right font-semibold">{formatMoney(h.total_sales, sym)}</td>
                    <td className="font-mono-num px-4 py-2.5 text-right">{formatMoney(h.expected_cash, sym)}</td>
                    <td className="font-mono-num px-4 py-2.5 text-right">{formatMoney(h.counted_cash, sym)}</td>
                    <td className={`font-mono-num px-4 py-2.5 text-right font-semibold ${Math.abs(h.variance) < 0.01 ? 'text-emerald-700' : 'text-red-700'}`}>
                      {formatMoney(h.variance, sym)}
                    </td>
                    <td className="px-4 py-2.5 text-zinc-700">{h.closed_by}</td>
                    <td className="px-4 py-2.5 text-zinc-600">{h.notes || '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
