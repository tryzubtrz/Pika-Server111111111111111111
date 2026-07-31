import { pgTable, serial, integer, bigint, text, boolean, timestamp } from "drizzle-orm/pg-core";
import { productsTable } from "./products";
import { usersTable } from "./users";
import { adminsTable } from "./admins";
import { productUnitsTable } from "./productUnits";

/**
 * Gifts — owner or admin grants a product unit to a buyer for free.
 * Creates an order-like record without payment, notifies buyer via bot.
 */
export const giftsTable = pgTable("gifts", {
  id: serial("id").primaryKey(),
  productId: integer("product_id")
    .notNull()
    .references(() => productsTable.id, { onDelete: "cascade" }),
  unitId: integer("unit_id").references(() => productUnitsTable.id, { onDelete: "set null" }),
  /** Recipient */
  recipientTelegramId: bigint("recipient_telegram_id", { mode: "number" })
    .notNull()
    .references(() => usersTable.telegramId, { onDelete: "cascade" }),
  /** Admin who sent the gift */
  giftedByAdminId: integer("gifted_by_admin_id")
    .notNull()
    .references(() => adminsTable.id, { onDelete: "set null" }),
  /** Optional personal message shown to the recipient */
  message: text("message"),
  /** Whether the recipient has acknowledged/opened the gift */
  acknowledged: boolean("acknowledged").notNull().default(false),
  acknowledgedAt: timestamp("acknowledged_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export type Gift = typeof giftsTable.$inferSelect;
