/**
 * Integration test: sold-out race condition guard
 *
 * Fires finalizePaidOrder() concurrently for N buyers against a product that
 * has exactly ONE available unit. Verifies:
 *   - Exactly one call returns "ok"
 *   - All other calls return "soldout"
 *   - Exactly one product_units row ends up in status="sold"
 *
 * Uses the real test database (DATABASE_URL env var) — no mocks.
 */

import { describe, it, expect, beforeAll, afterAll } from "vitest";
import {
  db,
  productsTable,
  productUnitsTable,
  countriesTable,
  citiesTable,
  districtsTable,
  ordersTable,
} from "@workspace/db";
import { eq, and, sql } from "drizzle-orm";
import { finalizePaidOrder } from "../routes/products.js";

// ─── Test fixture IDs ──────────────────────────────────────────────────────

let countryId: number;
let cityId: number;
let districtId: number;
let productId: number;
let unitId: number;

// ─── Setup ─────────────────────────────────────────────────────────────────

beforeAll(async () => {
  // Create minimal location hierarchy required by the products FK chain
  const [country] = await db
    .insert(countriesTable)
    .values({ name: "__test_race_country__" })
    .returning({ id: countriesTable.id });
  countryId = country.id;

  const [city] = await db
    .insert(citiesTable)
    .values({ countryId, name: "__test_race_city__" })
    .returning({ id: citiesTable.id });
  cityId = city.id;

  const [district] = await db
    .insert(districtsTable)
    .values({ cityId, name: "__test_race_district__" })
    .returning({ id: districtsTable.id });
  districtId = district.id;

  // Product with quantityRemaining=1 and quantityTotal=1
  const [product] = await db
    .insert(productsTable)
    .values({
      title: "__test_race_product__",
      description: "race condition test product",
      price: "10.00",
      currency: "USD",
      districtId,
      address: "test address",
      lat: "0",
      lng: "0",
      quantityTotal: 1,
      quantityRemaining: 1,
      isActive: true,
    })
    .returning({ id: productsTable.id });
  productId = product.id;

  // One and only one available unit for this product
  const [unit] = await db
    .insert(productUnitsTable)
    .values({
      productId,
      address: "unit stash address",
      status: "available",
    })
    .returning({ id: productUnitsTable.id });
  unitId = unit.id;
});

// ─── Teardown ──────────────────────────────────────────────────────────────

afterAll(async () => {
  // Delete in dependency order (orders → units → product → location)
  if (productId) {
    await db.delete(ordersTable).where(eq(ordersTable.productId, productId));
    await db
      .delete(productUnitsTable)
      .where(eq(productUnitsTable.productId, productId));
    await db.delete(productsTable).where(eq(productsTable.id, productId));
  }
  if (districtId)
    await db.delete(districtsTable).where(eq(districtsTable.id, districtId));
  if (cityId)
    await db.delete(citiesTable).where(eq(citiesTable.id, cityId));
  if (countryId)
    await db.delete(countriesTable).where(eq(countriesTable.id, countryId));
});

// ─── Tests ─────────────────────────────────────────────────────────────────

describe("finalizePaidOrder race condition (N buyers, 1 unit)", () => {
  it("allows exactly one buyer to succeed and rejects the rest as soldout", async () => {
    const CONCURRENCY = 5;

    // Each buyer gets a unique crypto UUID so the idempotency check never fires
    // (we want every call to race all the way to the stock-decrement step).
    const results = await Promise.all(
      Array.from({ length: CONCURRENCY }, (_, i) =>
        finalizePaidOrder({
          productId,
          buyer: null,
          pricePaid: 10,
          currency: "USD",
          paymentMethod: "test",
          cryptoPaymentUuid: `race-test-${productId}-buyer-${i}-${Date.now()}`,
        }),
      ),
    );

    const okCount = results.filter((r) => r === "ok").length;
    const soldoutCount = results.filter((r) => r === "soldout").length;
    const duplicateCount = results.filter((r) => r === "duplicate").length;

    // Exactly one buyer should win
    expect(okCount).toBe(1);
    // All others must be soldout (never duplicate — each uuid is unique)
    expect(soldoutCount).toBe(CONCURRENCY - 1);
    expect(duplicateCount).toBe(0);
  });

  it("leaves exactly one unit in sold state after the race", async () => {
    const [row] = await db
      .select({ count: sql<number>`count(*)`.mapWith(Number) })
      .from(productUnitsTable)
      .where(
        and(
          eq(productUnitsTable.productId, productId),
          eq(productUnitsTable.status, "sold"),
        ),
      );

    expect(row.count).toBe(1);
  });

  it("leaves zero units in available state after the race", async () => {
    const [row] = await db
      .select({ count: sql<number>`count(*)`.mapWith(Number) })
      .from(productUnitsTable)
      .where(
        and(
          eq(productUnitsTable.productId, productId),
          eq(productUnitsTable.status, "available"),
        ),
      );

    expect(row.count).toBe(0);
  });

  it("the sold unit has the correct order id attached", async () => {
    const [unit] = await db
      .select({ orderId: productUnitsTable.orderId, status: productUnitsTable.status })
      .from(productUnitsTable)
      .where(eq(productUnitsTable.id, unitId));

    expect(unit.status).toBe("sold");
    expect(unit.orderId).not.toBeNull();

    // The order actually exists in the orders table
    if (unit.orderId != null) {
      const [order] = await db
        .select({ id: ordersTable.id })
        .from(ordersTable)
        .where(eq(ordersTable.id, unit.orderId));
      expect(order).toBeDefined();
    }
  });
});
