import { Router, type IRouter } from "express";
import { eq, sql } from "drizzle-orm";
import { db, adminsTable } from "@workspace/db";
import { requireMainAdmin } from "../middlewares/adminAuth";
import { hashPassword } from "../lib/subAdminLogin";

const router: IRouter = Router();

const ACCOUNT_COLUMNS = {
  id: adminsTable.id,
  username: adminsTable.username,
  role: adminsTable.role,
  isActive: adminsTable.isActive,
  isMain: adminsTable.isMain,
  telegramId: adminsTable.telegramId,
  createdAt: adminsTable.createdAt,
  lastLoginAt: adminsTable.lastLoginAt,
};

router.get("/admin-accounts", requireMainAdmin, async (_req, res): Promise<void> => {
  const admins = await db.select(ACCOUNT_COLUMNS).from(adminsTable).orderBy(adminsTable.createdAt);
  res.json(admins);
});

router.post("/admin-accounts", requireMainAdmin, async (req, res): Promise<void> => {
  const { role, telegramId } = req.body as {
    role?: string;
    telegramId?: number;
  };
  if (typeof telegramId !== "number" || !Number.isInteger(telegramId) || telegramId <= 0) {
    res.status(400).json({ error: "telegramId is required (positive integer)" });
    return;
  }
  if (role !== undefined && role !== "sales" && role !== "location" && role !== "both") {
    res.status(400).json({ error: "role must be 'sales', 'location' or 'both'" });
    return;
  }

  const existing = await db.select({ id: adminsTable.id }).from(adminsTable).where(eq(adminsTable.telegramId, telegramId));
  if (existing.length > 0) {
    res.status(409).json({ error: "An admin with this Telegram ID already exists" });
    return;
  }

  // No username/password — the sub-admin gets a one-time code via the in-app
  // "Admin password" button (their Telegram ID is their identity).
  const [admin] = await db
    .insert(adminsTable)
    .values({ role: role ?? "sales", telegramId })
    .returning(ACCOUNT_COLUMNS);

  res.status(201).json(admin);
});

router.patch("/admin-accounts/:id", requireMainAdmin, async (req, res): Promise<void> => {
  const id = parseInt(String(req.params.id ?? ""), 10);
  if (isNaN(id)) {
    res.status(400).json({ error: "Invalid id" });
    return;
  }
  const { isActive, isMain, telegramId, role } = req.body as {
    isActive?: boolean;
    isMain?: boolean;
    telegramId?: number | null;
    role?: string;
  };
  if (isActive === undefined && isMain === undefined && telegramId === undefined && role === undefined) {
    res.status(400).json({ error: "Provide isActive, isMain, telegramId, or role" });
    return;
  }
  if (role !== undefined && role !== "sales" && role !== "location" && role !== "both") {
    res.status(400).json({ error: "role must be 'sales', 'location' or 'both'" });
    return;
  }
  const updates: Partial<typeof adminsTable.$inferInsert> = {};
  if (role !== undefined) {
    updates.role = role;
  }
  if (typeof isActive === "boolean") {
    updates.isActive = isActive;
    updates.failedAttempts = 0; // Re-enabling clears the lockout counter.
  }
  if (typeof isMain === "boolean") {
    updates.isMain = isMain;
  }
  if (telegramId !== undefined) {
    updates.telegramId = telegramId;
  }
  const [admin] = await db
    .update(adminsTable)
    .set(updates)
    .where(eq(adminsTable.id, id))
    .returning(ACCOUNT_COLUMNS);
  if (!admin) {
    res.status(404).json({ error: "Admin not found" });
    return;
  }
  res.json(admin);
});

router.delete("/admin-accounts/:id", requireMainAdmin, async (req, res): Promise<void> => {
  const id = parseInt(String(req.params.id ?? ""), 10);
  if (isNaN(id)) {
    res.status(400).json({ error: "Invalid id" });
    return;
  }
  await db.delete(adminsTable).where(eq(adminsTable.id, id));
  res.json({ success: true });
});

export { hashPassword };
export default router;
