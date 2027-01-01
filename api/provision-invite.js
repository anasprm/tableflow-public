import { neon } from '@neondatabase/serverless';
import crypto from 'node:crypto';

function send(res, status, body) {
  res.setHeader('Cache-Control', 'no-store');
  return res.status(status).json(body);
}

function safeEqual(left, right) {
  const leftBuffer = Buffer.from(String(left || ''));
  const rightBuffer = Buffer.from(String(right || ''));
  return leftBuffer.length === rightBuffer.length && crypto.timingSafeEqual(leftBuffer, rightBuffer);
}

export async function handleProvisionInvite(req, res, dependencies = {}) {
  if (req.method !== 'POST') return send(res, 405, { error: 'Method not allowed' });

  const adminKey = String(process.env.TABLEFLOW_PLATFORM_ADMIN_KEY || '').trim();
  if (adminKey.length < 32) {
    return send(res, 503, { error: 'Provisioning code issuance is not configured.' });
  }
  if (!safeEqual(req.headers['x-platform-admin-key'], adminKey)) {
    return send(res, 401, { error: 'Invalid provisioning admin key.' });
  }

  const databaseUrl = String(process.env.NEON_DATABASE_URL || '').trim();
  if (!databaseUrl) return send(res, 503, { error: 'NEON_DATABASE_URL is not configured.' });

  try {
    const sql = (dependencies.getDatabase || neon)(databaseUrl);
    await sql`
      CREATE TABLE IF NOT EXISTS tableflow_provision_invites (
        code_hash TEXT PRIMARY KEY,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        expires_at TIMESTAMPTZ NOT NULL,
        used_at TIMESTAMPTZ,
        used_by_tenant_id TEXT
      )
    `;
    const activeCodes = await sql`
      SELECT COUNT(*)::INTEGER AS count
      FROM tableflow_provision_invites
      WHERE used_at IS NULL AND expires_at > NOW()
    `;
    if (Number(activeCodes[0]?.count || 0) >= 5) {
      return send(res, 429, { error: 'Too many active setup codes. Wait for one to expire or be used.' });
    }

    const code = crypto.randomBytes(24).toString('base64url');
    const codeHash = crypto.createHash('sha256').update(code).digest('hex');
    const inserted = await sql`
      INSERT INTO tableflow_provision_invites (code_hash, expires_at)
      VALUES (${codeHash}, NOW() + INTERVAL '24 hours')
      RETURNING expires_at
    `;
    return send(res, 201, {
      code,
      expiresAt: inserted[0]?.expires_at,
    });
  } catch {
    return send(res, 500, { error: 'Could not create an online setup code.' });
  }
}

export default handleProvisionInvite;
