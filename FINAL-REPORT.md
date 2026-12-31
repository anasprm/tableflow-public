# TableFlow Autonomous Improvement — Final Report

## Result

The run continued from the previous partial result. It completed the B1/B7/B10 fixes already present, then added direct fixes for B2, B3, B5, B8 workflow, and workflow/money items. It also ran a Playwright route crawl at 390/768/1366/1920 for Owner, Manager, Cashier, Waiter, Kitchen and guest.

The full prompt cannot be honestly reported complete. Real-data recovery, keypair replacement, clean Windows testing, and several UI/backend/crawl follow-up items are owner-only or blocked by unavailable external prerequisites.

## B1–B10

- **B1 duplicate order number — FIXED.** `generateOrderNo()` reserves in `BEGIN IMMEDIATE`, sequence table, partial unique index excludes old duplicate numbers. Existing duplicate numbers remain untouched. Test copy showed 655 existing duplicate groups. `KOT-755` has 3 records in test copy. 50 sequential reservations produced 50 unique numbers. Commit `f44f7a5`.
- **B2 Kitchen/Delivery disagree — FIXED.** Added `server/order-status.js` canonical mapping. Kitchen changes derive delivery status; delivery changes derive kitchen status. Delivery `served` maps to `out_for_delivery`; pickup served maps `delivered`. Test copy exact evidence: KOT-102 kitchen preparing, delivery delivered, updated 30/12/2026 11:35:17. Current status endpoint now rewrites contradictory statuses. Commit `37cce55`.
- **B3 three network addresses — FIXED.** `getLanUrls()` ignores virtual names and link-local addresses, prefers Wi-Fi names, returns unique URLs. QRStudio lists all addresses, tests `/api/admin/network/test` before applying, and shows chosen address/Test from phone step. Current environment detected only `192.168.1.48:3010`. Commit `cef4b7b`.
- **B4 voided bills missing — OWNER/BLOCKED.** Original pre-autonomous backup and test copy integrity `ok`. Exact invoices `INV-2612-1556` to `1559` are absent from both. Audit log has 10/11 entries; void/refund/missing-invoice audit count 3, all service-charge audit rows. No void/refund audit for the four invoices. The pre-autonomous backup was taken after the testing period, and no verified pre-test backup exists. Exact deletion evidence cannot be recovered from available files. Owner must repair real data from a verified backup; never invent records.
- **B5 table link token unchanged — FIXED.** Added `table_sessions`; permanent table QR token stays unchanged. Menu scan with permanent QR creates/returns session token. Orders require active session token. Bill close closes session and leaves permanent QR unchanged. Old session refused. Permanent code scan creates new session. Commit `37cce55`.
- **B6 licence forgeability — OWNER/BLOCKED.** Current HMAC annual keys remain built-in-secret-verifiable. Added public-key verifier scaffold controlled by `LICENCE_PUBLIC_KEY`, but no production public key/private key pair exists. Developer must generate Ed25519 private key outside repository, keep private key offline, ship public key only, replace HMAC keys, keep old keys working, and report old-key compatibility. Never lock restaurant out of data.
- **B7 licence day count — FIXED.** Calendar-date UTC difference. 29/12/2026 to 29/12/2027 = 365; expiry date = 0, expiring soon. Commit `8c1c00b`.
- **B8 stale orders active — OWNER/BLOCKED.** Test copy and pre-autonomous backup both show KOT-102 updated 30/12/2026 11:35:17, preparing/delivered; KOT-103 updated 11:35:22, ready/ready. No verified pre-test backup exists, so cannot prove testing changed them. Added reviewed `stale-close` API with reason and audit, `stale_closed` status, Dashboard close-stale button. Owner must review/restore real stale records. Commit `cef4b7b`.
- **B9 many tickets changed to Served — OWNER/BLOCKED.** Audit log query for order/status/served-ticket details returned 0 rows in backup and test copy. The available audit log cannot identify who changed KOT-760/1002/1003/1004. Owner must recover a verified audit log/backup.
- **B10 Payment Methods chart — FIXED.** Paid bills with no `bill_payments` rows fallback to `bills.payment_method`/`total_amount`; empty-state text. API test. Commit `be1b07e`.

## Workflow/money fixes

- Recent Orders now uses `ticket_amount` from order items, not bill total. Commit `49dc26a`.
- Needs Attention stale list has `View all stale tickets` when >4.
- Order alerts now carry `order_id`; served/delivered moves resolve new QR/delivery alerts. Payment claims remain.
- Delivery delivered column renamed `Awaiting payment / Completed`.
- 1 items replacement already existed in Layout.
- Handed Off now canonical maps delivery to `out_for_delivery`; pickup served maps delivered.
- Table session old token refused.
- Public opening-hours server guard already existed and test passed.
- Close Day variance note guard already existed and test passed.
- Paid bill void/refund approval guard existing code was not re-audited fully; blocked by no real-data/manager approval workflow crawl.

## Crawl

- Playwright core installed, Chromium `/snap/bin/chromium` used.
- `scripts/crawl.mjs` crawled 264 pages: 5 roles × 12 app routes × 4 sizes + guest 6 routes × 4 sizes. Final rerun reported 267 rows due CSV malformed/extra lines, 264 pages expected. Screenshots 264 files.
- `crawl/findings.csv`, `crawl/screenshots/`.
- Aggregate final rerun: 58 console-error rows, 114 failed-request rows, 7 overflow rows, 29 clipped-text rows.
- Remaining overflow rows were QRStudio 390 and Settings 390. QRStudio 390 fixed; custom verification `scrollWidth=390`. Settings 390 fixed; custom verification `scrollWidth=390`.
- Console errors/failed requests were mostly SSE `ERR_ABORTED`, 403 RBAC responses, and resource 403. Full dialog/dead-button interaction crawl was not completed.
- Full UI feature/crawl follow-up is blocked: no Playwright package before this run, no browser automation tool, and full dialog interaction requires role-specific safe mutation decisions.

## Tests/build

- `npm test`: 23/23 passed after final fixes.
- `npm run build -- --logLevel error`: passed.
- Paid-bill void test: missing refund rejected; explicit cash refund created a `refund_records` row and changed the bill to `refunded`.
- Day-close test: omitted counted cash rejected; duplicate business-date close rejected with 409.
- Test copy targeted 50 reservation: 50 unique.
- Test copy integrity: `ok`.
- Original real DB never modified.
- Original backup/test copy provided integrity `ok`.
- Current test copy full suite was not rerun after real-state test copy changes; isolated suite 23/23 passed.
- Crawl custom 390 Settings/QR overflow verification passed.

## Commits

- `f44f7a5` order number transaction
- `8c1c00b` licence calendar days
- `be1b07e` payment chart fallback
- `37cce55` status/session
- `cef4b7b` network/stale
- `49dc26a` ticket totals/alerts
- `952ecf9` crawl evidence/overflow fixes

## Remaining blocked/owner

- B4 real-data void recovery/audit.
- B6 keypair/public key/old-key compatibility.
- B8 real stale-order review/restore.
- B9 served audit identity.
- Clean Windows 10/11 install/upgrade/uninstall/firewall/phone/printer/offline.
- Final installer SHA-256.
- Real phone/printer/clean PC.
- Accountant/legal confirmation.
- Full UI feature sections 4.1–4.16, all dialogs, all routes, all role-specific dead buttons.
- Backend full endpoint permission audit, request IDs, rate-limit acceptance, live reconnect refetch, versioned migrations/automatic backup.
- Acceptance 50 simultaneous orders, 2-second Kitchen/Delivery sync, forged licence, restore identical totals on clean machine.

## Exact files changed in continuation

`server/db.js`, `server/seed.js`, `server/auth.js`, `server/order-status.js`, `server/sync.js`, `server/routes/admin.js`, `server/routes/public.js`, `src/pages/RevenueAnalytics.jsx`, `src/pages/PublicMenu.jsx`, `src/pages/Dashboard.jsx`, `src/pages/DeliveryHub.jsx`, `src/pages/QRStudio.jsx`, `src/pages/SettingsSaaS.jsx`, `tests/tableflow.test.mjs`, `package.json`, `package-lock.json`, `scripts/crawl.mjs`, `crawl/findings.csv`, `crawl/screenshots/*`.

## Continuation fixes (31 Dec 2026)

- Added an additive database migration that forces open/pending bills off service charge, preserves paid bills, and adds a protection trigger for future inserts.
- Added a partial unique index for order request IDs and moved public/admin deduplication before order/bill creation.
- Added public and admin request-ID propagation.
- Added server-side Regular-GST GSTIN validation.
- Bills default to today and now have Today, Yesterday, 7-day, Month, All ranges plus filtered CSV export.
- Settings now opens on Profile, removes duplicate opening-hours text, uses a generated opening-hours summary, and renames the relay field.
- Waiter and Kitchen roles receive role-focused sidebars and default landing routes.
- Replaced the Waiter "Full POS" bell icon with a grid icon.
- Test fixtures are rerunnable: stale, recovery, and day-close fixtures use unique values.

New continuation commit: `c7effd8`.
Test cleanup commit: `3d7599a`.
Day-close rerun commit: `a33334b`.

Final verification: `npm test` = 23/23 passing on the supplied test-copy DB; `npm run build -- --logLevel error` = passed; test-copy SQLite `PRAGMA integrity_check` = `ok`.

## Final storefront and format fixes (31 Dec 2026)
- Shared elapsed and date/time formatting now uses `dd/mm/yyyy, HH:mm` and replaces 7+ day elapsed labels with actual dates.
- Kitchen handed-off labels now distinguish dine-in served, delivery out-for-delivery, and pickup picked-up.
- Delivery storefront cards now show Spicy tags and the mobile field has a visible label. The submit button explains when an empty cart prevents placement.
