import { pgTable, serial, integer, text, numeric, timestamp, bigint } from "drizzle-orm/pg-core";
import { productsTable } from "./products";
import { usersTable } from "./users";
import { cryptoPaymentsTable } from "./cryptoPayments";

/**
 * A buyer's delivery order request — they submit an address and the admin
 * prepares the drop, then sends a payment invoice via the Telegram bot.
 * Status flow: pending → ready → paid → delivered
 */
export const deliveryRequestsTable = pgTable("delivery_requests", {
  id: serial("id").primaryKey(),
  userId: bigint("user_id", { mode: "number" })
    .notNull()
    .references(() => usersTable.telegramId, { onDelete: "cascade" }),
  productId: integer("product_id").references(() => productsTable.id, { onDelete: "set null" }),
  addressText: text("address_text").notNull(),
  lat: numeric("lat", { precision: 10, scale: 6 }),
  lng: numeric("lng", { precision: 10, scale: 6 }),
  /** pending | ready | paid | delivered */
  status: text("status").notNull().default("pending"),
  cryptoPaymentId: integer("crypto_payment_id").references(() => cryptoPaymentsTable.id, {
    onDelete: "set null",
  }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export type DeliveryRequest = typeof deliveryRequestsTable.$inferSelect;
