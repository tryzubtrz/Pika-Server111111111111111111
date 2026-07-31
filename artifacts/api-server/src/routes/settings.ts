import { Router, type IRouter } from "express";
import { SetTonAddressBody, SetTronAddressBody, SetReferralSettingsBody } from "@workspace/api-zod";
import { requireSalesAdmin, requireMainAdmin } from "../middlewares/adminAuth";
import { getReceivingAddress, setReceivingAddress, toRawAddress } from "../lib/tonPayments";
import {
  getTronReceivingAddress,
  setTronReceivingAddress,
  isValidTronAddress,
} from "../lib/tronPayments";
import { getReferralConfig, setReferralConfig } from "../lib/referrals";
import { getMaxOpenInvoices, setMaxOpenInvoices } from "../lib/features";
import {
  db,
  settingsTable,
  messagesTable,
  conversationsTable,
  deliveryRequestsTable,
  referralRewardsTable,
  walletTransactionsTable,
  withdrawalRequestsTable,
  freeClaimsTable,
  productViewsTable,
  reviewsTable,
  cryptoPaymentsTable,
  ordersTable,
  supportRequestsTable,
  botPendingTable,
  botProcessedUpdatesTable,
  emailUsersTable,
  usersTable,
} from "@workspace/db";
import { eq, inArray, sql } from "drizzle-orm";

const router: IRouter = Router();

// ---------------------------------------------------------------------------
// Shop branding settings
// ---------------------------------------------------------------------------

const BRAND_DEFAULTS = {
  shopName: "PikaDrop",
  logoUrl: "",
  primaryHex: "#f5a000",
  bgFrom: "#0a0a0a",
  bgTo: "#1a1000",
  bgAngle: 135,
} as const;

const BRAND_KEYS = ["brand:shop_name", "brand:logo_url", "brand:primary_hex", "brand:bg_from", "brand:bg_to", "brand:bg_angle"] as const;

async function getShopBranding() {
  const rows = await db.select().from(settingsTable).where(inArray(settingsTable.key, [...BRAND_KEYS]));
  const map = Object.fromEntries(rows.map((r) => [r.key, r.value]));
  return {
    shopName: map["brand:shop_name"] ?? BRAND_DEFAULTS.shopName,
    logoUrl: map["brand:logo_url"] ?? BRAND_DEFAULTS.logoUrl,
    primaryHex: map["brand:primary_hex"] ?? BRAND_DEFAULTS.primaryHex,
    bgFrom: map["brand:bg_from"] ?? BRAND_DEFAULTS.bgFrom,
    bgTo: map["brand:bg_to"] ?? BRAND_DEFAULTS.bgTo,
    bgAngle: Number(map["brand:bg_angle"] ?? BRAND_DEFAULTS.bgAngle),
  };
}

/** Public — no auth required. Frontend fetches on load to apply branding. */
router.get("/settings/shop", async (_req, res): Promise<void> => {
  res.json(await getShopBranding());
});

/** Update shop branding (main admin only). */
router.put("/settings/shop", requireMainAdmin, async (req, res): Promise<void> => {
  const body = req.body as {
    shopName?: string;
    logoUrl?: string;
    primaryHex?: string;
    bgFrom?: string;
    bgTo?: string;
    bgAngle?: number;
  };

  const hexRe = /^#[0-9a-fA-F]{6}$/;
  const current = await getShopBranding();

  const shopName = typeof body.shopName === "string" ? body.shopName.slice(0, 64).trim() || current.shopName : current.shopName;
  const logoUrl = typeof body.logoUrl === "string" ? body.logoUrl.slice(0, 512).trim() : current.logoUrl;
  const primaryHex = typeof body.primaryHex === "string" && hexRe.test(body.primaryHex) ? body.primaryHex : current.primaryHex;
  const bgFrom = typeof body.bgFrom === "string" && hexRe.test(body.bgFrom) ? body.bgFrom : current.bgFrom;
  const bgTo = typeof body.bgTo === "string" && hexRe.test(body.bgTo) ? body.bgTo : current.bgTo;
  const bgAngle = typeof body.bgAngle === "number" && body.bgAngle >= 0 && body.bgAngle <= 360 ? Math.round(body.bgAngle) : current.bgAngle;

  const now = new Date();
  await db
    .insert(settingsTable)
    .values([
      { key: "brand:shop_name", value: shopName, updatedAt: now },
      { key: "brand:logo_url", value: logoUrl, updatedAt: now },
      { key: "brand:primary_hex", value: primaryHex, updatedAt: now },
      { key: "brand:bg_from", value: bgFrom, updatedAt: now },
      { key: "brand:bg_to", value: bgTo, updatedAt: now },
      { key: "brand:bg_angle", value: String(bgAngle), updatedAt: now },
    ])
    .onConflictDoUpdate({
      target: settingsTable.key,
      set: { value: sql`EXCLUDED.value`, updatedAt: sql`EXCLUDED.updated_at` },
    });

  res.json({ shopName, logoUrl, primaryHex, bgFrom, bgTo, bgAngle });
});

/** Upper bound for the referral cash reward percent an admin can configure. */
const MAX_REFERRAL_REWARD_PERCENT = 50;

/** Get the current TON receiving wallet address (main admin only). */
router.get("/settings/ton-address", requireMainAdmin, async (_req, res): Promise<void> => {
  const address = await getReceivingAddress();
  res.json({ address: address ?? null });
});

/** Update the TON receiving wallet address (main admin only). */
router.put("/settings/ton-address", requireMainAdmin, async (req, res): Promise<void> => {
  const body = SetTonAddressBody.safeParse(req.body);
  if (!body.success) {
    res.status(400).json({ error: body.error.message });
    return;
  }
  const address = body.data.address.trim();
  // Validate it is a real TON address by parsing it via the public tonapi.
  try {
    await toRawAddress(address);
  } catch {
    res.status(400).json({ error: "Invalid TON address" });
    return;
  }
  await setReceivingAddress(address);
  res.json({ address });
});

/** Get the current TRON (TRC-20) receiving wallet address (main admin only). */
router.get("/settings/tron-address", requireMainAdmin, async (_req, res): Promise<void> => {
  const address = await getTronReceivingAddress();
  res.json({ address: address ?? null });
});

/** Update the TRON (TRC-20) receiving wallet address (main admin only). */
router.put("/settings/tron-address", requireMainAdmin, async (req, res): Promise<void> => {
  const body = SetTronAddressBody.safeParse(req.body);
  if (!body.success) {
    res.status(400).json({ error: body.error.message });
    return;
  }
  const address = body.data.address.trim();
  if (!isValidTronAddress(address)) {
    res.status(400).json({ error: "Invalid TRON address" });
    return;
  }
  await setTronReceivingAddress(address);
  res.json({ address });
});

// ---------------------------------------------------------------------------
// Newcomer free-drop quota
// ---------------------------------------------------------------------------

const NEWCOMER_QUOTA_KEY = "newcomer:quota";

async function getNewcomerFreeDropQuota(): Promise<number> {
  const [row] = await db
    .select({ value: settingsTable.value })
    .from(settingsTable)
    .where(eq(settingsTable.key, NEWCOMER_QUOTA_KEY));
  if (!row) return 0;
  const n = parseInt(row.value, 10);
  return Number.isFinite(n) && n >= 0 ? n : 0;
}

/** Read the global newcomer free-drop quota (main admin only). */
router.get("/settings/newcomer-quota", requireMainAdmin, async (_req, res): Promise<void> => {
  res.json({ quota: await getNewcomerFreeDropQuota() });
});

/** Update the global newcomer free-drop quota (main admin only). */
router.put("/settings/newcomer-quota", requireMainAdmin, async (req, res): Promise<void> => {
  const quota = Number((req.body as { quota?: unknown }).quota);
  if (!Number.isFinite(quota) || quota < 0 || !Number.isInteger(quota)) {
    res.status(400).json({ error: "quota must be a non-negative integer (0 = unlimited)" });
    return;
  }
  await db
    .insert(settingsTable)
    .values({ key: NEWCOMER_QUOTA_KEY, value: String(quota) })
    .onConflictDoUpdate({
      target: settingsTable.key,
      set: { value: sql`EXCLUDED.value`, updatedAt: sql`EXCLUDED.updated_at` },
    });
  res.json({ quota });
});

export { getNewcomerFreeDropQuota };

// ---------------------------------------------------------------------------
// Max open orders per buyer
// ---------------------------------------------------------------------------

/** Read the max concurrent pending invoices per buyer (main admin only). */
router.get("/settings/max-open-orders", requireMainAdmin, async (_req, res): Promise<void> => {
  res.json({ limit: await getMaxOpenInvoices() });
});

/** Update the max concurrent pending invoices per buyer (main admin only). */
router.put("/settings/max-open-orders", requireMainAdmin, async (req, res): Promise<void> => {
  const limit = Number((req.body as { limit?: unknown }).limit);
  if (!Number.isFinite(limit) || limit < 1 || !Number.isInteger(limit)) {
    res.status(400).json({ error: "limit must be a positive integer (min 1)" });
    return;
  }
  await setMaxOpenInvoices(limit);
  res.json({ limit });
});


/** Get the referral reward configuration (admin only). */
router.get("/settings/referral", requireSalesAdmin, async (_req, res): Promise<void> => {
  const config = await getReferralConfig();
  res.json(config);
});

/** Update the referral reward configuration (admin only). */
router.put("/settings/referral", requireSalesAdmin, async (req, res): Promise<void> => {
  const body = SetReferralSettingsBody.safeParse(req.body);
  if (!body.success) {
    res.status(400).json({ error: body.error.message });
    return;
  }
  const { rewardPercent } = body.data;
  if (
    !Number.isFinite(rewardPercent) ||
    rewardPercent < 0 ||
    rewardPercent > MAX_REFERRAL_REWARD_PERCENT
  ) {
    res.status(400).json({
      error: `rewardPercent must be 0–${MAX_REFERRAL_REWARD_PERCENT}`,
    });
    return;
  }
  await setReferralConfig({ rewardPercent });
  res.json({ rewardPercent });
});

export default router;
