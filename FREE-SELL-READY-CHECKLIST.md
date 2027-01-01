# Free-Only Sell-Ready Checklist

## Zero-cost deployment

- [ ] Free Vercel project deployed
- [ ] Free Neon database created
- [x] `NEON_DATABASE_URL` set (connection test still required)
- [x] Cloudflare Turnstile `TURNSTILE_SECRET_KEY` set in Vercel (owner confirmed)
- [x] Turnstile allowed hostnames set, including `localhost` and `127.0.0.1`
- [x] `VITE_TURNSTILE_SITE_KEY` set in Vercel (owner confirmed)
- [ ] GitHub Actions `VITE_TURNSTILE_SITE_KEY` repository variable set for release builds
- [x] Full dependency audit reports zero vulnerabilities
- [ ] Per-tenant relay and backup secrets provisioned by first-run setup
- [ ] Public Vercel URL recorded
- [ ] Local Settings cloud sync endpoint configured
- [ ] Local Settings backup endpoint configured
- [ ] Public snapshot synced
- [ ] Cross-tenant snapshot/order/backup isolation tests pass
- [ ] Provisioning rate-limit and proof-of-possession tests pass
- [ ] Online delivery/pickup storefront tested from a real phone
- [ ] Online table QR tested from a real phone
- [ ] Online order appears locally within 15 seconds
- [ ] Local status appears on public tracking
- [ ] Online backup upload tested
- [ ] Online backup restore tested
- [ ] Wrong secret refused
- [ ] Shared global relay/backup secrets are not used
- [ ] Local encrypted backups and tenant credentials are backed up securely

## Product safety

- [ ] Paid-bill refund record required
- [ ] Manager approval required
- [ ] Refund reason required
- [ ] Refund amount/method/reference recorded
- [ ] Day close counted cash required
- [ ] Duplicate day close refused
- [ ] Order lifecycle skips refused
- [ ] Cancellation reason required
- [ ] Old table session refused
- [ ] Permanent table QR creates new cloud session
- [ ] UPI remains unpaid until staff confirm
- [ ] Kitchen and Delivery use one status
- [ ] No automatic order completion
- [ ] Stale orders review-only
- [ ] Existing duplicate order numbers untouched
- [ ] Existing voided/missing bills untouched

## Commercial readiness

- [ ] Free public Vercel URL included in customer onboarding
- [ ] Customer support contact documented
- [ ] Recovery secret procedure documented
- [ ] Backup restore procedure documented
- [ ] Privacy notice prepared
- [ ] Terms prepared
- [ ] Accountant confirmation for GST/invoice numbering
- [ ] Licence activation tested
- [ ] Forged licence refused
- [ ] Old licence compatibility reported
- [ ] Installer final SHA-256 recorded
- [ ] Clean Windows 10 test
- [ ] Clean Windows 11 test
- [ ] Upgrade over 1.0.0 test
- [ ] Uninstall test
- [ ] Real phone test
- [ ] Real printer test
- [ ] Firewall prompt test
- [ ] No-internet local POS test
- [ ] Free-tier usage limits documented
