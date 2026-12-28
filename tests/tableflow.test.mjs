import test from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs';

// Run all tests against an isolated temporary SQLite DB
const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tableflow-test-'));
process.env.DB_PATH = path.join(tmpDir, 'test.sqlite');
process.env.BACKUP_DIR = path.join(tmpDir, 'backups');
process.env.JWT_SECRET = 'test-secret-key-for-automated-tests-only-123456';
process.env.ALLOW_PLAN_SWITCH = '0';

const { db, initSchema, recalculateBill, generateInvoiceNo, generateOrderNo } = await import('../server/db.js');
const { hashPin, verifyPin, verifyLicenceKey } = await import('../server/auth.js');
const { hasPlanFeature } = await import('../server/plans.js');
const { seedIfEmpty } = await import('../server/seed.js');

initSchema();
seedIfEmpty();

test('seeded demo restaurant uses harbour-road-kitchen slug and 0% default service charge', () => {
  const r = db.prepare('SELECT * FROM restaurants LIMIT 1').get();
  assert.equal(r.name, 'Harbour Road Kitchen');
  assert.equal(r.slug, 'harbour-road-kitchen');
  assert.equal(Number(r.service_charge_rate), 0);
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

test('PIN hashing and verification work securely', () => {
  const hashed = hashPin('4829');
  assert.ok(hashed.includes(':'));
  assert.equal(verifyPin('4829', hashed), true);
  assert.equal(verifyPin('1111', hashed), false);
});

test('plan feature matrix enforces starter/growth/pro boundaries', () => {
  assert.equal(hasPlanFeature('starter', 'menu'), true);
  assert.equal(hasPlanFeature('starter', 'kitchen'), false);
  assert.equal(hasPlanFeature('starter', 'revenue'), false);
  assert.equal(hasPlanFeature('growth', 'kitchen'), true);
  assert.equal(hasPlanFeature('growth', 'delivery'), false);
  assert.equal(hasPlanFeature('pro', 'delivery'), true);
  assert.equal(hasPlanFeature('pro', 'revenue'), true);
});

test('licence key verification rejects invalid keys', () => {
  assert.equal(verifyLicenceKey(1, 'pro', 'TF-PRO-0000-0000-0000'), false);
});

test.after(() => {
  try {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  } catch {}
});
