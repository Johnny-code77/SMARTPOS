# SMART POS

Point of sale and business management for shops in Lesotho and beyond. Next.js (App Router) + Supabase (Postgres, Auth, Storage).

**Current status: dashboard, products, stock and checkout are built. Not yet run against live Supabase. Read docs/LAUNCH_CHECKLIST.md before taking real money.** See [docs/STATUS.md](docs/STATUS.md) for exactly what is built, tested, and not yet verified.

```bash
npm install
cp .env.example .env.local     # add your Supabase URL + anon key
npm run dev                    # http://localhost:3000
npm test                       # unit tests (Vitest)
npm run db:test                # SQL tests: RLS, ledger, guards (needs local Postgres 15+)
```
Supabase setup: [docs/SETUP.md](docs/SETUP.md). Design decisions: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).
