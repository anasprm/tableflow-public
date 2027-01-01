import { neon } from '@neondatabase/serverless';
import crypto from 'node:crypto';

function safeEqual(left, right) {
  const leftBuffer = Buffer.from(String(left || ''));
  const rightBuffer = Buffer.from(String(right || ''));
  return leftBuffer.length === rightBuffer.length && crypto.timingSafeEqual(leftBuffer, rightBuffer);
}

function respond(res, status, body) {
  return res.status(status).json(body);
}

export async function handleCloudBackup(req, res, getSql = (url) => neon(url)) {
  if (!['GET', 'POST'].includes(req.method)) {
    res.setHeader('Allow', 'GET, POST');
    return respond(res, 405, { error: 'Method not allowed' });
  }
  const databaseUrl = String(process.env.NEON_DATABASE_URL || '').trim();
  if (!databaseUrl) return respond(res, 503, { error: 'NEON_DATABASE_URL is not configured' });

  const body = req.body || {};
  const restaurantId = String(req.method === 'GET' ? req.query?.restaurantId : body.restaurantId || '').trim();
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(restaurantId)) {
    return respond(res, 400, { error: 'A valid provisioned restaurantId is required' });
  }

  try {
    const sql = getSql(databaseUrl);
    const tenants = await sql`
      SELECT tenant_id, backup_secret
      FROM tableflow_public_tenants
      WHERE tenant_id = ${restaurantId}
      LIMIT 1
    `;
    if (!tenants[0]) return respond(res, 404, { error: 'Public tenant not provisioned' });
    const providedSecret = String(req.headers['x-tableflow-backup-secret'] || '');
    if (!providedSecret || !safeEqual(providedSecret, tenants[0].backup_secret)) {
      return respond(res, 401, { error: 'Invalid backup secret' });
    }

    await sql`
      CREATE TABLE IF NOT EXISTS tableflow_cloud_backups (
        restaurant_id TEXT NOT NULL,
        filename TEXT NOT NULL,
        chunk_index INTEGER NOT NULL,
        chunk_count INTEGER NOT NULL,
        data_base64 TEXT NOT NULL,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        PRIMARY KEY (restaurant_id, filename, chunk_index)
      )
    `;
    if (req.method === 'GET') {
      const filename = String(req.query?.filename || '');
      const chunkIndex = Number(req.query?.chunkIndex);
      if (req.query?.latest === '1') {
        const rows = await sql`
          SELECT filename, MAX(chunk_count) AS chunk_count, MAX(created_at) AS created_at
          FROM tableflow_cloud_backups
          WHERE restaurant_id = ${restaurantId}
          GROUP BY filename
          ORDER BY MAX(created_at) DESC
          LIMIT 1
        `;
        if (!rows[0]) return respond(res, 404, { error: 'No cloud backup found' });
        return respond(res, 200, rows[0]);
      }
      if (!filename || !Number.isInteger(chunkIndex) || chunkIndex < 0) {
        return respond(res, 400, { error: 'filename and a non-negative chunkIndex are required' });
      }
      const rows = await sql`
        SELECT data_base64, chunk_count
        FROM tableflow_cloud_backups
        WHERE restaurant_id = ${restaurantId} AND filename = ${filename} AND chunk_index = ${chunkIndex}
        LIMIT 1
      `;
      if (!rows[0]) return respond(res, 404, { error: 'Backup chunk not found' });
      return respond(res, 200, rows[0]);
    }

    const { filename, chunkIndex, chunkCount, data } = body;
    if (
      !filename ||
      !Number.isInteger(chunkIndex) ||
      !Number.isInteger(chunkCount) ||
      chunkIndex < 0 ||
      chunkCount < 1 ||
      chunkCount > 2000 ||
      chunkIndex >= chunkCount ||
      typeof data !== 'string' ||
      data.length > 4_200_000 ||
      !/^[A-Za-z0-9+/]+={0,2}$/.test(data)
    ) {
      return respond(res, 400, { error: 'Invalid backup chunk' });
    }

    await sql`
      INSERT INTO tableflow_cloud_backups (restaurant_id, filename, chunk_index, chunk_count, data_base64)
      VALUES (${restaurantId}, ${String(filename)}, ${chunkIndex}, ${chunkCount}, ${data})
      ON CONFLICT (restaurant_id, filename, chunk_index)
      DO UPDATE SET chunk_count = EXCLUDED.chunk_count, data_base64 = EXCLUDED.data_base64, created_at = NOW()
    `;
    return respond(res, 200, { ok: true, chunkIndex, chunkCount });
  } catch (err) {
    return respond(res, 500, { error: err.message || 'Cloud backup operation failed' });
  }
}

export default handleCloudBackup;
