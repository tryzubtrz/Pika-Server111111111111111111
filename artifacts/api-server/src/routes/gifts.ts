/**
 * Gifts — owner/main-admin gifts a product unit to a registered buyer.
 * Creates an order-like record without payment, notifies the buyer via Telegram bot.
 */

import { Router } from "express";
import { db, giftsTable, productUnitsTable, usersTable, productsTable } from "@workspace/db";
import { eq, desc, and } from "drizzle-orm";
import { requireMainAdmin } from "../middlewares/adminAuth";
import { requireTelegramUser, getTelegramUserFromRequest } from "../middlewares/telegramAuth";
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

  // Get product
  const [product] = await db.select().from(productsTable).where(eq(productsTable.id, productId));
  if (!product) {
    res.status(404).json({ error: "Product not found" });
    return;
  }

  // Create gift record first (no unit yet — we claim it atomically below).
  const [gift] = await db.insert(giftsTable).values({
    productId,
    unitId: null,
    recipientTelegramId,
    giftedByAdminId: session?.id ?? 0,
    message: message ?? null,
  }).returning();

  // Atomically claim an available unit using UPDATE…WHERE status='available' RETURNING id.
  // This prevents two concurrent gift requests from assigning the same unit:
  // whichever UPDATE runs second finds status != 'available' and returns 0 rows,
  // causing us to retry with the next available unit.
  let claimedUnit: { id: number; address: string } | null = null;
  for (let attempt = 0; attempt < 10; attempt++) {
    const [candidate] = await db
      .select({ id: productUnitsTable.id, address: productUnitsTable.address })
      .from(productUnitsTable)
      .where(and(
        eq(productUnitsTable.productId, productId),
        eq(productUnitsTable.status, "available"),
      ))
      .limit(1);

    if (!candidate) break; // No available units

    const [claimed] = await db
      .update(productUnitsTable)
      .set({ status: "sold", reservedByTelegramId: recipientTelegramId, updatedAt: new Date() })
      .where(and(
        eq(productUnitsTable.id, candidate.id),
        eq(productUnitsTable.status, "available"),
      ))
      .returning({ id: productUnitsTable.id, address: productUnitsTable.address });

    if (claimed) {
      claimedUnit = claimed;
      // Link the claimed unit back to the gift record.
      await db.update(giftsTable).set({ unitId: claimedUnit.id }).where(eq(giftsTable.id, gift.id));
      break;
    }
    // else: concurrent request took this unit — retry
  }

  // Notify recipient via Telegram (best-effort — never blocks the response)
  const giftMsg =
    `🎁 <b>Вам надіслали подарунок!</b>\n\n` +
    `<b>Товар:</b> ${product.title}` +
    (message ? `\n<b>Повідомлення:</b> ${message}` : "") +
    (claimedUnit ? `\n\nВідкрийте додаток, щоб підтвердити отримання та побачити адресу 📍` : "");
  sendMessage(recipientTelegramId, giftMsg).catch((err: unknown) =>
    logger.warn({ err, giftId: gift.id, recipientTelegramId }, "Failed to send gift Telegram notification"),
  );

  logger.info({ giftId: gift.id, recipientTelegramId, productId }, "Gift sent");

  res.json({
    ok: true,
    giftId: gift.id,
    recipient: { telegramId: recipient.telegramId, username: recipient.username },
    product: { id: product.id, title: product.title },
    unit: claimedUnit ? { id: claimedUnit.id, address: claimedUnit.address } : null,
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
router.get("/me/gifts", requireTelegramUser, async (req, res): Promise<void> => {
  const telegramUser = getTelegramUserFromRequest(req);
  if (!telegramUser) { res.status(401).json({ error: "Unauthorized" }); return; }

  const gifts = await db
    .select({
      id: giftsTable.id,
      productId: giftsTable.productId,
      productTitle: productsTable.title,
      productImageUrl: productsTable.images,
      unitId: giftsTable.unitId,
      message: giftsTable.message,
      acknowledged: giftsTable.acknowledged,
      acknowledgedAt: giftsTable.acknowledgedAt,
      createdAt: giftsTable.createdAt,
    })
    .from(giftsTable)
    .leftJoin(productsTable, eq(giftsTable.productId, productsTable.id))
    .where(eq(giftsTable.recipientTelegramId, telegramUser.id))
    .orderBy(desc(giftsTable.createdAt));

  res.json(
    gifts.map((g) => ({
      ...g,
      productTitle: g.productTitle ?? null,
      productImageUrl: (g.productImageUrl as string[] | null)?.[0] ?? null,
    })),
  );
});

// POST /me/gifts/:id/acknowledge — buyer acknowledges the gift
router.post("/me/gifts/:id/acknowledge", requireTelegramUser, async (req, res): Promise<void> => {
  const telegramUser = getTelegramUserFromRequest(req);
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
