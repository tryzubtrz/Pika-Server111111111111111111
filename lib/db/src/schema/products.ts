import { pgTable, serial, integer, text, timestamp, date, numeric, boolean, bigint, unique } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";
import { districtsTable } from "./locations";
import { usersTable } from "./users";

export const productsTable = pgTable("products", {
  id: serial("id").primaryKey(),
  title: text("title").notNull(),
  description: text("description").notNull(),
  images: text("images").array().notNull().default([]),
  price: numeric("price", { precision: 10, scale: 2 }).notNull(),
  currency: text("currency").notNull().default("CAD"),
  discountPercent: numeric("discount_percent", { precision: 5, scale: 2 }).notNull().default("0"),
  weightGrams: numeric("weight_grams", { precision: 10, scale: 2 }).notNull().default("0"),
  widthCm: numeric("width_cm", { precision: 10, scale: 2 }).notNull().default("0"),
  heightCm: numeric("height_cm", { precision: 10, scale: 2 }).notNull().default("0"),
  quantityTotal: integer("quantity_total").notNull(),
  quantityRemaining: integer("quantity_remaining").notNull(),
  purchaseCount: integer("purchase_count").notNull().default(0),
  districtId: integer("district_id")
    .notNull()
    .references(() => districtsTable.id, { onDelete: "cascade" }),
  address: text("address").notNull(),
  locationPhoto: text("location_photo"),
  /** Up to 2 stash photos taken by the location admin (supersedes locationPhoto). */
  locationPhotos: text("location_photos").array().notNull().default([]),
  lat: numeric("lat", { precision: 10, scale: 6 }).notNull(),
  lng: numeric("lng", { precision: 10, scale: 6 }).notNull(),
  isActive: boolean("is_active").notNull().default(true),
  qrCheckEnabled: boolean("qr_check_enabled").notNull().default(false),
  /** When true this product can be claimed for free by a first-time buyer. */
  isNewcomerEligible: boolean("is_newcomer_eligible").notNull().default(false),
  /** Lifecycle: 'placed' (awaiting description) → 'published' (visible to
   * buyers) with optional 'rework' (sent back to the location admin).
   * Legacy products created directly by admins default to 'published'. */
  status: text("status").notNull().default("published"),
  /** The location sub-admin who physically placed this drop (admins.id). */
  placedByAdminId: integer("placed_by_admin_id"),
  /** Field note from the placer, e.g. "за лавкою під каменем" — hidden from sales admins. */
  placementNote: text("placement_note"),
  /** Comment from a sales admin when returning a placement for rework. */
  reworkComment: text("rework_comment"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  /** When set and status is 'draft', the scheduler will auto-publish at this time. */
  scheduledAt: timestamp("scheduled_at", { withTimezone: true }),
});

/**
 * Records each user who has claimed a free welcome drop. The unique constraint
 * on telegram_id ensures every user can only ever claim once, even under
 * concurrent requests — the DB enforces it at the constraint level.
 */
export const freeClaimsTable = pgTable(
  "free_claims",
  {
    id: serial("id").primaryKey(),
    telegramId: bigint("telegram_id", { mode: "number" })
      .notNull()
      .references(() => usersTable.telegramId, { onDelete: "cascade" }),
    productId: integer("product_id")
      .notNull()
      .references(() => productsTable.id, { onDelete: "cascade" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [unique("free_claims_telegram_id_unique").on(t.telegramId)],
);

export const reviewsTable = pgTable("reviews", {
  id: serial("id").primaryKey(),
  productId: integer("product_id")
    .notNull()
    .references(() => productsTable.id, { onDelete: "cascade" }),
  authorName: text("author_name").notNull(),
  rating: integer("rating").notNull(),
  comment: text("comment").notNull(),
  photo: text("photo"),
  /** Up to 3 object-storage paths uploaded by the buyer when leaving a review. */
  photos: text("photos").array().notNull().default([]),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

/**
 * Tracks unique daily product page visits per authenticated Telegram user.
 * The unique constraint on (telegram_id, product_id, viewed_date) ensures
 * each user only counts once per product per calendar day.
 */
export const productViewsTable = pgTable(
  "product_views",
  {
    id: serial("id").primaryKey(),
    telegramId: bigint("telegram_id", { mode: "number" })
      .notNull()
      .references(() => usersTable.telegramId, { onDelete: "cascade" }),
    productId: integer("product_id")
      .notNull()
      .references(() => productsTable.id, { onDelete: "cascade" }),
    viewedDate: date("viewed_date").notNull(),
  },
  (t) => [unique("product_views_user_product_date_unique").on(t.telegramId, t.productId, t.viewedDate)],
);

export const insertProductSchema = createInsertSchema(productsTable).omit({
  id: true,
  createdAt: true,
  quantityRemaining: true,
  purchaseCount: true,
});
export type InsertProduct = z.infer<typeof insertProductSchema>;
export type Product = typeof productsTable.$inferSelect;

export const insertReviewSchema = createInsertSchema(reviewsTable).omit({ id: true, createdAt: true });
export type InsertReview = z.infer<typeof insertReviewSchema>;
export type Review = typeof reviewsTable.$inferSelect;
