import { pgTable, serial, text, boolean, integer, jsonb, timestamp } from "drizzle-orm/pg-core";

/**
 * Pluggable payment providers — each row configures one payment method.
 * Config is stored as JSONB (wallet addresses, API keys, instructions, etc.)
 * Owners can toggle each provider on/off and update config through the
 * Site Constructor without touching code.
 */
export const paymentProvidersTable = pgTable("payment_providers", {
  id: serial("id").primaryKey(),
  /** Internal identifier: 'ton', 'tron', 'telegram_stars', 'cryptobot',
   *  'monero', 'lightning', 'nowpayments', 'coinbase', 'stripe', 'manual' */
  type: text("type").notNull().unique(),
  label: text("label").notNull(),
  description: text("description").notNull().default(""),
  enabled: boolean("enabled").notNull().default(false),
  /** If true, bot auto-confirms payment with no admin action needed */
  autonomous: boolean("autonomous").notNull().default(true),
  /** Suitable for physical goods (drops) */
  forPhysical: boolean("for_physical").notNull().default(true),
  /** Suitable for digital goods */
  forDigital: boolean("for_digital").notNull().default(false),
  /** Needs KYC / business verification to activate */
  requiresVerification: boolean("requires_verification").notNull().default(false),
  sortOrder: integer("sort_order").notNull().default(0),
  /** JSONB config: wallet addresses, API keys, webhook secrets, etc. */
  config: jsonb("config").$type<Record<string, string | number | boolean>>().notNull().default({}),
  /** Minutes buyer has to complete payment before order expires */
  timeoutMinutes: integer("timeout_minutes").notNull().default(60),
  /** Instructions shown to buyer in the payment sheet (Markdown-safe) */
  buyerInstructions: text("buyer_instructions"),
  /** Step-by-step setup hint shown to owner in the Constructor */
  adminSetupHint: text("admin_setup_hint"),
  /** Region hint: 'global', 'canada', 'usa', 'europe', 'ukraine' */
  region: text("region").notNull().default("global"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export type PaymentProvider = typeof paymentProvidersTable.$inferSelect;
