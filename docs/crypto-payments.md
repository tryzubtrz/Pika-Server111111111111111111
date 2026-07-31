# Crypto Payments (TON + TRON)

## Overview

Two active buy methods: USDT on **TON** or USDT on **TRON (TRC-20)**. The buyer picks a network on the product page (defaults to TRON). The bot NEVER holds wallet keys — both ledgers are public and read-only.

## Invoice Creation

`POST /products/:id/create-crypto-invoice` branches on `body.network`:
- Computes USDT amount (fiat→USD via open.er-api.com, USDT≈USD)
- Inserts a `pending` row in `crypto_payments` with a unique buyer-facing code (`PIKA-XXXXXX`) and a 60-min expiry (`PAYMENT_WINDOW_MINUTES=60`)
- Returns `{address, amount, code, network, expiresAt, fiatAmount, fiatCurrency}`

Anti-spam caps: `MAX_ACTIVE_PENDING_INVOICES=3` (→ 429 `too_many_pending`) and `MAX_INVOICES_PER_WINDOW=6` per 10 min (→ 429 `rate_limited`). Admins bypass both.

## TON Poller

`tonPoller.ts` (15s interval, scoped to `network='ton'`): reads incoming USDT jetton transfers from public tonapi.io, matches by `code` (transfer comment) + amount (0.01 USDT tolerance). USDT jetton master: `EQCxE6mUtQJKFnGfaROTKOt1lZbDiiX1kCixRv7Nw2Id_sDs` (6 decimals). Optional `TONAPI_KEY` for higher rate limits. Receiving address in `settings` key `ton_receiving_address`, seeded from `TON_RECEIVING_ADDRESS` env on boot, editable via `PUT /settings/ton-address`.

## TRON Poller

`tronPoller.ts` (15s interval, scoped to `network='tron'`): TRON has NO memo/comment field, so `pickUniqueTronAmount` adds a sub-cent micro-tail making each pending amount globally unique. Matches by EXACT amount alone. **Never collapse `pickUniqueTronAmount` back to a plain rounded amount.** Optional `TRONGRID_API_KEY`. Receiving address in `settings` key `tron_receiving_address`, seeded from `TRON_RECEIVING_ADDRESS`.

## Finalization

Both pollers call `finalizePaidOrder` (idempotent on the on-chain tx hash via `orders.crypto_payment_uuid` UNIQUE). The on-chain transfer is the ONLY proof of payment — nothing from the client is trusted.

Buyer's `CryptoPaymentSheet` polls `GET /crypto-payments/:code` and auto-confirms once status = `paid`.

## Invoice Resume & Re-open

- **Awaiting (not yet expired):** My Purchases shows "Finish payment" which RE-OPENS the same invoice client-side (no new row — avoids the anti-spam cap).
- **Expired (unpaid):** `POST /crypto-payments/:code/extend` (`routes/crypto.ts`) revives it: ownership check (buyer TG/email id), 409 if already paid, product no longer buyable, or invoice is still active (`not_expired` — extend is EXPIRED-ONLY so the deadline can't be refreshed indefinitely), same anti-spam gate as creation, then sets `status='pending'` + fresh 60-min `expiresAt` keeping the SAME code and amount. TRON caveat: the pending-amount unique index may now collide with another pending invoice — on a 23505 the route re-picks a fresh micro-tail via `pickUniqueTronAmount` (never a plain rounded amount). Frontend: "Retry payment" button on expired purchases in My Purchases opens the payment sheet with the refreshed invoice.

## Internal USD Wallet

Every Telegram user has `balanceUsd`. `lib/wallet.ts` owns atomic ledger ops with `wallet_transactions` audit rows.

1. **Top up** — `POST /wallet/topup` creates a crypto invoice with `purpose='topup'`; the same TON/TRON pollers route topups to `creditTopup`. `GET /me/wallet` also returns `topups` — the user's top-up invoice history (last 50) with status `pending`/`paid`/`expired` (pending past `expiresAt` is reported as `expired`). Unpaid items carry resume data: `code` (pending AND expired), plus `amountUsdt` + `address` while still active. The Wallet page uses this to RE-OPEN a pending top-up in the payment sheet (same code/amount — never a new invoice, which would hit the pending cap) and to offer "Retry payment" on expired ones via `POST /crypto-payments/{code}/extend` (works for topups too — `productId` is null so the product-availability check is skipped).
2. **Spend** — `POST /products/:id/pay-with-balance`: one atomic transaction — debit + stock decrement + order insert + referral credit.
3. **Withdraw** — `POST /wallet/withdraw` debits immediately and records a `pending` `withdrawal_requests` row. Withdrawals are **MANUAL** (no keys held). Main admin marks paid (requires on-chain `txHash`) or rejected (auto-refunds balance) in the Withdrawals tab. `MIN_TOPUP_USD`=1, `MIN_WITHDRAWAL_USD`=10.
4. **Admin summary** — `GET /wallet/summary` (`requireMainAdmin`) returns the total of all user balances (Telegram + email users), the count of users with a positive balance, and the sum/count of pending withdrawals. Shown as a card at the top of the admin Wallet tab.

## Telegram Payments (built, not wired to UI)

Backend intact but the frontend no longer calls it (crypto is the active method). `POST /products/:id/create-invoice` → `openInvoice`. Finalized server-side on a verified `successful_payment` webhook. Requires `TELEGRAM_PAYMENT_PROVIDER_TOKEN`; missing token yields a clean 502.
