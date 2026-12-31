import { neon } from '@neondatabase/serverless';
import crypto from 'node:crypto';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'Content-Type, X-TableFlow-Relay-Secret',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
};

function send(res, status, body) {
  Object.entries(corsHeaders).forEach(([key, value]) => res.setHeader(key, value));
  return res.status(status).json(body);
}

function parsePath(req) {
  const raw = String(req.url || '').replace(/^\/api\/public-storefront/, '').replace(/^\/api\/public/, '');
  return raw.split('?')[0].replace(/^\/+/, '').split('/');
}

function getDatabase() {
  const url = String(process.env.NEON_DATABASE_URL || '').trim();
  if (!url) throw new Error('NEON_DATABASE_URL is not configured');
  return neon(url);
}

async function ensureSchema(sql) {
  await sql`
    CREATE TABLE IF NOT EXISTS tableflow_public_snapshots (
      restaurant_slug TEXT PRIMARY KEY,
      restaurant_id TEXT NOT NULL,
      snapshot_json JSONB NOT NULL,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `;
  await sql`
    CREATE TABLE IF NOT EXISTS tableflow_public_sessions (
      session_token TEXT PRIMARY KEY,
      restaurant_slug TEXT NOT NULL,
      table_code TEXT NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `;
  await sql`
    CREATE TABLE IF NOT EXISTS tableflow_public_orders (
      request_id TEXT PRIMARY KEY,
      restaurant_slug TEXT NOT NULL,
      restaurant_id TEXT NOT NULL,
      order_no TEXT DEFAULT '',
      status TEXT NOT NULL DEFAULT 'received',
      payload_json JSONB NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `;
}

function quote(snapshot, body) {
  const items = Array.isArray(body?.items) ? body.items : [];
  const itemMap = new Map((snapshot.items || []).map((item) => [String(item.id), item]));
  let subtotal = 0;
  for (const line of items) {
    const item = itemMap.get(String(line.menuItemId));
    if (!item || !item.is_available) continue;
    subtotal += Number(item.price || 0) * Math.max(1, Number(line.quantity || 1));
  }
  const taxRate = Number(snapshot.restaurant?.tax_rate || 0);
  const tax = Math.round(subtotal * taxRate) / 100;
  const deliveryFee = body?.channel === 'delivery' ? Number(snapshot.restaurant?.delivery_fee || 0) : 0;
  const raw = subtotal + tax + deliveryFee;
  const total = snapshot.restaurant?.round_off_enabled ? Math.round(raw) : Math.round(raw * 100) / 100;
  return { subtotal: Math.round(subtotal * 100) / 100, tax: Math.round(tax * 100) / 100, deliveryFee, roundOff: Math.round((total - raw) * 100) / 100, total };
}

export default async function handler(req, res) {
  Object.entries(corsHeaders).forEach(([key, value]) => res.setHeader(key, value));
  if (req.method === 'OPTIONS') return res.status(204).end();
  try {
    const sql = getDatabase();
    await ensureSchema(sql);
    const pathParts = parsePath(req);
    const action = String(req.query?.action || '').trim();
    const relaySecret = String(process.env.TABLEFLOW_RELAY_SECRET || '').trim();
    const providedSecret = String(req.headers['x-tableflow-relay-secret'] || '').trim();

    if (req.method === 'POST' && req.body?.entity === 'public_snapshot') {
      if (!relaySecret || providedSecret !== relaySecret) return send(res, 401, { error: 'Invalid relay secret' });
      const payload = req.body.payload || {};
      await sql`
        INSERT INTO tableflow_public_snapshots (restaurant_slug, restaurant_id, snapshot_json)
        VALUES (${String(payload.restaurantSlug || '')}, ${String(payload.restaurantId || '')}, ${JSON.stringify(payload.snapshot || {})})
        ON CONFLICT (restaurant_slug)
        DO UPDATE SET restaurant_id = EXCLUDED.restaurant_id, snapshot_json = EXCLUDED.snapshot_json, updated_at = NOW()
      `;
      return send(res, 200, { ok: true });
    }
    if (req.method === 'POST' && req.body?.entity === 'order_status') {
      if (!relaySecret || providedSecret !== relaySecret) return send(res, 401, { error: 'Invalid relay secret' });
      const payload = req.body.payload || {};
      await sql`
        UPDATE tableflow_public_orders
        SET status = ${String(payload.status || '')}, order_no = ${String(payload.orderNo || '')}, updated_at = NOW()
        WHERE request_id = ${String(payload.requestId || '')}
      `;
      return send(res, 200, { ok: true });
    }

    if (action === 'sync_snapshot') {
      const { restaurantSlug, publicTenantId, snapshot } = req.body || {};
      if (!restaurantSlug || !publicTenantId || !snapshot) return send(res, 400, { error: 'restaurantSlug, publicTenantId, and snapshot are required' });
      const tenantRows = await sql`
        SELECT tenant_id, slug, relay_secret FROM tableflow_public_tenants
        WHERE tenant_id = ${String(publicTenantId)} LIMIT 1
      `;
      if (!tenantRows[0]) return send(res, 404, { error: 'Public tenant not provisioned' });
      if (!providedSecret || providedSecret !== tenantRows[0].relay_secret) return send(res, 401, { error: 'Invalid relay secret' });
      await sql`
        INSERT INTO tableflow_public_snapshots (restaurant_slug, restaurant_id, snapshot_json)
        VALUES (${String(restaurantSlug)}, ${String(publicTenantId)}, ${JSON.stringify(snapshot)})
        ON CONFLICT (restaurant_slug)
        DO UPDATE SET restaurant_id = EXCLUDED.restaurant_id, snapshot_json = EXCLUDED.snapshot_json, updated_at = NOW()
      `;
      return send(res, 200, { ok: true });
    }

    if (action === 'poll_orders') {
      const restaurantId = String(req.query?.restaurantId || '');
      if (!restaurantId) return send(res, 400, { error: 'restaurantId is required' });
      const tenantRows = await sql`
        SELECT tenant_id, relay_secret FROM tableflow_public_tenants WHERE tenant_id = ${restaurantId} LIMIT 1
      `;
      if (!tenantRows[0]) return send(res, 404, { error: 'Public tenant not provisioned' });
      if (!providedSecret || providedSecret !== tenantRows[0].relay_secret) return send(res, 401, { error: 'Invalid relay secret' });
      const rows = await sql`
        SELECT request_id, restaurant_slug, payload_json, created_at
        FROM tableflow_public_orders
        WHERE restaurant_id = ${restaurantId} AND status = 'received'
        ORDER BY created_at ASC
        LIMIT 50
      `;
      return send(res, 200, { orders: rows });
    }

    if (action === 'ack_orders') {
      const requestIds = Array.isArray(req.body?.requestIds) ? req.body.requestIds.map(String) : [];
      const restaurantId = String(req.body?.restaurantId || '');
      if (!requestIds.length) return send(res, 400, { error: 'requestIds are required' });
      const tenantRows = await sql`
        SELECT tenant_id, relay_secret FROM tableflow_public_tenants WHERE tenant_id = ${restaurantId} LIMIT 1
      `;
      if (!tenantRows[0]) return send(res, 404, { error: 'Public tenant not provisioned' });
      if (!providedSecret || providedSecret !== tenantRows[0].relay_secret) return send(res, 401, { error: 'Invalid relay secret' });
      await sql`
        UPDATE tableflow_public_orders
        SET status = 'accepted', updated_at = NOW()
        WHERE request_id = ANY(${requestIds})
      `;
      return send(res, 200, { ok: true });
    }

    if (action === 'sync_order_status') {
      const { requestId, status, orderNo, publicTenantId } = req.body || {};
      if (!requestId || !status) return send(res, 400, { error: 'requestId and status are required' });
      const tenantRows = await sql`
        SELECT tenant_id, relay_secret FROM tableflow_public_tenants WHERE tenant_id = ${String(publicTenantId || '')} LIMIT 1
      `;
      if (!tenantRows[0]) return send(res, 404, { error: 'Public tenant not provisioned' });
      if (!providedSecret || providedSecret !== tenantRows[0].relay_secret) return send(res, 401, { error: 'Invalid relay secret' });
      await sql`
        UPDATE tableflow_public_orders
        SET status = ${String(status)}, order_no = ${String(orderNo || '')}, updated_at = NOW()
        WHERE request_id = ${String(requestId)}
      `;
      return send(res, 200, { ok: true });
    }

    const slug = pathParts[0];
    if (!slug) return send(res, 400, { error: 'Restaurant slug is required' });
    const rows = await sql`
      SELECT snapshot_json FROM tableflow_public_snapshots WHERE restaurant_slug = ${slug} LIMIT 1
    `;
    if (!rows[0]) return send(res, 404, { error: 'Online storefront is not synced' });
    const snapshot = rows[0].snapshot_json;

    if (req.method === 'GET' && pathParts[1] === 'menu') {
      const tableCode = String(req.query?.table || '').trim().toUpperCase();
      const providedToken = String(req.query?.t || '').trim();
      if (!tableCode) return send(res, 200, snapshot);
      const table = (snapshot.tables || []).find((t) => String(t.code).toUpperCase() === tableCode);
      if (!table) return send(res, 404, { error: `Table ${tableCode} not found` });
      let sessionToken = '';
      if (providedToken === table.qr_token) {
        sessionToken = crypto.randomBytes(16).toString('hex');
        await sql`
          INSERT INTO tableflow_public_sessions (session_token, restaurant_slug, table_code)
          VALUES (${sessionToken}, ${slug}, ${table.code})
        `;
      } else {
        const sessionRows = await sql`
          SELECT session_token FROM tableflow_public_sessions
          WHERE session_token = ${providedToken} AND restaurant_slug = ${slug} AND table_code = ${table.code}
          LIMIT 1
        `;
        sessionToken = sessionRows[0]?.session_token || '';
      }
      if (!sessionToken) return send(res, 403, { error: 'Invalid or expired table QR code.' });
      const { qr_token, ...safeTable } = table;
      return send(res, 200, { ...snapshot, table: safeTable, tableSessionToken: sessionToken, activeBill: null });
    }
    if (req.method === 'GET' && pathParts[1] === 'order' && pathParts[2]) {
      const orderRows = await sql`
        SELECT request_id, order_no, status, payload_json, created_at, updated_at
        FROM tableflow_public_orders
        WHERE restaurant_slug = ${slug} AND (request_id = ${pathParts[2]} OR order_no = ${pathParts[2]})
        LIMIT 1
      `;
      if (!orderRows[0]) return send(res, 404, { error: 'Order not found' });
      return send(res, 200, { order: orderRows[0] });
    }
    if (req.method === 'POST' && pathParts[1] === 'quote') {
      return send(res, 200, quote(snapshot, req.body || {}));
    }
    if (req.method === 'POST' && pathParts[1] === 'validate-promo') {
      const code = String(req.body?.promoCode || '').trim().toUpperCase();
      const promo = (snapshot.promos || []).find((p) => p.code === code && p.active);
      return send(res, 200, promo ? { valid: true, promo } : { valid: false, error: 'Promo code is invalid or inactive.' });
    }
    if (req.method === 'POST' && pathParts[1] === 'orders') {
      const body = req.body || {};
      const requestId = String(body.clientRequestId || req.headers['x-request-id'] || '').trim().slice(0, 100);
      if (!requestId) return send(res, 400, { error: 'clientRequestId is required' });
      if (body.channel === 'dine_in') {
        const tableCode = String(body.tableCode || '').trim().toUpperCase();
        const tableToken = String(body.tableToken || '').trim();
        const sessionRows = await sql`
          SELECT session_token FROM tableflow_public_sessions
          WHERE session_token = ${tableToken} AND restaurant_slug = ${slug} AND table_code = ${tableCode}
          LIMIT 1
        `;
        if (!sessionRows[0]) return send(res, 403, { error: 'Invalid or expired table session.' });
      }
      const existing = await sql`SELECT request_id FROM tableflow_public_orders WHERE request_id = ${requestId} LIMIT 1`;
      if (existing[0]) return send(res, 200, { requestId, alreadyReceived: true });
      await sql`
        INSERT INTO tableflow_public_orders (request_id, restaurant_slug, restaurant_id, payload_json)
        VALUES (${requestId}, ${slug}, ${String(snapshot.restaurant.public_tenant_id || snapshot.restaurant.id)}, ${JSON.stringify(body)})
      `;
      return send(res, 201, { requestId, status: 'received', message: 'Order received. The restaurant will confirm it shortly.' });
    }
    return send(res, 404, { error: 'Public storefront route not found' });
  } catch (err) {
    return send(res, 500, { error: err.message || 'Public storefront error' });
  }
}
