# TableFlow Sell-Ready Execution Status

## Executed in the current pass

- Setup cloud provisioning failure is explicit.
- Setup cloud retry uses the existing local tenant ID.
- Retry does not create another tenant.
- Local-only continuation remains available.
- Secrets remain hidden.
- Retry endpoint requires authentication.
- Non-2xx provisioning response produces a clear failure.
- Public menu sync state is visible.
- Real menu snapshot sync pushes categories, items, promos, and tables.
- Public sync success/failure persists in SQLite.
- Public URL is shown after sync success.
- Cloud backup upload uses the unique public tenant ID.
- Cloud backup restore uses the unique public tenant ID.
- Test API coverage now verifies same-tenant retry.
- Test API coverage now verifies real menu snapshot sync.
- Test API coverage now verifies tenant-isolated backup upload/restore.
- 26/26 tests pass.
- Production build passes.
- 50 simultaneous order/invoice reservations pass.
- Installer build passes.
- Test DB integrity: `ok`.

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
- Code-signing certificate
- Custom domain
- Hosting/support billing
- Customer support contact
- Actual sale/refund/cancellation policy

## Honest conclusion

The executable sell-ready work continued, and setup/cloud isolation gates were strengthened.

TableFlow is **not ready to sell** because full UI/dialog redesign, external-device testing, real-data recovery, clean restore, legal/accounting/support, and final acceptance remain incomplete.
