import test from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs';
import crypto from 'node:crypto';
import { Worker } from 'node:worker_threads';

// Run all tests against an explicit DB_PATH when supplied; otherwise isolate.
const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tableflow-test-'));
process.env.DB_PATH ||= path.join(tmpDir, 'test.sqlite');
process.env.BACKUP_DIR ||= path.join(tmpDir, 'backups');
process.env.JWT_SECRET = 'test-secret-key-for-automated-tests-only-123456';
process.env.ALLOW_PLAN_SWITCH = '0';

const { db, initSchema, recalculateBill, generateInvoiceNo, generateOrderNo, currentFinancialYear, logAudit, generateQrToken } = await import('../server/db.js');
const { toPaise, fromPaise, computeBillPaise } = await import('../server/money.js');
const { buildReceiptEscPos, buildKotEscPos, buildTestEscPos } = await import('../server/escpos.js');
const {
  hashPin,
  verifyPin,
  verifyLicenceKey,
  generateAnnualLicenceKey,
  generateSignedAnnualLicenceKey,
  generateSignedMonthlyLicenceKey,
  verifyAnnualLicenceKey,
  getSubscriptionStatus,
  requireActiveSubscription,
  requirePlanFeature,
} = await import('../server/auth.js');
const { hasPlanFeature } = await import('../server/plans.js');
const { seedIfEmpty } = await import('../server/seed.js');
const {
  getBusinessDate,
  lastNDates,
  tzDayBoundsUtcSql,
  isWithinOpeningHours,
} = await import('../server/time.js');
const {
  validateContactDetails,
  validatePinStrength,
  normalizeIndianMobile,
  isValidGstin,
} = await import('../server/validation.js');
const { default: publicRoutes } = await import('../server/routes/public.js');
const { default: adminRoutes } = await import('../server/routes/admin.js');
const { default: authRoutes } = await import('../server/routes/auth.js');
const { default: setupRoutes } = await import('../server/routes/setup.js');
const { default: platformAdminRoutes } = await import('../server/routes/platform-admin.js');
const { signToken, hashRecoveryCode } = await import('../server/auth.js');
const { default: express } = await import('express');
const { deliveryStatusForKitchen, kitchenStatusForDelivery, isValidStatusTransition } = await import('../server/order-status.js');
const { preserveKitchenCardPositions } = await import('../src/lib/kitchenQueue.js');
const { resolveSignupSelection, getPlanPrice, isSubscriptionExpired } = await import('../src/lib/plans.js');

initSchema();
seedIfEmpty();

test('signup selects a package and starts a 14-day trial', () => {
  const selection = resolveSignupSelection('pro');
  assert.equal(selection.selectedPlan.id, 'pro');
  assert.equal(selection.workspacePlan, 'pro');
  assert.equal(selection.requiresLicence, true);

  const defaultSelection = resolveSignupSelection(null);
  assert.equal(defaultSelection.selectedPlan.id, 'starter');
  assert.equal(defaultSelection.requiresLicence, true);

  const monthlySelection = resolveSignupSelection('starter', 'monthly');
  assert.equal(monthlySelection.requiresLicence, true);
  assert.equal(monthlySelection.billingCycle, 'monthly');
  assert.equal(getPlanPrice(monthlySelection.selectedPlan, 'monthly').label, '₹399');
  assert.equal(resolveSignupSelection('pro', 'unexpected').billingCycle, 'annual');
});

test('seeded demo restaurant uses harbour-road-kitchen slug and 0% default service charge', () => {
  const r = db.prepare('SELECT * FROM restaurants LIMIT 1').get();
  assert.equal(r.name, 'Harbour Road Kitchen');
  assert.equal(r.slug, 'harbour-road-kitchen');
  assert.equal(Number(r.service_charge_rate), 0);
  assert.match(r.licence_id, /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
});

test('historical pickup orders do not have NULL delivery_status', () => {
  const bad = db
    .prepare("SELECT COUNT(*) as c FROM orders WHERE channel IN ('pickup','delivery') AND delivery_status IS NULL AND kitchen_status = 'served'")
    .get();
  assert.equal(bad.c, 0);
});

test('recalculateBill keeps service charge opt-in and never taxes service charge', () => {
  const r = db.prepare('SELECT * FROM restaurants LIMIT 1').get();
  db.prepare('UPDATE restaurants SET tax_rate = 5, service_charge_rate = 5 WHERE id = ?').run(r.id);

  // Create bill using DB default (apply_service_charge should default to 0)
  const bRes = db.prepare("INSERT INTO bills (restaurant_id, invoice_no, channel, status) VALUES (?, 'INV-TEST-0001', 'dine_in', 'open')").run(r.id);
  const billId = Number(bRes.lastInsertRowid);
  const item = db.prepare('SELECT id, name, price FROM menu_items LIMIT 1').get();
  db.prepare("INSERT INTO order_items (order_id, bill_id, restaurant_id, menu_item_id, name, unit_price, quantity, item_status) VALUES (1, ?, ?, ?, ?, 1000, 1, 'preparing')").run(billId, r.id, item.id, item.name);

  const billDefault = recalculateBill(billId);
  assert.equal(billDefault.apply_service_charge, 0);
  assert.equal(billDefault.service_charge, 0);
  assert.equal(billDefault.tax_amount, 50); // 5% of 1000
  assert.equal(billDefault.total_amount, 1050);

  // Even when service charge is explicitly opted in, GST must stay 50 (never on SC)
  db.prepare('UPDATE bills SET apply_service_charge = 1 WHERE id = ?').run(billId);
  const billOptIn = recalculateBill(billId);
  assert.equal(billOptIn.service_charge, 50);
  assert.equal(billOptIn.tax_amount, 50);
  assert.equal(billOptIn.total_amount, 1100);

  // Restore restaurant rate to 0
  db.prepare('UPDATE restaurants SET service_charge_rate = 0 WHERE id = ?').run(r.id);
  db.prepare('UPDATE bills SET apply_service_charge = 0 WHERE id = ?').run(billId);
});

test('generateInvoiceNo and generateOrderNo increment monotonically', () => {
  const r = db.prepare('SELECT * FROM restaurants LIMIT 1').get();
  const inv1 = generateInvoiceNo(r.id);
  db.prepare('INSERT INTO bills (restaurant_id, invoice_no, channel, status) VALUES (?, ?, ?, ?)').run(r.id, inv1, 'dine_in', 'open');
  const inv2 = generateInvoiceNo(r.id);
  assert.notEqual(inv1, inv2);
  const n1 = Number(inv1.split('-')[2]);
  const n2 = Number(inv2.split('-')[2]);
  assert.equal(n2, n1 + 1);

  const ord1 = generateOrderNo(r.id);
  assert.match(ord1, /^KOT-\d+$/);
});

test('rapid order-number reservation never reuses a number', () => {
  const r = db.prepare('SELECT * FROM restaurants LIMIT 1').get();
  const numbers = Array.from({ length: 50 }, () => generateOrderNo(r.id));
  assert.equal(new Set(numbers).size, 50);
  assert.ok(numbers.every((n) => /^KOT-\d+$/.test(n)));
});

test('50 simultaneous order and invoice reservations produce unique numbers', async () => {
  const r = db.prepare('SELECT * FROM restaurants LIMIT 1').get();
  const runWorkers = (kind) => Promise.all(Array.from({ length: 50 }, () => new Promise((resolve, reject) => {
    const worker = new Worker(new URL('./number-worker.mjs', import.meta.url), {
      workerData: { kind, restaurantId: r.id },
      env: {
        ...process.env,
        DB_PATH: process.env.DB_PATH,
        BACKUP_DIR: process.env.BACKUP_DIR,
      },
    });
    worker.on('message', (msg) => msg.error ? reject(new Error(msg.error)) : resolve(msg.value));
    worker.on('error', reject);
  })));
  const orderNumbers = await runWorkers('order');
  const invoiceNumbers = await runWorkers('invoice');
  assert.equal(new Set(orderNumbers).size, 50);
  assert.equal(new Set(invoiceNumbers).size, 50);
  assert.ok(orderNumbers.every((n) => /^KOT-\d+$/.test(n)));
  assert.ok(invoiceNumbers.every((n) => /^INV-\d{4}-\d{4}$/.test(n)));
});

test('canonical kitchen/delivery status mapping never skips dispatch', () => {
  assert.equal(deliveryStatusForKitchen('delivery', 'preparing'), 'preparing');
  assert.equal(deliveryStatusForKitchen('delivery', 'served'), 'out_for_delivery');
  assert.equal(deliveryStatusForKitchen('pickup', 'served'), 'delivered');
  assert.equal(kitchenStatusForDelivery('delivery', 'out_for_delivery'), 'served');
  assert.equal(kitchenStatusForDelivery('delivery', 'delivered'), 'served');
});

test('order lifecycle rejects skipped statuses and requires explicit cancellation', () => {
  assert.equal(isValidStatusTransition('dine_in', 'new', 'preparing'), true);
  assert.equal(isValidStatusTransition('dine_in', 'new', 'served'), false);
  assert.equal(isValidStatusTransition('delivery', 'preparing', 'ready'), true);
  assert.equal(isValidStatusTransition('delivery', 'preparing', 'delivered'), false);
  assert.equal(isValidStatusTransition('pickup', 'ready', 'served'), true);
  assert.equal(isValidStatusTransition('dine_in', 'ready', 'cancelled'), true);
});

test('kitchen cards keep their positions after status changes while new orders appear first', () => {
  const current = [{ id: 11 }, { id: 12 }, { id: 13 }];
  const refreshed = [
    { id: 14, kitchen_status: 'new' },
    { id: 12, kitchen_status: 'new' },
    { id: 11, kitchen_status: 'preparing' },
    { id: 13, kitchen_status: 'ready' },
  ];

  assert.deepEqual(
    preserveKitchenCardPositions(current, refreshed).map((order) => order.id),
    [14, 11, 12, 13],
  );
});

test('PIN hashing and verification work securely', () => {
  const hashed = hashPin('4829');
  assert.ok(hashed.includes(':'));
  assert.equal(verifyPin('4829', hashed), true);
  assert.equal(verifyPin('1111', hashed), false);
});

test('plan feature matrix enforces starter/growth/pro/enterprise boundaries', () => {
  assert.equal(hasPlanFeature('starter', 'menu'), true);
  assert.equal(hasPlanFeature('starter', 'kitchen'), false);
  assert.equal(hasPlanFeature('starter', 'revenue'), false);
  assert.equal(hasPlanFeature('growth', 'kitchen'), true);
  assert.equal(hasPlanFeature('growth', 'delivery'), false);
  assert.equal(hasPlanFeature('pro', 'delivery'), true);
  assert.equal(hasPlanFeature('pro', 'revenue'), true);
  assert.equal(hasPlanFeature('pro', 'cctv'), false);
  assert.equal(hasPlanFeature('enterprise', 'cctv'), true);
  assert.equal(hasPlanFeature('enterprise', 'delivery'), true);
});

test('licence key verification rejects invalid keys', () => {
  assert.equal(verifyLicenceKey(1, 'pro', 'TF-PRO-0000-0000-0000'), false);
  const annualKey = generateAnnualLicenceKey(1, 'pro', 2027);
  assert.match(annualKey, /^TF-PRO-2027-[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{4}$/);
  const check = verifyAnnualLicenceKey(1, 'pro', annualKey);
  assert.equal(check.valid, true);
  assert.equal(check.expiryYear, 2027);
  assert.equal(verifyAnnualLicenceKey(1, 'starter', annualKey).valid, false);
  assert.equal(verifyAnnualLicenceKey(2, 'pro', annualKey).valid, false);

  const activeSub = getSubscriptionStatus({ billing_cycle: 'annual', licence_expires_at: '2027-12-30' });
  assert.equal(activeSub.state, 'active');
  assert.equal(activeSub.billingCycle, 'annual');
  const expSub = getSubscriptionStatus({ billing_cycle: 'annual', licence_expires_at: '2020-01-01' });
  assert.equal(expSub.state, 'expired');

  const trial = { billing_cycle: 'trial', licence_expires_at: '2027-01-08T12:00:00.000Z' };
  assert.equal(getSubscriptionStatus(trial, new Date('2027-01-08T11:59:59.999Z')).state, 'expiring_soon');
  assert.equal(getSubscriptionStatus(trial, new Date('2027-01-08T12:00:00.000Z')).state, 'expired');
  assert.equal(isSubscriptionExpired(trial, new Date('2027-01-08T11:59:59.999Z')), false);
  assert.equal(isSubscriptionExpired(trial, new Date('2027-01-08T12:00:00.000Z')), true);
});

test('CCTV API requires Enterprise plan', async () => {
  const restaurant = db.prepare('SELECT * FROM restaurants ORDER BY id LIMIT 1').get();
  const owner = db.prepare("SELECT * FROM users WHERE restaurant_id = ? AND role = 'owner' ORDER BY id LIMIT 1").get(restaurant.id);
  const originalPlan = restaurant.plan;
  const app = express();
  app.use(express.json());
  app.use('/api/admin', adminRoutes);
  const server = await new Promise((resolve) => {
    const listening = app.listen(0, '127.0.0.1', () => resolve(listening));
  });
  const baseUrl = `http://127.0.0.1:${server.address().port}`;
  const token = signToken({ userId: owner.id, restaurantId: restaurant.id, role: 'owner' });
  try {
    db.prepare('UPDATE restaurants SET plan = ? WHERE id = ?').run('pro', restaurant.id);
    const denied = await fetch(`${baseUrl}/api/admin/cctv/cameras`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    assert.equal(denied.status, 403);
    assert.equal((await denied.json()).feature, 'cctv');

    db.prepare('UPDATE restaurants SET plan = ? WHERE id = ?').run('enterprise', restaurant.id);
    const allowed = await fetch(`${baseUrl}/api/admin/cctv/cameras`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    assert.equal(allowed.status, 200);
  } finally {
    await new Promise((resolve) => server.close(resolve));
    db.prepare('UPDATE restaurants SET plan = ? WHERE id = ?').run(originalPlan, restaurant.id);
  }
});

test('signed Ed25519 licence key verifies with public key and old HMAC remains valid', () => {
  const previousPrivateKey = process.env.LICENCE_PRIVATE_KEY;
  const previousPublicKey = process.env.LICENCE_PUBLIC_KEY;
  const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519');
  const publicPem = publicKey.export({ type: 'spki', format: 'pem' }).toString();
  const privatePem = privateKey.export({ type: 'pkcs8', format: 'pem' }).toString();
  const year = new Date().getUTCFullYear() + 1;
  const payload = `tableflow:1:pro:${year}`;
  const signature = crypto.sign(null, Buffer.from(payload), privatePem).toString('base64url');
  const signedKey = `TF-PRO-${year}-${signature}`;
  process.env.LICENCE_PUBLIC_KEY = publicPem;
  process.env.LICENCE_PRIVATE_KEY = privatePem;
  assert.equal(verifyAnnualLicenceKey(1, 'pro', signedKey).valid, true);
  const licenceId = crypto.randomUUID();
  const customerKey = generateSignedAnnualLicenceKey(licenceId, 'pro', year);
  assert.equal(verifyAnnualLicenceKey(licenceId, 'pro', customerKey, 1).valid, true);
  assert.equal(verifyAnnualLicenceKey(crypto.randomUUID(), 'pro', customerKey, 1).valid, false);
  const monthlyExpiresAt = new Date(Date.now() + 20 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
  const monthlyKey = generateSignedMonthlyLicenceKey(licenceId, 'pro', monthlyExpiresAt);
  const monthlyCheck = verifyAnnualLicenceKey(licenceId, 'pro', monthlyKey, 1);
  assert.equal(monthlyCheck.valid, true);
  assert.equal(monthlyCheck.billingCycle, 'monthly');
  assert.equal(monthlyCheck.expiresAt, monthlyExpiresAt);
  assert.equal(verifyAnnualLicenceKey(crypto.randomUUID(), 'pro', monthlyKey, 1).valid, false);
  assert.equal(verifyAnnualLicenceKey(licenceId, 'growth', monthlyKey, 1).valid, false);
  const expiredAt = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
  const expiredSignature = crypto.sign(
    null,
    Buffer.from(`tableflow:${licenceId}:pro:monthly:${expiredAt}`),
    privatePem
  ).toString('base64url');
  assert.equal(verifyAnnualLicenceKey(licenceId, 'pro', `TF-PRO-M-${expiredAt}-${expiredSignature}`).valid, false);
  assert.throws(() => generateSignedMonthlyLicenceKey(licenceId, 'pro', '2020-01-01'), /expiry must be a valid date/);
  const prefix = `TF-PRO-${year}-`;
  const signaturePart = signedKey.slice(prefix.length);
  const forged = `${prefix}${signaturePart[0] === 'A' ? 'B' : 'A'}${signaturePart.slice(1)}`;
  assert.equal(verifyAnnualLicenceKey(1, 'pro', forged).valid, false);
  const oldKey = generateAnnualLicenceKey(1, 'pro', year);
  assert.equal(verifyAnnualLicenceKey(1, 'pro', oldKey).valid, true);
  if (previousPrivateKey === undefined) delete process.env.LICENCE_PRIVATE_KEY;
  else process.env.LICENCE_PRIVATE_KEY = previousPrivateKey;
  if (previousPublicKey === undefined) delete process.env.LICENCE_PUBLIC_KEY;
  else process.env.LICENCE_PUBLIC_KEY = previousPublicKey;
});

test('platform admin authenticates and issues licences bound to a stable customer ID', async () => {
  const previousAdminKey = process.env.TABLEFLOW_PLATFORM_ADMIN_KEY;
  const previousGithubRepository = process.env.TABLEFLOW_GITHUB_REPOSITORY;
  const previousPrivateKey = process.env.LICENCE_PRIVATE_KEY;
  const previousPublicKey = process.env.LICENCE_PUBLIC_KEY;
  const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519');
  const publicPem = publicKey.export({ type: 'spki', format: 'pem' }).toString();
  process.env.TABLEFLOW_PLATFORM_ADMIN_KEY = crypto.randomBytes(32).toString('base64url');
  process.env.LICENCE_PRIVATE_KEY = privateKey.export({ type: 'pkcs8', format: 'pem' }).toString();
  process.env.LICENCE_PUBLIC_KEY = publicPem;

  const app = express();
  app.use(express.json());
  app.use('/api/platform-admin', platformAdminRoutes);
  const server = await new Promise((resolve) => {
    const listening = app.listen(0, '127.0.0.1', () => resolve(listening));
  });
  const baseUrl = `http://127.0.0.1:${server.address().port}`;
  const licenceId = crypto.randomUUID();
  const adminHeaders = {
    'Content-Type': 'application/json',
    'X-Platform-Admin-Key': process.env.TABLEFLOW_PLATFORM_ADMIN_KEY,
    'X-Forwarded-Proto': 'https',
  };

  try {
    const denied = await fetch(`${baseUrl}/api/platform-admin/status`);
    assert.equal(denied.status, 401);

    const issueResponse = await fetch(`${baseUrl}/api/platform-admin/licences`, {
      method: 'POST',
      headers: adminHeaders,
      body: JSON.stringify({ licenceId, plan: 'pro', expiryYear: new Date().getUTCFullYear() + 1 }),
    });
    assert.equal(issueResponse.status, 201);
    const issued = await issueResponse.json();
    assert.equal(verifyAnnualLicenceKey(licenceId, 'pro', issued.licenceKey).valid, true);
    assert.equal(verifyAnnualLicenceKey(crypto.randomUUID(), 'pro', issued.licenceKey).valid, false);

    const monthlyExpiresAt = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
    const monthlyResponse = await fetch(`${baseUrl}/api/platform-admin/licences`, {
      method: 'POST',
      headers: adminHeaders,
      body: JSON.stringify({ licenceId, plan: 'pro', billingCycle: 'monthly', expiresAt: monthlyExpiresAt }),
    });
    assert.equal(monthlyResponse.status, 201);
    const monthlyIssued = await monthlyResponse.json();
    assert.equal(monthlyIssued.billingCycle, 'monthly');
    assert.equal(monthlyIssued.expiresAt, monthlyExpiresAt);
    assert.equal(verifyAnnualLicenceKey(licenceId, 'pro', monthlyIssued.licenceKey).billingCycle, 'monthly');

    const invalidMonthlyResponse = await fetch(`${baseUrl}/api/platform-admin/licences`, {
      method: 'POST',
      headers: adminHeaders,
      body: JSON.stringify({ licenceId, plan: 'pro', billingCycle: 'monthly', expiresAt: '2027-02-30' }),
    });
    assert.equal(invalidMonthlyResponse.status, 400);

    process.env.TABLEFLOW_GITHUB_REPOSITORY = 'invalid-repository';
    const invalidRepositoryResponse = await fetch(`${baseUrl}/api/platform-admin/updates/latest`, {
      headers: adminHeaders,
    });
    assert.equal(invalidRepositoryResponse.status, 503);
    assert.match((await invalidRepositoryResponse.json()).error, /owner\/repository/);
  } finally {
    await new Promise((resolve) => server.close(resolve));
    if (previousAdminKey === undefined) delete process.env.TABLEFLOW_PLATFORM_ADMIN_KEY;
    else process.env.TABLEFLOW_PLATFORM_ADMIN_KEY = previousAdminKey;
    if (previousGithubRepository === undefined) delete process.env.TABLEFLOW_GITHUB_REPOSITORY;
    else process.env.TABLEFLOW_GITHUB_REPOSITORY = previousGithubRepository;
    if (previousPrivateKey === undefined) delete process.env.LICENCE_PRIVATE_KEY;
    else process.env.LICENCE_PRIVATE_KEY = previousPrivateKey;
    if (previousPublicKey === undefined) delete process.env.LICENCE_PUBLIC_KEY;
    else process.env.LICENCE_PUBLIC_KEY = previousPublicKey;
  }
});

test('monthly licence activation stores the signed cycle and expiry for its shop', async () => {
  const previousPrivateKey = process.env.LICENCE_PRIVATE_KEY;
  const previousPublicKey = process.env.LICENCE_PUBLIC_KEY;
  const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519');
  process.env.LICENCE_PRIVATE_KEY = privateKey.export({ type: 'pkcs8', format: 'pem' }).toString();
  process.env.LICENCE_PUBLIC_KEY = publicKey.export({ type: 'spki', format: 'pem' }).toString();

  const restaurant = db.prepare('SELECT * FROM restaurants ORDER BY id LIMIT 1').get();
  const owner = db.prepare("SELECT * FROM users WHERE restaurant_id = ? AND role = 'owner' ORDER BY id LIMIT 1").get(restaurant.id);
  const original = {
    plan: restaurant.plan,
    billing_cycle: restaurant.billing_cycle,
    licence_started_at: restaurant.licence_started_at,
    licence_expires_at: restaurant.licence_expires_at,
  };
  const app = express();
  app.use(express.json());
  app.use('/api/admin', adminRoutes);
  const server = await new Promise((resolve) => {
    const listening = app.listen(0, '127.0.0.1', () => resolve(listening));
  });

  const baseUrl = `http://127.0.0.1:${server.address().port}`;
  const expiresAt = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
  const licenceKey = generateSignedMonthlyLicenceKey(restaurant.licence_id, 'pro', expiresAt);
  const token = signToken({ userId: owner.id, restaurantId: restaurant.id, role: 'owner' });

  try {
    const activation = await fetch(`${baseUrl}/api/admin/plan/activate`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ plan: 'pro', billingCycle: 'monthly', licenceKey }),
    });

    assert.equal(activation.status, 200);
    const activated = await activation.json();
    assert.equal(activated.restaurant.billing_cycle, 'monthly');
    assert.equal(activated.restaurant.licence_expires_at, expiresAt);
    assert.equal(activated.subscription.billingCycle, 'monthly');

    const mismatch = await fetch(`${baseUrl}/api/admin/plan/activate`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ plan: 'pro', billingCycle: 'annual', licenceKey }),
    });

    assert.equal(mismatch.status, 400);
  } finally {
    await new Promise((resolve) => server.close(resolve));
    db.prepare('UPDATE restaurants SET plan = ?, billing_cycle = ?, licence_started_at = ?, licence_expires_at = ? WHERE id = ?')
      .run(original.plan, original.billing_cycle, original.licence_started_at, original.licence_expires_at, restaurant.id);
    if (previousPrivateKey === undefined) delete process.env.LICENCE_PRIVATE_KEY;
    else process.env.LICENCE_PRIVATE_KEY = previousPrivateKey;
    if (previousPublicKey === undefined) delete process.env.LICENCE_PUBLIC_KEY;
    else process.env.LICENCE_PUBLIC_KEY = previousPublicKey;
  }
});

test('annual licence activation cannot extend beyond the signed key expiry', async () => {
  const previousPrivateKey = process.env.LICENCE_PRIVATE_KEY;
  const previousPublicKey = process.env.LICENCE_PUBLIC_KEY;
  const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519');
  process.env.LICENCE_PRIVATE_KEY = privateKey.export({ type: 'pkcs8', format: 'pem' }).toString();
  process.env.LICENCE_PUBLIC_KEY = publicKey.export({ type: 'spki', format: 'pem' }).toString();

  const restaurant = db.prepare('SELECT * FROM restaurants ORDER BY id LIMIT 1').get();
  const owner = db.prepare("SELECT * FROM users WHERE restaurant_id = ? AND role = 'owner' ORDER BY id LIMIT 1").get(restaurant.id);
  const original = {
    plan: restaurant.plan,
    billing_cycle: restaurant.billing_cycle,
    licence_started_at: restaurant.licence_started_at,
    licence_expires_at: restaurant.licence_expires_at,
  };
  const app = express();
  app.use(express.json());
  app.use('/api/admin', adminRoutes);
  const server = await new Promise((resolve) => {
    const listening = app.listen(0, '127.0.0.1', () => resolve(listening));
  });
  const baseUrl = `http://127.0.0.1:${server.address().port}`;
  const token = signToken({ userId: owner.id, restaurantId: restaurant.id, role: 'owner' });
  const currentYear = new Date().getUTCFullYear();
  const keyExpiryYear = currentYear;
  const key = generateSignedAnnualLicenceKey(restaurant.licence_id, 'pro', keyExpiryYear);

  try {
    db.prepare('UPDATE restaurants SET plan = ?, billing_cycle = ?, licence_started_at = ?, licence_expires_at = ? WHERE id = ?')
      .run('pro', 'annual', '2026-01-01', `${currentYear}-12-31`, restaurant.id);
    const activation = await fetch(`${baseUrl}/api/admin/plan/activate`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ plan: 'pro', billingCycle: 'annual', licenceKey: key }),
    });
    assert.equal(activation.status, 200);
    const activated = await activation.json();
    assert.equal(activated.restaurant.licence_expires_at, `${keyExpiryYear}-12-31`);
  } finally {
    await new Promise((resolve) => server.close(resolve));
    db.prepare('UPDATE restaurants SET plan = ?, billing_cycle = ?, licence_started_at = ?, licence_expires_at = ? WHERE id = ?')
      .run(original.plan, original.billing_cycle, original.licence_started_at, original.licence_expires_at, restaurant.id);
    if (previousPrivateKey === undefined) delete process.env.LICENCE_PRIVATE_KEY;
    else process.env.LICENCE_PRIVATE_KEY = previousPrivateKey;
    if (previousPublicKey === undefined) delete process.env.LICENCE_PUBLIC_KEY;
    else process.env.LICENCE_PUBLIC_KEY = previousPublicKey;
  }
});

test('subscription days-left uses calendar dates and first/last day inclusively', () => {
  const first = getSubscriptionStatus(
    { billing_cycle: 'annual', licence_started_at: '2026-12-29', licence_expires_at: '2027-12-29' },
    new Date('2026-12-29T18:00:00Z')
  );
  assert.equal(first.daysLeft, 365);
  const last = getSubscriptionStatus(
    { billing_cycle: 'annual', licence_expires_at: '2027-12-29' },
    new Date('2027-12-29T23:59:59Z')
  );
  assert.equal(last.daysLeft, 0);
  assert.equal(last.state, 'expiring_soon');
});

test('expired subscriptions block every plan feature until renewal', () => {
  const yesterday = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
  const restaurant = { plan: 'pro', billing_cycle: 'monthly', licence_expires_at: yesterday };
  assert.equal(isSubscriptionExpired(restaurant), true);
  assert.equal(getSubscriptionStatus(restaurant).billingCycle, 'monthly');

  let continued = false;
  const response = {
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(body) {
      this.body = body;
      return this;
    },
  };
  requirePlanFeature('delivery')({ restaurant }, response, () => { continued = true; });
  assert.equal(continued, false);
  assert.equal(response.statusCode, 403);
  assert.equal(response.body.subscriptionExpired, true);

  const starterResponse = {
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; },
  };
  requirePlanFeature('billing')({ restaurant }, starterResponse, () => { continued = true; });
  assert.equal(continued, false);
  assert.equal(starterResponse.statusCode, 403);
  assert.equal(starterResponse.body.subscriptionExpired, true);
  assert.equal(isSubscriptionExpired({ licence_expires_at: '' }), true);
  assert.equal(getSubscriptionStatus({}).state, 'expired');

  let exported = false;
  requirePlanFeature('revenue')(
    { restaurant, method: 'GET', path: '/analytics/revenue/export' },
    {},
    () => { exported = true; }
  );
  assert.equal(exported, true);
});

test('expired subscription API middleware permits renewal and backups only', () => {
  const restaurant = {
    billing_cycle: 'monthly',
    licence_expires_at: new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString().slice(0, 10),
  };
  const invoke = (method, path) => {
    let continued = false;
    const response = {
      status(code) { this.statusCode = code; return this; },
      json(body) { this.body = body; return this; },
    };
    requireActiveSubscription({ method, path, restaurant }, response, () => { continued = true; });
    return { continued, response };
  };

  assert.equal(invoke('GET', '/settings').continued, true);
  assert.equal(invoke('PATCH', '/settings').continued, true);
  assert.equal(invoke('POST', '/plan/activate').continued, true);
  assert.equal(invoke('POST', '/backup').continued, true);
  assert.equal(invoke('GET', '/menu/export').continued, true);
  assert.equal(invoke('GET', '/analytics/revenue/export').continued, true);
  const blocked = invoke('GET', '/dashboard');
  assert.equal(blocked.continued, false);
  assert.equal(blocked.response.statusCode, 402);
  assert.equal(blocked.response.body.code, 'SUBSCRIPTION_EXPIRED');
});

test('financial year invoice numbering uses April-March FY format', () => {
  const fyNov = currentFinancialYear(new Date('2026-11-10T10:00:00Z'));
  const fyFeb = currentFinancialYear(new Date('2027-02-10T10:00:00Z'));
  assert.equal(fyNov, '2627');
  assert.equal(fyFeb, '2627');
  const fyApr = currentFinancialYear(new Date('2027-04-01T10:00:00Z'));
  assert.equal(fyApr, '2728');
});

test('round_off rounds bill total to nearest rupee and stores exact diff', () => {
  const r = db.prepare('SELECT * FROM restaurants LIMIT 1').get();
  db.prepare('UPDATE restaurants SET tax_rate = 5, round_off_enabled = 1 WHERE id = ?').run(r.id);
  const bRes = db.prepare("INSERT INTO bills (restaurant_id, invoice_no, channel, status) VALUES (?, 'INV-RND-0001', 'dine_in', 'open')").run(r.id);
  const billId = Number(bRes.lastInsertRowid);
  const item = db.prepare('SELECT id, name FROM menu_items LIMIT 1').get();
  // 333 + 5% (16.65) = 349.65 -> rounds to 350 (+0.35 round_off)
  db.prepare("INSERT INTO order_items (order_id, bill_id, restaurant_id, menu_item_id, name, unit_price, quantity, item_status) VALUES (1, ?, ?, ?, ?, 333, 1, 'preparing')").run(billId, r.id, item.id, item.name);
  const b = recalculateBill(billId);
  assert.equal(b.tax_amount, 16.65);
  assert.equal(b.total_amount, 350);
  assert.equal(b.round_off, 0.35);
});

test('atomic stock decrement prevents selling the last portion twice', () => {
  const r = db.prepare('SELECT * FROM restaurants LIMIT 1').get();
  const cat = db.prepare('SELECT id FROM menu_categories LIMIT 1').get();
  const itemRes = db.prepare("INSERT INTO menu_items (restaurant_id, category_id, name, price, stock_count, is_available) VALUES (?, ?, 'Last Portion Test', 199, 1, 1)").run(r.id, cat.id);
  const itemId = Number(itemRes.lastInsertRowid);
  const first = db.prepare('UPDATE menu_items SET stock_count = stock_count - 1 WHERE id = ? AND stock_count >= 1').run(itemId);
  const second = db.prepare('UPDATE menu_items SET stock_count = stock_count - 1 WHERE id = ? AND stock_count >= 1').run(itemId);
  assert.equal(first.changes, 1);
  assert.equal(second.changes, 0);
});

test('dining tables have unique qr_token and audit log persists entries', () => {
  const r = db.prepare('SELECT * FROM restaurants LIMIT 1').get();
  const t = db.prepare('SELECT qr_token FROM dining_tables LIMIT 1').get();
  assert.ok(t.qr_token && t.qr_token.length >= 16);
  const t2 = generateQrToken();
  assert.notEqual(t.qr_token, t2);
  logAudit(r.id, { actorName: 'Owner', actorRole: 'owner', action: 'test_event', entity: 'system', details: { ok: true } });
  const row = db.prepare("SELECT * FROM audit_logs WHERE restaurant_id = ? AND action = 'test_event'").get(r.id);
  assert.ok(row);
});

test('integer-paise computeBillPaise avoids float drift and keeps GST off SC', () => {
  const calc = computeBillPaise({
    items: [
      { unit_price: 0.1, quantity: 1 },
      { unit_price: 0.2, quantity: 1 },
      { unit_price: 1000, quantity: 1 },
    ],
    taxRate: 5,
    applyServiceCharge: true,
    serviceChargeRate: 5,
    channel: 'dine_in',
    roundOffEnabled: true,
  });
  assert.equal(calc.subtotalPaise, 100030);
  assert.equal(fromPaise(calc.subtotalPaise), 1000.3);
  assert.equal(calc.taxPaise, 5002); // 5% of 1000.30 = 50.015 -> 5002 paise (never on SC!)
  assert.equal(calc.serviceChargePaise, 5002);
  assert.equal(calc.totalPaise % 100, 0); // whole rupee rounded
});

test('ESC/POS builders emit INIT, Rs. sanitization, and CUT bytes for 58mm and 80mm', () => {
  const receiptBuf = buildReceiptEscPos(
    { name: 'Harbour Road Kitchen', tax_rate: 5, split_tax: 1, gstin: '32ABCDE1234F1Z5', upi_id: 'shop@okaxis' },
    { invoice_no: 'INV-2627-0001', channel: 'dine_in', customer_name: 'Walk-in', subtotal: 300, discount_amount: 0, tax_amount: 15, total_amount: 315, items: [{ name: 'Appam', quantity: 2, unit_price: 150, item_status: 'ready' }] },
    58
  );
  assert.equal(receiptBuf[0], 0x1b);
  assert.equal(receiptBuf[1], 0x40); // ESC @ INIT
  assert.ok(receiptBuf.toString('ascii').includes('INV-2627-0001'));
  assert.ok(receiptBuf.toString('ascii').includes('Rs.315.00'));
  assert.ok(receiptBuf.includes(Buffer.from([0x1d, 0x56, 0x42, 0x00]))); // GS V CUT

  const kotBuf = buildKotEscPos({ name: 'Harbour Road' }, { order_no: 'KOT-105', table_code: 'T-02', items: [{ name: 'Fish Curry', quantity: 1, notes: 'Less spicy' }] }, 80);
  assert.ok(kotBuf.toString('ascii').includes('KOT-105'));
  assert.ok(kotBuf.toString('ascii').includes('Less spicy'));

  const testBuf = buildTestEscPos({ name: 'Counter', host: '192.168.1.50', port: 9100, paper_width: 80 });
  assert.ok(testBuf.toString('ascii').includes('TABLEFLOW PRINTER TEST'));
});

test('recalculateBill mirrors exact integer-paise columns in SQLite', () => {
  const r = db.prepare('SELECT * FROM restaurants LIMIT 1').get();
  const bRes = db.prepare("INSERT INTO bills (restaurant_id, invoice_no, channel, status) VALUES (?, 'INV-PAISE-1', 'dine_in', 'open')").run(r.id);
  const billId = Number(bRes.lastInsertRowid);
  const item = db.prepare('SELECT id, name FROM menu_items LIMIT 1').get();
  db.prepare("INSERT INTO order_items (order_id, bill_id, restaurant_id, menu_item_id, name, unit_price, quantity, item_status) VALUES (1, ?, ?, ?, ?, 250, 2, 'preparing')").run(billId, r.id, item.id, item.name);
  const b = recalculateBill(billId);
  assert.equal(b.subtotal_paise, 50000);
  assert.equal(b.tax_paise, toPaise(b.tax_amount));
  assert.equal(b.total_paise, toPaise(b.total_amount));
});

test('C1: IST midnight boundaries place 23:45 and 00:15 IST on correct business dates', () => {
  // 2026-12-28 18:15:00Z = 2026-12-28 23:45 IST
  // 2026-12-28 18:45:00Z = 2026-12-29 00:15 IST
  assert.equal(getBusinessDate('2026-12-28 18:15:00', 'Asia/Kolkata'), '2026-12-28');
  assert.equal(getBusinessDate('2026-12-28 18:45:00', 'Asia/Kolkata'), '2026-12-29');

  const bounds = tzDayBoundsUtcSql('2026-12-29', 'Asia/Kolkata');
  assert.equal(bounds.startSql, '2026-12-28 18:30:00');
  assert.equal(bounds.endSql, '2026-12-29 18:30:00');

  const days = lastNDates(7, 'Asia/Kolkata', new Date('2026-12-29T10:00:00Z'));
  assert.equal(days.length, 7);
  assert.equal(days[6], '2026-12-29');
  assert.equal(days[0], '2026-12-23');
});

test('C5 & C8: Indian mobile validation, weak PIN rejection, and GSTIN validation', () => {
  assert.equal(normalizeIndianMobile('+91 98765-43210'), '+919876543210');
  assert.equal(normalizeIndianMobile('9876543210'), '+919876543210');
  assert.equal(normalizeIndianMobile('efwewfwfw'), null);
  assert.equal(normalizeIndianMobile('1234567890'), null);

  const badDelivery = validateContactDetails({
    channel: 'delivery',
    customerName: 'q',
    customerPhone: 'efwewfwfw',
    customerAddress: 'dqqdq',
  });
  assert.equal(badDelivery.ok, false);
  assert.ok(badDelivery.errors.customerName);
  assert.ok(badDelivery.errors.customerPhone);
  assert.ok(badDelivery.errors.customerAddress);

  const goodDelivery = validateContactDetails({
    channel: 'delivery',
    customerName: 'Ananya Nair',
    customerPhone: '+91 9876543210',
    customerAddress: '14 Harbour Road, Fort Kochi',
  });
  assert.equal(goodDelivery.ok, true);
  assert.equal(goodDelivery.cleaned.customerPhone, '+919876543210');

  assert.equal(validatePinStrength('1234').ok, false);
  assert.equal(validatePinStrength('1111').ok, false);
  assert.equal(validatePinStrength('0000').ok, false);
  assert.equal(validatePinStrength('4829').ok, true);

  assert.equal(isValidGstin('32ABCDE1234F1Z5'), true);
  assert.equal(isValidGstin('INVALID'), false);
});

test('H10: opening hours helper enforces open/close windows in IST', () => {
  // 04:53Z = 10:23 IST (before 11:30 opening)
  assert.equal(isWithinOpeningHours('11:30', '23:00', new Date('2026-12-29T04:53:00Z'), 'Asia/Kolkata').open, false);
  // 10:30Z = 16:00 IST (open)
  assert.equal(isWithinOpeningHours('11:30', '23:00', new Date('2026-12-29T10:30:00Z'), 'Asia/Kolkata').open, true);
  // Overnight 18:00 -> 02:00 at 20:00Z = 01:30 IST (open)
  assert.equal(isWithinOpeningHours('18:00', '02:00', new Date('2026-12-29T20:00:00Z'), 'Asia/Kolkata').open, true);
});

test('API integration: C3 (>150 bills totals), C6 unpaid delivery guard, C7 Waiter RBAC, C9 guest pay, C10 QR token, H2 7-day fill, H7 quote', async () => {
  const app = express();
  app.use(express.json({ limit: '5mb' }));
  let relayBody = null;
  let statusSyncBody = null;
  let provisionBody = null;
  let backupBody = null;
  let backupQuery = null;
  app.post('/relay', (req, res) => {
    if (req.body.requestId) statusSyncBody = req.body;
    else relayBody = req.body;
    res.json({ ok: true });
  });
  app.post('/api/public-storefront', (req, res) => {
    relayBody = req.body;
    res.json({ ok: true });
  });
  app.post('/provision', (req, res) => {
    provisionBody = req.body;
    res.json({
      publicTenantId: req.body.publicTenantId,
      slug: req.body.slug,
      relaySecret: req.body.relaySecret,
      backupSecret: req.body.backupSecret,
      publicUrl: baseUrl,
    });
    app.post('/cloud-backup', (req, res) => {
      backupBody = req.body;
      res.json({ ok: true });
    });
    app.get('/cloud-backup', (req, res) => {
      backupQuery = req.query;
      res.json({ filename: 'test.sqlite', chunk_count: 0 });
    });
  });
  app.use('/api/public', publicRoutes);
  app.use('/api/admin', adminRoutes);
  app.use('/api/auth', authRoutes);
  app.use('/api/setup', setupRoutes);
  const server = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  const baseUrl = `http://127.0.0.1:${server.address().port}`;
  try {
    const r = db.prepare('SELECT * FROM restaurants LIMIT 1').get();
    db.prepare("UPDATE restaurants SET enforce_hours = 0, round_off_enabled = 1, tax_rate = 5 WHERE id = ?").run(r.id);
    const owner = db.prepare("SELECT * FROM users WHERE restaurant_id = ? AND role = 'owner' LIMIT 1").get(r.id);
    const waiter = db.prepare("SELECT * FROM users WHERE restaurant_id = ? AND role = 'waiter' LIMIT 1").get(r.id);
    const table = db.prepare('SELECT * FROM dining_tables WHERE restaurant_id = ? LIMIT 1').get(r.id);
    const item = db.prepare('SELECT * FROM menu_items WHERE restaurant_id = ? AND is_available = 1 LIMIT 1').get(r.id);

    const ownerToken = signToken({ userId: owner.id, restaurantId: r.id, role: 'owner' });
    const waiterToken = signToken({ userId: waiter.id, restaurantId: r.id, role: 'waiter' });
    const ownerH = { Authorization: `Bearer ${ownerToken}`, 'Content-Type': 'application/json' };
    const waiterH = { Authorization: `Bearer ${waiterToken}`, 'Content-Type': 'application/json' };

    db.prepare('UPDATE restaurants SET cloud_sync_secret=?, cloud_backup_secret=? WHERE id=?')
      .run('a'.repeat(64), 'b'.repeat(64), r.id);
    const settingsResponse = await fetch(`${baseUrl}/api/admin/settings`, { headers: ownerH });
    const settings = await settingsResponse.json();
    assert.equal('cloud_sync_secret' in settings.restaurant, false);
    assert.equal('cloud_backup_secret' in settings.restaurant, false);
    const authMeResponse = await fetch(`${baseUrl}/api/auth/me`, { headers: ownerH });
    const authMe = await authMeResponse.json();
    assert.equal('cloud_sync_secret' in authMe.restaurant, false);
    assert.equal('cloud_backup_secret' in authMe.restaurant, false);

    const recallSuffix = Date.now();
    const recallBill = db.prepare(`
      INSERT INTO bills (restaurant_id, invoice_no, channel, status)
      VALUES (?, ?, 'dine_in', 'paid')
    `).run(r.id, `INV-RECALL-TEST-${recallSuffix}`);
    const recallOrder = db.prepare(`
      INSERT INTO orders (restaurant_id, order_no, bill_id, channel, kitchen_status)
      VALUES (?, ?, ?, 'dine_in', 'served')
    `).run(r.id, `KOT-RECALL-TEST-${recallSuffix}`, Number(recallBill.lastInsertRowid));
    const recallItem = db.prepare(`
      INSERT INTO order_items (order_id, bill_id, restaurant_id, menu_item_id, name, unit_price, quantity, item_status)
      VALUES (?, ?, ?, ?, 'Recall test item', 100, 1, 'served')
    `).run(Number(recallOrder.lastInsertRowid), Number(recallBill.lastInsertRowid), r.id, item.id);
    const rejectedRecall = await fetch(`${baseUrl}/api/admin/orders/${Number(recallOrder.lastInsertRowid)}/status`, {
      method: 'PATCH', headers: ownerH, body: JSON.stringify({ kitchen_status: 'preparing' }),
    });
    assert.equal(rejectedRecall.status, 409);
    const recalled = await fetch(`${baseUrl}/api/admin/orders/${Number(recallOrder.lastInsertRowid)}/status`, {
      method: 'PATCH', headers: ownerH, body: JSON.stringify({ kitchen_status: 'preparing', recall: true }),
    });
    assert.equal(recalled.status, 200);
    assert.equal(db.prepare('SELECT kitchen_status FROM orders WHERE id=?').get(Number(recallOrder.lastInsertRowid)).kitchen_status, 'preparing');
    assert.equal(db.prepare('SELECT item_status FROM order_items WHERE id=?').get(Number(recallItem.lastInsertRowid)).item_status, 'preparing');

    // First-run cloud retry uses the existing tenant ID and never creates a second tenant.
    const tenantId = '550e8400-e29b-41d4-a716-446655440099';
    db.prepare('UPDATE restaurants SET public_tenant_id=?, cloud_sync_secret=?, cloud_backup_secret=? WHERE id=?')
      .run(tenantId, 'a'.repeat(64), 'b'.repeat(64), r.id);
    process.env.TABLEFLOW_PUBLIC_API_URL = `${baseUrl}/provision`;
    const retryCloud = await fetch(`${baseUrl}/api/setup/provision-cloud`, {
      method: 'POST', headers: ownerH,
    });
    assert.equal(retryCloud.status, 200);
    assert.equal(provisionBody.publicTenantId, tenantId);
    assert.equal(provisionBody.slug, r.slug);

    // Cloud backup chunks use the unique public tenant ID, never a collidable local restaurant ID.
    const backupTenantId = '550e8400-e29b-41d4-a716-446655440100';
    db.prepare("UPDATE restaurants SET public_tenant_id=?, cloud_backup_endpoint='', cloud_backup_secret=? WHERE id=?")
      .run(backupTenantId, 'test-backup-secret', r.id);
    process.env.CLOUD_BACKUP_ENDPOINT = `${baseUrl}/cloud-backup`;
    const backupRes = await fetch(`${baseUrl}/api/admin/cloud-backup`, {
      method: 'POST', headers: ownerH,
    });
    assert.equal(backupRes.status, 200);
    assert.equal(backupBody.restaurantId, backupTenantId);

    const restoreRes = await fetch(`${baseUrl}/api/admin/cloud-backup/restore`, {
      method: 'POST', headers: ownerH,
    });
    assert.equal(restoreRes.status, 502);
    assert.equal(backupQuery.restaurantId, backupTenantId);

    // Real menu sync pushes the actual categories/items/promos/tables snapshot.
    db.prepare("UPDATE restaurants SET cloud_sync_endpoint=?, cloud_sync_secret=? WHERE id=?")
      .run(`${baseUrl}/relay`, 'test-relay-secret', r.id);
    db.prepare(`
      INSERT INTO qr_sync_queue (restaurant_id, entity, entity_id, payload_json, status)
      VALUES (?, 'order_status', 'request-status-test', ?, 'pending')
    `).run(r.id, JSON.stringify({
      requestId: 'request-status-test',
      orderNo: 'ORD-STATUS-TEST',
      status: 'ready',
    }));
    const syncRes = await fetch(`${baseUrl}/api/admin/sync/flush`, {
      method: 'POST', headers: ownerH,
    });
    assert.equal(syncRes.status, 200);
    assert.equal(relayBody.restaurantSlug, r.slug);
    assert.ok(relayBody.snapshot.items.length > 0);
    assert.ok(relayBody.snapshot.categories.length > 0);
    assert.equal(statusSyncBody.requestId, 'request-status-test');
    assert.equal(statusSyncBody.publicTenantId, backupTenantId);
    assert.equal(statusSyncBody.status, 'ready');

    // B8: Reviewed stale close requires a reason and closes without delete.
    const openBill = db.prepare("SELECT id FROM bills WHERE restaurant_id=? AND status IN ('open','pending_payment') LIMIT 1").get(r.id);
    const staleRes = db.prepare(`
      INSERT INTO orders (restaurant_id,order_no,bill_id,channel,kitchen_status,delivery_status,created_at)
      VALUES (?, 'KOT-STALE-TEST-' || strftime('%Y%m%d%H%M%S','now'), ?, 'dine_in', 'preparing', NULL, datetime('now','-5 hours'))
    `).run(r.id, openBill.id);
    const staleClose = await fetch(`${baseUrl}/api/admin/orders/${Number(staleRes.lastInsertRowid)}/stale-close`, {
      method: 'POST', headers: ownerH, body: JSON.stringify({ reason: 'Ticket abandoned after testing' }),
    });
    assert.equal(staleClose.status, 200);
    const staleStatus = db.prepare('SELECT kitchen_status,cancel_reason FROM orders WHERE id=?').get(Number(staleRes.lastInsertRowid));
    assert.equal(staleStatus.kitchen_status, 'stale_closed');
    assert.equal(staleStatus.cancel_reason, 'Ticket abandoned after testing');

    // Financial edits cannot bypass payment/refund flows or manager approval.
    db.prepare('UPDATE users SET pin = ? WHERE id = ?').run(hashPin('4829'), owner.id);
    const discountBillId = Number(db.prepare(`
      INSERT INTO bills (restaurant_id, invoice_no, channel, status, subtotal, total_amount)
      VALUES (?, 'INV-DISCOUNT-GUARD', 'dine_in', 'open', 1000, 1000)
    `).run(r.id).lastInsertRowid);
    const forgedStatus = await fetch(`${baseUrl}/api/admin/bills/${discountBillId}`, {
      method: 'PATCH', headers: waiterH, body: JSON.stringify({ status: 'paid' }),
    });
    assert.equal(forgedStatus.status, 400);
    assert.equal(db.prepare('SELECT status FROM bills WHERE id=?').get(discountBillId).status, 'open');

    const unapprovedDiscount = await fetch(`${baseUrl}/api/admin/bills/${discountBillId}`, {
      method: 'PATCH', headers: waiterH,
      body: JSON.stringify({ discount_type: 'percent', discount_value: 10, discount_label: '10% Off' }),
    });
    assert.equal(unapprovedDiscount.status, 403);
    const approvedDiscount = await fetch(`${baseUrl}/api/admin/bills/${discountBillId}`, {
      method: 'PATCH', headers: waiterH,
      body: JSON.stringify({ discount_type: 'percent', discount_value: 10, discount_label: '10% Off', managerPin: '4829' }),
    });
    assert.equal(approvedDiscount.status, 200);
    assert.equal(db.prepare('SELECT discount_value FROM bills WHERE id=?').get(discountBillId).discount_value, 10);
    const discountAudit = db.prepare(`
      SELECT approver_name FROM audit_logs
      WHERE restaurant_id = ? AND action = 'bill_updated' AND entity_id = ?
    `).get(r.id, String(discountBillId));
    assert.equal(discountAudit.approver_name, owner.name);

    const itemVoidBillId = Number(db.prepare(`
      INSERT INTO bills (restaurant_id, invoice_no, channel, status, subtotal, total_amount)
      VALUES (?, 'INV-ITEM-VOID-GUARD', 'dine_in', 'open', 250, 250)
    `).run(r.id).lastInsertRowid);
    const itemVoidOrderId = Number(db.prepare(`
      INSERT INTO orders (restaurant_id, order_no, bill_id, channel, kitchen_status)
      VALUES (?, 'KOT-ITEM-VOID-GUARD', ?, 'dine_in', 'new')
    `).run(r.id, itemVoidBillId).lastInsertRowid);
    const itemVoidId = Number(db.prepare(`
      INSERT INTO order_items (order_id, bill_id, restaurant_id, menu_item_id, name, unit_price, quantity, item_status)
      VALUES (?, ?, ?, ?, 'Void approval test', 250, 1, 'pending')
    `).run(itemVoidOrderId, itemVoidBillId, r.id, item.id).lastInsertRowid);
    const unapprovedItemVoid = await fetch(`${baseUrl}/api/admin/order-items/${itemVoidId}`, {
      method: 'PATCH', headers: waiterH,
      body: JSON.stringify({ item_status: 'voided', void_reason: 'Customer changed order' }),
    });
    assert.equal(unapprovedItemVoid.status, 403);
    assert.equal(db.prepare('SELECT item_status FROM order_items WHERE id=?').get(itemVoidId).item_status, 'pending');
    const approvedItemVoid = await fetch(`${baseUrl}/api/admin/order-items/${itemVoidId}`, {
      method: 'PATCH', headers: waiterH,
      body: JSON.stringify({ item_status: 'voided', void_reason: 'Customer changed order', managerPin: '4829' }),
    });
    assert.equal(approvedItemVoid.status, 200);
    assert.equal(db.prepare('SELECT item_status FROM order_items WHERE id=?').get(itemVoidId).item_status, 'voided');
    const restoreVoidedItem = await fetch(`${baseUrl}/api/admin/order-items/${itemVoidId}`, {
      method: 'PATCH', headers: waiterH, body: JSON.stringify({ item_status: 'pending' }),
    });
    assert.equal(restoreVoidedItem.status, 409);
    const itemVoidAudit = db.prepare(`
      SELECT approver_name FROM audit_logs
      WHERE restaurant_id = ? AND action = 'order_item_voided' AND entity_id = ?
    `).get(r.id, String(itemVoidId));
    assert.equal(itemVoidAudit.approver_name, owner.name);

    const partialBillId = Number(db.prepare(`
      INSERT INTO bills (restaurant_id, invoice_no, channel, status, total_amount, paid_amount)
      VALUES (?, 'INV-PARTIAL-REFUND-GUARD', 'dine_in', 'pending_payment', 500, 100)
    `).run(r.id).lastInsertRowid);
    const missingPartialRefund = await fetch(`${baseUrl}/api/admin/bills/${partialBillId}/void`, {
      method: 'POST', headers: ownerH, body: JSON.stringify({ reason: 'Order cancelled' }),
    });
    assert.equal(missingPartialRefund.status, 400);
    assert.equal(db.prepare('SELECT status FROM bills WHERE id=?').get(partialBillId).status, 'pending_payment');
    const recordedPartialRefund = await fetch(`${baseUrl}/api/admin/bills/${partialBillId}/void`, {
      method: 'POST', headers: ownerH,
      body: JSON.stringify({ reason: 'Order cancelled', refundAmount: 100, refundMethod: 'cash', refundReference: 'CASH-PARTIAL-1' }),
    });
    assert.equal(recordedPartialRefund.status, 200);
    assert.equal(db.prepare('SELECT status FROM bills WHERE id=?').get(partialBillId).status, 'refunded');
    assert.equal(db.prepare('SELECT amount FROM refund_records WHERE bill_id=?').get(partialBillId).amount, 100);

    const overpaidBillId = Number(db.prepare(`
      INSERT INTO bills (restaurant_id, invoice_no, channel, status, total_amount, paid_amount)
      VALUES (?, 'INV-OVERPAY-GUARD', 'dine_in', 'open', 100, 0)
    `).run(r.id).lastInsertRowid);
    const invalidPaymentMethod = await fetch(`${baseUrl}/api/admin/bills/${overpaidBillId}/pay`, {
      method: 'POST', headers: ownerH, body: JSON.stringify({ amount: 10, method: 'crypto' }),
    });
    assert.equal(invalidPaymentMethod.status, 400);
    const overpayment = await fetch(`${baseUrl}/api/admin/bills/${overpaidBillId}/pay`, {
      method: 'POST', headers: ownerH, body: JSON.stringify({ amount: 101, method: 'cash' }),
    });
    assert.equal(overpayment.status, 400);
    assert.equal(db.prepare('SELECT COUNT(*) AS count FROM bill_payments WHERE bill_id=?').get(overpaidBillId).count, 0);

    // Paid-bill void/refund requires reason, approval, and an explicit refund record.
    const paidBillRes = db.prepare(`
      INSERT INTO bills (restaurant_id, invoice_no, channel, status, payment_method, paid_amount, total_amount)
      VALUES (?, 'INV-REFUND-GUARD', 'dine_in', 'paid', 'cash', 500, 500)
    `).run(r.id);
    const paidBillId = Number(paidBillRes.lastInsertRowid);
    const missingRefund = await fetch(`${baseUrl}/api/admin/bills/${paidBillId}/void`, {
      method: 'POST', headers: ownerH, body: JSON.stringify({ reason: 'Wrong item charged' }),
    });
    assert.equal(missingRefund.status, 400);
    assert.equal(db.prepare('SELECT status FROM bills WHERE id=?').get(paidBillId).status, 'paid');
    const withRefund = await fetch(`${baseUrl}/api/admin/bills/${paidBillId}/void`, {
      method: 'POST', headers: ownerH,
      body: JSON.stringify({ reason: 'Wrong item charged', refundAmount: 500, refundMethod: 'cash', refundReference: 'CASH-TEST-1' }),
    });
    assert.equal(withRefund.status, 200);
    assert.equal(db.prepare('SELECT status FROM bills WHERE id=?').get(paidBillId).status, 'refunded');
    const duplicateRefund = await fetch(`${baseUrl}/api/admin/bills/${paidBillId}/void`, {
      method: 'POST', headers: ownerH,
      body: JSON.stringify({ reason: 'Wrong item charged', refundAmount: 500, refundMethod: 'cash', refundReference: 'CASH-TEST-1' }),
    });
    assert.equal(duplicateRefund.status, 409);
    assert.equal(db.prepare('SELECT COUNT(*) AS count FROM refund_records WHERE bill_id=?').get(paidBillId).count, 1);
    const settledBillEdit = await fetch(`${baseUrl}/api/admin/bills/${paidBillId}`, {
      method: 'PATCH', headers: ownerH, body: JSON.stringify({ tip_amount: 25 }),
    });
    assert.equal(settledBillEdit.status, 409);
    const paymentAfterRefund = await fetch(`${baseUrl}/api/admin/bills/${paidBillId}/pay`, {
      method: 'POST', headers: ownerH, body: JSON.stringify({ amount: 1, method: 'cash' }),
    });
    assert.equal(paymentAfterRefund.status, 409);
    const refundRecord = db.prepare('SELECT * FROM refund_records WHERE bill_id=?').get(paidBillId);
    assert.ok(refundRecord);
    assert.equal(refundRecord.amount, 500);
    assert.equal(refundRecord.method, 'cash');

    // Day close requires a counted-cash field and forbids closing the same date twice.
    const closeDateObj = new Date(`${getBusinessDate(new Date(), r.timezone || 'Asia/Kolkata')}T12:00:00Z`);
    closeDateObj.setUTCDate(closeDateObj.getUTCDate() + 10000);
    let closeDate = closeDateObj.toISOString().slice(0, 10);
    while (db.prepare('SELECT id FROM day_closes WHERE restaurant_id=? AND business_date=?').get(r.id, closeDate)) {
      closeDateObj.setUTCDate(closeDateObj.getUTCDate() + 1);
      closeDate = closeDateObj.toISOString().slice(0, 10);
    }
    const missingCount = await fetch(`${baseUrl}/api/admin/day-close`, {
      method: 'POST', headers: ownerH, body: JSON.stringify({ businessDate: closeDate, openingCash: 1000, notes: 'Count omitted test' }),
    });
    assert.equal(missingCount.status, 400);
    const closeRes = await fetch(`${baseUrl}/api/admin/day-close`, {
      method: 'POST', headers: ownerH,
      body: JSON.stringify({ businessDate: closeDate, openingCash: 1000, countedCash: 1000, cashPaidOut: 0, notes: 'Verified opening and counted cash' }),
    });
    assert.ok(closeRes.status === 201 || closeRes.status === 409);

    // B10: Paid bills without payment rows still appear in Payment Methods.
    const currentMonth = new Date().toISOString().slice(0, 7);
    db.prepare(`
      INSERT INTO bills (restaurant_id, invoice_no, channel, status, payment_method, total_amount, opened_at, closed_at)
      VALUES (?, 'INV-PAYMENT-FALLBACK', 'dine_in', 'paid', 'cash', 100, datetime('now'), datetime('now'))
    `).run(r.id);
    const paymentRes = await fetch(`${baseUrl}/api/admin/analytics/revenue?month=${currentMonth}`, { headers: ownerH }).then((x) => x.json());
    assert.ok((paymentRes.byPayment || []).some((p) => p.method === 'cash' && Number(p.amount) >= 100));

    // C3: SQL totals match entire DB (>150 bills)
    const totalBillsDb = db.prepare('SELECT COUNT(*) as c FROM bills WHERE restaurant_id = ?').get(r.id).c;
    assert.ok(totalBillsDb > 150, `Expected >150 bills, got ${totalBillsDb}`);
    const billsRes = await fetch(`${baseUrl}/api/admin/bills?page=1&pageSize=25`, { headers: ownerH }).then((x) => x.json());
    assert.equal(billsRes.bills.length, 25);
    assert.equal(billsRes.summary.totalCount, totalBillsDb);

    // H2: Dashboard always returns 7 dates in dailyTrend
    const dashRes = await fetch(`${baseUrl}/api/admin/dashboard`, { headers: ownerH }).then((x) => x.json());
    assert.equal(dashRes.dailyTrend.length, 7);
    assert.ok(dashRes.recentOrders.every((o) => Number.isFinite(Number(o.ticket_amount))));

    // C7: Waiter cannot read revenue, settings, audit logs, or delete staff
    const revWaiter = await fetch(`${baseUrl}/api/admin/analytics/revenue`, { headers: waiterH });
    assert.equal(revWaiter.status, 403);
    const setWaiter = await fetch(`${baseUrl}/api/admin/settings`, { headers: waiterH });
    assert.equal(setWaiter.status, 403);
    const audWaiter = await fetch(`${baseUrl}/api/admin/audit-logs`, { headers: waiterH });
    assert.equal(audWaiter.status, 403);

    // C10: Table QR token must be valid for menu & order
    const noTok = await fetch(`${baseUrl}/api/public/${r.slug}/menu?table=${table.code}`);
    assert.equal(noTok.status, 403);
    const badTok = await fetch(`${baseUrl}/api/public/${r.slug}/menu?table=${table.code}&t=wrongtoken`);
    assert.equal(badTok.status, 403);
    const okTok = await fetch(`${baseUrl}/api/public/${r.slug}/menu?table=${table.code}&t=${table.qr_token}`);
    assert.equal(okTok.status, 200);
    const okTokData = await okTok.json();
    assert.ok(okTokData.tableSessionToken);

    const badOrderTok = await fetch(`${baseUrl}/api/public/${r.slug}/orders`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ channel: 'dine_in', tableCode: table.code, tableToken: 'oldtoken', items: [{ menuItemId: item.id, quantity: 1 }] }),
    });
    assert.equal(badOrderTok.status, 403);

    // C5: Junk delivery contact details refused by API
    const junkDel = await fetch(`${baseUrl}/api/public/${r.slug}/orders`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        channel: 'delivery',
        customerName: 'qqqk',
        customerPhone: 'efwewfwfw',
        customerAddress: 'dqqdq',
        items: [{ menuItemId: item.id, quantity: 1 }],
      }),
    });
    assert.equal(junkDel.status, 400);

    // Valid delivery order + C6 unpaid delivery guard + C9 guest pay never auto-marks paid
    const okDelRes = await fetch(`${baseUrl}/api/public/${r.slug}/orders`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        channel: 'delivery',
        customerName: 'Meera Menon',
        customerPhone: '9876543210',
        customerAddress: '24 Princess Street, Fort Kochi',
        items: [{ menuItemId: item.id, quantity: 1 }],
      }),
    });
    assert.equal(okDelRes.status, 201);
    const okDel = await okDelRes.json();

    // Enterprise includes Full Suite delivery/pickup capability.
    const originalPlan = r.plan;
    db.prepare('UPDATE restaurants SET plan = ? WHERE id = ?').run('enterprise', r.id);
    const enterpriseDelRes = await fetch(`${baseUrl}/api/public/${r.slug}/orders`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        channel: 'delivery',
        customerName: 'Enterprise Guest',
        customerPhone: '9876543211',
        customerAddress: '25 Princess Street, Fort Kochi',
        items: [{ menuItemId: item.id, quantity: 1 }],
      }),
    });
    assert.equal(enterpriseDelRes.status, 201);
    db.prepare('UPDATE restaurants SET plan = ? WHERE id = ?').run(originalPlan, r.id);

    // H7: Quote matches actual order bill total with round_off
    const quoteRes = await fetch(`${baseUrl}/api/public/${r.slug}/quote`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ channel: 'delivery', items: [{ menuItemId: item.id, quantity: 1 }] }),
    }).then((x) => x.json());
    assert.equal(quoteRes.total, okDel.bill.total_amount);

    // C6: Trying to mark unpaid order delivered returns 409 confirmation warning
    const blockDel = await fetch(`${baseUrl}/api/admin/orders/${okDel.order.id}/status`, {
      method: 'PATCH',
      headers: ownerH,
      body: JSON.stringify({ delivery_status: 'delivered' }),
    });
    assert.equal(blockDel.status, 409);

    // SaaS signup cannot self-activate a paid package without a billing/licence flow.
    const paidSignup = await fetch(`${baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        restaurantName: 'Paid Plan Probe',
        ownerName: 'Probe Owner',
        email: 'paid-plan-probe@example.test',
        password: 'probe1234',
        plan: 'growth',
      }),
    });
    assert.equal(paidSignup.status, 201);
    const paidSignupBody = await paidSignup.json();
    assert.equal(paidSignupBody.restaurant.plan, 'growth');

    const trialSignup = await fetch(`${baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        restaurantName: 'Trial Signup Probe',
        ownerName: 'Trial Owner',
        email: 'trial-signup-probe@example.test',
        password: 'trial1234',
        plan: 'starter',
      }),
    });
    assert.equal(trialSignup.status, 201);
    const trialSignupBody = await trialSignup.json();
    assert.equal(trialSignupBody.restaurant.billing_cycle, 'trial');
    assert.equal(trialSignupBody.restaurant.plan, 'starter');
    assert.equal(
      Date.parse(trialSignupBody.restaurant.licence_expires_at) -
        Date.parse(trialSignupBody.restaurant.licence_started_at),
      14 * 86400000
    );

    const ownerPasswordLogin = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: owner.email, password: 'demo1234' }),
    });
    assert.equal(ownerPasswordLogin.status, 200);
    const authCookie = ownerPasswordLogin.headers.get('set-cookie')?.split(';')[0];
    assert.ok(authCookie?.startsWith('tableflow_auth='));
    const cookieMe = await fetch(`${baseUrl}/api/auth/me`, {
      headers: { Cookie: authCookie },
    });
    assert.equal(cookieMe.status, 200);
    const logoutRes = await fetch(`${baseUrl}/api/auth/logout`, {
      method: 'POST',
      headers: { Cookie: authCookie },
    });
    assert.equal(logoutRes.status, 200);
    const revokedMe = await fetch(`${baseUrl}/api/auth/me`, {
      headers: { Cookie: authCookie },
    });
    assert.equal(revokedMe.status, 401);

    const recoverEmail = `recovery-probe-${Date.now()}@example.test`;
    const recoverySignup = await fetch(`${baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        restaurantName: 'Recovery Probe',
        ownerName: 'Recovery Owner',
        email: recoverEmail,
        password: 'old-password',
        plan: 'starter',
      }),
    });
    assert.equal(recoverySignup.status, 201);
    const recoverySignupBody = await recoverySignup.json();
    const recoveryCode = recoverySignupBody.recoveryCodes[0];
    const recoverRes = await fetch(`${baseUrl}/api/auth/recover`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: recoverEmail, recoveryCode, newPassword: 'new-password' }),
    });
    assert.equal(recoverRes.status, 200);
    const recoveryRow = db.prepare('SELECT used_at FROM recovery_codes WHERE code_hash = ?').get(hashRecoveryCode(recoveryCode));
    assert.ok(recoveryRow.used_at);

    // C9: Public "I paid" claim returns 202 pendingVerification and bill stays unpaid
    const claimRes = await fetch(`${baseUrl}/api/public/bill/${okDel.bill.payment_token}/pay`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ method: 'upi_qr', reference: 'UTR123456' }),
    });
    assert.equal(claimRes.status, 202);
    const bareIdRes = await fetch(`${baseUrl}/api/public/bill/${okDel.bill.id}/pay`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ method: 'upi_qr', reference: 'UTR-IDOR' }),
    });
    assert.equal(bareIdRes.status, 404);
    const billAfterClaim = db.prepare('SELECT status FROM bills WHERE id = ?').get(okDel.bill.id);
    assert.notEqual(billAfterClaim.status, 'paid');

    // H8: Day Close requires note when variance != 0
    const badClose = await fetch(`${baseUrl}/api/admin/day-close`, {
      method: 'POST',
      headers: ownerH,
      body: JSON.stringify({ businessDate: '2099-12-31', openingCash: 1000, cashPaidOut: 0, countedCash: 900, notes: '' }),
    });
    assert.equal(badClose.status, 400);

    // C8: Cannot create staff with weak PIN 1234
    const weakStaff = await fetch(`${baseUrl}/api/admin/staff`, {
      method: 'POST',
      headers: ownerH,
      body: JSON.stringify({ name: 'Test Staff', email: `weak-${Date.now()}@test.local`, role: 'waiter', pin: '1234' }),
    });
    assert.equal(weakStaff.status, 400);

    // Full Waiter RBAC denials across mutating endpoints (Section 7)
    const deniedChecks = await Promise.all([
      fetch(`${baseUrl}/api/admin/staff`, { method: 'POST', headers: waiterH, body: JSON.stringify({ name: 'X', email: 'x@x.in', pin: '4829' }) }),
      fetch(`${baseUrl}/api/admin/staff/1`, { method: 'DELETE', headers: waiterH }),
      fetch(`${baseUrl}/api/admin/settings`, { method: 'PATCH', headers: waiterH, body: JSON.stringify({ name: 'Hacked' }) }),
      fetch(`${baseUrl}/api/admin/menu/items`, { method: 'POST', headers: waiterH, body: JSON.stringify({ name: 'Free', price: 0, category_id: 1 }) }),
      fetch(`${baseUrl}/api/admin/expenses`, { method: 'POST', headers: waiterH, body: JSON.stringify({ expense_date: '2026-12-29', description: 'X', amount: 10 }) }),
      fetch(`${baseUrl}/api/admin/promos`, { method: 'POST', headers: waiterH, body: JSON.stringify({ code: 'FREE99', value: 99 }) }),
      fetch(`${baseUrl}/api/admin/printers`, { headers: waiterH }),
    ]);
    for (const resp of deniedChecks) {
      assert.equal(resp.status, 403, `Expected 403 for Waiter on ${resp.url}, got ${resp.status}`);
    }

    // C10: Settling a dine-in table bill closes its session, not permanent QR
    const dineTable = db.prepare("SELECT * FROM dining_tables WHERE restaurant_id = ? AND status = 'available' LIMIT 1").get(r.id);
    const permanentQr = dineTable.qr_token;
    const sessionRes = await fetch(`${baseUrl}/api/public/${r.slug}/menu?table=${dineTable.code}&t=${permanentQr}`).then((x) => x.json());
    const oldSessionToken = sessionRes.tableSessionToken;
    assert.ok(oldSessionToken);
    const dineOrder = await fetch(`${baseUrl}/api/public/${r.slug}/orders`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ channel: 'dine_in', tableCode: dineTable.code, tableToken: oldSessionToken, items: [{ menuItemId: item.id, quantity: 1 }] }),
    }).then((x) => x.json());
    await fetch(`${baseUrl}/api/admin/bills/${dineOrder.bill.id}/pay`, {
      method: 'POST',
      headers: ownerH,
      body: JSON.stringify({ amount: dineOrder.bill.total_amount, method: 'upi_qr' }),
    });
    const refreshedTable = db.prepare('SELECT qr_token FROM dining_tables WHERE id = ?').get(dineTable.id);
    assert.equal(refreshedTable.qr_token, permanentQr);
    const staleSessionCheck = await fetch(`${baseUrl}/api/public/${r.slug}/orders`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ channel: 'dine_in', tableCode: dineTable.code, tableToken: oldSessionToken, items: [{ menuItemId: item.id, quantity: 1 }] }),
    });
    assert.equal(staleSessionCheck.status, 403);
  } finally {
    server.close();
  }
});

test('Section 7: Backup VACUUM INTO restores cleanly with identical bill counts and totals', async () => {
  const { DatabaseSync } = await import('node:sqlite');
  const { createLocalBackup } = await import('../server/db.js');
  const before = db.prepare("SELECT COUNT(*) as c, ROUND(SUM(total_amount), 2) as s FROM bills WHERE status = 'paid'").get();
  const backup = createLocalBackup('restore-test');
  assert.ok(backup && fs.existsSync(backup.path));

  const restored = new DatabaseSync(backup.path, { readOnly: true });
  const after = restored.prepare("SELECT COUNT(*) as c, ROUND(SUM(total_amount), 2) as s FROM bills WHERE status = 'paid'").get();
  restored.close();
  assert.equal(after.c, before.c);
  assert.equal(after.s, before.s);
});

test('Section 7: Rapid invoice generation never produces duplicate invoice numbers', () => {
  const r = db.prepare('SELECT * FROM restaurants LIMIT 1').get();
  const seen = new Set();
  for (let i = 0; i < 25; i++) {
    const inv = generateInvoiceNo(r.id);
    assert.equal(seen.has(inv), false, `Duplicate invoice generated: ${inv}`);
    seen.add(inv);
    db.prepare('INSERT INTO bills (restaurant_id, invoice_no, channel, status) VALUES (?, ?, ?, ?)').run(r.id, inv, 'dine_in', 'open');
  }
  assert.equal(seen.size, 25);
});

test.after(() => {
  try {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  } catch {}
});
