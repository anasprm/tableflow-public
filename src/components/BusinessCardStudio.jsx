import React, { useState, useEffect } from 'react';
import { Download, Printer, CreditCard, AlertTriangle } from 'lucide-react';
import { generateQrDataUrl, buildMenuUrl, buildDeliveryUrl, downloadDataUrl, isLocalhostUrl } from '../lib/qr.js';

const THEMES = [
  { id: 'dark', label: 'Charcoal', bg: '#171a1c', text: '#ffffff', muted: '#b0b7be', accent: '#d9480f', qrBg: '#ffffff', border: '#2d3236' },
  { id: 'light', label: 'Alabaster', bg: '#ffffff', text: '#141618', muted: '#5c646c', accent: '#d9480f', qrBg: '#f5f4f0', border: '#e5e3dc' },
  { id: 'split', label: 'Split', bg: '#171a1c', text: '#ffffff', muted: '#c7cdd2', accent: '#d9480f', qrBg: '#ffffff', border: '#171a1c' },
];

function wrapText(ctx, text, x, y, maxWidth, lineHeight, maxLines = 2) {
  const words = String(text || '').split(/\s+/);
  let line = '';
  let lines = 0;
  for (let i = 0; i < words.length; i++) {
    const test = line ? `${line} ${words[i]}` : words[i];
    if (ctx.measureText(test).width > maxWidth && line) {
      ctx.fillText(line, x, y + lines * lineHeight);
      lines += 1;
      line = words[i];
      if (lines >= maxLines - 1) break;
    } else {
      line = test;
    }
  }
  if (line && lines < maxLines) {
    ctx.fillText(line, x, y + lines * lineHeight);
  }
}

export default function BusinessCardStudio({ restaurant, hasDelivery }) {
  const slug = restaurant?.slug || '';
  const [target, setTarget] = useState(hasDelivery ? 'delivery' : 'menu');
  const [themeId, setThemeId] = useState('dark');
  const [showMalayalam, setShowMalayalam] = useState(false);
  const [tagline, setTagline] = useState(restaurant?.tagline || restaurant?.cuisine || '');
  const [phone, setPhone] = useState(restaurant?.phone || '');
  const [address, setAddress] = useState(restaurant?.address || '');
  const [hours, setHours] = useState(restaurant?.open_hours || '');
  const [ctaText, setCtaText] = useState(hasDelivery ? 'Scan to order online' : 'Scan to view menu');
  const [qrDataUrl, setQrDataUrl] = useState('');

  const theme = THEMES.find((t) => t.id === themeId) || THEMES[0];
  const qrUrl = target === 'delivery' && hasDelivery ? buildDeliveryUrl(slug) : buildMenuUrl(slug);
  const usingLocalhost = isLocalhostUrl(qrUrl);
  const initials = (restaurant?.name || 'TF')
    .split(/\s+/)
    .slice(0, 2)
    .map((w) => w[0])
    .join('')
    .toUpperCase();

  useEffect(() => {
    setCtaText(target === 'delivery' ? 'Scan to order online' : 'Scan to view menu');
  }, [target]);

  useEffect(() => {
    generateQrDataUrl(qrUrl, {
      width: 480,
      margin: 1,
      dark: '#141618',
      light: '#ffffff',
    })
      .then(setQrDataUrl)
      .catch(() => {});
  }, [qrUrl]);

  // Render crisp 300 DPI (1050 x 600 px = 3.5" x 2") PNG for printing
  const exportCardPng = async (side) => {
    const W = 1050;
    const H = 600;
    const canvas = document.createElement('canvas');
    canvas.width = W;
    canvas.height = H;
    const ctx = canvas.getContext('2d');

    if (side === 'front') {
      if (themeId === 'split') {
        ctx.fillStyle = '#171a1c';
        ctx.fillRect(0, 0, W * 0.62, H);
        ctx.fillStyle = '#faf9f7';
        ctx.fillRect(W * 0.62, 0, W * 0.38, H);
        ctx.fillStyle = theme.accent;
        ctx.fillRect(0, 0, 18, H);
      } else {
        ctx.fillStyle = theme.bg;
        ctx.fillRect(0, 0, W, H);
        ctx.fillStyle = theme.accent;
        ctx.fillRect(0, 0, W, 16);
      }

      // Monogram badge
      ctx.fillStyle = theme.accent;
      ctx.fillRect(72, 76, 86, 86);
      ctx.fillStyle = '#ffffff';
      ctx.font = 'bold 34px "IBM Plex Sans", "Segoe UI", sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(initials, 115, 119);

      // Restaurant name & tagline
      ctx.textAlign = 'left';
      ctx.textBaseline = 'alphabetic';
      ctx.fillStyle = theme.text;
      ctx.font = 'bold 48px "IBM Plex Sans", "Segoe UI", sans-serif';
      ctx.fillText(restaurant?.name || 'Restaurant', 72, 236);

      ctx.fillStyle = theme.muted;
      ctx.font = '24px "IBM Plex Sans", "Segoe UI", sans-serif';
      wrapText(ctx, tagline, 72, 278, themeId === 'split' ? 500 : 760, 34, 2);

      // Contact footer
      ctx.fillStyle = theme.muted;
      ctx.font = '22px "IBM Plex Sans", "Segoe UI", sans-serif';
      if (phone) ctx.fillText(phone, 72, 468);
      if (address) wrapText(ctx, address, 72, 504, themeId === 'split' ? 520 : 860, 30, 2);
      if (hours && themeId !== 'split') {
        ctx.textAlign = 'right';
        ctx.fillText(hours, W - 72, 468);
      }

      // QR on split front right side
      if (themeId === 'split' && qrDataUrl) {
        const img = new Image();
        img.src = qrDataUrl;
        await new Promise((r) => { img.onload = r; });
        const box = 246;
        const qx = W * 0.62 + (W * 0.38 - box) / 2;
        const qy = (H - box) / 2 - 22;
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(qx - 16, qy - 16, box + 32, box + 32);
        ctx.strokeStyle = '#e5e3dc';
        ctx.lineWidth = 3;
        ctx.strokeRect(qx - 16, qy - 16, box + 32, box + 32);
        ctx.drawImage(img, qx, qy, box, box);
        ctx.textAlign = 'center';
        ctx.fillStyle = '#141618';
        ctx.font = 'bold 21px "IBM Plex Sans", "Segoe UI", sans-serif';
        ctx.fillText(ctaText, W * 0.81, qy + box + 56);
      }
    } else {
      // Back side: centered crisp QR
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, W, H);
      ctx.fillStyle = '#171a1c';
      ctx.fillRect(0, 0, W, 16);
      ctx.fillStyle = theme.accent;
      ctx.fillRect(0, H - 14, W, 14);

      if (qrDataUrl) {
        const img = new Image();
        img.src = qrDataUrl;
        await new Promise((r) => { img.onload = r; });
        const size = 300;
        const qx = 96;
        const qy = (H - size) / 2;
        ctx.fillStyle = '#f5f4f0';
        ctx.fillRect(qx - 18, qy - 18, size + 36, size + 36);
        ctx.drawImage(img, qx, qy, size, size);
      }

      ctx.textAlign = 'left';
      ctx.fillStyle = '#d9480f';
      ctx.font = 'bold 24px "IBM Plex Sans", "Segoe UI", sans-serif';
      ctx.fillText(target === 'delivery' ? 'ONLINE ORDERING' : 'DIGITAL MENU', 468, 200);

      ctx.fillStyle = '#141618';
      ctx.font = 'bold 42px "IBM Plex Sans", "Segoe UI", sans-serif';
      ctx.fillText(ctaText, 468, 260);

      if (showMalayalam) {
        ctx.fillStyle = '#495057';
        ctx.font = '24px "Noto Sans Malayalam", "Nirmala UI", sans-serif';
        ctx.fillText(
          target === 'delivery' ? 'ഓർഡർ ചെയ്യാൻ സ്കാൻ ചെയ്യുക' : 'മെനു കാണാൻ സ്കാൻ ചെയ്യുക',
          468,
          306
        );
      }

      ctx.fillStyle = '#5c646c';
      ctx.font = '22px "IBM Plex Sans", "Segoe UI", sans-serif';
      ctx.fillText(restaurant?.name || '', 468, 376);
      if (phone) ctx.fillText(phone, 468, 412);
      ctx.fillStyle = '#636b73';
      ctx.font = '18px "IBM Plex Mono", monospace';
      ctx.fillText(qrUrl.replace(/^https?:\/\//, '').slice(0, 42), 468, 468);
    }

    downloadDataUrl(canvas.toDataURL('image/png'), `${slug || 'restaurant'}-business-card-${side}.png`);
  };

  return (
    <div className="space-y-5">
      <div className="no-print tf-card p-5">
        <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[#eceae4] pb-4">
          <div>
            <h2 className="flex items-center gap-2 text-base font-bold text-[#141618]">
              <CreditCard className="h-4 w-4 text-[#d9480f]" /> Business Card QR Template
            </h2>
            <p className="mt-0.5 text-xs text-[#5c646c]">
              Standard 3.5&quot; × 2&quot; print size (1050×600 px at 300 DPI). Links to general menu or online ordering — never a table.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => exportCardPng('front')}
              disabled={usingLocalhost && themeId === 'split'}
              className="tf-btn-secondary px-3 py-2 text-xs disabled:opacity-45"
            >
              <Download className="h-3.5 w-3.5" /> Front PNG
            </button>
            <button
              type="button"
              onClick={() => exportCardPng('back')}
              disabled={usingLocalhost}
              className="tf-btn-secondary px-3 py-2 text-xs disabled:opacity-45"
            >
              <Download className="h-3.5 w-3.5" /> Back PNG
            </button>
            <button
              type="button"
              onClick={() => window.print()}
              disabled={usingLocalhost}
              className="tf-btn-dark px-3.5 py-2 text-xs disabled:opacity-45"
            >
              <Printer className="h-3.5 w-3.5" /> Print Sheet (8-up)
            </button>
          </div>
        </div>

        {usingLocalhost && (
          <div className="mt-4 flex items-start gap-2 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2.5 text-xs text-amber-950">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
            <p>
              This card QR currently points to <strong>localhost</strong>. Set your public domain or LAN IP in <strong>Settings</strong> before downloading or printing cards for customers.
            </p>
          </div>
        )}

        {/* Controls */}
        <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div>
            <label className="tf-label">QR Destination</label>
            <select value={target} onChange={(e) => setTarget(e.target.value)} className="tf-input px-3 py-2 text-xs">
              <option value="menu">Digital Menu (Browse-only)</option>
              {hasDelivery && <option value="delivery">Online Order (Delivery / Pickup)</option>}
            </select>
          </div>
          <div>
            <label className="tf-label">Card Style</label>
            <div className="grid grid-cols-3 gap-1 rounded-lg border border-[#e5e3dc] bg-[#f5f4f0] p-0.5">
              {THEMES.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setThemeId(t.id)}
                  className={`rounded-md py-1.5 text-xs font-medium transition ${
                    themeId === t.id ? 'bg-white text-[#141618] shadow-xs' : 'text-[#5c646c]'
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </div>
          </div>
          <div>
            <label className="tf-label">CTA Heading</label>
            <input value={ctaText} onChange={(e) => setCtaText(e.target.value)} className="tf-input px-3 py-2 text-xs" />
          </div>
          <div>
            <label className="tf-label">Phone</label>
            <input value={phone} onChange={(e) => setPhone(e.target.value)} className="tf-input px-3 py-2 text-xs" />
          </div>
          <div className="sm:col-span-2">
            <label className="tf-label">Tagline</label>
            <input value={tagline} onChange={(e) => setTagline(e.target.value)} className="tf-input px-3 py-2 text-xs" />
          </div>
          <div>
            <label className="tf-label">Address</label>
            <input value={address} onChange={(e) => setAddress(e.target.value)} className="tf-input px-3 py-2 text-xs" />
          </div>
          <div className="flex items-end pb-2">
            <label className="flex cursor-pointer items-center gap-2 text-xs font-medium text-[#495057]">
              <input type="checkbox" checked={showMalayalam} onChange={(e) => setShowMalayalam(e.target.checked)} className="accent-[#d9480f]" />
              Include Malayalam line
            </label>
          </div>
        </div>

        {/* Live Front & Back Preview */}
        <div className="mt-6 grid gap-5 lg:grid-cols-2">
          <div>
            <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-[#5c646c]">Front Preview (3.5&quot; × 2&quot;)</p>
            <div
              className="relative flex aspect-[7/4] w-full overflow-hidden rounded-xl border shadow-md"
              style={{ borderColor: theme.border, backgroundColor: theme.bg, color: theme.text }}
            >
              {themeId === 'split' ? (
                <>
                  <div className="flex w-[62%] flex-col justify-between border-l-[6px] border-[#d9480f] p-5 sm:p-6">
                    <div>
                      <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-[#d9480f] text-xs font-bold text-white">
                        {initials}
                      </div>
                      <h3 className="mt-3 text-lg font-bold leading-tight sm:text-xl">{restaurant?.name}</h3>
                      <p className="mt-1 line-clamp-2 text-xs text-[#c7cdd2]">{tagline}</p>
                    </div>
                    <div className="space-y-0.5 text-xs text-[#c7cdd2]">
                      {phone && <p className="font-mono-num">{phone}</p>}
                      {address && <p className="line-clamp-1">{address}</p>}
                    </div>
                  </div>
                  <div className="flex w-[38%] flex-col items-center justify-center bg-[#faf9f7] p-3 text-center">
                    <div className="rounded-lg border border-[#e5e3dc] bg-white p-1.5">
                      {qrDataUrl && <img src={qrDataUrl} alt="Business card QR" className="h-24 w-24 sm:h-28 sm:w-28" />}
                    </div>
                    <p className="mt-2 text-xs font-bold leading-tight text-[#141618]">{ctaText}</p>
                  </div>
                </>
              ) : (
                <div className="flex h-full w-full flex-col justify-between border-t-[6px] border-[#d9480f] p-5 sm:p-6">
                  <div>
                    <div className="flex h-11 w-11 items-center justify-center rounded-lg bg-[#d9480f] text-sm font-bold text-white">
                      {initials}
                    </div>
                    <h3 className="mt-3 text-xl font-bold leading-tight sm:text-2xl">{restaurant?.name}</h3>
                    <p className="mt-1 max-w-sm text-xs" style={{ color: theme.muted }}>{tagline}</p>
                  </div>
                  <div className="flex flex-wrap items-end justify-between gap-2 text-xs" style={{ color: theme.muted }}>
                    <div className="space-y-0.5">
                      {phone && <p className="font-mono-num font-medium" style={{ color: theme.text }}>{phone}</p>}
                      {address && <p className="line-clamp-1">{address}</p>}
                    </div>
                    {hours && <p>{hours}</p>}
                  </div>
                </div>
              )}
            </div>
          </div>

          <div>
            <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-[#5c646c]">Back Preview (QR Side)</p>
            <div className="relative flex aspect-[7/4] w-full items-center gap-5 overflow-hidden rounded-xl border border-[#e5e3dc] border-b-[6px] border-b-[#d9480f] border-t-[6px] border-t-[#171a1c] bg-white p-5 shadow-md sm:p-6">
              <div className="shrink-0 rounded-xl border border-[#e5e3dc] bg-[#f5f4f0] p-2">
                {qrDataUrl && <img src={qrDataUrl} alt="Business card back QR" className="h-28 w-28 sm:h-32 sm:w-32" />}
              </div>
              <div className="min-w-0 flex-1">
                <p className="text-xs font-bold uppercase tracking-wide text-[#d9480f]">
                  {target === 'delivery' ? 'Online Ordering' : 'Digital Menu'}
                </p>
                <h3 className="mt-1 text-base font-bold leading-snug text-[#141618] sm:text-lg">{ctaText}</h3>
                {showMalayalam && (
                  <p className="mt-1 text-xs text-[#495057]">
                    {target === 'delivery' ? 'ഓർഡർ ചെയ്യാൻ സ്കാൻ ചെയ്യുക' : 'മെനു കാണാൻ സ്കാൻ ചെയ്യുക'}
                  </p>
                )}
                <p className="mt-2.5 text-xs font-medium text-[#495057]">{restaurant?.name}</p>
                {phone && <p className="font-mono-num text-xs text-[#5c646c]">{phone}</p>}
                <p className="mt-1.5 truncate font-mono text-xs text-[#636b73]" title={qrUrl}>
                  {qrUrl.replace(/^https?:\/\//, '')}
                </p>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Print-only 8-up A4 Business Card Sheet (3.5in x 2in with cut borders) */}
      <div className="print-only">
        <div className="grid grid-cols-2 gap-[0.15in] p-[0.3in]">
          {Array.from({ length: 8 }).map((_, idx) => (
            <div
              key={idx}
              style={{ width: '3.5in', height: '2in' }}
              className="print-break-inside-avoid flex items-center gap-3 overflow-hidden border border-dashed border-zinc-400 border-b-[4px] border-b-[#d9480f] border-t-[4px] border-t-[#171a1c] bg-white p-3"
            >
              <div className="shrink-0 bg-[#f5f4f0] p-1">
                {qrDataUrl && <img src={qrDataUrl} alt="QR" style={{ width: '1.15in', height: '1.15in' }} />}
              </div>
              <div className="min-w-0 flex-1 text-left">
                <p className="text-[8pt] font-bold uppercase text-[#d9480f]">
                  {target === 'delivery' ? 'Order Online' : 'Digital Menu'}
                </p>
                <p className="mt-0.5 text-[11pt] font-bold leading-tight text-[#141618]">{restaurant?.name}</p>
                <p className="mt-1 text-[8.5pt] font-semibold text-[#141618]">{ctaText}</p>
                {showMalayalam && (
                  <p className="text-[7.5pt] text-[#495057]">
                    {target === 'delivery' ? 'ഓർഡർ ചെയ്യാൻ സ്കാൻ ചെയ്യുക' : 'മെനു കാണാൻ സ്കാൻ ചെയ്യുക'}
                  </p>
                )}
                {phone && <p className="mt-1.5 font-mono text-[8pt] text-[#495057]">{phone}</p>}
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
