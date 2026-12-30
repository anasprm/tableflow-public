import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { db, dbPath } from './db.js';
import { hasPlanFeature } from './plans.js';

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

export function requireAuth(req, res, next) {
  const authHeader = req.headers.authorization || '';
  const queryToken = req.query.token;
  const rawToken = authHeader.startsWith('Bearer ') ? authHeader.slice(7) : queryToken || '';
  const payload = verifyToken(rawToken);
  if (!payload) {
    return res.status(401).json({ error: 'Authentication required' });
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
    if (!hasPlanFeature(req.restaurant.plan, feature)) {
      return res.status(403).json({
        error: 'This feature is not included in your current package.',
        feature,
        plan: req.restaurant.plan,
      });
    }
    next();
  };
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
  if (!['starter', 'growth', 'pro'].includes(plan)) {
    throw new Error('Invalid plan. Use starter, growth, or pro.');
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

// Verify either an annual key (TF-PRO-2027-XXXX-XXXX-XXXX) or legacy non-year key (TF-PRO-XXXX-XXXX-XXXX)
export function verifyAnnualLicenceKey(restaurantId, plan, key) {
  if (!key || !['starter', 'growth', 'pro'].includes(plan)) {
    return { valid: false, expiresAt: null, expiryYear: null };
  }
  const rawKey = String(key).trim();
  const cleanKey = rawKey.toUpperCase();
  const signedMatch = /^TF-(STA|GRO|PRO)-(\d{4})-([A-Za-z0-9_-]{86})$/.exec(rawKey);
  if (signedMatch && process.env.LICENCE_PUBLIC_KEY) {
    const expiryYear = Number(signedMatch[2]);
    const payload = `tableflow:${restaurantId}:${plan}:${expiryYear}`;
    try {
      const signature = Buffer.from(signedMatch[3], 'base64url');
      const valid = crypto.verify(null, Buffer.from(payload), process.env.LICENCE_PUBLIC_KEY, signature);
      if (valid) {
        const expiresAt = `${expiryYear}-12-31`;
        return { valid: true, expiresAt, expiryYear };
      }
    } catch {}
  }
  const annualMatch = /^TF-(STA|GRO|PRO)-(\d{4})-([0-9A-F]{4})-([0-9A-F]{4})-([0-9A-F]{4})$/.exec(cleanKey);
  if (annualMatch) {
    const expiryYear = Number(annualMatch[2]);
    const expected = generateAnnualLicenceKey(restaurantId, plan, expiryYear);
    const a = Buffer.from(cleanKey);
    const b = Buffer.from(expected);
    if (a.length === b.length && crypto.timingSafeEqual(a, b)) {
      const now = new Date();
      const base = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
      const oneYearLater = new Date(base.getTime() + 365 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
      const yearEnd = `${expiryYear}-${String(now.getUTCMonth() + 1).padStart(2, '0')}-${String(Math.min(28, now.getUTCDate())).padStart(2, '0')}`;
      return { valid: true, expiresAt: expiryYear >= now.getUTCFullYear() ? (yearEnd > oneYearLater ? yearEnd : oneYearLater) : yearEnd, expiryYear };
    }
    return { valid: false, expiresAt: null, expiryYear: null };
  }

  // Backward-compatibility with legacy non-year keys
  const master = process.env.LICENCE_SECRET || SECRET;
  const digest = crypto
    .createHmac('sha256', master)
    .update(`tableflow:${restaurantId}:${plan}`)
    .digest('hex')
    .slice(0, 16)
    .toUpperCase();
  const expected = `TF-${plan.toUpperCase().slice(0, 3)}-${digest.slice(0, 4)}-${digest.slice(4, 8)}-${digest.slice(8, 12)}`;
  const a = Buffer.from(cleanKey);
  const b = Buffer.from(expected);
  if (a.length === b.length && crypto.timingSafeEqual(a, b)) {
    const oneYearLater = new Date(Date.now() + 365 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
    return { valid: true, expiresAt: oneYearLater, expiryYear: new Date().getUTCFullYear() + 1 };
  }
  return { valid: false, expiresAt: null, expiryYear: null };
}

export function verifyLicenceKey(restaurantId, plan, key) {
  return verifyAnnualLicenceKey(restaurantId, plan, key).valid;
}

export function getSubscriptionStatus(restaurant, now = new Date()) {
  const startsAt = restaurant?.licence_started_at || '';
  const expiresAt = restaurant?.licence_expires_at || '';
  const billingCycle = restaurant?.billing_cycle || 'annual';
  if (!expiresAt) {
    return { state: 'active', billingCycle, startsAt, expiresAt: '', daysLeft: 365 };
  }
  const todayUtc = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  const expUtc = Date.UTC(
    Number(expiresAt.slice(0, 4)),
    Number(expiresAt.slice(5, 7)) - 1,
    Number(expiresAt.slice(8, 10))
  );
  const rawDaysLeft = Math.ceil((expUtc - todayUtc) / (24 * 60 * 60 * 1000));
  const daysLeft = Math.max(0, rawDaysLeft);
  const state = rawDaysLeft < 0 ? 'expired' : daysLeft <= 30 ? 'expiring_soon' : 'active';
  return { state, billingCycle, startsAt, expiresAt: expiresAt.slice(0, 10), daysLeft };
}
