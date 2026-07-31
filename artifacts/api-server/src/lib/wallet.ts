import { and, desc, eq, gte, sql } from "drizzle-orm";
import {
  db,
  usersTable,
  emailUsersTable,
  walletTransactionsTable,
  cryptoPaymentsTable,
  type WalletTransaction,
  type CryptoPayment,
} from "@workspace/db";

/**
 * A drizzle transaction handle. Balance mutations MUST run inside a transaction
 * so the `users.balanceUsd` UPDATE and the `wallet_transactions` ledger insert
 * commit together (or roll back together) — the ledger can never diverge from
 * the cached balance.
 */
export type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

export type WalletTxType =
  | "referral"
  | "topup"
  | "purchase"
  | "withdrawal"
  | "withdrawal_refund";

export interface BalanceChange {
  /** Telegram user ID. Exactly one of userTelegramId or emailUserId must be set. */
  userTelegramId?: number;
  /** Email user ID. Exactly one of userTelegramId or emailUserId must be set. */
  emailUserId?: number;
  /** Positive magnitude in USD. */
  amountUsd: number;
  type: WalletTxType;
  refType?: string;
  refId?: string | number;
  note?: string;
}

function usd(n: number): string {
  return n.toFixed(2);
}

/**
 * Credit a user's balance (referral / topup / withdrawal_refund) and append the
 * matching ledger row, atomically within the given transaction. Returns the new
 * balance.
 */
export async function creditBalance(tx: Tx, change: BalanceChange): Promise<string> {
  const amount = usd(change.amountUsd);

  let balanceAfter: string;

  if (change.emailUserId != null) {
    const [row] = await tx
      .update(emailUsersTable)
      .set({ balanceUsd: sql`${emailUsersTable.balanceUsd} + ${amount}::numeric` })
      .where(eq(emailUsersTable.id, change.emailUserId))
      .returning({ balanceAfter: emailUsersTable.balanceUsd });
    if (!row) throw new Error(`creditBalance: email user ${change.emailUserId} not found`);
    balanceAfter = row.balanceAfter;
  } else if (change.userTelegramId != null) {
    const [row] = await tx
      .update(usersTable)
      .set({ balanceUsd: sql`${usersTable.balanceUsd} + ${amount}::numeric` })
      .where(eq(usersTable.telegramId, change.userTelegramId))
      .returning({ balanceAfter: usersTable.balanceUsd });
    if (!row) throw new Error(`creditBalance: telegram user ${change.userTelegramId} not found`);
    balanceAfter = row.balanceAfter;
  } else {
    throw new Error("creditBalance: either userTelegramId or emailUserId must be set");
  }

  await tx.insert(walletTransactionsTable).values({
    userTelegramId: change.emailUserId != null ? null : change.userTelegramId,
    emailUserId: change.emailUserId ?? null,
    type: change.type,
    amountUsd: amount,
    balanceAfter,
    refType: change.refType ?? null,
    refId: change.refId != null ? String(change.refId) : null,
    note: change.note ?? null,
  });
  return balanceAfter;
}

export interface DebitResult {
  ok: boolean;
  balanceAfter?: string;
}

/**
 * Debit a user's balance (purchase / withdrawal) with a GUARDED atomic UPDATE
 * (`WHERE balance >= amount`) so concurrent debits can never overdraw. Returns
 * `{ ok: false }` (and writes NO ledger row) when the balance is insufficient.
 */
export async function debitBalance(tx: Tx, change: BalanceChange): Promise<DebitResult> {
  const amount = usd(change.amountUsd);
  let balanceAfter: string | undefined;

  if (change.emailUserId != null) {
    const [row] = await tx
      .update(emailUsersTable)
      .set({ balanceUsd: sql`${emailUsersTable.balanceUsd} - ${amount}::numeric` })
      .where(and(eq(emailUsersTable.id, change.emailUserId), gte(emailUsersTable.balanceUsd, amount)))
      .returning({ balanceAfter: emailUsersTable.balanceUsd });
    if (!row) return { ok: false };
    balanceAfter = row.balanceAfter;
  } else if (change.userTelegramId != null) {
    const [row] = await tx
      .update(usersTable)
      .set({ balanceUsd: sql`${usersTable.balanceUsd} - ${amount}::numeric` })
      .where(and(eq(usersTable.telegramId, change.userTelegramId), gte(usersTable.balanceUsd, amount)))
      .returning({ balanceAfter: usersTable.balanceUsd });
    if (!row) return { ok: false };
    balanceAfter = row.balanceAfter;
  } else {
    throw new Error("debitBalance: either userTelegramId or emailUserId must be set");
  }

  await (tx as unknown as typeof db).insert(walletTransactionsTable).values({
    userTelegramId: change.emailUserId != null ? null : change.userTelegramId,
    emailUserId: change.emailUserId ?? null,
    type: change.type,
    amountUsd: usd(-change.amountUsd),
    balanceAfter,
    refType: change.refType ?? null,
    refId: change.refId != null ? String(change.refId) : null,
    note: change.note ?? null,
  });
  return { ok: true, balanceAfter };
}

function isUniqueViolation(err: unknown): boolean {
  return typeof err === "object" && err !== null && (err as { code?: string }).code === "23505";
}

/**
 * Credit a matched top-up crypto payment to the buyer's balance. Called by the
 * pollers when an incoming transfer matches a `purpose='topup'` invoice.
 *
 * Atomic + idempotent: the pending→paid status flip is a GUARDED UPDATE inside
 * the same transaction as the credit, so it acts as the one-time claim — a
 * re-scan (or crash-and-retry) finds the row already `paid` and returns
 * "duplicate" without double-crediting. The tx-hash unique index is the
 * cross-row backstop.
 */
export async function creditTopup(
  payment: CryptoPayment,
  txHash: string,
): Promise<"ok" | "duplicate" | "error"> {
  const amount = Number(payment.fiatAmount);
  if (!(amount > 0)) return "error";

  const hasTelegramBuyer = payment.buyerTelegramId != null;
  const hasEmailBuyer = (payment as CryptoPayment & { buyerEmailUserId?: number }).buyerEmailUserId != null;
  if (!hasTelegramBuyer && !hasEmailBuyer) return "error";

  try {
    return await db.transaction(async (tx) => {
      const [claimed] = await tx
        .update(cryptoPaymentsTable)
        .set({ status: "paid", txHash, paidAt: new Date() })
        .where(
          and(eq(cryptoPaymentsTable.id, payment.id), eq(cryptoPaymentsTable.status, "pending")),
        )
        .returning({ id: cryptoPaymentsTable.id });
      if (!claimed) return "duplicate";

      const change: BalanceChange = {
        amountUsd: amount,
        type: "topup",
        refType: "crypto_payment",
        refId: payment.id,
        note: `Top-up via ${payment.network.toUpperCase()}`,
      };

      if (hasEmailBuyer) {
        change.emailUserId = (payment as CryptoPayment & { buyerEmailUserId: number }).buyerEmailUserId;
      } else {
        change.userTelegramId = payment.buyerTelegramId!;
      }

      await creditBalance(tx as unknown as Tx, change);
      return "ok";
    });
  } catch (err) {
    if (isUniqueViolation(err)) return "duplicate";
    throw err;
  }
}

/** Current wallet balance (USD, 2dp string). Defaults to "0.00" for unknown users. */
export async function getBalance(
  userId: number,
  type: "telegram" | "email" = "telegram",
): Promise<string> {
  if (type === "email") {
    const [row] = await db
      .select({ balanceUsd: emailUsersTable.balanceUsd })
      .from(emailUsersTable)
      .where(eq(emailUsersTable.id, userId));
    return row?.balanceUsd ?? "0.00";
  }
  const [row] = await db
    .select({ balanceUsd: usersTable.balanceUsd })
    .from(usersTable)
    .where(eq(usersTable.telegramId, userId));
  return row?.balanceUsd ?? "0.00";
}

/** Most recent wallet ledger entries for a user, newest first. */
export async function listWalletTransactions(
  userId: number,
  type: "telegram" | "email" = "telegram",
  limit = 50,
): Promise<WalletTransaction[]> {
  const condition =
    type === "email"
      ? eq(walletTransactionsTable.emailUserId, userId)
      : eq(walletTransactionsTable.userTelegramId, userId);

  return db
    .select()
    .from(walletTransactionsTable)
    .where(condition)
    .orderBy(desc(walletTransactionsTable.createdAt))
    .limit(limit);
}
