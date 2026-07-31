# Feature Details

## Pay-to-Reveal Location

A drop's physical location (`address`, `locationPhoto`, `lat`, `lng`) is hidden until entitled. Enforced server-side in `products.ts`: `toProductDto(row, locationUnlocked)` omits those 4 fields and sets `locationUnlocked:false` when locked. `isLocationUnlocked(req, productId)` returns true for an admin session OR a Telegram user with an existing `orders` row for that product. Catalog `GET /products` unlocks for admin only; `GET /products/:id` runs the full check. Frontend `ProductDetail` renders map/address only when `locationUnlocked`; `handlePaid` invalidates the product query so the location reveals right after payment.

In the OpenAPI Product schema these 4 fields are OPTIONAL and `locationUnlocked` is REQUIRED.

## Feature Flags

`settings` table keys prefixed `feature:` store `{enabled: boolean}` JSON. `isFeatureEnabled(key)` defaults to `true` when no row exists, so new deployments run fully featured. Admin "Features" tab (main admin only) lists 12 flags across 5 groups (catalog/payments/social/admin/security) with toggles. Disabling a flag → route returns 403 `code:"feature_disabled"`; frontend hides the corresponding UI.

## Discount Codes

Admin CRUD + enable/disable (`/discounts`), public advisory `GET /discounts/validate/:code`. Authoritative usage claim happens at purchase time via a single guarded atomic UPDATE (active + not expired + under maxUses + increment) preventing races. Product base `discountPercent` and code percent stack.

## Referral System (Cash)

Each Telegram user gets a stable referral code + `t.me/<bot>?startapp=<code>` deep link. A new user's `start_param` is resolved once at `/auth/telegram` and stored as `referredBy` (guarded, never overwritten). The referrer earns `rewardPercent` (admin-configurable, default 10%) of every referred friend's product purchase in CASH — credited to their wallet balance IMMEDIATELY, inside the order-creation transaction. Never on top-ups, no minimum threshold. Config (`rewardPercent` only) in `settings`, editable in the Referrals tab (`PUT /settings/referral`).

The old `referral_rewards` table, `minPurchaseUsd`, and reserve/redeem/release discount lifecycle are RETIRED.

## Free Welcome Drop (Newcomer Free Drop)

**Feature flag:** `newcomer_free_drop` (admin "Features" tab → social group). Disabled by default.

**How it works:**
- Admin marks individual products as newcomer-eligible (`isNewcomerEligible` toggle on the product edit form).
- A user is a "newcomer" if they have zero prior purchases (`orders` rows) in the DB.
- `computeUserCanClaim(req)` checks: feature enabled + user is a newcomer + user has no prior free claim in `free_claims`.
- `POST /products/:id/claim-free` enforces all guards atomically in a DB transaction: feature flag, newcomer check, per-user dedup, quantity, and global quota. Returns `{success, purchaseId}`.
- **Global quota:** stored as `newcomer:quota` integer in `settings` (0 = unlimited). Managed via `GET/PUT /settings/newcomer-quota` (main admin only). Quota panel appears in the Features tab only when the feature is enabled.
- `toProductDto` gains `freeClaimable` (boolean — true only for buyer who can claim) and `freeClaimCount` (integer — for admin context, count of claims on that product).

**Catalog badge:** cards with `freeClaimable === true` show a green "🎁 FREE" badge (top-left).

**ProductDetail UX:** when `freeClaimable`, the network selector, buy button, and balance button are hidden; only the "🎁 Claim free drop" button is shown.

**Admin surfaces:**
- Stats tab: "Free claims" stat card (shown only when > 0).
- Product list row: green "🎁 N" badge when `freeClaimCount > 0`.
- Features tab: quota number input appears below the toggle list when `newcomer_free_drop` is enabled.

**Error codes returned by claim-free:**
- `feature_disabled` — feature flag is off.
- `not_newcomer` — user already has at least one purchase.
- `already_claimed` — user already has a free claim row.
- `quota_exhausted` — global quota has been reached.
- `soldout` — product has no remaining stock.

## Notifications

`users.notificationsEnabled` column (boolean, default false). On first login a bottom-sheet consent dialog appears; "Дозволити" calls `PATCH /me/notifications`; "Пізніше" stores the choice in localStorage (key `pikadrop-notif-asked-{telegramId}`) and never re-asks. Subscribed non-banned users receive bot messages via broadcasts and auto-notify.

**Auto-notify on publish:** when a product's `status` changes to `published` via `PATCH /products/:id`, the server checks the `auto_notify_new_product` feature flag and sends a Telegram message to every subscribed non-banned user.

**Manual broadcast:** `POST /admin/broadcast` sends an HTML Telegram message to all subscribed users or a single `targetTelegramId`. Returns `{sent, failed, total}`. Respects the `broadcast` feature flag.

## Support Requests + Bot Admin

Users file requests via the bot (`support_requests` table). Admins review them in the web Support tab (`GET/PATCH /support-requests`) AND via the bot (`/requests`, `/resolve N`). Per-user conversation state lives in `bot_pending` (30-min TTL).

## Telegram Webhook Idempotency

Telegram redelivers updates (same `update_id`) until it gets 200. The webhook dedups via a lease-based claim in `bot_processed_updates` (`update_id` PK, `status`, `claimed_at`): claim → mark `done` on success, DELETE + return 500 on failure so Telegram retries. Stale `processing` leases (crashed attempt) are reclaimed after 5 min. `pre_checkout_query` is never claimed (must answer in ~10s). Money paths keep their own `telegram_payment_charge_id` UNIQUE guard too.

## Product Numeric Fields

`price`, `weight`, `dimensions`, `lat`, `lng` are stored as Postgres `numeric` (Drizzle maps to string) but exposed as `number` over the API. Routes must convert JS numbers to strings on insert/update.

## Cascading Location Filters

Country → city → district filters enforced in both the admin panel forms and the catalog filters.

## Wishlist

Client-only (localStorage via zustand), not backed by the API.

## Review Photos

Buyers can attach up to 3 photos when submitting a review. Photos are uploaded to object storage under the `reviews/` prefix via the existing `/api/storage/upload-url` route (now accessible to regular users via `requireUserOrAdmin` instead of `requireAdmin`).

**Schema:** `reviews.photos text[] NOT NULL DEFAULT '{}'` — new column alongside the legacy `reviews.photo text` (single-URL, kept for backward compatibility with older rows).

**OpenAPI:** `Review` and `ReviewInput` both carry `photos?: string[]` (maxItems: 3). Codegen re-run after spec change.

**API:** `GET /products/:id/reviews` returns the `photos` array; `POST /products/:id/reviews` accepts it and writes to the column.

**Frontend (`ProductDetail.tsx`):**
- Review form: camera-icon button opens `<input type="file" accept="image/*" multiple>` (hidden), uploads files in sequence via `useUpload`, shows 64×64 thumbnail tiles with an × remove button; button is disabled during upload and disappears once 3 photos are attached.
- Review list: if `r.photos.length > 0` renders a flex-wrapped thumbnail strip; falls back to the legacy `r.photo` URL if `photos` is empty.

**i18n:** `product.addPhoto`, `product.uploading`, `product.photoLimit` keys added for all 8 languages (en, uk, ru, es, fr, pl, zh, hi).
