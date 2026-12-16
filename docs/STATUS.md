# Status: Phases 1-3 core built, plus offline selling

## Verified here
| Area | Evidence |
|---|---|
| Database (6 migrations): tenancy, RLS, ledger, audit, stock functions, dashboard, cost privacy, `complete_sale` | 169 SQL assertions pass (`npm run db:test`) |
| Sales: server-side pricing, VAT (inclusive/exclusive), discounts, split payments, change, credit limits, loyalty, idempotent retry, offline conflict flagging, permission checks, full rollback on any failure | `supabase/tests/30_sales_tests.sql` |
| Client price preview equals server results | Same expected figures asserted in Vitest and SQL |
| Offline outbox + sync engine (no-loss, retry, rejection, duplicate safety, ordering, locking, per-user) | 13 Vitest tests, on an in-memory IndexedDB |
| Offline sync in the database (backdating, price-mismatch and stock-conflict flagging, retry across online/offline, window limits, review audit) | 21 SQL assertions |
| Service worker rules (what is cached, what is never cached, offline fallbacks) | 7 Vitest tests running the real `public/sw.js` against mocked caches |
| Money, dates/timezones, validators, pricing | 25 Vitest tests pass |
| Type-check, lint, production build | Clean |

## Built but NEVER run end to end (needs live Supabase + a browser)
Every screen: auth, onboarding, settings, dashboard, products, categories, stock, **checkout, receipt printing, and all of offline mode** (service worker registration, installing to the home screen, IndexedDB behaviour on real phones, iOS storage eviction, the hidden-frame warm-up). See docs/LAUNCH_CHECKLIST.md step 10.

## Not built
Refunds/cancellations, shifts and cash drawer, customers list/statements, suppliers and purchasing, expenses screens, reports and exports,
staff invitations, printer configuration and ESC/POS/Bluetooth, mobile-money provider integration, email receipts, barcode camera scanning, Sesotho strings, browser tests, rate limiting.

## Decisions still open
1. Offline stock-conflict rule (record the sale, flag it, allow negative for that sale only).
2. Password policy: 10+ characters with a letter and a number.
3. Test-mode sales excluded from the dashboard by default.
4. Manual (cashier-attested) card/mobile-money/bank tenders are acceptable until provider integrations exist.
