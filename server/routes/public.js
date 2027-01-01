import express from 'express';
import crypto from 'node:crypto';
import {
  db,
  generateInvoiceNo,
  generateOrderNo,
  generatePaymentToken,
  recalculateBill,
  round2,
  getFullBill,
  upsertCustomer,
} from '../db.js';
import { emitToRestaurant } from '../sse.js';
import { getSubscriptionStatus, rateLimit } from '../auth.js';
import { computeBillPaise, fromPaise, toPaise } from '../money.js';
import { validateContactDetails } from '../validation.js';
import { isWithinOpeningHours } from '../time.js';
import { hasPlanFeature } from '../plans.js';

const router = express.Router();
const publicOrderLimiter = rateLimit({ windowMs: 60000, max: 15, message: 'Too many orders submitted. Please wait a minute.' });
const publicActionLimiter = rateLimit({ windowMs: 60000, max: 20, message: 'Too many requests. Please wait a moment.' });

function verifyTableToken(table, providedToken) {
  if (!table) return false;
  const expected = String(table.qr_token || '').trim();
  const actual = String(providedToken || '').trim();
  if (!expected || !actual) return false;
  const a = Buffer.from(actual);
  const b = Buffer.from(expected);
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

function getOrCreateTableSession(table, restaurantId) {
  let session = db.prepare(`
    SELECT * FROM table_sessions WHERE table_id = ? AND closed_at IS NULL ORDER BY id DESC LIMIT 1
  `).get(table.id);
  if (!session) {
    const result = db.prepare(`
      INSERT INTO table_sessions (restaurant_id, table_id, session_token)
      VALUES (?, ?, ?)
    `).run(restaurantId, table.id, crypto.randomBytes(16).toString('hex'));
    session = db.prepare('SELECT * FROM table_sessions WHERE id = ?').get(Number(result.lastInsertRowid));
  }
  return session;
}

function verifyTableSession(table, providedToken) {
  const actual = String(providedToken || '').trim();
  if (!actual) return null;
  return db.prepare(`
    SELECT * FROM table_sessions
    WHERE table_id = ? AND session_token = ? AND closed_at IS NULL
  `).get(table.id, actual) || null;
}

const SLUG_ALIASES = {
  'spice-ember': 'harbour-road-kitchen',
  'harbour-road-kitchen': 'spice-ember',
};

function getPublicRestaurant(slug) {
  const selectSql = `
    SELECT id, name, slug, tagline, cuisine, address, phone, business_email, currency, currency_symbol,
           tax_rate, tax_label, split_tax, service_charge_rate, delivery_fee, free_delivery_min,
           upi_id, upi_name, accent_color, logo_emoji, plan, public_qr_url,
           accept_dine_in, accept_delivery, accept_pickup, open_hours,
           open_time, close_time, enforce_hours, timezone, round_off_enabled,
           billing_cycle, licence_expires_at
    FROM restaurants
    WHERE slug = ?
  `;
  const direct = db.prepare(selectSql).get(slug);
  if (direct) return direct;
  const alias = SLUG_ALIASES[slug];
  return alias ? db.prepare(selectSql).get(alias) : null;
}

// GET /api/public/restaurants — List public demo storefronts (for Landing page)
router.get('/restaurants', (req, res) => {
  const rows = db
    .prepare('SELECT id, name, slug, tagline, cuisine, logo_emoji, currency_symbol FROM restaurants ORDER BY id ASC LIMIT 6')
    .all();
  res.json({ restaurants: rows });
});

// GET /api/public/:slug/menu — Full digital menu for QR scan & online ordering
router.get('/:slug/menu', (req, res) => {
  const restaurant = getPublicRestaurant(req.params.slug);
  if (!restaurant) return res.status(404).json({ error: 'Restaurant not found' });

  const tableCode = req.query.table ? String(req.query.table).trim().toUpperCase() : null;
  const tableToken = req.query.t ? String(req.query.t).trim() : '';
  let table = null;
  let activeBill = null;
  let tableSession = null;

  if (tableCode) {
    const rawTable = db
      .prepare('SELECT id, code, name, zone, capacity, status, active_bill_id, qr_token FROM dining_tables WHERE restaurant_id = ? AND UPPER(code) = ?')
      .get(restaurant.id, tableCode);
    if (!rawTable) {
      return res.status(404).json({ error: `Table ${tableCode} not found`, code: 'TABLE_NOT_FOUND' });
    }
    const permanentCode = verifyTableToken(rawTable, tableToken);
    tableSession = permanentCode ? getOrCreateTableSession(rawTable, restaurant.id) : verifyTableSession(rawTable, tableToken);
    if (!tableSession) {
      return res.status(403).json({
        error: 'Invalid or expired table QR code. Please scan the current QR code on your table.',
        code: 'INVALID_QR_TOKEN',
      });
    }
    const { qr_token, ...safeTable } = rawTable;
    table = safeTable;
    if (table.active_bill_id) {
      activeBill = getFullBill(table.active_bill_id, restaurant.id);
    }
  }

  const openStatus = isWithinOpeningHours(restaurant.open_time, restaurant.close_time, new Date(), restaurant.timezone);

  const categories = db
    .prepare('SELECT * FROM menu_categories WHERE restaurant_id = ? AND active = 1 ORDER BY sort_order ASC, id ASC')
    .all(restaurant.id);

  const items = db
    .prepare('SELECT * FROM menu_items WHERE restaurant_id = ? ORDER BY sort_order ASC, id ASC')
    .all(restaurant.id)
    .map((it) => ({
      ...it,
      modifiers: (() => {
        try {
          return JSON.parse(it.modifiers_json || '[]');
        } catch {
          return [];
        }
      })(),
    }));

  const activePromos = db
    .prepare('SELECT code, type, value, min_order, max_discount, channel FROM promos WHERE restaurant_id = ? AND active = 1')
    .all(restaurant.id);

  const publicRestaurant = { ...restaurant };
  delete publicRestaurant.billing_cycle;
  delete publicRestaurant.licence_expires_at;
  res.json({ restaurant: publicRestaurant, table, tableSessionToken: table ? tableSession?.session_token || '' : '', activeBill, categories, items, promos: activePromos, openStatus });
});

// POST /api/public/:slug/quote — Server-side integer-paise bill preview (matches POS/receipts exactly)
router.post('/:slug/quote', (req, res) => {
  const restaurant = getPublicRestaurant(req.params.slug);
  if (!restaurant) return res.status(404).json({ error: 'Restaurant not found' });
  const { items = [], channel = 'delivery', promoCode = '' } = req.body || {};
  if (!Array.isArray(items) || items.length === 0) {
    return res.json({ subtotal: 0, discount: 0, tax: 0, deliveryFee: 0, roundOff: 0, total: 0 });
  }
  const priced = [];
  let rawSub = 0;
  for (const ci of items) {
    const dbItem = db.prepare('SELECT price, modifiers_json FROM menu_items WHERE id = ? AND restaurant_id = ?').get(ci.menuItemId, restaurant.id);
    if (!dbItem) continue;
    const qty = Math.max(1, Math.min(50, Math.floor(Number(ci.quantity || 1))));
    let serverMods = [];
    try { serverMods = JSON.parse(dbItem.modifiers_json || '[]'); } catch { serverMods = []; }
    const selectedMods = Array.isArray(ci.modifiers) ? ci.modifiers : [];
    const mods = [];
    for (const selected of selectedMods) {
      const serverMod = serverMods.find((m) => m.id === selected.id || m.name === selected.name);
      if (!serverMod) return res.status(400).json({ error: `Modifier ${selected.name || 'selection'} is no longer available` });
      mods.push({ id: serverMod.id, name: serverMod.name, price: Number(serverMod.price || 0) });
    }
    const modSum = mods.reduce((s, m) => s + m.price, 0);
    const unit = Number(dbItem.price) + modSum;
    priced.push({ unit_price: unit, quantity: qty });
    rawSub += unit * qty;
  }
  let discountType = 'flat';
  let discountValue = 0;
  if (promoCode) {
    const promo = db.prepare('SELECT * FROM promos WHERE restaurant_id = ? AND UPPER(code) = UPPER(?) AND active = 1').get(restaurant.id, String(promoCode).trim());
    if (promo && (promo.channel === 'all' || promo.channel === channel) && rawSub >= Number(promo.min_order || 0)) {
      let d = promo.type === 'percent' ? (rawSub * Number(promo.value)) / 100 : Number(promo.value);
      if (promo.max_discount) d = Math.min(d, Number(promo.max_discount));
      discountValue = round2(Math.min(rawSub, d));
    }
  }
  const deliveryFee =
    channel === 'delivery' && rawSub > 0 && rawSub < Number(restaurant.free_delivery_min || 0)
      ? Number(restaurant.delivery_fee || 0)
      : 0;
  const calc = computeBillPaise({
    items: priced,
    discountType,
    discountValue,
    taxRate: Number(restaurant.tax_rate || 0),
    applyServiceCharge: false,
    serviceChargeRate: Number(restaurant.service_charge_rate || 0),
    channel,
    deliveryFeePaise: toPaise(deliveryFee),
    tipPaise: 0,
    roundOffEnabled: Boolean(restaurant.round_off_enabled),
  });
  res.json({
    subtotal: fromPaise(calc.subtotalPaise),
    discount: fromPaise(calc.discountPaise),
    tax: fromPaise(calc.taxPaise),
    deliveryFee: fromPaise(calc.deliveryFeePaise),
    roundOff: fromPaise(calc.roundOffPaise),
    total: fromPaise(calc.totalPaise),
  });
});

// GET /api/public/:slug/order/:orderNo — Public delivery/pickup status tracking
router.get('/:slug/order/:orderNo', (req, res) => {
  const restaurant = getPublicRestaurant(req.params.slug);
  if (!restaurant) return res.status(404).json({ error: 'Restaurant not found' });
  const order = db
    .prepare(`
      SELECT o.order_no, o.channel, o.kitchen_status, o.delivery_status, o.created_at, o.updated_at,
             b.invoice_no, b.total_amount, b.status as bill_status
      FROM orders o
      LEFT JOIN bills b ON b.id = o.bill_id
      WHERE o.restaurant_id = ? AND UPPER(o.order_no) = UPPER(?)
    `)
    .get(restaurant.id, String(req.params.orderNo || '').trim());
  if (!order) return res.status(404).json({ error: 'Order not found' });
  res.json({ order });
});

// POST /api/public/:slug/validate-promo
router.post('/:slug/validate-promo', publicActionLimiter, (req, res) => {
  const restaurant = getPublicRestaurant(req.params.slug);
  if (!restaurant) return res.status(404).json({ error: 'Restaurant not found' });
  const { code, subtotal = 0, channel = 'delivery' } = req.body || {};
  if (!code) return res.status(400).json({ error: 'Enter a promo code' });

  const promo = db
    .prepare('SELECT * FROM promos WHERE restaurant_id = ? AND UPPER(code) = UPPER(?) AND active = 1')
    .get(restaurant.id, String(code).trim());
  if (!promo) return res.status(404).json({ error: 'Promo code not found or inactive' });
  const todayStr = new Date().toISOString().slice(0, 10);
  if (promo.starts_at && todayStr < promo.starts_at) {
    return res.status(400).json({ error: `Promo is valid starting ${promo.starts_at}` });
  }
  if (promo.ends_at && todayStr > promo.ends_at) {
    return res.status(400).json({ error: `Promo expired on ${promo.ends_at}` });
  }
  if (promo.usage_limit && Number(promo.usage_count || 0) >= Number(promo.usage_limit)) {
    return res.status(400).json({ error: 'Promo usage limit has been reached' });
  }
  if (promo.channel !== 'all' && promo.channel !== channel) {
    return res.status(400).json({ error: `Promo is valid for ${promo.channel} orders only` });
  }
  if (Number(subtotal) < Number(promo.min_order || 0)) {
    return res.status(400).json({
      error: `Minimum order of ${restaurant.currency_symbol}${promo.min_order} required`,
    });
  }

  let discount = promo.type === 'percent' ? (Number(subtotal) * Number(promo.value)) / 100 : Number(promo.value);
  if (promo.max_discount) discount = Math.min(discount, Number(promo.max_discount));
  discount = round2(Math.min(Number(subtotal), discount));

  res.json({
    promo: {
      code: promo.code,
      type: promo.type,
      value: promo.value,
      discountAmount: discount,
      label: `${promo.code} (${promo.type === 'percent' ? `${promo.value}% off` : `${restaurant.currency_symbol}${promo.value} off`})`,
    },
  });
});

// POST /api/public/:slug/orders — Submit order from QR Digital Menu OR Online Delivery/Pickup
router.post('/:slug/orders', publicOrderLimiter, (req, res) => {
  const restaurant = getPublicRestaurant(req.params.slug);
  if (!restaurant) return res.status(404).json({ error: 'Restaurant not found' });
  if (getSubscriptionStatus(restaurant).state === 'expired') {
    return res.status(402).json({
      error: 'Online ordering is unavailable because this restaurant subscription has expired.',
      code: 'SUBSCRIPTION_EXPIRED',
    });
  }

  const {
    channel = 'dine_in',
    tableCode,
    tableToken = '',
    token = '',
    items = [],
    customerName = '',
    customerPhone = '',
    customerAddress = '',
    deliveryInstructions = '',
    notes = '',
    promoCode = '',
    guestCount = 2,
    paymentPreference = 'pay_later',
    clientRequestId = '',
  } = req.body || {};

  if (!['dine_in', 'delivery', 'pickup'].includes(channel)) {
    return res.status(400).json({ error: 'Invalid order channel.' });
  }

  if (!Array.isArray(items) || items.length === 0) {
    return res.status(400).json({ error: 'Your cart is empty' });
  }
  const requestId = String(clientRequestId || req.headers['x-request-id'] || '').trim().slice(0, 100);
  if (requestId) {
    const existing = db.prepare(
      'SELECT * FROM orders WHERE restaurant_id = ? AND client_request_id = ?'
    ).get(restaurant.id, requestId);
    if (existing) {
      return res.json({
        deduplicated: true,
        orderId: existing.id,
        orderNo: existing.order_no,
        bill: getFullBill(existing.bill_id, restaurant.id),
      });
    }
  }
  if (restaurant.enforce_hours) {
    const hours = isWithinOpeningHours(restaurant.open_time, restaurant.close_time, new Date(), restaurant.timezone);
    if (!hours.open) {
      return res.status(403).json({
        error: `Kitchen is currently closed. Ordering hours are ${hours.openTime} – ${hours.closeTime}.`,
        code: 'RESTAURANT_CLOSED',
        openStatus: hours,
      });
    }
  }
  if (channel === 'dine_in' && !hasPlanFeature(restaurant.plan, 'table_qr')) {
    return res.status(403).json({ error: 'Table-based QR ordering requires the Table Orders or Full Suite package' });
  }
  if ((channel === 'delivery' || channel === 'pickup') && !hasPlanFeature(restaurant.plan, 'delivery')) {
    return res.status(403).json({ error: 'Online delivery and pickup require the Full Suite package' });
  }

  const contact = validateContactDetails({ channel, customerName, customerPhone, customerAddress });
  if (!contact.ok) {
    const firstErr = Object.values(contact.errors)[0];
    return res.status(400).json({ error: firstErr, fieldErrors: contact.errors });
  }
  const cleanName = contact.cleaned.customerName;
  const cleanPhone = contact.cleaned.customerPhone;
  const cleanAddress = contact.cleaned.customerAddress;

  let table = null;
  if (channel === 'dine_in') {
    if (!tableCode) {
      return res.status(400).json({ error: 'Table code is required for dine-in QR orders' });
    }
    table = db
      .prepare('SELECT * FROM dining_tables WHERE restaurant_id = ? AND UPPER(code) = UPPER(?)')
      .get(restaurant.id, tableCode);
    if (!table) {
      return res.status(404).json({ error: `Table ${tableCode} not found` });
    }
    if (!verifyTableSession(table, tableToken || token)) {
      return res.status(403).json({
        error: 'Invalid or expired table QR code. Please scan the current QR code on your table.',
        code: 'INVALID_QR_TOKEN',
      });
    }
  }

  // Validate items & compute raw subtotal
  const validatedItems = [];
  let rawSubtotal = 0;
  for (const cartItem of items) {
    const dbItem = db
      .prepare('SELECT * FROM menu_items WHERE id = ? AND restaurant_id = ?')
      .get(cartItem.menuItemId, restaurant.id);
    if (!dbItem || !dbItem.is_available) {
      return res.status(400).json({ error: `${cartItem.name || 'Item'} is currently unavailable` });
    }
    const qty = Math.max(1, Math.min(50, Math.floor(Number(cartItem.quantity || 1))));
    let serverMods = [];
    try { serverMods = JSON.parse(dbItem.modifiers_json || '[]'); } catch { serverMods = []; }
    const selectedMods = Array.isArray(cartItem.modifiers) ? cartItem.modifiers : [];
    const mods = [];
    for (const selected of selectedMods) {
      const serverMod = serverMods.find((m) => m.id === selected.id || m.name === selected.name);
      if (!serverMod) return res.status(400).json({ error: `Modifier ${selected.name || 'selection'} is no longer available` });
      mods.push({ id: serverMod.id, name: serverMod.name, price: Number(serverMod.price || 0) });
    }
    const modSum = mods.reduce((s, m) => s + m.price, 0);
    rawSubtotal += (Number(dbItem.price) + modSum) * qty;
    validatedItems.push({
      dbItem,
      qty,
      modifiers: mods,
      notes: String(cartItem.notes || '').slice(0, 200),
    });
  }

  db.exec('BEGIN IMMEDIATE;');
  try {
  // Reuse table's open bill if dine-in, otherwise create a brand new bill!
  let billId = null;
  let isNewBill = false;
  if (channel === 'dine_in' && table.active_bill_id) {
    const existingBill = db
      .prepare("SELECT * FROM bills WHERE id = ? AND status IN ('open', 'pending_payment')")
      .get(table.active_bill_id);
    if (existingBill) {
      billId = existingBill.id;
    }
  }

  if (!billId) {
    isNewBill = true;
    const deliveryFee =
      channel === 'delivery' && rawSubtotal < Number(restaurant.free_delivery_min || 0)
        ? Number(restaurant.delivery_fee || 0)
        : 0;
    const invNo = generateInvoiceNo(restaurant.id);
    const bRes = db
      .prepare(`
        INSERT INTO bills (
          restaurant_id, invoice_no, channel, table_id, customer_name, customer_phone,
          customer_address, status, delivery_fee, guest_count, notes, payment_token
        ) VALUES (?, ?, ?, ?, ?, ?, ?, 'open', ?, ?, ?, ?)
      `)
      .run(
        restaurant.id,
        invNo,
        channel,
        table?.id || null,
        cleanName || (table ? `Table ${table.code} Guest` : 'Online Guest'),
        cleanPhone,
        cleanAddress,
        deliveryFee,
        Number(guestCount) || 2,
        notes.trim(),
        generatePaymentToken()
      );
    billId = Number(bRes.lastInsertRowid);
  }

  // Apply promo code if valid
  if (promoCode) {
    const promo = db
      .prepare('SELECT * FROM promos WHERE restaurant_id = ? AND UPPER(code) = UPPER(?) AND active = 1')
      .get(restaurant.id, promoCode.trim());
    if (promo && rawSubtotal >= Number(promo.min_order || 0) && (promo.channel === 'all' || promo.channel === channel)) {
      db.prepare(`
        UPDATE bills SET discount_type = ?, discount_value = ?, discount_label = ? WHERE id = ?
      `).run(
        promo.type,
        promo.value,
        `${promo.code} (${promo.type === 'percent' ? `${promo.value}% off` : `${restaurant.currency_symbol}${promo.value} off`})`,
        billId
      );
      db.prepare('UPDATE promos SET usage_count = usage_count + 1 WHERE id = ?').run(promo.id);
    }
  }

  // Create order ticket for Kitchen Display System
  const source =
    channel === 'dine_in' ? 'qr_menu' : channel === 'delivery' ? 'online_delivery' : 'online_pickup';
  const orderNo = generateOrderNo(restaurant.id);
  const oRes = db
    .prepare(`
      INSERT INTO orders (
        restaurant_id, order_no, bill_id, channel, source, table_id,
        customer_name, customer_phone, customer_address, delivery_instructions,
        delivery_status, kitchen_status, notes, client_request_id
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'new', ?, ?)
    `)
    .run(
      restaurant.id,
      orderNo,
      billId,
      channel,
      source,
      table?.id || null,
      customerName.trim() || (table ? `Table ${table.code} Guest` : 'Online Guest'),
      customerPhone.trim(),
      customerAddress.trim(),
      deliveryInstructions.trim(),
      channel === 'dine_in' ? null : 'pending',
      notes.trim(),
      requestId
    );
  const orderId = Number(oRes.lastInsertRowid);

  // Insert order items attached directly to the running bill
  const insertOi = db.prepare(`
    INSERT INTO order_items (
      order_id, bill_id, restaurant_id, menu_item_id, name, unit_price, cost_price,
      quantity, modifiers_json, notes, item_status
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending')
  `);
  for (const v of validatedItems) {
    insertOi.run(
      orderId,
      billId,
      restaurant.id,
      v.dbItem.id,
      v.dbItem.name,
      v.dbItem.price,
      v.dbItem.cost_price || 0,
      v.qty,
      JSON.stringify(v.modifiers),
      v.notes
    );
    // Decrement finite stock count if tracked
    if (v.dbItem.stock_count !== null && v.dbItem.stock_count !== undefined) {
      const dec = db.prepare(
        'UPDATE menu_items SET stock_count = stock_count - ?, is_available = CASE WHEN stock_count - ? <= 0 THEN 0 ELSE is_available END WHERE id = ? AND stock_count >= ?'
      ).run(v.qty, v.qty, v.dbItem.id, v.qty);
      if (dec.changes === 0) {
        db.exec('ROLLBACK;');
        return res.status(409).json({ error: `Only ${v.dbItem.stock_count} portion(s) of ${v.dbItem.name} left.` });
      }
      const nextStock = Math.max(0, Number(v.dbItem.stock_count) - v.qty);
      if (nextStock <= 3) {
        db.prepare('INSERT INTO alerts (restaurant_id, type, message) VALUES (?, ?, ?)').run(
          restaurant.id,
          'low_stock',
          nextStock === 0 ? `${v.dbItem.name} sold out (auto-hidden)` : `${v.dbItem.name} is running low (${nextStock} left)`
        );
      }
    }
  }

  // Update dining table state
  if (table) {
    db.prepare(`
      UPDATE dining_tables
      SET status = CASE WHEN status = 'billing' THEN 'billing' ELSE 'occupied' END,
          active_bill_id = ?,
          current_guests = CASE WHEN ? = 1 THEN ? ELSE current_guests END,
          seated_at = COALESCE(seated_at, datetime('now'))
      WHERE id = ?
    `).run(billId, isNewBill ? 1 : 0, Number(guestCount) || 2, table.id);
  }

  // Recalculate bill totals immediately
  const updatedBill = recalculateBill(billId);

  // Record customer CRM if valid phone given
  if (cleanPhone) {
    upsertCustomer(restaurant.id, {
      name: cleanName || 'Guest',
      phone: cleanPhone,
      address: cleanAddress,
      spent: rawSubtotal,
    });
  }

  // Create live alert for kitchen / floor staff
  const alertType = channel === 'dine_in' ? 'new_qr_order' : 'new_delivery';
  const alertMsg =
    channel === 'dine_in'
      ? `New QR order ${orderNo} from Table ${table.code} (${validatedItems.reduce((s, v) => s + v.qty, 0)} items)`
      : `New ${channel} order ${orderNo} from ${cleanName} (${restaurant.currency_symbol}${updatedBill.total_amount})`;
  db.prepare('INSERT INTO alerts (restaurant_id, table_id, bill_id, order_id, type, message) VALUES (?, ?, ?, ?, ?, ?)').run(
    restaurant.id,
    table?.id || null,
    billId,
    orderId,
    alertType,
    alertMsg
  );

  // If online customer chose pay_now, keep bill pending_payment
  if (paymentPreference === 'pay_now' && channel !== 'dine_in') {
    db.prepare("UPDATE bills SET status = 'pending_payment' WHERE id = ?").run(billId);
  }

  emitToRestaurant(restaurant.id, 'order_created', {
    orderId,
    orderNo,
    billId,
    channel,
    source,
    tableCode: table?.code || null,
    message: alertMsg,
  });

  const fullBill = getFullBill(billId, restaurant.id);
  db.exec('COMMIT;');
  res.status(201).json({
    order: { id: orderId, order_no: orderNo, kitchen_status: 'new', channel, delivery_status: channel === 'dine_in' ? null : 'pending' },
    bill: fullBill,
  });
  } catch (err) {
    try { db.exec('ROLLBACK;'); } catch {}
    throw err;
  }
});

// POST /api/public/:slug/table/:tableCode/action — Call waiter or Request bill
router.post('/:slug/table/:tableCode/action', publicActionLimiter, (req, res) => {
  const restaurant = getPublicRestaurant(req.params.slug);
  if (!restaurant) return res.status(404).json({ error: 'Restaurant not found' });
  if (getSubscriptionStatus(restaurant).state === 'expired') {
    return res.status(402).json({
      error: 'Guest service requests are unavailable because this restaurant subscription has expired.',
      code: 'SUBSCRIPTION_EXPIRED',
    });
  }

  const table = db
    .prepare('SELECT * FROM dining_tables WHERE restaurant_id = ? AND UPPER(code) = UPPER(?)')
    .get(restaurant.id, req.params.tableCode);
  if (!table) return res.status(404).json({ error: 'Table not found' });

  const { action, note = '', tableToken = '', token = '' } = req.body || {};
  if (!verifyTableSession(table, tableToken || token)) {
    return res.status(403).json({
      error: 'Invalid or expired table QR code. Please scan the current QR code on your table.',
      code: 'INVALID_QR_TOKEN',
    });
  }
  if (action === 'request_bill') {
    if (table.active_bill_id) {
      db.prepare("UPDATE bills SET status = 'pending_payment', bill_requested_at = datetime('now') WHERE id = ?").run(table.active_bill_id);
      db.prepare("UPDATE dining_tables SET status = 'billing' WHERE id = ?").run(table.id);
    }
    const msg = `Table ${table.code} requested their bill${note ? ` — ${note}` : ''}`;
    db.prepare('INSERT INTO alerts (restaurant_id, table_id, bill_id, type, message) VALUES (?, ?, ?, ?, ?)').run(
      restaurant.id,
      table.id,
      table.active_bill_id || null,
      'request_bill',
      msg
    );
    emitToRestaurant(restaurant.id, 'alert_created', { type: 'request_bill', tableCode: table.code, billId: table.active_bill_id, message: msg });
    return res.json({ ok: true, message: 'Bill requested! Staff will bring your QR payment code shortly.', billId: table.active_bill_id });
  }

  const msg = `Table ${table.code} called a waiter${note ? ` — ${note}` : ''}`;
  db.prepare('INSERT INTO alerts (restaurant_id, table_id, bill_id, type, message) VALUES (?, ?, ?, ?, ?)').run(
    restaurant.id,
    table.id,
    table.active_bill_id || null,
    'call_waiter',
    msg
  );
  emitToRestaurant(restaurant.id, 'alert_created', { type: 'call_waiter', tableCode: table.code, message: msg });
  res.json({ ok: true, message: 'Waiter notified! Someone will be right with you.' });
});

// GET /api/public/bill/:paymentToken — Public bill/payment page when customer scans Payment QR
router.get('/bill/:paymentToken', (req, res) => {
  const billRow = db.prepare('SELECT id FROM bills WHERE payment_token = ?').get(req.params.paymentToken);
  const bill = billRow ? getFullBill(billRow.id) : null;
  if (!bill) return res.status(404).json({ error: 'Bill not found' });
  const restaurant = db
    .prepare(`
      SELECT id, name, slug, tagline, address, phone, currency, currency_symbol,
             tax_rate, tax_label, split_tax, service_charge_rate, upi_id, upi_name, logo_emoji
      FROM restaurants WHERE id = ?
    `)
    .get(bill.restaurant_id);
  const { payment_token, ...safeBill } = bill;
  res.json({ bill: safeBill, restaurant });
});

// POST /api/public/bill/:paymentToken/pay — Never auto-mark a bill paid from an unauthenticated endpoint.
// Records a guest payment confirmation alert for staff verification (unless ALLOW_DEMO_PUBLIC_PAY=1).
router.post('/bill/:paymentToken/pay', publicActionLimiter, (req, res) => {
  const bill = db.prepare('SELECT * FROM bills WHERE payment_token = ?').get(req.params.paymentToken);
  if (!bill) return res.status(404).json({ error: 'Bill not found' });
  if (bill.status === 'paid') {
    const fullRow = getFullBill(bill.id);
    const { payment_token, ...safeBill } = fullRow;
    return res.json({ bill: safeBill });
  }
  if (bill.status === 'voided' || bill.status === 'refunded') {
    return res.status(400).json({ error: 'This bill is no longer payable' });
  }

  const { amount, method = 'upi_qr', tip = 0, reference = '' } = req.body || {};
  if (process.env.ALLOW_DEMO_PUBLIC_PAY !== '1') {
    const cleanRef = String(reference || '').trim().slice(0, 64);
    const msg = `Guest reported ${String(method).replace('_', ' ').toUpperCase()} payment for ${bill.invoice_no}${cleanRef ? ` (Ref: ${cleanRef})` : ''}. Verify in bank app and confirm in POS.`;
    db.prepare('INSERT INTO alerts (restaurant_id, table_id, bill_id, type, message) VALUES (?, ?, ?, ?, ?)').run(
      bill.restaurant_id,
      bill.table_id || null,
      bill.id,
      'payment_claimed',
      msg
    );
    emitToRestaurant(bill.restaurant_id, 'alert_created', {
      type: 'payment_claimed',
      billId: bill.id,
      invoiceNo: bill.invoice_no,
      message: msg,
    });
    const fullRow = getFullBill(bill.id);
    const { payment_token, ...safeBill } = fullRow;
    return res.status(202).json({
      pendingVerification: true,
      message: 'Payment confirmation sent to staff. Please wait while they verify receipt.',
      bill: safeBill,
    });
  }

  if (Number(tip) > 0) {
    db.prepare('UPDATE bills SET tip_amount = ? WHERE id = ?').run(round2(Number(bill.tip_amount || 0) + Number(tip)), bill.id);
    recalculateBill(bill.id);
  }
  const latestBill = db.prepare('SELECT * FROM bills WHERE id = ?').get(bill.id);
  const balance = round2(Math.max(0, Number(latestBill.total_amount) - Number(latestBill.paid_amount)));
  const payAmt = round2(Math.min(balance, amount ? Number(amount) : balance));
  if (payAmt <= 0) {
    return res.status(400).json({ error: 'No balance remaining' });
  }

  db.prepare('INSERT INTO bill_payments (bill_id, restaurant_id, amount, method, reference, note) VALUES (?, ?, ?, ?, ?, ?)').run(
    bill.id,
    bill.restaurant_id,
    payAmt,
    method,
    reference || `QR-${Date.now().toString().slice(-6)}`,
    'Paid via customer QR page (demo mode)'
  );
  const updated = recalculateBill(bill.id);
  if (Number(updated.paid_amount) >= Number(updated.total_amount) - 0.01) {
    db.prepare(`
      UPDATE bills SET status = 'paid', payment_method = ?, closed_at = datetime('now') WHERE id = ?
    `).run(method, bill.id);
    if (bill.table_id) {
      db.prepare(`
        UPDATE dining_tables SET status = 'available', active_bill_id = NULL, current_guests = 0, seated_at = NULL WHERE id = ? AND active_bill_id = ?
      `).run(bill.table_id, bill.id);
      db.prepare("UPDATE table_sessions SET closed_at = datetime('now') WHERE table_id = ? AND closed_at IS NULL").run(bill.table_id);
    }
    db.prepare('UPDATE alerts SET resolved = 1 WHERE bill_id = ?').run(bill.id);
  }

  const fullRow = getFullBill(bill.id);
  const { payment_token, ...full } = fullRow;
  emitToRestaurant(bill.restaurant_id, 'bill_paid', {
    billId: bill.id,
    invoiceNo: bill.invoice_no,
    amount: payAmt,
    status: full.status,
    message: `Payment of ${payAmt} received for ${bill.invoice_no} (${method.toUpperCase()})`,
  });

  res.json({ bill: full });
});

export default router;
