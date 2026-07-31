import { Router, type IRouter } from "express";
import { and, desc, eq, sql } from "drizzle-orm";
import {
  db,
  withdrawalRequestsTable,
  usersTable,
  emailUsersTable,
  type WithdrawalRequest,
} from "@workspace/db";
import {
  CreateWalletTopupBody,
  CreateWithdrawalBody,
  UpdateWithdrawalBody,
  UpdateWithdrawalParams,
} from "@workspace/api-zod";
import {
  requireTelegramUser,
  getTelegramUserFromRequest,
  getEmailUserFromRequest,
} from "../middlewares/telegramAuth";
import { requireUserOrAdmin } from "../middlewares/requireAccess";
import { requireMainAdmin, getAdminContext } from "../middlewares/adminAuth";
import { getReceivingAddress, toRawAddress } from "../lib/tonPayments";
import { getTronReceivingAddress, isValidTronAddress } from "../lib/tronPayments";
import { checkInvoiceRateLimit, createCryptoInvoice } from "../lib/cryptoInvoice";
import { creditBalance, debitBalance } from "../lib/wallet";
import { logger } from "../lib/logger";

const router: IRouter = Router();

/** Smallest deposit / withdrawal we accept, in USD. */
const MIN_TOPUP_USD = 1;
const MIN_WITHDRAWAL_USD = 10;

/** Validate a destination address for the given chain. */
async function isValidAddress(network: "ton" | "tron", address: string): Promise<boolean> {
  if (network === "tron") return isValidTronAddress(address);
  try {
    await toRawAddress(address);
    return true;
  } catch {
    return false;
  }
}

// ---------------------------------------------------------------------------
// Top up: start an on-chain USDT deposit that credits the wallet balance.
// Reuses the exact same crypto-invoice machinery as a product purchase, but the
// pending row is tagged purpose='topup' with productId=null. When a poller
// matches the incoming transfer it calls creditTopup instead of finalizing an
// order (see tonPoller/tronPoller).
// ---------------------------------------------------------------------------
router.post("/wallet/topup", requireUserOrAdmin, async (req, res): Promise<void> => {
  const parsed = CreateWalletTopupBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }
  const tgUser = getTelegramUserFromRequest(req);
  const emailUser = getEmailUserFromRequest(req);
  if (!tgUser && !emailUser) {
    res.status(401).json({ error: "Not authenticated" });
    return;
  }

  const { network, amountUsd } = parsed.data;
  if (!(amountUsd >= MIN_TOPUP_USD)) {
    res.status(400).json({ error: `Minimum top-up is $${MIN_TOPUP_USD}`, code: "min_amount" });
    return;
  }

  // Block banned Telegram users.
  if (tgUser) {
    const [dbUser] = await db
      .select({ isBanned: usersTable.isBanned })
      .from(usersTable)
      .where(eq(usersTable.telegramId, tgUser.id));
    if (dbUser?.isBanned) {
      res.status(403).json({ error: "Your account has been banned" });
      return;
    }
  }

  const address = network === "tron" ? await getTronReceivingAddress() : await getReceivingAddress();
  if (!address) {
    res.status(502).json({ error: "Payment provider is not configured yet" });
    return;
  }

  // Rate-limit Telegram users; skip for email users (their invoices are keyed differently).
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

  try {
    const invoice = await createCryptoInvoice({
      network,
      address,
      fiatAmount: amountUsd,
      currency: "USD",
      purpose: "topup",
      productId: null,
      discountCode: null,
      buyer: tgUser ? { id: tgUser.id, username: tgUser.username, first_name: tgUser.first_name } : null,
      emailUserId: emailUser?.id,
    });
    res.json(invoice);
  } catch (err) {
    logger.error({ err, network }, "Failed to create wallet top-up invoice");
    res.status(502).json({ error: "Payment provider is not configured yet" });
  }
});

// ---------------------------------------------------------------------------
// Withdraw: request a MANUAL payout. The balance is debited immediately
// (reserved) and a pending row is created; the owner pays out off-platform and
// marks it paid, or rejects it (which refunds the balance). The server never
// holds wallet keys.
// ---------------------------------------------------------------------------
router.post("/wallet/withdraw", requireUserOrAdmin, async (req, res): Promise<void> => {
  const parsed = CreateWithdrawalBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }
  const tgUser = getTelegramUserFromRequest(req);
  const emailUser = getEmailUserFromRequest(req);
  if (!tgUser && !emailUser) {
    res.status(401).json({ error: "Not authenticated" });
    return;
  }

  const { network, amountUsd } = parsed.data;
  const address = parsed.data.address.trim();

  if (!(amountUsd >= MIN_WITHDRAWAL_USD)) {
    res.status(400).json({ error: `Minimum withdrawal is $${MIN_WITHDRAWAL_USD}`, code: "min_amount" });
    return;
  }
  if (!(await isValidAddress(network, address))) {
    res.status(400).json({ error: "Invalid destination address", code: "bad_address" });
    return;
  }

  try {
    const result = await db.transaction(async (tx) => {
      const debit = await debitBalance(tx, {
        userTelegramId: tgUser ? tgUser.id : undefined,
        emailUserId: emailUser ? emailUser.id : undefined,
        amountUsd,
        type: "withdrawal",
        refType: "withdrawal_request",
        note: `Withdrawal to ${network.toUpperCase()} ${address.slice(0, 8)}…`,
      });
      if (!debit.ok) return null;

      const [row] = await tx
        .insert(withdrawalRequestsTable)
        .values({
          userTelegramId: tgUser ? tgUser.id : null,
          emailUserId: emailUser ? emailUser.id : null,
          amountUsd: amountUsd.toFixed(2),
          address,
          network,
          status: "pending",
        })
        .returning();
      return row;
    });

    if (!result) {
      res.status(402).json({ error: "Insufficient balance", code: "insufficient_balance" });
      return;
    }

    res.json(serializeWithdrawal(result));
  } catch (err) {
    logger.error({ err, network }, "Failed to create withdrawal request");
    res.status(500).json({ error: "Could not create withdrawal request" });
  }
});

// ---------------------------------------------------------------------------
// Admin: aggregate wallet totals (main admin only). Sums Telegram + email user
// balances plus USD currently reserved in pending withdrawal requests.
// ---------------------------------------------------------------------------
router.get("/wallet/summary", requireMainAdmin, async (_req, res): Promise<void> => {
  const [[tg], [em], [wd]] = await Promise.all([
    db
      .select({
        total: sql<string>`COALESCE(SUM(${usersTable.balanceUsd}), 0)`,
        withBalance: sql<number>`COUNT(*) FILTER (WHERE ${usersTable.balanceUsd} > 0)`,
      })
      .from(usersTable),
    db
      .select({
        total: sql<string>`COALESCE(SUM(${emailUsersTable.balanceUsd}), 0)`,
        withBalance: sql<number>`COUNT(*) FILTER (WHERE ${emailUsersTable.balanceUsd} > 0)`,
      })
      .from(emailUsersTable),
    db
      .select({
        total: sql<string>`COALESCE(SUM(${withdrawalRequestsTable.amountUsd}), 0)`,
        cnt: sql<number>`COUNT(*)`,
      })
      .from(withdrawalRequestsTable)
      .where(eq(withdrawalRequestsTable.status, "pending")),
  ]);

  res.json({
    totalBalanceUsd: Number(tg!.total) + Number(em!.total),
    usersWithBalance: Number(tg!.withBalance) + Number(em!.withBalance),
    pendingWithdrawalsUsd: Number(wd!.total),
    pendingWithdrawalsCount: Number(wd!.cnt),
  });
});

// ---------------------------------------------------------------------------
// Admin: list + process withdrawal requests (main admin only).
// ---------------------------------------------------------------------------
router.get("/withdrawals", requireMainAdmin, async (_req, res): Promise<void> => {
  const rows = await db
    .select({
      w: withdrawalRequestsTable,
      username: usersTable.username,
    })
    .from(withdrawalRequestsTable)
    .leftJoin(usersTable, eq(usersTable.telegramId, withdrawalRequestsTable.userTelegramId))
    .orderBy(desc(withdrawalRequestsTable.createdAt));

  res.json(
    rows.map((r) => ({
      ...serializeWithdrawal(r.w),
      userTelegramId: r.w.userTelegramId,
      username: r.username,
    })),
  );
});

router.patch("/withdrawals/:id", requireMainAdmin, async (req, res): Promise<void> => {
  const params = UpdateWithdrawalParams.safeParse(req.params);
  if (!params.success) {
    res.status(400).json({ error: params.error.message });
    return;
  }
  const parsed = UpdateWithdrawalBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }
  const { status, txHash, note } = parsed.data;

  // Manual payouts must be auditable: marking a withdrawal `paid` REQUIRES the
  // on-chain tx hash of the owner's manual transfer (the server holds no keys).
  if (status === "paid" && (!txHash || !txHash.trim())) {
    res.status(400).json({ error: "txHash is required when marking a withdrawal paid", code: "txhash_required" });
    return;
  }

  const ctx = await getAdminContext(req);
  const processedBy = ctx?.kind === "sub" ? `sub:${ctx.id}` : "main";

  try {
    const updated = await db.transaction(async (tx) => {
      // Claim the row only if still pending, so a double-decision can't refund
      // twice or flip an already-processed request.
      const [row] = await tx
        .update(withdrawalRequestsTable)
        .set({ status, txHash: txHash ?? null, note: note ?? null, processedBy, processedAt: new Date() })
        .where(
          and(
            eq(withdrawalRequestsTable.id, params.data.id),
            eq(withdrawalRequestsTable.status, "pending"),
          ),
        )
        .returning();
      if (!row) return null;

      // Rejecting a withdrawal refunds the reserved balance back to the user.
      if (status === "rejected") {
        await creditBalance(tx, {
          userTelegramId: row.userTelegramId ?? undefined,
          emailUserId: row.emailUserId ?? undefined,
          amountUsd: Number(row.amountUsd),
          type: "withdrawal_refund",
          refType: "withdrawal_request",
          refId: row.id,
          note: note ? `Withdrawal rejected: ${note}` : "Withdrawal rejected",
        });
      }
      return row;
    });

    if (!updated) {
      res.status(404).json({ error: "Withdrawal not found or already processed" });
      return;
    }

    const [username] = updated.userTelegramId
      ? await db
          .select({ username: usersTable.username })
          .from(usersTable)
          .where(eq(usersTable.telegramId, updated.userTelegramId))
      : [];

    res.json({
      ...serializeWithdrawal(updated),
      userTelegramId: updated.userTelegramId,
      username: username?.username ?? null,
    });
  } catch (err) {
    logger.error({ err, id: params.data.id }, "Failed to process withdrawal");
    res.status(500).json({ error: "Could not process withdrawal" });
  }
});

function serializeWithdrawal(w: WithdrawalRequest) {
  return {
    id: w.id,
    network: w.network as "ton" | "tron",
    address: w.address,
    amountUsd: Number(w.amountUsd),
    status: w.status as "pending" | "paid" | "rejected",
    txHash: w.txHash,
    note: w.note,
    createdAt: w.createdAt,
  };
}

export default router;
