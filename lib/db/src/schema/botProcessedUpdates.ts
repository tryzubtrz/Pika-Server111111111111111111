import { pgTable, bigint, text, timestamp } from "drizzle-orm/pg-core";

/**
 * Idempotency ledger for the Telegram webhook, using lease-based claims.
 *
 * Telegram redelivers a webhook (same `update_id`) whenever it doesn't get a
 * prompt 200, so we must process each update at-most-once for its side effects
 * while never permanently dropping one. Each row is a claim:
 *  - `status = 'processing'` — a delivery is currently handling this update.
 *    `claimedAt` is the lease start; a claim older than the stale window is
 *    assumed to belong to a crashed attempt and may be reclaimed by a retry.
 *  - `status = 'done'` — handling finished; any later delivery is a duplicate
 *    and is ignored.
 */
export const botProcessedUpdatesTable = pgTable("bot_processed_updates", {
  updateId: bigint("update_id", { mode: "number" }).primaryKey(),
  status: text("status").notNull().default("processing"),
  claimedAt: timestamp("claimed_at", { withTimezone: true }).notNull().defaultNow(),
});

export type BotProcessedUpdate = typeof botProcessedUpdatesTable.$inferSelect;
