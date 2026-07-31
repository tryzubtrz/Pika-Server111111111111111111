import { pgTable, serial, bigint, text, boolean, timestamp, integer } from "drizzle-orm/pg-core";

/**
 * Founder / Owner hierarchy.
 *
 * Tier model:
 *   super_founder  — original creator; cannot be removed by anyone; can add/remove other founders
 *   founder        — full owner rights; can add owners; cannot remove super_founder
 *   owner          — management rights; cannot manage founders
 *
 * A founder row is created when:
 *   - The system boots for the first time (seeded from env FOUNDER_TELEGRAM_ID)
 *   - An existing super_founder adds another founder via the Constructor
 *   - An owner is promoted to founder by a super_founder
 *
 * Transfer of super_founder status is a one-way irreversible action that
 * requires explicit "I confirm I am transferring all rights" confirmation.
 */
export const foundersTable = pgTable("founders", {
  id: serial("id").primaryKey(),
  telegramId: bigint("telegram_id", { mode: "number" }).unique(),
  email: text("email").unique(),
  displayName: text("display_name"),
  tier: text("tier").notNull().default("owner"), // 'super_founder' | 'founder' | 'owner'
  isActive: boolean("is_active").notNull().default(true),
  /** Who added this founder (foundersTable.id) */
  addedById: integer("added_by_id"),
  /** Temporary invite token for email-based invitations */
  inviteToken: text("invite_token").unique(),
  inviteTokenExpiresAt: timestamp("invite_token_expires_at", { withTimezone: true }),
  /** Last time this founder logged in */
  lastLoginAt: timestamp("last_login_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export type Founder = typeof foundersTable.$inferSelect;
