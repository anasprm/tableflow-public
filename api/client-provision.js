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

async function verifyTurnstile(token, remoteIp) {
  const secret = String(process.env.TURNSTILE_SECRET_KEY || '').trim();
  if (!secret) throw new Error('TURNSTILE_SECRET_KEY is not configured');
  if (!token) return false;

  const body = new URLSearchParams({ secret, response: token });
  if (remoteIp && remoteIp !== 'unknown') body.set('remoteip', remoteIp);
  const response = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body,
    signal: AbortSignal.timeout(10000),
  });
  if (!response.ok) throw new Error(`Turnstile verification failed (${response.status})`);
  const result = await response.json();
  if (!result.success || result.action !== 'tableflow-provision') return false;

  const allowedHostnames = String(process.env.TURNSTILE_ALLOWED_HOSTNAMES || 'localhost,127.0.0.1,tableflow-public.vercel.app')
    .split(',')
    .map((hostname) => hostname.trim().toLowerCase())
    .filter(Boolean);
  return allowedHostnames.includes(String(result.hostname || '').toLowerCase());
}

async function checkProvisionRateLimit(sql, req) {
  const hmacKey = String(process.env.TURNSTILE_SECRET_KEY || process.env.NEON_DATABASE_URL || 'tableflow-rate-limit');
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

    if (!String(process.env.TURNSTILE_SECRET_KEY || '').trim()) {
      return send(res, 503, { error: 'Online tenant setup is unavailable until Turnstile is configured.' });
    }
    let humanVerified;
    try {
      humanVerified = await (dependencies.verifyTurnstile || verifyTurnstile)(
        String(req.body?.turnstileToken || '').trim(),
        getClientIp(req)
      );
    } catch (err) {
      return send(res, 503, { error: err.message || 'Turnstile verification is unavailable.' });
    }
    if (!humanVerified) return send(res, 403, { error: 'Complete the anti-abuse check and try again.' });

    let slug = slugify(requestedSlug || restaurantName);
    let suffix = 0;
    while (suffix < 100) {
      const taken = await sql`SELECT slug FROM tableflow_public_tenants WHERE slug = ${slug} LIMIT 1`;
      if (!taken[0]) break;
      suffix += 1;
      slug = `${slugify(requestedSlug || restaurantName)}-${suffix}`;
    }
    if (suffix >= 100) return send(res, 409, { error: 'Could not create a unique public slug.' });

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
      publicUrl: String(process.env.PUBLIC_APP_URL || 'https://tableflow-public.vercel.app').replace(/\/+$/, ''),
    });
  } catch (err) {
    return send(res, 500, { error: err.message || 'Provisioning failed' });
  }
}

export default handleClientProvision;
