import {
  pgTable,
  serial,
  bigint,
  integer,
  numeric,
  text,
  timestamp,
  uniqueIndex,
} from "drizzle-orm/pg-core";
import { usersTable } from "./users";

/**
 * A referral reward earned by a referrer when a friend they invited spends at
 * least the configured minimum. One reward per (referrer, referred) pair.
 *
 * Lifecycle of `status`:
 * - `earned`: available to discount the referrer's next purchase.
 * - `reserved`: locked to a specific pending `crypto_payments` invoice
 *   (`reservedPaymentId`) while that invoice awaits payment.
 * - `redeemed`: consumed by a paid order (`redeemedOrderId`).
 *
 * `rewardPercent` is snapshotted at grant time so changing the admin-configured
 * percent later does not alter already-earned rewards.
 */
export const referralRewardsTable = pgTable(
  "referral_rewards",
  {
    id: serial("id").primaryKey(),
    referrerTelegramId: bigint("referrer_telegram_id", { mode: "number" })
      .notNull()
      .references(() => usersTable.telegramId, { onDelete: "cascade" }),
    referredTelegramId: bigint("referred_telegram_id", { mode: "number" })
      .notNull()
      .references(() => usersTable.telegramId, { onDelete: "cascade" }),
    rewardPercent: numeric("reward_percent", { precision: 5, scale: 2 }).notNull(),
    /** earned | reserved | redeemed */
    status: text("status").notNull().default("earned"),
    reservedPaymentId: integer("reserved_payment_id"),
    redeemedOrderId: integer("redeemed_order_id"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    redeemedAt: timestamp("redeemed_at", { withTimezone: true }),
  },
  (t) => [
    // At most one reward per referred friend, so a friend can never earn their
    // referrer more than one reward no matter how much they buy.
    uniqueIndex("referral_rewards_pair_uq").on(t.referrerTelegramId, t.referredTelegramId),
  ],
);

export type ReferralReward = typeof referralRewardsTable.$inferSelect;
