import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { Search, QrCode, Printer, Ban } from 'lucide-react';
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

  const [bills, setBills] = useState([]);
  const [status, setStatus] = useState('all');
  const [channel, setChannel] = useState('all');
  const [q, setQ] = useState('');
  const [qrBill, setQrBill] = useState(null);
  const [receiptBill, setReceiptBill] = useState(null);

  const load = useCallback(async () => {
    const params = new URLSearchParams({ status, channel, q });
    const res = await apiFetch(`/api/admin/bills?${params.toString()}`);
    setBills(res.bills || []);
  }, [status, channel, q]);

  useEffect(() => {
    load();
    return subscribe((evt) => {
      if (['bill_updated', 'bill_paid', 'order_created'].includes(evt.type)) load();
    });
  }, [load, subscribe]);

  const stats = useMemo(() => {
    const paidBills = bills.filter((b) => b.status === 'paid');
    const openBills = bills.filter((b) => b.status === 'open' || b.status === 'pending_payment');
    const paidSum = paidBills.reduce((s, b) => s + Number(b.total_amount || 0), 0);
    const openSum = openBills.reduce((s, b) => s + Number(b.balance_due || 0), 0);
    return {
      total: bills.length,
      paidSum,
      openSum,
      openCount: openBills.length,
      avg: paidBills.length > 0 ? paidSum / paidBills.length : 0,
    };
  }, [bills]);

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

  const voidBill = async (id) => {
    if (!window.confirm('Void or refund this invoice?')) return;
    await apiFetch(`/api/admin/bills/${id}/void`, { method: 'POST' });
    load();
  };

  return (
    <div className="mx-auto max-w-7xl space-y-5 p-4 lg:p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-zinc-950">Bills &amp; Invoices</h1>
          <p className="text-xs text-zinc-500">Search, collect via QR, reprint, or void invoices</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-zinc-400" />
            <input
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Search invoice, guest, table…"
              className="tf-input w-56 py-1.5 pl-8 pr-3 text-xs"
            />
          </div>
          <select value={status} onChange={(e) => setStatus(e.target.value)} className="tf-input w-auto px-3 py-1.5 text-xs font-medium">
            <option value="all">All Status</option>
            <option value="unpaid">Unpaid / Open</option>
            <option value="paid">Paid</option>
            <option value="voided">Voided</option>
            <option value="refunded">Refunded</option>
          </select>
          <select value={channel} onChange={(e) => setChannel(e.target.value)} className="tf-input w-auto px-3 py-1.5 text-xs font-medium">
            <option value="all">All Channels</option>
            <option value="dine_in">Dine-In</option>
            <option value="delivery">Delivery</option>
            <option value="pickup">Pickup</option>
          </select>
        </div>
      </div>

      {/* Summary Strip */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <div className="tf-card px-4 py-3">
          <p className="text-[11px] text-zinc-500">Showing Bills</p>
          <p className="font-mono-num mt-0.5 text-lg font-bold text-zinc-950">{stats.total}</p>
        </div>
        <div className="tf-card px-4 py-3">
          <p className="text-[11px] text-zinc-500">Collected (Paid)</p>
          <p className="font-mono-num mt-0.5 text-lg font-bold text-emerald-700">{formatMoney(stats.paidSum, sym)}</p>
        </div>
        <div className="tf-card px-4 py-3">
          <p className="text-[11px] text-zinc-500">Open Balance ({stats.openCount})</p>
          <p className="font-mono-num mt-0.5 text-lg font-bold text-[#b84323]">{formatMoney(stats.openSum, sym)}</p>
        </div>
        <div className="tf-card px-4 py-3">
          <p className="text-[11px] text-zinc-500">Avg Paid Bill</p>
          <p className="font-mono-num mt-0.5 text-lg font-bold text-zinc-900">{formatMoney(stats.avg, sym)}</p>
        </div>
      </div>

      <div className="tf-card overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-zinc-200 bg-[#faf9f6] text-[11px] font-medium uppercase tracking-wide text-zinc-400">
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
                <tr key={b.id} className="transition hover:bg-[#faf9f6]">
                  <td className="font-mono-num whitespace-nowrap px-4 py-3 font-semibold text-zinc-900">{b.invoice_no}</td>
                  <td className="whitespace-nowrap px-4 py-3 text-zinc-500">{formatDateTime(b.closed_at || b.opened_at)}</td>
                  <td className="px-4 py-3"><ChannelBadge channel={b.channel} /></td>
                  <td className="px-4 py-3 font-medium text-zinc-700">
                    {b.table_code ? `${b.table_code} · ` : ''}{b.customer_name}
                  </td>
                  <td className="px-4 py-3 text-[11px] font-medium uppercase text-zinc-500">
                    {String(b.payment_method || 'unpaid').replace('_', ' ')}
                  </td>
                  <td className="px-4 py-3"><StatusPill status={b.status} /></td>
                  <td className="font-mono-num px-4 py-3 text-right font-semibold text-zinc-950">
                    {formatMoney(b.total_amount, sym)}
                  </td>
                  <td className="px-4 py-3 text-right">
                    <div className="inline-flex items-center gap-1">
                      {b.status !== 'paid' && b.status !== 'voided' && b.status !== 'refunded' && (
                        <button
                          onClick={() => openFullBill(b.id, 'qr')}
                          title="Generate Payment QR"
                          className="rounded-md border border-[#eed3ca] bg-[#fbf3f0] p-1.5 text-[#b84323] hover:bg-[#f5dfd8]"
                        >
                          <QrCode className="h-3.5 w-3.5" />
                        </button>
                      )}
                      <button
                        onClick={() => openFullBill(b.id, 'receipt')}
                        title="Print Receipt"
                        className="rounded-md border border-[#e4e1d9] bg-white p-1.5 text-zinc-600 hover:bg-zinc-50"
                      >
                        <Printer className="h-3.5 w-3.5" />
                      </button>
                      {b.status !== 'voided' && b.status !== 'refunded' && (
                        <button
                          onClick={() => voidBill(b.id)}
                          title="Void / Refund"
                          className="rounded-md border border-transparent p-1.5 text-zinc-400 hover:border-red-200 hover:bg-red-50 hover:text-red-600"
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
      </div>

      <QRModal open={!!qrBill} onClose={() => setQrBill(null)} mode="payment" restaurant={restaurant} bill={qrBill} onMarkPaid={markPaid} />
      <ReceiptPrintModal open={!!receiptBill} onClose={() => setReceiptBill(null)} bill={receiptBill} restaurant={restaurant} />
    </div>
  );
}
