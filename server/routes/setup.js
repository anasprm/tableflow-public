import express from 'express';
import crypto from 'node:crypto';
import { db, generateQrToken } from '../db.js';
import { hashPassword, hashPin, signToken, sanitizeUser, hashRecoveryCode, generateRecoveryCodes, createAuthSession, setAuthCookie, requireAuth } from '../auth.js';
import { getStorageInfo } from '../sync.js';
import { seedIfEmpty } from '../seed.js';

const router = express.Router();

function slugify(text) {
  return String(text || 'restaurant')
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '') || 'restaurant';
}

async function provisionCloud(restaurantName, slug, publicTenantId, ownerEmail) {
  const publicApiUrl = String(process.env.TABLEFLOW_PUBLIC_API_URL || 'https://tableflow-public.vercel.app/api/client-provision').trim();
  const provisionRes = await fetch(publicApiUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ restaurantName, slug, publicTenantId, ownerEmail }),
    signal: AbortSignal.timeout(15000),
  });
  if (!provisionRes.ok) {
    const body = await provisionRes.json().catch(() => ({}));
    throw new Error(body.error || `Cloud provisioning failed (${provisionRes.status})`);
  }
  const provision = await provisionRes.json();
  if (!provision.relaySecret || !provision.backupSecret || !provision.slug) {
    throw new Error('Cloud provisioning response was incomplete.');
  }
  const publicUrl = String(provision.publicUrl || 'https://tableflow-public.vercel.app').replace(/\/+$/, '');
  return {
    ok: true,
    publicTenantId,
    slug: provision.slug,
    publicUrl,
    relaySecret: provision.relaySecret,
    backupSecret: provision.backupSecret,
  };
}

// GET /api/setup/status
router.get('/status', (req, res) => {
  const count = db.prepare('SELECT COUNT(*) as c FROM restaurants').get()?.c || 0;
  res.json({
    needsSetup: count === 0,
    version: '1.0.0',
    storage: getStorageInfo(null),
  });
});

// POST /api/setup/initialize — First-run offline shop setup (zero demo clutter)
router.post('/initialize', async (req, res) => {
  const count = db.prepare('SELECT COUNT(*) as c FROM restaurants').get()?.c || 0;
  if (count > 0) {
    return res.status(409).json({ error: 'Workspace is already initialized' });
  }

  const {
    restaurantName,
    address = '',
    phone = '',
    currencySymbol = '₹',
    taxRate = 5,
    taxLabel = 'GST',
    upiId = '',
    upiName = '',
    ownerName,
    email,
    password,
    plan = 'starter',
    tableCount = 6,
    publicQrUrl = 'https://tableflow-public.vercel.app',
    openHours = '10:00 AM – 10:30 PM',
  } = req.body || {};

  if (!restaurantName?.trim() || !ownerName?.trim() || !email?.trim() || !password || password.length < 6) {
    return res.status(400).json({ error: 'Shop name, owner name, email, and password (6+ chars) are required' });
  }

  const validPlan = ['starter', 'growth', 'pro'].includes(plan) ? plan : 'starter';
  if (validPlan !== 'starter') {
    return res.status(400).json({ error: 'Paid packages require licence activation. First-run setup starts with Starter.' });
  }
  const slug = slugify(restaurantName);
  const currency = currencySymbol === '$' ? 'USD' : currencySymbol === '€' ? 'EUR' : currencySymbol === '£' ? 'GBP' : 'INR';

  const publicTenantId = crypto.randomUUID();
  const restRes = db.prepare(`
    INSERT INTO restaurants (
      name, slug, address, phone, email, currency, currency_symbol,
      tax_rate, tax_label, split_tax, upi_id, upi_name, plan,
      public_qr_url, open_hours, logo_emoji, public_tenant_id
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '', ?)
  `).run(
    restaurantName.trim(),
    slug,
    address.trim(),
    phone.trim(),
    email.trim().toLowerCase(),
    currency,
    currencySymbol,
    Number(taxRate) || 0,
    taxLabel.trim() || 'Tax',
    currency === 'INR' ? 1 : 0,
    upiId.trim(),
    upiName.trim() || restaurantName.trim(),
    validPlan,
    publicQrUrl.trim().replace(/\/+$/, ''),
    openHours.trim(),
    publicTenantId
  );
  const rid = Number(restRes.lastInsertRowid);

  // Create initial tables
  const tablesToCreate = Math.max(1, Math.min(40, Math.floor(Number(tableCount) || 6)));
  const insertTable = db.prepare('INSERT INTO dining_tables (restaurant_id, code, name, zone, capacity, qr_token) VALUES (?, ?, ?, ?, ?, ?)');
  for (let i = 1; i <= tablesToCreate; i++) {
    const code = `T-${String(i).padStart(2, '0')}`;
    insertTable.run(rid, code, `Table ${i}`, i <= Math.ceil(tablesToCreate * 0.7) ? 'Main Hall' : 'Outdoor', i <= 2 ? 2 : 4, generateQrToken());
  }

  // Clean starter categories so the shop can immediately add dishes
  const insertCat = db.prepare('INSERT INTO menu_categories (restaurant_id, name, icon, sort_order) VALUES (?, ?, ?, ?)');
  insertCat.run(rid, 'Starters', 'Flame', 1);
  insertCat.run(rid, 'Mains', 'Utensils', 2);
  insertCat.run(rid, 'Drinks', 'CupSoda', 3);

  const userRes = db.prepare(`
    INSERT INTO users (restaurant_id, name, email, password_hash, role, pin)
    VALUES (?, ?, ?, ?, 'owner', ?)
  `).run(rid, ownerName.trim(), email.trim().toLowerCase(), hashPassword(password), hashPin(req.body?.pin || '1111'));

  const today = new Date().toISOString().slice(0, 10);
  const expiresNextYear = new Date(Date.now() + 365 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
  db.prepare(
    "UPDATE restaurants SET billing_cycle = 'annual', licence_started_at = ?, licence_expires_at = ? WHERE id = ?"
  ).run(today, expiresNextYear, rid);

  const user = db.prepare('SELECT * FROM users WHERE id = ?').get(Number(userRes.lastInsertRowid));
  const recoveryCodes = generateRecoveryCodes();
  const insertRecovery = db.prepare('INSERT INTO recovery_codes (user_id, code_hash) VALUES (?, ?)');
  for (const code of recoveryCodes) insertRecovery.run(user.id, hashRecoveryCode(code));
  const restaurant = db.prepare('SELECT * FROM restaurants WHERE id = ?').get(rid);
  const session = createAuthSession(user.id, rid);
  const token = signToken({ userId: user.id, restaurantId: rid, role: user.role, sessionId: session.sessionId });
  setAuthCookie(res, token);

  let cloudProvision = null;
  try {
    cloudProvision = await provisionCloud(restaurantName.trim(), slug, publicTenantId, email.trim().toLowerCase());
    if (cloudProvision.ok) {
      db.prepare(`
        UPDATE restaurants
        SET public_qr_url = ?, cloud_sync_endpoint = ?, cloud_sync_secret = ?,
            cloud_backup_endpoint = ?, cloud_backup_secret = ?
        WHERE id = ?
      `).run(
        cloudProvision.publicUrl,
        `${cloudProvision.publicUrl}/api/public-storefront`,
        cloudProvision.relaySecret,
        `${cloudProvision.publicUrl}/api/cloud-backup`,
        cloudProvision.backupSecret,
        rid
      );
    }
  } catch (err) {
    cloudProvision = { ok: false, error: err.message };
  }
  res.status(201).json({ token, user: sanitizeUser(user), restaurant: db.prepare('SELECT * FROM restaurants WHERE id=?').get(rid), recoveryCodes, cloudProvision });
});

// POST /api/setup/provision-cloud — Retry the same tenant without creating another
router.post('/provision-cloud', requireAuth, async (req, res) => {
  const r = req.restaurant;
  const publicTenantId = String(r.public_tenant_id || '').trim();
  if (!publicTenantId) return res.status(409).json({ error: 'No local cloud tenant ID is available.' });
  try {
    const provision = await provisionCloud(r.name, r.slug, publicTenantId, r.email);
    db.prepare(`
      UPDATE restaurants
      SET public_qr_url = ?, cloud_sync_endpoint = ?, cloud_sync_secret = ?,
          cloud_backup_endpoint = ?, cloud_backup_secret = ?
      WHERE id = ?
    `).run(
      provision.publicUrl,
      `${provision.publicUrl}/api/public-storefront`,
      provision.relaySecret,
      `${provision.publicUrl}/api/cloud-backup`,
      provision.backupSecret,
      r.id
    );
    res.json({ ok: true, ...provision });
  } catch (err) {
    res.status(502).json({ ok: false, error: err.message || 'Cloud provisioning failed.', retryable: true });
  }
});

// POST /api/setup/load-demo — Optional demo data load from fresh install
router.post('/load-demo', (req, res) => {
  if (process.env.ALLOW_DEMO !== '1' && process.env.NODE_ENV === 'production') {
    return res.status(404).json({ error: 'Demo mode is disabled.' });
  }
  seedIfEmpty();
  const restaurant = db.prepare('SELECT * FROM restaurants ORDER BY id ASC LIMIT 1').get();
  const user = db.prepare("SELECT * FROM users WHERE restaurant_id = ? AND role = 'owner' ORDER BY id ASC LIMIT 1").get(restaurant.id);
  const session = createAuthSession(user.id, restaurant.id);
  const token = signToken({ userId: user.id, restaurantId: restaurant.id, role: user.role, sessionId: session.sessionId });
  setAuthCookie(res, token);
  res.json({ token, user: sanitizeUser(user), restaurant });
});

export default router;
