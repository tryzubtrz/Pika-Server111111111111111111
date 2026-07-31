import { Router, type IRouter } from "express";
import { desc, eq, count, sql } from "drizzle-orm";
import { db, usersTable, ordersTable } from "@workspace/db";
import { requireMainAdmin } from "../middlewares/adminAuth";
import { getUserPurchases } from "../lib/purchases";
import { performRelinkTransaction } from "./me";

const router: IRouter = Router();

router.get("/users", requireMainAdmin, async (_req, res): Promise<void> => {
  const rows = await db
    .select({
      telegramId: usersTable.telegramId,
      username: usersTable.username,
      firstName: usersTable.firstName,
      lastName: usersTable.lastName,
      isBanned: usersTable.isBanned,
      bannedAt: usersTable.bannedAt,
      bannedReason: usersTable.bannedReason,
      createdAt: usersTable.createdAt,
      lastSeenAt: usersTable.lastSeenAt,
      orderCount: count(ordersTable.id),
    })
    .from(usersTable)
    .leftJoin(ordersTable, eq(ordersTable.buyerTelegramId, usersTable.telegramId))
    .groupBy(usersTable.telegramId)
    .orderBy(desc(usersTable.createdAt));

  res.json(rows.map((u) => ({
    ...u,
    orderCount: Number(u.orderCount),
    bannedAt: u.bannedAt?.toISOString() ?? null,
    createdAt: u.createdAt.toISOString(),
    lastSeenAt: u.lastSeenAt.toISOString(),
  })));
});

/** List all purchases (paid/awaiting/expired) for a single user. Admin-only.
 * Admins keep the reconciliation fields (payment code, exact USDT amount, and
 * on-chain tx hash / charge id) so they can match a real payment to a claim.
 * Only the receiving wallet `address` is stripped — it's the shop's own wallet,
 * not per-payment data an admin needs here. */
router.get("/users/:telegramId/orders", requireMainAdmin, async (req, res): Promise<void> => {
  const telegramId = parseInt(String(req.params.telegramId ?? ""), 10);
  if (isNaN(telegramId)) {
    res.status(400).json({ error: "Invalid telegramId" });
    return;
  }
  const purchases = await getUserPurchases({ telegramId });
  res.json(
    purchases.map((p) => ({
      ...p,
      address: null,
    })),
  );
});

router.patch("/users/:telegramId/ban", requireMainAdmin, async (req, res): Promise<void> => {
  const telegramId = parseInt(String(req.params.telegramId ?? ""), 10);
  if (isNaN(telegramId)) {
    res.status(400).json({ error: "Invalid telegramId" });
    return;
  }
  const reason = typeof req.body?.reason === "string" ? req.body.reason : null;

  const [user] = await db
    .update(usersTable)
    .set({ isBanned: true, bannedAt: new Date(), bannedReason: reason })
    .where(eq(usersTable.telegramId, telegramId))
    .returning();

  if (!user) {
    res.status(404).json({ error: "User not found" });
    return;
  }
  res.json({ success: true, user });
});

router.patch("/users/:telegramId/unban", requireMainAdmin, async (req, res): Promise<void> => {
  const telegramId = parseInt(String(req.params.telegramId ?? ""), 10);
  if (isNaN(telegramId)) {
    res.status(400).json({ error: "Invalid telegramId" });
    return;
  }

  const [user] = await db
    .update(usersTable)
    .set({ isBanned: false, bannedAt: null, bannedReason: null })
    .where(eq(usersTable.telegramId, telegramId))
    .returning();

  if (!user) {
    res.status(404).json({ error: "User not found" });
    return;
  }
  res.json({ success: true, user });
});

/** Reassign a user account to a different Telegram ID. Main admin only.
 * Useful when a buyer loses access to their Telegram account.
 * Runs the same atomic multi-table transaction as the user self-relink. */
router.post("/users/:telegramId/relink", requireMainAdmin, async (req, res): Promise<void> => {
  const oldId = parseInt(String(req.params.telegramId ?? ""), 10);
  if (isNaN(oldId)) {
    res.status(400).json({ error: "Invalid telegramId" });
    return;
  }

  const { newTelegramId } = req.body as { newTelegramId?: unknown };
  if (typeof newTelegramId !== "number" || !Number.isInteger(newTelegramId) || newTelegramId <= 0) {
    res.status(400).json({ error: "newTelegramId must be a positive integer" });
    return;
  }

  if (newTelegramId === oldId) {
    res.status(400).json({ error: "New Telegram ID is the same as the current one" });
    return;
  }

  const [existing] = await db
    .select({ telegramId: usersTable.telegramId })
    .from(usersTable)
    .where(eq(usersTable.telegramId, newTelegramId))
    .limit(1);

  if (existing) {
    res.status(400).json({ error: "This Telegram account is already linked to another user", code: "already_linked" });
    return;
  }

  await performRelinkTransaction(oldId, newTelegramId);

  res.json({ success: true });
});

export default router;
