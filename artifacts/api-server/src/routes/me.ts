import crypto from "node:crypto";
import type { Request, Response, NextFunction } from "express";
import { Router, type IRouter } from "express";
import {
  requireTelegramUser,
  getTelegramUserFromRequest,
  getEmailUserFromRequest,
  setEmailSession,
  type TelegramUserData,
  type EmailSessionData,
} from "../middlewares/telegramAuth";
import {
  getOrCreateReferralCode,
  getReferralConfig,
  getReferralSummary,
  getBotUsername,
} from "../lib/referrals";
import { getUserPurchases } from "../lib/purchases";
import { getReceivingAddress } from "../lib/tonPayments";
import { getTronReceivingAddress } from "../lib/tronPayments";
import { getBalance, listWalletTransactions } from "../lib/wallet";
import { changeEmailUserPassword, startEmailChange, confirmEmailChange, verifyPassword } from "../lib/emailAuth";
import {
  db,
  usersTable,
  emailUsersTable,
  ordersTable,
  cryptoPaymentsTable,
  walletTransactionsTable,
  referralRewardsTable,
  withdrawalRequestsTable,
  deliveryRequestsTable,
  freeClaimsTable,
  productViewsTable,
  conversationsTable,
  messagesTable,
} from "@workspace/db";
import { eq, count, and, sql, desc } from "drizzle-orm";

import { getOrCreateConversation } from "./conversations";
import { BOT_LANGS } from "../lib/botI18n";
import { sendEmail } from "../lib/sendEmail";
import { emailChangeEmail } from "../lib/emailTemplates";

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

/** Maps a UI language code to an approximate UTC offset in hours.
 *  Used to localize the Night Owl badge time window (0–6 local hour). */
function langToUtcOffset(lang: string | null | undefined): number {
  switch ((lang ?? "en").split("-")[0].toLowerCase()) {
    case "uk": return 2;
    case "ru": return 3;
    case "zh": return 8;
    case "hi": return 5;
    case "es":
    case "fr":
    case "pl": return 1;
    default:   return 0;
  }
}

function hashUserPassword(password: string): string {
  return crypto.createHash("sha256").update(password).digest("hex");
}

/**
 * Atomic transaction that moves a user account from `oldId` to `newId`.
 * Updates every table that holds a FK reference to `users.telegram_id`,
 * then changes the PK itself last (after all child rows are cleared of
 * the old value, so no FK violation fires).
 */
async function performRelinkTransaction(oldId: number, newId: number): Promise<void> {
  await db.transaction(async (tx) => {
    await tx.update(ordersTable)
      .set({ buyerTelegramId: newId })
      .where(eq(ordersTable.buyerTelegramId, oldId));

    await tx.update(cryptoPaymentsTable)
      .set({ buyerTelegramId: newId })
      .where(eq(cryptoPaymentsTable.buyerTelegramId, oldId));

    await tx.update(walletTransactionsTable)
      .set({ userTelegramId: newId })
      .where(eq(walletTransactionsTable.userTelegramId, oldId));

    await tx.update(referralRewardsTable)
      .set({ referrerTelegramId: newId })
      .where(eq(referralRewardsTable.referrerTelegramId, oldId));

    await tx.update(referralRewardsTable)
      .set({ referredTelegramId: newId })
      .where(eq(referralRewardsTable.referredTelegramId, oldId));

    await tx.update(withdrawalRequestsTable)
      .set({ userTelegramId: newId })
      .where(eq(withdrawalRequestsTable.userTelegramId, oldId));

    await tx.update(deliveryRequestsTable)
      .set({ userId: newId })
      .where(eq(deliveryRequestsTable.userId, oldId));

    await tx.update(freeClaimsTable)
      .set({ telegramId: newId })
      .where(eq(freeClaimsTable.telegramId, oldId));

    await tx.update(productViewsTable)
      .set({ telegramId: newId })
      .where(eq(productViewsTable.telegramId, oldId));

    // Update referredBy in other users who were invited by this user
    await tx.update(usersTable)
      .set({ referredBy: newId })
      .where(eq(usersTable.referredBy, oldId));

    // Finally update the PK itself (all child FKs already point to newId)
    await tx.execute(sql`UPDATE users SET telegram_id = ${newId} WHERE telegram_id = ${oldId}`);
  });
}

export { performRelinkTransaction };

const router: IRouter = Router();

/**
 * List the current Telegram user's purchases: paid orders plus their pending
 * ("awaiting") and expired crypto invoices, newest first.
 */
router.get("/me/orders", requireAnyUser, async (req, res): Promise<void> => {
  const tgUser = getTelegramUserFromRequest(req);
  const emailUser = getEmailUserFromRequest(req);

  const purchases = tgUser
    ? await getUserPurchases({ telegramId: tgUser.id })
    : await getUserPurchases({ emailUserId: emailUser!.id });

  res.json(purchases);
});

/** The current user's referral link and reward summary. Email users see empty data. */
router.get("/me/referral", requireAnyUser, async (req, res): Promise<void> => {
  const emailUser = getEmailUserFromRequest(req);
  if (emailUser) {
    // Referral rewards not yet wired for email accounts.
    const config = await getReferralConfig();
    res.json({
      code: null,
      link: null,
      rewardPercent: config.rewardPercent,
      referralsCount: 0,
      totalEarnedUsd: "0.00",
    });
    return;
  }

  const user = getTelegramUserFromRequest(req);
  if (!user) { res.status(401).json({ error: "Not authenticated" }); return; }

  const [code, config, summary, botUsername] = await Promise.all([
    getOrCreateReferralCode(user.id),
    getReferralConfig(),
    getReferralSummary(user.id),
    getBotUsername(),
  ]);

  const link = botUsername ? `https://t.me/${botUsername}?startapp=${code}` : null;

  res.json({
    code,
    link,
    rewardPercent: config.rewardPercent,
    referralsCount: summary.referralsCount,
    totalEarnedUsd: summary.totalEarnedUsd,
  });
});

/** The current user's wallet balance and recent ledger history. */
router.get("/me/wallet", requireAnyUser, async (req, res): Promise<void> => {
  const tgUser = getTelegramUserFromRequest(req);
  const emailUser = getEmailUserFromRequest(req);

  const [userId, userType] = tgUser
    ? [tgUser.id, "telegram" as const]
    : [emailUser!.id, "email" as const];

  const [balance, txs, topupRows, tonAddress, tronAddress] = await Promise.all([
    getBalance(userId, userType),
    listWalletTransactions(userId, userType),
    db
      .select({
        id: cryptoPaymentsTable.id,
        network: cryptoPaymentsTable.network,
        fiatAmount: cryptoPaymentsTable.fiatAmount,
        status: cryptoPaymentsTable.status,
        createdAt: cryptoPaymentsTable.createdAt,
        expiresAt: cryptoPaymentsTable.expiresAt,
        code: cryptoPaymentsTable.code,
        amountUsdt: cryptoPaymentsTable.amountUsdt,
      })
      .from(cryptoPaymentsTable)
      .where(
        and(
          eq(cryptoPaymentsTable.purpose, "topup"),
          userType === "telegram"
            ? eq(cryptoPaymentsTable.buyerTelegramId, userId)
            : eq(cryptoPaymentsTable.buyerEmailUserId, userId),
        ),
      )
      .orderBy(desc(cryptoPaymentsTable.createdAt))
      .limit(50),
    getReceivingAddress(),
    getTronReceivingAddress(),
  ]);

  const now = Date.now();
  res.json({
    balanceUsd: Number(balance),
    transactions: txs.map((t) => ({
      id: t.id,
      type: t.type,
      amountUsd: Number(t.amountUsd),
      balanceAfter: Number(t.balanceAfter),
      note: t.note,
      createdAt: t.createdAt,
    })),
    topups: topupRows.map((p) => {
      // A pending invoice past its deadline is shown as expired even if the
      // poller hasn't flipped the row yet.
      const status =
        p.status === "pending" && p.expiresAt.getTime() < now
          ? ("expired" as const)
          : (p.status as "pending" | "paid" | "expired");
      const active = status === "pending";
      return {
        id: p.id,
        network: p.network as "ton" | "tron",
        amountUsd: Number(p.fiatAmount),
        status,
        createdAt: p.createdAt,
        expiresAt: p.expiresAt,
        // Resume data: code is exposed for pending AND expired invoices (the
        // extend endpoint re-opens expired ones by code); the exact USDT amount
        // and receiving address only while the invoice is still active.
        code: status === "paid" ? null : p.code,
        amountUsdt: active ? Number(p.amountUsdt) : null,
        address: active ? (p.network === "tron" ? tronAddress : tonAddress) : null,
      };
    }),
  });
});

/** Opt in / out of Telegram bot notifications. Email users always return false (no bot). */
router.patch("/me/notifications", requireAnyUser, async (req, res): Promise<void> => {
  const emailUser = getEmailUserFromRequest(req);
  if (emailUser) {
    res.json({ notificationsEnabled: false });
    return;
  }
  const user = getTelegramUserFromRequest(req);
  if (!user) { res.status(401).json({ error: "Not authenticated" }); return; }
  const { enabled } = req.body as { enabled?: unknown };
  if (typeof enabled !== "boolean") {
    res.status(400).json({ error: "enabled must be a boolean" });
    return;
  }
  await db
    .update(usersTable)
    .set({ notificationsEnabled: enabled })
    .where(eq(usersTable.telegramId, user.id));
  res.json({ notificationsEnabled: enabled });
});

/**
 * Persist the language the user picked in the shop. This becomes the language
 * the Telegram BOT replies in (see resolveBotLang), so the bot speaks the same
 * language as the Mini App. Only one of the 8 supported UI languages is stored.
 */
router.put("/me/language", requireAnyUser, async (req, res): Promise<void> => {
  const language = (req.body as { language?: unknown })?.language;
  if (typeof language !== "string" || !(BOT_LANGS as readonly string[]).includes(language)) {
    res.status(400).json({ error: "Unsupported language" });
    return;
  }

  const emailUser = getEmailUserFromRequest(req);
  if (emailUser) {
    await db.update(emailUsersTable).set({ appLanguage: language }).where(eq(emailUsersTable.id, emailUser.id));
    res.json({ language });
    return;
  }

  const user = getTelegramUserFromRequest(req);
  if (!user) { res.status(401).json({ error: "Not authenticated" }); return; }
  await db.update(usersTable).set({ appLanguage: language }).where(eq(usersTable.telegramId, user.id));
  res.json({ language });
});

/** Achievement badges earned by the calling user. Pure DB query — no new table. */
router.get("/me/badges", requireTelegramUser, async (req, res): Promise<void> => {
  const user = getTelegramUserFromRequest(req);
  if (!user) {
    res.status(401).json({ error: "Not authenticated" });
    return;
  }

  const userId = user.id;

  // Fetch user's language preference to approximate local time for Night Owl
  const [userRow] = await db
    .select({ appLanguage: usersTable.appLanguage, languageCode: usersTable.languageCode })
    .from(usersTable)
    .where(eq(usersTable.telegramId, userId))
    .limit(1);

  const utcOffset = langToUtcOffset(userRow?.appLanguage ?? userRow?.languageCode);

  const [countRow, nightOwlRows, earlyBirdRows] = await Promise.all([
    db
      .select({ orderCount: count(ordersTable.id) })
      .from(ordersTable)
      .where(eq(ordersTable.buyerTelegramId, userId))
      .then((r) => r[0]),

    db
      .select({ id: ordersTable.id })
      .from(ordersTable)
      .where(
        and(
          eq(ordersTable.buyerTelegramId, userId),
          sql`EXTRACT(HOUR FROM ${ordersTable.createdAt} + (${utcOffset} * interval '1 hour')) BETWEEN 0 AND 6`,
        ),
      )
      .limit(1),

    db.execute(sql`
      SELECT 1 FROM (
        SELECT buyer_telegram_id,
               ROW_NUMBER() OVER (PARTITION BY product_id ORDER BY created_at) AS rn
        FROM orders
        WHERE buyer_telegram_id IS NOT NULL
      ) t
      WHERE t.rn = 1 AND t.buyer_telegram_id = ${userId}
      LIMIT 1
    `),
  ]);

  const orderCount = Number(countRow?.orderCount ?? 0);

  const badges = [];
  if (orderCount >= 1) badges.push({ key: "first_drop", emoji: "🎯", labelKey: "badge.firstDrop" });
  if (orderCount >= 5) badges.push({ key: "hunter5", emoji: "🦊", labelKey: "badge.hunter5" });
  if (orderCount >= 10) badges.push({ key: "hunter10", emoji: "🔥", labelKey: "badge.hunter10" });
  if (orderCount >= 25) badges.push({ key: "hunter25", emoji: "🏆", labelKey: "badge.hunter25" });
  if (nightOwlRows.length > 0) badges.push({ key: "night_owl", emoji: "🦉", labelKey: "badge.nightOwl" });
  if (earlyBirdRows.rows.length > 0) badges.push({ key: "early_bird", emoji: "🐦", labelKey: "badge.earlyBird" });

  res.json({ badges, orderCount });
});

/**
 * Set or change the user's account password.
 * — For Telegram users: if no password set yet oldPassword not required;
 *   password gates sensitive actions like relink.
 * — For email users: oldPassword is always required (it IS the login credential).
 */
router.post("/me/change-password", requireAnyUser, async (req, res): Promise<void> => {
  const { oldPassword, newPassword } = req.body as { oldPassword?: unknown; newPassword?: unknown };

  if (typeof newPassword !== "string" || newPassword.trim().length < 8) {
    res.status(400).json({ error: "Password must be at least 8 characters", code: "weak_password" });
    return;
  }

  const emailUser = getEmailUserFromRequest(req);
  if (emailUser) {
    if (typeof oldPassword !== "string") {
      res.status(400).json({ error: "Current password is required", code: "old_password_required" });
      return;
    }
    const result = await changeEmailUserPassword(emailUser.id, oldPassword, newPassword.trim());
    if (result.status === "not_found") { res.status(404).json({ error: "User not found" }); return; }
    if (result.status === "wrong_old_password") {
      res.status(400).json({ error: "Current password is incorrect", code: "wrong_old_password" });
      return;
    }
    res.json({ success: true });
    return;
  }

  const user = getTelegramUserFromRequest(req);
  if (!user) { res.status(401).json({ error: "Not authenticated" }); return; }

  const [row] = await db
    .select({ passwordHash: usersTable.passwordHash })
    .from(usersTable)
    .where(eq(usersTable.telegramId, user.id))
    .limit(1);

  if (row?.passwordHash) {
    if (typeof oldPassword !== "string") {
      res.status(400).json({ error: "Current password is required", code: "old_password_required" });
      return;
    }
    if (hashUserPassword(oldPassword) !== row.passwordHash) {
      res.status(400).json({ error: "Current password is incorrect", code: "wrong_old_password" });
      return;
    }
  }

  await db
    .update(usersTable)
    .set({ passwordHash: hashUserPassword(newPassword.trim()) })
    .where(eq(usersTable.telegramId, user.id));

  res.json({ success: true });
});

/**
 * POST /me/change-email
 * Start an email-address change for the authenticated email user.
 * Sends a 6-digit verification code to the *new* address.
 * Requires the current password to authorise the request.
 */
router.post("/me/change-email", requireAnyUser, async (req, res): Promise<void> => {
  const emailUser = getEmailUserFromRequest(req);
  if (!emailUser) {
    res.status(403).json({ error: "Only email accounts can change their email address", code: "email_only" });
    return;
  }

  const { newEmail, password } = req.body as { newEmail?: unknown; password?: unknown };

  if (typeof newEmail !== "string" || !newEmail.trim()) {
    res.status(400).json({ error: "newEmail is required", code: "invalid_email" });
    return;
  }

  if (typeof password !== "string" || !password) {
    res.status(400).json({ error: "password is required", code: "password_required" });
    return;
  }

  // Verify current password before initiating the change.
  const [userRow] = await db
    .select({ passwordHash: emailUsersTable.passwordHash })
    .from(emailUsersTable)
    .where(eq(emailUsersTable.id, emailUser.id))
    .limit(1);

  if (!userRow?.passwordHash || !(await verifyPassword(password, userRow.passwordHash))) {
    res.status(400).json({ error: "Current password is incorrect", code: "wrong_password" });
    return;
  }

  const result = await startEmailChange(emailUser.id, newEmail.trim());

  if (result.status === "same_email") {
    res.status(400).json({ error: "This is already your current email address", code: "same_email" });
    return;
  }
  if (result.status === "email_taken") {
    res.status(400).json({ error: "This email address is already in use", code: "email_taken" });
    return;
  }
  if (result.status === "rate_limited") {
    res.status(429).json({ error: `Too many requests. Retry in ${result.retryAfterSeconds} seconds.`, code: "rate_limited", retryAfterSeconds: result.retryAfterSeconds });
    return;
  }

  const appName = process.env.APP_NAME ?? "PikaDrop";
  const sent = await sendEmail(
    newEmail.trim(),
    `${appName} — Confirm your new email address`,
    emailChangeEmail({ appName, code: result.plainCode, newEmail: newEmail.trim(), expiresMinutes: 10 }),
  );

  // In production, a failed send is a hard error — the user cannot proceed
  // without the code. In dev/non-production without a mail provider, return
  // the code in the response so the flow remains testable.
  const isProduction = process.env.NODE_ENV === "production" || !!process.env.REPLIT_DEPLOYMENT;
  if (!sent && isProduction) {
    res.status(502).json({ error: "Failed to send verification email. Please try again later.", code: "email_send_failed" });
    return;
  }

  res.json({ sent, codeForDev: (sent || isProduction) ? undefined : result.plainCode });
});

/**
 * POST /me/confirm-email-change
 * Confirm the email-address change with the 6-digit code sent to the new address.
 * On success the email column is updated and the session cookie is refreshed.
 */
router.post("/me/confirm-email-change", requireAnyUser, async (req, res): Promise<void> => {
  const emailUser = getEmailUserFromRequest(req);
  if (!emailUser) {
    res.status(403).json({ error: "Only email accounts can change their email address", code: "email_only" });
    return;
  }

  const { code } = req.body as { code?: unknown };

  if (typeof code !== "string" || code.trim().length !== 6) {
    res.status(400).json({ error: "A 6-digit verification code is required", code: "invalid_code" });
    return;
  }

  const result = await confirmEmailChange(emailUser.id, code.trim());

  if (result.status === "not_found") {
    res.status(404).json({ error: "User not found", code: "not_found" });
    return;
  }
  if (result.status === "no_pending") {
    res.status(400).json({ error: "No pending email change. Please start the process again.", code: "no_pending" });
    return;
  }
  if (result.status === "expired") {
    res.status(400).json({ error: "Verification code has expired. Please start the process again.", code: "expired" });
    return;
  }
  if (result.status === "wrong_code") {
    res.status(400).json({ error: "Incorrect verification code", code: "wrong_code" });
    return;
  }
  if (result.status === "email_taken") {
    res.status(400).json({ error: "This email address is already in use", code: "email_taken" });
    return;
  }

  // Refresh the session cookie with the new email address.
  setEmailSession(res, { id: emailUser.id, email: result.newEmail });

  res.json({ newEmail: result.newEmail });
});

/**
 * Reassign this account to a different Telegram ID.
 * The user must already be authenticated. If a password is set, it must be
 * supplied. After success the old Telegram ID no longer accesses this account;
 * the user must re-authenticate with the new Telegram account.
 */
router.post("/me/relink-telegram", requireTelegramUser, async (req, res): Promise<void> => {
  const user = getTelegramUserFromRequest(req);
  if (!user) { res.status(401).json({ error: "Not authenticated" }); return; }

  const { newTelegramId, password } = req.body as { newTelegramId?: unknown; password?: unknown };

  if (typeof newTelegramId !== "number" || !Number.isInteger(newTelegramId) || newTelegramId <= 0) {
    res.status(400).json({ error: "newTelegramId must be a positive integer", code: "invalid_id" });
    return;
  }

  if (newTelegramId === user.id) {
    res.status(400).json({ error: "New Telegram ID is the same as the current one", code: "same_id" });
    return;
  }

  const [row] = await db
    .select({ passwordHash: usersTable.passwordHash })
    .from(usersTable)
    .where(eq(usersTable.telegramId, user.id))
    .limit(1);

  if (row?.passwordHash) {
    if (typeof password !== "string" || hashUserPassword(password) !== row.passwordHash) {
      res.status(400).json({ error: "Password is incorrect", code: "wrong_password" });
      return;
    }
  }

  const [existing] = await db
    .select({ telegramId: usersTable.telegramId })
    .from(usersTable)
    .where(eq(usersTable.telegramId, newTelegramId))
    .limit(1);

  if (existing) {
    res.status(400).json({
      error: "This Telegram account is already linked to another user",
      code: "already_linked",
    });
    return;
  }

  await performRelinkTransaction(user.id, newTelegramId);

  res.json({ success: true });
});

// ─── Job application ─────────────────────────────────────────────────────────

/** GET /me/job-application — return existing job_application conversation, or 404 */
router.get("/me/job-application", requireTelegramUser, async (req, res): Promise<void> => {
  const user = getTelegramUserFromRequest(req);
  if (!user) { res.status(401).json({ error: "Not authenticated" }); return; }

  const [existing] = await db
    .select()
    .from(conversationsTable)
    .where(and(eq(conversationsTable.userId, user.id), eq(conversationsTable.type, "job_application")))
    .limit(1);

  if (!existing) {
    res.status(404).json({ error: "No job application conversation found" });
    return;
  }

  const [userRow] = await db
    .select({ username: usersTable.username, firstName: usersTable.firstName })
    .from(usersTable)
    .where(eq(usersTable.telegramId, existing.userId))
    .limit(1);

  const [lastMsg] = await db
    .select({ body: messagesTable.body, attachmentType: messagesTable.attachmentType })
    .from(messagesTable)
    .where(eq(messagesTable.conversationId, existing.id))
    .orderBy(desc(messagesTable.createdAt))
    .limit(1);

  const lastMessagePreview = lastMsg
    ? (lastMsg.body?.slice(0, 80) ?? (lastMsg.attachmentType === "image" ? "📷 Image" : "📎 File"))
    : null;

  res.json({
    id: existing.id,
    userId: existing.userId,
    type: existing.type,
    username: userRow?.username ?? null,
    firstName: userRow?.firstName ?? null,
    lastMessageAt: existing.lastMessageAt.toISOString(),
    unreadByAdmin: existing.unreadByAdmin,
    unreadByUser: existing.unreadByUser,
    lastMessagePreview,
  });
});

/** POST /me/job-application — create job_application conversation + post first message.
 *  If one already exists, returns the existing conversation without posting again. */
router.post("/me/job-application", requireTelegramUser, async (req, res): Promise<void> => {
  const user = getTelegramUserFromRequest(req);
  if (!user) { res.status(401).json({ error: "Not authenticated" }); return; }

  // Check for existing job application conversation
  const [existing] = await db
    .select()
    .from(conversationsTable)
    .where(and(eq(conversationsTable.userId, user.id), eq(conversationsTable.type, "job_application")))
    .limit(1);

  if (existing) {
    const conv = await getOrCreateConversation(user.id, "job_application");
    const [userRow] = await db
      .select({ username: usersTable.username, firstName: usersTable.firstName })
      .from(usersTable)
      .where(eq(usersTable.telegramId, user.id))
      .limit(1);
    const [lastMsg] = await db
      .select({ body: messagesTable.body, attachmentType: messagesTable.attachmentType })
      .from(messagesTable)
      .where(eq(messagesTable.conversationId, conv.id))
      .orderBy(desc(messagesTable.createdAt))
      .limit(1);
    const lastMessagePreview = lastMsg
      ? (lastMsg.body?.slice(0, 80) ?? (lastMsg.attachmentType === "image" ? "📷 Image" : "📎 File"))
      : null;
    res.json({
      id: conv.id, userId: conv.userId, type: conv.type,
      username: userRow?.username ?? null, firstName: userRow?.firstName ?? null,
      lastMessageAt: conv.lastMessageAt.toISOString(),
      unreadByAdmin: conv.unreadByAdmin, unreadByUser: conv.unreadByUser,
      lastMessagePreview,
    });
    return;
  }

  const { body, attachmentUrl, attachmentType } = req.body as {
    body?: unknown;
    attachmentUrl?: unknown;
    attachmentType?: unknown;
  };

  if (typeof body !== "string" || body.trim().length === 0) {
    res.status(400).json({ error: "body is required", code: "body_required" });
    return;
  }
  if (body.length > 4000) {
    res.status(400).json({ error: "Message too long (max 4000 characters)" });
    return;
  }

  // Create new job_application conversation
  const conv = await getOrCreateConversation(user.id, "job_application");

  // Post the application as the first message
  await db.insert(messagesTable).values({
    conversationId: conv.id,
    senderRole: "user",
    senderId: String(user.id),
    body: body.trim(),
    attachmentUrl: typeof attachmentUrl === "string" ? attachmentUrl : null,
    attachmentType: attachmentType === "image" || attachmentType === "file" ? attachmentType : null,
  });

  // Increment unreadByAdmin
  await db
    .update(conversationsTable)
    .set({
      lastMessageAt: new Date(),
      unreadByAdmin: sql`${conversationsTable.unreadByAdmin} + 1`,
    })
    .where(eq(conversationsTable.id, conv.id));

  const [userRow] = await db
    .select({ username: usersTable.username, firstName: usersTable.firstName })
    .from(usersTable)
    .where(eq(usersTable.telegramId, user.id))
    .limit(1);

  res.status(201).json({
    id: conv.id, userId: conv.userId, type: conv.type,
    username: userRow?.username ?? null, firstName: userRow?.firstName ?? null,
    lastMessageAt: new Date().toISOString(),
    unreadByAdmin: conv.unreadByAdmin + 1, unreadByUser: 0,
    lastMessagePreview: body.trim().slice(0, 80),
  });
});

export default router;
