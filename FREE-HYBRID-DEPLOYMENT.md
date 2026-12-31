# TableFlow Free Hybrid Deployment

This setup keeps restaurant data on the local Windows computer, publishes customer websites on a free Vercel project, uses a free Neon database for public snapshots/orders, and stores encrypted database backups in Neon.

## Architecture

- Windows app: local SQLite, billing, kitchen, POS, staff, printers, and local backups.
- Vercel free project: public customer menu, delivery/pickup storefront, table QR menu, payment tracking, and serverless relay.
- Neon free database: public menu snapshot, online order queue, table sessions, order tracking, and encrypted backup chunks.
- Local app polls online orders every 15 seconds and inserts them into local SQLite.
- Local app pushes the public menu snapshot when Owner/Manager clicks Sync.
- Online order status is pushed back to the public tracking page.

## Free accounts and values

Create:

1. A free Vercel account and project from this repository.
2. A free Neon database.
3. A Vercel project environment variable `NEON_DATABASE_URL`.
4. A Vercel project environment variable `CLOUD_BACKUP_SECRET`.
5. A Vercel project environment variable `TABLEFLOW_RELAY_SECRET`.

The `CLOUD_BACKUP_SECRET` and `TABLEFLOW_RELAY_SECRET` must be long random values. Store them offline. Never commit them.

The public Vercel URL will look like:

`https://your-project.vercel.app`

## Local Settings values

In TableFlow Settings:

- Cloud Sync Endpoint:
  `https://your-project.vercel.app/api/public-storefront`
- Relay Secret:
  the same `TABLEFLOW_RELAY_SECRET`
- Cloud Backup Endpoint:
  `https://your-project.vercel.app/api/cloud-backup`
- Backup Secret:
  the same `CLOUD_BACKUP_SECRET`

Save settings, then click Sync.

## Public customer URLs

- Delivery/pickup:
  `https://your-project.vercel.app/order/<restaurant-slug>`
- Digital menu:
  `https://your-project.vercel.app/menu/<restaurant-slug>`
- Table menu:
  `https://your-project.vercel.app/menu/<restaurant-slug>?table=T-01&t=<permanent-table-token>`
- Payment:
  `https://your-project.vercel.app/pay/<payment-token>`

The permanent table token is embedded in the printed QR code. The public server creates a cloud table session when the permanent code is scanned.

## Online order flow

1. Customer opens the Vercel storefront.
2. Vercel serves the latest public menu snapshot from Neon.
3. Customer submits an order with a unique request ID.
4. Vercel inserts the order into the Neon order queue.
5. Local TableFlow polls Neon every 15 seconds.
6. Local TableFlow creates the local bill/order and emits live staff updates.
7. Local status changes are pushed to Neon.
8. Customer tracking reads the current status.

If the local computer is offline, public customers can still see the last menu snapshot, but new orders will not reach the local POS until the computer reconnects.

## Online backup flow

1. Owner clicks Cloud Backup.
2. TableFlow creates a consistent local SQLite backup.
3. TableFlow AES-256-GCM encrypts the backup with the backup secret.
4. TableFlow uploads encrypted chunks to Neon through Vercel.
5. Owner clicks Restore to download the latest encrypted backup.
6. TableFlow decrypts and verifies the SQLite header.
7. TableFlow writes the backup to the local backup folder.
8. Owner stops TableFlow and replaces `tableflow.sqlite` only after keeping a copy of the current database.

The backup secret is used for both server authentication and local encryption. Keep it offline.

## Free-tier limitations

- Vercel serverless execution and bandwidth limits can change.
- Neon database storage and compute limits can change.
- Free subdomains are not branded.
- No custom domain or HTTPS certificate purchase is needed; Vercel provides HTTPS on its free subdomain.
- Free hosting does not guarantee 24/7 SLA.
- A local Windows computer must remain on for staff POS, kitchen, local printer, and local order polling.
- Public storefront availability depends on Vercel/Neon free-tier limits.

## Before selling

- Deploy to a free Vercel project.
- Create a free Neon database.
- Set all three Vercel environment variables.
- Configure local Settings endpoint and secrets.
- Sync the public snapshot.
- Test delivery/pickup from a real phone.
- Test table QR from a real phone.
- Test online order appears locally within 15 seconds.
- Test status appears on public tracking.
- Test cloud backup upload and restore.
- Test wrong secret is refused.
- Test free-tier limits and usage.
- Document the public Vercel URL and recovery secret procedure.
