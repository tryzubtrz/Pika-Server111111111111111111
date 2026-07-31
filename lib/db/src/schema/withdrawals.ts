import { pgTable, serial, integer, bigint, text, numeric, timestamp } from "drizzle-orm/pg-core";
import { usersTable } from "./users";
import { emailUsersTable } from "./emailUsers";

/**
 * A user's request to withdraw USD from their wallet balance to a crypto address.
 *
 * Withdrawals are processed MANUALLY by the owner (the server never holds wallet
 * keys). On request the balance is debited immediately (reserved) and a `pending`
 * row is created. The owner sends USDT off-platform and marks the row `paid`
 * (recording the on-chain `txHash`), or `rejected` — which refunds the reserved
 * amount back to the balance via a `withdrawal_refund` wallet transaction.
 */
export const withdrawalRequestsTable = pgTable("withdrawal_requests", {
  id: serial("id").primaryKey(),
  userTelegramId: bigint("user_telegram_id", { mode: "number" })
    .references(() => usersTable.telegramId, { onDelete: "cascade" }),
  emailUserId: integer("email_user_id").references(() => emailUsersTable.id, { onDelete: "set null" }),
  amountUsd: numeric("amount_usd", { precision: 12, scale: 2 }).notNull(),
  /** Destination wallet address the owner pays out to. */
  address: text("address").notNull(),
  /** ton | tron — which chain the payout is on. */
  network: text("network").notNull(),
  /** pending | paid | rejected */
  status: text("status").notNull().default("pending"),
  /** On-chain tx hash of the manual payout, recorded when marked paid. */
  txHash: text("tx_hash"),
  /** Admin note / rejection reason. */
  note: text("note"),
  /** Who processed it: "main" or "sub:<id>". */
  processedBy: text("processed_by"),
  processedAt: timestamp("processed_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export type WithdrawalRequest = typeof withdrawalRequestsTable.$inferSelect;
