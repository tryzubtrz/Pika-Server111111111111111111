import { pgTable, bigint, text, timestamp } from "drizzle-orm/pg-core";

/**
 * Per-user conversation state for the Telegram bot (stateless webhook). Tracks
 * what the bot is waiting for next from a given user: 'support' (they are about
 * to send a support-request message) or 'admin_login' (they are about to send
 * their MiniApp login+password).
 */
export const botPendingTable = pgTable("bot_pending", {
  telegramId: bigint("telegram_id", { mode: "number" }).primaryKey(),
  action: text("action").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export type BotPending = typeof botPendingTable.$inferSelect;
