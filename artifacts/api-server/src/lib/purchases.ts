import { db, ordersTable, cryptoPaymentsTable, productsTable } from "@workspace/db";
import { and, eq, desc, inArray, or, isNull } from "drizzle-orm";
import { getReceivingAddress } from "./tonPayments";
import { getTronReceivingAddress } from "./tronPayments";

/** Map an order's payment method to a buyer-facing network label. */
function methodToNetwork(method: string): string | null {
  if (method === "ton") return "ton";
  if (method === "usdt-tron") return "tron";
  return null;
}

export interface Purchase {
  id: string;
  productId: number;
  productTitle: string;
  status: "paid" | "awaiting" | "expired";
  amount: string;
  currency: string;
  network: string | null;
  code: string | null;
  amountUsdt: number | null;
  address: string | null;
  txHash: string | null;
  referralDiscountPercent: number | null;
  createdAt: string;
  expiresAt: string | null;
}

export interface BuyerRef {
  telegramId?: number;
  emailUserId?: number;
}

/**
 * Build a user's purchase list: paid orders plus their pending ("awaiting") and
 * expired crypto invoices, newest first. Awaiting rows carry the resume fields
 * (amountUsdt/address/referralDiscountPercent) so the buyer can reopen the
 * existing invoice; lapsed invoices are reflected as expired immediately.
 *
 * Accepts either a Telegram user ID or an email user ID.
 */
export async function getUserPurchases(buyer: BuyerRef): Promise<Purchase[]> {
  const orderCondition =
    buyer.emailUserId != null
      ? eq(ordersTable.buyerEmailUserId, buyer.emailUserId)
      : eq(ordersTable.buyerTelegramId, buyer.telegramId!);

  const pendingCondition =
    buyer.emailUserId != null
      ? eq(cryptoPaymentsTable.buyerEmailUserId, buyer.emailUserId)
      : eq(cryptoPaymentsTable.buyerTelegramId, buyer.telegramId!);

  const paidRows = await db
    .select({
      id: ordersTable.id,
      productId: ordersTable.productId,
      productTitle: ordersTable.productTitle,
      pricePaid: ordersTable.pricePaid,
      currency: ordersTable.currency,
      paymentMethod: ordersTable.paymentMethod,
      createdAt: ordersTable.createdAt,
      // The on-chain tx hash lives on the order; join the original invoice back
      // to recover the buyer-facing code + exact USDT amount so an admin can
      // reconcile the payment ("you paid THIS transaction" / "you didn't").
      cryptoPaymentUuid: ordersTable.cryptoPaymentUuid,
      telegramPaymentChargeId: ordersTable.telegramPaymentChargeId,
      code: cryptoPaymentsTable.code,
      paidAmountUsdt: cryptoPaymentsTable.amountUsdt,
    })
    .from(ordersTable)
    .leftJoin(
      cryptoPaymentsTable,
      eq(cryptoPaymentsTable.txHash, ordersTable.cryptoPaymentUuid),
    )
    .where(orderCondition)
    .orderBy(desc(ordersTable.createdAt));

  const pendingRows = await db
    .select({
      code: cryptoPaymentsTable.code,
      productId: cryptoPaymentsTable.productId,
      productTitle: productsTable.title,
      fiatAmount: cryptoPaymentsTable.fiatAmount,
      fiatCurrency: cryptoPaymentsTable.fiatCurrency,
      amountUsdt: cryptoPaymentsTable.amountUsdt,
      referralDiscountPercent: cryptoPaymentsTable.referralDiscountPercent,
      network: cryptoPaymentsTable.network,
      status: cryptoPaymentsTable.status,
      createdAt: cryptoPaymentsTable.createdAt,
      expiresAt: cryptoPaymentsTable.expiresAt,
    })
    .from(cryptoPaymentsTable)
    .innerJoin(productsTable, eq(productsTable.id, cryptoPaymentsTable.productId))
    .where(
      and(
        pendingCondition,
        inArray(cryptoPaymentsTable.status, ["pending", "expired"]),
      ),
    )
    .orderBy(desc(cryptoPaymentsTable.createdAt));

  // Resolve the current receiving wallets once so a buyer resuming a pending
  // invoice always sends to the wallet the pollers are actually watching.
  const [tonAddress, tronAddress] = await Promise.all([
    getReceivingAddress(),
    getTronReceivingAddress(),
  ]);
  const now = Date.now();

  return [
    ...paidRows.map((o) => ({
      id: String(o.id),
      productId: o.productId,
      productTitle: o.productTitle,
      status: "paid" as const,
      amount: o.pricePaid,
      currency: o.currency,
      network: methodToNetwork(o.paymentMethod),
      code: o.code,
      amountUsdt: o.paidAmountUsdt != null ? Number(o.paidAmountUsdt) : null,
      address: null,
      // For crypto orders this is the on-chain tx hash; for Telegram payments it
      // is the charge id — either way, the identifier to look the payment up.
      txHash: o.cryptoPaymentUuid ?? o.telegramPaymentChargeId,
      referralDiscountPercent: null,
      createdAt: o.createdAt.toISOString(),
      expiresAt: null,
    })),
    ...pendingRows.map((p) => {
      const expired = p.status === "expired" || p.expiresAt.getTime() < now;
      return {
        id: p.code,
        // innerJoin on products guarantees a non-null productId (topup rows,
        // which have productId=null, are excluded by the join).
        productId: p.productId as number,
        productTitle: p.productTitle,
        status: expired ? ("expired" as const) : ("awaiting" as const),
        amount: p.fiatAmount,
        currency: p.fiatCurrency,
        network: p.network,
        code: p.code,
        amountUsdt: expired ? null : Number(p.amountUsdt),
        address: expired ? null : p.network === "tron" ? tronAddress : tonAddress,
        txHash: null,
        referralDiscountPercent: expired ? null : Number(p.referralDiscountPercent),
        createdAt: p.createdAt.toISOString(),
        expiresAt: p.expiresAt.toISOString(),
      };
    }),
  ].sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
}

/** @deprecated Use getUserPurchases({ telegramId }) instead. */
export async function getUserPurchasesByTelegramId(telegramId: number): Promise<Purchase[]> {
  return getUserPurchases({ telegramId });
}
