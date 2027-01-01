# TableFlow Sell-Ready Execution Status

## Stop-ship fixes implemented in this code pass

- Public snapshot writes are bound to the authenticated tenant's provisioned slug and ID.
- Order acknowledgement and order-status mutations include the authenticated tenant ID in their database predicates.
- Local queued order-status sync now sends the API's expected top-level payload.
- Cloud backup upload and restore authenticate against the tenant's stored backup secret and query only that tenant's backup rows.
- New tenant provisioning requires Cloudflare Turnstile and applies an atomic per-IP hourly rate limit.
- Provisioning retries require possession of both locally generated per-tenant secrets; tenant IDs alone cannot retrieve them.
- Relay and backup secrets are excluded from login, session, settings, and setup responses and cannot be changed through Settings.
- The installer build can receive the public Turnstile site key without embedding the secret key.
- Full and production-only `npm audit` report zero vulnerabilities after the dependency override.
- Electron was upgraded to patched 42.11.18; vulnerable archive extraction dependencies were replaced.
- POS financial endpoints now reject direct bill-status edits, settled-bill edits, overpayments, repeated settlement, and unauthorized discounts/item voids; partial-payment refunds require an explicit refund record.
- Latest validation: 35/35 tests pass, the production frontend build succeeds, and the unsigned Windows NSIS installer builds successfully on Linux.
- Clean dependency installation from the synchronized lockfile succeeds with `npm ci`.

The Linux cross-build is not a substitute for clean Windows install/upgrade/uninstall, firewall, printer, and phone acceptance tests. The generated installer is unsigned and will still show the Windows SmartScreen warning.

## Existing foundation already present

- Local SQLite app-data storage
- One-click NSIS installer
- First-run setup wizard
- Owner account creation
- Initial tables/categories
- Per-client cloud tenant provisioning
- Unique public slug
- Unique relay/backup secrets
- Vercel production URL
- Neon shared PostgreSQL
- Public menu/order relay
- Table session creation
- Online order queue
- 15-second local polling
- Public order tracking
- AES-256-GCM cloud backup
- Ed25519 licence public key
- Old HMAC licence compatibility
- Read-only data audit script
- Paid-bill refund safety
- Canonical order status mapping
- Lifecycle transition guards
- Request-ID deduplication
- Public/auth rate limits
- 284-page route crawl evidence

## Not complete

- The last deployment investigation found production on commit `2a55f25`; its provisioning code predates the Turnstile and tenant-isolation fixes in this worktree. Verify the live deployment before release.
- The last `main` preview inspected was a failed `npm install`; Vercel's detailed build-log panel did not load, so its exact failure cause was unconfirmed.
- The Cloudflare Turnstile widget allows `tableflow-public.vercel.app`, `localhost`, and `127.0.0.1`. The owner confirms both `TURNSTILE_SECRET_KEY` and `VITE_TURNSTILE_SITE_KEY` are now set in Vercel; secret values were not inspected.
- The worktree contains many unrelated changes and generated crawl output. Publish only reviewed release files; do not push the entire worktree.
- Vercel has a `NEON_DATABASE_URL` variable, but its connection has not been tested.
- Real database-backed provisioning, public order, backup, and restore flows still need an end-to-end deployment test.
- The GitHub Actions repository variable `VITE_TURNSTILE_SITE_KEY` still needs confirmation for installer builds.
- Full endpoint permission/validation/request/retry audit
- Full transaction/migration acceptance
- Full simultaneous payment/stock acceptance
- Full 390/768/1366/1920 UI redesign
- Every modal/drawer/dialog redesign
- Full mutation-dialog/dead-button crawl
- Real Windows 10/11 clean install
- Upgrade over 1.0.0
- Uninstall
- Firewall prompt
- Real phone
- Real printer
- No-internet local POS
- Real public URL from phone
- Clean-machine restore identical totals
- Real-data recovery
- Accountant confirmation
- Legal confirmation
- Customer support/recovery procedure
- Final sell-readiness acceptance

## Owner-only gates

- Verified backup for missing/voided bills
- Audit/backup evidence for stale/bulk-Served actions
- Real-data recovery approval
- Real phone
- Real printer
- Clean Windows 10/11
- Firewall prompt
- Public URL from phone
- Accountant confirmation
- Legal confirmation
- Unsigned-installer SmartScreen warning review
- Custom domain
- Hosting/support billing
- Customer support contact
- Actual sale/refund/cancellation policy

## Honest conclusion

The executable sell-ready work continued, and setup/cloud isolation gates were strengthened.

TableFlow is **not ready to sell** because full UI/dialog redesign, external-device testing, real-data recovery, clean restore, legal/accounting/support, and final acceptance remain incomplete.
