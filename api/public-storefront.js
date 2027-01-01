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

function safeEqual(left, right) {
  const leftBuffer = Buffer.from(String(left || ''));
  const rightBuffer = Buffer.from(String(right || ''));
  return leftBuffer.length === rightBuffer.length && crypto.timingSafeEqual(leftBuffer, rightBuffer);
}

async function getTenant(sql, tenantId, providedSecret) {
  if (!tenantId) return { error: { status: 400, message: 'publicTenantId is required' } };
  const rows = await sql`
    SELECT tenant_id, slug, relay_secret
    FROM tableflow_public_tenants
    WHERE tenant_id = ${String(tenantId)}
    LIMIT 1
  `;
  if (!rows[0]) return { error: { status: 404, message: 'Public tenant not provisioned' } };
  if (!providedSecret || !safeEqual(providedSecret, rows[0].relay_secret)) {
    return { error: { status: 401, message: 'Invalid relay secret' } };
  }
  return { tenant: rows[0] };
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

function hasActiveSubscription(snapshot) {
  const expiryValue = String(snapshot?.restaurant?.licence_expires_at || '');
  if (snapshot?.restaurant?.billing_cycle === 'trial' && expiryValue.includes('T')) {
    const expiryTime = Date.parse(expiryValue);
    return Number.isFinite(expiryTime) &&
      new Date(expiryTime).toISOString() === expiryValue &&
      expiryTime > Date.now();
  }

  const expiryDate = expiryValue.slice(0, 10);
  const expiryTime = Date.parse(`${expiryDate}T00:00:00.000Z`);
  if (
    !/^\d{4}-\d{2}-\d{2}$/.test(expiryDate) ||
    !Number.isFinite(expiryTime) ||
    new Date(expiryTime).toISOString().slice(0, 10) !== expiryDate
  ) {
    return false;
  }

  return expiryDate >= new Date().toISOString().slice(0, 10);
}

function canAcceptChannel(snapshot, channel) {
  const plan = String(snapshot?.restaurant?.plan || '').toLowerCase();
  if (channel === 'dine_in') return ['growth', 'pro', 'enterprise'].includes(plan);
  if (channel === 'delivery' || channel === 'pickup') return ['pro', 'enterprise'].includes(plan);
  return false;
}

function safePublicSnapshot(snapshot) {
  const restaurant = { ...(snapshot.restaurant || {}) };
  delete restaurant.billing_cycle;
  delete restaurant.licence_started_at;
  delete restaurant.licence_expires_at;
  return { ...snapshot, restaurant };
}

export async function handlePublicStorefront(req, res, getSql = getDatabase) {
  Object.entries(corsHeaders).forEach(([key, value]) => res.setHeader(key, value));
  if (req.method === 'OPTIONS') return res.status(204).end();
  try {
    const sql = getSql();
    await ensureSchema(sql);
    const pathParts = parsePath(req);
    const action = String(req.query?.action || '').trim();
    const providedSecret = String(req.headers['x-tableflow-relay-secret'] || '').trim();

    if (req.method === 'POST' && req.body?.entity) {
      const payload = req.body.payload || {};
      const { tenant, error } = await getTenant(sql, req.body.publicTenantId, providedSecret);
      if (error) return send(res, error.status, { error: error.message });
      if (req.body.entity === 'public_snapshot') {
        if (
          String(payload.restaurantSlug || '') !== tenant.slug ||
          String(payload.restaurantId || '') !== tenant.tenant_id ||
          String(payload.snapshot?.restaurant?.public_tenant_id || '') !== tenant.tenant_id
        ) {
          return send(res, 403, { error: 'Snapshot does not belong to the authenticated tenant' });
        }
        const saved = await sql`
          INSERT INTO tableflow_public_snapshots (restaurant_slug, restaurant_id, snapshot_json)
          VALUES (${tenant.slug}, ${tenant.tenant_id}, ${JSON.stringify(payload.snapshot)})
          ON CONFLICT (restaurant_slug)
          DO UPDATE SET restaurant_id = EXCLUDED.restaurant_id, snapshot_json = EXCLUDED.snapshot_json, updated_at = NOW()
          WHERE tableflow_public_snapshots.restaurant_id = EXCLUDED.restaurant_id
          RETURNING restaurant_id
        `;
        if (!saved[0]) return send(res, 409, { error: 'Snapshot slug is already bound to another tenant' });
        return send(res, 200, { ok: true });
      }
      if (req.body.entity === 'order_status') {
        await sql`
          UPDATE tableflow_public_orders
          SET status = ${String(payload.status || '')}, order_no = ${String(payload.orderNo || '')}, updated_at = NOW()
          WHERE request_id = ${String(payload.requestId || '')} AND restaurant_id = ${tenant.tenant_id}
        `;
        return send(res, 200, { ok: true });
      }
      return send(res, 400, { error: 'Unsupported sync entity' });
    }

    if (action === 'sync_snapshot') {
      const { restaurantSlug, publicTenantId, snapshot } = req.body || {};
      if (!restaurantSlug || !publicTenantId || !snapshot) return send(res, 400, { error: 'restaurantSlug, publicTenantId, and snapshot are required' });
      const { tenant, error } = await getTenant(sql, publicTenantId, providedSecret);
      if (error) return send(res, error.status, { error: error.message });
      if (
        String(restaurantSlug) !== tenant.slug ||
        String(snapshot?.restaurant?.public_tenant_id || '') !== tenant.tenant_id
      ) {
        return send(res, 403, { error: 'Snapshot does not belong to the authenticated tenant' });
      }
      const saved = await sql`
        INSERT INTO tableflow_public_snapshots (restaurant_slug, restaurant_id, snapshot_json)
        VALUES (${tenant.slug}, ${tenant.tenant_id}, ${JSON.stringify(snapshot)})
        ON CONFLICT (restaurant_slug)
        DO UPDATE SET restaurant_id = EXCLUDED.restaurant_id, snapshot_json = EXCLUDED.snapshot_json, updated_at = NOW()
        WHERE tableflow_public_snapshots.restaurant_id = EXCLUDED.restaurant_id
        RETURNING restaurant_id
      `;
      if (!saved[0]) return send(res, 409, { error: 'Snapshot slug is already bound to another tenant' });
      return send(res, 200, { ok: true });
    }

    if (action === 'poll_orders') {
      const restaurantId = String(req.query?.restaurantId || '');
      if (!restaurantId) return send(res, 400, { error: 'restaurantId is required' });
      const { error } = await getTenant(sql, restaurantId, providedSecret);
      if (error) return send(res, error.status, { error: error.message });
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
      const { error } = await getTenant(sql, restaurantId, providedSecret);
      if (error) return send(res, error.status, { error: error.message });
      await sql`
        UPDATE tableflow_public_orders
        SET status = 'accepted', updated_at = NOW()
        WHERE restaurant_id = ${restaurantId} AND request_id = ANY(${requestIds})
      `;
      return send(res, 200, { ok: true });
    }

    if (action === 'sync_order_status') {
      const { requestId, status, orderNo, publicTenantId } = req.body || {};
      if (!requestId || !status) return send(res, 400, { error: 'requestId and status are required' });
      const { tenant, error } = await getTenant(sql, publicTenantId, providedSecret);
      if (error) return send(res, error.status, { error: error.message });
      await sql`
        UPDATE tableflow_public_orders
        SET status = ${String(status)}, order_no = ${String(orderNo || '')}, updated_at = NOW()
        WHERE request_id = ${String(requestId)} AND restaurant_id = ${tenant.tenant_id}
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
      const publicSnapshot = safePublicSnapshot(snapshot);
      const tableCode = String(req.query?.table || '').trim().toUpperCase();
      const providedToken = String(req.query?.t || '').trim();
      if (!tableCode) return send(res, 200, publicSnapshot);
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
      return send(res, 200, { ...publicSnapshot, table: safeTable, tableSessionToken: sessionToken, activeBill: null });
    }
    if (req.method === 'GET' && pathParts[1] === 'order' && pathParts[2]) {
      const orderRows = await sql`
        SELECT request_id, order_no, status, created_at, updated_at
        FROM tableflow_public_orders
        WHERE restaurant_slug = ${slug} AND request_id = ${pathParts[2]}
        LIMIT 1
      `;
      if (!orderRows[0]) return send(res, 404, { error: 'Order not found' });
      const order = orderRows[0];
      return send(res, 200, {
        order: {
          request_id: order.request_id,
          order_no: order.order_no,
          status: order.status,
          created_at: order.created_at,
          updated_at: order.updated_at,
        },
      });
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
      if (!hasActiveSubscription(snapshot)) {
        return send(res, 402, {
          error: 'Online ordering is unavailable because this restaurant subscription has expired.',
          code: 'SUBSCRIPTION_EXPIRED',
        });
      }
      if (!canAcceptChannel(snapshot, body.channel)) {
        return send(res, 403, {
          error: body.channel === 'dine_in'
            ? 'Table-based QR ordering requires Table Orders, Full Suite, or Enterprise.'
            : 'Online delivery and pickup require Full Suite or Enterprise.',
          code: 'PACKAGE_FEATURE_UNAVAILABLE',
        });
      }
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

export default handlePublicStorefront;
