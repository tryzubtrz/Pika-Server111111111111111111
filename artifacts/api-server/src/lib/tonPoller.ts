import { db, cryptoPaymentsTable, deliveryRequestsTable, productsTable } from "@workspace/db";
import { and, eq, lt } from "drizzle-orm";
import { logger } from "./logger";
import { fetchIncomingUsdtTransfers, isTonConfigured } from "./tonPayments";
import { finalizePaidOrder } from "../routes/products";
import { creditTopup } from "./wallet";
import { sendMessage, sendPhoto } from "./telegramApi";

/**
 * If the given crypto payment row is linked to a delivery request, mark that
 * request as paid and notify the buyer. Called after a successful finalization.
 */
async function settleLinkedDeliveryRequest(cryptoPaymentDbId: number): Promise<void> {
  const [deliveryReq] = await db
    .select()
    .from(deliveryRequestsTable)
    .where(eq(deliveryRequestsTable.cryptoPaymentId, cryptoPaymentDbId))
    .limit(1);
  if (!deliveryReq) return;

  await db
    .update(deliveryRequestsTable)
    .set({ status: "paid" })
    .where(eq(deliveryRequestsTable.id, deliveryReq.id));

  const [product] = deliveryReq.productId != null
    ? await db.select().from(productsTable).where(eq(productsTable.id, deliveryReq.productId)).limit(1)
    : [];

  // Build notification — include the stash address + photo so the buyer has
  // full pickup context even before admin ships.
  const stashAddress = product?.address;
  const stashPhoto = product?.locationPhotos?.[0] ?? product?.locationPhoto;

  let msg =
    `✅ <b>Оплату підтверджено!</b>\n\n` +
    `Товар: <b>${product?.title ?? `#${deliveryReq.productId}`}</b>\n` +
    `📦 Ми отримали оплату і скоро відправимо посилку на адресу:\n` +
    `<i>${deliveryReq.addressText}</i>`;

  if (stashAddress) {
    msg += `\n\n📍 <b>Адреса схованки:</b> ${stashAddress}`;
  }

  if (stashPhoto) {
    const ok = await sendPhoto(deliveryReq.userId, stashPhoto, msg).catch(() => false);
    if (!ok) await sendMessage(deliveryReq.userId, msg).catch(() => void 0);
  } else {
    await sendMessage(deliveryReq.userId, msg).catch(() => void 0);
  }
}

const POLL_INTERVAL_MS = 15_000;
/** Tolerance (USDT) for rounding when matching the received amount. */
const AMOUNT_TOLERANCE = 0.01;
/**
 * Grace period past `expiresAt` before a pending payment is marked expired. The
 * buyer-facing countdown ends at `expiresAt`, but an on-chain transfer sent near
 * the deadline can take a few minutes to confirm and appear on tonapi. We keep
 * the row claimable during this grace so we never drop a real, already-sent
 * payment. Only transfers arriving after the grace are treated as truly late.
 */
const EXPIRY_GRACE_MS = 20 * 60 * 1000;

/**
 * Scan recent incoming USDT transfers to the owner wallet and finalize any that
 * match a pending payment by its `code` (carried in the transfer comment) and
 * amount. The on-chain transfer is the authoritative proof of payment — nothing
 * from the client is trusted. Idempotent: finalizePaidOrder dedupes on the tx
 * hash, and we skip payments already marked paid.
 */
async function processIncomingTransfers(): Promise<void> {
  const transfers = await fetchIncomingUsdtTransfers(50);
  for (const tx of transfers) {
    if (!tx.comment || !tx.txHash) continue;
    const code = tx.comment.trim().toUpperCase();

    const [pending] = await db
      .select()
      .from(cryptoPaymentsTable)
      .where(and(eq(cryptoPaymentsTable.code, code), eq(cryptoPaymentsTable.network, "ton")));
    if (!pending) continue;
    if (pending.status === "paid") continue; // already finalized on a prior tick
    if (pending.status === "expired") {
      // The buyer sent USDT after we gave up on this invoice. Never auto-fulfill
      // a stale invoice (price/discount may be outdated) — flag for manual review.
      logger.error(
        { code, txHash: tx.txHash, productId: pending.productId, received: tx.amountUsdt },
        "TON payment received for an already-expired invoice — manual review/refund",
      );
      continue;
    }

    const expected = Number(pending.amountUsdt);
    if (tx.amountUsdt + AMOUNT_TOLERANCE < expected) {
      logger.warn(
        { code, expected, received: tx.amountUsdt, txHash: tx.txHash },
        "TON underpayment — not finalizing, manual review",
      );
      continue;
    }

    // Wallet top-up: credit the buyer's balance instead of fulfilling an order.
    // creditTopup atomically flips pending→paid and credits, so we skip the
    // generic mark-paid below.
    if (pending.purpose === "topup") {
      const r = await creditTopup(pending, tx.txHash);
      if (r === "error") {
        logger.error(
          { code, txHash: tx.txHash, paymentId: pending.id },
          "TON top-up matched but could not be credited — manual review",
        );
      }
      continue;
    }

    // delivery purpose uses the same finalization path as purchase (stock decrement +
    // order creation), but also triggers delivery-request settlement below.
    if (pending.productId == null) continue; // purchase/delivery rows always carry a product
    const result = await finalizePaidOrder({
      productId: pending.productId,
      discountCode: pending.discountCode ?? undefined,
      buyer:
        pending.buyerTelegramId != null
          ? {
              id: pending.buyerTelegramId,
              username: pending.buyerUsername ?? undefined,
              first_name: pending.buyerFirstName ?? undefined,
            }
          : null,
      emailUserId: pending.buyerEmailUserId ?? undefined,
      pricePaid: Number(pending.fiatAmount),
      currency: pending.fiatCurrency,
      paymentMethod: "ton",
      cryptoPaymentUuid: tx.txHash,
      amountUsd: Number(pending.amountUsdt),
    });

    if (result === "soldout") {
      logger.error(
        { code, txHash: tx.txHash, productId: pending.productId, received: tx.amountUsdt },
        "OVERSELL: TON payment captured but product out of stock — issue a manual refund",
      );
    }

    // Mark paid regardless (order recorded, duplicate, or sold-out-needs-refund)
    // so we don't reprocess this payment on the next poll.
    await db
      .update(cryptoPaymentsTable)
      .set({ status: "paid", txHash: tx.txHash, paidAt: new Date() })
      .where(eq(cryptoPaymentsTable.id, pending.id));

    // If this payment was created for a delivery request, mark it paid and notify buyer.
    if (result === "ok") {
      await settleLinkedDeliveryRequest(pending.id).catch((err) =>
        logger.error({ err, paymentId: pending.id }, "TON: failed to settle linked delivery request"),
      );
    }
  }
}

/**
 * Mark expired the pending payments whose window (plus the confirmation grace)
 * has elapsed. Runs BEFORE matching so a truly-late transfer hits an already
 * "expired" row and is flagged rather than auto-fulfilled.
 */
async function expireStalePayments(): Promise<void> {
  const cutoff = new Date(Date.now() - EXPIRY_GRACE_MS);
  await db
    .update(cryptoPaymentsTable)
    .set({ status: "expired" })
    .where(
      and(
        eq(cryptoPaymentsTable.status, "pending"),
        eq(cryptoPaymentsTable.network, "ton"),
        lt(cryptoPaymentsTable.expiresAt, cutoff),
      ),
    );
}

async function tick(): Promise<void> {
  try {
    if (!(await isTonConfigured())) return;
    await expireStalePayments();
    await processIncomingTransfers();
  } catch (err) {
    logger.error({ err }, "TON payment poller tick failed");
  }
}

/** Start the TON incoming-payment poller (every 15s). */
export function startTonPaymentPoller(): void {
  void tick();
  setInterval(() => void tick(), POLL_INTERVAL_MS);
}
