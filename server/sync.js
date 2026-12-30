import os from 'node:os';
import fs from 'node:fs';
import path from 'node:path';
import { db, dbPath, backupDir, getEffectiveBackupDir } from './db.js';

export function getLanUrls(port = 3010) {
  const entries = [];
  const nets = os.networkInterfaces();
  const virtualName = /(docker|veth|virbr|vmnet|vbox|hyper-v|wsl|tailscale|tun|tap|loopback)/i;
  for (const name of Object.keys(nets)) {
    if (virtualName.test(name)) continue;
    for (const net of nets[name] || []) {
      if (net.family === 'IPv4' && !net.internal && !net.address.startsWith('169.254.')) {
        entries.push({ name, url: `http://${net.address}:${port}` });
      }
    }
  }
  const seen = new Set();
  return entries
    .sort((a, b) => Number(/(?:wlan|wl|wifi|wi-fi)/i.test(b.name)) - Number(/(?:wlan|wl|wifi|wi-fi)/i.test(a.name)))
    .map((e) => e.url)
    .filter((url) => {
      if (seen.has(url)) return false;
      seen.add(url);
      return true;
    });
}

export function getStorageInfo(restaurantId = null, port = Number(process.env.PORT || 3010)) {
  let sizeBytes = 0;
  try {
    sizeBytes = fs.statSync(dbPath).size;
  } catch {}

  let customBackupDir = '';
  let pendingSync = 0;
  let publicQrUrl = '';
  let cloudSyncEndpoint = '';
  if (restaurantId) {
    try {
      const q = db.prepare("SELECT COUNT(*) as c FROM qr_sync_queue WHERE restaurant_id = ? AND status = 'pending'").get(restaurantId);
      pendingSync = q?.c || 0;
      const r = db.prepare('SELECT public_qr_url, cloud_sync_endpoint, backup_dir FROM restaurants WHERE id = ?').get(restaurantId);
      publicQrUrl = r?.public_qr_url || '';
      cloudSyncEndpoint = r?.cloud_sync_endpoint || '';
      customBackupDir = r?.backup_dir || '';
    } catch {}
  }

  const effectiveBackupDir = getEffectiveBackupDir(customBackupDir);
  let backups = [];
  try {
    backups = fs
      .readdirSync(effectiveBackupDir)
      .filter((f) => f.endsWith('.sqlite'))
      .map((f) => {
        const stat = fs.statSync(path.join(effectiveBackupDir, f));
        return { filename: f, sizeBytes: stat.size, createdAt: stat.mtime.toISOString() };
      })
      .sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1))
      .slice(0, 14);
  } catch {}

  const lastBackupAt = backups[0]?.createdAt || null;

  const lanUrls = getLanUrls(port);
  const currentLanUrl = lanUrls[0] || '';
  const lanIpChanged = Boolean(
    publicQrUrl &&
    /^http:\/\/(192\.168\.|10\.|172\.(1[6-9]|2\d|3[01])\.)/.test(publicQrUrl) &&
    currentLanUrl &&
    !publicQrUrl.startsWith(currentLanUrl)
  );

  return {
    mode: 'offline-first',
    dbPath,
    backupDir: effectiveBackupDir,
    customBackupDir,
    lastBackupAt,
    sizeBytes,
    backups,
    lanUrls,
    localUrl: `http://localhost:${port}`,
    publicQrUrl,
    lanIpChanged,
    cloudSyncEndpoint,
    pendingSync,
  };
}

// Queue only minimal QR-relevant payloads (menu snapshot / table bill status)
export function queueQrSync(restaurantId, entity, entityId, payload) {
  try {
    db.prepare(`
      INSERT INTO qr_sync_queue (restaurant_id, entity, entity_id, payload_json, status)
      VALUES (?, ?, ?, ?, 'pending')
    `).run(restaurantId, entity, String(entityId || ''), JSON.stringify(payload || {}));
  } catch {}
}

export async function flushQrSyncQueue(restaurantId) {
  const r = db.prepare('SELECT public_qr_url, cloud_sync_endpoint FROM restaurants WHERE id = ?').get(restaurantId);
  const pending = db
    .prepare("SELECT * FROM qr_sync_queue WHERE restaurant_id = ? AND status = 'pending' ORDER BY id ASC LIMIT 50")
    .all(restaurantId);

  if (pending.length === 0) return { synced: 0, remaining: 0, mode: 'local-direct' };

  // When an external QR relay endpoint is configured, push queued deltas over HTTPS
  if (r?.cloud_sync_endpoint) {
    let synced = 0;
    for (const item of pending) {
      try {
        const res = await fetch(r.cloud_sync_endpoint, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            entity: item.entity,
            entityId: item.entity_id,
            payload: JSON.parse(item.payload_json),
            createdAt: item.created_at,
          }),
        });
        if (!res.ok) break;
        db.prepare("UPDATE qr_sync_queue SET status = 'synced', synced_at = datetime('now') WHERE id = ?").run(item.id);
        synced += 1;
      } catch {
        break;
      }
    }
    const left = db.prepare("SELECT COUNT(*) as c FROM qr_sync_queue WHERE restaurant_id = ? AND status = 'pending'").get(restaurantId)?.c || 0;
    return { synced, remaining: left, mode: 'cloud-relay' };
  }

  // Otherwise direct tunnel/local QR mode reads live from local SQLite, so mark queue acknowledged
  db.prepare("UPDATE qr_sync_queue SET status = 'synced', synced_at = datetime('now') WHERE restaurant_id = ? AND status = 'pending'").run(restaurantId);
  return { synced: pending.length, remaining: 0, mode: 'local-direct' };
}
