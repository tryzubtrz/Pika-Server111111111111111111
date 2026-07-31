/**
 * Product Units — individual sellable units, each with its own physical address.
 * Fixes the "one address given to multiple buyers" problem.
 */

import { Router } from "express";
import { db, productUnitsTable, productsTable } from "@workspace/db";
import { eq, and, desc } from "drizzle-orm";
import { requireLocationAdmin, requireSalesAdmin } from "../middlewares/adminAuth";

const router = Router();

// GET /products/:id/units (admin only)
router.get("/products/:id/units", requireSalesAdmin, async (req, res): Promise<void> => {
  const productId = Number(req.params.id);
  const units = await db
    .select()
    .from(productUnitsTable)
    .where(eq(productUnitsTable.productId, productId))
    .orderBy(desc(productUnitsTable.createdAt));
  res.json(units);
});

// POST /products/:id/units — add a new unit with its own address
router.post("/products/:id/units", requireLocationAdmin, async (req, res): Promise<void> => {
  const session = (req as unknown as { adminSession?: { id: number } }).adminSession;
  const productId = Number(req.params.id);

  const [product] = await db.select().from(productsTable).where(eq(productsTable.id, productId));
  if (!product) { res.status(404).json({ error: "Product not found" }); return; }

  const { address, locationPhotos, lat, lng, placementNote } = req.body as {
    address: string;
    locationPhotos?: string[];
    lat?: number;
    lng?: number;
    placementNote?: string;
  };

  if (!address?.trim()) {
    res.status(400).json({ error: "address is required" });
    return;
  }

  const [unit] = await db.insert(productUnitsTable).values({
    productId,
    address: address.trim(),
    locationPhotos: locationPhotos ?? [],
    lat: lat != null ? String(lat) : null,
    lng: lng != null ? String(lng) : null,
    placementNote: placementNote ?? null,
    status: "available",
    placedByAdminId: session?.id ?? null,
  }).returning();

  res.json(unit);
});

// PATCH /products/:id/units/:unitId — update a unit
router.patch("/products/:id/units/:unitId", requireLocationAdmin, async (req, res): Promise<void> => {
  const unitId = Number(req.params.unitId);
  const body = req.body as {
    address?: string;
    locationPhotos?: string[];
    lat?: number;
    lng?: number;
    placementNote?: string;
    status?: string;
  };

  const update: Record<string, unknown> = { updatedAt: new Date() };
  if (body.address) update.address = body.address.trim();
  if (body.locationPhotos) update.locationPhotos = body.locationPhotos;
  if (body.lat != null) update.lat = String(body.lat);
  if (body.lng != null) update.lng = String(body.lng);
  if (body.placementNote !== undefined) update.placementNote = body.placementNote;
  // Only allow archiving via status change (not sold/reserved — those are set by payment flow)
  if (body.status === "archived" || body.status === "available") {
    update.status = body.status;
    // When reopening a unit, clear reminder state so the next buyer gets a fresh slate
    if (body.status === "available") {
      update.pickupReminderSentAt = null;
      update.reminderAttempts = 0;
    }
  }

  const [updated] = await db
    .update(productUnitsTable)
    .set(update)
    .where(eq(productUnitsTable.id, unitId))
    .returning();

  if (!updated) { res.status(404).json({ error: "Unit not found" }); return; }
  res.json(updated);
});

// DELETE /products/:id/units/:unitId — archive a unit
router.delete("/products/:id/units/:unitId", requireLocationAdmin, async (req, res): Promise<void> => {
  const unitId = Number(req.params.unitId);
  const [unit] = await db.select().from(productUnitsTable).where(eq(productUnitsTable.id, unitId));

  if (!unit) { res.status(404).json({ error: "Unit not found" }); return; }
  if (unit.status === "sold" || unit.status === "reserved") {
    res.status(400).json({ error: "Cannot delete a sold or reserved unit" });
    return;
  }

  await db.update(productUnitsTable)
    .set({ status: "archived", updatedAt: new Date() })
    .where(eq(productUnitsTable.id, unitId));

  res.json({ ok: true });
});

// GET /products/:id/units/available-count (public)
router.get("/products/:id/units/available-count", async (req, res): Promise<void> => {
  const productId = Number(req.params.id);
  const units = await db
    .select({ id: productUnitsTable.id })
    .from(productUnitsTable)
    .where(and(
      eq(productUnitsTable.productId, productId),
      eq(productUnitsTable.status, "available"),
    ));
  res.json({ count: units.length });
});

export default router;
