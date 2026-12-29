import React, { useState, useEffect } from 'react';
import { Printer, Download, ExternalLink, QrCode, Smartphone, AlertTriangle, Lock, CreditCard } from 'lucide-react';
import BusinessCardStudio from '../components/BusinessCardStudio.jsx';
import { apiFetch } from '../lib/api.js';
import { useAuth } from '../context/AuthContext.jsx';
import { generateQrDataUrl, buildMenuUrl, buildDeliveryUrl, downloadDataUrl, isLocalhostUrl } from '../lib/qr.js';
import { planHasFeature } from '../lib/plans.js';
import { Link } from 'react-router-dom';

function QrCard({ title, subtitle, badge, url, filename, accent = '#d9480f', restaurant, onRegenerate, malayalamNote }) {
  const [dataUrl, setDataUrl] = useState('');

  useEffect(() => {
    generateQrDataUrl(url, { width: 320, margin: 2 }).then(setDataUrl).catch(() => {});
  }, [url]);

  return (
    <div className="print-break-inside-avoid tf-card tf-card-interactive relative flex flex-col items-center overflow-hidden p-5 text-center">
      <span aria-hidden="true" className="absolute inset-x-0 top-0 h-1.5" style={{ backgroundColor: accent }} />
      <p className="mt-1 text-xs font-semibold text-zinc-700">{restaurant?.name}</p>
      <span className="mt-1.5 rounded-md px-2.5 py-0.5 text-xs font-semibold uppercase tracking-wide text-white" style={{ backgroundColor: accent }}>
        {badge}
      </span>
      <h3 className="font-mono-num mt-2 text-lg font-bold tracking-tight text-zinc-950">{title}</h3>
      <p className="text-xs text-[#5c646c]">{subtitle}</p>
      <div className="tf-inset-box my-3.5 p-3 shadow-inner">
        {dataUrl ? <img src={dataUrl} alt={title} className="h-36 w-36 rounded-md bg-white p-1" /> : <div className="flex h-36 w-36 items-center justify-center text-xs text-zinc-500">QR…</div>}
      </div>
      <p className="text-xs font-medium text-zinc-700">Scan to open</p>
      {malayalamNote && <p className="mt-0.5 text-xs text-zinc-600">{malayalamNote}</p>}
      <p className="mt-1 max-w-full truncate font-mono text-xs text-zinc-500" title={url}>{url}</p>
      <div className="no-print mt-3 flex w-full gap-1.5">
        <button onClick={() => dataUrl && downloadDataUrl(dataUrl, filename)} className="tf-btn-secondary flex-1 py-1.5 text-xs">
          <Download className="h-3 w-3" /> PNG
        </button>
        {url.startsWith('http') && (
          <a href={url} target="_blank" rel="noreferrer" className="tf-btn-dark flex-1 py-1.5 text-xs">
            <ExternalLink className="h-3 w-3" /> Open
          </a>
        )}
      </div>
      {onRegenerate && (
        <button onClick={onRegenerate} className="no-print mt-2 text-xs font-medium text-[#d9480f] hover:underline">
          Regenerate QR token
        </button>
      )}
    </div>
  );
}

export default function QRStudio() {
  const { restaurant } = useAuth();
  const [tables, setTables] = useState([]);
  const [tab, setTab] = useState('cards');

  useEffect(() => {
    apiFetch('/api/admin/tables').then((r) => setTables(r.tables || [])).catch(() => {});
  }, []);

  const slug = restaurant?.slug || '';
  const hasDelivery = planHasFeature(restaurant?.plan, 'delivery');
  const hasTableQr = planHasFeature(restaurant?.plan, 'table_qr');
  const menuSampleUrl = buildMenuUrl(slug);
  const usingLocalhost = isLocalhostUrl(menuSampleUrl);
  const counterUpiUri = restaurant?.upi_id
    ? `upi://pay?pa=${encodeURIComponent(restaurant.upi_id)}&pn=${encodeURIComponent(restaurant.upi_name || restaurant.name)}&cu=INR`
    : '';

  return (
    <div className="mx-auto max-w-7xl space-y-6 p-4 lg:p-6">
      <div className="no-print flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-zinc-950">QR Codes</h1>
          <p className="text-xs text-zinc-600">Download or print table menu QRs, online delivery QR, and counter UPI QR</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex rounded-lg border border-[#e5e3dc] bg-[#efede8] p-0.5">
            <button
              type="button"
              onClick={() => setTab('qr')}
              className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition ${tab === 'qr' ? 'bg-white text-[#141618] shadow-xs' : 'text-[#5c646c]'}`}
            >
              <QrCode className="h-3.5 w-3.5" /> Table &amp; Counter QRs
            </button>
            <button
              type="button"
              onClick={() => setTab('cards')}
              className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition ${tab === 'cards' ? 'bg-white text-[#141618] shadow-xs' : 'text-[#5c646c]'}`}
            >
              <CreditCard className="h-3.5 w-3.5" /> Business Card Template
            </button>
          </div>
          {tab === 'qr' && (
            <button
              onClick={() => window.print()}
              disabled={usingLocalhost}
              title={usingLocalhost ? 'Set your LAN IP or Public QR URL in Settings before printing' : undefined}
              className="tf-btn-dark px-3.5 py-2 text-xs disabled:opacity-45"
            >
              <Printer className="h-3.5 w-3.5" /> Print All Cards
            </button>
          )}
        </div>
      </div>

      {tab === 'cards' ? (
        <BusinessCardStudio restaurant={restaurant} hasDelivery={hasDelivery} />
      ) : (
      <>

      {usingLocalhost && (
        <div className="no-print flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-xs text-amber-950">
          <div className="flex items-start gap-2.5">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
            <div>
              <p className="font-semibold">QR codes currently point to localhost</p>
              <p className="mt-0.5 text-amber-900">
                Guests&apos; phones cannot open <code className="rounded bg-amber-100 px-1">{menuSampleUrl}</code>. Set your shop LAN address or Public Online QR URL in Settings before printing.
              </p>
            </div>
          </div>
          <Link to="/app/settings" className="tf-btn-secondary shrink-0 px-3 py-1.5 text-xs">
            Open Settings
          </Link>
        </div>
      )}

      <div>
        <h2 className="mb-3 flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-zinc-500">
          <QrCode className="h-3.5 w-3.5" /> Storefront &amp; Counter
        </h2>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <QrCard restaurant={restaurant} badge="Digital Menu" title="General Menu QR" subtitle="Browse-only menu" url={buildMenuUrl(slug)} filename={`${slug}-menu-qr.png`} accent="#d9480f" />
          {hasDelivery ? (
            <QrCard restaurant={restaurant} badge="Delivery" title="Online Order QR" subtitle="Flyers, boxes & social" url={buildDeliveryUrl(slug)} filename={`${slug}-delivery-qr.png`} accent="#171a1c" />
          ) : (
            <div className="tf-card flex flex-col items-center justify-center p-6 text-center text-xs text-zinc-500">
              <Lock className="mb-2 h-6 w-6 text-zinc-300" />
              <p className="font-semibold text-zinc-700">Online Delivery QR</p>
              <p className="mt-0.5">Included in Full Suite package</p>
            </div>
          )}
          {counterUpiUri ? (
            <QrCard restaurant={restaurant} badge="Counter Pay" title="UPI Quick-Pay" subtitle={restaurant.upi_id} url={counterUpiUri} filename={`${slug}-upi-qr.png`} accent="#166534" />
          ) : (
            <div className="tf-card flex flex-col items-center justify-center p-6 text-center text-xs text-zinc-500">
              <Smartphone className="mb-2 h-7 w-7 text-zinc-300" /> Add your UPI ID in Settings for a counter payment QR.
            </div>
          )}
        </div>
      </div>

      <div>
        <h2 className="mb-3 text-xs font-semibold uppercase tracking-wide text-zinc-500">Table QR Cards ({tables.length})</h2>
        {hasTableQr ? (
          <div className="grid gap-4 sm:grid-cols-2 md:grid-cols-3 xl:grid-cols-4">
            {tables.map((t) => (
              <QrCard
                key={t.id}
                restaurant={restaurant}
                badge={t.zone}
                title={`Table ${t.code}`}
                subtitle={t.name}
                malayalamNote="മെനു കാണാനും ഓർഡർ ചെയ്യാനും സ്കാൻ ചെയ്യുക"
                url={buildMenuUrl(slug, t.code, t.qr_token)}
                filename={`${slug}-table-${t.code}-qr.png`}
                accent="#171a1c"
                onRegenerate={async () => {
                  const res = await apiFetch(`/api/admin/tables/${t.id}/regenerate-qr`, { method: 'POST' });
                  setTables((prev) => prev.map((x) => (x.id === t.id ? res.table : x)));
                }}
              />
            ))}
          </div>
        ) : (
          <div className="tf-card flex flex-col items-center justify-center p-8 text-center text-xs text-zinc-500">
            <Lock className="mb-2 h-6 w-6 text-zinc-300" />
            <p className="font-semibold text-zinc-800">Per-table QR ordering cards</p>
            <p className="mt-1">Requires the <strong>Table Orders</strong> or <strong>Full Suite</strong> package for per-table QR ordering cards.</p>
          </div>
        )}
      </div>
      </>
      )}
    </div>
  );
}
