import { pgTable, serial, bigint, text, timestamp } from "drizzle-orm/pg-core";

export const supportRequestsTable = pgTable("support_requests", {
  id: serial("id").primaryKey(),
  telegramId: bigint("telegram_id", { mode: "number" }),
  username: text("username"),
  firstName: text("first_name"),
  message: text("message").notNull(),
  /** 'new' until an admin marks it 'resolved'. */
  status: text("status").notNull().default("new"),
  resolvedBy: text("resolved_by"),
  resolvedAt: timestamp("resolved_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export type SupportRequest = typeof supportRequestsTable.$inferSelect;
