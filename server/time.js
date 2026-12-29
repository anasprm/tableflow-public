export const DEFAULT_TIMEZONE = 'Asia/Kolkata';

export function parseUtcDate(value) {
  if (!value) return null;
  if (value instanceof Date) return isNaN(value.getTime()) ? null : value;
  const s = String(value).trim();
  const hasZone = /[zZ]|[+-]\d{2}:?\d{2}$/.test(s);
  const iso = s.includes('T') ? (hasZone ? s : `${s}Z`) : `${s.replace(' ', 'T')}Z`;
  const d = new Date(iso);
  return isNaN(d.getTime()) ? null : d;
}

export function getDatePartsInTz(dateInput = new Date(), timeZone = DEFAULT_TIMEZONE) {
  const d = parseUtcDate(dateInput) || new Date();
  let tz = timeZone || DEFAULT_TIMEZONE;
  try {
    new Intl.DateTimeFormat('en-CA', { timeZone: tz });
  } catch {
    tz = DEFAULT_TIMEZONE;
  }
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: tz,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  }).formatToParts(d);

  const map = {};
  for (const p of parts) {
    if (p.type !== 'literal') map[p.type] = p.value;
  }
  const hour = map.hour === '24' ? '00' : map.hour;
  return {
    year: Number(map.year),
    month: Number(map.month),
    day: Number(map.day),
    hour: Number(hour),
    minute: Number(map.minute),
    second: Number(map.second),
    dateKey: `${map.year}-${map.month}-${map.day}`,
    monthKey: `${map.year}-${map.month}`,
    timeKey: `${hour}:${map.minute}`,
  };
}

export function getBusinessDate(dateInput = new Date(), timeZone = DEFAULT_TIMEZONE) {
  return getDatePartsInTz(dateInput, timeZone).dateKey;
}

export function getBusinessMonth(dateInput = new Date(), timeZone = DEFAULT_TIMEZONE) {
  return getDatePartsInTz(dateInput, timeZone).monthKey;
}

export function getHourInTz(dateInput, timeZone = DEFAULT_TIMEZONE) {
  const d = parseUtcDate(dateInput);
  if (!d) return 0;
  return getDatePartsInTz(d, timeZone).hour;
}

/**
 * Returns an array of YYYY-MM-DD strings covering the last `days` calendar days
 * ending on `endDateKey` (in the given timezone).
 */
export function lastNDates(days = 7, timeZone = DEFAULT_TIMEZONE, now = new Date()) {
  const todayKey = getBusinessDate(now, timeZone);
  const [y, m, d] = todayKey.split('-').map(Number);
  const out = [];
  for (let i = days - 1; i >= 0; i--) {
    const dt = new Date(Date.UTC(y, m - 1, d - i, 12, 0, 0));
    out.push(dt.toISOString().slice(0, 10));
  }
  return out;
}

/**
 * Converts a YYYY-MM-DD business date in IST (+05:30) or arbitrary timezone
 * to UTC SQLite datetime bounds `[startSql, endSql]` inclusive/exclusive.
 * Uses exact offset lookup via Intl so DST/non-IST timezones stay accurate.
 */
export function tzDayBoundsUtcSql(dateKey, timeZone = DEFAULT_TIMEZONE) {
  const [y, m, d] = String(dateKey).split('-').map(Number);
  const startUtc = localWallTimeToUtc(y, m, d, 0, 0, 0, timeZone);
  const nextUtc = localWallTimeToUtc(y, m, d + 1, 0, 0, 0, timeZone);
  return {
    startSql: toSqliteUtc(startUtc),
    endSql: toSqliteUtc(nextUtc),
    startIso: startUtc.toISOString(),
    endIso: nextUtc.toISOString(),
  };
}

export function tzMonthBoundsUtcSql(monthKey, timeZone = DEFAULT_TIMEZONE) {
  const [y, m] = String(monthKey).split('-').map(Number);
  const startUtc = localWallTimeToUtc(y, m, 1, 0, 0, 0, timeZone);
  const nextUtc = localWallTimeToUtc(y, m + 1, 1, 0, 0, 0, timeZone);
  return {
    startSql: toSqliteUtc(startUtc),
    endSql: toSqliteUtc(nextUtc),
  };
}

export function localWallTimeToUtc(year, month, day, hour = 0, minute = 0, second = 0, timeZone = DEFAULT_TIMEZONE) {
  const guess = new Date(Date.UTC(year, month - 1, day, hour, minute, second));
  const tzParts = getDatePartsInTz(guess, timeZone);
  const asIfUtc = Date.UTC(tzParts.year, tzParts.month - 1, tzParts.day, tzParts.hour, tzParts.minute, tzParts.second);
  const offsetMs = asIfUtc - guess.getTime();
  return new Date(guess.getTime() - offsetMs);
}

export function toSqliteUtc(dateInput = new Date()) {
  const d = parseUtcDate(dateInput) || new Date();
  return d.toISOString().replace('T', ' ').slice(0, 19);
}

/**
 * Checks whether a restaurant is currently open based on structured HH:MM open/close times.
 * Supports overnight spans like 18:00 -> 02:00.
 */
export function isWithinOpeningHours(openTime, closeTime, now = new Date(), timeZone = DEFAULT_TIMEZONE) {
  if (!openTime || !closeTime || !/^\d{2}:\d{2}$/.test(openTime) || !/^\d{2}:\d{2}$/.test(closeTime)) {
    return { open: true, openTime: openTime || '11:30', closeTime: closeTime || '23:00' };
  }
  const toMin = (hhmm) => {
    const [h, m] = hhmm.split(':').map(Number);
    return h * 60 + m;
  };
  const parts = getDatePartsInTz(now, timeZone);
  const cur = parts.hour * 60 + parts.minute;
  const open = toMin(openTime);
  const close = toMin(closeTime);
  if (open === close) return { open: true, openTime, closeTime, currentTime: parts.timeKey };
  const isOpen = open < close ? cur >= open && cur < close : cur >= open || cur < close;
  return { open: isOpen, openTime, closeTime, currentTime: parts.timeKey };
}
