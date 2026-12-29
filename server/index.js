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
import { verifyToken } from './auth.js';
import { addSseClient } from './sse.js';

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

// Security headers and LAN-safe CORS
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  res.setHeader('Referrer-Policy', 'same-origin');

  const origin = req.headers.origin;
  if (origin) {
    const allowedEnv = (process.env.ALLOWED_ORIGINS || '').split(',').map((s) => s.trim()).filter(Boolean);
    const isLocalOrLan = /^https?:\/\/(localhost|127\.0\.0\.1|192\.168\.\d+\.\d+|10\.\d+\.\d+\.\d+|172\.(1[6-9]|2\d|3[01])\.\d+\.\d+)(:\d+)?$/i.test(origin);
    if (isLocalOrLan || allowedEnv.includes(origin)) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Vary', 'Origin');
    }
  }
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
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
  const token = req.query.token;
  const payload = verifyToken(token);
  if (!payload) return res.status(401).end();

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

const PORT = Number(process.env.PORT || 3010);
const HOST = process.env.HOST || '0.0.0.0';
app.listen(PORT, HOST, () => {
  console.log(`TableFlow local server running at http://localhost:${PORT}`);
  const lans = getLanUrls(PORT);
  if (lans.length > 0) {
    console.log(`LAN URL for shop tablets/KDS: ${lans.join(', ')}`);
  }
});
