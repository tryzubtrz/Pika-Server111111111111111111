import { pgTable, serial, bigint, integer, text, timestamp } from "drizzle-orm/pg-core";
import { usersTable } from "./users";

export const conversationsTable = pgTable("conversations", {
  id: serial("id").primaryKey(),
  userId: bigint("user_id", { mode: "number" }).notNull().references(() => usersTable.telegramId),
  /** "general" | "job_application" */
  type: text("type").notNull().default("general"),
  lastMessageAt: timestamp("last_message_at", { withTimezone: true }).notNull().defaultNow(),
  /** Incremented when user sends; reset to 0 when admin calls PATCH /conversations/:id/read */
  unreadByAdmin: integer("unread_by_admin").notNull().default(0),
  /** Incremented when admin sends; reset to 0 when user calls PATCH /me/conversations/:id/read */
  unreadByUser: integer("unread_by_user").notNull().default(0),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const messagesTable = pgTable("messages", {
  id: serial("id").primaryKey(),
  conversationId: integer("conversation_id")
    .notNull()
    .references(() => conversationsTable.id),
  /** "user" | "admin" */
  senderRole: text("sender_role").notNull(),
  /** Telegram user ID (stringified) for users, or admin username / "admin" for admins */
  senderId: text("sender_id").notNull(),
  body: text("body"),
  attachmentUrl: text("attachment_url"),
  /** "image" | "file" */
  attachmentType: text("attachment_type"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  deletedAt: timestamp("deleted_at", { withTimezone: true }),
});

export type Conversation = typeof conversationsTable.$inferSelect;
export type Message = typeof messagesTable.$inferSelect;
