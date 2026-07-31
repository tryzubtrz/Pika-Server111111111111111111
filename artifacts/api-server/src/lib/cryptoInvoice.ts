import { and, eq, gt, sql } from "drizzle-orm";
import { db, cryptoPaymentsTable } from "@workspace/db";
import { fiatToUsdt, generatePaymentCode, PAYMENT_WINDOW_MINUTES } from "./tonPayments";
import { pickUniqueTronAmount } from "./tronPayments";
import { getMaxOpenInvoices } from "./features";

/** Fallback max concurrent unpaid invoices (overridable via admin settings). */
export const MAX_ACTIVE_PENDING_INVOICES = 5;
/** Max invoice creations per rolling window (anti-flood for the pollers). */
export const MAX_INVOICES_PER_WINDOW = 6;
export const INVOICE_WINDOW_MS = 10 * 60 * 1000;

function isUniqueViolation(err: unknown): boolean {
  return typeof err === "object" && err !== null && (err as { code?: string }).code === "23505";
}

export type InvoiceRateLimit = "too_many_pending" | "rate_limited" | null;

/**
 * Shared anti-spam gate for crypto invoice creation (purchases AND top-ups share
 * the same cap so a user can't dodge it by mixing the two). Admins (no telegram
 * user) skip this entirely — call only for real buyers.
 */
export async function checkInvoiceRateLimit(buyerTelegramId: number): Promise<InvoiceRateLimit> {
  const now = new Date();
  const [activeRow] = await db
    .select({ c: sql<number>`count(*)::int` })
    .from(cryptoPaymentsTable)
    .where(
      and(
        eq(cryptoPaymentsTable.buyerTelegramId, buyerTelegramId),
        eq(cryptoPaymentsTable.status, "pending"),
        gt(cryptoPaymentsTable.expiresAt, now),
      ),
    );
  const maxPending = await getMaxOpenInvoices();
  if (Number(activeRow?.c ?? 0) >= maxPending) return "too_many_pending";

  const windowStart = new Date(Date.now() - INVOICE_WINDOW_MS);
  const [recentRow] = await db
    .select({ c: sql<number>`count(*)::int` })
    .from(cryptoPaymentsTable)
    .where(
      and(
        eq(cryptoPaymentsTable.buyerTelegramId, buyerTelegramId),
        gt(cryptoPaymentsTable.createdAt, windowStart),
      ),
    );
  if (Number(recentRow?.c ?? 0) >= MAX_INVOICES_PER_WINDOW) return "rate_limited";
  return null;
}

export interface CreateInvoiceParams {
  network: "ton" | "tron";
  address: string;
  /** Amount in the given fiat currency the invoice is denominated in. */
  fiatAmount: number;
  currency: string;
  /** "purchase" fulfils a product order; "topup" credits the wallet balance; "delivery" is a delivery-request invoice (also decrements stock + creates order). */
  purpose: "purchase" | "topup" | "delivery";
  productId: number | null;
  discountCode: string | null;
  buyer: { id: number; username?: string; first_name?: string } | null;
  /** Email user ID for email-auth buyers. Mutually exclusive with buyer. */
  emailUserId?: number;
  /** Override the default payment window (in minutes). Comes from payment_providers.timeout_minutes. */
  timeoutMinutes?: number;
}

export interface InvoiceResult {
  address: string;
  amount: number;
  code: string;
  network: "ton" | "tron";
  expiresAt: string;
  fiatAmount: number;
  fiatCurrency: string;
}

/**
 * Insert a pending `crypto_payments` row and return the buyer-facing payment
 * instructions. TON is matched by code-in-comment; TRON has no memo, so each
 * pending amount must be UNIQUE — we retry with a fresh micro-tail on a unique
 * violation so two invoices can never share an amount. NEVER collapse the TRON
 * amount to a plain rounded value (the poller matches TRON by exact amount).
 */
export async function createCryptoInvoice(p: CreateInvoiceParams): Promise<InvoiceResult> {
  const baseUsdt = await fiatToUsdt(p.fiatAmount, p.currency);
  const code = generatePaymentCode();
  const windowMinutes = p.timeoutMinutes ?? PAYMENT_WINDOW_MINUTES;
  const expiresAt = new Date(Date.now() + windowMinutes * 60 * 1000);
  const baseValues = {
    code,
    network: p.network,
    purpose: p.purpose,
    productId: p.productId,
    discountCode: p.discountCode || null,
    buyerTelegramId: p.buyer?.id ?? null,
    buyerEmailUserId: p.emailUserId ?? null,
    buyerUsername: p.buyer?.username ?? null,
    buyerFirstName: p.buyer?.first_name?.slice(0, 32) ?? null,
    fiatAmount: p.fiatAmount.toFixed(2),
    fiatCurrency: p.currency,
    referralDiscountPercent: "0",
    expiresAt,
  };

  let amountUsdt = baseUsdt;
  if (p.network === "tron") {
    let inserted = false;
    for (let attempt = 0; attempt < 8 && !inserted; attempt++) {
      amountUsdt = await pickUniqueTronAmount(baseUsdt);
      try {
        await db
          .insert(cryptoPaymentsTable)
          .values({ ...baseValues, amountUsdt: amountUsdt.toFixed(6) });
        inserted = true;
      } catch (e) {
        if (isUniqueViolation(e)) continue;
        throw e;
      }
    }
    if (!inserted) throw new Error("could not allocate a unique TRON amount");
  } else {
    await db.insert(cryptoPaymentsTable).values({ ...baseValues, amountUsdt: amountUsdt.toFixed(6) });
  }

  return {
    address: p.address,
    amount: amountUsdt,
    code,
    network: p.network,
    expiresAt: expiresAt.toISOString(),
    fiatAmount: Number(p.fiatAmount.toFixed(2)),
    fiatCurrency: p.currency,
  };
}
