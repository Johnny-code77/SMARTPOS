# Setup

## 1. Create a Supabase project
1. Create a project at supabase.com. Note the **Project URL** and **anon public key** (Settings → API).
2. Authentication → Providers → Email: enable it and turn **Confirm email ON** (required for verified accounts).
3. Authentication → Policies: set **minimum password length to 10**.
4. Authentication → URL Configuration: set **Site URL** to your deployed URL, and add `http://localhost:3000/auth/callback`
   and `https://YOUR-DOMAIN/auth/callback` to **Redirect URLs**.
5. Authentication → Rate limits: keep Supabase's defaults or tighten them. This is the login/recovery rate limiter until Phase 7 adds app-level limits.

## 2. Apply the database
Install the Supabase CLI, link the project, then run `supabase db push`. This applies `supabase/migrations/0001…0006` in order.
Alternatively paste each file into the SQL editor in order. **Never edit an applied migration; add a new one.**
Migrations create two public-read storage buckets: `business-logos` (migration 0002, writes need `settings.manage`) and `product-images` (migration 0004, writes need `products.manage`). Both are 2–3 MB, PNG/JPEG/WebP, and writes are restricted to the business's own folder.

## 3. Configure the app
`cp .env.example .env.local` and fill in the URL and anon key. The anon key is public by design; data is protected by Row Level Security.
**Never** put the service-role key in a `NEXT_PUBLIC_` variable or any client file.

## 4. Run
`npm install && npm run dev`. Register at `/register`, confirm the email, then complete business setup.

## Local tests without Supabase
`npm run db:test` creates a throwaway Postgres database, loads a small shim of Supabase's `auth`/`storage` schemas
(`supabase/tests/00_supabase_shim.sql`, **test-only, never run on a real project**), applies all migrations, and runs
`supabase/tests/10_rls_tests.sql` (169 assertions across tenant isolation, products, stock, cost privacy, dashboard maths, sales and offline sync).

## Before taking real money
New businesses start with `payment_mode = 'test'`: every sale and payment is flagged `is_test`, labelled on the receipt, and excluded from the dashboard.
Switch a business to live only after you have run the checklist in docs/LAUNCH_CHECKLIST.md. There is no screen for this yet; run in the SQL editor:
`update public.business_settings set payment_mode = 'live' where business_id = '<id>';`

## Offline mode needs a production build
The service worker is only registered in production builds. Test offline selling with `npm run build && npm start` (or your deployed site), over HTTPS or on `localhost`. Service workers do not run on plain-HTTP addresses other than localhost.
