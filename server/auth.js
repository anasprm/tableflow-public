import crypto from 'node:crypto';
import { db } from './db.js';

const SECRET = process.env.JWT_SECRET || 'tableflow-local-dev-secret-change-in-prod-2026';

export function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${hash}`;
}

export function verifyPassword(password, stored) {
  if (!stored || !stored.includes(':')) return false;
  const [salt, keyHex] = stored.split(':');
  const derived = crypto.scryptSync(password, salt, 64);
  const keyBuf = Buffer.from(keyHex, 'hex');
  if (derived.length !== keyBuf.length) return false;
  return crypto.timingSafeEqual(derived, keyBuf);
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
  const parts = token.split('.');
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
  const { password_hash, ...safe } = user;
  return safe;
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
