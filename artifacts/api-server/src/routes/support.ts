import { Router, type IRouter } from "express";
import { desc, eq } from "drizzle-orm";
import { db, supportRequestsTable } from "@workspace/db";
import { requireSalesAdmin } from "../middlewares/adminAuth";
import { requireTelegramUser, getTelegramUserFromRequest } from "../middlewares/telegramAuth";

const router: IRouter = Router();

function toDto(r: typeof supportRequestsTable.$inferSelect) {
  return {
    id: r.id,
    telegramId: r.telegramId,
    username: r.username,
    firstName: r.firstName,
    message: r.message,
    status: r.status,
    resolvedBy: r.resolvedBy,
    resolvedAt: r.resolvedAt?.toISOString() ?? null,
    createdAt: r.createdAt.toISOString(),
  };
}

/** Submit a new support request (authenticated Telegram user). */
router.post("/support-requests", requireTelegramUser, async (req, res): Promise<void> => {
  const tgUser = getTelegramUserFromRequest(req);
  if (!tgUser) { res.status(401).json({ error: "Not authenticated" }); return; }

  const { message } = req.body as { message?: unknown };
  if (typeof message !== "string" || message.trim().length < 5) {
    res.status(400).json({ error: "Message must be at least 5 characters" });
    return;
  }
  if (message.length > 1000) {
    res.status(400).json({ error: "Message must not exceed 1000 characters" });
    return;
  }

  const [row] = await db
    .insert(supportRequestsTable)
    .values({
      telegramId: tgUser.id,
      username: tgUser.username ?? null,
      firstName: tgUser.first_name ?? null,
      message: message.trim(),
    })
    .returning();

  res.status(201).json(toDto(row!));
});

/** List all support requests, newest first. Admin-only. */
router.get("/support-requests", requireSalesAdmin, async (_req, res): Promise<void> => {
  const rows = await db
    .select()
    .from(supportRequestsTable)
    .orderBy(desc(supportRequestsTable.createdAt));
  res.json(rows.map(toDto));
});

/** Mark a support request resolved (or reopen it). Admin-only. */
router.patch("/support-requests/:id", requireSalesAdmin, async (req, res): Promise<void> => {
  const id = parseInt(String(req.params.id ?? ""), 10);
  if (isNaN(id)) {
    res.status(400).json({ error: "Invalid id" });
    return;
  }
  const { status } = req.body as { status?: string };
  if (status !== "new" && status !== "resolved") {
    res.status(400).json({ error: "status must be 'new' or 'resolved'" });
    return;
  }
  const resolved = status === "resolved";
  const [row] = await db
    .update(supportRequestsTable)
    .set({
      status,
      resolvedBy: resolved ? "admin" : null,
      resolvedAt: resolved ? new Date() : null,
    })
    .where(eq(supportRequestsTable.id, id))
    .returning();
  if (!row) {
    res.status(404).json({ error: "Request not found" });
    return;
  }
  res.json(toDto(row));
});

export default router;
