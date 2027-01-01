import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tableflow-setup-test-'));
process.env.DB_PATH = path.join(tmpDir, 'setup.sqlite');
process.env.BACKUP_DIR = path.join(tmpDir, 'backups');
process.env.JWT_SECRET = 'test-secret-key-for-automated-tests-only-123456';

const { db, initSchema, buildUpiUri } = await import('../server/db.js');
const { verifyPin } = await import('../server/auth.js');
const { default: setupRoutes } = await import('../server/routes/setup.js');
const { default: publicRoutes } = await import('../server/routes/public.js');
const express = (await import('express')).default;

initSchema();

test('first-run setup persists owner configuration and publishes a safe UPI snapshot', async () => {
  const app = express();
  app.use(express.json());
  let publishedSnapshot;
  let provisionRequest;
  app.post('/provision', (req, res) => {
    provisionRequest = req.body;
    res.json({
      publicTenantId: req.body.publicTenantId,
      slug: req.body.slug,
      relaySecret: req.body.relaySecret,
      backupSecret: req.body.backupSecret,
      publicUrl: `http://127.0.0.1:${server.address().port}`,
    });
  });
  app.post('/api/public-storefront', (req, res) => {
    publishedSnapshot = req.body.snapshot;
    res.json({ ok: true });
  });
  app.use('/api/public', publicRoutes);
  app.use('/api/setup', setupRoutes);
  const server = await new Promise((resolve) => {
    const listeningServer = app.listen(0, '127.0.0.1', () => resolve(listeningServer));
  });

  try {
    process.env.TABLEFLOW_PUBLIC_API_URL = `http://127.0.0.1:${server.address().port}/provision`;
    const response = await fetch(`http://127.0.0.1:${server.address().port}/api/setup/initialize`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        restaurantName: 'Owner Configured Cafe',
        address: '14 Market Road',
        phone: '+91 9876543210',
        businessEmail: 'contact@example.com',
        ownerName: 'Cafe Owner',
        email: 'owner@example.com',
        password: 'secure-password',
        pin: '4829',
        gstin: '32ABCDE1234F1Z5',
        gstType: 'regular',
        upiId: 'owner@bank',
        upiName: 'Owner Configured Cafe',
        openTime: '09:30',
        closeTime: '22:00',
        enforceHours: false,
        taxRate: 7.5,
        tableCount: 3,
        provisioningCode: 'a'.repeat(32),
        plan: 'starter',
      }),
    });

    assert.equal(response.status, 201);
    const result = await response.json();
    assert.equal('cloud_sync_secret' in result.restaurant, false);
    assert.equal('cloud_backup_secret' in result.restaurant, false);
    assert.equal('relaySecret' in result.cloudProvision, false);
    assert.equal('backupSecret' in result.cloudProvision, false);
    const restaurant = db.prepare('SELECT * FROM restaurants WHERE id = ?').get(result.restaurant.id);
    const owner = db.prepare('SELECT * FROM users WHERE restaurant_id = ?').get(restaurant.id);
    assert.match(restaurant.cloud_sync_secret, /^[a-f0-9]{64}$/);
    assert.match(restaurant.cloud_backup_secret, /^[a-f0-9]{64}$/);
    assert.notEqual(restaurant.cloud_sync_secret, restaurant.cloud_backup_secret);
    assert.equal(provisionRequest.relaySecret, restaurant.cloud_sync_secret);
    assert.equal(provisionRequest.backupSecret, restaurant.cloud_backup_secret);
    assert.equal(restaurant.business_email, 'contact@example.com');
    assert.equal(restaurant.email, 'owner@example.com');
    assert.equal(restaurant.billing_cycle, 'trial');
    assert.equal(restaurant.plan, 'starter');
    assert.equal(
      Date.parse(restaurant.licence_expires_at) - Date.parse(restaurant.licence_started_at),
      14 * 86400000
    );
    assert.equal(restaurant.gstin, '32ABCDE1234F1Z5');
    assert.equal(restaurant.gst_type, 'regular');
    assert.equal(restaurant.open_time, '09:30');
    assert.equal(restaurant.close_time, '22:00');
    assert.equal(restaurant.enforce_hours, 0);
    assert.equal(Number(restaurant.tax_rate), 7.5);
    assert.equal(db.prepare('SELECT COUNT(*) AS count FROM dining_tables WHERE restaurant_id = ?').get(restaurant.id).count, 3);
    assert.equal(owner.name, 'Cafe Owner');
    assert.equal(verifyPin('4829', owner.pin), true);

    const paymentUri = new URL(buildUpiUri(restaurant, { invoice_no: 'INV-TEST', total_amount: 250, paid_amount: 0 }));
    assert.equal(paymentUri.searchParams.get('pa'), 'owner@bank');
    assert.equal(paymentUri.searchParams.get('pn'), 'Owner Configured Cafe');
    assert.equal(publishedSnapshot.restaurant.upi_id, 'owner@bank');
    assert.equal(publishedSnapshot.restaurant.upi_name, 'Owner Configured Cafe');
    assert.equal(publishedSnapshot.restaurant.business_email, 'contact@example.com');
    assert.equal(publishedSnapshot.restaurant.licence_expires_at, restaurant.licence_expires_at);
    assert.equal('email' in publishedSnapshot.restaurant, false);
    assert.equal('cloud_sync_secret' in publishedSnapshot.restaurant, false);
    const publicMenuResponse = await fetch(`http://127.0.0.1:${server.address().port}/api/public/${restaurant.slug}/menu`);
    const publicMenu = await publicMenuResponse.json();
    assert.equal(publicMenu.restaurant.business_email, 'contact@example.com');
    assert.equal('licence_expires_at' in publicMenu.restaurant, false);

    db.prepare("UPDATE restaurants SET licence_expires_at = '2000-01-01' WHERE id = ?").run(restaurant.id);
    const expiredOrderResponse = await fetch(`http://127.0.0.1:${server.address().port}/api/public/${restaurant.slug}/orders`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ items: [] }),
    });
    assert.equal(expiredOrderResponse.status, 402);
    assert.equal((await expiredOrderResponse.json()).code, 'SUBSCRIPTION_EXPIRED');
  } finally {
    await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
