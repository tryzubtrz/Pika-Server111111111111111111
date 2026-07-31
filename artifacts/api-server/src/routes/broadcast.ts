import { Router } from "express";
import { requireMainAdmin } from "../middlewares/adminAuth";
import { db, usersTable } from "@workspace/db";
import { eq, and } from "drizzle-orm";
import { sendMessage } from "../lib/telegramApi";
import { isFeatureEnabled } from "../lib/features";
import { logger } from "../lib/logger";

const router = Router();

router.post("/admin/broadcast", requireMainAdmin, async (req, res): Promise<void> => {
  if (!(await isFeatureEnabled("broadcast"))) {
    res.status(403).json({ error: "Feature disabled", code: "feature_disabled" });
    return;
  }

  const { message, targetTelegramId } = req.body as {
    message?: unknown;
    targetTelegramId?: unknown;
  };

  if (!message || typeof message !== "string" || !message.trim()) {
    res.status(400).json({ error: "message is required" });
    return;
  }

  let targets: number[];

  if (targetTelegramId != null) {
    const id = Number(targetTelegramId);
    if (!Number.isFinite(id)) {
      res.status(400).json({ error: "targetTelegramId must be a number" });
      return;
    }
    targets = [id];
  } else {
    // Send to all subscribed users
    const rows = await db
      .select({ telegramId: usersTable.telegramId })
      .from(usersTable)
      .where(and(eq(usersTable.notificationsEnabled, true), eq(usersTable.isBanned, false)));
    targets = rows.map((r) => r.telegramId);
  }

  let sent = 0;
  let failed = 0;

  for (const chatId of targets) {
    const ok = await sendMessage(chatId, message.trim());
    if (ok) sent++;
    else failed++;
  }

  logger.info({ sent, failed, total: targets.length }, "Broadcast completed");
  res.json({ sent, failed, total: targets.length });
});

export default router;
