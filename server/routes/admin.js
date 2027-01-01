import express from 'express';
import { DatabaseSync } from 'node:sqlite';
import {
  db,
  generateInvoiceNo,
  generateOrderNo,
  generateQrToken,
  generatePaymentToken,
  logAudit,
  recalculateBill,
  round2,
  getFullBill,
  buildUpiUri,
} from '../db.js';
import {
  hashPassword,
  hashPin,
  verifyPassword,
  requireAuth,
  requireActiveSubscription,
  requireRole,
  requirePlanFeature,
  sanitizeUser,
  verifyManagerPin,
  verifyAnnualLicenceKey,
  getSubscriptionStatus,
  sanitizeRestaurant,
} from '../auth.js';

function backupEncryptionKey(secret) {
  return crypto.createHash('sha256').update(String(secret)).digest();
}

function encryptBackup(data, secret) {
  const key = backupEncryptionKey(secret);
  const nonce = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, nonce);
  const ciphertext = Buffer.concat([cipher.update(data), cipher.final()]);
  const tag = cipher.getAuthTag();
  return Buffer.concat([Buffer.from('TFB1'), nonce, tag, ciphertext]);
}

function decryptBackup(data, secret) {
  if (data.subarray(0, 4).toString('ascii') !== 'TFB1') {
    throw new Error('Cloud backup is not in the expected encrypted format.');
  }
  const nonce = data.subarray(4, 16);
  const tag = data.subarray(16, 32);
  const ciphertext = data.subarray(32);
  const decipher = crypto.createDecipheriv('aes-256-gcm', backupEncryptionKey(secret), nonce);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(ciphertext), decipher.final()]);
}
import crypto from 'node:crypto';
import path from 'node:path';
import { emitToRestaurant } from '../sse.js';
import { getStorageInfo, queueQrSync, flushQrSyncQueue, pushPublicSnapshot } from '../sync.js';
import { createLocalBackup, uploadsDir, getEffectiveBackupDir, dbPath } from '../db.js';
import { toPaise } from '../money.js';
import { deliveryStatusForKitchen, kitchenStatusForDelivery, isValidStatusTransition } from '../order-status.js';
import { buildReceiptEscPos, buildKotEscPos, buildTestEscPos, sendRawTcpPrint } from '../escpos.js';
import {
  getBusinessDate,
  getBusinessMonth,
  getHourInTz,
  lastNDates,
  tzDayBoundsUtcSql,
  tzMonthBoundsUtcSql,
} from '../time.js';
import { validatePinStrength, isValidGstin } from '../validation.js';
import fs from 'node:fs';

const router = express.Router();
router.use(requireAuth);
router.use(requireActiveSubscription);

// --- DASHBOARD SUMMARY ---
router.get('/dashboard', (req, res) => {
  const rid = req.restaurant.id;
  const tz = req.restaurant.timezone || 'Asia/Kolkata';
  const today = getBusinessDate(new Date(), tz);
  const thisMonth = getBusinessMonth(new Date(), tz);
  const dayBounds = tzDayBoundsUtcSql(today, tz);
  const monthBounds = tzMonthBoundsUtcSql(thisMonth, tz);

  const todaySales = db
    .prepare(`
      SELECT COUNT(*) as orders,
             COALESCE(SUM(subtotal - discount_amount), 0) as net_sales,
             COALESCE(SUM(total_amount), 0) as revenue
      FROM bills
      WHERE restaurant_id = ? AND status = 'paid'
        AND COALESCE(closed_at, opened_at) >= ? AND COALESCE(closed_at, opened_at) < ?
    `)
    .get(rid, dayBounds.startSql, dayBounds.endSql);

  const monthSales = db
    .prepare(`
      SELECT COUNT(*) as orders,
             COALESCE(SUM(subtotal - discount_amount), 0) as net_sales,
             COALESCE(SUM(total_amount), 0) as revenue,
             COALESCE(SUM(CASE WHEN channel = 'dine_in' THEN subtotal - discount_amount ELSE 0 END), 0) as dine_in_sales,
             COALESCE(SUM(CASE WHEN channel = 'delivery' THEN subtotal - discount_amount ELSE 0 END), 0) as delivery_sales,
             COALESCE(SUM(CASE WHEN channel = 'pickup' THEN subtotal - discount_amount ELSE 0 END), 0) as pickup_sales,
             COALESCE(SUM(CASE WHEN channel = 'dine_in' THEN total_amount ELSE 0 END), 0) as dine_in_rev,
             COALESCE(SUM(CASE WHEN channel = 'delivery' THEN total_amount ELSE 0 END), 0) as delivery_rev,
             COALESCE(SUM(CASE WHEN channel = 'pickup' THEN total_amount ELSE 0 END), 0) as pickup_rev
      FROM bills
      WHERE restaurant_id = ? AND status = 'paid'
        AND COALESCE(closed_at, opened_at) >= ? AND COALESCE(closed_at, opened_at) < ?
    `)
    .get(rid, monthBounds.startSql, monthBounds.endSql);

  const openBills = db
    .prepare(`
      SELECT COUNT(*) as count, COALESCE(SUM(total_amount - paid_amount), 0) as pending_amount
      FROM bills WHERE restaurant_id = ? AND status IN ('open', 'pending_payment')
    `)
    .get(rid);

  const kitchenQueue = db
    .prepare(`
      SELECT
        SUM(CASE WHEN kitchen_status = 'new' THEN 1 ELSE 0 END) as new_count,
        SUM(CASE WHEN kitchen_status = 'preparing' THEN 1 ELSE 0 END) as preparing_count,
        SUM(CASE WHEN kitchen_status = 'ready' THEN 1 ELSE 0 END) as ready_count
      FROM orders WHERE restaurant_id = ? AND kitchen_status IN ('new', 'preparing', 'ready')
    `)
    .get(rid);

  const deliveryActive = db
    .prepare(`
      SELECT COUNT(*) as count FROM orders
      WHERE restaurant_id = ? AND channel IN ('delivery', 'pickup')
        AND delivery_status IN ('pending', 'preparing', 'ready', 'out_for_delivery')
    `)
    .get(rid);

  const unpaidCompletedDeliveries = db
    .prepare(`
      SELECT o.id, o.order_no, o.channel, o.customer_name, o.customer_phone, o.delivery_status, o.created_at,
             b.id as bill_id, b.invoice_no, b.total_amount, b.paid_amount, b.status as bill_status
      FROM orders o
      JOIN bills b ON b.id = o.bill_id
      WHERE o.restaurant_id = ? AND o.channel IN ('delivery', 'pickup')
        AND o.delivery_status = 'delivered'
        AND b.status IN ('open', 'pending_payment')
      ORDER BY o.id DESC
    `)
    .all(rid);

  const staleOrders = db
    .prepare(`
      SELECT o.id, o.order_no, o.channel, o.kitchen_status, o.created_at, t.code as table_code,
             b.invoice_no, b.status as bill_status
      FROM orders o
      LEFT JOIN dining_tables t ON t.id = o.table_id
      LEFT JOIN bills b ON b.id = o.bill_id
      WHERE o.restaurant_id = ?
        AND o.kitchen_status IN ('new', 'preparing', 'ready')
        AND o.created_at <= datetime('now', '-4 hours')
      ORDER BY o.created_at ASC
      LIMIT 20
    `)
    .all(rid);

  const staleTables = db
    .prepare(`
      SELECT id, code, name, status, seated_at, active_bill_id
      FROM dining_tables
      WHERE restaurant_id = ? AND status IN ('occupied', 'billing')
        AND seated_at IS NOT NULL AND seated_at <= datetime('now', '-4 hours')
      ORDER BY seated_at ASC
    `)
    .all(rid);

  const tableStats = db
    .prepare(`
      SELECT COUNT(*) as total,
             SUM(CASE WHEN status = 'available' THEN 1 ELSE 0 END) as available,
             SUM(CASE WHEN status = 'occupied' THEN 1 ELSE 0 END) as occupied,
             SUM(CASE WHEN status = 'billing' THEN 1 ELSE 0 END) as billing,
             SUM(CASE WHEN status = 'reserved' THEN 1 ELSE 0 END) as reserved
      FROM dining_tables WHERE restaurant_id = ?
    `)
    .get(rid);

  const alerts = db
    .prepare('SELECT * FROM alerts WHERE restaurant_id = ? AND resolved = 0 ORDER BY CASE type WHEN \'payment_claimed\' THEN 1 WHEN \'request_bill\' THEN 2 WHEN \'call_waiter\' THEN 3 ELSE 4 END ASC, id DESC LIMIT 20')
    .all(rid);

  const recentOrders = db
    .prepare(`
      SELECT o.*, t.code as table_code, b.invoice_no, b.total_amount, b.status as bill_status,
             COALESCE((SELECT SUM(oi.unit_price*oi.quantity) FROM order_items oi
                       WHERE oi.order_id=o.id AND oi.item_status!='voided'),0) as ticket_amount
      FROM orders o
      LEFT JOIN dining_tables t ON t.id = o.table_id
      LEFT JOIN bills b ON b.id = o.bill_id
      WHERE o.restaurant_id = ?
      ORDER BY o.id DESC LIMIT 8
    `)
    .all(rid);

  const lowStock = db
    .prepare('SELECT id, name, stock_count, is_available FROM menu_items WHERE restaurant_id = ? AND stock_count IS NOT NULL AND stock_count <= 5 ORDER BY stock_count ASC')
    .all(rid);

  // Last 7 days daily trend in restaurant timezone (ALWAYS zero-filled to 7 dates ending today)
  const sevenDates = lastNDates(7, tz);
  const startBounds = tzDayBoundsUtcSql(sevenDates[0], tz);
  const endBounds = tzDayBoundsUtcSql(sevenDates[sevenDates.length - 1], tz);
  const trendBills = db
    .prepare(`
      SELECT COALESCE(closed_at, opened_at) as ts, channel, total_amount, subtotal, discount_amount
      FROM bills
      WHERE restaurant_id = ? AND status = 'paid'
        AND COALESCE(closed_at, opened_at) >= ? AND COALESCE(closed_at, opened_at) < ?
    `)
    .all(rid, startBounds.startSql, endBounds.endSql);

  const bucketMap = new Map(
    sevenDates.map((day) => [day, { day, revenue: 0, net_sales: 0, dine_in: 0, online: 0, orders: 0 }])
  );
  for (const b of trendBills) {
    const dk = getBusinessDate(b.ts, tz);
    const slot = bucketMap.get(dk);
    if (!slot) continue;
    const net = Math.max(0, Number(b.subtotal || 0) - Number(b.discount_amount || 0));
    const tot = Number(b.total_amount || 0);
    slot.revenue = round2(slot.revenue + tot);
    slot.net_sales = round2(slot.net_sales + net);
    if (b.channel === 'dine_in') slot.dine_in = round2(slot.dine_in + net);
    else slot.online = round2(slot.online + net);
    slot.orders += 1;
  }
  const dailyTrend = sevenDates.map((day) => bucketMap.get(day));

  res.json({
    businessDate: today,
    timezone: tz,
    today: {
      orders: todaySales.orders || 0,
      netSales: round2(todaySales.net_sales),
      revenue: round2(todaySales.revenue),
    },
    month: {
      label: thisMonth,
      orders: monthSales.orders || 0,
      netSales: round2(monthSales.net_sales),
      revenue: round2(monthSales.revenue),
      dineIn: round2(monthSales.dine_in_sales),
      delivery: round2(monthSales.delivery_sales),
      pickup: round2(monthSales.pickup_sales),
      dineInCollected: round2(monthSales.dine_in_rev),
      deliveryCollected: round2(monthSales.delivery_rev),
      pickupCollected: round2(monthSales.pickup_rev),
      target: Number(req.restaurant.monthly_target || 450000),
    },
    openBills: { count: openBills.count || 0, pendingAmount: round2(openBills.pending_amount) },
    kitchen: {
      newCount: kitchenQueue.new_count || 0,
      preparingCount: kitchenQueue.preparing_count || 0,
      readyCount: kitchenQueue.ready_count || 0,
    },
    deliveryActive: deliveryActive.count || 0,
    unpaidCompletedDeliveries,
    staleOrders,
    staleTables,
    tables: tableStats,
    alerts,
    recentOrders,
    lowStock,
    dailyTrend,
  });
});

// --- TABLES ---
router.get('/tables', (req, res) => {
  const rid = req.restaurant.id;
  const rows = db.prepare('SELECT * FROM dining_tables WHERE restaurant_id = ? ORDER BY code ASC').all(rid);
  const enriched = rows.map((t) => {
    const activeBill = t.active_bill_id ? getFullBill(t.active_bill_id, rid) : null;
    return { ...t, activeBill };
  });
  res.json({ tables: enriched });
});

router.post('/tables', requireRole('owner', 'manager'), (req, res) => {
  const rid = req.restaurant.id;
  const { code, name, zone = 'Main Hall', capacity = 4 } = req.body || {};
  if (!code || !name) return res.status(400).json({ error: 'Table code and name are required' });
  try {
    const result = db
      .prepare('INSERT INTO dining_tables (restaurant_id, code, name, zone, capacity, qr_token) VALUES (?, ?, ?, ?, ?, ?)')
      .run(rid, code.trim().toUpperCase(), name.trim(), zone.trim(), Number(capacity) || 4, generateQrToken());
    const table = db.prepare('SELECT * FROM dining_tables WHERE id = ?').get(Number(result.lastInsertRowid));
    logAudit(rid, { actorId: req.user.id, actorName: req.user.name, actorRole: req.user.role, action: 'table_created', entity: 'table', entityId: table.id, details: { code: table.code } });
    emitToRestaurant(rid, 'table_updated', { tableId: table.id });
    res.status(201).json({ table });
  } catch (err) {
    if (String(err.message).includes('UNIQUE')) {
      return res.status(409).json({ error: `Table code ${code.toUpperCase()} already exists` });
    }
    res.status(500).json({ error: err.message });
  }
});

router.patch('/tables/:id', (req, res) => {
  const rid = req.restaurant.id;
  const existing = db.prepare('SELECT * FROM dining_tables WHERE id = ? AND restaurant_id = ?').get(req.params.id, rid);
  if (!existing) return res.status(404).json({ error: 'Table not found' });

  const { name, zone, capacity, status, current_guests } = req.body || {};
  db.prepare(`
    UPDATE dining_tables
    SET name = COALESCE(?, name),
        zone = COALESCE(?, zone),
        capacity = COALESCE(?, capacity),
        status = COALESCE(?, status),
        current_guests = COALESCE(?, current_guests)
    WHERE id = ? AND restaurant_id = ?
  `).run(name ?? null, zone ?? null, capacity ?? null, status ?? null, current_guests ?? null, existing.id, rid);

  const table = db.prepare('SELECT * FROM dining_tables WHERE id = ?').get(existing.id);
  emitToRestaurant(rid, 'table_updated', { tableId: table.id });
  res.json({ table });
});

router.delete('/tables/:id', requireRole('owner', 'manager'), (req, res) => {
  const rid = req.restaurant.id;
  const existing = db.prepare('SELECT * FROM dining_tables WHERE id = ? AND restaurant_id = ?').get(req.params.id, rid);
  if (!existing) return res.status(404).json({ error: 'Table not found' });
  if (existing.active_bill_id) {
    return res.status(400).json({ error: 'Settle or close the active bill on this table before deleting it' });
  }
  db.prepare('DELETE FROM dining_tables WHERE id = ? AND restaurant_id = ?').run(existing.id, rid);
  emitToRestaurant(rid, 'table_updated', { tableId: existing.id });
  res.json({ ok: true });
});

// Reserve / mark cleaned / move / merge / regenerate QR token for a dining table
router.post('/tables/:id/reserve', (req, res) => {
  const rid = req.restaurant.id;
  const table = db.prepare('SELECT * FROM dining_tables WHERE id = ? AND restaurant_id = ?').get(req.params.id, rid);
  if (!table) return res.status(404).json({ error: 'Table not found' });
  if (table.active_bill_id) return res.status(400).json({ error: 'Table has an active bill' });
  const { name = '', phone = '', reservedAt = '' } = req.body || {};
  db.prepare("UPDATE dining_tables SET status = 'reserved', reserved_for = ?, reserved_phone = ?, reserved_at = ? WHERE id = ?").run(
    name.trim(), phone.trim(), reservedAt.trim(), table.id
  );
  logAudit(rid, { actorId: req.user.id, actorName: req.user.name, actorRole: req.user.role, action: 'table_reserved', entity: 'table', entityId: table.id, details: { code: table.code, name, reservedAt } });
  emitToRestaurant(rid, 'table_updated', { tableId: table.id });
  res.json({ table: db.prepare('SELECT * FROM dining_tables WHERE id = ?').get(table.id) });
});

router.post('/tables/:id/clean', (req, res) => {
  const rid = req.restaurant.id;
  const table = db.prepare('SELECT * FROM dining_tables WHERE id = ? AND restaurant_id = ?').get(req.params.id, rid);
  if (!table) return res.status(404).json({ error: 'Table not found' });
  if (table.active_bill_id) return res.status(400).json({ error: 'Close active bill before resetting table' });
  db.exec('BEGIN TRANSACTION;');
  try {
    db.prepare("UPDATE dining_tables SET status = 'available', current_guests = 0, seated_at = NULL, reserved_for = '', reserved_phone = '', reserved_at = '' WHERE id = ?").run(table.id);
    db.prepare("UPDATE table_sessions SET closed_at = datetime('now') WHERE table_id = ? AND closed_at IS NULL").run(table.id);
    db.exec('COMMIT;');
  } catch (error) {
    db.exec('ROLLBACK;');
    return res.status(500).json({ error: error.message || 'Unable to reset table.' });
  }
  emitToRestaurant(rid, 'table_updated', { tableId: table.id });
  res.json({ table: db.prepare('SELECT * FROM dining_tables WHERE id = ?').get(table.id) });
});

router.post('/tables/:id/move', (req, res) => {
  const rid = req.restaurant.id;
  const targetId = Number(req.body?.targetTableId);
  const src = db.prepare('SELECT * FROM dining_tables WHERE id = ? AND restaurant_id = ?').get(req.params.id, rid);
  const dst = db.prepare('SELECT * FROM dining_tables WHERE id = ? AND restaurant_id = ?').get(targetId, rid);
  if (!src || !dst) return res.status(404).json({ error: 'Source or target table not found' });
  if (!src.active_bill_id) return res.status(400).json({ error: `Table ${src.code} has no active bill to move` });
  if (dst.active_bill_id) return res.status(400).json({ error: `Table ${dst.code} is already occupied. Use Merge instead.` });
  db.exec('BEGIN TRANSACTION;');
  try {
    db.prepare('UPDATE bills SET table_id = ? WHERE id = ?').run(dst.id, src.active_bill_id);
    db.prepare('UPDATE orders SET table_id = ? WHERE bill_id = ?').run(dst.id, src.active_bill_id);
    db.prepare('UPDATE dining_tables SET status = ?, active_bill_id = ?, current_guests = ?, seated_at = ? WHERE id = ?').run(
      src.status === 'billing' ? 'billing' : 'occupied', src.active_bill_id, src.current_guests, src.seated_at, dst.id
    );
    db.prepare("UPDATE dining_tables SET status = 'available', active_bill_id = NULL, current_guests = 0, seated_at = NULL WHERE id = ?").run(src.id);
    db.exec('COMMIT;');
  } catch (err) {
    db.exec('ROLLBACK;');
    throw err;
  }
  logAudit(rid, { actorId: req.user.id, actorName: req.user.name, actorRole: req.user.role, action: 'table_moved', entity: 'table', entityId: src.id, details: { from: src.code, to: dst.code, billId: src.active_bill_id } });
  emitToRestaurant(rid, 'table_updated', { from: src.id, to: dst.id });
  res.json({ ok: true, from: src.code, to: dst.code });
});

router.post('/tables/:id/merge', (req, res) => {
  const rid = req.restaurant.id;
  const targetId = Number(req.body?.targetTableId);
  const src = db.prepare('SELECT * FROM dining_tables WHERE id = ? AND restaurant_id = ?').get(req.params.id, rid);
  const dst = db.prepare('SELECT * FROM dining_tables WHERE id = ? AND restaurant_id = ?').get(targetId, rid);
  if (!src || !dst) return res.status(404).json({ error: 'Source or target table not found' });
  if (!src.active_bill_id || !dst.active_bill_id) return res.status(400).json({ error: 'Both tables must have active bills to merge' });
  if (src.id === dst.id) return res.status(400).json({ error: 'Choose a different target table' });

  db.exec('BEGIN TRANSACTION;');
  try {
    db.prepare('UPDATE orders SET bill_id = ?, table_id = ? WHERE bill_id = ?').run(dst.active_bill_id, dst.id, src.active_bill_id);
    db.prepare('UPDATE order_items SET bill_id = ? WHERE bill_id = ?').run(dst.active_bill_id, src.active_bill_id);
    db.prepare('UPDATE bill_payments SET bill_id = ? WHERE bill_id = ?').run(dst.active_bill_id, src.active_bill_id);
    db.prepare("UPDATE bills SET status = 'voided', void_reason = ?, closed_at = datetime('now'), closed_by = ? WHERE id = ?").run(
      `Merged into Table ${dst.code}`, req.user.name, src.active_bill_id
    );
    db.prepare('UPDATE dining_tables SET current_guests = current_guests + ? WHERE id = ?').run(src.current_guests || 0, dst.id);
    db.prepare("UPDATE dining_tables SET status = 'available', active_bill_id = NULL, current_guests = 0, seated_at = NULL WHERE id = ?").run(src.id);
    recalculateBill(dst.active_bill_id);
    db.exec('COMMIT;');
  } catch (err) {
    db.exec('ROLLBACK;');
    throw err;
  }
  logAudit(rid, { actorId: req.user.id, actorName: req.user.name, actorRole: req.user.role, action: 'table_merged', entity: 'table', entityId: dst.id, details: { from: src.code, into: dst.code, mergedBillId: src.active_bill_id, targetBillId: dst.active_bill_id } });
  emitToRestaurant(rid, 'table_updated', { from: src.id, to: dst.id });
  emitToRestaurant(rid, 'bill_updated', { billId: dst.active_bill_id });
  res.json({ ok: true, mergedInto: dst.code, bill: getFullBill(dst.active_bill_id, rid) });
});

router.post('/tables/:id/regenerate-qr', requireRole('owner', 'manager'), (req, res) => {
  const rid = req.restaurant.id;
  const table = db.prepare('SELECT * FROM dining_tables WHERE id = ? AND restaurant_id = ?').get(req.params.id, rid);
  if (!table) return res.status(404).json({ error: 'Table not found' });
  const token = generateQrToken();
  db.prepare('UPDATE dining_tables SET qr_token = ? WHERE id = ?').run(token, table.id);
  logAudit(rid, { actorId: req.user.id, actorName: req.user.name, actorRole: req.user.role, action: 'table_qr_regenerated', entity: 'table', entityId: table.id, details: { code: table.code } });
  emitToRestaurant(rid, 'table_updated', { tableId: table.id });
  res.json({ table: db.prepare('SELECT * FROM dining_tables WHERE id = ?').get(table.id) });
});

// --- POS / STAFF ORDER CREATION (directly pushes to Kitchen AND attaches to Table Bill!) ---
router.post('/orders', (req, res) => {
  const rid = req.restaurant.id;
  const {
    tableId = null,
    channel = 'dine_in',
    items = [],
    customerName = 'Walk-in Guest',
    customerPhone = '',
    customerAddress = '',
    deliveryInstructions = '',
    guestCount = 2,
    notes = '',
    clientRequestId = '',
  } = req.body || {};

  if (!Array.isArray(items) || items.length === 0) {
    return res.status(400).json({ error: 'Add at least one item to the order' });
  }
  const requestId = String(clientRequestId || req.headers['x-request-id'] || '').trim().slice(0, 100);
  if (requestId) {
    const existing = db.prepare(
      'SELECT * FROM orders WHERE restaurant_id = ? AND client_request_id = ?'
    ).get(rid, requestId);
    if (existing) {
      return res.json({
        deduplicated: true,
        orderId: existing.id,
        orderNo: existing.order_no,
        bill: getFullBill(existing.bill_id, rid),
      });
    }
  }

  let table = null;
  let billId = null;
  if (channel === 'dine_in' && tableId) {
    table = db.prepare('SELECT * FROM dining_tables WHERE id = ? AND restaurant_id = ?').get(tableId, rid);
    if (!table) return res.status(404).json({ error: 'Table not found' });
    if (table.active_bill_id) {
      const active = db
        .prepare("SELECT * FROM bills WHERE id = ? AND status IN ('open', 'pending_payment')")
        .get(table.active_bill_id);
      if (active) billId = active.id;
    }
  }

  if (!billId) {
    const invNo = generateInvoiceNo(rid);
    const bRes = db
      .prepare(`
        INSERT INTO bills (
          restaurant_id, invoice_no, channel, table_id, customer_name, customer_phone,
          customer_address, status, delivery_fee, guest_count, notes, payment_token
        ) VALUES (?, ?, ?, ?, ?, ?, ?, 'open', ?, ?, ?, ?)
      `)
      .run(
        rid,
        invNo,
        channel,
        table?.id || null,
        customerName,
        customerPhone,
        customerAddress,
        channel === 'delivery' ? Number(req.restaurant.delivery_fee || 0) : 0,
        Number(guestCount) || 2,
        notes,
        generatePaymentToken()
      );
    billId = Number(bRes.lastInsertRowid);
  }

  const orderNo = generateOrderNo(rid);
  const source = channel === 'dine_in' ? 'pos' : channel === 'delivery' ? 'online_delivery' : 'online_pickup';
  const oRes = db
    .prepare(`
      INSERT INTO orders (
        restaurant_id, order_no, bill_id, channel, source, table_id,
        customer_name, customer_phone, customer_address, delivery_instructions,
        delivery_status, kitchen_status, notes, client_request_id
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'new', ?, ?)
    `)
    .run(
      rid,
      orderNo,
      billId,
      channel,
      source,
      table?.id || null,
      customerName,
      customerPhone,
      customerAddress,
      deliveryInstructions,
      channel === 'dine_in' ? null : 'pending',
      notes,
      requestId
    );
  const orderId = Number(oRes.lastInsertRowid);

  const insertOi = db.prepare(`
    INSERT INTO order_items (
      order_id, bill_id, restaurant_id, menu_item_id, name, unit_price, cost_price,
      quantity, modifiers_json, notes, item_status
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending')
  `);

  for (const item of items) {
    const dbItem = db.prepare('SELECT * FROM menu_items WHERE id = ? AND restaurant_id = ?').get(item.menuItemId, rid);
    if (!dbItem) continue;
    const qty = Math.max(1, Number(item.quantity || 1));
    if (dbItem.stock_count !== null && dbItem.stock_count !== undefined) {
      const dec = db
        .prepare(
          'UPDATE menu_items SET stock_count = stock_count - ?, is_available = CASE WHEN stock_count - ? <= 0 THEN 0 ELSE is_available END WHERE id = ? AND stock_count >= ?'
        )
        .run(qty, qty, dbItem.id, qty);
      if (dec.changes === 0) {
        return res.status(409).json({
          error: `Only ${dbItem.stock_count} portion(s) of ${dbItem.name} left.`,
        });
      }
    }
    insertOi.run(
      orderId,
      billId,
      rid,
      dbItem.id,
      dbItem.name,
      dbItem.price,
      dbItem.cost_price || 0,
      qty,
      JSON.stringify(item.modifiers || []),
      item.notes || ''
    );
  }
  if (requestId) {
    db.prepare('UPDATE orders SET client_request_id = ? WHERE id = ?').run(requestId, orderId);
  }

  if (table) {
    db.prepare(`
      UPDATE dining_tables
      SET status = CASE WHEN status = 'billing' THEN 'billing' ELSE 'occupied' END,
          active_bill_id = ?,
          current_guests = CASE WHEN seated_at IS NULL THEN ? ELSE current_guests END,
          seated_at = COALESCE(seated_at, datetime('now'))
      WHERE id = ?
    `).run(billId, Number(guestCount) || 2, table.id);
  }

  recalculateBill(billId);
  const fullBill = getFullBill(billId, rid);
  emitToRestaurant(rid, 'order_created', {
    orderId,
    orderNo,
    billId,
    channel,
    source,
    tableCode: table?.code || null,
    message: table ? `New POS order ${orderNo} added to Table ${table.code}` : `New ${channel} order ${orderNo}`,
  });

  res.status(201).json({ orderId, orderNo, bill: fullBill });
});

// --- KITCHEN DISPLAY SYSTEM (KDS) & DELIVERY DISPATCH ---
router.get('/orders', (req, res) => {
  const rid = req.restaurant.id;
  const { scope = 'active', channel = 'all' } = req.query;

  let sql = `
    SELECT o.*, t.code as table_code, t.name as table_name, t.zone as table_zone,
           b.invoice_no, b.total_amount, b.paid_amount, b.status as bill_status, b.payment_method
    FROM orders o
    LEFT JOIN dining_tables t ON t.id = o.table_id
    LEFT JOIN bills b ON b.id = o.bill_id
    WHERE o.restaurant_id = ?
  `;
  const params = [rid];

  if (scope === 'kitchen') {
    sql += " AND o.kitchen_status IN ('new', 'preparing', 'ready')";
  } else if (scope === 'served') {
    sql += " AND o.kitchen_status IN ('served', 'cancelled')";
  } else if (scope === 'delivery') {
    sql += " AND o.channel IN ('delivery', 'pickup')";
    if (req.query.includeCompleted !== '1') {
      // C6: Keep delivered orders whose bill is STILL unpaid visible in the active view!
      sql += " AND (COALESCE(o.delivery_status, CASE WHEN o.kitchen_status IN ('served', 'cancelled') THEN 'delivered' ELSE 'pending' END) NOT IN ('delivered', 'cancelled') OR b.status IN ('open', 'pending_payment'))";
    }
    if (req.query.todayOnly === '1' && req.query.includeCompleted === '1') {
      const tz = req.restaurant.timezone || 'Asia/Kolkata';
      const bounds = tzDayBoundsUtcSql(getBusinessDate(new Date(), tz), tz);
      sql += ' AND o.created_at >= ? AND o.created_at < ?';
      params.push(bounds.startSql, bounds.endSql);
    }
  }

  if (channel !== 'all') {
    sql += ' AND o.channel = ?';
    params.push(channel);
  }

  if (req.query.q && String(req.query.q).trim()) {
    const like = `%${String(req.query.q).trim()}%`;
    sql += ' AND (o.order_no LIKE ? OR o.customer_name LIKE ? OR o.customer_phone LIKE ? OR b.invoice_no LIKE ?)';
    params.push(like, like, like, like);
  }

  if (scope === 'delivery' && req.query.includeCompleted === '1') {
    sql += ' ORDER BY o.id DESC LIMIT 120';
  } else {
    sql += ' ORDER BY CASE o.kitchen_status WHEN \'new\' THEN 1 WHEN \'preparing\' THEN 2 WHEN \'ready\' THEN 3 ELSE 4 END ASC, o.id ASC LIMIT 120';
  }

  const orders = db.prepare(sql).all(...params).map((o) => {
    const items = db
      .prepare(`
        SELECT oi.*, COALESCE(mi.station, 'main') as station, COALESCE(mi.allergens, '') as allergens
        FROM order_items oi
        LEFT JOIN menu_items mi ON mi.id = oi.menu_item_id
        WHERE oi.order_id = ?
        ORDER BY oi.id ASC
      `)
      .all(o.id)
      .map((i) => ({
        ...i,
        modifiers: (() => {
          try {
            return JSON.parse(i.modifiers_json || '[]');
          } catch {
            return [];
          }
        })(),
      }));
    return { ...o, items };
  });

  res.json({ orders });
});

router.patch('/orders/:id/status', (req, res) => {
  const rid = req.restaurant.id;
  const order = db.prepare('SELECT * FROM orders WHERE id = ? AND restaurant_id = ?').get(req.params.id, rid);
  if (!order) return res.status(404).json({ error: 'Order not found' });

  const { kitchen_status, delivery_status, cancel_reason, rider_name, confirmUnpaid, recall } = req.body || {};
  let nextKitchen = kitchen_status || order.kitchen_status;
  let nextDelivery = delivery_status !== undefined ? delivery_status : order.delivery_status;
  const isRecall = recall === true;

  if (isRecall && (order.kitchen_status !== 'served' || kitchen_status !== 'preparing' || delivery_status !== undefined)) {
    return res.status(409).json({ error: 'Only completed orders can be recalled to preparing.' });
  }

  if ((kitchen_status === 'cancelled' || delivery_status === 'cancelled') &&
      String(cancel_reason || '').trim().length < 3) {
    return res.status(400).json({
      error: 'A clear cancellation reason is required.',
      fieldErrors: { cancel_reason: 'Enter at least 3 characters.' },
    });
  }

  if (kitchen_status && !isRecall && !isValidStatusTransition(order.channel, order.kitchen_status, kitchen_status)) {
    return res.status(409).json({
      error: `Invalid order status transition from ${order.kitchen_status} to ${kitchen_status}.`,
      fieldErrors: { kitchen_status: 'Use the next lifecycle status.' },
    });
  }

  // Enforce Appendix D rule: Pickup orders never enter "out_for_delivery"
  if (order.channel === 'pickup' && nextDelivery === 'out_for_delivery') {
    return res.status(400).json({ error: 'Pickup orders cannot be marked Out for Delivery. Mark Completed instead.' });
  }

  // C6: Warn before completing/delivering an unpaid delivery/pickup order unless explicitly confirmed
  if (!isRecall && order.channel !== 'dine_in' && nextDelivery === 'delivered' && order.bill_id && !confirmUnpaid) {
    const linkedBill = db.prepare('SELECT status, total_amount, paid_amount FROM bills WHERE id = ?').get(order.bill_id);
    if (linkedBill && ['open', 'pending_payment'].includes(linkedBill.status)) {
      const balanceDue = round2(Math.max(0, Number(linkedBill.total_amount) - Number(linkedBill.paid_amount)));
      return res.status(409).json({
        error: `This order still has an unpaid balance of ${req.restaurant.currency_symbol}${balanceDue}. Collect payment first or confirm handover as unpaid.`,
        requiresConfirmation: true,
        billStatus: linkedBill.status,
        balanceDue,
      });

    }
  }

  // One canonical status list: kitchen changes derive delivery, and delivery
  // changes derive kitchen. This prevents stale or contradictory columns.
  if (kitchen_status && order.channel !== 'dine_in' && delivery_status === undefined) {
    const derived = deliveryStatusForKitchen(order.channel, kitchen_status);
    if (derived !== undefined) nextDelivery = derived;
  }
  if (delivery_status && order.channel !== 'dine_in' && !kitchen_status) {
    const derived = kitchenStatusForDelivery(order.channel, delivery_status);
    if (derived !== undefined) nextKitchen = derived;
    if (derived !== undefined && !isValidStatusTransition(order.channel, order.kitchen_status, derived)) {
      return res.status(409).json({
        error: `Invalid order status transition from ${order.kitchen_status} to ${derived}.`,
        fieldErrors: { delivery_status: 'Use the next lifecycle status.' },
      });
    }
  }

  db.prepare(`
    UPDATE orders
    SET kitchen_status = ?,
        delivery_status = ?,
        cancel_reason = COALESCE(?, cancel_reason),
        rider_name = COALESCE(?, rider_name),
        updated_at = datetime('now'),
        ready_at = CASE WHEN ? = 'ready' THEN COALESCE(ready_at, datetime('now')) ELSE ready_at END,
        served_at = CASE WHEN ? = 'served' THEN COALESCE(served_at, datetime('now')) ELSE served_at END
    WHERE id = ? AND restaurant_id = ?
  `).run(nextKitchen, nextDelivery, cancel_reason ?? null, rider_name ?? null, nextKitchen, nextKitchen, order.id, rid);

  if (order.client_request_id) {
    queueQrSync(rid, 'order_status', order.client_request_id, {
      requestId: order.client_request_id,
      orderNo: order.order_no,
      status: nextDelivery || nextKitchen,
      kitchenStatus: nextKitchen,
      deliveryStatus: nextDelivery,
      publicTenantId: req.restaurant.public_tenant_id,
    });
  }

  if (nextKitchen === 'cancelled' || nextDelivery === 'cancelled') {
    logAudit(rid, { actorId: req.user.id, actorName: req.user.name, actorRole: req.user.role, action: 'order_cancelled', entity: 'order', entityId: order.id, details: { orderNo: order.order_no, reason: cancel_reason || '' } });
  }

  if (nextKitchen === 'served' || nextDelivery === 'delivered') {
    db.prepare(`
      UPDATE alerts SET resolved=1
      WHERE restaurant_id=? AND order_id=? AND type IN ('new_qr_order','new_delivery') AND resolved=0
    `).run(rid, order.id);
  }

  // Sync non-voided item statuses
  if (kitchen_status) {
    const mappedItemStatus = kitchen_status === 'new' ? 'pending' : kitchen_status;
    db.prepare("UPDATE order_items SET item_status = ? WHERE order_id = ? AND restaurant_id = ? AND item_status != 'voided'").run(mappedItemStatus, order.id, rid);
  }

  emitToRestaurant(rid, 'order_updated', {
    orderId: order.id,
    billId: order.bill_id,
    kitchen_status: nextKitchen,
    delivery_status: nextDelivery,
  });

  res.json({ ok: true, kitchen_status: nextKitchen, delivery_status: nextDelivery });
});

router.post('/orders/:id/stale-close', requireRole('owner', 'manager'), (req, res) => {
  const rid = req.restaurant.id;
  const reason = String(req.body?.reason || '').trim();
  if (!reason) return res.status(400).json({ error: 'A reason is required to close a stale order.' });
  const order = db.prepare(`
    SELECT * FROM orders WHERE id = ? AND restaurant_id = ?
      AND kitchen_status IN ('new','preparing','ready')
      AND created_at <= datetime('now','-4 hours')
  `).get(req.params.id, rid);
  if (!order) return res.status(404).json({ error: 'Stale order not found or already reviewed.' });
  db.prepare(`
    UPDATE orders SET kitchen_status='stale_closed', delivery_status='stale_closed',
      cancel_reason=?, updated_at=datetime('now') WHERE id=? AND restaurant_id=?
  `).run(reason, order.id, rid);
  logAudit(rid, { actorId: req.user.id, actorName: req.user.name, actorRole: req.user.role, action: 'order_stale_closed', entity: 'order', entityId: order.id, details: { orderNo: order.order_no, reason } });
  emitToRestaurant(rid, 'order_updated', { orderId: order.id, kitchen_status: 'stale_closed', delivery_status: 'stale_closed' });
  res.json({ ok: true });
});

router.patch('/order-items/:id', (req, res) => {
  const rid = req.restaurant.id;
  const item = db.prepare('SELECT * FROM order_items WHERE id = ? AND restaurant_id = ?').get(req.params.id, rid);
  if (!item) return res.status(404).json({ error: 'Order item not found' });

  const { item_status, void_reason } = req.body || {};
  if (
    ['voided', 'cancelled'].includes(item.item_status) &&
    (item_status !== undefined || void_reason !== undefined)
  ) {
    return res.status(409).json({ error: 'Voided or cancelled items cannot be changed.' });
  }
  if (item_status !== undefined && !['pending', 'preparing', 'ready', 'served', 'voided', 'cancelled'].includes(item_status)) {
    return res.status(400).json({ error: 'Invalid order item status.' });
  }
  let approverName = '';
  if (item_status === 'voided') {
    const bill = db.prepare('SELECT status FROM bills WHERE id = ? AND restaurant_id = ?').get(item.bill_id, rid);
    if (!bill || !['open', 'pending_payment'].includes(bill.status)) {
      return res.status(409).json({ error: 'Items on settled bills cannot be voided.' });
    }
    approverName = req.user.name;
    if (!['owner', 'manager'].includes(req.user.role)) {
      const approver = verifyManagerPin(rid, req.body?.managerPin);
      if (!approver) {
        return res.status(403).json({
          error: 'Manager or owner PIN required to void an item.',
          requiresManagerPin: true,
        });
      }
      approverName = approver.name;
    }
  }
  db.prepare('UPDATE order_items SET item_status = COALESCE(?, item_status), void_reason = COALESCE(?, void_reason) WHERE id = ? AND restaurant_id = ?').run(
    item_status ?? null,
    void_reason ?? null,
    item.id,
    rid
  );

  // If voided, recalculate bill totals immediately
  if (item_status === 'voided') {
    recalculateBill(item.bill_id);
    logAudit(rid, {
      actorId: req.user.id,
      actorName: req.user.name,
      actorRole: req.user.role,
      approverName,
      action: 'order_item_voided',
      entity: 'order_item',
      entityId: item.id,
      details: { billId: item.bill_id, itemName: item.name, reason: void_reason || '' },
    });
  } else {
    const activeStatuses = db
      .prepare("SELECT item_status FROM order_items WHERE order_id = ? AND item_status NOT IN ('voided', 'cancelled')")
      .all(item.order_id)
      .map((row) => row.item_status);
    const order = db.prepare('SELECT kitchen_status FROM orders WHERE id = ?').get(item.order_id);
    const allDone = activeStatuses.length > 0 && activeStatuses.every((status) => ['ready', 'served'].includes(status));
    if (allDone && order?.kitchen_status !== 'served' && order?.kitchen_status !== 'cancelled') {
      db.prepare("UPDATE orders SET kitchen_status = 'ready', ready_at = COALESCE(ready_at, datetime('now')), updated_at = datetime('now') WHERE id = ?").run(item.order_id);
    } else if (order?.kitchen_status === 'ready' && activeStatuses.some((status) => ['pending', 'preparing'].includes(status))) {
      db.prepare("UPDATE orders SET kitchen_status = 'preparing', ready_at = NULL, updated_at = datetime('now') WHERE id = ?").run(item.order_id);
    }
  }

  emitToRestaurant(rid, 'order_updated', { orderId: item.order_id, billId: item.bill_id });
  res.json({ ok: true, bill: getFullBill(item.bill_id, rid) });
});

// --- BILLS & PAYMENTS & QR GENERATION ---
router.get('/bills/unpaid-service-charge', requireRole('owner', 'manager'), (req, res) => {
  const rid = req.restaurant.id;
  const rows = db
    .prepare(`
      SELECT b.id, b.invoice_no, b.status, b.channel, b.subtotal, b.tax_amount, b.service_charge,
             b.apply_service_charge, b.total_amount, b.opened_at, t.code as table_code
      FROM bills b
      LEFT JOIN dining_tables t ON t.id = b.table_id
      WHERE b.restaurant_id = ? AND b.status IN ('open', 'pending_payment')
        AND (b.service_charge > 0 OR b.apply_service_charge = 1)
      ORDER BY b.id DESC
    `)
    .all(rid);
  res.json({ bills: rows });
});

router.post('/bills/:id/remove-service-charge', requireRole('owner'), (req, res) => {
  const rid = req.restaurant.id;
  const bill = db.prepare('SELECT * FROM bills WHERE id = ? AND restaurant_id = ?').get(req.params.id, rid);
  if (!bill) return res.status(404).json({ error: 'Bill not found' });
  if (!['open', 'pending_payment'].includes(bill.status)) {
    return res.status(400).json({ error: 'Service charge can only be removed from unpaid bills.' });
  }
  const prevSC = Number(bill.service_charge || 0);
  const prevTotal = Number(bill.total_amount || 0);
  db.prepare('UPDATE bills SET apply_service_charge = 0 WHERE id = ?').run(bill.id);
  const updated = recalculateBill(bill.id);
  logAudit(rid, {
    actorId: req.user.id,
    actorName: req.user.name,
    actorRole: req.user.role,
    action: 'service_charge_removed',
    entity: 'bill',
    entityId: bill.id,
    details: { invoiceNo: bill.invoice_no, previousServiceCharge: prevSC, previousTotal: prevTotal, newTotal: updated.total_amount },
  });
  emitToRestaurant(rid, 'bill_updated', { billId: bill.id });
  res.json({ bill: getFullBill(bill.id, rid) });
});

router.get('/bills', (req, res) => {
  const rid = req.restaurant.id;
  const tz = req.restaurant.timezone || 'Asia/Kolkata';
  const {
    status = 'all',
    channel = 'all',
    month = '',
    dateFrom = '',
    dateTo = '',
    paymentMethod = 'all',
    q = '',
  } = req.query;
  const page = Math.max(1, parseInt(req.query.page, 10) || 1);
  const pageSize = Math.max(10, Math.min(200, parseInt(req.query.pageSize, 10) || 50));
  const offset = (page - 1) * pageSize;

  let where = 'WHERE b.restaurant_id = ?';
  const params = [rid];

  if (status !== 'all') {
    if (status === 'unpaid') {
      where += " AND b.status IN ('open', 'pending_payment')";
    } else if (status === 'voided_refunded') {
      where += " AND b.status IN ('voided', 'refunded')";
    } else {
      where += ' AND b.status = ?';
      params.push(status);
    }
  }
  if (channel !== 'all') {
    where += ' AND b.channel = ?';
    params.push(channel);
  }
  if (paymentMethod !== 'all') {
    where += ' AND b.payment_method = ?';
    params.push(paymentMethod);
  }
  if (dateFrom && /^\d{4}-\d{2}-\d{2}$/.test(dateFrom)) {
    const bFrom = tzDayBoundsUtcSql(dateFrom, tz);
    where += ' AND COALESCE(b.closed_at, b.opened_at) >= ?';
    params.push(bFrom.startSql);
  }
  if (dateTo && /^\d{4}-\d{2}-\d{2}$/.test(dateTo)) {
    const bTo = tzDayBoundsUtcSql(dateTo, tz);
    where += ' AND COALESCE(b.closed_at, b.opened_at) < ?';
    params.push(bTo.endSql);
  }
  if (!dateFrom && !dateTo && month && /^\d{4}-\d{2}$/.test(month)) {
    const mb = tzMonthBoundsUtcSql(month, tz);
    where += ' AND COALESCE(b.closed_at, b.opened_at) >= ? AND COALESCE(b.closed_at, b.opened_at) < ?';
    params.push(mb.startSql, mb.endSql);
  }
  if (q.trim()) {
    where += ' AND (b.invoice_no LIKE ? OR b.customer_name LIKE ? OR b.customer_phone LIKE ? OR t.code LIKE ?)';
    const like = `%${q.trim()}%`;
    params.push(like, like, like, like);
  }

  // C3: Compute accurate totals directly in SQL over the full matching set (NOT capped at 150)
  const summaryRow = db
    .prepare(`
      SELECT COUNT(*) as total_count,
             SUM(CASE WHEN b.status = 'paid' THEN 1 ELSE 0 END) as paid_count,
             COALESCE(SUM(CASE WHEN b.status = 'paid' THEN b.total_amount ELSE 0 END), 0) as paid_sum,
             SUM(CASE WHEN b.status IN ('open', 'pending_payment') THEN 1 ELSE 0 END) as open_count,
             COALESCE(SUM(CASE WHEN b.status IN ('open', 'pending_payment') THEN MAX(0, b.total_amount - b.paid_amount) ELSE 0 END), 0) as open_sum,
             SUM(CASE WHEN b.status IN ('voided', 'refunded') THEN 1 ELSE 0 END) as voided_count,
             COALESCE(SUM(CASE WHEN b.status IN ('voided', 'refunded') THEN b.total_amount ELSE 0 END), 0) as voided_sum
      FROM bills b
      LEFT JOIN dining_tables t ON t.id = b.table_id
      ${where}
    `)
    .get(...params);

  const bills = db
    .prepare(`
      SELECT b.*, t.code as table_code, t.name as table_name
      FROM bills b
      LEFT JOIN dining_tables t ON t.id = b.table_id
      ${where}
      ORDER BY b.id DESC
      LIMIT ? OFFSET ?
    `)
    .all(...params, pageSize, offset)
    .map((b) => ({
      ...b,
      balance_due: round2(Math.max(0, Number(b.total_amount) - Number(b.paid_amount))),
      upi_uri: buildUpiUri(req.restaurant, b),
    }));

  const totalCount = summaryRow?.total_count || 0;
  const paidCount = summaryRow?.paid_count || 0;
  const paidSum = round2(summaryRow?.paid_sum || 0);

  res.json({
    bills,
    pagination: {
      page,
      pageSize,
      totalCount,
      totalPages: Math.max(1, Math.ceil(totalCount / pageSize)),
    },
    summary: {
      totalCount,
      paidCount,
      paidSum,
      openCount: summaryRow?.open_count || 0,
      openSum: round2(summaryRow?.open_sum || 0),
      voidedCount: summaryRow?.voided_count || 0,
      voidedSum: round2(summaryRow?.voided_sum || 0),
      avgPaid: paidCount > 0 ? round2(paidSum / paidCount) : 0,
    },
  });
});

router.get('/bills/:id', (req, res) => {
  const bill = getFullBill(req.params.id, req.restaurant.id);
  if (!bill) return res.status(404).json({ error: 'Bill not found' });
  res.json({ bill });
});

router.patch('/bills/:id', (req, res) => {
  const rid = req.restaurant.id;
  const body = req.body || {};
  if (Object.prototype.hasOwnProperty.call(body, 'status')) {
    return res.status(400).json({ error: 'Bill status can only change through payment, request, or void/refund actions.' });
  }
  const bill = db.prepare('SELECT * FROM bills WHERE id = ? AND restaurant_id = ?').get(req.params.id, rid);
  if (!bill) return res.status(404).json({ error: 'Bill not found' });
  if (!['open', 'pending_payment'].includes(bill.status)) {
    return res.status(409).json({ error: 'Settled bills cannot be edited.' });
  }

  const {
    discount_type,
    discount_value,
    discount_label,
    tip_amount,
    apply_service_charge,
    customer_name,
    customer_phone,
    guest_count,
    notes,
  } = body;

  const hasDiscountChange = ['discount_type', 'discount_value', 'discount_label']
    .some((key) => Object.prototype.hasOwnProperty.call(body, key));
  let approverName = '';
  if (hasDiscountChange) {
    approverName = req.user.name;
    if (!['owner', 'manager'].includes(req.user.role)) {
      const approver = verifyManagerPin(rid, body.managerPin);
      if (!approver) {
        return res.status(403).json({
          error: 'Manager or owner PIN required to change a discount.',
          requiresManagerPin: true,
        });
      }
      approverName = approver.name;
    }
  }

  const nextDiscountType = discount_type ?? bill.discount_type;
  const nextDiscountValue = discount_value === undefined ? Number(bill.discount_value || 0) : Number(discount_value);
  if (!['percent', 'flat'].includes(nextDiscountType)) {
    return res.status(400).json({ error: 'Discount type must be percent or flat.' });
  }
  if (
    !Number.isFinite(nextDiscountValue) ||
    nextDiscountValue < 0 ||
    (nextDiscountType === 'percent' && nextDiscountValue > 100)
  ) {
    return res.status(400).json({ error: 'Enter a valid discount amount.' });
  }
  if (tip_amount !== undefined && (!Number.isFinite(Number(tip_amount)) || Number(tip_amount) < 0)) {
    return res.status(400).json({ error: 'Tip must be a non-negative amount.' });
  }
  if (apply_service_charge !== undefined && ![0, 1, false, true].includes(apply_service_charge)) {
    return res.status(400).json({ error: 'Service charge selection must be enabled or disabled.' });
  }
  if (guest_count !== undefined && (!Number.isInteger(Number(guest_count)) || Number(guest_count) < 1 || Number(guest_count) > 100)) {
    return res.status(400).json({ error: 'Guest count must be between 1 and 100.' });
  }
  if (discount_label !== undefined && (typeof discount_label !== 'string' || discount_label.length > 100)) {
    return res.status(400).json({ error: 'Discount label must be 100 characters or fewer.' });
  }

  db.prepare(`
    UPDATE bills
    SET discount_type = COALESCE(?, discount_type),
        discount_value = COALESCE(?, discount_value),
        discount_label = COALESCE(?, discount_label),
        tip_amount = COALESCE(?, tip_amount),
        apply_service_charge = COALESCE(?, apply_service_charge),
        customer_name = COALESCE(?, customer_name),
        customer_phone = COALESCE(?, customer_phone),
        guest_count = COALESCE(?, guest_count),
        notes = COALESCE(?, notes)
    WHERE id = ? AND restaurant_id = ?
  `).run(
    discount_type ?? null,
    discount_value ?? null,
    discount_label ?? null,
    tip_amount ?? null,
    apply_service_charge ?? null,
    customer_name ?? null,
    customer_phone ?? null,
    guest_count ?? null,
    notes ?? null,
    bill.id,
    rid
  );

  recalculateBill(bill.id);
  const changedFields = ['discount_type', 'discount_value', 'discount_label', 'tip_amount', 'apply_service_charge', 'customer_name', 'customer_phone', 'guest_count', 'notes']
    .filter((key) => Object.prototype.hasOwnProperty.call(body, key));
  logAudit(rid, {
    actorId: req.user.id,
    actorName: req.user.name,
    actorRole: req.user.role,
    approverName,
    action: 'bill_updated',
    entity: 'bill',
    entityId: bill.id,
    details: { invoiceNo: bill.invoice_no, fields: changedFields },
  });
  emitToRestaurant(rid, 'bill_updated', { billId: bill.id });
  res.json({ bill: getFullBill(bill.id, rid) });
});

router.post('/bills/:id/pay', (req, res) => {
  const rid = req.restaurant.id;
  const bill = db.prepare('SELECT * FROM bills WHERE id = ? AND restaurant_id = ?').get(req.params.id, rid);
  if (!bill) return res.status(404).json({ error: 'Bill not found' });
  if (!['open', 'pending_payment'].includes(bill.status)) {
    return res.status(409).json({ error: 'Only unpaid bills can accept a payment.' });
  }

  const { amount, method = 'upi_qr', reference = '', note = '', utrRef = '' } = req.body || {};
  const balance = round2(Math.max(0, Number(bill.total_amount) - Number(bill.paid_amount)));
  const requestedAmount = amount !== undefined ? Number(amount) : balance;
  const payAmount = Number.isFinite(requestedAmount) ? round2(requestedAmount) : Number.NaN;
  if (!Number.isFinite(payAmount) || payAmount <= 0) return res.status(400).json({ error: 'Payment amount must be greater than 0' });
  if (payAmount > balance) return res.status(400).json({ error: 'Payment amount cannot exceed the remaining balance.' });
  if (!['cash', 'card', 'upi_qr'].includes(method)) {
    return res.status(400).json({ error: 'Choose a valid payment method.' });
  }

  let updated = null;
  let finalMethod = method;
  db.exec('BEGIN IMMEDIATE;');
  try {
    db.prepare(`
      INSERT INTO bill_payments (bill_id, restaurant_id, amount, amount_paise, method, reference, note, collected_by, utr_ref)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(bill.id, rid, payAmount, toPaise(payAmount), method, reference || utrRef || `${method.toUpperCase()}-${Date.now().toString().slice(-5)}`, note, req.user.name, utrRef || '');

    updated = recalculateBill(bill.id);
    const existingMethods = db.prepare('SELECT DISTINCT method FROM bill_payments WHERE bill_id = ?').all(bill.id).map((r) => r.method);
    finalMethod = existingMethods.length > 1 ? 'split' : method;

    if (Number(updated.paid_amount) >= Number(updated.total_amount) - 0.01) {
      db.prepare("UPDATE bills SET status = 'paid', payment_method = ?, closed_at = datetime('now'), closed_by = ? WHERE id = ?").run(finalMethod, req.user.name, bill.id);
      if (bill.table_id) {
        db.prepare(`
          UPDATE dining_tables
          SET status = 'available', active_bill_id = NULL, current_guests = 0, seated_at = NULL
          WHERE id = ? AND active_bill_id = ?
        `).run(bill.table_id, bill.id);
        db.prepare("UPDATE table_sessions SET closed_at = datetime('now') WHERE table_id = ? AND closed_at IS NULL").run(bill.table_id);
      }
      db.prepare('UPDATE alerts SET resolved = 1 WHERE bill_id = ?').run(bill.id);
    } else {
      db.prepare("UPDATE bills SET status = 'pending_payment', payment_method = ? WHERE id = ?").run(finalMethod, bill.id);
    }
    db.exec('COMMIT;');
  } catch (err) {
    db.exec('ROLLBACK;');
    throw err;
  }

  logAudit(rid, { actorId: req.user.id, actorName: req.user.name, actorRole: req.user.role, action: 'payment_recorded', entity: 'bill', entityId: bill.id, details: { invoiceNo: bill.invoice_no, amount: payAmount, method, utrRef } });
  const full = getFullBill(bill.id, rid);
  emitToRestaurant(rid, 'bill_paid', { billId: bill.id, status: full.status, amount: payAmount, invoiceNo: bill.invoice_no });
  res.json({ bill: full });
});

router.post('/bills/:id/void', (req, res) => {
  const rid = req.restaurant.id;
  let approverName = req.user.name;
  if (!['owner', 'manager'].includes(req.user.role)) {
    const approver = verifyManagerPin(rid, req.body?.managerPin);
    if (!approver) {
      return res.status(403).json({
        error: 'Manager or owner PIN required to void or refund a bill.',
        requiresManagerPin: true,
      });
    }
    approverName = approver.name;
  }
  const bill = db.prepare('SELECT * FROM bills WHERE id = ? AND restaurant_id = ?').get(req.params.id, rid);
  if (!bill) return res.status(404).json({ error: 'Bill not found' });
  if (!['open', 'pending_payment', 'paid'].includes(bill.status)) {
    return res.status(409).json({ error: 'This bill has already been voided or refunded.' });
  }
  const reason = String(req.body?.reason || '').trim();
  if (reason.length < 3) {
    return res.status(400).json({ error: 'Please enter a clear reason (at least 3 characters) before voiding or refunding.' });
  }
  const hasCollectedPayment = Number(bill.paid_amount || 0) > 0;
  const requiresRefund = bill.status === 'paid' || hasCollectedPayment;
  const finalStatus = requiresRefund ? 'refunded' : 'voided';
  let refundAmount = 0;
  let refundMethod = '';
  let refundReference = '';
  if (requiresRefund) {
    const requestedRefund = Number(req.body?.refundAmount ?? bill.paid_amount);
    refundAmount = Number.isFinite(requestedRefund) ? round2(requestedRefund) : Number.NaN;
    refundMethod = String(req.body?.refundMethod || '').trim();
    refundReference = String(req.body?.refundReference || '').trim();
    if (!Number.isFinite(refundAmount) || !refundMethod) {
      return res.status(400).json({ error: 'A valid refund amount and method are required for a bill with collected payment.', requiresRefundRecord: true });
    }
    if (!['cash', 'upi', 'card', 'bank'].includes(refundMethod)) {
      return res.status(400).json({ error: 'Choose a valid refund method.', requiresRefundRecord: true });
    }
    if (refundAmount <= 0 || refundAmount > round2(Number(bill.paid_amount || 0))) {
      return res.status(400).json({ error: 'Refund amount must be greater than zero and cannot exceed the paid amount.', requiresRefundRecord: true });
    }
  }

  db.exec('BEGIN IMMEDIATE');
  try {
    db.prepare("UPDATE bills SET status = ?, void_reason = ?, closed_at = datetime('now'), closed_by = ? WHERE id = ? AND restaurant_id = ?").run(finalStatus, reason, req.user.name, bill.id, rid);
    if (requiresRefund) {
      db.prepare(`
        INSERT INTO refund_records
          (restaurant_id, bill_id, amount, method, reference, reason, actor_name, approver_name)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      `).run(rid, bill.id, refundAmount, refundMethod, refundReference, reason, req.user.name, approverName);
    }
    if (bill.table_id) {
      db.prepare("UPDATE dining_tables SET status = 'available', active_bill_id = NULL, current_guests = 0, seated_at = NULL WHERE id = ? AND active_bill_id = ?").run(bill.table_id, bill.id);
    }
    db.prepare('UPDATE alerts SET resolved = 1 WHERE bill_id = ?').run(bill.id);
    logAudit(rid, { actorId: req.user.id, actorName: req.user.name, actorRole: req.user.role, approverName, action: finalStatus === 'refunded' ? 'bill_refunded' : 'bill_voided', entity: 'bill', entityId: bill.id, details: { invoiceNo: bill.invoice_no, amount: bill.total_amount, reason, refundAmount, refundMethod, refundReference } });
    db.exec('COMMIT');
  } catch (err) {
    try { db.exec('ROLLBACK'); } catch {}
    throw err;
  }
  emitToRestaurant(rid, 'bill_updated', { billId: bill.id });
  res.json({ bill: getFullBill(bill.id, rid) });
});

// --- MENU CATEGORIES & ITEMS ---
router.get('/menu', (req, res) => {
  const rid = req.restaurant.id;
  const categories = db.prepare('SELECT * FROM menu_categories WHERE restaurant_id = ? ORDER BY sort_order ASC, id ASC').all(rid);
  const items = db.prepare('SELECT * FROM menu_items WHERE restaurant_id = ? ORDER BY sort_order ASC, id ASC').all(rid).map((it) => ({
    ...it,
    modifiers: (() => {
      try {
        return JSON.parse(it.modifiers_json || '[]');
      } catch {
        return [];
      }
    })(),
  }));
  res.json({ categories, items });
});

router.post('/menu/categories', requireRole('owner', 'manager'), (req, res) => {
  const rid = req.restaurant.id;
  const { name, description = '', icon = 'Utensils', sort_order = 10 } = req.body || {};
  if (!name?.trim()) return res.status(400).json({ error: 'Category name is required' });
  const result = db
    .prepare('INSERT INTO menu_categories (restaurant_id, name, description, icon, sort_order) VALUES (?, ?, ?, ?, ?)')
    .run(rid, name.trim(), description.trim(), icon, Number(sort_order) || 10);
  res.status(201).json({ category: db.prepare('SELECT * FROM menu_categories WHERE id = ?').get(Number(result.lastInsertRowid)) });
});

router.delete('/menu/categories/:id', requireRole('owner', 'manager'), (req, res) => {
  db.prepare('DELETE FROM menu_categories WHERE id = ? AND restaurant_id = ?').run(req.params.id, req.restaurant.id);
  res.json({ ok: true });
});

router.post('/menu/items', requireRole('owner', 'manager'), (req, res) => {
  const rid = req.restaurant.id;
  const {
    category_id,
    name,
    name_ml = '',
    short_code = '',
    station = 'main',
    allergens = '',
    description = '',
    price,
    cost_price = 0,
    image_url = '',
    dietary = 'veg',
    is_spicy = 0,
    is_bestseller = 0,
    is_available = 1,
    prep_minutes = 12,
    stock_count = null,
    modifiers = [],
  } = req.body || {};

  if (!category_id || !name?.trim() || price === undefined) {
    return res.status(400).json({ error: 'Category, name, and price are required' });
  }
  const result = db
    .prepare(`
      INSERT INTO menu_items (
        restaurant_id, category_id, name, name_ml, short_code, station, allergens, description, price, cost_price, image_url,
        dietary, is_spicy, is_bestseller, is_available, prep_minutes, stock_count, modifiers_json
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `)
    .run(
      rid,
      Number(category_id),
      name.trim(),
      String(name_ml || '').trim(),
      String(short_code || '').trim().toUpperCase(),
      String(station || 'main').trim(),
      String(allergens || '').trim(),
      description.trim(),
      round2(price),
      round2(cost_price),
      image_url.trim(),
      dietary,
      is_spicy ? 1 : 0,
      is_bestseller ? 1 : 0,
      is_available ? 1 : 0,
      Number(prep_minutes) || 12,
      stock_count === '' || stock_count === null || stock_count === undefined ? null : Number(stock_count),
      JSON.stringify(Array.isArray(modifiers) ? modifiers : [])
    );
  const item = db.prepare('SELECT * FROM menu_items WHERE id = ?').get(Number(result.lastInsertRowid));
  emitToRestaurant(rid, 'menu_updated', { itemId: item.id });
  res.status(201).json({ item: { ...item, modifiers: JSON.parse(item.modifiers_json || '[]') } });
});

router.patch('/menu/items/:id', requireRole('owner', 'manager', 'kitchen'), (req, res) => {
  const rid = req.restaurant.id;
  const existing = db.prepare('SELECT * FROM menu_items WHERE id = ? AND restaurant_id = ?').get(req.params.id, rid);
  if (!existing) return res.status(404).json({ error: 'Menu item not found' });

  const b = req.body || {};
  const nextStock = b.stock_count === undefined ? existing.stock_count : b.stock_count === '' || b.stock_count === null ? null : Number(b.stock_count);
  db.prepare(`
    UPDATE menu_items
    SET category_id = ?, name = ?, name_ml = ?, short_code = ?, station = ?, allergens = ?,
        description = ?, price = ?, cost_price = ?, image_url = ?,
        dietary = ?, is_spicy = ?, is_bestseller = ?, is_available = ?, prep_minutes = ?,
        stock_count = ?, modifiers_json = ?
    WHERE id = ? AND restaurant_id = ?
  `).run(
    b.category_id !== undefined ? Number(b.category_id) : existing.category_id,
    b.name !== undefined ? String(b.name).trim() : existing.name,
    b.name_ml !== undefined ? String(b.name_ml).trim() : existing.name_ml || '',
    b.short_code !== undefined ? String(b.short_code).trim().toUpperCase() : existing.short_code || '',
    b.station !== undefined ? String(b.station).trim() : existing.station || 'main',
    b.allergens !== undefined ? String(b.allergens).trim() : existing.allergens || '',
    b.description !== undefined ? String(b.description).trim() : existing.description,
    b.price !== undefined ? round2(b.price) : existing.price,
    b.cost_price !== undefined ? round2(b.cost_price) : existing.cost_price,
    b.image_url !== undefined ? String(b.image_url).trim() : existing.image_url,
    b.dietary !== undefined ? b.dietary : existing.dietary,
    b.is_spicy !== undefined ? (b.is_spicy ? 1 : 0) : existing.is_spicy,
    b.is_bestseller !== undefined ? (b.is_bestseller ? 1 : 0) : existing.is_bestseller,
    b.is_available !== undefined ? (b.is_available ? 1 : 0) : existing.is_available,
    b.prep_minutes !== undefined ? Number(b.prep_minutes) : existing.prep_minutes,
    nextStock,
    b.modifiers !== undefined ? JSON.stringify(b.modifiers) : existing.modifiers_json,
    existing.id,
    rid
  );
  const item = db.prepare('SELECT * FROM menu_items WHERE id = ?').get(existing.id);
  queueQrSync(rid, 'menu_item', item.id, { id: item.id, name: item.name, price: item.price, is_available: item.is_available });
  emitToRestaurant(rid, 'menu_updated', { itemId: item.id });
  res.json({ item: { ...item, modifiers: JSON.parse(item.modifiers_json || '[]') } });
});

router.delete('/menu/items/:id', requireRole('owner', 'manager'), (req, res) => {
  db.prepare('DELETE FROM menu_items WHERE id = ? AND restaurant_id = ?').run(req.params.id, req.restaurant.id);
  emitToRestaurant(req.restaurant.id, 'menu_updated', { deleted: req.params.id });
  res.json({ ok: true });
});

// --- LOCAL OFFLINE DISH IMAGE UPLOAD (H11) ---
router.post('/menu/upload-image', requireRole('owner', 'manager'), (req, res) => {
  const { dataUrl, filename = 'dish.jpg' } = req.body || {};
  if (!dataUrl || typeof dataUrl !== 'string') {
    return res.status(400).json({ error: 'Image data is required' });
  }
  const match = /^data:image\/(jpeg|jpg|png|webp);base64,([A-Za-z0-9+/=]+)$/.exec(dataUrl);
  if (!match) {
    return res.status(400).json({ error: 'Only JPEG, PNG, or WebP images are supported.' });
  }
  const ext = match[1] === 'jpeg' ? 'jpg' : match[1];
  const buf = Buffer.from(match[2], 'base64');
  if (buf.length > 2 * 1024 * 1024) {
    return res.status(400).json({ error: 'Image must be smaller than 2 MB.' });
  }
  const safeBase = String(filename).replace(/[^a-z0-9_-]/gi, '').slice(0, 24) || 'dish';
  const outName = `${req.restaurant.id}-${safeBase}-${Date.now()}-${crypto.randomBytes(3).toString('hex')}.${ext}`;
  fs.mkdirSync(uploadsDir, { recursive: true });
  fs.writeFileSync(path.join(uploadsDir, outName), buf);
  res.status(201).json({ url: `/uploads/${outName}`, sizeBytes: buf.length });
});

// --- MONTHLY REVENUE ANALYTICS & EXPENSES ---
router.get('/analytics/revenue', requireRole('owner', 'manager'), requirePlanFeature('revenue'), (req, res) => {
  const rid = req.restaurant.id;
  const tz = req.restaurant.timezone || 'Asia/Kolkata';
  const defaultMonth = getBusinessMonth(new Date(), tz);
  const month = req.query.month && /^\d{4}-\d{2}$/.test(req.query.month) ? req.query.month : defaultMonth;
  const mBounds = tzMonthBoundsUtcSql(month, tz);

  // Previous month string for MoM comparison
  const [y, m] = month.split('-').map(Number);
  const prevDate = new Date(Date.UTC(y, m - 2, 15));
  const prevMonth = prevDate.toISOString().slice(0, 7);
  const pBounds = tzMonthBoundsUtcSql(prevMonth, tz);

  const monthSummary = db
    .prepare(`
      SELECT COUNT(*) as orders,
             COALESCE(SUM(subtotal), 0) as gross_sales,
             COALESCE(SUM(discount_amount), 0) as discounts,
             COALESCE(SUM(tax_amount), 0) as tax_collected,
             COALESCE(SUM(service_charge), 0) as service_charges,
             COALESCE(SUM(delivery_fee), 0) as delivery_fees,
             COALESCE(SUM(tip_amount), 0) as tips,
             COALESCE(SUM(subtotal - discount_amount), 0) as net_sales,
             COALESCE(SUM(total_amount), 0) as total_collected
      FROM bills
      WHERE restaurant_id = ? AND status = 'paid'
        AND COALESCE(closed_at, opened_at) >= ? AND COALESCE(closed_at, opened_at) < ?
    `)
    .get(rid, mBounds.startSql, mBounds.endSql);

  const prevSummary = db
    .prepare(`
      SELECT COUNT(*) as orders,
             COALESCE(SUM(subtotal - discount_amount), 0) as net_sales
      FROM bills
      WHERE restaurant_id = ? AND status = 'paid'
        AND COALESCE(closed_at, opened_at) >= ? AND COALESCE(closed_at, opened_at) < ?
    `)
    .get(rid, pBounds.startSql, pBounds.endSql);

  const refundedRow = db
    .prepare(`
      SELECT COUNT(*) as count, COALESCE(SUM(total_amount), 0) as amount
      FROM bills
      WHERE restaurant_id = ? AND status IN ('voided', 'refunded')
        AND COALESCE(closed_at, opened_at) >= ? AND COALESCE(closed_at, opened_at) < ?
    `)
    .get(rid, mBounds.startSql, mBounds.endSql);

  const byChannel = db
    .prepare(`
      SELECT channel, COUNT(*) as orders, ROUND(SUM(total_amount), 2) as revenue, ROUND(SUM(subtotal - discount_amount), 2) as net_sales
      FROM bills
      WHERE restaurant_id = ? AND status = 'paid'
        AND COALESCE(closed_at, opened_at) >= ? AND COALESCE(closed_at, opened_at) < ?
      GROUP BY channel
    `)
    .all(rid, mBounds.startSql, mBounds.endSql);

  const byPayment = db
    .prepare(`
      SELECT method, SUM(count) as count, ROUND(SUM(amount), 2) as amount
      FROM (
        SELECT bp.method as method, COUNT(*) as count, SUM(bp.amount) as amount
        FROM bill_payments bp
        JOIN bills b ON b.id = bp.bill_id
        WHERE bp.restaurant_id = ? AND b.status = 'paid'
          AND COALESCE(b.closed_at, b.opened_at) >= ? AND COALESCE(b.closed_at, b.opened_at) < ?
        GROUP BY bp.method
        UNION ALL
        SELECT COALESCE(NULLIF(b.payment_method, ''), 'unpaid') as method, COUNT(*) as count, SUM(b.total_amount) as amount
        FROM bills b
        WHERE b.restaurant_id = ? AND b.status = 'paid'
          AND COALESCE(b.closed_at, b.opened_at) >= ? AND COALESCE(b.closed_at, b.opened_at) < ?
          AND NOT EXISTS (SELECT 1 FROM bill_payments bp WHERE bp.bill_id = b.id)
        GROUP BY method
      )
      GROUP BY method
    `)
    .all(rid, mBounds.startSql, mBounds.endSql, rid, mBounds.startSql, mBounds.endSql);

  const monthBills = db
    .prepare(`
      SELECT opened_at, COALESCE(closed_at, opened_at) as ts, channel, total_amount, subtotal, discount_amount
      FROM bills
      WHERE restaurant_id = ? AND status = 'paid'
        AND COALESCE(closed_at, opened_at) >= ? AND COALESCE(closed_at, opened_at) < ?
    `)
    .all(rid, mBounds.startSql, mBounds.endSql);

  const daysInMonth = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const dailyMap = new Map();
  for (let d = 1; d <= daysInMonth; d++) {
    const dayStr = `${month}-${String(d).padStart(2, '0')}`;
    dailyMap.set(dayStr, { day: dayStr, day_num: d, orders: 0, total: 0, dine_in: 0, delivery: 0, pickup: 0 });
  }
  const hourMap = new Map(Array.from({ length: 24 }, (_, h) => [h, { hour: h, orders: 0, revenue: 0 }]));

  for (const b of monthBills) {
    const dk = getBusinessDate(b.ts, tz);
    const slot = dailyMap.get(dk);
    const net = Math.max(0, Number(b.subtotal || 0) - Number(b.discount_amount || 0));
    if (slot) {
      slot.orders += 1;
      slot.total = round2(slot.total + net);
      if (b.channel === 'dine_in') slot.dine_in = round2(slot.dine_in + net);
      else if (b.channel === 'delivery') slot.delivery = round2(slot.delivery + net);
      else slot.pickup = round2(slot.pickup + net);
    }
    const hr = getHourInTz(b.opened_at, tz);
    const hSlot = hourMap.get(hr);
    if (hSlot) {
      hSlot.orders += 1;
      hSlot.revenue = round2(hSlot.revenue + net);
    }
  }
  const daily = Array.from(dailyMap.values());
  const peakHours = Array.from(hourMap.values());

  const topItems = db
    .prepare(`
      SELECT oi.name,
             SUM(oi.quantity) as qty,
             ROUND(SUM(oi.unit_price * oi.quantity), 2) as revenue,
             ROUND(SUM((oi.unit_price - oi.cost_price) * oi.quantity), 2) as gross_profit
      FROM order_items oi
      JOIN bills b ON b.id = oi.bill_id
      WHERE oi.restaurant_id = ? AND oi.item_status != 'voided' AND b.status = 'paid'
        AND substr(COALESCE(b.closed_at, b.opened_at), 1, 7) = ?
      GROUP BY oi.name
      ORDER BY revenue DESC
      LIMIT 10
    `)
    .all(rid, month);

  // COGS for selected month
  const cogsRow = db
    .prepare(`
      SELECT COALESCE(SUM(oi.cost_price * oi.quantity), 0) as cogs
      FROM order_items oi
      JOIN bills b ON b.id = oi.bill_id
      WHERE oi.restaurant_id = ? AND oi.item_status != 'voided' AND b.status = 'paid'
        AND substr(COALESCE(b.closed_at, b.opened_at), 1, 7) = ?
    `)
    .get(rid, month);

  const expensesList = db
    .prepare('SELECT * FROM expenses WHERE restaurant_id = ? AND month = ? ORDER BY expense_date DESC, id DESC')
    .all(rid, month);

  const totalExpenses = round2(expensesList.reduce((s, e) => s + Number(e.amount || 0), 0));
  // Net Revenue excludes pass-through GST liability and staff tips so Net Revenue <= Gross Sales
  const netSales = round2(Math.max(0, monthSummary.net_sales));
  const netRevenue = netSales;
  const totalCollected = round2(monthSummary.total_collected);
  const grossProfit = round2(netSales - Number(cogsRow.cogs || 0));
  const netProfit = round2(netRevenue - totalExpenses);
  const profitMargin = netRevenue > 0 ? round2((netProfit / netRevenue) * 100) : 0;

  // 12-month history (revenue ex-GST/tips vs expenses vs profit)
  const monthlySeries = db
    .prepare(`
      SELECT substr(COALESCE(closed_at, opened_at), 1, 7) as month,
             COUNT(*) as orders,
             ROUND(SUM(subtotal - discount_amount), 2) as revenue,
             ROUND(SUM(CASE WHEN channel = 'dine_in' THEN subtotal - discount_amount ELSE 0 END), 2) as dine_in,
             ROUND(SUM(CASE WHEN channel = 'delivery' THEN subtotal - discount_amount ELSE 0 END), 2) as delivery,
             ROUND(SUM(CASE WHEN channel = 'pickup' THEN subtotal - discount_amount ELSE 0 END), 2) as pickup
      FROM bills
      WHERE restaurant_id = ? AND status = 'paid'
      GROUP BY month
      ORDER BY month DESC
      LIMIT 12
    `)
    .all(rid)
    .reverse();

  const expByMonth = new Map(
    db
      .prepare('SELECT month, ROUND(SUM(amount), 2) as total FROM expenses WHERE restaurant_id = ? GROUP BY month')
      .all(rid)
      .map((r) => [r.month, Number(r.total || 0)])
  );

  const twelveMonth = monthlySeries.map((r) => {
    const exp = expByMonth.get(r.month) || 0;
    return { ...r, expenses: round2(exp), profit: round2(r.revenue - exp) };
  });

  const prevNet = round2(prevSummary.net_sales);
  const momGrowth =
    prevNet > 0
      ? round2(((netRevenue - prevNet) / prevNet) * 100)
      : 0;

  res.json({
    month,
    prevMonth,
    kpis: {
      orders: monthSummary.orders || 0,
      grossSales: round2(monthSummary.gross_sales),
      discounts: round2(monthSummary.discounts),
      taxCollected: round2(monthSummary.tax_collected),
      serviceCharges: round2(monthSummary.service_charges),
      deliveryFees: round2(monthSummary.delivery_fees),
      tips: round2(monthSummary.tips),
      netSales,
      netRevenue,
      totalCollected,
      grossProfit,
      prevRevenue: prevNet,
      momGrowth,
      aov: monthSummary.orders > 0 ? round2(netRevenue / monthSummary.orders) : 0,
      cogs: round2(cogsRow.cogs),
      expenses: totalExpenses,
      netProfit,
      profitMargin,
      refundedCount: refundedRow.count || 0,
      refundedAmount: round2(refundedRow.amount),
      target: Number(req.restaurant.monthly_target || 450000),
    },
    byChannel,
    byPayment,
    daily,
    peakHours,
    topItems,
    expenses: expensesList,
    twelveMonth,
  });
});

// CSV Export for Monthly Revenue
router.get('/analytics/revenue/export', requireRole('owner', 'manager'), requirePlanFeature('revenue'), (req, res) => {
  const rid = req.restaurant.id;
  const now = new Date();
  const month = req.query.month && /^\d{4}-\d{2}$/.test(req.query.month)
    ? req.query.month
    : `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;

  const rows = db
    .prepare(`
      SELECT b.invoice_no, b.opened_at, b.closed_at, b.channel, COALESCE(t.code, '') as table_code,
             b.customer_name, b.status, b.subtotal, b.discount_amount, b.tax_amount,
             b.service_charge, b.delivery_fee, b.tip_amount, b.total_amount, b.payment_method
      FROM bills b
      LEFT JOIN dining_tables t ON t.id = b.table_id
      WHERE b.restaurant_id = ? AND substr(COALESCE(b.closed_at, b.opened_at), 1, 7) = ?
      ORDER BY b.opened_at ASC
    `)
    .all(rid, month);

  const header = ['Invoice', 'Opened At', 'Closed At', 'Channel', 'Table', 'Customer', 'Status', 'Subtotal', 'Discount', 'Tax', 'Service Charge', 'Delivery Fee', 'Tip', 'Total', 'Payment Method'];
  const csvLines = [header.join(',')];
  for (const r of rows) {
    csvLines.push(
      [
        r.invoice_no, r.opened_at, r.closed_at || '', r.channel, r.table_code,
        `"${String(r.customer_name || '').replace(/"/g, '""')}"`, r.status,
        r.subtotal, r.discount_amount, r.tax_amount, r.service_charge, r.delivery_fee, r.tip_amount, r.total_amount, r.payment_method,
      ].join(',')
    );
  }

  res.setHeader('Content-Type', 'text/csv');
  res.setHeader('Content-Disposition', `attachment; filename="tableflow-revenue-${month}.csv"`);
  res.send(csvLines.join('\n'));
});

// Expenses CRUD
router.post('/expenses', requireRole('owner', 'manager'), requirePlanFeature('revenue'), (req, res) => {
  const rid = req.restaurant.id;
  const { expense_date, category = 'other', description, amount } = req.body || {};
  if (!expense_date || !description?.trim() || !amount) {
    return res.status(400).json({ error: 'Date, description, and amount are required' });
  }
  const month = String(expense_date).slice(0, 7);
  const result = db
    .prepare('INSERT INTO expenses (restaurant_id, month, expense_date, category, description, amount) VALUES (?, ?, ?, ?, ?, ?)')
    .run(rid, month, expense_date, category, description.trim(), round2(amount));
  res.status(201).json({ expense: db.prepare('SELECT * FROM expenses WHERE id = ?').get(Number(result.lastInsertRowid)) });
});

router.delete('/expenses/:id', requireRole('owner', 'manager'), requirePlanFeature('revenue'), (req, res) => {
  db.prepare('DELETE FROM expenses WHERE id = ? AND restaurant_id = ?').run(req.params.id, req.restaurant.id);
  res.json({ ok: true });
});

// --- PROMOS ---
router.get('/promos', requireRole('owner', 'manager', 'cashier'), requirePlanFeature('promos'), (req, res) => {
  const promos = db.prepare('SELECT * FROM promos WHERE restaurant_id = ? ORDER BY id DESC').all(req.restaurant.id);
  res.json({ promos });
});

router.post('/promos', requireRole('owner', 'manager'), requirePlanFeature('promos'), (req, res) => {
  const rid = req.restaurant.id;
  const { code, type = 'percent', value, min_order = 0, max_discount = null, channel = 'all', starts_at = '', ends_at = '', usage_limit = null } = req.body || {};
  if (!code?.trim() || !value) return res.status(400).json({ error: 'Promo code and value are required' });
  try {
    const result = db
      .prepare('INSERT INTO promos (restaurant_id, code, type, value, min_order, max_discount, channel, starts_at, ends_at, usage_limit) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
      .run(rid, code.trim().toUpperCase(), type, Number(value), Number(min_order) || 0, max_discount ? Number(max_discount) : null, channel, String(starts_at || ''), String(ends_at || ''), usage_limit ? Number(usage_limit) : null);
    res.status(201).json({ promo: db.prepare('SELECT * FROM promos WHERE id = ?').get(Number(result.lastInsertRowid)) });
  } catch (err) {
    res.status(409).json({ error: 'Promo code already exists' });
  }
});

router.patch('/promos/:id', requireRole('owner', 'manager'), requirePlanFeature('promos'), (req, res) => {
  db.prepare('UPDATE promos SET active = ? WHERE id = ? AND restaurant_id = ?').run(
    req.body?.active ? 1 : 0,
    req.params.id,
    req.restaurant.id
  );
  res.json({ ok: true });
});

router.delete('/promos/:id', requireRole('owner', 'manager'), requirePlanFeature('promos'), (req, res) => {
  db.prepare('DELETE FROM promos WHERE id = ? AND restaurant_id = ?').run(req.params.id, req.restaurant.id);
  res.json({ ok: true });
});

// --- CUSTOMERS CRM ---
router.get('/customers', requireRole('owner', 'manager'), requirePlanFeature('customers'), (req, res) => {
  const q = req.query.q ? `%${req.query.q.trim()}%` : null;
  const customers = q
    ? db.prepare('SELECT * FROM customers WHERE restaurant_id = ? AND (name LIKE ? OR phone LIKE ? OR address LIKE ?) ORDER BY total_spent DESC LIMIT 100').all(req.restaurant.id, q, q, q)
    : db.prepare('SELECT * FROM customers WHERE restaurant_id = ? ORDER BY total_spent DESC LIMIT 100').all(req.restaurant.id);
  res.json({ customers });
});

router.get('/customers/:id', requireRole('owner', 'manager'), requirePlanFeature('customers'), (req, res) => {
  const customer = db.prepare('SELECT * FROM customers WHERE id = ? AND restaurant_id = ?').get(req.params.id, req.restaurant.id);
  if (!customer) return res.status(404).json({ error: 'Customer not found' });
  const bills = db
    .prepare('SELECT id, invoice_no, channel, status, total_amount, payment_method, opened_at, closed_at FROM bills WHERE restaurant_id = ? AND customer_phone = ? ORDER BY id DESC LIMIT 30')
    .all(req.restaurant.id, customer.phone);
  res.json({ customer, bills });
});

router.post('/customers/:id/anonymize', requireRole('owner'), requirePlanFeature('customers'), (req, res) => {
  const rid = req.restaurant.id;
  const customer = db.prepare('SELECT * FROM customers WHERE id = ? AND restaurant_id = ?').get(req.params.id, rid);
  if (!customer) return res.status(404).json({ error: 'Customer not found' });
  const anonPhone = `ANON-${customer.id}`;
  db.prepare("UPDATE customers SET name = 'Anonymised Guest', phone = ?, email = '', address = '', marketing_consent = 0 WHERE id = ? AND restaurant_id = ?").run(anonPhone, customer.id, rid);
  logAudit(rid, { actorId: req.user.id, actorName: req.user.name, actorRole: req.user.role, action: 'customer_anonymized', entity: 'customer', entityId: customer.id, details: {} });
  res.json({ ok: true });
});

// --- ALERTS ---
router.get('/alerts', (req, res) => {
  const alerts = db.prepare('SELECT * FROM alerts WHERE restaurant_id = ? AND resolved = 0 ORDER BY id DESC LIMIT 30').all(req.restaurant.id);
  res.json({ alerts });
});

router.post('/alerts/:id/resolve', (req, res) => {
  db.prepare('UPDATE alerts SET resolved = 1 WHERE id = ? AND restaurant_id = ?').run(req.params.id, req.restaurant.id);
  emitToRestaurant(req.restaurant.id, 'alert_resolved', { id: req.params.id });
  res.json({ ok: true });
});

router.post('/alerts/resolve-all', (req, res) => {
  const includePayment = req.body?.includePaymentAlerts === true;
  if (includePayment) {
    db.prepare('UPDATE alerts SET resolved = 1 WHERE restaurant_id = ?').run(req.restaurant.id);
  } else {
    // Section 4.3: Never silently clear payment claims or bill requests
    const ids = db
      .prepare("SELECT id FROM alerts WHERE restaurant_id = ? AND resolved = 0 AND type NOT IN ('payment_claimed', 'request_bill')")
      .all(req.restaurant.id)
      .map((r) => r.id);
    if (ids.length > 0) {
      db.prepare(`UPDATE alerts SET resolved = 1 WHERE id IN (${ids.map(() => '?').join(',')})`).run(...ids);
    }
    emitToRestaurant(req.restaurant.id, 'alert_resolved', { all: false, clearedIds: ids });
    return res.json({ ok: true, clearedIds: ids, skippedProtected: true });
  }
  emitToRestaurant(req.restaurant.id, 'alert_resolved', { all: true });
  res.json({ ok: true });
});

router.post('/alerts/unresolve', (req, res) => {
  const ids = Array.isArray(req.body?.ids) ? req.body.ids.map(Number).filter(Boolean) : [];
  if (ids.length > 0) {
    db.prepare(`UPDATE alerts SET resolved = 0 WHERE restaurant_id = ? AND id IN (${ids.map(() => '?').join(',')})`).run(req.restaurant.id, ...ids);
    emitToRestaurant(req.restaurant.id, 'alert_created', { restored: true });
  }
  res.json({ ok: true });
});

// --- SETTINGS & STAFF & SAAS PLAN ---
router.get('/settings', requireRole('owner', 'manager'), (req, res) => {
  const staff = db
    .prepare('SELECT id, name, email, role, pin, active, created_at FROM users WHERE restaurant_id = ? ORDER BY id ASC')
    .all(req.restaurant.id)
    .map(({ pin, ...u }) => ({ ...u, hasPin: Boolean(pin) }));
  res.json({ restaurant: sanitizeRestaurant(req.restaurant), subscription: getSubscriptionStatus(req.restaurant), staff });
});

router.patch('/settings', requireRole('owner'), (req, res) => {
  const rid = req.restaurant.id;
  // Require owner password re-entry when changing UPI ID (Section 14)
  if (
    req.body &&
    Object.prototype.hasOwnProperty.call(req.body, 'upi_id') &&
    String(req.body.upi_id || '').trim() !== String(req.restaurant.upi_id || '').trim()
  ) {
    const ownerRow = db.prepare('SELECT password_hash FROM users WHERE id = ?').get(req.user.id);
    if (!req.body.currentPassword || !verifyPassword(req.body.currentPassword, ownerRow?.password_hash)) {
      return res.status(403).json({
        error: 'Enter your current owner password to change the UPI ID.',
        requiresPassword: true,
      });
    }
  }
  // Section 4.12: Validate GSTIN when Regular GST is selected
  const nextGstType = req.body?.gst_type ?? req.restaurant.gst_type;
  const nextGstin = req.body?.gstin !== undefined ? String(req.body.gstin || '').trim().toUpperCase() : req.restaurant.gstin;
  if (nextGstin && !isValidGstin(nextGstin)) {
    return res.status(400).json({ error: 'Invalid GSTIN format. Expected 15 characters (e.g. 32ABCDE1234F1Z5).' });
  }
  if (req.body?.gst_type === 'regular') {
    const gstin = String(req.body?.gstin ?? req.restaurant.gstin ?? '').trim().toUpperCase();
    if (!/^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/.test(gstin)) {
      return res.status(400).json({ error: 'A valid 15-character GSTIN is required for Regular GST.' });
    }
    if (Object.prototype.hasOwnProperty.call(req.body || {}, 'business_email')) {
      const businessEmail = String(req.body.business_email || '').trim();
      if (businessEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(businessEmail)) {
        return res.status(400).json({ error: 'Enter a valid business contact email address.' });
      }
    }
  }

  // Paid package ('plan') cannot be freely changed through settings; use /api/admin/plan/activate with a licence key.
  const allowed = [
    'name', 'tagline', 'cuisine', 'address', 'phone', 'email', 'business_email',
    'currency', 'currency_symbol', 'tax_rate', 'tax_label', 'split_tax',
    'gstin', 'gst_type', 'timezone', 'round_off_enabled',
    'service_charge_rate', 'delivery_fee', 'free_delivery_min',
    'upi_id', 'upi_name', 'accent_color', 'monthly_target',
    'logo_emoji', 'accept_dine_in', 'accept_delivery', 'accept_pickup', 'open_hours',
    'open_time', 'close_time', 'enforce_hours', 'backup_dir', 'cogs_mode',
    'public_qr_url', 'cloud_sync_endpoint', 'cloud_backup_endpoint',
  ];
  const updates = [];
  const params = [];
  const changed = [];
  for (const key of allowed) {
    if (req.body && Object.prototype.hasOwnProperty.call(req.body, key)) {
      updates.push(`${key} = ?`);
      params.push(
        key === 'public_qr_url'
          ? String(req.body[key] || '').trim().replace(/\/+$/, '')
          : key === 'business_email'
            ? String(req.body[key] || '').trim().toLowerCase()
            : req.body[key]
      );
      changed.push(key);
    }
  }
  if (req.body && Object.prototype.hasOwnProperty.call(req.body, 'plan') && req.body.plan !== req.restaurant.plan) {
    if (process.env.ALLOW_PLAN_SWITCH === '1') {
      const validPlan = ['starter', 'growth', 'pro', 'enterprise'].includes(req.body.plan) ? req.body.plan : req.restaurant.plan;
      updates.push('plan = ?');
      params.push(validPlan);
      changed.push('plan');
    } else if (updates.length === 0) {
      return res.status(403).json({
        error: 'Changing packages requires a valid licence key via Activate Package.',
      });
    }
  }
  if (updates.length > 0) {
    params.push(rid);
    db.prepare(`UPDATE restaurants SET ${updates.join(', ')} WHERE id = ?`).run(...params);
    logAudit(rid, { actorId: req.user.id, actorName: req.user.name, actorRole: req.user.role, action: 'settings_updated', entity: 'restaurant', entityId: rid, details: { fields: changed } });
  }
  const restaurant = db.prepare('SELECT * FROM restaurants WHERE id = ?').get(rid);
  res.json({ restaurant: sanitizeRestaurant(restaurant) });
});

// Activate or renew a subscription package with a signed monthly or annual licence key.
router.post('/plan/activate', requireRole('owner'), async (req, res) => {
  const rid = req.restaurant.id;
  const { plan, licenceKey } = req.body || {};
  const requestedBillingCycle = String(req.body?.billingCycle || '').trim().toLowerCase();
  if (!['starter', 'growth', 'pro', 'enterprise'].includes(plan)) {
    return res.status(400).json({ error: 'Select a valid package.' });
  }
  if (requestedBillingCycle && !['annual', 'monthly'].includes(requestedBillingCycle)) {
    return res.status(400).json({ error: 'Select a valid billing cycle.' });
  }
  const today = new Date().toISOString().slice(0, 10);
  let nextExpiresAt = new Date(Date.now() + 365 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
  let billingCycle = 'annual';

  if (process.env.ALLOW_PLAN_SWITCH !== '1') {
    const check = verifyAnnualLicenceKey(req.restaurant.licence_id || rid, plan, licenceKey, rid);
    if (!check.valid) {
      return res.status(403).json({
        error: 'Invalid or expired licence key for this shop and package.',
      });
    }
    billingCycle = check.billingCycle || 'annual';
    if (requestedBillingCycle && requestedBillingCycle !== billingCycle) {
      return res.status(400).json({ error: 'The licence key billing cycle does not match the selected cycle.' });
    }
    if (billingCycle === 'monthly') {
      nextExpiresAt = check.expiresAt;
    } else {
      // Extend annual renewals from the existing expiry when activated early.
      const currentExp = req.restaurant.billing_cycle === 'annual' &&
        req.restaurant.plan === plan &&
        req.restaurant.licence_expires_at &&
        req.restaurant.licence_expires_at > today
        ? new Date(`${req.restaurant.licence_expires_at.slice(0, 10)}T00:00:00Z`)
        : null;
      if (currentExp && !Number.isNaN(currentExp.getTime())) {
        const extended = new Date(currentExp.getTime() + 365 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
        nextExpiresAt = check.expiresAt && extended > check.expiresAt ? check.expiresAt : extended;
      } else if (check.expiresAt) {
        nextExpiresAt = check.expiresAt;
      }
    }
  }

  db.prepare(
    'UPDATE restaurants SET plan = ?, billing_cycle = ?, licence_started_at = ?, licence_expires_at = ? WHERE id = ?'
  ).run(plan, billingCycle, today, nextExpiresAt, rid);
  logAudit(rid, {
    actorId: req.user.id,
    actorName: req.user.name,
    actorRole: req.user.role,
    action: 'subscription_activated',
    entity: 'restaurant',
    entityId: rid,
    details: { plan, billingCycle, startsAt: today, expiresAt: nextExpiresAt },
  });
  const restaurant = db.prepare('SELECT * FROM restaurants WHERE id = ?').get(rid);
  let publicStorefrontWarning = '';
  if (restaurant.cloud_sync_endpoint) {
    try {
      await pushPublicSnapshot(rid);
    } catch (error) {
      publicStorefrontWarning = 'Licence is active locally, but the online storefront did not receive the renewal yet. Check the connection and sync again.';
      console.error(`Failed to sync renewed subscription for restaurant ${rid}:`, error);
    }
  }
  res.json({
    restaurant: sanitizeRestaurant(restaurant),
    subscription: getSubscriptionStatus(restaurant),
    message: `${billingCycle === 'monthly' ? 'Monthly' : 'Annual'} package active: ${plan} (valid until ${nextExpiresAt})`,
    ...(publicStorefrontWarning ? { warning: publicStorefrontWarning } : {}),
  });
});

router.post('/staff', requireRole('owner'), requirePlanFeature('staff'), (req, res) => {
  const rid = req.restaurant.id;
  const { name, email, password, role = 'waiter', pin } = req.body || {};
  if (!name?.trim() || !email?.trim()) return res.status(400).json({ error: 'Name and email are required' });
  if (!['manager', 'kitchen', 'waiter', 'cashier'].includes(role)) {
    return res.status(400).json({ error: 'Invalid staff role' });
  }
  const pinCheck = validatePinStrength(pin);
  if (!pinCheck.ok) {
    return res.status(400).json({ error: pinCheck.error });
  }
  const tempPassword = password && password.length >= 6 ? password : crypto.randomBytes(8).toString('hex');
  try {
    const result = db
      .prepare('INSERT INTO users (restaurant_id, name, email, password_hash, role, pin) VALUES (?, ?, ?, ?, ?, ?)')
      .run(rid, name.trim(), email.trim().toLowerCase(), hashPassword(tempPassword), role, hashPin(pinCheck.pin));
    const staff = sanitizeUser(db.prepare('SELECT * FROM users WHERE id = ?').get(Number(result.lastInsertRowid)));
    logAudit(rid, { actorId: req.user.id, actorName: req.user.name, actorRole: req.user.role, action: 'staff_created', entity: 'user', entityId: staff.id, details: { name: staff.name, role } });
    res.status(201).json({ staff });
  } catch {
    res.status(409).json({ error: 'Email already exists' });
  }
});

router.delete('/staff/:id', requireRole('owner'), (req, res) => {
  const rid = req.restaurant.id;
  const targetId = Number(req.params.id);
  if (targetId === req.user.id) {
    return res.status(400).json({ error: 'You cannot delete your own account' });
  }
  const target = db.prepare('SELECT id, name, role FROM users WHERE id = ? AND restaurant_id = ?').get(targetId, rid);
  if (!target) return res.status(404).json({ error: 'Staff member not found' });
  if (target.role === 'owner') {
    const ownerCount = db.prepare("SELECT COUNT(*) as c FROM users WHERE restaurant_id = ? AND role = 'owner' AND active = 1").get(rid)?.c || 0;
    if (ownerCount <= 1) {
      return res.status(400).json({ error: 'Cannot delete the last active Owner account.' });
    }
  }
  db.prepare('DELETE FROM users WHERE id = ? AND restaurant_id = ?').run(targetId, rid);
  logAudit(rid, { actorId: req.user.id, actorName: req.user.name, actorRole: req.user.role, action: 'staff_deleted', entity: 'user', entityId: targetId, details: { name: target.name, role: target.role } });
  res.json({ ok: true });
});

// --- OFFLINE STORAGE, BACKUPS & MINIMAL QR SYNC ---
router.get('/storage', requireRole('owner', 'manager'), (req, res) => {
  res.json(getStorageInfo(req.restaurant.id));
});

// --- CCTV ---
router.get('/cctv/cameras', requireRole('owner'), requirePlanFeature('cctv'), (req, res) => {
  const cameras = db.prepare('SELECT id, name, location, source_url, live_url, playback_url, active, sort_order FROM cctv_cameras WHERE restaurant_id = ? ORDER BY sort_order ASC, id ASC').all(req.restaurant.id);
  res.json({ cameras });
});

router.post('/cctv/cameras', requireRole('owner'), requirePlanFeature('cctv'), (req, res) => {
  const { name, location = '', source_url = '', live_url = '', playback_url = '', active = 1, sort_order = 0 } = req.body || {};
  if (!String(name || '').trim()) return res.status(400).json({ error: 'Camera name is required.' });
  const result = db.prepare(`
    INSERT INTO cctv_cameras (restaurant_id, name, location, source_url, live_url, playback_url, active, sort_order)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `).run(req.restaurant.id, String(name).trim(), String(location).trim(), String(source_url).trim(), String(live_url).trim(), String(playback_url).trim(), active ? 1 : 0, Number(sort_order) || 0);
  const camera = db.prepare('SELECT id, name, location, source_url, live_url, playback_url, active, sort_order FROM cctv_cameras WHERE id = ?').get(Number(result.lastInsertRowid));
  logAudit(req.restaurant.id, { actorId: req.user.id, actorName: req.user.name, actorRole: req.user.role, action: 'cctv_camera_added', entity: 'camera', entityId: camera.id, details: { name: camera.name } });
  res.status(201).json({ camera });
});

router.patch('/cctv/cameras/:id', requireRole('owner'), requirePlanFeature('cctv'), (req, res) => {
  const camera = db.prepare('SELECT id FROM cctv_cameras WHERE id = ? AND restaurant_id = ?').get(req.params.id, req.restaurant.id);
  if (!camera) return res.status(404).json({ error: 'Camera not found.' });
  const allowed = ['name', 'location', 'source_url', 'live_url', 'playback_url', 'active', 'sort_order'];
  const updates = [];
  const params = [];
  for (const key of allowed) {
    if (Object.prototype.hasOwnProperty.call(req.body || {}, key)) {
      updates.push(`${key} = ?`);
      params.push(key === 'active' ? (req.body[key] ? 1 : 0) : key === 'sort_order' ? Number(req.body[key]) || 0 : String(req.body[key] || '').trim());
    }
  }
  if (updates.length === 0) return res.status(400).json({ error: 'No camera changes supplied.' });
  params.push(camera.id, req.restaurant.id);
  db.prepare(`UPDATE cctv_cameras SET ${updates.join(', ')} WHERE id = ? AND restaurant_id = ?`).run(...params);
  const updated = db.prepare('SELECT id, name, location, source_url, live_url, playback_url, active, sort_order FROM cctv_cameras WHERE id = ?').get(camera.id);
  logAudit(req.restaurant.id, { actorId: req.user.id, actorName: req.user.name, actorRole: req.user.role, action: 'cctv_camera_updated', entity: 'camera', entityId: camera.id, details: { fields: Object.keys(req.body || {}) } });
  res.json({ camera: updated });
});

router.delete('/cctv/cameras/:id', requireRole('owner'), requirePlanFeature('cctv'), (req, res) => {
  const result = db.prepare('DELETE FROM cctv_cameras WHERE id = ? AND restaurant_id = ?').run(req.params.id, req.restaurant.id);
  if (result.changes === 0) return res.status(404).json({ error: 'Camera not found.' });
  logAudit(req.restaurant.id, { actorId: req.user.id, actorName: req.user.name, actorRole: req.user.role, action: 'cctv_camera_deleted', entity: 'camera', entityId: req.params.id, details: {} });
  res.json({ ok: true });
});

router.post('/network/test', requireRole('owner', 'manager'), async (req, res) => {
  const raw = String(req.body?.url || '').trim().replace(/\/+$/, '');
  if (!/^https?:\/\/(?:192\.168\.|10\.|172\.(?:1[6-9]|2\d|3[01])\.)/.test(raw)) {
    return res.status(400).json({ error: 'Use a private LAN HTTP address.' });
  }
  try {
    const response = await fetch(`${raw}/api/health`, { signal: AbortSignal.timeout(2500) });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const health = await response.json();
    res.json({ ok: true, url: raw, health });
  } catch (err) {
    res.status(400).json({ ok: false, error: `Address did not respond: ${err.message}` });
  }
});

router.post('/backup', requireRole('owner'), (req, res) => {
  const backup = createLocalBackup('manual', req.restaurant.backup_dir || '');
  if (!backup || !fs.existsSync(backup.path)) {
    return res.status(500).json({ error: 'Failed to create local backup' });
  }
  logAudit(req.restaurant.id, { actorId: req.user.id, actorName: req.user.name, actorRole: req.user.role, action: 'backup_created', entity: 'backup', entityId: backup.filename, details: { sizeBytes: backup.sizeBytes, dir: backup.dir } });
  res.setHeader('Content-Type', 'application/octet-stream');
  res.setHeader('Content-Disposition', `attachment; filename="${backup.filename}"`);
  fs.createReadStream(backup.path).pipe(res);
});

router.post('/backup/verify', requireRole('owner'), (req, res) => {
  const filename = path.basename(String(req.body?.filename || '').trim());
  if (!filename || !filename.endsWith('.sqlite')) {
    return res.status(400).json({ error: 'Select a valid .sqlite backup file.' });
  }
  const dir = getEffectiveBackupDir(req.restaurant.backup_dir || '');
  const fullPath = path.join(dir, filename);
  if (!fs.existsSync(fullPath)) {
    return res.status(404).json({ error: 'Backup file not found.' });
  }
  let candidate;
  try {
    candidate = new DatabaseSync(fullPath, { readOnly: true });
    const integrity = candidate.prepare('PRAGMA integrity_check').all();
    if (integrity.length !== 1 || String(integrity[0].integrity_check).toLowerCase() !== 'ok') {
      return res.status(400).json({ error: 'SQLite integrity check failed for this backup.' });
    }
  } catch (error) {
    return res.status(400).json({ error: error.message || 'File is not a valid SQLite database.' });
  } finally {
    try { candidate?.close(); } catch {}
  }
  res.json({
    ok: true,
    filename,
    path: fullPath,
    sizeBytes: fs.statSync(fullPath).size,
    message: 'SQLite integrity check passed. To restore, stop HostMesh, keep a copy of the current DB, replace tableflow.sqlite with this file, then restart.',
  });
});

router.post('/cloud-backup', requireRole('owner'), async (req, res) => {
    const endpoint = String(req.restaurant.cloud_backup_endpoint || process.env.CLOUD_BACKUP_ENDPOINT || '').trim();
    const secret = String(req.restaurant.cloud_backup_secret || '').trim();
    if (!endpoint || !secret) {
      return res.status(503).json({ error: 'Cloud backup is not configured for this tenant.' });
    }
    const backup = createLocalBackup('cloud', req.restaurant.backup_dir || '');
    if (!backup || !fs.existsSync(backup.path)) {
      return res.status(500).json({ error: 'Failed to create local backup.' });
    }
    const data = encryptBackup(fs.readFileSync(backup.path), secret);
    const publicTenantId = String(req.restaurant.public_tenant_id || req.restaurant.id).trim();
    const chunkSize = 3 * 1024 * 1024;
    const chunkCount = Math.ceil(data.length / chunkSize);
    for (let index = 0; index < chunkCount; index += 1) {
      const response = await fetch(endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-TableFlow-Backup-Secret': secret,
        },
        body: JSON.stringify({
          restaurantId: publicTenantId,
          filename: backup.filename,
          chunkIndex: index,
          chunkCount,
          data: data.subarray(index * chunkSize, (index + 1) * chunkSize).toString('base64'),
        }),
        signal: AbortSignal.timeout(120000),
      });
      if (!response.ok) {
        const body = await response.text();
        return res.status(502).json({ error: `Cloud backup upload failed (${response.status}): ${body.slice(0, 120)}` });
      }
    }
    logAudit(req.restaurant.id, { actorId: req.user.id, actorName: req.user.name, actorRole: req.user.role, action: 'cloud_backup_created', entity: 'backup', entityId: backup.filename, details: { sizeBytes: backup.sizeBytes, chunks: chunkCount } });
    res.json({ ok: true, filename: backup.filename, sizeBytes: backup.sizeBytes, chunks: chunkCount });
});

router.post('/cloud-backup/restore', requireRole('owner'), async (req, res) => {
    const endpoint = String(req.restaurant.cloud_backup_endpoint || process.env.CLOUD_BACKUP_ENDPOINT || '').trim();
    const secret = String(req.restaurant.cloud_backup_secret || '').trim();
    if (!endpoint || !secret) return res.status(503).json({ error: 'Cloud backup is not configured.' });
    const headers = { 'X-TableFlow-Backup-Secret': secret };
    const publicTenantId = String(req.restaurant.public_tenant_id || req.restaurant.id).trim();
    const latestRes = await fetch(`${endpoint}?restaurantId=${encodeURIComponent(publicTenantId)}&latest=1`, {
      headers,
      signal: AbortSignal.timeout(30000),
    });
    if (!latestRes.ok) return res.status(502).json({ error: 'Latest cloud backup not found.' });
    const latest = await latestRes.json();
    const filename = path.basename(String(latest.filename || '').trim());
    const chunkCount = Number(latest.chunk_count);
    if (!filename || !Number.isInteger(chunkCount) || chunkCount < 1) return res.status(502).json({ error: 'Invalid cloud backup metadata.' });
    const dir = getEffectiveBackupDir(req.restaurant.backup_dir || '');
    fs.mkdirSync(dir, { recursive: true });
    const fullPath = path.join(dir, filename);
    const chunks = [];
    for (let index = 0; index < chunkCount; index += 1) {
      const response = await fetch(`${endpoint}?restaurantId=${encodeURIComponent(publicTenantId)}&filename=${encodeURIComponent(filename)}&chunkIndex=${index}`, {
        headers,
        signal: AbortSignal.timeout(120000),
      });
      if (!response.ok) return res.status(502).json({ error: `Cloud chunk ${index + 1}/${chunkCount} failed.` });
      const chunk = await response.json();
      chunks.push(Buffer.from(String(chunk.data_base64 || ''), 'base64'));
    }
    const decrypted = decryptBackup(Buffer.concat(chunks), secret);
    fs.writeFileSync(fullPath, decrypted);
    let candidate;
    try {
      candidate = new DatabaseSync(fullPath, { readOnly: true });
      const integrity = candidate.prepare('PRAGMA integrity_check').all();
      if (integrity.length !== 1 || String(integrity[0].integrity_check).toLowerCase() !== 'ok') {
        fs.unlinkSync(fullPath);
        return res.status(502).json({ error: 'Downloaded cloud backup failed SQLite integrity check.' });
      }
    } catch (error) {
      fs.unlinkSync(fullPath);
      return res.status(502).json({ error: error.message || 'Downloaded cloud backup is not a valid SQLite database.' });
    } finally {
      try { candidate?.close(); } catch {}
    }
    logAudit(req.restaurant.id, { actorId: req.user.id, actorName: req.user.name, actorRole: req.user.role, action: 'cloud_backup_downloaded', entity: 'backup', entityId: filename, details: { sizeBytes: fs.statSync(fullPath).size, chunks: chunkCount } });
    res.setHeader('Content-Type', 'application/octet-stream');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    fs.createReadStream(fullPath).pipe(res);
});

router.post('/sync/flush', requireRole('owner', 'manager'), async (req, res) => {
  const result = await flushQrSyncQueue(req.restaurant.id);
  res.json(result);
});

// --- MENU CSV EXPORT & IMPORT (Section 13.4) ---
router.get('/menu/export', requireRole('owner', 'manager'), (req, res) => {
  const rid = req.restaurant.id;
  const rows = db
    .prepare(`
      SELECT mi.short_code, mi.name, mi.name_ml, mc.name as category, mi.price, mi.cost_price,
             mi.dietary, mi.station, mi.prep_minutes, mi.stock_count, mi.allergens, mi.is_available, mi.description
      FROM menu_items mi
      LEFT JOIN menu_categories mc ON mc.id = mi.category_id
      WHERE mi.restaurant_id = ?
      ORDER BY mc.sort_order ASC, mi.name ASC
    `)
    .all(rid);
  const esc = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const lines = ['Code,Name,MalayalamName,Category,Price,Cost,Dietary,Station,PrepMinutes,Stock,Allergens,Available,Description'];
  for (const r of rows) {
    lines.push([esc(r.short_code), esc(r.name), esc(r.name_ml), esc(r.category), r.price, r.cost_price, r.dietary, r.station, r.prep_minutes, r.stock_count ?? '', esc(r.allergens), r.is_available, esc(r.description)].join(','));
  }
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', 'attachment; filename="tableflow-menu.csv"');
  res.send(lines.join('\n'));
});

router.post('/menu/import', requireRole('owner', 'manager'), (req, res) => {
  const rid = req.restaurant.id;
  const items = Array.isArray(req.body?.items) ? req.body.items : [];
  if (items.length === 0) return res.status(400).json({ error: 'No menu rows provided' });
  const errors = [];
  let created = 0;
  const getCat = db.prepare('SELECT id FROM menu_categories WHERE restaurant_id = ? AND LOWER(name) = LOWER(?)');
  const addCat = db.prepare('INSERT INTO menu_categories (restaurant_id, name, sort_order) VALUES (?, ?, 99)');
  const addItem = db.prepare(`
    INSERT INTO menu_items (
      restaurant_id, category_id, short_code, name, name_ml, description, price, cost_price,
      dietary, station, prep_minutes, stock_count, allergens, is_available
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  db.exec('BEGIN TRANSACTION;');
  try {
    items.forEach((row, idx) => {
      const name = String(row.name || '').trim();
      const price = Number(row.price);
      if (!name || !Number.isFinite(price) || price < 0) {
        errors.push(`Row ${idx + 1}: name and valid price are required`);
        return;
      }
      const catName = String(row.category || 'Mains').trim();
      let cat = getCat.get(rid, catName);
      if (!cat) {
        const cr = addCat.run(rid, catName);
        cat = { id: Number(cr.lastInsertRowid) };
      }
      addItem.run(
        rid,
        cat.id,
        String(row.short_code || '').trim().toUpperCase(),
        name,
        String(row.name_ml || '').trim(),
        String(row.description || '').trim(),
        round2(price),
        round2(row.cost_price || 0),
        ['veg', 'non_veg', 'vegan', 'egg'].includes(row.dietary) ? row.dietary : 'veg',
        String(row.station || 'main').trim(),
        Number(row.prep_minutes || 12),
        row.stock_count === '' || row.stock_count === null || row.stock_count === undefined ? null : Number(row.stock_count),
        String(row.allergens || '').trim(),
        String(row.available ?? row.is_available ?? '1').trim() === '0' ? 0 : 1
      );
      created += 1;
    });
    db.exec('COMMIT;');
  } catch (err) {
    db.exec('ROLLBACK;');
    return res.status(500).json({ error: err.message });
  }
  logAudit(rid, { actorId: req.user.id, actorName: req.user.name, actorRole: req.user.role, action: 'menu_csv_imported', entity: 'menu', details: { created, errors: errors.length } });
  emitToRestaurant(rid, 'menu_updated', { imported: created });
  res.status(201).json({ created, errors });
});

// --- GLOBAL SEARCH (Ctrl+K, Section 6.6) ---
router.get('/search', (req, res) => {
  const rid = req.restaurant.id;
  const q = String(req.query.q || '').trim();
  if (!q) return res.json({ tables: [], bills: [], orders: [], items: [], customers: [] });
  const like = `%${q}%`;
  const tables = db.prepare('SELECT id, code, name, zone, status FROM dining_tables WHERE restaurant_id = ? AND (code LIKE ? OR name LIKE ?) LIMIT 6').all(rid, like, like);
  const items = db.prepare('SELECT id, name, short_code, price, is_available FROM menu_items WHERE restaurant_id = ? AND (name LIKE ? OR short_code LIKE ? OR name_ml LIKE ?) LIMIT 8').all(rid, like, like, like);
  const orders = db.prepare('SELECT id, order_no, customer_name, channel, kitchen_status FROM orders WHERE restaurant_id = ? AND (order_no LIKE ? OR customer_name LIKE ? OR customer_phone LIKE ?) ORDER BY id DESC LIMIT 6').all(rid, like, like, like);
  const canSeeMoney = ['owner', 'manager', 'cashier'].includes(req.user.role);
  const bills = canSeeMoney
    ? db.prepare('SELECT id, invoice_no, customer_name, total_amount, status FROM bills WHERE restaurant_id = ? AND (invoice_no LIKE ? OR customer_name LIKE ? OR customer_phone LIKE ?) ORDER BY id DESC LIMIT 6').all(rid, like, like, like)
    : [];
  const customers = canSeeMoney
    ? db.prepare('SELECT id, name, phone, total_spent FROM customers WHERE restaurant_id = ? AND (name LIKE ? OR phone LIKE ?) ORDER BY last_order_at DESC LIMIT 6').all(rid, like, like)
    : [];
  res.json({ tables, bills, orders, items, customers });
});

// --- AUDIT LOG (Section 19 / 23.1 / 24) ---
router.get('/audit-logs', requireRole('owner', 'manager'), (req, res) => {
  const rows = db
    .prepare('SELECT * FROM audit_logs WHERE restaurant_id = ? ORDER BY id DESC LIMIT 120')
    .all(req.restaurant.id)
    .map((r) => ({ ...r, details: (() => { try { return JSON.parse(r.details_json || '{}'); } catch { return {}; } })() }));
  res.json({ logs: rows });
});

// --- DAY CLOSE / Z-REPORT (Section 17.5 & Audit H8) ---
function computeDayCloseSummary(rid, businessDate, timeZone = 'Asia/Kolkata') {
  const bounds = tzDayBoundsUtcSql(businessDate, timeZone);
  const paidRow = db
    .prepare(`
      SELECT COUNT(*) as bill_count,
             COALESCE(SUM(total_amount), 0) as total_sales,
             COALESCE(SUM(subtotal - discount_amount), 0) as net_sales,
             COALESCE(SUM(tax_amount), 0) as tax_collected
      FROM bills
      WHERE restaurant_id = ? AND status = 'paid'
        AND COALESCE(closed_at, opened_at) >= ? AND COALESCE(closed_at, opened_at) < ?
    `)
    .get(rid, bounds.startSql, bounds.endSql);
  const openTodayCount = db
    .prepare(`
      SELECT COUNT(*) as c FROM bills
      WHERE restaurant_id = ? AND status IN ('open', 'pending_payment')
        AND opened_at >= ? AND opened_at < ?
    `)
    .get(rid, bounds.startSql, bounds.endSql)?.c || 0;
  const voidedToday = db
    .prepare(`
      SELECT COUNT(*) as c, COALESCE(SUM(total_amount), 0) as amt FROM bills
      WHERE restaurant_id = ? AND status IN ('voided', 'refunded')
        AND COALESCE(closed_at, opened_at) >= ? AND COALESCE(closed_at, opened_at) < ?
    `)
    .get(rid, bounds.startSql, bounds.endSql);
  const refundedCash = db
    .prepare(`
      SELECT COALESCE(SUM(total_amount), 0) as amt
      FROM bills
      WHERE restaurant_id = ? AND status = 'refunded' AND payment_method = 'cash'
        AND COALESCE(closed_at, opened_at) >= ? AND COALESCE(closed_at, opened_at) < ?
    `)
    .get(rid, bounds.startSql, bounds.endSql);
  const byMethod = db
    .prepare(`
      SELECT bp.method, ROUND(SUM(bp.amount), 2) as amount, COUNT(*) as count
      FROM bill_payments bp
      JOIN bills b ON b.id = bp.bill_id
      WHERE bp.restaurant_id = ? AND b.status = 'paid'
        AND COALESCE(b.closed_at, b.opened_at) >= ? AND COALESCE(b.closed_at, b.opened_at) < ?
      GROUP BY bp.method
    `)
    .all(rid, bounds.startSql, bounds.endSql);
  const openBills = db.prepare("SELECT COUNT(*) as c FROM bills WHERE restaurant_id = ? AND status IN ('open', 'pending_payment')").get(rid)?.c || 0;
  const staleOrders = db
    .prepare(`
      SELECT o.id, o.order_no, o.channel, o.kitchen_status, o.created_at, t.code as table_code
      FROM orders o LEFT JOIN dining_tables t ON t.id = o.table_id
      WHERE o.restaurant_id = ? AND o.kitchen_status IN ('new', 'preparing', 'ready')
        AND o.created_at <= datetime('now', '-4 hours')
      ORDER BY o.created_at ASC LIMIT 20
    `)
    .all(rid);
  const cashSales = round2(byMethod.find((m) => m.method === 'cash')?.amount || 0);
  return {
    businessDate,
    timeZone,
    billCount: paidRow?.bill_count || 0,
    paidCount: paidRow?.bill_count || 0,
    openTodayCount,
    openBillCount: openBills,
    voidedCount: voidedToday?.c || 0,
    voidedAmount: round2(voidedToday?.amt || 0),
    netSales: round2(paidRow?.net_sales || 0),
    totalSales: round2(paidRow?.total_sales || 0),
    taxCollected: round2(paidRow?.tax_collected || 0),
    cashSales,
    cashRefunds: round2(refundedCash?.amt || 0),
    paymentBreakdown: byMethod,
    staleOrders,
  };
}

router.get('/day-close/preview', requireRole('owner', 'manager', 'cashier'), (req, res) => {
  const tz = req.restaurant.timezone || 'Asia/Kolkata';
  const date = req.query.date && /^\d{4}-\d{2}-\d{2}$/.test(req.query.date) ? req.query.date : getBusinessDate(new Date(), tz);
  res.json(computeDayCloseSummary(req.restaurant.id, date, tz));
});

router.post('/day-close', requireRole('owner', 'manager', 'cashier'), (req, res) => {
  const rid = req.restaurant.id;
  const tz = req.restaurant.timezone || 'Asia/Kolkata';
  const businessDate = req.body?.businessDate && /^\d{4}-\d{2}-\d{2}$/.test(req.body.businessDate)
    ? req.body.businessDate
    : getBusinessDate(new Date(), tz);
  if (db.prepare('SELECT id FROM day_closes WHERE restaurant_id = ? AND business_date = ?').get(rid, businessDate)) {
    return res.status(409).json({ error: 'This business day is already closed.', alreadyClosed: true });
  }
  if (!Object.prototype.hasOwnProperty.call(req.body || {}, 'countedCash')) {
    return res.status(400).json({ error: 'Enter counted cash before closing the day.', requiresCountedCash: true });
  }
  const summary = computeDayCloseSummary(rid, businessDate, tz);
  const openingCash = round2(req.body?.openingCash || 0);
  const cashPaidOut = round2(req.body?.cashPaidOut || 0);
  const countedCash = round2(req.body?.countedCash || 0);
  const expectedCash = round2(openingCash + summary.cashSales - summary.cashRefunds - cashPaidOut);
  const variance = round2(countedCash - expectedCash);
  const notes = String(req.body?.notes || '').trim();

  if (Math.abs(variance) >= 0.01 && notes.length < 3) {
    return res.status(400).json({
      error: `Cash variance is ${req.restaurant.currency_symbol}${variance}. Please enter a brief note explaining the difference before closing.`,
      requiresNote: true,
      variance,
    });
  }

  const result = db.prepare(`
    INSERT INTO day_closes (
      restaurant_id, business_date, opening_cash, cash_sales, cash_refunds, cash_paid_out,
      expected_cash, counted_cash, variance, total_sales, tax_collected, bill_count,
      open_bill_count, payment_breakdown_json, notes, closed_by
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    rid, businessDate, openingCash, summary.cashSales, summary.cashRefunds, cashPaidOut,
    expectedCash, countedCash, variance, summary.totalSales, summary.taxCollected, summary.billCount,
    summary.openBillCount, JSON.stringify(summary.paymentBreakdown), notes, req.user.name
  );
  const record = db.prepare('SELECT * FROM day_closes WHERE id = ?').get(Number(result.lastInsertRowid));
  logAudit(rid, { actorId: req.user.id, actorName: req.user.name, actorRole: req.user.role, action: 'day_closed', entity: 'day_close', entityId: record.id, details: { businessDate, expectedCash, countedCash, variance } });
  res.status(201).json({ dayClose: { ...record, paymentBreakdown: summary.paymentBreakdown } });
});

router.get('/day-close/history', requireRole('owner', 'manager', 'cashier'), (req, res) => {
  const rows = db
    .prepare('SELECT * FROM day_closes WHERE restaurant_id = ? ORDER BY business_date DESC, id DESC LIMIT 30')
    .all(req.restaurant.id)
    .map((r) => ({ ...r, paymentBreakdown: (() => { try { return JSON.parse(r.payment_breakdown_json || '[]'); } catch { return []; } })() }));
  res.json({ history: rows });
});

// --- FLOOR PLAN DRAG-AND-DROP POSITIONING ---
router.post('/tables/:id/position', requireRole('owner', 'manager'), (req, res) => {
  const rid = req.restaurant.id;
  const table = db.prepare('SELECT * FROM dining_tables WHERE id = ? AND restaurant_id = ?').get(req.params.id, rid);
  if (!table) return res.status(404).json({ error: 'Table not found' });
  const x = Math.max(0, Math.min(2000, Math.round(Number(req.body?.pos_x) || 0)));
  const y = Math.max(0, Math.min(2000, Math.round(Number(req.body?.pos_y) || 0)));
  db.prepare('UPDATE dining_tables SET pos_x = ?, pos_y = ? WHERE id = ?').run(x, y, table.id);
  emitToRestaurant(rid, 'table_updated', { tableId: table.id, pos_x: x, pos_y: y });
  res.json({ ok: true, id: table.id, pos_x: x, pos_y: y });
});

// --- THERMAL ESC/POS RAW PRINTING & PRINT QUEUE ---
async function dispatchPrintJob({ rid, printer, jobType, refId, payloadBuffer }) {
  const ins = db
    .prepare(`
      INSERT INTO print_jobs (restaurant_id, printer_id, job_type, ref_id, status, attempts, payload_base64)
      VALUES (?, ?, ?, ?, 'queued', 1, ?)
    `)
    .run(rid, printer?.id || null, jobType, String(refId || ''), payloadBuffer.toString('base64'));
  const jobId = Number(ins.lastInsertRowid);
  try {
    if (!printer) throw new Error(`No ${jobType === 'kot' ? 'kitchen' : 'receipt'} printer configured.`);
    const res = await sendRawTcpPrint({ host: printer.host, port: printer.port, payload: payloadBuffer });
    db.prepare("UPDATE print_jobs SET status = 'printed', error_message = '', updated_at = datetime('now') WHERE id = ?").run(jobId);
    return { jobId, status: 'printed', bytesSent: res.bytesSent };
  } catch (err) {
    db.prepare("UPDATE print_jobs SET status = 'failed', error_message = ?, updated_at = datetime('now') WHERE id = ?").run(err.message, jobId);
    return { jobId, status: 'failed', error: err.message };
  }
}

router.get('/printers', requireRole('owner', 'manager', 'cashier'), (req, res) => {
  const printers = db.prepare('SELECT * FROM printers WHERE restaurant_id = ? ORDER BY role ASC, id ASC').all(req.restaurant.id);
  res.json({ printers });
});

router.post('/printers', requireRole('owner', 'manager'), (req, res) => {
  const rid = req.restaurant.id;
  const { name, role = 'receipt', host, port = 9100, paper_width = 80, station = 'all', is_default = 0 } = req.body || {};
  if (!name?.trim() || !host?.trim()) {
    return res.status(400).json({ error: 'Printer name and IP/host are required' });
  }
  const cleanRole = role === 'kitchen' ? 'kitchen' : 'receipt';
  const cleanWidth = Number(paper_width) === 58 ? 58 : 80;
  if (is_default) {
    db.prepare('UPDATE printers SET is_default = 0 WHERE restaurant_id = ? AND role = ?').run(rid, cleanRole);
  }
  const result = db
    .prepare('INSERT INTO printers (restaurant_id, name, role, host, port, paper_width, station, is_default) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
    .run(rid, name.trim(), cleanRole, host.trim(), Number(port) || 9100, cleanWidth, station, is_default ? 1 : 0);
  const printer = db.prepare('SELECT * FROM printers WHERE id = ?').get(Number(result.lastInsertRowid));
  logAudit(rid, { actorId: req.user.id, actorName: req.user.name, actorRole: req.user.role, action: 'printer_added', entity: 'printer', entityId: printer.id, details: { name: printer.name, host: printer.host, role: cleanRole } });
  res.status(201).json({ printer });
});

router.delete('/printers/:id', requireRole('owner', 'manager'), (req, res) => {
  db.prepare('DELETE FROM printers WHERE id = ? AND restaurant_id = ?').run(req.params.id, req.restaurant.id);
  res.json({ ok: true });
});

router.post('/print/test/:printerId', requireRole('owner', 'manager'), async (req, res) => {
  const rid = req.restaurant.id;
  const printer = db.prepare('SELECT * FROM printers WHERE id = ? AND restaurant_id = ?').get(req.params.printerId, rid);
  if (!printer) return res.status(404).json({ error: 'Printer not found' });
  const payload = buildTestEscPos(printer);
  const out = await dispatchPrintJob({ rid, printer, jobType: 'test', refId: printer.name, payloadBuffer: payload });
  res.status(out.status === 'printed' ? 200 : 502).json(out);
});

router.post('/print/receipt/:billId', async (req, res) => {
  const rid = req.restaurant.id;
  const bill = getFullBill(req.params.billId, rid);
  if (!bill) return res.status(404).json({ error: 'Bill not found' });
  const printer =
    db.prepare("SELECT * FROM printers WHERE restaurant_id = ? AND role = 'receipt' ORDER BY is_default DESC, id ASC LIMIT 1").get(rid) || null;
  const payload = buildReceiptEscPos(req.restaurant, bill, printer?.paper_width || 80);
  const out = await dispatchPrintJob({ rid, printer, jobType: 'receipt', refId: bill.invoice_no, payloadBuffer: payload });
  res.status(out.status === 'printed' ? 200 : 502).json(out);
});

router.post('/print/kot/:orderId', async (req, res) => {
  const rid = req.restaurant.id;
  const order = db
    .prepare(`SELECT o.*, t.code as table_code FROM orders o LEFT JOIN dining_tables t ON t.id = o.table_id WHERE o.id = ? AND o.restaurant_id = ?`)
    .get(req.params.orderId, rid);
  if (!order) return res.status(404).json({ error: 'Order not found' });
  order.items = db
    .prepare('SELECT * FROM order_items WHERE order_id = ? ORDER BY id ASC')
    .all(order.id)
    .map((i) => ({ ...i, modifiers: (() => { try { return JSON.parse(i.modifiers_json || '[]'); } catch { return []; } })() }));
  const printer =
    db.prepare("SELECT * FROM printers WHERE restaurant_id = ? AND role = 'kitchen' ORDER BY is_default DESC, id ASC LIMIT 1").get(rid) || null;
  const payload = buildKotEscPos(req.restaurant, order, printer?.paper_width || 80);
  const out = await dispatchPrintJob({ rid, printer, jobType: 'kot', refId: order.order_no, payloadBuffer: payload });
  res.status(out.status === 'printed' ? 200 : 502).json(out);
});

router.get('/print/jobs', requireRole('owner', 'manager', 'cashier'), (req, res) => {
  const jobs = db
    .prepare(`
      SELECT pj.id, pj.printer_id, pj.job_type, pj.ref_id, pj.status, pj.error_message, pj.attempts, pj.created_at, pj.updated_at,
             p.name as printer_name, p.host as printer_host
      FROM print_jobs pj
      LEFT JOIN printers p ON p.id = pj.printer_id
      WHERE pj.restaurant_id = ?
      ORDER BY pj.id DESC LIMIT 40
    `)
    .all(req.restaurant.id);
  res.json({ jobs });
});

router.post('/print/jobs/:id/retry', requireRole('owner', 'manager', 'cashier'), async (req, res) => {
  const rid = req.restaurant.id;
  const job = db.prepare('SELECT * FROM print_jobs WHERE id = ? AND restaurant_id = ?').get(req.params.id, rid);
  if (!job) return res.status(404).json({ error: 'Print job not found' });
  const printer = job.printer_id
    ? db.prepare('SELECT * FROM printers WHERE id = ? AND restaurant_id = ?').get(job.printer_id, rid)
    : db.prepare('SELECT * FROM printers WHERE restaurant_id = ? AND role = ? ORDER BY is_default DESC, id ASC LIMIT 1').get(rid, job.job_type === 'kot' ? 'kitchen' : 'receipt');
  if (!printer) return res.status(400).json({ error: 'No matching printer configured.' });
  const payload = Buffer.from(job.payload_base64 || '', 'base64');
  try {
    const out = await sendRawTcpPrint({ host: printer.host, port: printer.port, payload });
    db.prepare("UPDATE print_jobs SET status = 'printed', error_message = '', attempts = attempts + 1, updated_at = datetime('now') WHERE id = ?").run(job.id);
    res.json({ jobId: job.id, status: 'printed', bytesSent: out.bytesSent });
  } catch (err) {
    db.prepare("UPDATE print_jobs SET status = 'failed', error_message = ?, attempts = attempts + 1, updated_at = datetime('now') WHERE id = ?").run(err.message, job.id);
    res.status(502).json({ jobId: job.id, status: 'failed', error: err.message });
  }
});

export default router;
