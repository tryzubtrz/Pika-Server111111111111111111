import { pgTable, serial, integer, bigint, text, numeric, timestamp } from "drizzle-orm/pg-core";
import { productsTable } from "./products";
import { usersTable } from "./users";
import { emailUsersTable } from "./emailUsers";

export const ordersTable = pgTable("orders", {
  id: serial("id").primaryKey(),
  productId: integer("product_id")
    .notNull()
    .references(() => productsTable.id, { onDelete: "cascade" }),
  productTitle: text("product_title").notNull(),
  buyerTelegramId: bigint("buyer_telegram_id", { mode: "number" }).references(
    () => usersTable.telegramId,
    { onDelete: "set null" },
  ),
  buyerUsername: text("buyer_username"),
  buyerFirstName: text("buyer_first_name"),
  buyerEmailUserId: integer("buyer_email_user_id").references(() => emailUsersTable.id, { onDelete: "set null" }),
  pricePaid: numeric("price_paid", { precision: 10, scale: 2 }).notNull(),
  currency: text("currency").notNull().default("USD"),
  /** Amount actually paid, expressed in USD (≈ USDT for crypto orders). Used for
   * the referral min-purchase threshold. Null for legacy/non-USD-tracked orders. */
  amountUsd: numeric("amount_usd", { precision: 12, scale: 2 }),
  paymentMethod: text("payment_method").notNull().default("telegram"),
  telegramPaymentChargeId: text("telegram_payment_charge_id").unique(),
  providerPaymentChargeId: text("provider_payment_charge_id"),
  cryptoPaymentUuid: text("crypto_payment_uuid").unique(),
  /** When the 24h pickup reminder was sent to the buyer (prevents duplicate reminders). */
  pickupReminderSentAt: timestamp("pickup_reminder_sent_at", { withTimezone: true }),
  /** How many times the pickup reminder delivery was attempted (caps at 3 to avoid infinite retries) */
  reminderAttempts: integer("reminder_attempts").notNull().default(0),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export type Order = typeof ordersTable.$inferSelect;
