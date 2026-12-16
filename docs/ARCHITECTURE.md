# Architecture notes

## Tenancy and security
- Every tenant table has `business_id`. RLS is enabled **and forced** on all tables. Reads: active members of the business. Writes: by named permission (`has_permission(business_id, 'products.manage')`).
- **Composite foreign keys** `(child_id, business_id) → parent(id, business_id)` make it impossible for a row to reference another tenant's data, even if a UUID leaks.
- Financial and stock tables (`sales`, `payments`, `inventory`, `stock_movements`, `shifts`, …) are **SELECT-only for API roles**. They change only through SECURITY DEFINER functions (Phases 2–3). `stock_movements` and `audit_logs` are append-only (trigger-enforced).
- The stock-ledger trigger serialises updates per inventory row and rejects negative stock unless `business_settings.allow_negative_stock` is on, or the movement carries `allow_negative` (used only to reconcile offline sales).
- Owner safeguards: only owners assign or change owners; a business always keeps one active owner. Currency is locked once prices, sales or expenses exist.
- Server actions re-validate all input with Zod and treat "RLS filtered every row" as a permission error. The UI hides actions a user cannot perform, but the database is the authority.

## Money
Integer minor units (thebe/cents) everywhere. No floats. Tax rates are owner-configured data (`business_settings.tax_rates`), never constants.

## `complete_sale` contract (implemented, migration 0005, 40 SQL assertions)
One transactional Postgres function. Input: `client_sale_id` (UUID made on the device), branch/terminal/shift, lines `{variant_id, qty, discount?}`, payments `[{method, amount, reference?}]`, customer, `offline_created_at?`.
The server re-reads prices, tax and customer discount and never trusts client totals. It writes `sales`, `sale_items`, `payments`, `stock_movements`, loyalty, cash movements and audit rows in one transaction.
Idempotency: unique `(business_id, client_sale_id)` plus `synchronization_records`, so a retry returns the original result (`duplicate`) instead of creating a second sale.

## Offline stock rule (agreed in planning)
Local stock is advisory (last-synced quantity minus this device's pending sales). The server is authoritative. If an offline sale syncs and stock is insufficient, the sale **is still recorded** (the goods already left), flagged `stock_conflict`; stock goes negative through the explicit `allow_negative` movement and a manager reconciliation alert is raised. Online checkout never does this.

## Payments
A `PaymentProvider` interface (Phase 3) with `mode: test | live` from `business_settings.payment_mode`. Mobile-money payments stay `pending` until confirmed by a provider webhook or an authorised user. Nothing is auto-marked successful; test-mode records are flagged `is_test` and labelled on receipts.

## Offline selling (migration 0006 + `src/lib/offline` + `public/sw.js`)
**On the device:** a Dexie (IndexedDB) database holds (a) a per-branch snapshot of products, prices, stock, tax settings and customers, saved every time the checkout loads online, and (b) the **outbox**: every sale made without a confirmed server response.
A sale is queued when the device is offline, when the request throws (connection lost mid-request), or when the server says "retry later" (e.g. session expired). It is never deleted by syncing.
**Sync:** `syncOutbox` runs when the app opens, when the connection returns, every 30 s, and on "Sync now". It sends oldest first, one at a time, under a lock (also across tabs). Outcomes: *confirmed* (kept, with the server receipt number), *network/retryable* (stays pending, run stops), *rejected* (server refused: kept with the reason, retry/export/discard offered; discard needs an explicit confirmation). Sales belong to the signed-in user who made them; another user on the same device cannot send them.
**Why duplicates cannot happen:** each sale has a `client_sale_id` generated when the sale starts. `complete_sale` is idempotent on it, so a retry after a lost response, a crash mid-sync, an online attempt later retried through the offline path, or two tabs syncing, all return the original sale.
**Server side (`sync_offline_sale`):** records the sale dated when it really happened (`completed_at = offline_created_at`; accepted window: up to 45 days back, no future), uses **server** prices, and compares with the total the till showed. A different total, or stock the server did not have, marks the sync record `conflict`. The sale stays recorded. Managers see these on Dashboard and **Stock → Sync issues** and mark them reviewed (audited).
**Multi-device stock:** the displayed offline stock is advisory = last synced quantity minus this device's own unsent sales. Other devices' sales are not visible until sync, so two devices can both sell the last unit; the second is recorded, flagged, and stock shows negative until counted.
**Service worker:** caches only static files and two data-free shells (`/pos-offline`, `/offline`); `/pos` navigations fall back to the offline checkout when the network fails. It never caches data pages, API calls or server actions. It is registered in production builds only. Product/customer data in IndexedDB is removed on sign-out; **unsynced sales are kept**.
**Limits:** syncing only happens while the app is open (iOS has no background sync). New customers cannot be created offline; a customer's balance and credit limit are checked at sync time and a credit sale over the limit is rejected (kept in the queue). The cached catalogue is capped at 1,500 variants per branch. Unsynced sales live only on that device: clearing browser data or losing the device loses them.

## Phase 3 additions (checkout)
- The browser sends variant ids, quantities, optional discounts and tenders. **Price, tax, cost, customer discount and stock rules come from the database**; client-supplied prices are ignored (tested).
- Tender rules: non-cash tenders (card, mobile money, bank transfer) are **manual**: the cashier attests the external payment happened and must enter its reference. They are stored `provider='manual'`. Cash may exceed what is owed (change). Any unpaid remainder needs a customer and becomes account credit, within the credit limit.
- Real provider integration (M-Pesa, EcoCash) is not built. The `payments.provider` and `provider_payload` columns and `pending` status exist for it.
- `client_sale_id` makes retries safe: the same id returns the original sale. The POS keeps one id per sale until success, so a dropped connection followed by a retry cannot double-charge.
- The screen shows a client-side price preview (`src/lib/pricing.ts`) tested to match the SQL results; the server total is what is recorded.

## Phase 2 additions
- **Cost privacy (fixed):** `product_variants.cost_price` and `sale_items.cost_price` are column-revoked from API roles. Cost is available only through `variant_costs()` (products.manage or finance.view) and aggregate functions. Consequence: **clients must list columns explicitly** on these two tables; `select *` is denied.
- **No embedded PostgREST selects across tenant tables.** Composite tenant FKs create two relationships between many table pairs, which makes embeds ambiguous. Queries fetch related rows separately and join in code.
- **Stock writes** go only through `save_product` (opening stock), `adjust_stock`, `transfer_stock`, `apply_stocktake`, `set_reorder_level`. All check permission, branch access (users tied to one branch cannot touch others), and run in one transaction. "Set exact count" on the adjust screen uses the stocktake path so the read-modify-write is row-locked.
- **`stock_levels` view** (security_invoker) gives one row per active variant per active branch with status `ok | low | out | untracked`. Low = quantity <= per-branch reorder level, else the business default.
- **Amount conventions:** `sale_items.line_total` INCLUDES tax and `tax_amount` is the tax part. Net revenue = `line_total - tax_amount`. Gross profit = net revenue minus `cost_price x quantity`. Net profit estimate = gross profit minus **approved** expenses. Test-mode sales are excluded from the dashboard unless "Include test-mode sales" is ticked. Refunds are not yet netted (Phase 3).
- **Dashboard** days are calendar days in the business timezone; periods over 140 days group by month, over 31 by week.
- **Archive, not delete:** products and categories are archived (hidden, history kept). The database also blocks deleting anything that has stock or sales history.
- A tax rate used by any product cannot be removed from Settings.

## Known limitations
- Stock transfers are immediate (no in-transit/receive step); the `stock_transfers` table is unused so far.
- Barcode scanning with the camera arrives in Phase 6. USB/Bluetooth keyboard-style scanners already work by typing into the barcode field.
- Product CSV/Excel import, barcode label printing and bulk edits are not built yet.
- `cacheComponents` is off by design (see `next.config.ts`).
- UI primitives are hand-written shadcn-style components (the shadcn CLI registry is unreachable from the build environment); they can be swapped for generated ones later.
- The business switcher uses an `active_business` cookie that is re-validated against memberships on every request.
