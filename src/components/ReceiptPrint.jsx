import React, { useEffect, useState } from 'react';
import { formatMoney, formatDateTime } from '../lib/format.js';
import { generateQrDataUrl, buildPayUrl } from '../lib/qr.js';

export function ReceiptPrintModal({ open, onClose, bill, restaurant }) {
  const [qrUrl, setQrUrl] = useState('');

  useEffect(() => {
    if (!open || !bill) return;
    const text = bill.upi_uri || buildPayUrl(bill.id);
    generateQrDataUrl(text, { width: 180, margin: 1 }).then(setQrUrl).catch(() => {});
  }, [open, bill]);

  if (!open || !bill) return null;
  const sym = restaurant?.currency_symbol || '₹';
  const activeItems = (bill.items || []).filter((i) => i.item_status !== 'voided');

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#0e1712]/60 p-4 backdrop-blur-[2px]" role="dialog" aria-modal="true" aria-label="Receipt Preview" onClick={onClose}>
      <div className="max-h-[92vh] w-full max-w-sm overflow-y-auto rounded-xl border border-[#e4e1d9] bg-white p-6 shadow-2xl" onClick={(e) => e.stopPropagation()}>
        <div className="font-mono-num text-center text-xs text-zinc-800">
          <h2 className="font-sans text-base font-bold tracking-tight text-zinc-950">{restaurant?.name}</h2>
          <p className="mt-0.5 text-[11px] text-zinc-500">{restaurant?.address}</p>
          {restaurant?.phone && <p className="text-[11px] text-zinc-500">{restaurant.phone}</p>}

          <div className="my-3 border-y border-dashed border-zinc-300 py-2 text-left text-[11px]">
            <div className="flex justify-between">
              <span className="text-zinc-500">Invoice</span>
              <span className="font-semibold">{bill.invoice_no}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-zinc-500">Date</span>
              <span>{formatDateTime(bill.closed_at || bill.opened_at)}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-zinc-500">Type</span>
              <span className="capitalize">{String(bill.channel).replace('_', ' ')}{bill.table?.code ? ` · ${bill.table.code}` : ''}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-zinc-500">Guest</span>
              <span>{bill.customer_name || 'Walk-in'}</span>
            </div>
          </div>

          <div className="space-y-1.5 text-left text-[11px]">
            <div className="flex justify-between border-b border-zinc-200 pb-1 font-semibold text-zinc-500">
              <span>ITEM</span>
              <span>AMOUNT</span>
            </div>
            {activeItems.map((it) => {
              const modSum = (it.modifiers || []).reduce((s, m) => s + Number(m.price || 0), 0);
              const line = (Number(it.unit_price) + modSum) * Number(it.quantity);
              return (
                <div key={it.id} className="flex justify-between gap-2">
                  <span>
                    {it.quantity}× {it.name}
                    {(it.modifiers || []).length > 0 && (
                      <span className="block text-[10px] text-zinc-500">+ {it.modifiers.map((m) => m.name).join(', ')}</span>
                    )}
                  </span>
                  <span className="shrink-0">{formatMoney(line, sym)}</span>
                </div>
              );
            })}
          </div>

          <div className="my-3 space-y-1 border-t border-dashed border-zinc-300 pt-2 text-left text-[11px]">
            <div className="flex justify-between">
              <span className="text-zinc-500">Subtotal</span>
              <span>{formatMoney(bill.subtotal, sym)}</span>
            </div>
            {Number(bill.discount_amount) > 0 && (
              <div className="flex justify-between text-emerald-700">
                <span>Discount {bill.discount_label ? `(${bill.discount_label})` : ''}</span>
                <span>-{formatMoney(bill.discount_amount, sym)}</span>
              </div>
            )}
            {restaurant?.split_tax ? (
              <>
                <div className="flex justify-between">
                  <span className="text-zinc-500">CGST ({(Number(restaurant.tax_rate) / 2).toFixed(1)}%)</span>
                  <span>{formatMoney(Number(bill.tax_amount) / 2, sym)}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-zinc-500">SGST ({(Number(restaurant.tax_rate) / 2).toFixed(1)}%)</span>
                  <span>{formatMoney(Number(bill.tax_amount) / 2, sym)}</span>
                </div>
              </>
            ) : (
              <div className="flex justify-between">
                <span className="text-zinc-500">{restaurant?.tax_label || 'Tax'} ({restaurant?.tax_rate}%)</span>
                <span>{formatMoney(bill.tax_amount, sym)}</span>
              </div>
            )}
            {Number(bill.service_charge) > 0 && (
              <div className="flex justify-between">
                <span className="text-zinc-500">Service ({restaurant?.service_charge_rate}%)</span>
                <span>{formatMoney(bill.service_charge, sym)}</span>
              </div>
            )}
            {Number(bill.delivery_fee) > 0 && (
              <div className="flex justify-between">
                <span className="text-zinc-500">Delivery</span>
                <span>{formatMoney(bill.delivery_fee, sym)}</span>
              </div>
            )}
            {Number(bill.tip_amount) > 0 && (
              <div className="flex justify-between">
                <span className="text-zinc-500">Tip</span>
                <span>{formatMoney(bill.tip_amount, sym)}</span>
              </div>
            )}
            <div className="flex justify-between border-t border-zinc-900 pt-1.5 text-sm font-bold">
              <span>TOTAL</span>
              <span>{formatMoney(bill.total_amount, sym)}</span>
            </div>
            <div className="flex justify-between text-[11px] uppercase text-zinc-500">
              <span>Status</span>
              <span>{bill.status} · {String(bill.payment_method || 'unpaid').replace('_', ' ')}</span>
            </div>
          </div>

          {bill.status !== 'paid' && qrUrl && (
            <div className="mt-3 border-t border-dashed border-zinc-300 pt-3">
              <p className="mb-1 text-[10px] font-semibold uppercase text-zinc-500">Scan to pay</p>
              <img src={qrUrl} alt="Pay QR" className="mx-auto h-28 w-28" />
            </div>
          )}

          <p className="mt-3 text-[11px] text-zinc-500">Thank you for your visit.</p>
        </div>

        <div className="no-print mt-5 flex gap-2">
          <button onClick={() => window.print()} className="tf-btn-dark flex-1 py-2 text-xs">
            Print Receipt
          </button>
          <button onClick={onClose} className="tf-btn-secondary px-4 py-2 text-xs">
            Close
          </button>
        </div>
      </div>
    </div>
  );
}
