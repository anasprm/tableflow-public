import React, { useState, useEffect } from 'react';
import { Printer, Download, ExternalLink, QrCode, Smartphone, AlertTriangle, Lock } from 'lucide-react';
import { apiFetch } from '../lib/api.js';
import { useAuth } from '../context/AuthContext.jsx';
import { setPublicQrBaseUrl, generateQrDataUrl, buildMenuUrl, buildDeliveryUrl, downloadDataUrl, isLocalhostUrl } from '../lib/qr.js';
import { planHasFeature } from '../lib/plans.js';
import { Link } from 'react-router-dom';

function QrCard({ title, subtitle, badge, url, filename, accent = '#d9480f', restaurant, onRegenerate, malayalamNote }) {
  const [dataUrl, setDataUrl] = useState('');

  useEffect(() => {
    generateQrDataUrl(url, { width: 320, margin: 2 }).then(setDataUrl).catch(() => {});
  }, [url]);

  return (
    <div className="print-break-inside-avoid tf-card tf-card-interactive relative flex min-w-0 w-full flex-col items-center overflow-hidden p-5 text-center">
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
      <p className="mt-1 w-full break-all font-mono text-[11px] leading-relaxed text-zinc-500" title={url}>{url}</p>
      <div className="no-print mt-3 flex w-full gap-1.5">
        <button
          onClick={() => dataUrl && downloadDataUrl(dataUrl, filename)}
          disabled={!dataUrl}
          title={!dataUrl ? 'Preparing QR code…' : `Download ${title} as PNG`}
          className="tf-btn-secondary flex-1 py-1.5 text-xs disabled:opacity-40"
        >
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
  const { restaurant, updateRestaurant } = useAuth();
  const [tables, setTables] = useState([]);
  const [lanUrls, setLanUrls] = useState([]);
  const [lanIpChanged, setLanIpChanged] = useState(false);
  const [switchingLan, setSwitchingLan] = useState(false);
  const [downloadingAll, setDownloadingAll] = useState(false);
  const [downloadMessage, setDownloadMessage] = useState('');
  const [selectedPrintIds, setSelectedPrintIds] = useState({});

  useEffect(() => {
    apiFetch('/api/admin/tables').then((r) => setTables(r.tables || [])).catch(() => {});
    apiFetch('/api/admin/storage').then((s) => {
      setLanUrls(s.lanUrls || []);
      setLanIpChanged(Boolean(s.lanIpChanged));
    }).catch(() => {});
  }, []);

  const groupedByZone = tables.reduce((acc, t) => {
    const z = t.zone || 'Main Hall';
    acc[z] = acc[z] || [];
    acc[z].push(t);
    return acc;
  }, {});
  const anySelected = Object.values(selectedPrintIds).some(Boolean);

  const applyLanUrl = async (lanUrl) => {
    setSwitchingLan(true);
    try {
      await apiFetch('/api/admin/network/test', { method: 'POST', body: { url: lanUrl } });
      const res = await apiFetch('/api/admin/settings', { method: 'PATCH', body: { public_qr_url: lanUrl } });
      setPublicQrBaseUrl(res.restaurant?.public_qr_url || lanUrl);
      updateRestaurant(res.restaurant);
    } finally {
      setSwitchingLan(false);
    }
  };

  const slug = restaurant?.slug || '';
  const hasDelivery = planHasFeature(restaurant?.plan, 'delivery');
  const hasTableQr = planHasFeature(restaurant?.plan, 'table_qr');
  const menuSampleUrl = buildMenuUrl(slug);
  const usingLocalhost = isLocalhostUrl(menuSampleUrl);
  const counterUpiUri = restaurant?.upi_id
    ? `upi://pay?pa=${encodeURIComponent(restaurant.upi_id)}&pn=${encodeURIComponent(restaurant.upi_name || restaurant.name)}&cu=INR`
    : '';
  const allCardExports = [
    { url: buildMenuUrl(slug), filename: `${slug}-menu-qr.png` },
    ...(hasDelivery ? [{ url: buildDeliveryUrl(slug), filename: `${slug}-delivery-qr.png` }] : []),
    ...(counterUpiUri ? [{ url: counterUpiUri, filename: `${slug}-upi-qr.png` }] : []),
    ...(hasTableQr ? tables.map((table) => ({
      url: buildMenuUrl(slug, table.code, table.qr_token),
      filename: `${slug}-table-${table.code}-qr.png`,
    })) : []),
  ];

  const downloadAllCards = async () => {
    setDownloadingAll(true);
    setDownloadMessage('');
    try {
      const pngs = await Promise.all(allCardExports.map(async ({ url, filename }) => ({
        filename,
        dataUrl: await generateQrDataUrl(url, { width: 320, margin: 2 }),
      })));
      pngs.forEach(({ dataUrl, filename }) => downloadDataUrl(dataUrl, filename));
      setDownloadMessage(`Started ${pngs.length} separate PNG downloads. Check your browser’s downloads and allow multiple downloads if prompted.`);
    } catch (error) {
      setDownloadMessage(`Could not prepare all QR PNGs: ${error.message}`);
    } finally {
      setDownloadingAll(false);
    }
  };

  return (
    <div className="tf-page-shell mx-auto max-w-7xl space-y-6 p-4 lg:p-6">
      <div className="no-print flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-[#635bdb]">Guest access</p>
          <h1 className="mt-1 text-3xl font-bold tracking-tight text-[#18202f]">QR Codes</h1>
          <p className="mt-1 text-sm text-[#667085]">Create, test, and print table and payment QR codes.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button onClick={downloadAllCards} disabled={downloadingAll} className="tf-btn-secondary px-3.5 py-2 text-xs disabled:opacity-60">
            <Download className="h-3.5 w-3.5" /> {downloadingAll ? 'Preparing PNGs…' : 'Download All PNGs'}
          </button>
          <button onClick={() => window.print()} className="tf-btn-dark px-3.5 py-2 text-xs">
            <Printer className="h-3.5 w-3.5" /> Print All Cards
          </button>
        </div>
      </div>
      {downloadMessage && <p role="status" className="no-print text-xs font-medium text-[#344054]">{downloadMessage}</p>}

      {lanIpChanged && lanUrls[0] && (
        <div className="no-print flex flex-wrap items-center justify-between gap-3 rounded-xl border border-red-300 bg-red-50 px-4 py-3 text-xs text-red-950">
          <div className="flex items-start gap-2.5">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-red-700" />
            <div>
              <p className="font-semibold">Computer&apos;s Wi-Fi IP address changed</p>
              <p className="mt-0.5 text-red-900">
                Printed QR cards using the old IP will not open. Update to <strong>{lanUrls[0]}</strong> and reserve it in your router (DHCP reservation).
              </p>
            </div>
          </div>
          <button onClick={() => applyLanUrl(lanUrls[0])} disabled={switchingLan} className="tf-btn-primary shrink-0 px-3 py-1.5 text-xs">
            Update to {lanUrls[0]}
          </button>
        </div>
      )}

      {usingLocalhost && (
        <div className="no-print flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-xs text-amber-950">
          <div className="flex items-start gap-2.5">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
            <div>
              <p className="font-semibold">These QR codes point to localhost</p>
              <p className="mt-0.5 text-amber-900">
                You can print and download them, but other devices cannot open <code className="rounded bg-amber-100 px-1">{menuSampleUrl}</code>.
                Use a LAN address for shop Wi-Fi or a public HTTPS address for guests and online delivery.
              </p>
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            {lanUrls.map((url) => (
              <button key={url} onClick={() => applyLanUrl(url)} disabled={switchingLan} className="tf-btn-primary shrink-0 px-3 py-1.5 text-xs">
                {switchingLan ? 'Testing…' : `Use ${url}`}
              </button>
            ))}
            <Link to="/app/settings" className="tf-btn-secondary shrink-0 px-3 py-1.5 text-xs">
              Open Settings
            </Link>
          </div>
        </div>
      )}
      {restaurant?.public_qr_url && (
        <p className="text-xs text-zinc-600">Chosen QR address: <strong>{restaurant.public_qr_url}</strong>. Test from phone: open this address on your phone, then scan a table QR.</p>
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
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-xs font-semibold uppercase tracking-wide text-zinc-600">Table QR Cards ({tables.length})</h2>
          {anySelected && (
            <button onClick={() => setSelectedPrintIds({})} className="no-print text-xs font-medium text-[#d9480f] hover:underline">
              Clear print selection
            </button>
          )}
        </div>
        {hasTableQr ? (
          <div className="space-y-6">
            {Object.entries(groupedByZone).map(([zone, zoneTables]) => (
              <div key={zone}>
                <h3 className="mb-2.5 text-xs font-semibold text-zinc-800">{zone} ({zoneTables.length})</h3>
                <div className="grid gap-4 sm:grid-cols-2 md:grid-cols-3 xl:grid-cols-4">
                  {zoneTables.map((t) => {
                    const checked = Boolean(selectedPrintIds[t.id]);
                    const hideOnPrint = anySelected && !checked;
                    return (
                      <div key={t.id} className={`relative min-w-0 ${hideOnPrint ? 'print:hidden' : ''}`}>
                        <label className="no-print absolute right-3 top-3 z-10 flex cursor-pointer items-center gap-1 rounded-md border border-[#e5e3dc] bg-white/95 px-1.5 py-1 text-xs font-medium text-zinc-700">
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => setSelectedPrintIds((p) => ({ ...p, [t.id]: !p[t.id] }))}
                            className="accent-[#d9480f]"
                          />
                          Print
                        </label>
                        <QrCard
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
                      </div>
                    );
                  })}
                </div>
              </div>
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
    </div>
  );
}
