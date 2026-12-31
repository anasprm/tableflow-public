import { neon } from '@neondatabase/serverless';
import crypto from 'node:crypto';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'Content-Type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

function send(res, status, body) {
  Object.entries(corsHeaders).forEach(([key, value]) => res.setHeader(key, value));
  return res.status(status).json(body);
}

function slugify(text) {
  return String(text || 'restaurant')
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '') || 'restaurant';
}

export default async function handler(req, res) {
  Object.entries(corsHeaders).forEach(([key, value]) => res.setHeader(key, value));
  if (req.method === 'OPTIONS') return res.status(204).end();
  if (req.method !== 'POST') return send(res, 405, { error: 'Method not allowed' });
  const databaseUrl = String(process.env.NEON_DATABASE_URL || '').trim();
  if (!databaseUrl) return send(res, 503, { error: 'NEON_DATABASE_URL is not configured' });
  const restaurantName = String(req.body?.restaurantName || '').trim();
  const requestedSlug = String(req.body?.slug || '').trim();
  const publicTenantId = String(req.body?.publicTenantId || '').trim();
  const ownerEmail = String(req.body?.ownerEmail || '').trim().toLowerCase();
  if (!restaurantName || !publicTenantId || !ownerEmail) {
    return send(res, 400, { error: 'restaurantName, publicTenantId, and ownerEmail are required' });
  }
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(publicTenantId)) {
    return send(res, 400, { error: 'publicTenantId must be a UUID' });
  }
  const sql = neon(databaseUrl);
  try {
    try {
      await sql.query(`
      CREATE TABLE tableflow_public_tenants (
        tenant_id TEXT PRIMARY KEY,
        slug TEXT NOT NULL UNIQUE,
        restaurant_name TEXT NOT NULL,
        owner_email TEXT NOT NULL,
        relay_secret TEXT NOT NULL,
        backup_secret TEXT NOT NULL,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )
      `);
    } catch (err) {
      if (err?.code !== '42P07') throw err;
    }
    const existing = await sql`
      SELECT tenant_id, slug, relay_secret, backup_secret
      FROM tableflow_public_tenants
      WHERE tenant_id = ${publicTenantId}
      LIMIT 1
    `;
    if (existing[0]) {
      return send(res, 200, {
        publicTenantId,
        slug: existing[0].slug,
        relaySecret: existing[0].relay_secret,
        backupSecret: existing[0].backup_secret,
        publicUrl: 'https://tableflow-public.vercel.app',
      });
    }
    let slug = slugify(requestedSlug || restaurantName);
    let suffix = 0;
    while (suffix < 100) {
      const taken = await sql`SELECT slug FROM tableflow_public_tenants WHERE slug = ${slug} LIMIT 1`;
      if (!taken[0]) break;
      suffix += 1;
      slug = `${slugify(requestedSlug || restaurantName)}-${suffix}`;
    }
    if (suffix >= 100) return send(res, 409, { error: 'Could not create a unique public slug.' });
    const relaySecret = crypto.randomBytes(32).toString('hex');
    const backupSecret = crypto.randomBytes(32).toString('hex');
    await sql`
      INSERT INTO tableflow_public_tenants
        (tenant_id, slug, restaurant_name, owner_email, relay_secret, backup_secret)
      VALUES (${publicTenantId}, ${slug}, ${restaurantName}, ${ownerEmail}, ${relaySecret}, ${backupSecret})
    `;
    return send(res, 201, {
      publicTenantId,
      slug,
      relaySecret,
      backupSecret,
      publicUrl: 'https://tableflow-public.vercel.app',
    });
  } catch (err) {
    return send(res, 500, { error: err.message || 'Provisioning failed' });
  }
}
