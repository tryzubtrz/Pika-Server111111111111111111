# PikaDrop

A Telegram Mini App style web marketplace where fans hunt for and buy limited mystery merch drops hidden at real city locations, scavenger-hunt style.

## Run & Operate

- `pnpm --filter @workspace/api-server run dev` — run the API server (port 5000)
- `pnpm --filter @workspace/pikadrop run dev` — run the PikaDrop web frontend
- `pnpm run typecheck` — full typecheck across all packages
- `pnpm run build` — typecheck + build all packages
- `pnpm --filter @workspace/api-spec run codegen` — regenerate API hooks and Zod schemas from the OpenAPI spec
- `pnpm --filter @workspace/db run push` — push DB schema changes (dev only)
- Required env: `DATABASE_URL` — Postgres connection string

## Stack

- pnpm workspaces, Node.js 24, TypeScript 5.9
- API: Express 5
- DB: PostgreSQL + Drizzle ORM
- Validation: Zod (`zod/v4`), `drizzle-zod`
- API codegen: Orval (from OpenAPI spec)
- Frontend: React + Vite, Tailwind, shadcn/ui, zustand (i18n + wishlist persistence), wouter, TanStack Query
- Build: esbuild (CJS bundle)

## Where things live

- `lib/api-spec/openapi.yaml` — source-of-truth API contract
- `lib/db/src/schema/` — Drizzle schema (`locations.ts`, `products.ts`)
- `artifacts/api-server/src/routes/` — Express routes (`locations.ts`, `products.ts`, `stats.ts`, `telegram.ts`, `crypto.ts`, `me.ts`, `settings.ts`, `features.ts`, `broadcast.ts`, `placements.ts`)
- `artifacts/api-server/src/lib/` — business logic: `tonPayments.ts`, `tonPoller.ts`, `tronPayments.ts`, `tronPoller.ts`, `telegramPayments.ts`, `wallet.ts`, `referrals.ts`, `features.ts`, `captcha.ts`, `adminPassword.ts`, `subAdminLogin.ts`
- `artifacts/pikadrop/src/pages/` — frontend pages: `Catalog`, `ProductDetail`, `MyPurchases`, `Referrals`, `Wallet`, `Placements`, `Admin`, `Wishlist`, `LanguageSelect`
- `artifacts/pikadrop/src/components/CryptoPaymentSheet.tsx` — network-aware payment modal
- `artifacts/pikadrop/src/lib/i18n.ts` — 8-language dictionary + zustand store
- `artifacts/pikadrop/src/lib/wishlist.ts` — localStorage-only wishlist store

## Architecture overview

| Topic | Summary | Detail |
|-------|---------|--------|
| Auth & access | Telegram WebApp HMAC auth, mandatory login gate, ban screen | [docs/auth.md](docs/auth.md) |
| Admin system | Main/sales/location roles, OTP password, lockout, CAPTCHA | [docs/admin-system.md](docs/admin-system.md) |
| Crypto payments | TON + TRON on-chain USDT pollers, internal wallet, withdrawals | [docs/crypto-payments.md](docs/crypto-payments.md) |
| Features | Pay-to-reveal, feature flags, discounts, referrals, notifications, support | [docs/features.md](docs/features.md) |

## Product

- Language picker (8 languages) shown once, then persisted.
- Catalog with search, cascading country/city/district filters, price sort, low-stock badges; sold-out products are hidden.
- Product detail: gallery, price w/ discount, hidden location (pay-to-reveal), reviews, TON/TRON network selector, "Buy" opens a USDT payment sheet with 60-min countdown that auto-confirms on-chain.
- Wishlist (localStorage-based favorites).
- My Purchases: paid/awaiting/expired orders with status badges; awaiting orders show "Finish payment" that RE-OPENS the existing invoice (no new invoice created, avoids anti-spam cap).
- Invite page: shareable referral link, invite/reward counts, how-it-works explainer.
- Wallet: balance card, top-up via crypto, withdraw (manual), transaction history.
- Admin panel: product/location CRUD, sales dashboard, placement review (sales ↔ location workflow), users list (click → all purchases), Support tab, Wallet tab (receiving addresses), Features tab, Broadcast tab, Referrals tab.
- Telegram bot: guides users to the Mini App, handles support requests, sub-admin login, and owner one-time password.

## User preferences

_None recorded yet._

## Gotchas

- **After changing the OpenAPI spec**, always rerun `pnpm --filter @workspace/api-spec run codegen` before touching routes or frontend hooks.
- **Telegram webhook is PRODUCTION-ONLY.** `setTelegramWebhook` returns early unless `REPLIT_DEPLOYMENT` is set. Bot flows (password button, /start) do NOT work in the dev preview — test on the published app.
- **TON/TRON pollers** read public ledgers — any running environment with the same receiving addresses will detect payments. Never collapse `pickUniqueTronAmount` to a plain rounded amount (TRON has no memo; the unique micro-tail IS the match key).
- **svg-captcha** MUST stay in the esbuild `external` list (`build.mjs`) — it loads a font via `__dirname` at module load and bundling breaks it with `ENOENT fonts/Comismsh.ttf`.
- **New DB objects** (e.g. new tables/columns) exist in DEV. Production schema is applied automatically by Replit's Publish flow — do NOT hand-apply prod DDL or add startup-time migrations.
- **Product numeric fields** (`price`, `weight`, `dimensions`, `lat`, `lng`) are stored as Postgres `numeric` (string in Drizzle) but exposed as `number` over the API — routes must convert JS numbers to strings on insert/update.
- QR-based physical check-in is future work. Telegram Payments backend is built but not wired to the UI; crypto is the active buy method.

## Pointers

- See the `pnpm-workspace` skill for workspace structure, TypeScript setup, and package details.
- Architecture detail docs: [auth](docs/auth.md) · [admin system](docs/admin-system.md) · [crypto payments](docs/crypto-payments.md) · [features](docs/features.md)

## Docs freshness

When you touch any of the areas below, update the corresponding `docs/` file **in the same task**.

| File(s) you touch | Doc to update |
|---|---|
| `routes/auth.ts`, `telegramAuth.ts`, `requireUserOrAdmin`, `LoginGate`, ban logic, session cookie, `initData` handling | [docs/auth.md](docs/auth.md) |
| `middlewares/adminAuth.ts`, admin roles/middleware, `adminPassword.ts`, `subAdminLogin.ts`, `captcha.ts`, product lifecycle states (`placed`/`rework`/`published`/`sold`), `PATCH /products/:id` stash-strip logic, `storageUrl()` | [docs/admin-system.md](docs/admin-system.md) |
| `tonPoller.ts`, `tronPoller.ts`, `tonPayments.ts`, `tronPayments.ts`, `telegramPayments.ts`, `wallet.ts`, `withdrawal_requests`, invoice creation/resume, `create-crypto-invoice`, `pickUniqueTronAmount` | [docs/crypto-payments.md](docs/crypto-payments.md) |
| Feature flags (`feature:*` settings keys), `discounts`, `referrals.ts`, `broadcast.ts`, `support_requests`, pay-to-reveal (`toProductDto`/`isLocationUnlocked`), notifications (`notificationsEnabled`), wishlist, numeric field coercion | [docs/features.md](docs/features.md) |

**Rule of thumb:** if you add a new route, change a security invariant, modify a poller, or wire a new feature flag — open the matching doc and update it before finishing the task.
