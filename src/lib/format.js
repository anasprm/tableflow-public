export function formatMoney(amount, symbol = '₹') {
  const num = Number(amount || 0);
  const abs = Math.abs(num);
  const locale = symbol === '₹' ? 'en-IN' : 'en-US';
  const formatted = abs.toLocaleString(locale, {
    minimumFractionDigits: abs % 1 === 0 ? 0 : 2,
    maximumFractionDigits: 2,
  });
  return `${num < 0 ? '-' : ''}${symbol}${formatted}`;
}

export function formatMoneyCompact(amount, symbol = '₹') {
  const num = Number(amount || 0);
  if (symbol === '₹') {
    if (num >= 100000) return `${symbol}${(num / 100000).toFixed(2)}L`;
    if (num >= 1000) return `${symbol}${(num / 1000).toFixed(1)}k`;
  } else {
    if (num >= 1000000) return `${symbol}${(num / 1000000).toFixed(1)}M`;
    if (num >= 1000) return `${symbol}${(num / 1000).toFixed(1)}k`;
  }
  return formatMoney(num, symbol);
}

export function parseSqlDate(str) {
  if (!str) return null;
  const s = String(str).trim();
  const hasZone = /[zZ]|[+-]\d{2}:?\d{2}$/.test(s);
  const iso = s.includes('T') ? (hasZone ? s : `${s}Z`) : `${s.replace(' ', 'T')}Z`;
  const d = new Date(iso);
  return isNaN(d.getTime()) ? null : d;
}

export function elapsedMinutes(sqlDateStr) {
  const d = parseSqlDate(sqlDateStr);
  if (!d) return 0;
  return Math.max(0, Math.floor((Date.now() - d.getTime()) / 60000));
}

export function formatElapsed(sqlDateStr) {
  const m = elapsedMinutes(sqlDateStr);
  if (m < 1) return 'Just now';
  if (m < 60) return `${m}m`;
  const h = Math.floor(m / 60);
  if (h < 24) {
    const rem = m % 60;
    return rem > 0 ? `${h}h ${rem}m` : `${h}h`;
  }
  const d = Math.floor(h / 24);
  if (d >= 7) return formatDateTime(sqlDateStr);
  const remH = h % 24;
  return remH > 0 ? `${d}d ${remH}h` : `${d}d`;
}

export function formatDateTime(sqlDateStr) {
  const d = parseSqlDate(sqlDateStr);
  if (!d) return '';
  const day = String(d.getDate()).padStart(2, '0');
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const year = d.getFullYear();
  const hour = String(d.getHours()).padStart(2, '0');
  const minute = String(d.getMinutes()).padStart(2, '0');
  return `${day}/${month}/${year}, ${hour}:${minute}`;
}

export function formatTime(sqlDateStr) {
  const d = parseSqlDate(sqlDateStr);
  if (!d) return '';
  return d.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' });
}

export function formatMonthLabel(ym) {
  if (!ym || !ym.includes('-')) return ym;
  const [y, m] = ym.split('-').map(Number);
  const d = new Date(y, m - 1, 1);
  return d.toLocaleDateString('en-IN', { month: 'short', year: 'numeric' });
}

export function currentMonthKey() {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
}

export function downloadCsv(csvText, filename) {
  const blob = new Blob([csvText], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
}
