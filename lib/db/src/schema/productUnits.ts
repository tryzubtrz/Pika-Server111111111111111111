import { pgTable, serial, integer, text, boolean, timestamp, numeric, bigint } from "drizzle-orm/pg-core";
import { productsTable } from "./products";
import { usersTable } from "./users";

/**
 * Individual sellable units of a product.
 *
 * PROBLEM SOLVED: Previously one product card could have quantity=3 but only
 * one physical address — all 3 buyers got the same address and the first to
 * arrive took everything.
 *
 * NOW: Each unit = one unique physical address. A buyer gets assigned a specific
 * unit atomically. Once a unit is "sold" or "reserved" no other buyer can claim
 * it. The product's quantityRemaining is derived from available units.
 *
 * RACE CONDITION PROTECTION: Unit assignment uses an atomic UPDATE with a
 * conditional WHERE clause to prevent two concurrent buyers from claiming the
 * same unit:
 *
 *   UPDATE product_units
 *   SET status = 'sold', reserved_by_telegram_id = $buyer, order_id = $order
 *   WHERE id = $candidate AND status = 'available'
 *   RETURNING id
 *
 * If RETURNING returns 0 rows, a concurrent request already claimed the
 * candidate unit; the caller retries with the next available unit. This
 * pattern is implemented in `claimAvailableUnit()` in routes/products.ts.
 */
export const productUnitsTable = pgTable("product_units", {
  id: serial("id").primaryKey(),
  productId: integer("product_id")
    .notNull()
    .references(() => productsTable.id, { onDelete: "cascade" }),
  /** Physical stash address for this specific unit */
  address: text("address").notNull(),
  /** Location photo(s) for this specific unit */
  locationPhotos: text("location_photos").array().notNull().default([]),
  lat: numeric("lat", { precision: 10, scale: 6 }),
  lng: numeric("lng", { precision: 10, scale: 6 }),
  /** Placement note from the location admin (hidden from buyers until revealed) */
  placementNote: text("placement_note"),
  /** available | reserved | sold | archived */
  status: text("status").notNull().default("available"),
  /** Telegram ID of buyer who reserved/purchased this unit */
  reservedByTelegramId: bigint("reserved_by_telegram_id", { mode: "number" }).references(
    () => usersTable.telegramId,
    { onDelete: "set null" },
  ),
  /** When reservation expires if payment not completed */
  reservedUntil: timestamp("reserved_until", { withTimezone: true }),
  /** Order ID that purchased this unit */
  orderId: integer("order_id"),
  /** Admin who placed/created this unit */
  placedByAdminId: integer("placed_by_admin_id"),
  /** When the 24h pickup reminder was last sent (to avoid duplicate reminders) */
  pickupReminderSentAt: timestamp("pickup_reminder_sent_at", { withTimezone: true }),
  /** How many times the pickup reminder delivery was attempted (caps at 3 to avoid infinite retries) */
  reminderAttempts: integer("reminder_attempts").notNull().default(0),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export type ProductUnit = typeof productUnitsTable.$inferSelect;
