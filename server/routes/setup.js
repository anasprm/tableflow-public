import express from 'express';
import crypto from 'node:crypto';
import { db, generateQrToken } from '../db.js';
import { hashPassword, hashPin, signToken, sanitizeUser, sanitizeRestaurant, hashRecoveryCode, generateRecoveryCodes, createAuthSession, setAuthCookie, requireAuth } from '../auth.js';
import { getStorageInfo, pushPublicSnapshot } from '../sync.js';
import { seedIfEmpty } from '../seed.js';
import { isValidGstin, validatePinStrength } from '../validation.js';

const router = express.Router();

function slugify(text) {
  return String(text || 'restaurant')
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '') || 'restaurant';
}

async function provisionCloud(restaurantName, slug, publicTenantId, ownerEmail, relaySecret, backupSecret, provisioningCode = '') {
  const publicApiUrl = String(process.env.TABLEFLOW_PUBLIC_API_URL || 'https://tableflow-public.vercel.app/api/client-provision').trim();
  const provisionRes = await fetch(publicApiUrl, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(provisioningCode ? { 'X-TableFlow-Provisioning-Code': provisioningCode } : {}),
    },
    body: JSON.stringify({ restaurantName, slug, publicTenantId, ownerEmail, relaySecret, backupSecret }),
    signal: AbortSignal.timeout(15000),
  });
  if (!provisionRes.ok) {
    const body = await provisionRes.json().catch(() => ({}));
    throw new Error(body.error || `Cloud provisioning failed (${provisionRes.status})`);
  }
  const provision = await provisionRes.json();
  if (provision.relaySecret !== relaySecret || provision.backupSecret !== backupSecret || !provision.slug) {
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
    businessEmail = '',
    currencySymbol = '₹',
    taxRate = 5,
    taxLabel = 'GST',
    gstin = '',
    gstType,
    upiId = '',
    upiName = '',
    ownerName,
    email,
    password,
    pin,
    plan = 'starter',
    tableCount = 6,
    publicQrUrl = 'https://tableflow-public.vercel.app',
    openTime = '10:00',
    closeTime = '22:30',
    enforceHours = true,
  } = req.body || {};

  const cleanRestaurantName = String(restaurantName || '').trim();
  const cleanOwnerName = String(ownerName || '').trim();
  const cleanOwnerEmail = String(email || '').trim().toLowerCase();
  const cleanPassword = String(password || '');
  if (!cleanRestaurantName || !cleanOwnerName || !cleanOwnerEmail || cleanPassword.length < 6) {
    return res.status(400).json({ error: 'Shop name, owner name, email, and password (6+ chars) are required' });
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanOwnerEmail)) {
    return res.status(400).json({ error: 'Enter a valid owner email address.' });
  }
  const cleanAddress = String(address || '').trim();
  const cleanPhone = String(phone || '').trim();
  const cleanBusinessEmail = String(businessEmail || '').trim().toLowerCase();
  if (cleanBusinessEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanBusinessEmail)) {
    return res.status(400).json({ error: 'Enter a valid business contact email address.' });
  }
  const cleanUpiId = String(upiId || '').trim();
  if (cleanUpiId && (cleanUpiId.length > 255 || !/^[^\s@]+@[^\s@]+$/.test(cleanUpiId))) {
    return res.status(400).json({ error: 'Enter a valid UPI ID in name@bank format.' });
  }
  const cleanGstin = String(gstin || '').trim().toUpperCase();
  const selectedGstType = String(gstType || (cleanGstin ? 'regular' : 'unregistered'));
  if (!['regular', 'composition', 'unregistered'].includes(selectedGstType)) {
    return res.status(400).json({ error: 'Choose a valid GST registration type.' });
  }
  if (cleanGstin && !isValidGstin(cleanGstin)) {
    return res.status(400).json({ error: 'Enter a valid 15-character GSTIN.' });
  }
  if (selectedGstType !== 'unregistered' && !cleanGstin) {
    return res.status(400).json({ error: 'Enter your GSTIN or choose Unregistered.' });
  }
  const pinCheck = validatePinStrength(pin);
  if (!pinCheck.ok) return res.status(400).json({ error: pinCheck.error });
  const timePattern = /^([01]\d|2[0-3]):[0-5]\d$/;
  if (!timePattern.test(String(openTime)) || !timePattern.test(String(closeTime)) || String(openTime) === String(closeTime)) {
    return res.status(400).json({ error: 'Enter valid, different opening and closing times.' });
  }
  const cleanTaxRate = Number(taxRate);
  if (!Number.isFinite(cleanTaxRate) || cleanTaxRate < 0 || cleanTaxRate > 100) {
    return res.status(400).json({ error: 'Tax rate must be between 0 and 100 percent.' });
  }
  const cleanTableCount = Number(tableCount);
  if (!Number.isInteger(cleanTableCount) || cleanTableCount < 1 || cleanTableCount > 40) {
    return res.status(400).json({ error: 'Initial table count must be between 1 and 40.' });
  }

  const validPlan = ['starter', 'growth', 'pro'].includes(plan) ? plan : 'starter';
  if (validPlan !== 'starter') {
    return res.status(400).json({ error: 'Paid packages require licence activation. First-run setup starts with Starter.' });
  }
  const slug = slugify(cleanRestaurantName);
  const currency = currencySymbol === '$' ? 'USD' : currencySymbol === '€' ? 'EUR' : currencySymbol === '£' ? 'GBP' : 'INR';
  if (cleanUpiId && currency !== 'INR') {
    return res.status(400).json({ error: 'UPI payment QR codes require Indian Rupees (INR).' });
  }

  const publicTenantId = crypto.randomUUID();
  const restRes = db.prepare(`
    INSERT INTO restaurants (
      name, slug, address, phone, email, business_email, currency, currency_symbol,
      tax_rate, tax_label, split_tax, gstin, gst_type, upi_id, upi_name, plan,
      public_qr_url, open_hours, open_time, close_time, enforce_hours, logo_emoji, public_tenant_id
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '', ?)
  `).run(
    cleanRestaurantName,
    slug,
    cleanAddress,
    cleanPhone,
    cleanOwnerEmail,
    cleanBusinessEmail,
    currency,
    currencySymbol,
    cleanTaxRate,
    String(taxLabel || '').trim() || 'Tax',
    currency === 'INR' ? 1 : 0,
    cleanGstin,
    selectedGstType,
    cleanUpiId,
    String(upiName || '').trim() || cleanRestaurantName,
    validPlan,
    String(publicQrUrl || '').trim().replace(/\/+$/, ''),
    `${openTime} – ${closeTime}`,
    String(openTime),
    String(closeTime),
    enforceHours ? 1 : 0,
    publicTenantId
  );
  const rid = Number(restRes.lastInsertRowid);
  db.prepare('UPDATE restaurants SET licence_id = ? WHERE id = ?').run(crypto.randomUUID(), rid);

  // Create initial tables
  const tablesToCreate = cleanTableCount;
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
  `).run(rid, cleanOwnerName, cleanOwnerEmail, hashPassword(cleanPassword), hashPin(pinCheck.pin));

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

  const relaySecret = crypto.randomBytes(32).toString('hex');
  const backupSecret = crypto.randomBytes(32).toString('hex');
  db.prepare(`
    UPDATE restaurants SET cloud_sync_secret = ?, cloud_backup_secret = ? WHERE id = ?
  `).run(relaySecret, backupSecret, rid);

  const provisioningCode = String(req.body?.provisioningCode || '').trim();
  let cloudProvision = { ok: false, skipped: true, error: 'Enter a one-time online setup code to enable the public storefront.' };
  if (provisioningCode) {
    try {
      cloudProvision = await provisionCloud(
        cleanRestaurantName,
        slug,
        publicTenantId,
        cleanOwnerEmail,
        relaySecret,
        backupSecret,
        provisioningCode
      );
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
        await pushPublicSnapshot(rid);
      }
    } catch (err) {
      cloudProvision = { ok: false, error: err.message };
    }
  }
  const setupRestaurant = sanitizeRestaurant(db.prepare('SELECT * FROM restaurants WHERE id=?').get(rid));
  const cloudProvisionStatus = cloudProvision?.ok
    ? { ok: true, publicUrl: cloudProvision.publicUrl, slug: cloudProvision.slug }
    : { ok: false, skipped: Boolean(cloudProvision?.skipped), error: cloudProvision?.error || 'Cloud setup failed.' };
  res.status(201).json({
    token,
    user: sanitizeUser(user),
    restaurant: setupRestaurant,
    recoveryCodes,
    cloudProvision: cloudProvisionStatus,
  });
});

// POST /api/setup/provision-cloud — Retry the same tenant without creating another
router.post('/provision-cloud', requireAuth, async (req, res) => {
  const r = req.restaurant;
  const publicTenantId = String(r.public_tenant_id || '').trim();
  if (!publicTenantId) return res.status(409).json({ error: 'No local cloud tenant ID is available.' });
  const relaySecret = String(r.cloud_sync_secret || '').trim();
  const backupSecret = String(r.cloud_backup_secret || '').trim();
  if (!relaySecret || !backupSecret) {
    return res.status(409).json({ error: 'Local provisioning credentials are missing. Contact support before retrying cloud setup.' });
  }
  try {
    const provision = await provisionCloud(
      r.name,
      r.slug,
      publicTenantId,
      r.email,
      relaySecret,
      backupSecret,
      String(req.body?.provisioningCode || '').trim()
    );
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
    await pushPublicSnapshot(r.id);
    res.json({ ok: true, publicUrl: provision.publicUrl, slug: provision.slug });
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
  res.json({ token, user: sanitizeUser(user), restaurant: sanitizeRestaurant(restaurant) });
});

export default router;
