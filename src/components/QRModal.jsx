import React, { useEffect, useState } from 'react';
import { X, Copy, Check, Download, ExternalLink, QrCode, Smartphone, CreditCard, Printer, AlertTriangle } from 'lucide-react';
import { generateQrDataUrl, downloadDataUrl, buildPayUrl, buildMenuUrl, isLocalhostUrl } from '../lib/qr.js';
import { formatMoney } from '../lib/format.js';

export default function QRModal({ open, onClose, mode = 'payment', restaurant, bill, table, onMarkPaid }) {
  const [qrTab, setQrTab] = useState(restaurant?.upi_id ? 'upi' : 'hosted');
  const [dataUrl, setDataUrl] = useState('');
  const [copied, setCopied] = useState(false);
  const [splitCount, setSplitCount] = useState(1);
  const [utrRef, setUtrRef] = useState('');

  useEffect(() => {
    if (!open) return;
    setSplitCount(1);
    if (mode === 'payment') {
      setQrTab(restaurant?.upi_id ? 'upi' : 'hosted');
    }
  }, [open, mode, restaurant?.upi_id]);

  const balanceDue = bill ? Math.max(0, Number(bill.total_amount) - Number(bill.paid_amount)) : 0;
  const amountToCharge = bill ? (splitCount > 1 ? Math.ceil((balanceDue / splitCount) * 100) / 100 : balanceDue) : 0;

  const upiString = (() => {
    if (!restaurant?.upi_id || !bill) return '';
    const params = new URLSearchParams({
      pa: restaurant.upi_id.trim(),
      pn: restaurant.upi_name || restaurant.name,
      tn: `Bill ${bill.invoice_no}${splitCount > 1 ? ` (1/${splitCount})` : ''}`,
      cu: 'INR',
      am: amountToCharge.toFixed(2),
    });
    return `upi://pay?${params.toString()}`;
  })();

  const targetValue =
    mode === 'menu'
      ? buildMenuUrl(restaurant?.slug || '', table?.code || null, table?.qr_token || null)
      : qrTab === 'upi' && upiString
        ? upiString
        : buildPayUrl(bill?.id);
  const isLocalQr = targetValue.startsWith('http') && isLocalhostUrl(targetValue);

  useEffect(() => {
    if (!open || !targetValue) return;
    let cancelled = false;
    generateQrDataUrl(targetValue, { width: 380, margin: 2 }).then((url) => {
      if (!cancelled) setDataUrl(url);
    });
    return () => {
      cancelled = true;
    };
  }, [open, targetValue]);

  if (!open) return null;

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(targetValue);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {}
  };

  const handleDownload = () => {
    if (!dataUrl) return;
    const filename =
      mode === 'menu'
        ? `${restaurant?.slug || 'menu'}-${table?.code || 'digital-menu'}-qr.png`
        : `${bill?.invoice_no || 'payment'}-qr.png`;
    downloadDataUrl(dataUrl, filename);
  };

  return (
    <div className="tf-animate-fade fixed inset-0 z-50 flex items-end justify-center bg-[#0e1712]/60 backdrop-blur-[2px] sm:items-center sm:p-4" role="dialog" aria-modal="true" aria-label={mode === 'menu' ? 'Menu QR Code' : 'Payment QR Code'} onClick={onClose}>
      <div
        className="tf-animate-sheet-sm-modal safe-bottom w-full max-w-md overflow-hidden rounded-t-2xl border border-[#e4e1d9] bg-white shadow-2xl sm:rounded-xl sm:pb-0"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between border-b border-[#efede7] px-5 py-4">
          <div>
            <div className="flex items-center gap-2">
              <QrCode className="h-4 w-4 text-[#b84323]" />
              <h3 className="text-sm font-semibold tracking-tight text-[#141715]">
                {mode === 'menu'
                  ? table
                    ? `Table ${table.code} Menu QR`
                    : 'Digital Menu QR'
                  : `Payment QR · ${bill?.invoice_no || ''}`}
              </h3>
            </div>
            <p className="mt-0.5 text-xs text-zinc-500">
              {mode === 'menu'
                ? 'Scan to browse the menu and send orders to the kitchen.'
                : bill?.table?.code
                  ? `Table ${bill.table.code} · ${bill.customer_name || 'Guest'}`
                  : `${bill?.customer_name || 'Guest'} · ${String(bill?.channel || '').replace('_', ' ')}`}
            </p>
          </div>
          <button onClick={onClose} className="rounded-lg p-1 text-zinc-400 hover:bg-zinc-100 hover:text-zinc-700">
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="p-5">
          {mode === 'payment' && (
            <>
              <div className="mb-4 flex items-center justify-between rounded-lg border border-[#e5e2dc] bg-[#f7f6f3] px-4 py-3">
                <div>
                  <p className="text-[11px] font-medium text-zinc-500">
                    {splitCount > 1 ? `Per guest (1/${splitCount})` : 'Amount due'}
                  </p>
                  <p className="font-mono-num text-2xl font-semibold text-zinc-950">
                    {formatMoney(amountToCharge, restaurant?.currency_symbol)}
                  </p>
                </div>
                <div className="text-right">
                  <p className="text-[11px] text-zinc-500">Split</p>
                  <div className="mt-1 flex items-center gap-1">
                    {[1, 2, 3, 4].map((n) => (
                      <button
                        key={n}
                        onClick={() => setSplitCount(n)}
                        className={`h-7 rounded-md px-2 text-[11px] font-semibold transition ${
                          splitCount === n
                            ? 'bg-zinc-900 text-white'
                            : 'border border-zinc-200 bg-white text-zinc-600 hover:bg-zinc-50'
                        }`}
                      >
                        {n === 1 ? 'Full' : n}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              {restaurant?.upi_id && (
                <div className="mb-4 grid grid-cols-2 gap-1 rounded-lg border border-[#e5e2dc] bg-[#f1efea] p-1">
                  <button
                    onClick={() => setQrTab('upi')}
                    className={`flex items-center justify-center gap-1.5 rounded-md py-1.5 text-xs font-medium transition ${
                      qrTab === 'upi' ? 'bg-white text-zinc-900 shadow-xs' : 'text-zinc-500 hover:text-zinc-700'
                    }`}
                  >
                    <Smartphone className="h-3.5 w-3.5" /> UPI QR
                  </button>
                  <button
                    onClick={() => setQrTab('hosted')}
                    className={`flex items-center justify-center gap-1.5 rounded-md py-1.5 text-xs font-medium transition ${
                      qrTab === 'hosted' ? 'bg-white text-zinc-900 shadow-xs' : 'text-zinc-500 hover:text-zinc-700'
                    }`}
                  >
                    <CreditCard className="h-3.5 w-3.5" /> Pay Link
                  </button>
                </div>
              )}
            </>
          )}

          <div className="mx-auto flex max-w-[260px] flex-col items-center rounded-xl border border-[#e5e2dc] bg-white p-4 text-center">
            {dataUrl ? (
              <img src={dataUrl} alt="QR Code" className="h-52 w-52" />
            ) : (
              <div className="flex h-52 w-52 items-center justify-center rounded-lg bg-zinc-50 text-xs text-zinc-400">
                Generating…
              </div>
            )}
            <p className="mt-2.5 text-xs font-semibold text-zinc-900">{restaurant?.name}</p>
            <p className="mt-0.5 text-[11px] text-zinc-500">
              {mode === 'menu'
                ? table
                  ? `${table.name} (${table.code})`
                  : 'Digital Menu'
                : qrTab === 'upi' && restaurant?.upi_id
                  ? restaurant.upi_id
                  : 'Itemized bill & online pay'}
            </p>
          </div>

          {isLocalQr && (
            <div className="mt-3 flex items-start gap-2 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2.5 text-xs text-amber-950">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
              <p>
                This QR encodes <strong>localhost</strong>, which guests&apos; phones cannot open. Set your LAN IP or Public QR URL in <strong>Settings</strong> before printing.
              </p>
            </div>
          )}

          <div className="mt-4 grid grid-cols-3 gap-2">
            <button onClick={handleCopy} className="tf-btn-secondary py-2 text-xs">
              {copied ? <Check className="h-3.5 w-3.5 text-emerald-700" /> : <Copy className="h-3.5 w-3.5" />}
              {copied ? 'Copied' : 'Copy'}
            </button>
            <button onClick={handleDownload} className="tf-btn-secondary py-2 text-xs">
              <Download className="h-3.5 w-3.5" /> PNG
            </button>
            {mode === 'menu' || qrTab === 'hosted' ? (
              <a
                href={mode === 'menu' ? targetValue : buildPayUrl(bill?.id)}
                target="_blank"
                rel="noreferrer"
                className="tf-btn-secondary py-2 text-xs"
              >
                <ExternalLink className="h-3.5 w-3.5" /> Open
              </a>
            ) : (
              <button onClick={() => window.print()} className="tf-btn-secondary py-2 text-xs">
                <Printer className="h-3.5 w-3.5" /> Print
              </button>
            )}
          </div>

          {mode === 'payment' && onMarkPaid && bill && bill.status !== 'paid' && (
            <div className="mt-3 space-y-2">
              {qrTab === 'upi' && (
                <>
                  <p className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-950">
                    <strong>Awaiting confirmation:</strong> Verify payment in your UPI / bank app before confirming receipt.
                  </p>
                  <input
                    value={utrRef}
                    onChange={(e) => setUtrRef(e.target.value)}
                    placeholder="UTR / transaction ref (optional)"
                    className="tf-input font-mono-num px-3 py-1.5 text-xs"
                  />
                </>
              )}
              <button
                onClick={() => onMarkPaid(amountToCharge, qrTab === 'upi' ? 'upi_qr' : 'online', utrRef.trim())}
                className="w-full rounded-lg bg-[#166534] px-4 py-2.5 text-xs font-semibold text-white transition hover:bg-[#14532d]"
              >
                Confirm {formatMoney(amountToCharge, restaurant?.currency_symbol)} received ({qrTab === 'upi' ? 'UPI' : 'Online'})
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
