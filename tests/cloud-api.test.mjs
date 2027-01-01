import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { handleClientProvision } from '../api/client-provision.js';
import { handleProvisionInvite } from '../api/provision-invite.js';
import { handlePublicStorefront } from '../api/public-storefront.js';
import { handleCloudBackup } from '../api/cloud-backup.js';

process.env.NEON_DATABASE_URL = 'postgresql://unit-test.invalid/tableflow';

const tenantA = {
  tenant_id: '11111111-1111-4111-8111-111111111111',
  slug: 'tenant-a',
  relay_secret: 'a'.repeat(64),
  backup_secret: 'b'.repeat(64),
};
const tenantB = {
  tenant_id: '22222222-2222-4222-8222-222222222222',
  slug: 'tenant-b',
  relay_secret: 'c'.repeat(64),
  backup_secret: 'd'.repeat(64),
};

function responseRecorder() {
  return {
    statusCode: 200,
    headers: {},
    body: undefined,
    setHeader(name, value) { this.headers[name] = value; return this; },
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; },
    end() { return this; },
  };
}

function makeTenantSql(tenants = [tenantA, tenantB], orders = [], snapshots = []) {
  const calls = [];
  const sql = async (strings, ...values) => {
    const text = strings.join('?');
    calls.push({ text, values });
    if (text.includes('FROM tableflow_public_tenants')) {
      const tenant = tenants.find((row) => row.tenant_id === String(values[0]));
      return tenant ? [{ ...tenant }] : [];
    }
    if (text.includes('INSERT INTO tableflow_public_snapshots')) {
      return [{ restaurant_id: values[1] }];
    }
    if (text.includes('FROM tableflow_public_snapshots')) {
      const snapshot = snapshots.find((row) => row.slug === String(values[0]));
      return snapshot ? [{ snapshot_json: snapshot.snapshot_json }] : [];
    }
    if (text.includes('FROM tableflow_public_sessions')) {
      return values[0] ? [{ session_token: values[0] }] : [];
    }
    if (text.includes('SELECT request_id, order_no, status, created_at, updated_at')) {
      const [slug, requestId] = values;
      return orders
        .filter((row) => row.restaurant_slug === slug && row.request_id === requestId)
        .map((row) => ({ request_id: row.request_id, order_no: row.order_no, status: row.status, created_at: row.created_at, updated_at: row.updated_at }));
    }
    if (text.includes('UPDATE tableflow_public_orders')) {
      if (text.includes('request_id = ANY')) {
        const [restaurantId, requestIds] = values;
        for (const order of orders) {
          if (order.restaurant_id === restaurantId && requestIds.includes(order.request_id)) order.status = 'accepted';
        }
      } else {
        const [status, orderNo, requestId, restaurantId] = values;
        const order = orders.find((row) => row.request_id === requestId && row.restaurant_id === restaurantId);
        if (order) {
          order.status = status;
          order.order_no = orderNo;
        }
      }
      return [];
    }
    return [];
  };
  sql.calls = calls;
  return sql;
}

function request({ method = 'POST', url = '/api/public-storefront', query = {}, body = {}, secret = '' } = {}) {
  return {
    method,
    url,
    query,
    body,
    headers: { 'x-tableflow-relay-secret': secret },
  };
}

test('order status updates cannot mutate another tenant order with a shared request ID', async () => {
  const foreignOrder = { request_id: 'shared-request-id', restaurant_id: tenantB.tenant_id, status: 'received', order_no: '' };
  const sql = makeTenantSql(undefined, [foreignOrder]);
  const res = responseRecorder();

  await handlePublicStorefront(request({
    query: { action: 'sync_order_status' },
    body: {
      publicTenantId: tenantA.tenant_id,
      requestId: 'shared-request-id',
      status: 'delivered',
      orderNo: 'ORD-1',
    },
    secret: tenantA.relay_secret,
  }), res, () => sql);

  assert.equal(res.statusCode, 200);
  assert.equal(foreignOrder.status, 'received');
  const update = sql.calls.find((call) => call.text.includes('UPDATE tableflow_public_orders'));
  assert.match(update.text, /WHERE request_id = \? AND restaurant_id = \?/);
});

test('order acknowledgements are restricted to the authenticated tenant', async () => {
  const foreignOrder = { request_id: 'foreign-request', restaurant_id: tenantB.tenant_id, status: 'received', order_no: '' };
  const sql = makeTenantSql(undefined, [foreignOrder]);
  const res = responseRecorder();

  await handlePublicStorefront(request({
    query: { action: 'ack_orders' },
    body: { restaurantId: tenantA.tenant_id, requestIds: ['foreign-request'] },
    secret: tenantA.relay_secret,
  }), res, () => sql);

  assert.equal(res.statusCode, 200);
  assert.equal(foreignOrder.status, 'received');
  const update = sql.calls.find((call) => call.text.includes('UPDATE tableflow_public_orders'));
  assert.match(update.text, /WHERE restaurant_id = \? AND request_id = ANY/);
});

test('a tenant cannot publish a snapshot under another tenant slug', async () => {
  const sql = makeTenantSql();
  const res = responseRecorder();

  await handlePublicStorefront(request({
    query: { action: 'sync_snapshot' },
    body: {
      publicTenantId: tenantA.tenant_id,
      restaurantSlug: tenantB.slug,
      snapshot: { restaurant: { public_tenant_id: tenantB.tenant_id } },
    },
    secret: tenantA.relay_secret,
  }), res, () => sql);

  assert.equal(res.statusCode, 403);
  assert.equal(sql.calls.some((call) => call.text.includes('INSERT INTO tableflow_public_snapshots')), false);
});

test('a tenant can publish its snapshot only under its provisioned slug and ID', async () => {
  const sql = makeTenantSql();
  const res = responseRecorder();

  await handlePublicStorefront(request({
    query: { action: 'sync_snapshot' },
    body: {
      publicTenantId: tenantA.tenant_id,
      restaurantSlug: tenantA.slug,
      snapshot: { restaurant: { public_tenant_id: tenantA.tenant_id } },
    },
    secret: tenantA.relay_secret,
  }), res, () => sql);

  assert.equal(res.statusCode, 200);
  assert.equal(sql.calls.some((call) => call.text.includes('WHERE tableflow_public_snapshots.restaurant_id = EXCLUDED.restaurant_id')), true);
});

test('public menu responses do not disclose subscription dates', async () => {
  const sql = makeTenantSql(undefined, [], [{
    slug: tenantA.slug,
    snapshot_json: {
      restaurant: {
        public_tenant_id: tenantA.tenant_id,
        billing_cycle: 'trial',
        licence_started_at: '2027-01-01',
        licence_expires_at: '2027-01-08',
      },
      items: [],
    },
  }]);
  const res = responseRecorder();

  await handlePublicStorefront(request({
    method: 'GET',
    url: `/api/public-storefront/${tenantA.slug}/menu`,
  }), res, () => sql);

  assert.equal(res.statusCode, 200);
  assert.equal('licence_expires_at' in res.body.restaurant, false);
  assert.equal('licence_started_at' in res.body.restaurant, false);
  assert.equal('billing_cycle' in res.body.restaurant, false);
});

test('expired public storefront snapshots cannot accept new orders', async () => {
  const snapshot = {
    restaurant: { public_tenant_id: tenantA.tenant_id, licence_expires_at: '2000-01-01' },
    items: [],
  };
  const sql = makeTenantSql(undefined, [], [{ slug: tenantA.slug, snapshot_json: snapshot }]);
  const res = responseRecorder();

  await handlePublicStorefront(request({
    url: `/api/public-storefront/${tenantA.slug}/orders`,
    body: { clientRequestId: 'expired-order', channel: 'delivery' },
  }), res, () => sql);

  assert.equal(res.statusCode, 402);
  assert.equal(res.body.code, 'SUBSCRIPTION_EXPIRED');
  assert.equal(sql.calls.some((call) => call.text.includes('INSERT INTO tableflow_public_orders')), false);
});

test('cloud order status lookup requires the opaque request ID and never returns payload JSON', async () => {
  const order = {
    request_id: 'opaque-tracking-token',
    restaurant_slug: tenantA.slug,
    order_no: 'KOT-101',
    status: 'received',
    payload_json: JSON.stringify({ customerName: 'Private Guest', customerPhone: '9876543210', customerAddress: 'Private Address' }),
    created_at: '2027-01-01T00:00:00Z',
    updated_at: '2027-01-01T00:00:00Z',
  };
  const snapshot = {
    restaurant: {
      public_tenant_id: tenantA.tenant_id,
      plan: 'pro',
      billing_cycle: 'annual',
      licence_expires_at: '2999-12-31',
    },
    items: [],
  };
  const sql = makeTenantSql(undefined, [order], [{ slug: tenantA.slug, snapshot_json: snapshot }]);
  const res = responseRecorder();

  await handlePublicStorefront(request({
    method: 'GET',
    url: `/api/public-storefront/${tenantA.slug}/order/opaque-tracking-token`,
  }), res, () => sql);

  assert.equal(res.statusCode, 200);
  assert.equal(res.body.order.request_id, 'opaque-tracking-token');
  assert.equal('payload_json' in res.body.order, false);
  assert.equal(JSON.stringify(res.body).includes('Private Guest'), false);

  const orderNoResponse = responseRecorder();
  await handlePublicStorefront(request({
    method: 'GET',
    url: `/api/public-storefront/${tenantA.slug}/order/KOT-101`,
  }), orderNoResponse, () => sql);
  assert.equal(orderNoResponse.statusCode, 404);
});

test('cloud order creation enforces package channel capabilities', async () => {
  const snapshotFor = (plan) => ({
    restaurant: {
      public_tenant_id: tenantA.tenant_id,
      plan,
      billing_cycle: 'annual',
      licence_expires_at: '2999-12-31',
    },
    items: [],
  });
  const postOrder = async (plan, channel) => {
    const sql = makeTenantSql(undefined, [], [{ slug: tenantA.slug, snapshot_json: snapshotFor(plan) }]);
    const res = responseRecorder();
    await handlePublicStorefront(request({
      url: `/api/public-storefront/${tenantA.slug}/orders`,
      body: {
        clientRequestId: `${plan}-${channel}`,
        channel,
        ...(channel === 'dine_in' ? { tableCode: 'T-01', tableToken: 'valid-table-session' } : {}),
      },
    }), res, () => sql);
    return res;
  };

  assert.equal((await postOrder('starter', 'delivery')).statusCode, 403);
  assert.equal((await postOrder('growth', 'delivery')).statusCode, 403);
  assert.equal((await postOrder('pro', 'delivery')).statusCode, 201);
  assert.equal((await postOrder('starter', 'dine_in')).statusCode, 403);
  assert.equal((await postOrder('growth', 'dine_in')).statusCode, 201);
  assert.equal((await postOrder('enterprise', 'dine_in')).statusCode, 201);
});

test('cloud backup requires the matching tenant secret and scopes stored data by tenant', async () => {
  const stored = [];
  const sql = async (strings, ...values) => {
    const text = strings.join('?');
    if (text.includes('FROM tableflow_public_tenants')) {
      const tenant = [tenantA, tenantB].find((row) => row.tenant_id === values[0]);
      return tenant ? [{ tenant_id: tenant.tenant_id, backup_secret: tenant.backup_secret }] : [];
    }
    if (text.includes('INSERT INTO tableflow_cloud_backups')) {
      stored.push({ restaurant_id: values[0], filename: values[1], chunk_index: values[2], data: values[4] });
      return [];
    }
    if (text.includes('FROM tableflow_cloud_backups')) {
      return stored
        .filter((row) => row.restaurant_id === values[0] && row.filename === values[1] && row.chunk_index === values[2])
        .map((row) => ({ data_base64: row.data, chunk_count: 1 }));
    }
    return [];
  };
  const getSql = () => sql;
  const wrongSecretResponse = responseRecorder();

  await handleCloudBackup({
    method: 'POST',
    headers: { 'x-tableflow-backup-secret': tenantB.backup_secret },
    body: {
      restaurantId: tenantA.tenant_id,
      filename: 'backup.sqlite',
      chunkIndex: 0,
      chunkCount: 1,
      data: 'YWJj',
    },
  }, wrongSecretResponse, getSql);

  assert.equal(wrongSecretResponse.statusCode, 401);
  assert.equal(stored.length, 0);

  const uploadResponse = responseRecorder();
  await handleCloudBackup({
    method: 'POST',
    headers: { 'x-tableflow-backup-secret': tenantA.backup_secret },
    body: {
      restaurantId: tenantA.tenant_id,
      filename: 'backup.sqlite',
      chunkIndex: 0,
      chunkCount: 1,
      data: 'YWJj',
    },
  }, uploadResponse, getSql);

  assert.equal(uploadResponse.statusCode, 200);
  assert.equal(stored[0].restaurant_id, tenantA.tenant_id);

  const otherTenantResponse = responseRecorder();
  await handleCloudBackup({
    method: 'GET',
    query: { restaurantId: tenantB.tenant_id, filename: 'backup.sqlite', chunkIndex: '0' },
    headers: { 'x-tableflow-backup-secret': tenantB.backup_secret },
  }, otherTenantResponse, getSql);
  assert.equal(otherTenantResponse.statusCode, 404);
});

test('new tenant provisioning requires a one-time code, and retries require proof of both tenant secrets', async () => {
  const tenants = [];
  const inviteHashes = new Set([crypto.createHash('sha256').update('A'.repeat(32)).digest('hex')]);
  const sql = async (strings, ...values) => {
    const text = strings.join('?');
    if (text.includes('SELECT tenant_id, slug, relay_secret, backup_secret')) {
      const existing = tenants.find((row) => row.tenant_id === values[0]);
      return existing ? [{ ...existing }] : [];
    }
    if (text.includes('SELECT slug FROM tableflow_public_tenants')) {
      return tenants.some((row) => row.slug === values[0]) ? [{ slug: values[0] }] : [];
    }
    if (text.includes('WITH claimed_invite')) {
      const [usedByTenantId, codeHash, tenant_id, slug, restaurant_name, owner_email, relay_secret, backup_secret] = values;
      if (!inviteHashes.has(codeHash)) return [];
      inviteHashes.delete(codeHash);
      tenants.push({ tenant_id, slug, restaurant_name, owner_email, relay_secret, backup_secret });
      assert.equal(usedByTenantId, tenant_id);
      return [{ tenant_id, slug }];
    }
    return [];
  };
  const dependencies = {
    getDatabase: () => sql,
    checkRateLimit: async () => true,
  };
  const baseRequest = {
    method: 'POST',
    headers: { 'x-real-ip': '192.0.2.10' },
    body: {
      restaurantName: 'Tenant A',
      slug: 'tenant-a',
      publicTenantId: '33333333-3333-4333-8333-333333333333',
      ownerEmail: 'owner@example.test',
      relaySecret: 'e'.repeat(64),
      backupSecret: 'f'.repeat(64),
    },
  };
  const blockedResponse = responseRecorder();
  await handleClientProvision({ ...baseRequest, headers: { ...baseRequest.headers, 'x-tableflow-provisioning-code': 'B'.repeat(32) } }, blockedResponse, dependencies);
  assert.equal(blockedResponse.statusCode, 403);
  assert.equal(tenants.length, 0);

  const limitedResponse = responseRecorder();
  await handleClientProvision({ ...baseRequest, headers: { ...baseRequest.headers, 'x-tableflow-provisioning-code': 'A'.repeat(32) } }, limitedResponse, {
    ...dependencies,
    checkRateLimit: async () => false,
  });
  assert.equal(limitedResponse.statusCode, 429);

  const createdResponse = responseRecorder();
  await handleClientProvision({
    ...baseRequest,
    headers: { ...baseRequest.headers, 'x-tableflow-provisioning-code': 'A'.repeat(32) },
  }, createdResponse, dependencies);
  assert.equal(createdResponse.statusCode, 201);
  assert.equal(tenants.length, 1);

  const successfulRetry = responseRecorder();
  await handleClientProvision(baseRequest, successfulRetry, dependencies);
  assert.equal(successfulRetry.statusCode, 200);
  assert.equal(successfulRetry.body.relaySecret, baseRequest.body.relaySecret);

  const unauthorizedRetry = responseRecorder();
  await handleClientProvision({
    ...baseRequest,
    body: { ...baseRequest.body, relaySecret: '1'.repeat(64) },
  }, unauthorizedRetry, dependencies);
  assert.equal(unauthorizedRetry.statusCode, 401);
  assert.equal(unauthorizedRetry.body.relaySecret, undefined);

  const reusedCodeRequest = {
    ...baseRequest,
    body: { ...baseRequest.body, publicTenantId: '44444444-4444-4444-8444-444444444444' },
    headers: { ...baseRequest.headers, 'x-tableflow-provisioning-code': 'A'.repeat(32) },
  };
  const reusedCodeResponse = responseRecorder();
  await handleClientProvision(reusedCodeRequest, reusedCodeResponse, dependencies);
  assert.equal(reusedCodeResponse.statusCode, 403);
  assert.equal(tenants.length, 1);
});

test('provisioning invite codes are issued only with the platform admin key and only their hash is stored', async () => {
  const adminKey = 'test-provision-admin-key'.padEnd(32, '!');
  process.env.TABLEFLOW_PLATFORM_ADMIN_KEY = adminKey;
  let insertedHash = '';
  let databaseCalls = 0;
  const sql = async (strings, ...values) => {
    const text = strings.join('?');
    databaseCalls += 1;
    if (text.includes('SELECT COUNT(*)')) return [{ count: 0 }];
    if (text.includes('INSERT INTO tableflow_provision_invites')) {
      insertedHash = values[0];
      return [{ expires_at: '2027-01-02T00:00:00Z' }];
    }
    return [];
  };
  const dependencies = { getDatabase: () => sql };
  const unauthorizedResponse = responseRecorder();
  await handleProvisionInvite({ method: 'POST', headers: {} }, unauthorizedResponse, dependencies);
  assert.equal(unauthorizedResponse.statusCode, 401);
  assert.equal(databaseCalls, 0);

  const response = responseRecorder();
  await handleProvisionInvite({
    method: 'POST',
    headers: { 'x-platform-admin-key': adminKey },
  }, response, dependencies);
  assert.equal(response.statusCode, 201);
  assert.equal(response.headers['Cache-Control'], 'no-store');
  assert.equal(response.body.code.length, 32);
  assert.equal(response.body.expiresAt, '2027-01-02T00:00:00Z');
  assert.equal(insertedHash, crypto.createHash('sha256').update(response.body.code).digest('hex'));
});
