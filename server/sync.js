import os from 'node:os';
import fs from 'node:fs';
import path from 'node:path';
import {
  db,
  dbPath,
  backupDir,
  getEffectiveBackupDir,
  generateInvoiceNo,
  generateOrderNo,
  generatePaymentToken,
  recalculateBill,
} from './db.js';
import { emitToRestaurant } from './sse.js';
import { hasPlanFeature } from './plans.js';

export function getLanUrls(port = 3010) {
  const entries = [];
  const nets = os.networkInterfaces();
  const virtualName = /(docker|veth|virbr|vmnet|vbox|hyper-v|wsl|tailscale|tun|tap|loopback)/i;
  for (const name of Object.keys(nets)) {
    if (virtualName.test(name)) continue;
    for (const net of nets[name] || []) {
      if (net.family === 'IPv4' && !net.internal && !net.address.startsWith('169.254.')) {
        entries.push({ name, url: `http://${net.address}:${port}` });
      }
    }
  }
  const seen = new Set();
  return entries
    .sort((a, b) => Number(/(?:wlan|wl|wifi|wi-fi)/i.test(b.name)) - Number(/(?:wlan|wl|wifi|wi-fi)/i.test(a.name)))
    .map((e) => e.url)
    .filter((url) => {
      if (seen.has(url)) return false;
      seen.add(url);
      return true;
    });
}

export function getStorageInfo(restaurantId = null, port = Number(process.env.PORT || 3010)) {
  let sizeBytes = 0;
  try {
    sizeBytes = fs.statSync(dbPath).size;
  } catch {}

  let customBackupDir = '';
  let pendingSync = 0;
  let publicQrUrl = '';
  let cloudSyncEndpoint = '';
  if (restaurantId) {
    try {
      const q = db.prepare("SELECT COUNT(*) as c FROM qr_sync_queue WHERE restaurant_id = ? AND status = 'pending'").get(restaurantId);
      pendingSync = q?.c || 0;
      const r = db.prepare('SELECT public_qr_url, cloud_sync_endpoint, backup_dir FROM restaurants WHERE id = ?').get(restaurantId);
      publicQrUrl = r?.public_qr_url || '';
      cloudSyncEndpoint = r?.cloud_sync_endpoint || '';
      customBackupDir = r?.backup_dir || '';
    } catch {}
  }

  const effectiveBackupDir = getEffectiveBackupDir(customBackupDir);
  let backups = [];
  try {
    backups = fs
      .readdirSync(effectiveBackupDir)
      .filter((f) => f.endsWith('.sqlite'))
      .map((f) => {
        const stat = fs.statSync(path.join(effectiveBackupDir, f));
        return { filename: f, sizeBytes: stat.size, createdAt: stat.mtime.toISOString() };
      })
      .sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1))
      .slice(0, 14);
  } catch {}

  const lastBackupAt = backups[0]?.createdAt || null;

  const lanUrls = getLanUrls(port);
  const currentLanUrl = lanUrls[0] || '';
  const lanIpChanged = Boolean(
    publicQrUrl &&
    /^http:\/\/(192\.168\.|10\.|172\.(1[6-9]|2\d|3[01])\.)/.test(publicQrUrl) &&
    currentLanUrl &&
    !publicQrUrl.startsWith(currentLanUrl)
  );

  return {
    mode: 'offline-first',
    dbPath,
    backupDir: effectiveBackupDir,
    customBackupDir,
    lastBackupAt,
    sizeBytes,
    backups,
    lanUrls,
    localUrl: `http://localhost:${port}`,
    publicQrUrl,
    lanIpChanged,
    cloudSyncEndpoint,
    pendingSync,
  };
}

// Queue only minimal QR-relevant payloads (menu snapshot / table bill status)
export function queueQrSync(restaurantId, entity, entityId, payload) {
  try {
    db.prepare(`
      INSERT INTO qr_sync_queue (restaurant_id, entity, entity_id, payload_json, status)
      VALUES (?, ?, ?, ?, 'pending')
    `).run(restaurantId, entity, String(entityId || ''), JSON.stringify(payload || {}));
  } catch {}
}

export async function flushQrSyncQueue(restaurantId) {
  const r = db.prepare('SELECT public_qr_url, public_tenant_id, cloud_sync_endpoint, cloud_sync_secret FROM restaurants WHERE id = ?').get(restaurantId);
  if (r?.cloud_sync_endpoint) {
    await pushPublicSnapshot(restaurantId);
  }
  const pending = db
    .prepare("SELECT * FROM qr_sync_queue WHERE restaurant_id = ? AND status = 'pending' ORDER BY id ASC LIMIT 50")
    .all(restaurantId);

  if (pending.length === 0) return { synced: 0, remaining: 0, mode: r?.cloud_sync_endpoint ? 'cloud-relay' : 'local-direct' };

  // When an external QR relay endpoint is configured, push queued deltas over HTTPS
  if (r?.cloud_sync_endpoint) {
    let synced = 0;
    for (const item of pending) {
      if (item.entity !== 'order_status') {
        db.prepare("UPDATE qr_sync_queue SET status = 'synced', synced_at = datetime('now') WHERE id = ?").run(item.id);
        synced += 1;
        continue;
      }
      try {
        const url = `${r.cloud_sync_endpoint}${r.cloud_sync_endpoint.includes('?') ? '&' : '?'}action=sync_order_status`;
        const payload = JSON.parse(item.payload_json);
        const res = await fetch(url, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            ...(r.cloud_sync_secret ? { 'X-TableFlow-Relay-Secret': r.cloud_sync_secret } : {}),
          },
          body: JSON.stringify({ ...payload, publicTenantId: r.public_tenant_id }),
        });
        if (!res.ok) break;
        db.prepare("UPDATE qr_sync_queue SET status = 'synced', synced_at = datetime('now') WHERE id = ?").run(item.id);
        synced += 1;
      } catch {
        break;
      }
    }
    const left = db.prepare("SELECT COUNT(*) as c FROM qr_sync_queue WHERE restaurant_id = ? AND status = 'pending'").get(restaurantId)?.c || 0;
    return { synced, remaining: left, mode: 'cloud-relay' };
  }

  // Otherwise direct tunnel/local QR mode reads live from local SQLite, so mark queue acknowledged
  db.prepare("UPDATE qr_sync_queue SET status = 'synced', synced_at = datetime('now') WHERE restaurant_id = ? AND status = 'pending'").run(restaurantId);
  return { synced: pending.length, remaining: 0, mode: 'local-direct' };
}

export async function pushPublicSnapshot(restaurantId) {
  const r = db.prepare(`
    SELECT id, name, slug, tagline, cuisine, address, phone, business_email, currency, currency_symbol,
           tax_rate, tax_label, split_tax, service_charge_rate, delivery_fee, free_delivery_min,
           upi_id, upi_name, accent_color, logo_emoji, plan, public_qr_url,
           accept_dine_in, accept_delivery, accept_pickup, open_hours,
           open_time, close_time, enforce_hours, timezone, round_off_enabled, public_tenant_id,
           billing_cycle, licence_started_at, licence_expires_at,
           cloud_sync_endpoint, cloud_sync_secret
    FROM restaurants WHERE id = ?
  `).get(restaurantId);
  if (!r?.cloud_sync_endpoint) return { ok: false, mode: 'local-direct' };
  const secret = String(r.cloud_sync_secret || '').trim();
  if (!secret) return { ok: false, error: 'Cloud relay secret is required for this tenant.' };
  const categories = db.prepare('SELECT * FROM menu_categories WHERE restaurant_id = ? AND active = 1 ORDER BY sort_order, id').all(restaurantId);
  const items = db.prepare('SELECT * FROM menu_items WHERE restaurant_id = ? AND is_available = 1 ORDER BY category_id, sort_order, id').all(restaurantId);
  const tables = db.prepare('SELECT id, code, name, zone, capacity, status, active_bill_id, qr_token FROM dining_tables WHERE restaurant_id = ? ORDER BY code').all(restaurantId);
  const promos = db.prepare("SELECT * FROM promos WHERE restaurant_id = ? AND active = 1").all(restaurantId);
  const publicRestaurant = { ...r };
  delete publicRestaurant.cloud_sync_endpoint;
  delete publicRestaurant.cloud_sync_secret;
  const snapshot = { restaurant: publicRestaurant, categories, items, promos, tables };
  const url = `${r.cloud_sync_endpoint}${r.cloud_sync_endpoint.includes('?') ? '&' : '?'}action=sync_snapshot`;
  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-TableFlow-Relay-Secret': secret },
      body: JSON.stringify({ restaurantSlug: r.slug, publicTenantId: r.public_tenant_id, snapshot }),
    });
    if (!res.ok) throw new Error(`Public snapshot sync failed (${res.status})`);
    db.prepare("UPDATE restaurants SET public_menu_synced_at = datetime('now'), public_menu_sync_error = '' WHERE id = ?").run(restaurantId);
    return { ok: true, mode: 'cloud-relay', items: items.length };
  } catch (err) {
    db.prepare("UPDATE restaurants SET public_menu_sync_error = ? WHERE id = ?").run(err.message || 'Public menu sync failed.', restaurantId);
    throw err;
  }
}

export async function pollCloudOrders(restaurantId) {
  const r = db.prepare('SELECT id, slug, plan, public_tenant_id, cloud_sync_endpoint, cloud_sync_secret FROM restaurants WHERE id = ?').get(restaurantId);
  if (!r?.cloud_sync_endpoint) return { accepted: 0, remaining: 0 };
  const secret = String(r.cloud_sync_secret || '').trim();
  if (!secret) return { accepted: 0, remaining: 0, error: 'Cloud relay secret is required for this tenant.' };
  const url = `${r.cloud_sync_endpoint}${r.cloud_sync_endpoint.includes('?') ? '&' : '?'}action=poll_orders&restaurantId=${encodeURIComponent(r.public_tenant_id || r.id)}`;
  const res = await fetch(url, { headers: { 'X-TableFlow-Relay-Secret': secret } });
  if (!res.ok) throw new Error(`Cloud order poll failed (${res.status})`);
  const data = await res.json();
  const accepted = [];
  for (const row of data.orders || []) {
    const requestId = String(row.request_id || '');
    const payload = typeof row.payload_json === 'string' ? JSON.parse(row.payload_json) : row.payload_json;
    if (!requestId || !payload) continue;
    const exists = db.prepare('SELECT id FROM orders WHERE restaurant_id = ? AND client_request_id = ?').get(restaurantId, requestId);
    if (exists) {
      accepted.push(requestId);
      continue;
    }
    const channel = payload.channel === 'dine_in' ? 'dine_in' : payload.channel === 'pickup' ? 'pickup' : 'delivery';
    if (
      (channel === 'dine_in' && !hasPlanFeature(r.plan, 'table_qr')) ||
      ((channel === 'delivery' || channel === 'pickup') && !hasPlanFeature(r.plan, 'delivery'))
    ) {
      continue;
    }
    let table = null;
    let tableSession = null;
    if (channel === 'dine_in') {
      table = db.prepare('SELECT * FROM dining_tables WHERE restaurant_id = ? AND UPPER(code) = UPPER(?)').get(restaurantId, payload.tableCode);
      if (!table) continue;
      tableSession = db.prepare('SELECT * FROM table_sessions WHERE table_id = ? AND session_token = ? AND closed_at IS NULL').get(table.id, payload.tableToken);
      if (!tableSession) {
        const sessionRes = db.prepare(`
          INSERT OR IGNORE INTO table_sessions (restaurant_id, table_id, session_token)
          VALUES (?, ?, ?)
        `).run(restaurantId, table.id, payload.tableToken);
        if (sessionRes.changes === 0) continue;
        tableSession = db.prepare('SELECT * FROM table_sessions WHERE table_id = ? AND session_token = ?').get(table.id, payload.tableToken);
      }
    }
    let billId = table?.active_bill_id || null;
    if (channel === 'dine_in' && !billId) {
      const billRes = db.prepare(`
        INSERT INTO bills (
          restaurant_id, invoice_no, channel, table_id, customer_name, status, payment_token
        ) VALUES (?, ?, 'dine_in', ?, ?, 'open', ?)
      `).run(restaurantId, generateInvoiceNo(restaurantId), table.id, String(payload.customerName || `Table ${table.code} Guest`).trim(), generatePaymentToken());
      billId = Number(billRes.lastInsertRowid);
      db.prepare("UPDATE dining_tables SET active_bill_id=?, status='occupied', seated_at=COALESCE(seated_at, datetime('now')) WHERE id=?").run(billId, table.id);
    }
    if (channel !== 'dine_in') {
      const billRes = db.prepare(`
      INSERT INTO bills (
        restaurant_id, invoice_no, channel, customer_name, customer_phone, customer_address,
        status, delivery_fee, notes, payment_token
      ) VALUES (?, ?, ?, ?, ?, ?, 'open', ?, ?, ?)
    `).run(
      restaurantId,
      generateInvoiceNo(restaurantId),
      channel,
      String(payload.customerName || 'Online Guest').trim(),
      String(payload.customerPhone || '').trim(),
      String(payload.customerAddress || '').trim(),
      channel === 'delivery' ? Number(db.prepare('SELECT delivery_fee FROM restaurants WHERE id = ?').get(restaurantId)?.delivery_fee || 0) : 0,
      String(payload.deliveryInstructions || '').trim(),
      generatePaymentToken()
    );
      billId = Number(billRes.lastInsertRowid);
    }
    const orderNo = generateOrderNo(restaurantId);
    const orderRes = db.prepare(`
      INSERT INTO orders (
        restaurant_id, order_no, bill_id, channel, source, table_id, customer_name, customer_phone,
        customer_address, kitchen_status, delivery_status, notes, client_request_id
      ) VALUES (?, ?, ?, ?, 'online_cloud', ?, ?, ?, ?, 'new', ?, ?, ?)
    `).run(
      restaurantId, orderNo, billId, channel, table?.id || null,
      String(payload.customerName || 'Online Guest').trim(),
      String(payload.customerPhone || '').trim(),
      String(payload.customerAddress || '').trim(),
      channel === 'dine_in' ? null : 'pending',
      String(payload.deliveryInstructions || '').trim(),
      requestId
    );
    const orderId = Number(orderRes.lastInsertRowid);
    const insertItem = db.prepare(`
      INSERT INTO order_items (
        order_id, bill_id, restaurant_id, menu_item_id, name, unit_price, quantity, item_status
      ) VALUES (?, ?, ?, ?, ?, ?, ?, 'pending')
    `);
    for (const line of payload.items || []) {
      const item = db.prepare('SELECT id, name, price FROM menu_items WHERE restaurant_id = ? AND id = ? AND is_available = 1').get(restaurantId, line.menuItemId);
      if (!item) continue;
      insertItem.run(orderId, billId, restaurantId, item.id, item.name, item.price, Math.max(1, Number(line.quantity || 1)));
    }
    recalculateBill(billId);
    emitToRestaurant(restaurantId, 'order_created', { orderId, orderNo, billId, channel, source: 'online_cloud' });
    accepted.push(requestId);
  }
  if (accepted.length) {
    const ackUrl = `${r.cloud_sync_endpoint}${r.cloud_sync_endpoint.includes('?') ? '&' : '?'}action=ack_orders`;
    await fetch(ackUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-TableFlow-Relay-Secret': secret },
      body: JSON.stringify({ requestIds: accepted, restaurantId: r.public_tenant_id || r.id }),
    });
  }
  return { accepted: accepted.length };
}
