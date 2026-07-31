import { Router, type IRouter } from "express";
import { and, desc, eq, gt } from "drizzle-orm";
import { db, ordersTable, productsTable, cryptoPaymentsTable } from "@workspace/db";
import { requireMainAdmin } from "../middlewares/adminAuth";
import {
  getTelegramUserFromRequest,
  getEmailUserFromRequest,
} from "../middlewares/telegramAuth";
import { requireUserOrAdmin } from "../middlewares/requireAccess";
import { getReceivingAddress } from "../lib/tonPayments";
import { getTronReceivingAddress } from "../lib/tronPayments";

const router: IRouter = Router();

/**
 * GET /orders/active
 * Returns the current buyer's active (pending, non-expired) crypto payments.
 * Used by the frontend to detect open invoices and show "Continue payment" button.
 */
router.get("/orders/active", requireUserOrAdmin, async (req, res): Promise<void> => {
  const tgUser = getTelegramUserFromRequest(req);
  const emailUser = getEmailUserFromRequest(req);
  if (!tgUser && !emailUser) {
    res.status(401).json({ error: "Not authenticated" });
    return;
  }

  const now = new Date();
  const rows = await db
    .select({
      code: cryptoPaymentsTable.code,
      network: cryptoPaymentsTable.network,
      productId: cryptoPaymentsTable.productId,
      amountUsdt: cryptoPaymentsTable.amountUsdt,
      fiatAmount: cryptoPaymentsTable.fiatAmount,
      fiatCurrency: cryptoPaymentsTable.fiatCurrency,
      referralDiscountPercent: cryptoPaymentsTable.referralDiscountPercent,
      expiresAt: cryptoPaymentsTable.expiresAt,
      productTitle: productsTable.title,
    })
    .from(cryptoPaymentsTable)
    .leftJoin(productsTable, eq(cryptoPaymentsTable.productId, productsTable.id))
    .where(
      and(
        eq(cryptoPaymentsTable.status, "pending"),
        gt(cryptoPaymentsTable.expiresAt, now),
        tgUser
          ? eq(cryptoPaymentsTable.buyerTelegramId, tgUser.id)
          : eq(cryptoPaymentsTable.buyerEmailUserId, emailUser!.id),
      ),
    )
    .orderBy(desc(cryptoPaymentsTable.expiresAt));

  if (rows.length === 0) {
    res.json([]);
    return;
  }

  // Fetch wallet addresses per network (deduplicate network lookups)
  const networks = [...new Set(rows.map((r) => r.network))] as ("ton" | "tron")[];
  const addresses: Record<string, string> = {};
  await Promise.all(
    networks.map(async (n) => {
      const addr = n === "tron" ? await getTronReceivingAddress() : await getReceivingAddress();
      if (addr) addresses[n] = addr;
    }),
  );

  const result = rows
    .filter((r) => addresses[r.network]) // skip rows where the provider has no address configured
    .map((r) => ({
      code: r.code,
      productId: r.productId ?? null,
      productTitle: r.productTitle ?? null,
      address: addresses[r.network],
      amount: Number(r.amountUsdt),
      network: r.network as "ton" | "tron",
      expiresAt: r.expiresAt.toISOString(),
      fiatAmount: Number(r.fiatAmount),
      fiatCurrency: r.fiatCurrency,
      referralDiscountPercent: Number(r.referralDiscountPercent ?? 0),
    }));

  res.json(result);
});

/**
 * DELETE /orders/active/:code
 * Cancel a specific pending crypto payment so the buyer can restart with a different method.
 * Sets status to "expired" — the poller will ignore it; the unit is not yet claimed.
 */
router.delete("/orders/active/:code", requireUserOrAdmin, async (req, res): Promise<void> => {
  const code = String(req.params.code ?? "").trim();
  if (!code) {
    res.status(400).json({ error: "Missing payment code" });
    return;
  }

  const tgUser = getTelegramUserFromRequest(req);
  const emailUser = getEmailUserFromRequest(req);
  if (!tgUser && !emailUser) {
    res.status(401).json({ error: "Not authenticated" });
    return;
  }

  const now = new Date();
  const [row] = await db
    .select({ id: cryptoPaymentsTable.id, status: cryptoPaymentsTable.status })
    .from(cryptoPaymentsTable)
    .where(
      and(
        eq(cryptoPaymentsTable.code, code),
        eq(cryptoPaymentsTable.status, "pending"),
        gt(cryptoPaymentsTable.expiresAt, now),
        tgUser
          ? eq(cryptoPaymentsTable.buyerTelegramId, tgUser.id)
          : eq(cryptoPaymentsTable.buyerEmailUserId, emailUser!.id),
      ),
    );

  if (!row) {
    res.status(404).json({ error: "Pending payment not found or not owned by you" });
    return;
  }

  await db
    .update(cryptoPaymentsTable)
    .set({ status: "expired" })
    .where(eq(cryptoPaymentsTable.id, row.id));

  res.json({ success: true });
});

router.get("/orders", requireMainAdmin, async (_req, res): Promise<void> => {
  const orders = await db
    .select()
    .from(ordersTable)
    .orderBy(desc(ordersTable.createdAt))
    .limit(500);
  res.json(orders);
});

router.get("/orders/product/:productId", requireMainAdmin, async (req, res): Promise<void> => {
  const productId = parseInt(String(req.params.productId ?? ""), 10);
  if (isNaN(productId)) {
    res.status(400).json({ error: "Invalid productId" });
    return;
  }
  const orders = await db
    .select()
    .from(ordersTable)
    .where(eq(ordersTable.productId, productId))
    .orderBy(desc(ordersTable.createdAt));
  res.json(orders);
});

export default router;
