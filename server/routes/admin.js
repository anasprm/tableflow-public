import express from 'express';
import {
  db,
  generateInvoiceNo,
  generateOrderNo,
  recalculateBill,
  round2,
  getFullBill,
  buildUpiUri,
} from '../db.js';
import {
  hashPassword,
  hashPin,
  requireAuth,
  requireRole,
  requirePlanFeature,
  sanitizeUser,
  verifyManagerPin,
  verifyLicenceKey,
} from '../auth.js';
import crypto from 'node:crypto';
import { emitToRestaurant } from '../sse.js';
import { getStorageInfo, queueQrSync, flushQrSyncQueue } from '../sync.js';
import { createLocalBackup } from '../db.js';
import fs from 'node:fs';

const router = express.Router();
router.use(requireAuth);

// --- DASHBOARD SUMMARY ---
router.get('/dashboard', (req, res) => {
  const rid = req.restaurant.id;
  const now = new Date();
  const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  const thisMonth = today.slice(0, 7);

  const todaySales = db
    .prepare(`
      SELECT COUNT(*) as orders, COALESCE(SUM(total_amount), 0) as revenue
      FROM bills WHERE restaurant_id = ? AND status = 'paid' AND substr(COALESCE(closed_at, opened_at), 1, 10) = ?
    `)
    .get(rid, today);

  const monthSales = db
    .prepare(`
      SELECT COUNT(*) as orders, COALESCE(SUM(total_amount), 0) as revenue,
             COALESCE(SUM(CASE WHEN channel = 'dine_in' THEN total_amount ELSE 0 END), 0) as dine_in_rev,
             COALESCE(SUM(CASE WHEN channel = 'delivery' THEN total_amount ELSE 0 END), 0) as delivery_rev,
             COALESCE(SUM(CASE WHEN channel = 'pickup' THEN total_amount ELSE 0 END), 0) as pickup_rev
      FROM bills WHERE restaurant_id = ? AND status = 'paid' AND substr(COALESCE(closed_at, opened_at), 1, 7) = ?
    `)
    .get(rid, thisMonth);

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
    .prepare('SELECT * FROM alerts WHERE restaurant_id = ? AND resolved = 0 ORDER BY id DESC LIMIT 12')
    .all(rid);

  const recentOrders = db
    .prepare(`
      SELECT o.*, t.code as table_code, b.invoice_no, b.total_amount, b.status as bill_status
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

  // Last 7 days daily trend
  const dailyTrend = db
    .prepare(`
      SELECT substr(COALESCE(closed_at, opened_at), 1, 10) as day,
             ROUND(SUM(total_amount), 2) as revenue,
             ROUND(SUM(CASE WHEN channel = 'dine_in' THEN total_amount ELSE 0 END), 2) as dine_in,
             ROUND(SUM(CASE WHEN channel IN ('delivery', 'pickup') THEN total_amount ELSE 0 END), 2) as online,
             COUNT(*) as orders
      FROM bills
      WHERE restaurant_id = ? AND status = 'paid'
        AND date(COALESCE(closed_at, opened_at)) >= date('now', '-6 days')
      GROUP BY day
      ORDER BY day ASC
    `)
    .all(rid);

  res.json({
    today: { orders: todaySales.orders || 0, revenue: round2(todaySales.revenue) },
    month: {
      label: thisMonth,
      orders: monthSales.orders || 0,
      revenue: round2(monthSales.revenue),
      dineIn: round2(monthSales.dine_in_rev),
      delivery: round2(monthSales.delivery_rev),
      pickup: round2(monthSales.pickup_rev),
      target: Number(req.restaurant.monthly_target || 450000),
    },
    openBills: { count: openBills.count || 0, pendingAmount: round2(openBills.pending_amount) },
    kitchen: {
      newCount: kitchenQueue.new_count || 0,
      preparingCount: kitchenQueue.preparing_count || 0,
      readyCount: kitchenQueue.ready_count || 0,
    },
    deliveryActive: deliveryActive.count || 0,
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
      .prepare('INSERT INTO dining_tables (restaurant_id, code, name, zone, capacity) VALUES (?, ?, ?, ?, ?)')
      .run(rid, code.trim().toUpperCase(), name.trim(), zone.trim(), Number(capacity) || 4);
    const table = db.prepare('SELECT * FROM dining_tables WHERE id = ?').get(Number(result.lastInsertRowid));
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
  } = req.body || {};

  if (!Array.isArray(items) || items.length === 0) {
    return res.status(400).json({ error: 'Add at least one item to the order' });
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
          customer_address, status, delivery_fee, guest_count, notes
        ) VALUES (?, ?, ?, ?, ?, ?, ?, 'open', ?, ?, ?)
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
        notes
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
        delivery_status, kitchen_status, notes
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'new', ?)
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
      notes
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
    if (dbItem.stock_count !== null && dbItem.stock_count !== undefined) {
      const nextStock = Math.max(0, Number(dbItem.stock_count) - qty);
      db.prepare('UPDATE menu_items SET stock_count = ?, is_available = CASE WHEN ? = 0 THEN 0 ELSE is_available END WHERE id = ?').run(
        nextStock,
        nextStock,
        dbItem.id
      );
    }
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
      sql += " AND COALESCE(o.delivery_status, CASE WHEN o.kitchen_status IN ('served', 'cancelled') THEN 'delivered' ELSE 'pending' END) NOT IN ('delivered', 'cancelled')";
    }
  }

  if (channel !== 'all') {
    sql += ' AND o.channel = ?';
    params.push(channel);
  }

  sql += ' ORDER BY CASE o.kitchen_status WHEN \'new\' THEN 1 WHEN \'preparing\' THEN 2 WHEN \'ready\' THEN 3 ELSE 4 END ASC, o.id ASC LIMIT 120';

  const orders = db.prepare(sql).all(...params).map((o) => {
    const items = db
      .prepare('SELECT * FROM order_items WHERE order_id = ? ORDER BY id ASC')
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

  const { kitchen_status, delivery_status } = req.body || {};
  let nextKitchen = kitchen_status || order.kitchen_status;
  let nextDelivery = delivery_status !== undefined ? delivery_status : order.delivery_status;

  // Keep kitchen & delivery synced smoothly
  if (kitchen_status && order.channel !== 'dine_in' && delivery_status === undefined) {
    if (kitchen_status === 'preparing' && order.delivery_status === 'pending') nextDelivery = 'preparing';
    if (kitchen_status === 'ready') nextDelivery = 'ready';
    if (kitchen_status === 'cancelled') nextDelivery = 'cancelled';
  }
  if (delivery_status && order.channel !== 'dine_in' && !kitchen_status) {
    if (delivery_status === 'out_for_delivery' || delivery_status === 'delivered') nextKitchen = 'served';
    if (delivery_status === 'ready') nextKitchen = 'ready';
    if (delivery_status === 'preparing') nextKitchen = 'preparing';
    if (delivery_status === 'cancelled') nextKitchen = 'cancelled';
  }

  db.prepare(`
    UPDATE orders
    SET kitchen_status = ?,
        delivery_status = ?,
        updated_at = datetime('now'),
        ready_at = CASE WHEN ? = 'ready' THEN COALESCE(ready_at, datetime('now')) ELSE ready_at END,
        served_at = CASE WHEN ? = 'served' THEN COALESCE(served_at, datetime('now')) ELSE served_at END
    WHERE id = ? AND restaurant_id = ?
  `).run(nextKitchen, nextDelivery, nextKitchen, nextKitchen, order.id, rid);

  // Sync non-voided item statuses
  if (kitchen_status) {
    const mappedItemStatus = kitchen_status === 'new' ? 'pending' : kitchen_status;
    db.prepare("UPDATE order_items SET item_status = ? WHERE order_id = ? AND item_status != 'voided'").run(mappedItemStatus, order.id);
  }

  emitToRestaurant(rid, 'order_updated', {
    orderId: order.id,
    billId: order.bill_id,
    kitchen_status: nextKitchen,
    delivery_status: nextDelivery,
  });

  res.json({ ok: true, kitchen_status: nextKitchen, delivery_status: nextDelivery });
});

router.patch('/order-items/:id', (req, res) => {
  const rid = req.restaurant.id;
  const item = db.prepare('SELECT * FROM order_items WHERE id = ? AND restaurant_id = ?').get(req.params.id, rid);
  if (!item) return res.status(404).json({ error: 'Order item not found' });

  const { item_status, void_reason } = req.body || {};
  db.prepare('UPDATE order_items SET item_status = COALESCE(?, item_status), void_reason = COALESCE(?, void_reason) WHERE id = ?').run(
    item_status ?? null,
    void_reason ?? null,
    item.id
  );

  // If voided, recalculate bill totals immediately
  if (item_status === 'voided') {
    recalculateBill(item.bill_id);
  } else {
    // Check if all non-voided items in order are ready
    const remaining = db
      .prepare("SELECT COUNT(*) as c FROM order_items WHERE order_id = ? AND item_status NOT IN ('ready', 'served', 'voided')")
      .get(item.order_id);
    if (remaining.c === 0 && item_status === 'ready') {
      db.prepare("UPDATE orders SET kitchen_status = 'ready', ready_at = COALESCE(ready_at, datetime('now')), updated_at = datetime('now') WHERE id = ? AND kitchen_status != 'served'").run(item.order_id);
    }
  }

  emitToRestaurant(rid, 'order_updated', { orderId: item.order_id, billId: item.bill_id });
  res.json({ ok: true, bill: getFullBill(item.bill_id, rid) });
});

// --- BILLS & PAYMENTS & QR GENERATION ---
router.get('/bills', (req, res) => {
  const rid = req.restaurant.id;
  const { status = 'all', channel = 'all', month = '', q = '' } = req.query;

  let sql = `
    SELECT b.*, t.code as table_code, t.name as table_name
    FROM bills b
    LEFT JOIN dining_tables t ON t.id = b.table_id
    WHERE b.restaurant_id = ?
  `;
  const params = [rid];

  if (status !== 'all') {
    if (status === 'unpaid') {
      sql += " AND b.status IN ('open', 'pending_payment')";
    } else {
      sql += ' AND b.status = ?';
      params.push(status);
    }
  }
  if (channel !== 'all') {
    sql += ' AND b.channel = ?';
    params.push(channel);
  }
  if (month) {
    sql += ' AND substr(COALESCE(b.closed_at, b.opened_at), 1, 7) = ?';
    params.push(month);
  }
  if (q.trim()) {
    sql += ' AND (b.invoice_no LIKE ? OR b.customer_name LIKE ? OR b.customer_phone LIKE ? OR t.code LIKE ?)';
    const like = `%${q.trim()}%`;
    params.push(like, like, like, like);
  }

  sql += ' ORDER BY b.id DESC LIMIT 150';
  const bills = db.prepare(sql).all(...params).map((b) => ({
    ...b,
    balance_due: round2(Math.max(0, Number(b.total_amount) - Number(b.paid_amount))),
    upi_uri: buildUpiUri(req.restaurant, b),
  }));

  res.json({ bills });
});

router.get('/bills/:id', (req, res) => {
  const bill = getFullBill(req.params.id, req.restaurant.id);
  if (!bill) return res.status(404).json({ error: 'Bill not found' });
  res.json({ bill });
});

router.patch('/bills/:id', (req, res) => {
  const rid = req.restaurant.id;
  const bill = db.prepare('SELECT * FROM bills WHERE id = ? AND restaurant_id = ?').get(req.params.id, rid);
  if (!bill) return res.status(404).json({ error: 'Bill not found' });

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
    status,
  } = req.body || {};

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
        notes = COALESCE(?, notes),
        status = COALESCE(?, status),
        bill_requested_at = CASE WHEN ? = 'pending_payment' THEN COALESCE(bill_requested_at, datetime('now')) ELSE bill_requested_at END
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
    status ?? null,
    status ?? null,
    bill.id,
    rid
  );

  if (status === 'pending_payment' && bill.table_id) {
    db.prepare("UPDATE dining_tables SET status = 'billing' WHERE id = ?").run(bill.table_id);
  }

  recalculateBill(bill.id);
  emitToRestaurant(rid, 'bill_updated', { billId: bill.id });
  res.json({ bill: getFullBill(bill.id, rid) });
});

router.post('/bills/:id/pay', (req, res) => {
  const rid = req.restaurant.id;
  const bill = db.prepare('SELECT * FROM bills WHERE id = ? AND restaurant_id = ?').get(req.params.id, rid);
  if (!bill) return res.status(404).json({ error: 'Bill not found' });

  const { amount, method = 'upi_qr', reference = '', note = '' } = req.body || {};
  const balance = round2(Math.max(0, Number(bill.total_amount) - Number(bill.paid_amount)));
  const payAmount = amount !== undefined ? round2(Number(amount)) : balance;
  if (payAmount <= 0) return res.status(400).json({ error: 'Payment amount must be greater than 0' });

  db.prepare(`
    INSERT INTO bill_payments (bill_id, restaurant_id, amount, method, reference, note)
    VALUES (?, ?, ?, ?, ?, ?)
  `).run(bill.id, rid, payAmount, method, reference || `${method.toUpperCase()}-${Date.now().toString().slice(-5)}`, note);

  const updated = recalculateBill(bill.id);
  const existingMethods = db.prepare('SELECT DISTINCT method FROM bill_payments WHERE bill_id = ?').all(bill.id).map((r) => r.method);
  const finalMethod = existingMethods.length > 1 ? 'split' : method;

  if (Number(updated.paid_amount) >= Number(updated.total_amount) - 0.01) {
    db.prepare("UPDATE bills SET status = 'paid', payment_method = ?, closed_at = datetime('now') WHERE id = ?").run(finalMethod, bill.id);
    if (bill.table_id) {
      db.prepare(`
        UPDATE dining_tables
        SET status = 'available', active_bill_id = NULL, current_guests = 0, seated_at = NULL
        WHERE id = ? AND active_bill_id = ?
      `).run(bill.table_id, bill.id);
    }
    db.prepare('UPDATE alerts SET resolved = 1 WHERE bill_id = ?').run(bill.id);
  } else {
    db.prepare("UPDATE bills SET status = 'pending_payment', payment_method = ? WHERE id = ?").run(finalMethod, bill.id);
  }

  const full = getFullBill(bill.id, rid);
  emitToRestaurant(rid, 'bill_paid', { billId: bill.id, status: full.status, amount: payAmount, invoiceNo: bill.invoice_no });
  res.json({ bill: full });
});

router.post('/bills/:id/void', (req, res) => {
  const rid = req.restaurant.id;
  if (!['owner', 'manager'].includes(req.user.role)) {
    const approver = verifyManagerPin(rid, req.body?.managerPin);
    if (!approver) {
      return res.status(403).json({
        error: 'Manager or owner PIN required to void or refund a bill.',
        requiresManagerPin: true,
      });
    }
  }
  const bill = db.prepare('SELECT * FROM bills WHERE id = ? AND restaurant_id = ?').get(req.params.id, rid);
  if (!bill) return res.status(404).json({ error: 'Bill not found' });
  const nextStatus = bill.status === 'paid' ? 'refunded' : 'voided';
  db.prepare("UPDATE bills SET status = ?, closed_at = datetime('now') WHERE id = ?").run(nextStatus, bill.id);
  if (bill.table_id) {
    db.prepare("UPDATE dining_tables SET status = 'available', active_bill_id = NULL, current_guests = 0, seated_at = NULL WHERE id = ? AND active_bill_id = ?").run(bill.table_id, bill.id);
  }
  db.prepare('UPDATE alerts SET resolved = 1 WHERE bill_id = ?').run(bill.id);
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
        restaurant_id, category_id, name, description, price, cost_price, image_url,
        dietary, is_spicy, is_bestseller, is_available, prep_minutes, stock_count, modifiers_json
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `)
    .run(
      rid,
      Number(category_id),
      name.trim(),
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
    SET category_id = ?, name = ?, description = ?, price = ?, cost_price = ?, image_url = ?,
        dietary = ?, is_spicy = ?, is_bestseller = ?, is_available = ?, prep_minutes = ?,
        stock_count = ?, modifiers_json = ?
    WHERE id = ? AND restaurant_id = ?
  `).run(
    b.category_id !== undefined ? Number(b.category_id) : existing.category_id,
    b.name !== undefined ? String(b.name).trim() : existing.name,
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

// --- MONTHLY REVENUE ANALYTICS & EXPENSES ---
router.get('/analytics/revenue', requireRole('owner', 'manager'), requirePlanFeature('revenue'), (req, res) => {
  const rid = req.restaurant.id;
  const now = new Date();
  const defaultMonth = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
  const month = req.query.month && /^\d{4}-\d{2}$/.test(req.query.month) ? req.query.month : defaultMonth;

  // Previous month string for MoM comparison
  const [y, m] = month.split('-').map(Number);
  const prevDate = new Date(y, m - 2, 1);
  const prevMonth = `${prevDate.getFullYear()}-${String(prevDate.getMonth() + 1).padStart(2, '0')}`;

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
      WHERE restaurant_id = ? AND status = 'paid' AND substr(COALESCE(closed_at, opened_at), 1, 7) = ?
    `)
    .get(rid, month);

  const prevSummary = db
    .prepare(`
      SELECT COUNT(*) as orders,
             COALESCE(SUM(subtotal - discount_amount), 0) as net_sales
      FROM bills
      WHERE restaurant_id = ? AND status = 'paid' AND substr(COALESCE(closed_at, opened_at), 1, 7) = ?
    `)
    .get(rid, prevMonth);

  const refundedRow = db
    .prepare(`
      SELECT COUNT(*) as count, COALESCE(SUM(total_amount), 0) as amount
      FROM bills
      WHERE restaurant_id = ? AND status IN ('voided', 'refunded') AND substr(COALESCE(closed_at, opened_at), 1, 7) = ?
    `)
    .get(rid, month);

  const byChannel = db
    .prepare(`
      SELECT channel, COUNT(*) as orders, ROUND(SUM(total_amount), 2) as revenue
      FROM bills
      WHERE restaurant_id = ? AND status = 'paid' AND substr(COALESCE(closed_at, opened_at), 1, 7) = ?
      GROUP BY channel
    `)
    .all(rid, month);

  const byPayment = db
    .prepare(`
      SELECT method, COUNT(*) as count, ROUND(SUM(amount), 2) as amount
      FROM bill_payments bp
      JOIN bills b ON b.id = bp.bill_id
      WHERE bp.restaurant_id = ? AND b.status = 'paid' AND substr(COALESCE(b.closed_at, b.opened_at), 1, 7) = ?
      GROUP BY method
    `)
    .all(rid, month);

  const daily = db
    .prepare(`
      SELECT substr(COALESCE(closed_at, opened_at), 1, 10) as day,
             CAST(substr(COALESCE(closed_at, opened_at), 9, 2) AS INTEGER) as day_num,
             COUNT(*) as orders,
             ROUND(SUM(total_amount), 2) as total,
             ROUND(SUM(CASE WHEN channel = 'dine_in' THEN total_amount ELSE 0 END), 2) as dine_in,
             ROUND(SUM(CASE WHEN channel = 'delivery' THEN total_amount ELSE 0 END), 2) as delivery,
             ROUND(SUM(CASE WHEN channel = 'pickup' THEN total_amount ELSE 0 END), 2) as pickup
      FROM bills
      WHERE restaurant_id = ? AND status = 'paid' AND substr(COALESCE(closed_at, opened_at), 1, 7) = ?
      GROUP BY day
      ORDER BY day ASC
    `)
    .all(rid, month);

  const peakHours = db
    .prepare(`
      SELECT CAST(substr(opened_at, 12, 2) AS INTEGER) as hour,
             COUNT(*) as orders,
             ROUND(SUM(total_amount), 2) as revenue
      FROM bills
      WHERE restaurant_id = ? AND status = 'paid' AND substr(COALESCE(closed_at, opened_at), 1, 7) = ?
      GROUP BY hour
      ORDER BY hour ASC
    `)
    .all(rid, month);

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
  const { code, type = 'percent', value, min_order = 0, max_discount = null, channel = 'all' } = req.body || {};
  if (!code?.trim() || !value) return res.status(400).json({ error: 'Promo code and value are required' });
  try {
    const result = db
      .prepare('INSERT INTO promos (restaurant_id, code, type, value, min_order, max_discount, channel) VALUES (?, ?, ?, ?, ?, ?, ?)')
      .run(rid, code.trim().toUpperCase(), type, Number(value), Number(min_order) || 0, max_discount ? Number(max_discount) : null, channel);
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
  db.prepare('UPDATE alerts SET resolved = 1 WHERE restaurant_id = ?').run(req.restaurant.id);
  emitToRestaurant(req.restaurant.id, 'alert_resolved', { all: true });
  res.json({ ok: true });
});

// --- SETTINGS & STAFF & SAAS PLAN ---
router.get('/settings', requireRole('owner', 'manager'), (req, res) => {
  const staff = db
    .prepare('SELECT id, name, email, role, pin, active, created_at FROM users WHERE restaurant_id = ? ORDER BY id ASC')
    .all(req.restaurant.id)
    .map(({ pin, ...u }) => ({ ...u, hasPin: Boolean(pin) }));
  res.json({ restaurant: req.restaurant, staff });
});

router.patch('/settings', requireRole('owner'), (req, res) => {
  const rid = req.restaurant.id;
  // Paid package ('plan') cannot be freely changed through settings; use /api/admin/plan/activate with a licence key.
  const allowed = [
    'name', 'tagline', 'cuisine', 'address', 'phone', 'email',
    'currency', 'currency_symbol', 'tax_rate', 'tax_label', 'split_tax',
    'service_charge_rate', 'delivery_fee', 'free_delivery_min',
    'upi_id', 'upi_name', 'accent_color', 'monthly_target',
    'logo_emoji', 'accept_dine_in', 'accept_delivery', 'accept_pickup', 'open_hours',
    'public_qr_url', 'cloud_sync_endpoint',
  ];
  const updates = [];
  const params = [];
  for (const key of allowed) {
    if (req.body && Object.prototype.hasOwnProperty.call(req.body, key)) {
      updates.push(`${key} = ?`);
      params.push(key === 'public_qr_url' ? String(req.body[key] || '').trim().replace(/\/+$/, '') : req.body[key]);
    }
  }
  if (req.body && Object.prototype.hasOwnProperty.call(req.body, 'plan') && req.body.plan !== req.restaurant.plan) {
    if (process.env.ALLOW_PLAN_SWITCH === '1') {
      const validPlan = ['starter', 'growth', 'pro'].includes(req.body.plan) ? req.body.plan : req.restaurant.plan;
      updates.push('plan = ?');
      params.push(validPlan);
    } else if (updates.length === 0) {
      return res.status(403).json({
        error: 'Changing packages requires a valid licence key via Activate Package.',
      });
    }
  }
  if (updates.length > 0) {
    params.push(rid);
    db.prepare(`UPDATE restaurants SET ${updates.join(', ')} WHERE id = ?`).run(...params);
  }
  const restaurant = db.prepare('SELECT * FROM restaurants WHERE id = ?').get(rid);
  res.json({ restaurant });
});

// Activate a paid package with an offline-verifiable HMAC licence key
router.post('/plan/activate', requireRole('owner'), (req, res) => {
  const rid = req.restaurant.id;
  const { plan, licenceKey } = req.body || {};
  if (!['starter', 'growth', 'pro'].includes(plan)) {
    return res.status(400).json({ error: 'Select a valid package.' });
  }
  if (process.env.ALLOW_PLAN_SWITCH !== '1' && !verifyLicenceKey(rid, plan, licenceKey)) {
    return res.status(403).json({ error: 'Invalid licence key for this shop and package. Contact TableFlow support.' });
  }
  db.prepare('UPDATE restaurants SET plan = ? WHERE id = ?').run(plan, rid);
  const restaurant = db.prepare('SELECT * FROM restaurants WHERE id = ?').get(rid);
  res.json({ restaurant, message: `Package activated: ${plan}` });
});

router.post('/staff', requireRole('owner'), requirePlanFeature('staff'), (req, res) => {
  const rid = req.restaurant.id;
  const { name, email, password, role = 'waiter', pin } = req.body || {};
  if (!name?.trim() || !email?.trim()) return res.status(400).json({ error: 'Name and email are required' });
  if (!['manager', 'kitchen', 'waiter', 'cashier'].includes(role)) {
    return res.status(400).json({ error: 'Invalid staff role' });
  }
  const rawPin = String(pin || '').trim();
  if (rawPin && !/^\d{4,6}$/.test(rawPin)) {
    return res.status(400).json({ error: 'PIN must be 4 to 6 digits' });
  }
  const tempPassword = password && password.length >= 6 ? password : crypto.randomBytes(8).toString('hex');
  try {
    const result = db
      .prepare('INSERT INTO users (restaurant_id, name, email, password_hash, role, pin) VALUES (?, ?, ?, ?, ?, ?)')
      .run(rid, name.trim(), email.trim().toLowerCase(), hashPassword(tempPassword), role, hashPin(rawPin || '1234'));
    const staff = sanitizeUser(db.prepare('SELECT * FROM users WHERE id = ?').get(Number(result.lastInsertRowid)));
    res.status(201).json({ staff });
  } catch {
    res.status(409).json({ error: 'Email already exists' });
  }
});

router.delete('/staff/:id', requireRole('owner'), (req, res) => {
  if (Number(req.params.id) === req.user.id) {
    return res.status(400).json({ error: 'You cannot delete your own account' });
  }
  db.prepare('DELETE FROM users WHERE id = ? AND restaurant_id = ?').run(req.params.id, req.restaurant.id);
  res.json({ ok: true });
});

// --- OFFLINE STORAGE, BACKUPS & MINIMAL QR SYNC ---
router.get('/storage', requireRole('owner', 'manager'), (req, res) => {
  res.json(getStorageInfo(req.restaurant.id));
});

router.post('/backup', requireRole('owner'), (req, res) => {
  const backup = createLocalBackup('manual');
  if (!backup || !fs.existsSync(backup.path)) {
    return res.status(500).json({ error: 'Failed to create local backup' });
  }
  res.setHeader('Content-Type', 'application/octet-stream');
  res.setHeader('Content-Disposition', `attachment; filename="${backup.filename}"`);
  fs.createReadStream(backup.path).pipe(res);
});

router.post('/sync/flush', requireRole('owner', 'manager'), async (req, res) => {
  const result = await flushQrSyncQueue(req.restaurant.id);
  res.json(result);
});

export default router;
