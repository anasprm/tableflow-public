import QRCode from 'qrcode';

const QR_BASE_KEY = 'tableflow_public_qr_url';

export async function generateQrDataUrl(text, options = {}) {
  return QRCode.toDataURL(text, {
    width: options.width || 360,
    margin: options.margin ?? 2,
    errorCorrectionLevel: 'M',
    color: {
      dark: options.dark || '#171a1c',
      light: options.light || '#ffffff',
    },
  });
}

export function setPublicQrBaseUrl(url) {
  const clean = String(url || '').trim().replace(/\/+$/, '');
  try {
    if (clean) localStorage.setItem(QR_BASE_KEY, clean);
    else localStorage.removeItem(QR_BASE_KEY);
  } catch {}
}

export function getAppBaseUrl() {
  try {
    const saved = localStorage.getItem(QR_BASE_KEY);
    if (saved && /^https?:\/\//i.test(saved)) return saved;
  } catch {}
  return window.location.origin;
}

export function isLocalhostUrl(url) {
  if (!url || !/^https?:\/\//i.test(url)) return false;
  try {
    const u = new URL(url);
    return u.hostname === 'localhost' || u.hostname === '127.0.0.1' || u.hostname === '::1';
  } catch {
    return false;
  }
}

export function buildMenuUrl(slug, tableCode = null, qrToken = null) {
  const base = `${getAppBaseUrl()}/menu/${slug}`;
  if (!tableCode) return base;
  const params = new URLSearchParams({ table: tableCode });
  if (qrToken) params.set('t', qrToken);
  return `${base}?${params.toString()}`;
}

export function buildDeliveryUrl(slug) {
  return `${getAppBaseUrl()}/order/${slug}`;
}

export function buildPayUrl(paymentToken) {
  return `${getAppBaseUrl()}/pay/${paymentToken}`;
}

export function downloadDataUrl(dataUrl, filename) {
  const a = document.createElement('a');
  a.href = dataUrl;
  a.download = filename;
  a.click();
}
