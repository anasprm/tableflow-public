import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { db, dbPath } from './db.js';
import { hasPlanFeature } from './plans.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
let embeddedLicencePublicKey = '';
try {
  embeddedLicencePublicKey = fs.readFileSync(path.join(__dirname, 'licence-public-key.pem'), 'utf8').trim();
} catch {}

function loadOrCreateSecret() {
  if (process.env.JWT_SECRET && process.env.JWT_SECRET.length >= 16) {
    return process.env.JWT_SECRET;
  }
  const secretFile = path.join(path.dirname(dbPath), '.jwt_secret');
  try {
    if (fs.existsSync(secretFile)) {
      const existing = fs.readFileSync(secretFile, 'utf8').trim();
      if (existing.length >= 32) return existing;
    }
    const generated = crypto.randomBytes(48).toString('hex');
    fs.mkdirSync(path.dirname(secretFile), { recursive: true });
    fs.writeFileSync(secretFile, generated, { mode: 0o600 });
    return generated;
  } catch {
    return crypto.randomBytes(48).toString('hex');
  }
}

const SECRET = loadOrCreateSecret();

export function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(String(password), salt, 64).toString('hex');
  return `${salt}:${hash}`;
}

export function hashRecoveryCode(code) {
  return crypto.createHash('sha256').update(String(code || '').trim().toUpperCase()).digest('hex');
}

function base32Encode(buffer) {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  let bits = '';
  for (const byte of buffer) bits += byte.toString(2).padStart(8, '0');
  let out = '';
  for (let i = 0; i + 5 <= bits.length; i += 5) out += alphabet[parseInt(bits.slice(i, i + 5), 2)];
  if (bits.length % 5) out += alphabet[parseInt(bits.slice(bits.length - (bits.length % 5)).padEnd(5, '0'), 2)];
  return out;
}

function base32Decode(input) {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  const clean = String(input || '').toUpperCase().replace(/[^A-Z2-7]/g, '');
  let bits = '';
  for (const char of clean) bits += alphabet.indexOf(char).toString(2).padStart(5, '0');
  const bytes = [];
  for (let i = 0; i + 8 <= bits.length; i += 8) bytes.push(parseInt(bits.slice(i, i + 8), 2));
  return Buffer.from(bytes);
}

export function generateTotpSecret() {
  return base32Encode(crypto.randomBytes(20));
}

export function totpUri(secret, accountName) {
  return `otpauth://totp/HostMesh:${encodeURIComponent(accountName)}?secret=${secret}&issuer=HostMesh&digits=6&period=30`;
}

function totpCode(secret, timeStep) {
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(timeStep));
  const digest = crypto.createHmac('sha1', base32Decode(secret)).update(counter).digest();
  const offset = digest[digest.length - 1] & 0xf;
  const binary = (digest.readUInt32BE(offset) & 0x7fffffff) % 1000000;
  return String(binary).padStart(6, '0');
}

export function verifyTotp(secret, code) {
  if (!secret || !code) return false;
  const clean = String(code).replace(/\s/g, '');
  const step = Math.floor(Date.now() / 30000);
  for (const delta of [-1, 0, 1]) {
    if (clean === totpCode(secret, step + delta)) return true;
  }
  return false;
}

export function encryptTotpSecret(secret) {
  const key = crypto.createHash('sha256').update(SECRET).digest();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(String(secret), 'utf8'), cipher.final()]);
  return `${iv.toString('base64url')}:${cipher.getAuthTag().toString('base64url')}:${encrypted.toString('base64url')}`;
}

export function decryptTotpSecret(encrypted) {
  try {
    const [ivPart, tagPart, dataPart] = String(encrypted || '').split(':');
    if (!ivPart || !tagPart || !dataPart) return '';
    const key = crypto.createHash('sha256').update(SECRET).digest();
    const decipher = crypto.createDecipheriv('aes-256-gcm', key, Buffer.from(ivPart, 'base64url'));
    decipher.setAuthTag(Buffer.from(tagPart, 'base64url'));
    return Buffer.concat([decipher.update(Buffer.from(dataPart, 'base64url')), decipher.final()]).toString('utf8');
  } catch {
    return '';
  }
}

export function generateRecoveryCodes(count = 6) {
  return Array.from({ length: count }, () => {
    const raw = crypto.randomBytes(5).toString('hex').toUpperCase();
    return `${raw.slice(0, 5)}-${raw.slice(5)}`;
  });
}

export function verifyPassword(password, stored) {
  if (!stored || !stored.includes(':')) return false;
  const [salt, keyHex] = stored.split(':');
  const derived = crypto.scryptSync(String(password), salt, 64);
  const keyBuf = Buffer.from(keyHex, 'hex');
  if (derived.length !== keyBuf.length) return false;
  return crypto.timingSafeEqual(derived, keyBuf);
}

export function hashPin(pin) {
  return hashPassword(String(pin || '').trim());
}

export function verifyPin(pin, stored) {
  const clean = String(pin || '').trim();
  if (!clean || !stored) return false;
  if (String(stored).includes(':')) {
    return verifyPassword(clean, stored);
  }
  const a = Buffer.from(clean);
  const b = Buffer.from(String(stored));
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

function base64url(input) {
  return Buffer.from(input).toString('base64url');
}

export function signToken(payload, expiresInSeconds = 60 * 60 * 24 * 7) {
  const header = base64url(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const body = base64url(
    JSON.stringify({
      ...payload,
      exp: Math.floor(Date.now() / 1000) + expiresInSeconds,
    })
  );
  const sig = crypto.createHmac('sha256', SECRET).update(`${header}.${body}`).digest('base64url');
  return `${header}.${body}.${sig}`;
}

export function getCookie(req, name) {
  const raw = String(req?.headers?.cookie || '');
  for (const part of raw.split(';')) {
    const index = part.indexOf('=');
    if (index < 0) continue;
    const key = part.slice(0, index).trim();
    if (key === name) return decodeURIComponent(part.slice(index + 1).trim());
  }
  return '';
}

export function setAuthCookie(res, token) {
  const secure = process.env.NODE_ENV === 'production' ? '; Secure' : '';
  res.setHeader('Set-Cookie', `tableflow_auth=${encodeURIComponent(token)}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${60 * 60 * 24 * 7}${secure}`);
}

export function clearAuthCookie(res) {
  const secure = process.env.NODE_ENV === 'production' ? '; Secure' : '';
  res.setHeader('Set-Cookie', `tableflow_auth=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0${secure}`);
}

export function createAuthSession(userId, restaurantId, expiresInSeconds = 60 * 60 * 24 * 7) {
  const sessionId = crypto.randomBytes(24).toString('base64url');
  const expiresAt = new Date(Date.now() + expiresInSeconds * 1000).toISOString();
  db.prepare(`
    INSERT INTO auth_sessions (session_id, user_id, restaurant_id, expires_at)
    VALUES (?, ?, ?, ?)
  `).run(sessionId, userId, restaurantId, expiresAt);
  return { sessionId, expiresAt };
}

export function isAuthSessionActive(sessionId) {
  if (!sessionId) return false;
  const row = db.prepare(`
    SELECT session_id FROM auth_sessions
    WHERE session_id = ? AND revoked_at IS NULL AND expires_at > datetime('now')
  `).get(sessionId);
  return Boolean(row);
}

export function revokeAuthSession(sessionId) {
  if (!sessionId) return;
  db.prepare("UPDATE auth_sessions SET revoked_at = datetime('now') WHERE session_id = ?").run(sessionId);
}

export function verifyToken(token) {
  if (!token) return null;
  const parts = String(token).split('.');
  if (parts.length !== 3) return null;
  const [header, body, sig] = parts;
  const expected = crypto.createHmac('sha256', SECRET).update(`${header}.${body}`).digest('base64url');
  if (sig.length !== expected.length) return null;
  if (!crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected))) return null;
  try {
    const decoded = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'));
    if (decoded.exp && decoded.exp < Math.floor(Date.now() / 1000)) return null;
    return decoded;
  } catch {
    return null;
  }
}

export function sanitizeUser(user) {
  if (!user) return null;
  const { password_hash, pin, ...safe } = user;
  return { ...safe, hasPin: Boolean(pin) };
}

export function sanitizeRestaurant(restaurant) {
  if (!restaurant) return null;
  const safe = { ...restaurant };
  delete safe.cloud_sync_secret;
  delete safe.cloud_backup_secret;
  return safe;
}

export function requireAuth(req, res, next) {
  const authHeader = req.headers.authorization || '';
  const queryToken = req.query.token;
  const cookieToken = getCookie(req, 'tableflow_auth');
  const rawToken = authHeader.startsWith('Bearer ') ? authHeader.slice(7) : queryToken || cookieToken || '';
  const payload = verifyToken(rawToken);
  if (!payload) {
    return res.status(401).json({ error: 'Authentication required' });
  }
  if (payload.sessionId && !isAuthSessionActive(payload.sessionId)) {
    return res.status(401).json({ error: 'Session expired or revoked' });
  }
  const user = db.prepare('SELECT * FROM users WHERE id = ? AND active = 1').get(payload.userId);
  if (!user) {
    return res.status(401).json({ error: 'User not found or inactive' });
  }
  const restaurant = db.prepare('SELECT * FROM restaurants WHERE id = ?').get(user.restaurant_id);
  if (!restaurant) {
    return res.status(401).json({ error: 'Restaurant workspace not found' });
  }
  req.user = sanitizeUser(user);
  req.restaurant = restaurant;
  next();
}

export function requireRole(...allowedRoles) {
  return (req, res, next) => {
    if (!req.user) {
      return res.status(401).json({ error: 'Authentication required' });
    }
    if (!allowedRoles.includes(req.user.role)) {
      return res.status(403).json({
        error: `This action requires ${allowedRoles.join(' or ')} permission.`,
      });
    }
    next();
  };
}

export function requirePlanFeature(feature) {
  return (req, res, next) => {
    if (!req.restaurant) {
      return res.status(401).json({ error: 'Authentication required' });
    }
    const expired = getSubscriptionStatus(req.restaurant).state === 'expired';
    const paidDataExport = req.method === 'GET' && req.path === '/analytics/revenue/export';
    if ((expired && !paidDataExport) || !hasPlanFeature(req.restaurant.plan, feature)) {
      return res.status(403).json({
        error: expired
          ? 'Your subscription has expired. Activate a current licence to restore restaurant operations.'
          : 'This feature is not included in your current package.',
        feature,
        plan: req.restaurant.plan,
        ...(expired ? { subscriptionExpired: true } : {}),
      });
    }
    next();
  };
}

const SUBSCRIPTION_RECOVERY_ROUTES = new Set([
  'GET /settings',
  'PATCH /settings',
  'GET /storage',
  'POST /backup',
  'POST /backup/verify',
  'POST /cloud-backup',
  'POST /cloud-backup/restore',
  'POST /plan/activate',
  'GET /menu/export',
  'GET /analytics/revenue/export',
]);

export function requireActiveSubscription(req, res, next) {
  if (!req.restaurant) {
    return res.status(401).json({ error: 'Authentication required' });
  }
  if (getSubscriptionStatus(req.restaurant).state !== 'expired') return next();

  const route = `${req.method.toUpperCase()} ${req.path}`;
  if (SUBSCRIPTION_RECOVERY_ROUTES.has(route)) return next();
  return res.status(402).json({
    error: 'Your subscription has expired. Restaurant operations are locked; renew in Settings.',
    code: 'SUBSCRIPTION_EXPIRED',
    subscriptionExpired: true,
  });
}

// Lightweight in-memory rate limiter for public and auth routes
export function rateLimit({ windowMs = 60000, max = 30, message = 'Too many requests. Please wait a moment.' } = {}) {
  const buckets = new Map();
  return (req, res, next) => {
    const key = req.ip || req.socket?.remoteAddress || 'unknown';
    const now = Date.now();
    const entry = buckets.get(key);
    if (!entry || now > entry.resetAt) {
      buckets.set(key, { count: 1, resetAt: now + windowMs });
      return next();
    }
    entry.count += 1;
    if (entry.count > max) {
      res.setHeader('Retry-After', String(Math.ceil((entry.resetAt - now) / 1000)));
      return res.status(429).json({ error: message });
    }
    next();
  };
}

// In-memory PIN brute-force lockout: 5 failed attempts -> 15 minute lockout
const pinFailures = new Map();
const MAX_PIN_FAILURES = 5;
const PIN_LOCKOUT_MS = 15 * 60 * 1000;

export function getPinLockoutRemainingSec(key) {
  const rec = pinFailures.get(key);
  if (!rec) return 0;
  if (rec.lockedUntil && Date.now() < rec.lockedUntil) {
    return Math.ceil((rec.lockedUntil - Date.now()) / 1000);
  }
  if (rec.lockedUntil && Date.now() >= rec.lockedUntil) {
    pinFailures.delete(key);
  }
  return 0;
}

export function recordPinFailure(key) {
  const rec = pinFailures.get(key) || { count: 0, lockedUntil: 0 };
  rec.count += 1;
  if (rec.count >= MAX_PIN_FAILURES) {
    rec.lockedUntil = Date.now() + PIN_LOCKOUT_MS;
  }
  pinFailures.set(key, rec);
  return rec;
}

export function clearPinFailures(key) {
  pinFailures.delete(key);
}

// Verify an owner/manager PIN for sensitive overrides (voids, large discounts, role elevation)
export function verifyManagerPin(restaurantId, pin, lockKey = null) {
  if (!pin) return null;
  const k = lockKey || `mgr:${restaurantId}`;
  if (getPinLockoutRemainingSec(k) > 0) return null;
  const managers = db
    .prepare("SELECT * FROM users WHERE restaurant_id = ? AND role IN ('owner', 'manager') AND active = 1")
    .all(restaurantId);
  for (const m of managers) {
    if (verifyPin(pin, m.pin)) {
      clearPinFailures(k);
      return m;
    }
  }
  recordPinFailure(k);
  return null;
}

// Generate a deterministic offline-verifiable annual licence key (HMAC-SHA256)
// Format: TF-<PLAN>-<EXPIRY_YEAR>-XXXX-XXXX-XXXX
export function generateAnnualLicenceKey(restaurantId, plan, expiryYear = new Date().getUTCFullYear() + 1) {
  if (!['starter', 'growth', 'pro', 'enterprise'].includes(plan)) {
    throw new Error('Invalid plan. Use starter, growth, pro, or enterprise.');
  }
  const master = process.env.LICENCE_SECRET || SECRET;
  const yr = String(expiryYear);
  const digest = crypto
    .createHmac('sha256', master)
    .update(`tableflow:${restaurantId}:${plan}:${yr}`)
    .digest('hex')
    .slice(0, 16)
    .toUpperCase();
  return `TF-${plan.toUpperCase().slice(0, 3)}-${yr}-${digest.slice(0, 4)}-${digest.slice(4, 8)}-${digest.slice(8, 12)}`;
}

export function generateSignedAnnualLicenceKey(licenceId, plan, expiryYear) {
  if (!licenceId || !['starter', 'growth', 'pro', 'enterprise'].includes(plan)) {
    throw new Error('A licence ID and valid package are required.');
  }
  if (!Number.isInteger(expiryYear) || expiryYear < new Date().getUTCFullYear() || expiryYear > new Date().getUTCFullYear() + 10) {
    throw new Error('Licence expiry year must be within the next 10 years.');
  }
  let privateKeyPem = process.env.LICENCE_PRIVATE_KEY?.replace(/\\n/g, '\n') || '';
  if (!privateKeyPem && process.env.LICENCE_PRIVATE_KEY_PATH) {
    try {
      privateKeyPem = fs.readFileSync(process.env.LICENCE_PRIVATE_KEY_PATH, 'utf8');
    } catch {
      throw new Error('Configured licence private key file could not be read.');
    }
  }
  if (!privateKeyPem) throw new Error('Licence signing is not configured on this server.');
  let privateKey;
  try {
    privateKey = crypto.createPrivateKey(privateKeyPem);
  } catch {
    throw new Error('Configured licence private key is not a valid PEM key.');
  }
  if (privateKey.asymmetricKeyType !== 'ed25519') throw new Error('Licence signing key must use Ed25519.');
  const payload = `tableflow:${licenceId}:${plan}:${expiryYear}`;
  const signature = crypto.sign(null, Buffer.from(payload), privateKey).toString('base64url');
  return `TF-${plan.toUpperCase().slice(0, 3)}-${expiryYear}-${signature}`;
}

export function generateSignedMonthlyLicenceKey(licenceId, plan, expiresAt) {
  if (!licenceId || !['starter', 'growth', 'pro', 'enterprise'].includes(plan)) {
    throw new Error('A licence ID and valid package are required.');
  }
  const expiryDate = String(expiresAt || '');
  const parsedExpiry = new Date(`${expiryDate}T00:00:00.000Z`);
  const today = new Date().toISOString().slice(0, 10);
  if (
    !/^\d{4}-\d{2}-\d{2}$/.test(expiryDate) ||
    Number.isNaN(parsedExpiry.getTime()) ||
    parsedExpiry.toISOString().slice(0, 10) !== expiryDate ||
    expiryDate < today
  ) {
    throw new Error('Monthly licence expiry must be a valid date that is today or later.');
  }
  let privateKeyPem = process.env.LICENCE_PRIVATE_KEY?.replace(/\\n/g, '\n') || '';
  if (!privateKeyPem && process.env.LICENCE_PRIVATE_KEY_PATH) {
    try {
      privateKeyPem = fs.readFileSync(process.env.LICENCE_PRIVATE_KEY_PATH, 'utf8');
    } catch {
      throw new Error('Configured licence private key file could not be read.');
    }
  }
  if (!privateKeyPem) throw new Error('Licence signing is not configured on this server.');
  let privateKey;
  try {
    privateKey = crypto.createPrivateKey(privateKeyPem);
  } catch {
    throw new Error('Configured licence private key is not a valid PEM key.');
  }
  if (privateKey.asymmetricKeyType !== 'ed25519') throw new Error('Licence signing key must use Ed25519.');
  const payload = `tableflow:${licenceId}:${plan}:monthly:${expiryDate}`;
  const signature = crypto.sign(null, Buffer.from(payload), privateKey).toString('base64url');
  return `TF-${plan.toUpperCase().slice(0, 3)}-M-${expiryDate}-${signature}`;
}

// Verify signed monthly/annual keys and retain support for older HMAC keys.
export function verifyAnnualLicenceKey(licenceId, plan, key, legacyRestaurantId = licenceId) {
  if (!key || !['starter', 'growth', 'pro', 'enterprise'].includes(plan)) {
    return { valid: false, expiresAt: null, expiryYear: null, billingCycle: null };
  }
  const rawKey = String(key).trim();
  const cleanKey = rawKey.toUpperCase();
  const licencePublicKey = process.env.LICENCE_PUBLIC_KEY || embeddedLicencePublicKey;
  const monthlyMatch = /^TF-(STA|GRO|PRO|ENT)-M-(\d{4}-\d{2}-\d{2})-([A-Za-z0-9_-]{86})$/.exec(rawKey);
  if (monthlyMatch && licencePublicKey) {
    const expiresAt = monthlyMatch[2];
    const parsedExpiry = new Date(`${expiresAt}T00:00:00.000Z`);
    const today = new Date().toISOString().slice(0, 10);
    if (
      monthlyMatch[1] !== plan.toUpperCase().slice(0, 3) ||
      Number.isNaN(parsedExpiry.getTime()) ||
      parsedExpiry.toISOString().slice(0, 10) !== expiresAt ||
      expiresAt < today
    ) {
      return { valid: false, expiresAt: null, expiryYear: null, billingCycle: null };
    }
    try {
      const signature = Buffer.from(monthlyMatch[3], 'base64url');
      const subjects = [...new Set([String(licenceId), String(legacyRestaurantId)])];
      const valid = subjects.some((subject) =>
        crypto.verify(
          null,
          Buffer.from(`tableflow:${subject}:${plan}:monthly:${expiresAt}`),
          licencePublicKey,
          signature
        )
      );
      if (valid) {
        return {
          valid: true,
          expiresAt,
          expiryYear: Number(expiresAt.slice(0, 4)),
          billingCycle: 'monthly',
        };
      }
    } catch {}
  }
  const signedMatch = /^TF-(STA|GRO|PRO|ENT)-(\d{4})-([A-Za-z0-9_-]{86})$/.exec(rawKey);
  if (signedMatch && licencePublicKey) {
    const expiryYear = Number(signedMatch[2]);
    try {
      const signature = Buffer.from(signedMatch[3], 'base64url');
      const subjects = [...new Set([String(licenceId), String(legacyRestaurantId)])];
      const valid = subjects.some((subject) =>
        crypto.verify(null, Buffer.from(`tableflow:${subject}:${plan}:${expiryYear}`), licencePublicKey, signature)
      );
      if (signedMatch[1] === plan.toUpperCase().slice(0, 3) && valid && expiryYear >= new Date().getUTCFullYear()) {
        const expiresAt = `${expiryYear}-12-31`;
        return { valid: true, expiresAt, expiryYear, billingCycle: 'annual' };
      }
    } catch {}
  }
  const annualMatch = /^TF-(STA|GRO|PRO|ENT)-(\d{4})-([0-9A-F]{4})-([0-9A-F]{4})-([0-9A-F]{4})$/.exec(cleanKey);
  if (annualMatch) {
    const expiryYear = Number(annualMatch[2]);
    const expected = generateAnnualLicenceKey(legacyRestaurantId, plan, expiryYear);
    const a = Buffer.from(cleanKey);
    const b = Buffer.from(expected);
    if (a.length === b.length && crypto.timingSafeEqual(a, b)) {
      const now = new Date();
      const base = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
      const oneYearLater = new Date(base.getTime() + 365 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
      const yearEnd = `${expiryYear}-${String(now.getUTCMonth() + 1).padStart(2, '0')}-${String(Math.min(28, now.getUTCDate())).padStart(2, '0')}`;
      return { valid: true, expiresAt: expiryYear >= now.getUTCFullYear() ? (yearEnd > oneYearLater ? yearEnd : oneYearLater) : yearEnd, expiryYear, billingCycle: 'annual' };
    }
    return { valid: false, expiresAt: null, expiryYear: null, billingCycle: null };
  }

  // Backward-compatibility with legacy non-year keys
  const master = process.env.LICENCE_SECRET || SECRET;
  const digest = crypto
    .createHmac('sha256', master)
    .update(`tableflow:${legacyRestaurantId}:${plan}`)
    .digest('hex')
    .slice(0, 16)
    .toUpperCase();
  const expected = `TF-${plan.toUpperCase().slice(0, 3)}-${digest.slice(0, 4)}-${digest.slice(4, 8)}-${digest.slice(8, 12)}`;
  const a = Buffer.from(cleanKey);
  const b = Buffer.from(expected);
  if (a.length === b.length && crypto.timingSafeEqual(a, b)) {
    const oneYearLater = new Date(Date.now() + 365 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
    return { valid: true, expiresAt: oneYearLater, expiryYear: new Date().getUTCFullYear() + 1, billingCycle: 'annual' };
  }
  return { valid: false, expiresAt: null, expiryYear: null, billingCycle: null };
}

export function verifyLicenceKey(restaurantId, plan, key) {
  return verifyAnnualLicenceKey(restaurantId, plan, key).valid;
}

export function getSubscriptionStatus(restaurant, now = new Date()) {
  const startsAt = restaurant?.licence_started_at || '';
  const expiresAt = restaurant?.licence_expires_at || '';
  const billingCycle = restaurant?.billing_cycle || 'trial';
  const expiryValue = String(expiresAt);
  if (billingCycle === 'trial' && expiryValue.includes('T')) {
    const expiryTime = Date.parse(expiryValue);
    if (!Number.isFinite(expiryTime) || new Date(expiryTime).toISOString() !== expiryValue) {
      return { state: 'expired', billingCycle, startsAt, expiresAt: '', daysLeft: 0 };
    }
    const millisecondsLeft = expiryTime - now.getTime();
    const daysLeft = Math.max(0, Math.ceil(millisecondsLeft / (24 * 60 * 60 * 1000)));
    const state = millisecondsLeft <= 0 ? 'expired' : daysLeft <= 30 ? 'expiring_soon' : 'active';
    return { state, billingCycle, startsAt, expiresAt: expiryValue.slice(0, 10), daysLeft };
  }
  const expiryDate = expiryValue.slice(0, 10);
  const expUtc = Date.parse(`${expiryDate}T00:00:00.000Z`);
  if (
    !/^\d{4}-\d{2}-\d{2}$/.test(expiryDate) ||
    !Number.isFinite(expUtc) ||
    new Date(expUtc).toISOString().slice(0, 10) !== expiryDate
  ) {
    return { state: 'expired', billingCycle, startsAt, expiresAt: '', daysLeft: 0 };
  }
  const todayUtc = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  const rawDaysLeft = Math.ceil((expUtc - todayUtc) / (24 * 60 * 60 * 1000));
  const daysLeft = Math.max(0, rawDaysLeft);
  const state = rawDaysLeft < 0 ? 'expired' : daysLeft <= 30 ? 'expiring_soon' : 'active';
  return { state, billingCycle, startsAt, expiresAt: expiryDate, daysLeft };
}

export function dateAfterUtcDays(days, now = new Date()) {
  return new Date(now.getTime() + days * 24 * 60 * 60 * 1000).toISOString();
}
