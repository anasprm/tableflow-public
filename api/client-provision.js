import { neon } from '@neondatabase/serverless';
import crypto from 'node:crypto';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'Content-Type, X-TableFlow-Provisioning-Code',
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

function safeEqual(left, right) {
  const leftBuffer = Buffer.from(String(left || ''));
  const rightBuffer = Buffer.from(String(right || ''));
  return leftBuffer.length === rightBuffer.length && crypto.timingSafeEqual(leftBuffer, rightBuffer);
}

function getClientIp(req) {
  const realIp = String(req.headers['x-real-ip'] || '').trim();
  if (realIp) return realIp;
  const forwarded = String(req.headers['x-forwarded-for'] || '').split(',').map((part) => part.trim()).filter(Boolean);
  return forwarded.at(-1) || String(req.socket?.remoteAddress || 'unknown');
}

async function checkProvisionRateLimit(sql, req) {
  const hmacKey = String(process.env.NEON_DATABASE_URL || 'tableflow-rate-limit');
  const ipHash = crypto.createHmac('sha256', hmacKey).update(getClientIp(req)).digest('hex');
  await sql`
    CREATE TABLE IF NOT EXISTS tableflow_provision_rate_limits (
      ip_hash TEXT PRIMARY KEY,
      window_started_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      request_count INTEGER NOT NULL DEFAULT 0
    )
  `;
  const rows = await sql`
    INSERT INTO tableflow_provision_rate_limits (ip_hash, window_started_at, request_count)
    VALUES (${ipHash}, NOW(), 1)
    ON CONFLICT (ip_hash) DO UPDATE SET
      request_count = CASE
        WHEN tableflow_provision_rate_limits.window_started_at < NOW() - INTERVAL '1 hour' THEN 1
        ELSE tableflow_provision_rate_limits.request_count + 1
      END,
      window_started_at = CASE
        WHEN tableflow_provision_rate_limits.window_started_at < NOW() - INTERVAL '1 hour' THEN NOW()
        ELSE tableflow_provision_rate_limits.window_started_at
      END
    RETURNING request_count
  `;
  await sql`DELETE FROM tableflow_provision_rate_limits WHERE window_started_at < NOW() - INTERVAL '30 days'`;
  return Number(rows[0]?.request_count || 0) <= 10;
}

export async function handleClientProvision(req, res, dependencies = {}) {
  Object.entries(corsHeaders).forEach(([key, value]) => res.setHeader(key, value));
  if (req.method === 'OPTIONS') return res.status(204).end();
  if (req.method !== 'POST') return send(res, 405, { error: 'Method not allowed' });
  const databaseUrl = String(process.env.NEON_DATABASE_URL || '').trim();
  if (!databaseUrl) return send(res, 503, { error: 'NEON_DATABASE_URL is not configured' });

  const restaurantName = String(req.body?.restaurantName || '').trim();
  const requestedSlug = String(req.body?.slug || '').trim();
  const publicTenantId = String(req.body?.publicTenantId || '').trim();
  const ownerEmail = String(req.body?.ownerEmail || '').trim().toLowerCase();
  const relaySecret = String(req.body?.relaySecret || '').trim();
  const backupSecret = String(req.body?.backupSecret || '').trim();
  if (!restaurantName || !publicTenantId || !ownerEmail) {
    return send(res, 400, { error: 'restaurantName, publicTenantId, and ownerEmail are required' });
  }
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(publicTenantId)) {
    return send(res, 400, { error: 'publicTenantId must be a UUID' });
  }
  if (!/^[0-9a-f]{64}$/i.test(relaySecret) || !/^[0-9a-f]{64}$/i.test(backupSecret)) {
    return send(res, 400, { error: 'relaySecret and backupSecret must each be 32-byte hexadecimal secrets' });
  }

  try {
    const sql = (dependencies.getDatabase || neon)(databaseUrl);
    await sql`
      CREATE TABLE IF NOT EXISTS tableflow_public_tenants (
        tenant_id TEXT PRIMARY KEY,
        slug TEXT NOT NULL UNIQUE,
        restaurant_name TEXT NOT NULL,
        owner_email TEXT NOT NULL,
        relay_secret TEXT NOT NULL,
        backup_secret TEXT NOT NULL,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )
    `;
    await sql`
      CREATE TABLE IF NOT EXISTS tableflow_provision_invites (
        code_hash TEXT PRIMARY KEY,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        expires_at TIMESTAMPTZ NOT NULL,
        used_at TIMESTAMPTZ,
        used_by_tenant_id TEXT
      )
    `;
    if (!await (dependencies.checkRateLimit || checkProvisionRateLimit)(sql, req)) {
      return send(res, 429, { error: 'Too many setup attempts. Please try again in one hour.' });
    }
    const existing = await sql`
      SELECT tenant_id, slug, relay_secret, backup_secret
      FROM tableflow_public_tenants
      WHERE tenant_id = ${publicTenantId}
      LIMIT 1
    `;
    if (existing[0]) {
      if (!safeEqual(existing[0].relay_secret, relaySecret) || !safeEqual(existing[0].backup_secret, backupSecret)) {
        return send(res, 401, { error: 'Provisioning credentials do not match this tenant' });
      }
      return send(res, 200, {
        publicTenantId,
        slug: existing[0].slug,
        relaySecret,
        backupSecret,
        publicUrl: String(process.env.PUBLIC_APP_URL || 'https://tableflow-public.vercel.app').replace(/\/+$/, ''),
      });
    }

    const provisioningCode = String(req.headers['x-tableflow-provisioning-code'] || '').trim();
    if (!/^[A-Za-z0-9_-]{32}$/.test(provisioningCode)) {
      return send(res, 403, { error: 'Enter a valid one-time online setup code.' });
    }
    const codeHash = crypto.createHash('sha256').update(provisioningCode).digest('hex');

    let slug = slugify(requestedSlug || restaurantName);
    let suffix = 0;
    while (suffix < 100) {
      const taken = await sql`SELECT slug FROM tableflow_public_tenants WHERE slug = ${slug} LIMIT 1`;
      if (!taken[0]) break;
      suffix += 1;
      slug = `${slugify(requestedSlug || restaurantName)}-${suffix}`;
    }
    if (suffix >= 100) return send(res, 409, { error: 'Could not create a unique public slug.' });

    const created = await sql`
      WITH claimed_invite AS (
        UPDATE tableflow_provision_invites
        SET used_at = NOW(), used_by_tenant_id = ${publicTenantId}
        WHERE code_hash = ${codeHash}
          AND used_at IS NULL
          AND expires_at > NOW()
        RETURNING code_hash
      )
      INSERT INTO tableflow_public_tenants
        (tenant_id, slug, restaurant_name, owner_email, relay_secret, backup_secret)
      SELECT ${publicTenantId}, ${slug}, ${restaurantName}, ${ownerEmail}, ${relaySecret}, ${backupSecret}
      FROM claimed_invite
      RETURNING tenant_id, slug
    `;
    if (!created[0]) return send(res, 403, { error: 'Online setup code is invalid, expired, or already used.' });
    return send(res, 201, {
      publicTenantId,
      slug: created[0].slug,
      relaySecret,
      backupSecret,
      publicUrl: String(process.env.PUBLIC_APP_URL || 'https://tableflow-public.vercel.app').replace(/\/+$/, ''),
    });
  } catch (err) {
    return send(res, 500, { error: err.message || 'Provisioning failed' });
  }
}

export default handleClientProvision;
