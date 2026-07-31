import {
  pgTable,
  serial,
  integer,
  bigint,
  text,
  numeric,
  timestamp,
  uniqueIndex,
} from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";
import { productsTable } from "./products";
import { usersTable } from "./users";
import { emailUsersTable } from "./emailUsers";

/**
 * Pending on-chain crypto payment. Created when a buyer starts a purchase.
 *
 * - `network = "ton"`: buyer sends `amountUsdt` USDT (TON) to the owner wallet
 *   with `code` in the transfer comment. Poller matches by `code` + amount.
 * - `network = "tron"`: TRON TRC-20 transfers have NO comment/memo field, so the
 *   poller matches by a UNIQUE exact `amountUsdt` (a tiny per-payment micro-tail
 *   makes each pending amount unique). Buyer must send exactly `amountUsdt`.
 *
 * A read-only poller watches the wallet and finalizes the order on a match. No
 * stock/discount is claimed here — only at finalization.
 */
export const cryptoPaymentsTable = pgTable("crypto_payments", {
  id: serial("id").primaryKey(),
  /** Unique payment code (buyer includes it in the TON transfer comment; used as the status-poll key for both networks). */
  code: text("code").notNull().unique(),
  /** Chain the buyer pays on: "ton" (USDT jetton) or "tron" (USDT TRC-20). */
  network: text("network").notNull().default("ton"),
  /**
   * What this payment funds: "purchase" (buy a specific product → finalizePaidOrder)
   * or "topup" (add USD to the buyer's wallet balance). Topups have no product.
   */
  purpose: text("purpose").notNull().default("purchase"),
  productId: integer("product_id").references(() => productsTable.id, {
    onDelete: "cascade",
  }),
  discountCode: text("discount_code"),
  buyerTelegramId: bigint("buyer_telegram_id", { mode: "number" }).references(
    () => usersTable.telegramId,
    { onDelete: "set null" },
  ),
  buyerUsername: text("buyer_username"),
  buyerFirstName: text("buyer_first_name"),
  buyerEmailUserId: integer("buyer_email_user_id").references(() => emailUsersTable.id, { onDelete: "set null" }),
  /** Exact USDT amount expected (6dp), converted from the fiat price at creation. */
  amountUsdt: numeric("amount_usdt", { precision: 20, scale: 6 }).notNull(),
  /** Original fiat price for the records. */
  fiatAmount: numeric("fiat_amount", { precision: 10, scale: 2 }).notNull(),
  fiatCurrency: text("fiat_currency").notNull(),
  /** Referral discount percent applied to this invoice (0 if none). The specific
   * referral_rewards reserved for this payment are redeemed when it is paid and
   * released back to `earned` if it expires. */
  referralDiscountPercent: numeric("referral_discount_percent", { precision: 5, scale: 2 })
    .notNull()
    .default("0"),
  /** pending | paid | expired */
  status: text("status").notNull().default("pending"),
  /** On-chain tx hash of the matched incoming transfer (once paid). */
  txHash: text("tx_hash"),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  paidAt: timestamp("paid_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [
  // TRON has no memo, so a pending TRON payment is identified solely by its exact
  // amount. This partial unique index makes the DB the source of truth for that
  // uniqueness: two concurrent TRON invoices can never claim the same amount
  // (the second insert fails and the caller retries with a fresh micro-tail).
  // TON is intentionally excluded — TON matches by code, so amount collisions are fine.
  uniqueIndex("crypto_payments_pending_tron_amount_uq")
    .on(t.amountUsdt)
    .where(sql`${t.status} = 'pending' AND ${t.network} = 'tron'`),
  // An on-chain tx hash finalizes exactly ONE order, so it must map to at most one
  // crypto_payments row. This partial unique index makes the DB enforce that: it
  // guarantees the paid-order reconciliation join (orders.crypto_payment_uuid =
  // crypto_payments.tx_hash) can never fan out and misattribute one buyer's
  // payment code/amount to another's order.
  uniqueIndex("crypto_payments_tx_hash_uq")
    .on(t.txHash)
    .where(sql`${t.txHash} IS NOT NULL`),
]);

export type CryptoPayment = typeof cryptoPaymentsTable.$inferSelect;
