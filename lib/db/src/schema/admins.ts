import { pgTable, serial, text, timestamp, boolean, integer, bigint } from "drizzle-orm/pg-core";

export const adminsTable = pgTable("admins", {
  id: serial("id").primaryKey(),
  /** Legacy login name — new sub-admins are created by Telegram ID only and
   * have no username/password (they log in via the in-app one-time code). */
  username: text("username").unique(),
  passwordHash: text("password_hash"),
  /** Sub-admin role: 'sales' (describe+price products, never sees stash
   * locations), 'location' (places goods in the field, only sees own items),
   * or 'both' (has both panels at once). */
  role: text("role").notNull().default("sales"),
  isActive: boolean("is_active").notNull().default(true),
  failedAttempts: integer("failed_attempts").notNull().default(0),
  /** When true, this sub-admin has the same rights as the main admin.
   * Only the owner (via the hardcoded "main" session) can set this. */
  isMain: boolean("is_main").notNull().default(false),
  /** Telegram id linked once a sub-admin logs in via the bot with their
   * MiniApp username+password; lets the bot recognise them as an admin. */
  telegramId: bigint("telegram_id", { mode: "number" }).unique(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  lastLoginAt: timestamp("last_login_at", { withTimezone: true }),
  /** OTP fields for Telegram-based sub-admin login */
  otpHash: text("otp_hash"),
  otpExpiresAt: timestamp("otp_expires_at", { withTimezone: true }),
  otpAttempts: integer("otp_attempts").notNull().default(0),
  otpLockedUntil: timestamp("otp_locked_until", { withTimezone: true }),
});

export type Admin = typeof adminsTable.$inferSelect;
