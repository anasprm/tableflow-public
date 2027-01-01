# TableFlow Free Hybrid Deployment

This deployment keeps restaurant operations on the local Windows computer, serves customer storefronts from Vercel, uses Neon for public snapshots/orders, and stores encrypted backup chunks in Neon.

## Architecture

- Windows app: local SQLite, billing, kitchen, POS, staff, printers, and local backups.
- Vercel: public storefront, tenant provisioning, order relay, and backup API.
- Neon: tenant records and per-tenant relay/backup secrets, storefront snapshots, online orders, sessions, and encrypted backup chunks.
- Local app polls online orders every 15 seconds and imports them into local SQLite.
- Local app pushes public menu snapshots and order status changes over the tenant-specific relay secret.

## Required free services and configuration

1. Deploy this repository to a free Vercel project and create a free Neon database.
2. Set `NEON_DATABASE_URL` in the Vercel project environment.
3. Create a Cloudflare Turnstile widget for the setup flow. Add `TURNSTILE_SECRET_KEY` to Vercel and set `TURNSTILE_ALLOWED_HOSTNAMES` to the exact allowed hostnames, including `localhost` and `127.0.0.1` for the desktop setup wizard.
4. Set the public site key as `VITE_TURNSTILE_SITE_KEY` when building the desktop installer. For GitHub Actions releases, add it as a repository variable with that name. For local builds, add it to `.env.local`.
5. Optionally set `PUBLIC_APP_URL` in Vercel to the deployed storefront base URL. The default is `https://tableflow-public.vercel.app`.

The Turnstile site key is public; the secret key must stay in Vercel and must never be embedded in the installer or committed.

## Tenant setup and secrets

First-run setup generates independent 32-byte relay and backup secrets locally, saves them in the local SQLite restaurant record, and registers them with the provisioning API. New tenant creation requires Turnstile verification and is rate-limited per client IP. A retry proves possession of both tenant secrets before the API returns tenant details; knowing a public tenant ID is not sufficient.

The relay and backup secrets are per-tenant. Do not configure or use shared `TABLEFLOW_RELAY_SECRET` or `CLOUD_BACKUP_SECRET` values. Keep a protected copy of local database backups; losing the local tenant secrets means the remote relay and encrypted cloud backups cannot be accessed.

The provisioning rate limiter stores a keyed hash of the client IP for abuse prevention and prunes old entries after 30 days. Include this processing in the deployed service's privacy notice.

## Local Settings values

For tenants created by the setup wizard, the public API URL and per-tenant secrets are saved automatically. If configuring an existing tenant manually, use its own provisioned relay and backup secrets, not a shared project-wide secret.

- Cloud Sync Endpoint: `https://your-project.vercel.app/api/public-storefront`
- Cloud Backup Endpoint: `https://your-project.vercel.app/api/cloud-backup`

Save settings, then sync the public snapshot.

## Public customer URLs

- Delivery/pickup: `https://your-project.vercel.app/order/<restaurant-slug>`
- Digital menu: `https://your-project.vercel.app/menu/<restaurant-slug>`
- Table menu: `https://your-project.vercel.app/menu/<restaurant-slug>?table=T-01&t=<permanent-table-token>`
- Payment: `https://your-project.vercel.app/pay/<payment-token>`

The permanent table token is embedded in the printed QR code. The public server creates a cloud table session when the permanent code is scanned.

## Online order flow

1. Customer opens the Vercel storefront.
2. Vercel serves the latest public menu snapshot from Neon.
3. Customer submits an order with a unique request ID.
4. Vercel inserts the order into the tenant-scoped Neon queue.
5. Local TableFlow polls Neon every 15 seconds and imports the order into local SQLite.
6. Local status changes are pushed back using an update constrained by both request ID and tenant ID.
7. Customer tracking reads the current status.

If the local computer is offline, customers can still see the last menu snapshot, but new orders will not reach the local POS until the computer reconnects.

## Online backup flow

1. Owner clicks Cloud Backup.
2. TableFlow creates a consistent local SQLite backup.
3. TableFlow AES-256-GCM encrypts the backup with the tenant's backup secret.
4. TableFlow uploads encrypted chunks to Neon through Vercel; every read/write is authenticated against that tenant's provisioned backup secret and scoped by tenant ID.
5. Owner clicks Restore to download and decrypt the latest tenant backup.
6. TableFlow verifies the SQLite header and writes the backup to the local backup folder.
7. Owner stops TableFlow and replaces `tableflow.sqlite` only after preserving a copy of the current database.

## Free-tier limitations

- Vercel serverless execution and bandwidth limits can change.
- Neon database storage and compute limits can change.
- Free subdomains are not branded.
- Free hosting does not guarantee a 24/7 service-level agreement.
- A local Windows computer must remain on for staff POS, kitchen, local printer, and local order polling.
- Public storefront availability depends on Vercel/Neon free-tier limits.

## Before selling

- Configure and verify the Vercel and Turnstile environment values.
- Create a clean test tenant through the desktop setup wizard.
- Test public ordering, order import, status tracking, backup upload, and restore end-to-end.
- Test cross-tenant access is refused.
- Test delivery/pickup and table QR from real phones.
- Test a clean-machine restore and compare restored totals.
- Test free-tier limits and record the recovery procedure.
