import crypto from "node:crypto";
import { eq, sql } from "drizzle-orm";
import {
  db,
  settingsTable,
  usersTable,
  walletTransactionsTable,
} from "@workspace/db";
import { logger } from "./logger";
import { creditBalance, type Tx } from "./wallet";

const SETTING_REFERRAL_PERCENT = "referral_reward_percent";
const SETTING_BOT_USERNAME = "bot_username";

/** Default if the admin has never configured the referral reward percent. */
export const DEFAULT_REFERRAL_REWARD_PERCENT = 10;

export interface ReferralConfig {
  rewardPercent: number;
}

async function getSetting(key: string): Promise<string | null> {
  const [row] = await db.select().from(settingsTable).where(eq(settingsTable.key, key));
  return row?.value ?? null;
}

async function setSetting(key: string, value: string): Promise<void> {
  await db
    .insert(settingsTable)
    .values({ key, value })
    .onConflictDoUpdate({ target: settingsTable.key, set: { value, updatedAt: new Date() } });
}

export async function getReferralConfig(): Promise<ReferralConfig> {
  const pct = await getSetting(SETTING_REFERRAL_PERCENT);
  const rewardPercent =
    pct != null && Number.isFinite(Number(pct)) ? Number(pct) : DEFAULT_REFERRAL_REWARD_PERCENT;
  return { rewardPercent };
}

export async function setReferralConfig(config: ReferralConfig): Promise<void> {
  await setSetting(SETTING_REFERRAL_PERCENT, String(config.rewardPercent));
}

const CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"; // no ambiguous 0/O/1/I
function generateReferralCode(): string {
  const bytes = crypto.randomBytes(8);
  let out = "";
  for (let i = 0; i < 8; i++) out += CODE_ALPHABET[bytes[i]! % CODE_ALPHABET.length];
  return out;
}

/**
 * Ensure the user has a referral code, generating (and persisting) a unique one
 * on first request. Retries on the rare code collision.
 */
export async function getOrCreateReferralCode(telegramId: number): Promise<string> {
  const [existing] = await db
    .select({ code: usersTable.referralCode })
    .from(usersTable)
    .where(eq(usersTable.telegramId, telegramId));
  if (existing?.code) return existing.code;

  for (let attempt = 0; attempt < 8; attempt++) {
    const code = generateReferralCode();
    try {
      const [updated] = await db
        .update(usersTable)
        .set({ referralCode: code })
        .where(eq(usersTable.telegramId, telegramId))
        .returning({ code: usersTable.referralCode });
      if (updated?.code) return updated.code;
      throw new Error(`user ${telegramId} not found while assigning referral code`);
    } catch (err) {
      if (typeof err === "object" && err !== null && (err as { code?: string }).code === "23505") {
        continue; // code collision — try another
      }
      throw err;
    }
  }
  throw new Error("could not allocate a unique referral code");
}

/** Resolve a referral start-param (a referral code) to the referrer's telegram id. */
export async function resolveReferrer(referralCode: string): Promise<number | null> {
  const code = referralCode.trim();
  if (!code) return null;
  const [row] = await db
    .select({ telegramId: usersTable.telegramId })
    .from(usersTable)
    .where(eq(usersTable.referralCode, code));
  return row?.telegramId ?? null;
}

let botUsernameCache: string | null = null;
/** Fetch (and cache) the bot username via getMe, used to build referral links. */
export async function getBotUsername(): Promise<string | null> {
  if (botUsernameCache) return botUsernameCache;
  const cached = await getSetting(SETTING_BOT_USERNAME);
  if (cached) {
    botUsernameCache = cached;
    return cached;
  }
  const token = process.env.TELEGRAM_BOT_TOKEN;
  if (!token) return null;
  try {
    const resp = await fetch(`https://api.telegram.org/bot${token}/getMe`);
    const data = (await resp.json()) as { ok?: boolean; result?: { username?: string } };
    const username = data.result?.username ?? null;
    if (username) {
      botUsernameCache = username;
      await setSetting(SETTING_BOT_USERNAME, username);
    }
    return username;
  } catch (err) {
    logger.warn({ err }, "getMe failed while resolving bot username");
    return null;
  }
}

/**
 * Credit the buyer's referrer `rewardPercent`% of this PRODUCT purchase straight
 * to their wallet balance (cash they can spend or withdraw). Runs inside the
 * order-finalization transaction so it commits atomically with the order. Only
 * product purchases call this — top-ups never do (anti-farm: you can't deposit,
 * refer yourself, and mint referral cash from your own top-up).
 *
 * Idempotency is the caller's responsibility: finalize dedupes per order before
 * reaching here, so each order credits the referrer exactly once.
 */
export async function grantReferralCash(
  tx: Tx,
  params: { buyerTelegramId: number; amountUsd: number; rewardPercent: number; orderId?: number },
): Promise<void> {
  const { buyerTelegramId, amountUsd, rewardPercent } = params;
  if (!(amountUsd > 0) || !(rewardPercent > 0)) return;

  const [buyer] = await tx
    .select({ referredBy: usersTable.referredBy })
    .from(usersTable)
    .where(eq(usersTable.telegramId, buyerTelegramId));
  const referrerId = buyer?.referredBy ?? null;
  if (referrerId == null || referrerId === buyerTelegramId) return;

  const reward = Math.round(amountUsd * rewardPercent) / 100; // rewardPercent% of amount, to cents
  if (!(reward > 0)) return;

  await creditBalance(tx, {
    userTelegramId: referrerId,
    amountUsd: reward,
    type: "referral",
    refType: "order",
    refId: params.orderId,
    note: `Referral ${rewardPercent}% of $${amountUsd.toFixed(2)}`,
  });
}

/** Summary numbers for a user's referral dashboard. */
export interface ReferralSummary {
  referralsCount: number;
  totalEarnedUsd: number;
}

export async function getReferralSummary(telegramId: number): Promise<ReferralSummary> {
  const [{ referralsCount } = { referralsCount: 0 }] = await db
    .select({ referralsCount: sql<number>`count(*)::int` })
    .from(usersTable)
    .where(eq(usersTable.referredBy, telegramId));

  const [{ earned } = { earned: 0 }] = await db
    .select({
      earned: sql<number>`coalesce(sum(${walletTransactionsTable.amountUsd}), 0)::float8`,
    })
    .from(walletTransactionsTable)
    .where(
      sql`${walletTransactionsTable.userTelegramId} = ${telegramId} AND ${walletTransactionsTable.type} = 'referral'`,
    );

  return { referralsCount: Number(referralsCount), totalEarnedUsd: Number(earned) };
}
