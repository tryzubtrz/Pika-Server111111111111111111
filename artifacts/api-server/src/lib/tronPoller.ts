import { db, cryptoPaymentsTable, deliveryRequestsTable, productsTable } from "@workspace/db";
import { and, eq, lt } from "drizzle-orm";
import { logger } from "./logger";
import { fetchIncomingUsdtTrc20Transfers, isTronConfigured } from "./tronPayments";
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
/**
 * Grace period past `expiresAt` before a pending TRON payment is marked expired.
 * The buyer-facing countdown ends at `expiresAt`, but an on-chain transfer sent
 * near the deadline can take a few minutes to confirm and appear on TronGrid. We
 * keep the row claimable during this grace so we never drop a real, already-sent
 * payment. Only transfers arriving after the grace are treated as truly late.
 */
const EXPIRY_GRACE_MS = 20 * 60 * 1000;

function amountKey(usdt: number): string {
  return (Math.round(usdt * 1e6) / 1e6).toFixed(6);
}

/**
 * Scan recent incoming TRC-20 USDT transfers to the owner wallet and finalize
 * any that match a pending TRON payment by its EXACT amount. TRON transfers have
 * no memo, so the unique per-payment amount is the only link between a transfer
 * and an order. The on-chain transfer is the authoritative proof of payment —
 * nothing from the client is trusted. Idempotent: finalizePaidOrder dedupes on
 * the tx hash, and we skip payments already marked paid.
 */
async function processIncomingTransfers(): Promise<void> {
  const transfers = await fetchIncomingUsdtTrc20Transfers(50);
  for (const tx of transfers) {
    if (!tx.txHash) continue;
    const target = amountKey(tx.amountUsdt);

    const rows = await db
      .select()
      .from(cryptoPaymentsTable)
      .where(and(eq(cryptoPaymentsTable.network, "tron"), eq(cryptoPaymentsTable.amountUsdt, target)));
    if (rows.length === 0) continue;

    // If we already recorded this exact tx as paid, it's a re-scan — skip silently.
    if (rows.some((r) => r.status === "paid" && r.txHash === tx.txHash)) continue;

    const pendingRows = rows.filter((r) => r.status === "pending");
    if (pendingRows.length === 0) {
      // A transfer for an expired/unknown invoice — flag for manual review, never auto-fulfill.
      logger.error(
        { amount: target, txHash: tx.txHash },
        "TRON payment for an expired/unknown invoice — manual review/refund",
      );
      continue;
    }
    if (pendingRows.length > 1) {
      // The partial unique index should make this impossible; if it ever happens,
      // do NOT guess which order to fulfill — a wrong guess misattributes a real
      // payment. Flag for manual resolution instead.
      logger.error(
        { amount: target, txHash: tx.txHash, count: pendingRows.length },
        "AMBIGUOUS: multiple pending TRON invoices share this exact amount — manual review",
      );
      continue;
    }

    const pending = pendingRows[0]!;

    // Wallet top-up: credit the buyer's balance instead of fulfilling an order.
    // creditTopup atomically flips pending→paid and credits, so we skip the
    // generic mark-paid below.
    if (pending.purpose === "topup") {
      const r = await creditTopup(pending, tx.txHash);
      if (r === "error") {
        logger.error(
          { amount: target, txHash: tx.txHash, paymentId: pending.id },
          "TRON top-up matched but could not be credited — manual review",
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
      paymentMethod: "usdt-tron",
      cryptoPaymentUuid: tx.txHash,
      amountUsd: Number(pending.amountUsdt),
    });

    if (result === "duplicate") {
      // This tx hash was already consumed by another order/invoice — do NOT mark
      // this pending row paid (that would misattribute the payment). Leave it
      // pending so it expires naturally; flag for review.
      logger.error(
        { amount: target, txHash: tx.txHash, invoiceId: pending.id },
        "TRON tx already finalized elsewhere — not attributing to this pending invoice",
      );
      continue;
    }

    if (result === "soldout") {
      logger.error(
        { amount: target, txHash: tx.txHash, productId: pending.productId },
        "OVERSELL: TRON payment captured but product out of stock — issue a manual refund",
      );
    }

    // result is "ok" or "soldout": the payment is genuinely attributed to this
    // invoice, so record it as paid (soldout is still paid → manual refund).
    await db
      .update(cryptoPaymentsTable)
      .set({ status: "paid", txHash: tx.txHash, paidAt: new Date() })
      .where(eq(cryptoPaymentsTable.id, pending.id));

    // If this payment was created for a delivery request, mark it paid and notify buyer.
    if (result === "ok") {
      await settleLinkedDeliveryRequest(pending.id).catch((err) =>
        logger.error({ err, paymentId: pending.id }, "TRON: failed to settle linked delivery request"),
      );
    }
  }
}

/**
 * Mark expired the pending TRON payments whose window (plus the confirmation
 * grace) has elapsed. Runs BEFORE matching so a truly-late transfer hits an
 * already "expired" row and is flagged rather than auto-fulfilled.
 */
async function expireStalePayments(): Promise<void> {
  const cutoff = new Date(Date.now() - EXPIRY_GRACE_MS);
  await db
    .update(cryptoPaymentsTable)
    .set({ status: "expired" })
    .where(
      and(
        eq(cryptoPaymentsTable.status, "pending"),
        eq(cryptoPaymentsTable.network, "tron"),
        lt(cryptoPaymentsTable.expiresAt, cutoff),
      ),
    );
}

async function tick(): Promise<void> {
  try {
    if (!(await isTronConfigured())) return;
    await expireStalePayments();
    await processIncomingTransfers();
  } catch (err) {
    logger.error({ err }, "TRON payment poller tick failed");
  }
}

/** Start the TRON incoming-payment poller (every 15s). */
export function startTronPaymentPoller(): void {
  void tick();
  setInterval(() => void tick(), POLL_INTERVAL_MS);
}
