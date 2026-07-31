import { Router, type IRouter } from "express";
import { desc, eq } from "drizzle-orm";
import { db, discountsTable } from "@workspace/db";
import { requireSalesAdmin } from "../middlewares/adminAuth";

const router: IRouter = Router();

function toDiscountDto(d: typeof discountsTable.$inferSelect) {
  return {
    id: d.id,
    code: d.code,
    percent: Number(d.percent),
    maxUses: d.maxUses ?? undefined,
    usedCount: d.usedCount,
    expiresAt: d.expiresAt ? d.expiresAt.toISOString() : undefined,
    isActive: d.isActive,
    createdAt: d.createdAt.toISOString(),
  };
}

router.get("/discounts", requireSalesAdmin, async (_req, res): Promise<void> => {
  const rows = await db.select().from(discountsTable).orderBy(desc(discountsTable.createdAt));
  res.json(rows.map(toDiscountDto));
});

router.post("/discounts", requireSalesAdmin, async (req, res): Promise<void> => {
  const { code, percent, maxUses, expiresAt } = req.body as {
    code?: string;
    percent?: number;
    maxUses?: number | null;
    expiresAt?: string | null;
  };
  if (!code || code.trim().length < 2 || typeof percent !== "number" || percent <= 0 || percent > 100) {
    res.status(400).json({ error: "Invalid input: code (min 2 chars) and percent (1-100) required" });
    return;
  }
  const normalized = code.trim().toUpperCase();
  const existing = await db.select().from(discountsTable).where(eq(discountsTable.code, normalized));
  if (existing.length > 0) {
    res.status(409).json({ error: "Discount code already exists" });
    return;
  }
  const [row] = await db
    .insert(discountsTable)
    .values({
      code: normalized,
      percent: String(percent),
      maxUses: maxUses ?? null,
      expiresAt: expiresAt ? new Date(expiresAt) : null,
    })
    .returning();
  res.status(201).json(toDiscountDto(row!));
});

router.patch("/discounts/:id", requireSalesAdmin, async (req, res): Promise<void> => {
  const id = parseInt(String(req.params.id ?? ""), 10);
  if (isNaN(id)) {
    res.status(400).json({ error: "Invalid id" });
    return;
  }
  const { percent, maxUses, expiresAt, isActive } = req.body as {
    percent?: number;
    maxUses?: number | null;
    expiresAt?: string | null;
    isActive?: boolean;
  };
  const patch: Record<string, unknown> = {};
  if (typeof percent === "number") patch.percent = String(percent);
  if (maxUses !== undefined) patch.maxUses = maxUses;
  if (expiresAt !== undefined) patch.expiresAt = expiresAt ? new Date(expiresAt) : null;
  if (typeof isActive === "boolean") patch.isActive = isActive;

  const [row] = await db.update(discountsTable).set(patch).where(eq(discountsTable.id, id)).returning();
  if (!row) {
    res.status(404).json({ error: "Discount not found" });
    return;
  }
  res.json(toDiscountDto(row));
});

router.delete("/discounts/:id", requireSalesAdmin, async (req, res): Promise<void> => {
  const id = parseInt(String(req.params.id ?? ""), 10);
  if (isNaN(id)) {
    res.status(400).json({ error: "Invalid id" });
    return;
  }
  await db.delete(discountsTable).where(eq(discountsTable.id, id));
  res.json({ success: true });
});

// Public: validate a discount code (used at checkout)
router.get("/discounts/validate/:code", async (req, res): Promise<void> => {
  const code = String(req.params.code ?? "").trim().toUpperCase();
  const [row] = await db.select().from(discountsTable).where(eq(discountsTable.code, code));
  if (!row || !row.isActive) {
    res.status(404).json({ valid: false });
    return;
  }
  if (row.expiresAt && row.expiresAt.getTime() < Date.now()) {
    res.status(404).json({ valid: false });
    return;
  }
  if (row.maxUses != null && row.usedCount >= row.maxUses) {
    res.status(404).json({ valid: false });
    return;
  }
  res.json({ valid: true, code: row.code, percent: Number(row.percent) });
});

export default router;
