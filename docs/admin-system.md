# Admin System

## Roles Overview

Three tiers: **main admin** (full access), **sales admin** (catalog/pricing/publishing, never sees stash location), **location admin** (field placer: photos + GPS only, sees only their own placed items).

Sub-admins carry `admins.role` = `sales` | `location` | `both`. `both` passes BOTH the sales and location gates (`requireRole` lets it through either) and the frontend renders the sales tabs plus an extra "my placements" tab. Enforcement in `middlewares/adminAuth.ts`: `requireSalesAdmin`, `requireLocationAdmin`, `requireMainAdmin`. Use `requireSalesAdmin` (NOT `requireAdmin`) for all owner/sales routes — `requireAdmin` would let a location admin through. The object-storage upload route stays on `requireAdmin` so location admins can upload photos.

**Creation is Telegram-ID-only:** `POST /admin-accounts` takes `{telegramId, role}` — no username/password. `admins.username` and `admins.passwordHash` are now nullable (legacy accounts keep theirs; password login still works only for them). New sub-admins log in via the in-app OTP button. `PATCH /admin-accounts/:id` can switch `role` at any time. Duplicate `telegramId` → 409.

**Buyer-privacy rule (owner-only data):** everything that reveals buyer identity or purchase volumes is gated `requireMainAdmin`, NOT `requireSalesAdmin`: `/users*` (incl. ban/unban), `/orders*`, `/delivery-requests` (admin GET/PATCH), `/stats/*`. The matching Admin tabs (Stats, Orders, Users, Delivery) render only when `session.isMain`. `GET /leaderboard` is OWNER-ONLY (403 for everyone else — main-admin session or the owner's Telegram account); the frontend hides the nav item and bounces non-owners off the page.

**Admin nav gating:** the user session (`GET /auth/user-session`) includes `isAdmin` — true if the user is the owner OR has an active `admins`-table row for their Telegram ID. `Layout.tsx` shows the Admin bottom-nav item only when `tgUser.isAdmin`; regular users never see it (the admin panel itself is still password-protected regardless).

## Product Lifecycle

`placed` → (`rework` ↔ `placed`, with sales comment) → `published` → `sold`. Buyers see ONLY `published`. A sales PATCH strips stash fields (`address/lat/lng/locationPhoto/locationPhotos/placementNote`) for non-main callers so sales edits never wipe location-admin metadata.

## Session Cookie

Cookie `pikadrop_admin_session` (signed with `SESSION_SECRET`) is identity-bearing: value is `"main"` or `"sub:<id>"`. `requireAdmin` re-checks `admins.isActive` from the DB per request, so disabling a sub-admin locks them out immediately even with a live cookie.

## Sub-Admin Lockout

3 consecutive failed logins → `isActive = false` via a single atomic `UPDATE` (prevents concurrent-request race). While locked, `/admin/login` returns 403 even with the correct password. A successful login resets the counter; main admin re-enabling the account (`PATCH /admin-accounts/:id`) also resets it to 0. `AdminSession` carries `locked`/`attemptsLeft` so the login screen shows a "locked — ask the main admin" message.

## Main Admin One-Time Password

No static password. The owner triggers a password via the Telegram bot (persistent "🔐 Отримати пароль" button or `/password`, gated by `OWNER_TELEGRAM_ID`). Valid for 1 minute AND single-use. Hash + expiry live in ONE `settings` row (`temp_admin_password` = `"<sha256>:<expiresAtMs>"`). `verifyTempPassword` (`lib/adminPassword.ts`) consumes it atomically via `SELECT … FOR UPDATE` — timing-safe compare, delete on success/expiry, row kept for retry on a wrong-but-unexpired guess. Plaintext delivered to owner's private chat only.

## Login CAPTCHA

`GET /admin/captcha` returns `{token, svg}`. Stateless — answer + expiry bound into an HMAC token, nothing stored server-side (`lib/captcha.ts`). Wrong/expired CAPTCHA returns 400 `code:"captcha"` before the password is ever checked.

**Critical:** `svg-captcha` loads its font via `__dirname` at module load, which esbuild bundling breaks (`ENOENT fonts/Comismsh.ttf`). It MUST stay in the esbuild `external` list (`build.mjs`).

## Bot Sub-Admin Login

LEGACY (accounts that still have a username/password): sub-admins authenticate in the bot with their SAME MiniApp username+password via `/login` (private chat only). This links their Telegram id to the `admins.telegramId` column. ALWAYS goes through the single shared `verifySubAdminLogin` (`lib/subAdminLogin.ts`) — never re-implement the password check inline, or the 3-strike lockout won't apply.

## Sub-Admin OTP In-App

Linked sub-admins (row in `admins` with matching `telegramId`, active) can also get a one-time code directly in the Mini App: `POST /admin/otp-eligible` checks eligibility from `initData`, `POST /admin/generate-otp` (initData-validated, reuses `requestOtp` from `lib/subAdminLogin.ts`) returns the plaintext OTP in the response (works in dev where the bot webhook is prod-only). OTP TTL 2 min, request cooldown returns 429. Because the code is returned in the response body, `generate-otp` requires FRESH `initData` (auth_date ≤ 5 min, vs the default 24h) — a replayed old initData cannot mint a live code; the user just reopens the Mini App if it errors.

## Login Page UX (identity-aware)

`AdminLogin` (`pages/Admin.tsx`) decides what to render from the caller's identity — no more all-flows-at-once form:

- **Eligible sub-admin** (`otp-eligible` true): ONLY the OTP flow. Two buttons — "Show code here" (`generate-otp`, code displayed inline right above the input) and "Send code to Telegram" (`request-otp`, bot DM). Both lead to the same 6-digit input → `verify-otp`. No username/password/captcha at all.
- **Owner** (`tgUser.isOwner`): a "Get one-time password" button (`generate-owner-password`) that AUTO-FILLS the password field, plus the CAPTCHA (labeled "anti-bot check") → `POST /admin/login` without username. No username field.
- **Everyone else**: "not registered as admin" note + a small "Sign in with username and password" link that reveals the legacy username+password+captcha form (legacy accounts only).

The header `OwnerPasswordButton` is now OWNER-ONLY — sub-admins get their code directly on the login page, so the old confusing "code shown in a dialog with nowhere to enter it" path is gone.

## Image URLs

Every buyer/admin image `src` goes through `storageUrl()` in `lib/utils.ts` (maps `/objects/...` → `/api/storage/objects/...`; legacy absolute/`/seed/` URLs pass through).
