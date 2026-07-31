import { pgTable, bigint, text, timestamp, boolean, numeric } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";

export const usersTable = pgTable("users", {
  telegramId: bigint("telegram_id", { mode: "number" }).primaryKey(),
  username: text("username"),
  firstName: text("first_name"),
  lastName: text("last_name"),
  languageCode: text("language_code"),
  /**
   * Language the user explicitly chose in the Mini App (one of the 8 supported
   * UI languages). Takes precedence over the Telegram-supplied `languageCode`
   * when deciding what language the Telegram BOT replies in, so the bot speaks
   * the SAME language the user picked in the shop. Set via PUT /me/language and
   * — unlike `languageCode` — is never overwritten by the auth upsert.
   */
  appLanguage: text("app_language"),
  photoUrl: text("photo_url"),
  isBanned: boolean("is_banned").notNull().default(false),
  bannedAt: timestamp("banned_at", { withTimezone: true }),
  bannedReason: text("banned_reason"),
  /** Unique code this user shares to invite friends (`?startapp=<code>`). */
  referralCode: text("referral_code").unique(),
  /** Telegram id of the user who invited this user (set once, on first auth). */
  referredBy: bigint("referred_by", { mode: "number" }),
  /**
   * Internal USD wallet balance. Credited by referral cash + top-ups, debited by
   * balance purchases + withdrawals. Every change is mirrored in
   * `wallet_transactions`; mutate ONLY via guarded atomic UPDATEs (see lib/wallet)
   * so concurrent debits can never overdraw.
   */
  balanceUsd: numeric("balance_usd", { precision: 12, scale: 2 }).notNull().default("0"),
  /** Whether the user has opted in to bot notifications (new drops, broadcasts). */
  notificationsEnabled: boolean("notifications_enabled").notNull().default(false),
  /**
   * Optional SHA-256 password hash set by the user. Used to authorize sensitive
   * account actions (Telegram account relink). Null = user has never set a
   * password. Set/changed via POST /me/change-password.
   */
  passwordHash: text("password_hash"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  lastSeenAt: timestamp("last_seen_at", { withTimezone: true }).notNull().defaultNow(),
});

export const insertUserSchema = createInsertSchema(usersTable).omit({ createdAt: true, lastSeenAt: true });
export type InsertUser = z.infer<typeof insertUserSchema>;
export type User = typeof usersTable.$inferSelect;
