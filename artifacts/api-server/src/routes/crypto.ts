import { Router, type IRouter, type Request, type Response, type NextFunction } from "express";
import { db, cryptoPaymentsTable, productsTable } from "@workspace/db";
import { eq } from "drizzle-orm";
import { GetCryptoPaymentStatusParams, ExtendCryptoInvoiceParams } from "@workspace/api-zod";
import {
  getTelegramUserFromRequest,
  getEmailUserFromRequest,
} from "../middlewares/telegramAuth";
import { getReceivingAddress, PAYMENT_WINDOW_MINUTES } from "../lib/tonPayments";
import { getTronReceivingAddress, pickUniqueTronAmount } from "../lib/tronPayments";
import { checkInvoiceRateLimit } from "../lib/cryptoInvoice";
import { logger } from "../lib/logger";

const router: IRouter = Router();

/** Accept either Telegram or email session; 401 if neither is present. */
function requireAnyUser(req: Request, res: Response, next: NextFunction): void {
  const tg = getTelegramUserFromRequest(req);
  const em = getEmailUserFromRequest(req);
  if (!tg && !em) {
    res.status(401).json({ error: "Not authenticated" });
    return;
  }
  next();
}

/**
 * Poll the status of a pending TON payment by its code. The buyer's client polls
 * this while the payment sheet is open; the actual finalization is done entirely
 * server-side by the read-only TON poller when it sees the matching on-chain
 * transfer. Expiry is reflected here immediately (without waiting for the poller).
 */
router.get("/crypto-payments/:code", async (req, res): Promise<void> => {
  const params = GetCryptoPaymentStatusParams.safeParse(req.params);
  if (!params.success) {
    res.status(400).json({ error: params.error.message });
    return;
  }
  const code = params.data.code.trim().toUpperCase();
  const [row] = await db
    .select()
    .from(cryptoPaymentsTable)
    .where(eq(cryptoPaymentsTable.code, code));
  if (!row) {
    res.status(404).json({ error: "Not found" });
    return;
  }
  const status =
    row.status === "pending" && row.expiresAt.getTime() < Date.now() ? "expired" : row.status;
  res.json({ status, expiresAt: row.expiresAt.toISOString() });
});

function isUniqueViolation(err: unknown): boolean {
  return typeof err === "object" && err !== null && (err as { code?: string }).code === "23505";
}

/**
 * Re-open an expired UNPAID invoice with a fresh payment window (same code, so
 * the buyer's existing TON comment stays valid). Only the invoice's owner may
 * extend it. TRON caution: while the row was expired another pending invoice
 * may have claimed the same amount (the uniqueness index only covers pending
 * rows), so on a unique violation we re-pick a fresh micro-tail — NEVER a plain
 * rounded amount (the poller matches TRON by exact amount).
 */
router.post("/crypto-payments/:code/extend", requireAnyUser, async (req, res): Promise<void> => {
  const params = ExtendCryptoInvoiceParams.safeParse(req.params);
  if (!params.success) {
    res.status(400).json({ error: params.error.message });
    return;
  }
  const code = params.data.code.trim().toUpperCase();

  const [row] = await db
    .select()
    .from(cryptoPaymentsTable)
    .where(eq(cryptoPaymentsTable.code, code));
  if (!row) {
    res.status(404).json({ error: "Invoice not found" });
    return;
  }

  // Ownership: the invoice must belong to the calling user.
  const tgUser = getTelegramUserFromRequest(req);
  const emailUser = getEmailUserFromRequest(req);
  const owns =
    (tgUser && row.buyerTelegramId === tgUser.id) ||
    (emailUser && row.buyerEmailUserId === emailUser.id);
  if (!owns) {
    res.status(403).json({ error: "Not your invoice" });
    return;
  }

  if (row.status === "paid") {
    res.status(409).json({ error: "Invoice already paid", code: "already_paid" });
    return;
  }

  // For product purchases, make sure the product is still buyable.
  if (row.productId != null) {
    const [product] = await db
      .select({
        status: productsTable.status,
        isActive: productsTable.isActive,
        quantityRemaining: productsTable.quantityRemaining,
      })
      .from(productsTable)
      .where(eq(productsTable.id, row.productId));
    if (
      !product ||
      product.status !== "published" ||
      !product.isActive ||
      product.quantityRemaining < 1
    ) {
      res.status(409).json({ error: "Product is no longer available", code: "sold_out" });
      return;
    }
  }

  // Extend is EXPIRED-ONLY: a still-active pending invoice must not be
  // refreshable, or the payment deadline could be bypassed indefinitely.
  const isExpired =
    row.status === "expired" ||
    (row.status === "pending" && row.expiresAt.getTime() <= Date.now());
  if (!isExpired) {
    res.status(409).json({ error: "Invoice is still active", code: "not_expired" });
    return;
  }

  // Same anti-spam gate as invoice creation, so extending can't be used to
  // hold unlimited concurrent pending invoices.
  if (tgUser) {
    const limited = await checkInvoiceRateLimit(tgUser.id);
    if (limited === "too_many_pending") {
      res.status(429).json({
        error: "You already have pending payments. Finish or wait for them to expire first.",
        code: "too_many_pending",
      });
      return;
    }
    if (limited === "rate_limited") {
      res.status(429).json({
        error: "Too many payment attempts. Please wait a few minutes and try again.",
        code: "rate_limited",
      });
      return;
    }
  }

  const address =
    row.network === "tron" ? await getTronReceivingAddress() : await getReceivingAddress();
  if (!address) {
    res.status(502).json({ error: "Payment provider is not configured yet" });
    return;
  }

  const expiresAt = new Date(Date.now() + PAYMENT_WINDOW_MINUTES * 60 * 1000);
  let amountUsdt = Number(row.amountUsdt);

  try {
    await db
      .update(cryptoPaymentsTable)
      .set({ status: "pending", expiresAt })
      .where(eq(cryptoPaymentsTable.id, row.id));
  } catch (err) {
    if (row.network === "tron" && isUniqueViolation(err)) {
      // Another pending TRON invoice took this exact amount while ours was
      // expired. Re-pick a fresh unique micro-tail on top of the original base.
      const baseUsdt = Math.floor(amountUsdt * 100) / 100;
      let updated = false;
      for (let attempt = 0; attempt < 8 && !updated; attempt++) {
        amountUsdt = await pickUniqueTronAmount(baseUsdt);
        try {
          await db
            .update(cryptoPaymentsTable)
            .set({ status: "pending", expiresAt, amountUsdt: amountUsdt.toFixed(6) })
            .where(eq(cryptoPaymentsTable.id, row.id));
          updated = true;
        } catch (e) {
          if (isUniqueViolation(e)) continue;
          throw e;
        }
      }
      if (!updated) {
        res.status(502).json({ error: "Could not allocate a unique payment amount" });
        return;
      }
    } else {
      logger.error({ err, code }, "Failed to extend crypto invoice");
      res.status(502).json({ error: "Failed to extend invoice" });
      return;
    }
  }

  res.json({
    address,
    amount: amountUsdt,
    code: row.code,
    network: row.network as "ton" | "tron",
    expiresAt: expiresAt.toISOString(),
    fiatAmount: Number(row.fiatAmount),
    fiatCurrency: row.fiatCurrency,
    referralDiscountPercent: Number(row.referralDiscountPercent ?? 0),
  });
});

export default router;
