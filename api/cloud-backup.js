import { neon } from '@neondatabase/serverless';

export default async function handler(req, res) {
  const secret = String(process.env.CLOUD_BACKUP_SECRET || '');
  if (!secret || req.headers['x-tableflow-backup-secret'] !== secret) {
    return res.status(401).json({ error: 'Invalid backup secret' });
  }
  const databaseUrl = String(process.env.NEON_DATABASE_URL || '');
  if (!databaseUrl) return res.status(503).json({ error: 'NEON_DATABASE_URL is not configured' });
  const sql = neon(databaseUrl);

  if (req.method === 'GET') {
    const restaurantId = String(req.query?.restaurantId || '');
    const filename = String(req.query?.filename || '');
    const chunkIndex = Number(req.query?.chunkIndex);
    if (!restaurantId) return res.status(400).json({ error: 'restaurantId is required' });
    if (req.query?.latest === '1') {
      const rows = await sql`
        SELECT filename, MAX(chunk_count) AS chunk_count, MAX(created_at) AS created_at
        FROM tableflow_cloud_backups
        WHERE restaurant_id = ${restaurantId}
        GROUP BY filename
        ORDER BY MAX(created_at) DESC
        LIMIT 1
      `;
      if (!rows[0]) return res.status(404).json({ error: 'No cloud backup found' });
      return res.status(200).json(rows[0]);
    }
    if (!filename || !Number.isInteger(chunkIndex)) return res.status(400).json({ error: 'filename and chunkIndex are required' });
    const rows = await sql`
      SELECT data_base64, chunk_count
      FROM tableflow_cloud_backups
      WHERE restaurant_id = ${restaurantId} AND filename = ${filename} AND chunk_index = ${chunkIndex}
      LIMIT 1
    `;
    if (!rows[0]) return res.status(404).json({ error: 'Backup chunk not found' });
    return res.status(200).json(rows[0]);
  }

  if (req.method !== 'POST') {
    res.setHeader('Allow', 'GET, POST');
    return res.status(405).json({ error: 'Method not allowed' });
  }
  const { restaurantId, filename, chunkIndex, chunkCount, data } = req.body || {};
  if (!restaurantId || !filename || !Number.isInteger(chunkIndex) || !Number.isInteger(chunkCount) || !data) {
    return res.status(400).json({ error: 'Invalid backup chunk' });
  }
  try {
    await sql.query(`
      CREATE TABLE tableflow_cloud_backups (
      restaurant_id TEXT NOT NULL,
      filename TEXT NOT NULL,
      chunk_index INTEGER NOT NULL,
      chunk_count INTEGER NOT NULL,
      data_base64 TEXT NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      PRIMARY KEY (restaurant_id, filename, chunk_index)
      )
    `);
  } catch (err) {
    if (err?.code !== '42P07') throw err;
  }
  await sql`
    INSERT INTO tableflow_cloud_backups (restaurant_id, filename, chunk_index, chunk_count, data_base64)
    VALUES (${String(restaurantId)}, ${String(filename)}, ${chunkIndex}, ${chunkCount}, ${String(data)})
    ON CONFLICT (restaurant_id, filename, chunk_index)
    DO UPDATE SET chunk_count = EXCLUDED.chunk_count, data_base64 = EXCLUDED.data_base64, created_at = NOW()
  `;
  return res.status(200).json({ ok: true, chunkIndex, chunkCount });
}
