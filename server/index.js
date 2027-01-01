import express from 'express';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { seedIfEmpty } from './seed.js';
import { initSchema, createLocalBackup, db, uploadsDir } from './db.js';
import { getLanUrls } from './sync.js';
import setupRoutes from './routes/setup.js';
import authRoutes from './routes/auth.js';
import publicRoutes from './routes/public.js';
import adminRoutes from './routes/admin.js';
import platformAdminRoutes from './routes/platform-admin.js';
import { verifyToken, getCookie, isAuthSessionActive } from './auth.js';
import { addSseClient } from './sse.js';
import crypto from 'node:crypto';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

initSchema();
if (process.env.TABLEFLOW_FRESH !== '1') {
  seedIfEmpty();
}
// Create a consistent local backup on startup when data exists
try {
  const count = db.prepare('SELECT COUNT(*) as c FROM restaurants').get()?.c || 0;
  if (count > 0) createLocalBackup('startup');
} catch {}

const app = express();
app.use(express.json({ limit: '5mb' }));

if (process.env.NODE_ENV === 'production' && (!process.env.JWT_SECRET || process.env.JWT_SECRET.length < 32)) {
  throw new Error('JWT_SECRET must be configured with at least 32 characters in production.');
}

app.use((req, res, next) => {
  const requestId = req.headers['x-request-id'] || crypto.randomUUID();
  req.requestId = String(requestId);
  res.setHeader('X-Request-ID', req.requestId);
  const originalJson = res.json.bind(res);
  res.json = (body) => {
    if (body && typeof body === 'object' && !Array.isArray(body)) {
      const status = res.statusCode;
      return originalJson({
        ...body,
        requestId: body.requestId || req.requestId,
        ...(status >= 400 && status < 500 && !body.retryable
          ? { retryable: status === 409 || status === 429 }
          : {}),
      });
    }
    return originalJson(body);
  };
  next();
});

const publicMutationBuckets = new Map();
const publicMutationLimit = (req, res, next) => {
  if (!['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method)) return next();
  if (!req.path.startsWith('/login') && !req.path.startsWith('/recovery') && !req.path.startsWith('/orders')) return next();
  const key = `${req.ip}:${req.path}`;
  const now = Date.now();
  const record = publicMutationBuckets.get(key) || { count: 0, resetAt: now + 60_000 };
  if (now >= record.resetAt) {
    record.count = 0;
    record.resetAt = now + 60_000;
  }
  record.count += 1;
  publicMutationBuckets.set(key, record);
  if (record.count > 60) {
    res.setHeader('Retry-After', '60');
    return res.status(429).json({ error: 'Too many requests. Wait before retrying.', retryable: true });
  }
  next();
};
app.use(['/api/auth', '/api/public'], publicMutationLimit);

// Security headers and LAN-safe CORS
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  res.setHeader('Referrer-Policy', 'same-origin');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  res.setHeader('X-DNS-Prefetch-Control', 'off');
  if (process.env.NODE_ENV === 'production') {
    res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  }
  res.setHeader(
    'Content-Security-Policy',
    "default-src 'self'; script-src 'self' 'unsafe-inline' https://challenges.cloudflare.com; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob: https:; font-src 'self' data:; connect-src 'self' http://localhost:* http://127.0.0.1:* http://192.168.*:* http://10.*:* http://172.16.*:* http://172.17.*:* http://172.18.*:* http://172.19.*:* http://172.20.*:* http://172.21.*:* http://172.22.*:* http://172.23.*:* http://172.24.*:* http://172.25.*:* http://172.26.*:* http://172.27.*:* http://172.28.*:* http://172.29.*:* http://172.30.*:* http://172.31.*:* https:; frame-src https://challenges.cloudflare.com; frame-ancestors 'self'; base-uri 'self'; form-action 'self'"
  );

  const origin = req.headers.origin;
  if (origin) {
    const allowedEnv = (process.env.ALLOWED_ORIGINS || '').split(',').map((s) => s.trim()).filter(Boolean);
    const isLocalOrLan = /^https?:\/\/(localhost|127\.0\.0\.1|192\.168\.\d+\.\d+|10\.\d+\.\d+\.\d+|172\.(1[6-9]|2\d|3[01])\.\d+\.\d+)(:\d+)?$/i.test(origin);
    if (isLocalOrLan || allowedEnv.includes(origin)) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Vary', 'Origin');
    }
  }
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-Request-ID, X-Platform-Admin-Key');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE, OPTIONS');
  if (req.method === 'OPTIONS') return res.sendStatus(204);
  next();
});

// Health check
app.get('/api/health', (req, res) => {
  res.json({ ok: true, service: 'tableflow-saas', time: new Date().toISOString() });
});

// Real-time Server-Sent Events stream (authenticated via query token)
app.get('/api/stream', (req, res) => {
  const token = req.query.token || getCookie(req, 'tableflow_auth');
  const payload = verifyToken(token);
  if (!payload) return res.status(401).end();
  if (payload.sessionId && !isAuthSessionActive(payload.sessionId)) return res.status(401).end();

  const user = db.prepare('SELECT id, restaurant_id FROM users WHERE id = ? AND active = 1').get(payload.userId);
  if (!user) return res.status(401).end();

  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');
  res.flushHeaders?.();
  res.write(`event: connected\ndata: ${JSON.stringify({ restaurantId: user.restaurant_id })}\n\n`);

  addSseClient(user.restaurant_id, res);

  const heartbeat = setInterval(() => {
    try {
      res.write(': ping\n\n');
    } catch {
      clearInterval(heartbeat);
    }
  }, 25000);
  res.on('close', () => clearInterval(heartbeat));
});

// Serve locally uploaded dish images offline
app.use('/uploads', express.static(uploadsDir, { maxAge: '7d' }));

// API Routes
app.use('/api/setup', setupRoutes);
app.use('/api/auth', authRoutes);
app.use('/api/public', publicRoutes);
app.use('/api/admin', adminRoutes);
app.use('/api/platform-admin', platformAdminRoutes);

// Serve built frontend in production
const distDir = path.join(__dirname, '..', 'dist');
if (fs.existsSync(distDir)) {
  app.use(express.static(distDir, { dotfiles: 'allow', index: false }));
  app.use((req, res, next) => {
    if (req.method !== 'GET' || req.path.startsWith('/api/')) return next();
    res.setHeader('Cache-Control', 'no-store');
    res.sendFile(path.join(distDir, 'index.html'), { dotfiles: 'allow' });
  });
}

app.use((req, res) => {
  res.status(404).json({ error: 'Route not found', requestId: req.requestId });
});

app.use((err, req, res, next) => {
  if (res.headersSent) return next(err);
  console.error(`[${req.requestId}]`, err);
  res.status(err.status || 500).json({
    error: process.env.NODE_ENV === 'production' ? 'Internal server error' : err.message,
    requestId: req.requestId,
  });
});

const PORT = Number(process.env.PORT || 3010);
const HOST = process.env.HOST || '0.0.0.0';
app.listen(PORT, HOST, () => {
  console.log(`TableFlow local server running at http://localhost:${PORT}`);
  const lans = getLanUrls(PORT);
  if (lans.length > 0) {
    console.log(`LAN URL for shop tablets/KDS: ${lans.join(', ')}`);
  }
});

setInterval(() => {
  try {
    createLocalBackup('scheduled');
  } catch (err) {
    console.error('Scheduled backup failed:', err.message);
  }
}, 24 * 60 * 60 * 1000);

setInterval(async () => {
  try {
    const restaurants = db.prepare("SELECT id FROM restaurants WHERE cloud_sync_endpoint IS NOT NULL AND cloud_sync_endpoint != ''").all();
    const { pollCloudOrders } = await import('./sync.js');
    for (const restaurant of restaurants) {
      await pollCloudOrders(restaurant.id);
    }
  } catch (err) {
    console.error('Cloud order poll failed:', err.message);
  }
}, 15000);
