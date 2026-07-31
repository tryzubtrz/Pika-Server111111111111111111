# Authentication & Access Control

## Auth Modes

A feature flag `auth_mode` (stored in the `settings` table) controls which login methods are active:

| Value | Behaviour |
|---|---|
| `telegram_only` | Only Telegram WebApp login (default). `LoginGate` shows the Telegram-native UI. |
| `email_only` | Only email + password login. Telegram auth endpoint still works server-side for bot flows. |
| `both` | Both methods accepted. `LoginGate` shows email forms; users already inside Telegram are auto-authenticated first. |

Admin can change the mode via `PATCH /settings/auth-mode` (main admin only). Public can read it via `GET /auth/mode`.

## Telegram WebApp Auth

`/auth/telegram` accepts `initData` from `window.Telegram.WebApp`, validates the HMAC-SHA256 hash server-side with `TELEGRAM_BOT_TOKEN`, upserts the user in the `users` table, and sets a signed httpOnly cookie (`pikadrop_user_session`). The frontend auto-authenticates on load when running inside Telegram.

## Email Auth

`email_users` table stores email-registered accounts:
- `email` (unique, lowercase), `passwordHash` (bcrypt), `displayName`, `isVerified`, `verificationCode`/`verificationExpiresAt`, `resetToken`/`resetExpiresAt`, `balanceUsd`.

Email auth routes (all under `/auth`):

| Route | Purpose |
|---|---|
| `POST /auth/register` | Register; sends verification email with 6-digit code. |
| `POST /auth/verify-email` | Verify the 6-digit code; marks user verified and sets session cookie. |
| `POST /auth/login` | Login with email + password (must be verified). Sets session cookie. |
| `POST /auth/logout` | Clears the email session cookie. |
| `POST /auth/forgot-password` | Sends password-reset link via email (token valid 1 h). |
| `POST /auth/reset-password` | Validates token, sets new password. |
| `POST /auth/change-password` | Changes password for authenticated email user. |

Email session cookie: `pikadrop_email_session` (signed httpOnly, 30 days).

Session helpers live in `telegramAuth.ts`: `getEmailUserFromRequest`, `setEmailSession`, `clearEmailSession`. Type: `EmailSessionData { id, email, displayName }`.

## Mandatory Login

Anonymous visitors cannot browse. `LoginGate` gates every non-`/admin` and non-`/reset-password` route. Behaviour depends on auth mode:
- **telegram_only**: shows Telegram reconnect UI.
- **email_only** / **both**: shows email login/register/verify/forgot forms.

Users already in Telegram with a valid session bypass the email form even in `both` mode.

## requireAnyUser / requireUserOrAdmin

`requireAnyUser` (defined in `me.ts`) accepts either a Telegram session OR an email session. `requireUserOrAdmin` (`middlewares/requireAccess.ts`) also accepts both session types plus an admin session.

## Ban Gate

`/auth/me` and `/auth/telegram` return `isBanned`/`bannedReason` read fresh from the DB on every call. The frontend App root renders a `BanScreen` when `isBanned` is true. Email users are not in the `users` table and cannot be banned via the current admin UI.

## LoginGate Timing

`telegramAuth.ts` polls for `initData` every 300 ms up to 6 s. If still missing while inside Telegram, `LoginGate` shows a localized "close and reopen" message with a reload button instead of an infinite spinner. `TelegramAuthContext` exposes `initDataMissing`.

## ResetPassword Page

`/reset-password?token=<token>` is a public page (bypasses LoginGate). It reads the token from the URL, validates it server-side (`POST /auth/reset-password`), and redirects to the main app on success.

## User Avatar

`users.photoUrl` is read from `user.photo_url` in initData and served as `TelegramUser.photoUrl`. `Layout.tsx` renders it as a circular thumbnail in the top bar. Email users have no avatar.
