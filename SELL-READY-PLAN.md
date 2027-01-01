# TableFlow Sell-Ready Plan

## Goal

Make TableFlow safe, reliable, polished, supportable, and legally/commercially ready to sell to restaurants without spending money on hosting or services.

The target model is:

- Local Windows app with local SQLite database
- Free Vercel public storefront
- Free Neon shared PostgreSQL database
- Per-client tenant ID, public slug, relay secret, and backup secret
- One-click EXE installer
- Optional customer-facing online menu, delivery/pickup, table QR, tracking, and cloud backup

## Definition of ready to sell

TableFlow is ready to sell only when all of these are true:

1. A client can run the EXE and complete setup without developer help.
2. Local POS works offline.
3. Public customer website works online.
4. Local database and public tenant are isolated.
5. Cloud provisioning is automatic and retryable.
6. Real menu sync works.
7. Online order appears locally within 15 seconds.
8. Kitchen and Delivery show one status.
9. Paid bills/refunds are safe.
10. Restore gives identical totals.
11. Installer works on clean Windows 10 and 11.
12. Real phone and printer tests pass.
13. UI and dialogs are polished on 390, 768, 1366, and 1920px.
14. Privacy/terms/accounting/support are ready.
15. Owner-only real-data and external-device tasks are documented.

## Current completed foundation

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
- Cloud backup upload
- AES-256-GCM backup encryption
- Ed25519 public-key licence verification
- Old HMAC licence compatibility
- 26/26 tests
- 50 simultaneous order/invoice test
- Windows installer SHA-256

## Phase 1 - Zero-touch first-run setup

### 1.1 Setup wizard cloud provisioning

- Show a clear "Setting up online storefront…" state.
- Create public tenant automatically.
- Store public tenant ID locally.
- Store public slug.
- Store relay and backup secrets securely.
- Show a clear cloud setup failure.
- Allow retry without creating a second tenant.
- Allow local-only continuation when internet is unavailable.
- Never show secrets in the UI.
- Never lock a restaurant out of local data.

**Acceptance:** a new client runs EXE with internet, enters restaurant details, and receives a working public tenant with no Vercel/Neon/secret setup.

### 1.2 Local setup

- Create local SQLite database.
- Create app-data folder.
- Create backup folder.
- Create uploads folder.
- Create owner account.
- Create initial tables.
- Create starter categories.
- Create recovery codes.
- Show recovery codes once.
- Confirm recovery codes were saved.
- Open dashboard.

**Acceptance:** clean Windows PC setup completes without developer help.

### 1.3 Menu onboarding

- Add menu import CSV.
- Add bulk category creation.
- Add dish creation.
- Add price/stock editing.
- Add photo upload.
- Add first-menu sync button.
- Show "Public menu not synced" until sync succeeds.
- Show sync success with public URL.
- Show sync failure and retry.

**Acceptance:** client adds/imports menu, clicks Sync, and real menu appears online.

## Phase 2 - Data integrity and recovery

### 2.1 Read-only audit

- Audit missing voided bills.
- Audit duplicate order numbers.
- Audit stale orders.
- Audit bulk Served changes.
- Audit missing invoices.
- Audit paid-bill changes.
- Audit refund records.
- Audit staff actions.

**Acceptance:** report identifies evidence, missing evidence, and owner-only recovery actions.

### 2.2 Recovery gate

- Require verified backup.
- Require owner approval.
- Require reason.
- Require audit entry.
- Never invent records.
- Never renumber old records.
- Never delete old records.
- Never alter paid bills.
- Restore into a copy first.
- Compare totals before real repair.

**Acceptance:** recovery cannot run without a verified backup and approval.

### 2.3 Paid-bill refunds

- Require refund amount.
- Require refund method.
- Require reference.
- Require reason.
- Require Manager approval.
- Store immutable refund record.
- Store audit entry.
- Support partial refunds.
- Roll back on failure.

**Acceptance:** paid bill cannot be voided/refunded without a complete refund record.

## Phase 3 - Canonical workflow

### 3.1 Order lifecycle

- dine-in: New → Preparing → Ready → Served
- delivery: New → Preparing → Ready → Out for delivery → Delivered
- pickup: New → Preparing → Ready → Picked up
- cancellation requires reason and audit
- stale close requires reason and review
- no automatic completion

### 3.2 Kitchen/Delivery consistency

- One order record.
- One status list.
- Same status within 2 seconds.
- SSE reconnect.
- Refetch on reconnect.
- No automatic status completion.
- Delivery handed-off cannot skip Out for delivery.
- Pickup cannot use Out for delivery.

### 3.3 Table sessions

- Permanent QR remains stable.
- New session after bill closes.
- Old session refuses order.
- Permanent code scan creates session.
- First-order staff approval is configurable.
- Session approval audit.

### 3.4 UPI/payment claims

- UPI remains unpaid until staff confirms.
- Public guest cannot mark paid.
- Staff payment confirmation shows amount/tender/change.
- Payment claim remains pending until staff decision.
- Payment claims resolve only after staff decision.

**Acceptance:** status/session/payment tests pass under retry and concurrent requests.

## Phase 4 - Backend production safety

### 4.1 Endpoint audit

- Authentication
- Role
- Plan
- Restaurant ownership
- Server-side validation
- Request ID
- Error shape
- Retry guidance

### 4.2 Transactions

- Order creation
- Invoice creation
- Stock decrement
- Payment creation
- Refund creation
- Session close
- Bill close
- Day close

### 4.3 Concurrency

- 50 simultaneous orders
- 50 simultaneous invoices
- 50 simultaneous payments
- 50 simultaneous stock decrements
- Retry same request ID
- No duplicate number
- No partial bill/order

### 4.4 Rate limits

- Sign-in
- Public order
- Public table action
- Public pay claim
- Public promo validation
- Provisioning endpoint

### 4.5 Migrations

- Versioned migrations
- Automatic backup before migration
- Migration rollback
- Existing database compatibility
- New client database compatibility

**Acceptance:** every mutation endpoint has validation, permission, transaction, retry, and audit evidence.

## Phase 5 - Full UI redesign

### 5.1 Shared design system

- One typography system
- One spacing system
- One card system
- One button system
- One table system
- One dialog/drawer system
- One status color system
- One empty/loading/error/offline system
- WCAG 2.1 AA contrast
- Minimum 12px text
- 44px touch targets

### 5.2 Role-specific staff UI

Owner:
- Overview KPIs
- Needs Attention
- Revenue
- Staff/settings/restore/audit restrictions

Manager:
- Review queues
- Refund/void review
- Stale review
- Day-close difference review

Cashier:
- Payment confirmation
- Amount/tender/change
- Served warning
- More menu
- Cash/card/UPI totals

Waiter:
- 390px phone-first
- Area tabs
- Guest count
- Elapsed time
- Food-ready/waiter-call badges
- Large menu/search/favourites
- Notes/add-ons
- Sticky cart
- Reservation confirmation

Kitchen:
- Ticket number one line
- Notes/allergens highlighted
- Stale review
- Sound warning
- No automatic completion

Delivery:
- Rider assignment
- Promised time
- Call button
- Cancel reason
- Date/time
- Awaiting Payment column
- Empty columns collapsed below 1200px

### 5.3 Management screens

- Tables/POS
- Bills
- Day Close
- Revenue
- Menu
- QR Studio
- Customers/Promos
- Settings
- CCTV
- Waiter
- Kitchen
- Delivery

### 5.4 Public screens

- Landing
- Sign-in
- Signup
- Recovery
- Setup
- Public menu
- Delivery storefront
- Payment page
- Order tracking
- Confirmation page

### 5.5 Dialogs/drawers

- Payment
- Refund/void
- Split bill
- Move table
- Merge table
- Customer detail
- Bill detail
- Menu edit
- Add-ons
- Notes
- Reservation
- Staff PIN
- Restore backup
- Printer
- QR print
- Keyboard shortcuts

**Acceptance:** all target screens/dialogs pass 390, 768, 1366, 1920px with no overflow/clipped text/dead buttons.

## Phase 6 - Crawl and interaction testing

### 6.1 Route crawl

- Every route
- Owner
- Manager
- Cashier
- Waiter
- Kitchen
- Guest
- 390, 768, 1366, 1920px
- Console errors
- Failed requests
- Overflow
- Clipped text
- Unauthorized controls

### 6.2 Dialog crawl

- Open every dialog
- Submit valid data
- Submit invalid data
- Cancel
- Escape
- Focus trap
- Keyboard
- Reversible test data
- Screenshots
- Findings table

### 6.3 Offline/error states

- Loading
- Empty
- Error
- Offline
- Retry
- Unsaved changes
- Permission denied
- Server unavailable

**Acceptance:** no dead button, no unauthorized control, no primary action clipped.

## Phase 7 - Desktop and external-device testing

### 7.1 Windows

- Clean Windows 10
- Clean Windows 11
- Install
- Upgrade over 1.0.0
- Uninstall
- Firewall prompt
- First-run setup
- Local POS no internet
- App-data database location
- Backup folder
- Restore
- Printer
- Phone access
- Public URL

### 7.2 Real phone

- Table QR
- Delivery storefront
- Pickup storefront
- Payment page
- Public tracking
- 390px menu
- 390px cart
- 390px checkout
- 390px confirmation

### 7.3 Real printer

- Receipt
- KOT
- QR cards
- A4/tent/sticker
- Malayalam print
- 58mm/80mm

**Acceptance:** clean Windows/phone/printer tests are documented with screenshots and outcomes.

## Phase 8 - Backup and restore

### 8.1 Local backup

- Automatic daily backup
- Pre-migration backup
- External backup folder
- Integrity check
- Retention
- Restore button
- Stop app warning
- Copy current DB warning

### 8.2 Free cloud backup

- Neon/Vercel free tier
- AES-256-GCM encryption
- Secret offline
- Chunk upload
- Latest backup
- Download
- Decrypt
- SQLite header verify
- Restore into copy
- Identical totals
- Identical bills/orders/customers/payments

**Acceptance:** clean-machine restore gives identical totals and counts.

## Phase 9 - Commercial/legal/support

### 9.1 Legal

- Privacy policy
- Terms
- Customer data notice
- Refund/cancellation policy
- Public storefront terms
- Data retention
- Data deletion/anonymisation

### 9.2 Accountant

- GST
- Tax
- Invoice numbering
- Financial year
- Round-off
- Service charge
- Refund
- Z report
- P&L

### 9.3 Support

- Customer support contact
- Recovery procedure
- Backup restore procedure
- Licence recovery
- Public URL recovery
- Secret recovery
- Upgrade procedure
- Onboarding guide
- Troubleshooting guide

### 9.4 Sales

- Pricing
- Licence activation
- Renewal
- Customer onboarding
- Demo account
- Sales page claims
- Refund/cancellation
- Support scope

**Acceptance:** legal/accounting/support documents approved before first sale.

## Phase 10 - Release

### 10.1 Final build

- Final commit
- npm test
- npm build
- Windows installer
- Installer SHA-256
- Code signing status
- Release notes
- Upgrade test
- Clean install test
- Uninstall test

### 10.2 Final acceptance

- 50 simultaneous orders
- 50 simultaneous invoices
- Kitchen/Delivery 2 seconds
- Forged licence refused
- Old licence accepted
- Old table session refused
- Waiter cannot open revenue/settings/restore
- Clean restore identical totals
- Real phone
- Real printer
- Real Windows 10/11
- Public URL
- Cloud backup
- No automatic completion
- No paid bill alteration
- No real-data repair without verified backup

## Owner-only gates

These cannot be completed by code alone:

- Verified backup for missing/voided bills
- Audit/backup evidence for stale/bulk-Served actions
- Real-data recovery approval
- Real phone
- Real printer
- Clean Windows 10/11
- Firewall prompt
- Real public URL from phone
- Accountant confirmation
- Legal confirmation
- Code-signing certificate
- Custom domain
- Hosting/support billing
- Customer support contact
- Actual sale/refund policy

## Execution order

1. First-run cloud provisioning/retry
2. Menu onboarding/sync
3. Data integrity/recovery gates
4. Refund/paid-bill safety
5. Canonical workflow/session/status
6. Backend permission/transaction audit
7. Full UI/dialog redesign
8. Route/dialog crawl
9. Real Windows/phone/printer tests
10. Backup/restore clean-machine test
11. Legal/accounting/support
12. Final installer/release
13. Sell-readiness acceptance

## Stop rule

Do not mark TableFlow ready to sell until every executable item is:

- Fixed
- Tested
- Reproduced/not reproduced
- Blocked by an owner-only gate
- Documented with proof

Any owner-only gate must remain visible in the final sell-readiness report.
