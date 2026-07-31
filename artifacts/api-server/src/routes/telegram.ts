import { Router, type IRouter } from "express";
import { db, productsTable, botProcessedUpdatesTable } from "@workspace/db";
import { and, eq, lt } from "drizzle-orm";
import {
  getWebhookSecret,
  answerPreCheckoutQuery,
  decodeInvoicePayload,
} from "../lib/telegramPayments";
import { handleBotMessage } from "../lib/botFlows";
import { finalizePaidOrder } from "./products";

const router: IRouter = Router();

// A 'processing' webhook claim older than this is assumed abandoned (the
// handling process crashed) and may be reclaimed by a later redelivery.
const STALE_CLAIM_MS = 5 * 60 * 1000;

interface TgFrom {
  id: number;
  username?: string;
  first_name?: string;
  language_code?: string;
}

interface TgSuccessfulPayment {
  currency: string;
  total_amount: number;
  invoice_payload: string;
  telegram_payment_charge_id?: string;
  provider_payment_charge_id?: string;
}

interface TgUpdate {
  update_id?: number;
  pre_checkout_query?: {
    id: string;
    from: TgFrom;
    currency: string;
    total_amount: number;
    invoice_payload: string;
  };
  message?: {
    message_id?: number;
    from?: TgFrom;
    chat?: { id: number };
    text?: string;
    successful_payment?: TgSuccessfulPayment;
  };
}

router.post("/telegram/webhook", async (req, res): Promise<void> => {
  // Telegram authenticates the webhook via the secret_token set on setWebhook,
  // returned in this header. Reject anything else. getWebhookSecret() fails
  // closed (throws) if SESSION_SECRET is missing, so a misconfigured server
  // rejects all webhook traffic rather than accepting forged requests.
  let expectedSecret: string;
  try {
    expectedSecret = getWebhookSecret();
  } catch (err) {
    req.log.error({ err }, "Cannot verify Telegram webhook: secret unavailable");
    res.status(403).json({ error: "Forbidden" });
    return;
  }
  const provided = req.header("X-Telegram-Bot-Api-Secret-Token");
  if (!provided || provided !== expectedSecret) {
    res.status(403).json({ error: "Forbidden" });
    return;
  }

  const update = req.body as TgUpdate;
  const updateId = update.update_id ?? null;

  // Lease-based idempotency. Telegram redelivers a webhook (same update_id)
  // whenever it doesn't get a prompt 200, which could otherwise double-process a
  // message (e.g. insert a support request twice). We CLAIM the update_id before
  // running side effects, mark it 'done' on success, and DELETE the claim on
  // failure so Telegram's next delivery can retry. A crash between claim and
  // completion would strand a 'processing' row; the claim is therefore a lease —
  // a 'processing' row older than the stale window is treated as abandoned and
  // reclaimed by the next delivery, so no update is permanently dropped.
  // Pre-checkout is exempt (must answer within ~10s, naturally idempotent).
  const claimUpdate = async (id: number): Promise<boolean> => {
    // Fast path: nobody has claimed this update yet.
    const inserted = await db
      .insert(botProcessedUpdatesTable)
      .values({ updateId: id, status: "processing", claimedAt: new Date() })
      .onConflictDoNothing()
      .returning({ updateId: botProcessedUpdatesTable.updateId });
    if (inserted.length > 0) return true;
    // A row exists. Reclaim only if it's a stale 'processing' lease (a prior
    // attempt that crashed); a 'done' row or a fresh in-flight lease is a dup.
    const staleBefore = new Date(Date.now() - STALE_CLAIM_MS);
    const reclaimed = await db
      .update(botProcessedUpdatesTable)
      .set({ claimedAt: new Date() })
      .where(
        and(
          eq(botProcessedUpdatesTable.updateId, id),
          eq(botProcessedUpdatesTable.status, "processing"),
          lt(botProcessedUpdatesTable.claimedAt, staleBefore),
        ),
      )
      .returning({ updateId: botProcessedUpdatesTable.updateId });
    return reclaimed.length > 0;
  };
  const markDone = async (): Promise<void> => {
    if (updateId != null) {
      await db
        .update(botProcessedUpdatesTable)
        .set({ status: "done" })
        .where(eq(botProcessedUpdatesTable.updateId, updateId));
    }
  };
  // Release the claim after a failure so a retry can reprocess. Best-effort: a
  // failed delete just leaves a 'processing' lease, which the stale-reclaim path
  // recovers later — so swallow errors here rather than masking the 5xx.
  const releaseClaim = async (): Promise<void> => {
    if (updateId == null) return;
    try {
      await db.delete(botProcessedUpdatesTable).where(eq(botProcessedUpdatesTable.updateId, updateId));
    } catch (err) {
      req.log.error({ err, updateId }, "Failed to release webhook claim (stale-reclaim will recover)");
    }
  };
  if (updateId != null && !update.pre_checkout_query) {
    if (!(await claimUpdate(updateId))) {
      // Already handled or being handled by another delivery — ack and stop.
      res.json({ ok: true });
      return;
    }
  }

  // 1) Pre-checkout: Telegram expects an answer within 10 seconds. Re-validate
  //    that the product still exists and is in stock before approving.
  if (update.pre_checkout_query) {
    const q = update.pre_checkout_query;
    const payload = decodeInvoicePayload(q.invoice_payload);
    let ok = false;
    let error = "This item is no longer available.";
    if (payload) {
      const [product] = await db
        .select()
        .from(productsTable)
        .where(eq(productsTable.id, payload.productId));
      if (product && product.isActive && product.quantityRemaining >= 1) {
        ok = true;
      } else {
        error = "Sorry, this drop just sold out.";
      }
    }
    try {
      await answerPreCheckoutQuery(q.id, ok, ok ? undefined : error);
    } catch (err) {
      req.log.error({ err }, "answerPreCheckoutQuery failed");
    }
    res.json({ ok: true });
    return;
  }

  // 2) Successful payment: money is captured. Finalize the order atomically.
  const sp = update.message?.successful_payment;
  if (sp) {
    const payload = decodeInvoicePayload(sp.invoice_payload);
    if (!payload) {
      // Permanent failure — retrying can't help, so finalize the claim and ack.
      req.log.error({ payload: sp.invoice_payload }, "Unparseable successful_payment payload");
      await markDone();
      res.json({ ok: true });
      return;
    }
    const buyer = update.message?.from ?? null;
    try {
      const result = await finalizePaidOrder({
        productId: payload.productId,
        discountCode: payload.discountCode,
        buyer,
        pricePaid: sp.total_amount / 100,
        currency: sp.currency,
        telegramPaymentChargeId: sp.telegram_payment_charge_id,
        providerPaymentChargeId: sp.provider_payment_charge_id,
      });
      if (result === "soldout") {
        // Payment captured but the item sold out in a race — needs manual refund.
        req.log.error(
          {
            productId: payload.productId,
            buyerTelegramId: buyer?.id,
            telegramPaymentChargeId: sp.telegram_payment_charge_id,
            providerPaymentChargeId: sp.provider_payment_charge_id,
            totalAmount: sp.total_amount,
            currency: sp.currency,
          },
          "OVERSELL: payment captured but product out of stock — issue a manual refund",
        );
      }
    } catch (err) {
      // Finalize failed (order-level idempotency on telegram_payment_charge_id
      // makes reprocessing safe). Release the claim and ask Telegram to retry so
      // a captured payment is never dropped.
      req.log.error({ err }, "finalizePaidOrder failed; releasing claim for retry");
      await releaseClaim();
      res.status(500).json({ error: "processing failed" });
      return;
    }
    await markDone();
    res.json({ ok: true });
    return;
  }

  // 3) Text/button messages: the guide, support requests, sub-admin login, the
  //    owner password button, and admin request review — all handled centrally.
  const text = update.message?.text;
  if (text) {
    const fromId = update.message?.from?.id;
    const chatId = update.message?.chat?.id;
    const messageId = update.message?.message_id;
    if (fromId && chatId && messageId) {
      try {
        await handleBotMessage({
          fromId,
          chatId,
          messageId,
          username: update.message?.from?.username,
          firstName: update.message?.from?.first_name,
          languageCode: update.message?.from?.language_code,
          text,
        });
      } catch (err) {
        // Handling failed — release the claim and return 5xx so Telegram
        // redelivers instead of the message being silently dropped.
        req.log.error({ err }, "Failed handling bot message; releasing claim for retry");
        await releaseClaim();
        res.status(500).json({ error: "processing failed" });
        return;
      }
    }
    await markDone();
    res.json({ ok: true });
    return;
  }

  // Any other update type (no actionable content) — finalize the claim and ack.
  await markDone();
  res.json({ ok: true });
});

export default router;
