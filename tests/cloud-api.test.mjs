import test from 'node:test';
import assert from 'node:assert/strict';
import { handleClientProvision } from '../api/client-provision.js';
import { handlePublicStorefront } from '../api/public-storefront.js';
import { handleCloudBackup } from '../api/cloud-backup.js';

process.env.NEON_DATABASE_URL = 'postgresql://unit-test.invalid/tableflow';
process.env.TURNSTILE_SECRET_KEY = 'unit-test-turnstile-secret';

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

function makeTenantSql(tenants = [tenantA, tenantB], orders = []) {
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

test('new tenant provisioning requires Turnstile, and retries require proof of both tenant secrets', async () => {
  const tenants = [];
  let turnstileCalls = 0;
  const sql = async (strings, ...values) => {
    const text = strings.join('?');
    if (text.includes('SELECT tenant_id, slug, relay_secret, backup_secret')) {
      const existing = tenants.find((row) => row.tenant_id === values[0]);
      return existing ? [{ ...existing }] : [];
    }
    if (text.includes('SELECT slug FROM tableflow_public_tenants')) {
      return tenants.some((row) => row.slug === values[0]) ? [{ slug: values[0] }] : [];
    }
    if (text.includes('INSERT INTO tableflow_public_tenants')) {
      const [tenant_id, slug, restaurant_name, owner_email, relay_secret, backup_secret] = values;
      tenants.push({ tenant_id, slug, restaurant_name, owner_email, relay_secret, backup_secret });
    }
    return [];
  };
  const dependencies = {
    getDatabase: () => sql,
    checkRateLimit: async () => true,
    verifyTurnstile: async (token) => {
      turnstileCalls += 1;
      return token === 'verified-token';
    },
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
  await handleClientProvision({ ...baseRequest, body: { ...baseRequest.body, turnstileToken: 'invalid' } }, blockedResponse, dependencies);
  assert.equal(blockedResponse.statusCode, 403);
  assert.equal(tenants.length, 0);

  let verifyAfterRateLimit = false;
  const limitedResponse = responseRecorder();
  await handleClientProvision({ ...baseRequest, body: { ...baseRequest.body, turnstileToken: 'verified-token' } }, limitedResponse, {
    ...dependencies,
    checkRateLimit: async () => false,
    verifyTurnstile: async () => { verifyAfterRateLimit = true; return true; },
  });
  assert.equal(limitedResponse.statusCode, 429);
  assert.equal(verifyAfterRateLimit, false);

  const createdResponse = responseRecorder();
  await handleClientProvision({ ...baseRequest, body: { ...baseRequest.body, turnstileToken: 'verified-token' } }, createdResponse, dependencies);
  assert.equal(createdResponse.statusCode, 201);
  assert.equal(tenants.length, 1);
  assert.equal(turnstileCalls, 2);

  const successfulRetry = responseRecorder();
  await handleClientProvision({ ...baseRequest, body: { ...baseRequest.body, turnstileToken: '' } }, successfulRetry, dependencies);
  assert.equal(successfulRetry.statusCode, 200);
  assert.equal(successfulRetry.body.relaySecret, baseRequest.body.relaySecret);
  assert.equal(turnstileCalls, 2);

  const unauthorizedRetry = responseRecorder();
  await handleClientProvision({
    ...baseRequest,
    body: { ...baseRequest.body, relaySecret: '1'.repeat(64), turnstileToken: '' },
  }, unauthorizedRetry, dependencies);
  assert.equal(unauthorizedRetry.statusCode, 401);
  assert.equal(unauthorizedRetry.body.relaySecret, undefined);
  assert.equal(turnstileCalls, 2);
});
