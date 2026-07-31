/**
 * Gifts — owner/main-admin gifts a product unit to a registered buyer.
 * Creates an order-like record without payment, notifies the buyer via Telegram bot.
 */

import { Router } from "express";
import { db, giftsTable, productUnitsTable, usersTable, productsTable } from "@workspace/db";
import { eq, desc, and } from "drizzle-orm";
import { requireMainAdmin } from "../middlewares/adminAuth";
import { logger } from "../lib/logger";
import { sendMessage } from "../lib/telegramApi";

const router = Router();

// POST /admin/gifts — send a gift
router.post("/admin/gifts", requireMainAdmin, async (req, res): Promise<void> => {
  const session = (req as unknown as { adminSession?: { id: number } }).adminSession;
  const { productId, recipientTelegramId, message } = req.body as {
    productId?: number;
    recipientTelegramId?: number;
    message?: string;
  };

  if (!productId || !recipientTelegramId) {
    res.status(400).json({ error: "productId and recipientTelegramId are required" });
    return;
  }

  // Check recipient exists
  const [recipient] = await db.select().from(usersTable).where(eq(usersTable.telegramId, recipientTelegramId));
  if (!recipient) {
    res.status(404).json({ error: "Recipient user not found" });
    return;
  }

  // Find an available unit
  const [unit] = await db
    .select()
    .from(productUnitsTable)
    .where(and(
      eq(productUnitsTable.productId, productId),
      eq(productUnitsTable.status, "available"),
    ))
    .limit(1);

  // Get product
  const [product] = await db.select().from(productsTable).where(eq(productsTable.id, productId));
  if (!product) {
    res.status(404).json({ error: "Product not found" });
    return;
  }

  // Create gift record
  const [gift] = await db.insert(giftsTable).values({
    productId,
    unitId: unit?.id ?? null,
    recipientTelegramId,
    giftedByAdminId: session?.id ?? 0,
    message: message ?? null,
  }).returning();

  // Mark unit as sold if we have one
  if (unit) {
    await db.update(productUnitsTable)
      .set({ status: "sold", reservedByTelegramId: recipientTelegramId, updatedAt: new Date() })
      .where(eq(productUnitsTable.id, unit.id));
  }

  // Notify recipient via Telegram bot (best-effort — never blocks the response)
  void (async () => {
    try {
      const giftMsg =
        `🎁 <b>Вам надіслали подарунок!</b>\n\n` +
        `<b>Товар:</b> ${product.title}\n` +
        (message ? `<b>Повідомлення від адміна:</b> ${message}\n\n` : "\n") +
        `Відкрийте розділ <b>«Мої подарунки»</b> у профілі щоб отримати адресу закладки 📦`;
      await sendMessage(recipientTelegramId, giftMsg);
      logger.info({ giftId: gift.id, recipientTelegramId }, "Gift notification sent");
    } catch (err) {
      logger.warn({ err, giftId: gift.id, recipientTelegramId }, "Failed to send gift notification");
    }
  })();
  logger.info({ giftId: gift.id, recipientTelegramId, productId }, "Gift sent");

  res.json({
    ok: true,
    giftId: gift.id,
    recipient: { telegramId: recipient.telegramId, username: recipient.username },
    product: { id: product.id, title: product.title },
    unit: unit ? { id: unit.id, address: unit.address } : null,
  });
});

// GET /admin/gifts — list all gifts
router.get("/admin/gifts", requireMainAdmin, async (_req, res): Promise<void> => {
  const gifts = await db
    .select()
    .from(giftsTable)
    .orderBy(desc(giftsTable.createdAt));
  res.json(gifts);
});

// GET /me/gifts — buyer sees their received gifts
router.get("/me/gifts", async (req, res): Promise<void> => {
  const telegramUser = (req as unknown as { telegramUser?: { id: number } }).telegramUser;
  if (!telegramUser) { res.status(401).json({ error: "Unauthorized" }); return; }

  const gifts = await db
    .select({
      id: giftsTable.id,
      productId: giftsTable.productId,
      unitId: giftsTable.unitId,
      message: giftsTable.message,
      acknowledged: giftsTable.acknowledged,
      acknowledgedAt: giftsTable.acknowledgedAt,
      createdAt: giftsTable.createdAt,
    })
    .from(giftsTable)
    .where(eq(giftsTable.recipientTelegramId, telegramUser.id))
    .orderBy(desc(giftsTable.createdAt));

  res.json(gifts);
});

// POST /me/gifts/:id/acknowledge — buyer acknowledges the gift
router.post("/me/gifts/:id/acknowledge", async (req, res): Promise<void> => {
  const telegramUser = (req as unknown as { telegramUser?: { id: number } }).telegramUser;
  if (!telegramUser) { res.status(401).json({ error: "Unauthorized" }); return; }

  const giftId = Number(req.params.id);
  const [gift] = await db.select().from(giftsTable).where(eq(giftsTable.id, giftId));
  if (!gift || gift.recipientTelegramId !== telegramUser.id) {
    res.status(404).json({ error: "Gift not found" });
    return;
  }

  await db.update(giftsTable)
    .set({ acknowledged: true, acknowledgedAt: new Date() })
    .where(eq(giftsTable.id, giftId));

  // Reveal the unit address if there is one
  let address: string | null = null;
  if (gift.unitId) {
    const [unit] = await db.select().from(productUnitsTable).where(eq(productUnitsTable.id, gift.unitId));
    address = unit?.address ?? null;
  }

  res.json({ ok: true, address });
});

export default router;
