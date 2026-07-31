import { pgTable, serial, integer, bigint, text, numeric, timestamp } from "drizzle-orm/pg-core";
import { usersTable } from "./users";
import { emailUsersTable } from "./emailUsers";

/**
 * Append-only ledger of every change to a user's `users.balanceUsd`. One row per
 * balance mutation, written in the SAME transaction as the balance UPDATE so the
 * ledger and the cached balance can never diverge.
 *
 * `amountUsd` is SIGNED: positive credits (referral, topup, withdrawal_refund),
 * negative debits (purchase, withdrawal). `balanceAfter` snapshots the balance
 * right after this entry for easy auditing/display.
 */
export const walletTransactionsTable = pgTable("wallet_transactions", {
  id: serial("id").primaryKey(),
  userTelegramId: bigint("user_telegram_id", { mode: "number" })
    .references(() => usersTable.telegramId, { onDelete: "cascade" }),
  emailUserId: integer("email_user_id").references(() => emailUsersTable.id, { onDelete: "set null" }),
  /** referral | topup | purchase | withdrawal | withdrawal_refund */
  type: text("type").notNull(),
  /** Signed USD delta: + credit, - debit. */
  amountUsd: numeric("amount_usd", { precision: 12, scale: 2 }).notNull(),
  /** Balance immediately after applying this entry. */
  balanceAfter: numeric("balance_after", { precision: 12, scale: 2 }).notNull(),
  /** What this entry references, e.g. "order" | "crypto_payment" | "withdrawal". */
  refType: text("ref_type"),
  refId: text("ref_id"),
  note: text("note"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export type WalletTransaction = typeof walletTransactionsTable.$inferSelect;
