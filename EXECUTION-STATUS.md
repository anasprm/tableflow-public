# TableFlow Improvement Plan Execution Status

## Executed and verified

- P0 read-only recovery audit is available as `npm run audit:data`.
- P0 audit refuses to open the default database unless `DB_PATH` is supplied.
- P0 paid-bill voiding requires reason and refund details.
- P0 day close rejects missing counted cash and duplicate dates.
- P1 API responses include a request ID and retry guidance.
- P1 public mutation buckets limit repeated public/auth mutations.
- P1 order, invoice, stock, and session protections are covered by tests.
- P2 order status transitions reject skips and require cancellation reasons.
- P2 Kitchen and Delivery use canonical status derivation.
- P3 role-specific navigation and direct-route guards are in place.
- P3 Kitchen and Waiter receive role-focused landing behavior.
- P3 an offline workspace banner is shown.
- P3 live dashboard attention cards are compact and bounded.
- P4 role guards apply to Revenue, Settings, and CCTV.
- P4 Bills, Settings, QR, dates, delivery cards, and phone labels have partial or complete fixes.
- P5 test suite: 24/24 passing.
- P5 production build: passed.
- P5 route crawl: 284 pages across roles and sizes.
- P5 route crawl: 0 horizontal overflow pages.
- P5 read-only test database integrity: `ok`.
- P5 read-only recovery audit: completed without record mutation.

## Crawl classification

- 33 console-error rows are mainly SSE/page lifecycle 404 or 403 resource messages.
- 210 failed-request rows are mostly SSE `ERR_ABORTED` during context teardown or navigation.
- 403 findings correspond to role-restricted routes and APIs.
- No route crawl row reported horizontal overflow.
- Full mutation-dialog interaction remains untested.

## Owner-only / externally blocked

- Recover INV-2612-1556 to 1559 only from a verified backup.
- Verify and review stale KOT-102/KOT-103 evidence.
- Verify audit evidence for bulk KOT-760/1002/1003/1004 Served changes.
- Generate and deploy an Ed25519 licence keypair while preserving old keys.
- Test clean Windows 10/11 install, upgrade, uninstall, firewall, QR phone access, and printer.
- Test the final installer with a real clean Windows PC and real phone/printer.
- Purchase and configure code-signing, domain, hosting, and production HTTPS.
- Obtain accountant and legal confirmation.
- Confirm the production network address reservation.

## Not falsely marked complete

- Real-data recovery
- Real desktop and external-device verification
- Final installer SHA-256
- Production licence key replacement
- Accountant/legal confirmation
- A complete mutation-level dialog crawl
