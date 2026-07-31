import { pgTable, serial, integer, text, timestamp, boolean, numeric } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";

/**
 * Users who registered via email+password (as opposed to Telegram Mini App).
 * These users have their own wallet balance and can browse the full app.
 *
 * Registration is two-step: first a 6-digit verification code is sent to the
 * email address, then the user completes their profile (displayName, password)
 * on the confirmation step.
 */
export const emailUsersTable = pgTable("email_users", {
  id: serial("id").primaryKey(),
  email: text("email").notNull().unique(),
  displayName: text("display_name"),
  username: text("username"),
  age: integer("age"),
  /** scrypt-hashed login password. Null while the account is unverified. */
  passwordHash: text("password_hash"),
  /** Set when the user completes email verification. Null = pending verification. */
  emailVerifiedAt: timestamp("email_verified_at", { withTimezone: true }),
  /** SHA-256 hash of the 6-digit code sent during registration / re-verification. */
  emailVerifyCode: text("email_verify_code"),
  emailVerifyExpiry: timestamp("email_verify_expiry", { withTimezone: true }),
  /** SHA-256 hash of the random password-reset token included in the reset link. */
  passwordResetToken: text("password_reset_token"),
  passwordResetExpiry: timestamp("password_reset_expiry", { withTimezone: true }),
  /** New email address waiting for verification (pending email change). */
  pendingEmail: text("pending_email"),
  /** SHA-256 hash of the 6-digit code sent to the new address during an email change. */
  emailChangeCode: text("email_change_code"),
  emailChangeExpiry: timestamp("email_change_expiry", { withTimezone: true }),
  isBanned: boolean("is_banned").notNull().default(false),
  bannedReason: text("banned_reason"),
  /** Internal USD wallet balance — mutated atomically via wallet lib. */
  balanceUsd: numeric("balance_usd", { precision: 12, scale: 2 }).notNull().default("0"),
  /** Referral code this user shares. Null until explicitly generated. */
  referralCode: text("referral_code").unique(),
  appLanguage: text("app_language"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  lastSeenAt: timestamp("last_seen_at", { withTimezone: true }).notNull().defaultNow(),
});

export const insertEmailUserSchema = createInsertSchema(emailUsersTable).omit({
  id: true,
  createdAt: true,
  lastSeenAt: true,
});
export type InsertEmailUser = z.infer<typeof insertEmailUserSchema>;
export type EmailUser = typeof emailUsersTable.$inferSelect;
