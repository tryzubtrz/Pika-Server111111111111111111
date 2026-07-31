import { Router, type IRouter, type Request } from "express";
import { and, or, eq, gt, gte, lte, lt, ilike, isNull, sql, desc, asc } from "drizzle-orm";
import {
  db,
  productsTable,
  districtsTable,
  citiesTable,
  countriesTable,
  reviewsTable,
  usersTable,
  ordersTable,
  discountsTable,
  cryptoPaymentsTable,
  freeClaimsTable,
  settingsTable,
  productViewsTable,
  paymentProvidersTable,
  productUnitsTable,
} from "@workspace/db";
import {
  CreateProductBody,
  ListProductsQueryParams,
  ListProductsResponse,
  GetProductParams,
  UpdateProductParams,
  UpdateProductBody,
  DeleteProductParams,
  DuplicateProductParams,
  CreateProductInvoiceParams,
  CreateProductCryptoInvoiceParams,
  ListReviewsParams,
  ListReviewsResponse,
  CreateReviewParams,
  CreateReviewBody,
} from "@workspace/api-zod";
import { requireSalesAdmin, verifyAdminSession, getAdminContext } from "../middlewares/adminAuth";
import {
  getTelegramUserFromRequest,
  requireTelegramUser,
  getEmailUserFromRequest,
  type TelegramUserData,
} from "../middlewares/telegramAuth";
import { requireUserOrAdmin } from "../middlewares/requireAccess";
import { createInvoiceLink, encodeInvoicePayload } from "../lib/telegramPayments";
import { getReceivingAddress, fiatToUsdt } from "../lib/tonPayments";
import { getTronReceivingAddress } from "../lib/tronPayments";
import { checkInvoiceRateLimit, createCryptoInvoice } from "../lib/cryptoInvoice";
import { debitBalance } from "../lib/wallet";
import { getReferralConfig, grantReferralCash } from "../lib/referrals";
import { logger } from "../lib/logger";
import { isFeatureEnabled } from "../lib/features";
import { getNewcomerFreeDropQuota } from "./settings";
import { sendMessage } from "../lib/telegramApi";

const router: IRouter = Router();

/** Thrown inside a balance-purchase tx when stock ran out AFTER the debit, to
 * force a full rollback (so the debit is undone rather than committed). */
class SoldOutError extends Error {}

/**
 * Thrown inside a purchase transaction when a unit-backed product has no
 * unclaimed available unit. Forces a full rollback so the buyer receives a 409
 * rather than a committed order with no unit attached.
 */
class NoUnitAvailableError extends Error {
  constructor() { super("no_unit_available"); }
}

/** Drizzle transaction context type (same public API as `db` itself). */
type DrizzleTx = Parameters<Parameters<typeof db.transaction>[0]>[0];

/**
 * Atomically claim one available unit for a product inside a running transaction.
 *
 * Uses a single SQL statement with SELECT FOR UPDATE SKIP LOCKED in the
 * WHERE subquery:
 *
 *   UPDATE product_units
 *   SET status='sold', ...
 *   WHERE id = (
 *     SELECT id FROM product_units
 *     WHERE product_id = $1 AND status = 'available'
 *     LIMIT 1
 *     FOR UPDATE SKIP LOCKED   ← locks the row; SKIP LOCKED avoids waiting
 *   )
 *   RETURNING id
 *
 * FOR UPDATE SKIP LOCKED picks the first unlocked available unit and acquires
 * a row-level lock on it. A concurrent transaction that holds a lock on the
 * same row skips it, so two buyers can never claim the same unit — with no
 * retry loop and no risk of starvation.
 *
 * Returns the claimed unit id, or null if the product has no units configured
 * (products predating the units system carry stock only via quantityRemaining).
 *
 * Throws NoUnitAvailableError if units exist but none could be claimed —
 * the caller's transaction rolls back, undoing the stock decrement, so the
 * buyer gets a 409 rather than an order with no unit attached.
 */
async function claimAvailableUnit(
  tx: DrizzleTx,
  productId: number,
  buyerTelegramId: number | null,
  orderId: number,
): Promise<number | null> {
  // Check whether this product uses the units system at all.
  // Products predating units carry stock purely via quantityRemaining.
  const [countRow] = await tx
    .select({ count: sql<number>`count(*)`.mapWith(Number) })
    .from(productUnitsTable)
    .where(eq(productUnitsTable.productId, productId));

  const totalUnits = countRow?.count ?? 0;
  if (totalUnits === 0) return null; // No units configured — skip assignment

  // Single atomic claim. The subquery locks the chosen row with FOR UPDATE SKIP
  // LOCKED so a concurrent transaction that already locked this row is bypassed
  // rather than blocking. The outer UPDATE then marks it sold in the same statement.
  const [claimed] = await tx
    .update(productUnitsTable)
    .set({
      status: "sold",
      reservedByTelegramId: buyerTelegramId,
      orderId,
      updatedAt: new Date(),
    })
    .where(
      sql`${productUnitsTable.id} = (
        SELECT id FROM product_units
        WHERE product_id = ${productId} AND status = 'available'
        LIMIT 1
        FOR UPDATE SKIP LOCKED
      )`,
    )
    .returning({ id: productUnitsTable.id });

  if (claimed) return claimed.id;

  // Units exist but none could be claimed — units are out of sync with
  // quantityRemaining. Throw to roll back the transaction (stock decrement +
  // order insert) so the buyer gets a 409 instead of an unassigned order.
  throw new NoUnitAvailableError();
}

/**
 * Compute the final unit price (in currency units) after applying the product's
 * base discount and, if the code is currently valid, the discount code percent.
 * This does NOT claim a discount-code use — that happens only on paid order
 * finalization via {@link finalizePaidOrder}.
 */
async function computeUnitPrice(
  product: typeof productsTable.$inferSelect,
  discountCode: string,
): Promise<number> {
  let price = Number(product.price) * (1 - Number(product.discountPercent) / 100);
  if (discountCode) {
    const [d] = await db.select().from(discountsTable).where(eq(discountsTable.code, discountCode));
    const now = Date.now();
    const usable =
      d &&
      d.isActive &&
      (!d.expiresAt || d.expiresAt.getTime() >= now) &&
      (d.maxUses == null || d.usedCount < d.maxUses);
    if (usable) price = price * (1 - Number(d.percent) / 100);
  }
  return price;
}

export interface FinalizePaidOrderInput {
  productId: number;
  discountCode?: string;
  buyer: Pick<TelegramUserData, "id" | "username" | "first_name"> | null;
  /** Email user ID for email-auth buyers. Mutually exclusive with buyer. */
  emailUserId?: number;
  pricePaid: number;
  currency: string;
  paymentMethod?: string;
  telegramPaymentChargeId?: string;
  providerPaymentChargeId?: string;
  /** On-chain tx hash — unique idempotency key for crypto payments. */
  cryptoPaymentUuid?: string;
  /** Amount paid expressed in USD (≈ USDT), used for the referral cash reward. */
  amountUsd?: number;
}

export type FinalizeResult = "ok" | "duplicate" | "soldout";

function isUniqueViolation(err: unknown): boolean {
  return typeof err === "object" && err !== null && (err as { code?: string }).code === "23505";
}

/**
 * Finalize an order after a verified Telegram `successful_payment`. Runs in a
 * single transaction: idempotency check on the charge id, guarded stock
 * decrement, guarded discount claim, and order insert — all committed together
 * or rolled back together.
 *
 * Returns:
 * - "ok": order recorded.
 * - "duplicate": this payment was already processed (Telegram retried the
 *   update) — nothing mutated.
 * - "soldout": item was out of stock in a race, but payment was already
 *   captured — the caller must arrange a manual refund.
 */
export async function finalizePaidOrder(input: FinalizePaidOrderInput): Promise<FinalizeResult> {
  const referralConfig = await getReferralConfig();
  try {
    return await db.transaction(async (tx): Promise<FinalizeResult> => {
      // Idempotency: skip if this charge id already produced an order.
      if (input.telegramPaymentChargeId) {
        const [existing] = await tx
          .select({ id: ordersTable.id })
          .from(ordersTable)
          .where(eq(ordersTable.telegramPaymentChargeId, input.telegramPaymentChargeId));
        if (existing) return "duplicate";
      }
      if (input.cryptoPaymentUuid) {
        const [existing] = await tx
          .select({ id: ordersTable.id })
          .from(ordersTable)
          .where(eq(ordersTable.cryptoPaymentUuid, input.cryptoPaymentUuid));
        if (existing) return "duplicate";
      }

      const [updated] = await tx
        .update(productsTable)
        .set({
          quantityRemaining: sql`${productsTable.quantityRemaining} - 1`,
          purchaseCount: sql`${productsTable.purchaseCount} + 1`,
        })
        .where(and(eq(productsTable.id, input.productId), gte(productsTable.quantityRemaining, 1)))
        .returning();

      if (!updated) return "soldout";

      if (input.discountCode) {
        const now = new Date();
        await tx
          .update(discountsTable)
          .set({ usedCount: sql`${discountsTable.usedCount} + 1` })
          .where(
            and(
              eq(discountsTable.code, input.discountCode),
              eq(discountsTable.isActive, true),
              or(isNull(discountsTable.expiresAt), gte(discountsTable.expiresAt, now)),
              or(isNull(discountsTable.maxUses), lt(discountsTable.usedCount, discountsTable.maxUses)),
            ),
          );
      }

      const [order] = await tx
        .insert(ordersTable)
        .values({
          productId: updated.id,
          productTitle: updated.title,
          buyerTelegramId: input.buyer?.id ?? null,
          buyerEmailUserId: input.emailUserId ?? null,
          buyerUsername: input.buyer?.username ?? null,
          buyerFirstName: input.buyer?.first_name ?? null,
          pricePaid: input.pricePaid.toFixed(2),
          currency: input.currency,
          amountUsd: input.amountUsd != null ? input.amountUsd.toFixed(2) : null,
          paymentMethod: input.paymentMethod ?? "telegram",
          telegramPaymentChargeId: input.telegramPaymentChargeId ?? null,
          providerPaymentChargeId: input.providerPaymentChargeId ?? null,
          cryptoPaymentUuid: input.cryptoPaymentUuid ?? null,
        })
        .returning({ id: ordersTable.id });

      // Atomically assign one available unit to this buyer.
      // claimAvailableUnit uses UPDATE…WHERE status='available' RETURNING so
      // two concurrent finalizations can never both claim the same unit.
      if (order?.id != null) {
        await claimAvailableUnit(tx, input.productId, input.buyer?.id ?? null, order.id);
      }

      // Referral cash: credit whoever referred this buyer `rewardPercent`% of this
      // purchase straight to their wallet balance. Product purchases only — top-ups
      // never reach finalizePaidOrder. Idempotent: a duplicate finalize returns
      // above before we get here, so each order credits the referrer exactly once.
      if (input.buyer?.id != null && order?.id != null) {
        await grantReferralCash(tx, {
          buyerTelegramId: input.buyer.id,
          amountUsd: input.amountUsd ?? input.pricePaid,
          rewardPercent: referralConfig.rewardPercent,
          orderId: order.id,
        });
      }

      return "ok";
    });
  } catch (err) {
    // A concurrent retry that passed the idempotency check first will collide on
    // the unique charge-id constraint — treat that as an already-processed payment.
    if (isUniqueViolation(err)) return "duplicate";
    // Units out of sync with quantityRemaining — tx was rolled back; treat as soldout.
    if (err instanceof NoUnitAvailableError) return "soldout";
    throw err;
  }
}

/**
 * Whether the caller has a completed order for this product — i.e. they PAID.
 * This is the ONLY thing that unlocks the hidden drop location on the buyer-facing
 * product detail page. We deliberately do NOT unlock for an admin session here:
 * the owner is usually logged in as admin while browsing the Mini App as a buyer,
 * and unlocking on admin-cookie alone leaked the location before payment. The admin
 * panel does not use this endpoint — it reads location from the admin-unlocked
 * catalog list — so gating strictly on "paid" is safe. Falls back to locked on any
 * lookup error.
 */
async function hasPurchasedProduct(req: Request, productId: number): Promise<boolean> {
  try {
    const user = getTelegramUserFromRequest(req);
    if (user) {
      const [order] = await db
        .select({ id: ordersTable.id })
        .from(ordersTable)
        .where(and(eq(ordersTable.productId, productId), eq(ordersTable.buyerTelegramId, user.id)))
        .limit(1);
      return Boolean(order);
    }
    const emailUser = getEmailUserFromRequest(req);
    if (emailUser) {
      const [order] = await db
        .select({ id: ordersTable.id })
        .from(ordersTable)
        .where(and(eq(ordersTable.productId, productId), eq(ordersTable.buyerEmailUserId, emailUser.id)))
        .limit(1);
      return Boolean(order);
    }
    return false;
  } catch {
    return false;
  }
}

function toProductDto(
  row: {
    products: typeof productsTable.$inferSelect;
    districts: typeof districtsTable.$inferSelect | null;
    cities: typeof citiesTable.$inferSelect | null;
    countries: typeof countriesTable.$inferSelect | null;
  },
  locationUnlocked: boolean,
  freeClaimable = false,
  freeClaimCount?: number,
) {
  const p = row.products;
  return {
    id: p.id,
    title: p.title,
    description: p.description,
    images: p.images,
    price: Number(p.price),
    currency: p.currency,
    discountPercent: Number(p.discountPercent),
    weightGrams: Number(p.weightGrams),
    widthCm: Number(p.widthCm),
    heightCm: Number(p.heightCm),
    quantityTotal: p.quantityTotal,
    quantityRemaining: p.quantityRemaining,
    purchaseCount: p.purchaseCount,
    districtId: p.districtId,
    districtName: row.districts?.name,
    cityName: row.cities?.name,
    countryName: row.countries?.name,
    // The hidden drop location is revealed ONLY when unlocked (owner or a buyer
    // who paid). When locked, these fields are omitted entirely so the exact
    // spot can't be found before paying. Sales sub-admins are ALWAYS locked —
    // they must never learn where the goods are stashed.
    address: locationUnlocked ? p.address : undefined,
    locationPhoto: locationUnlocked ? (p.locationPhoto ?? undefined) : undefined,
    locationPhotos: locationUnlocked ? p.locationPhotos : undefined,
    lat: locationUnlocked ? Number(p.lat) : undefined,
    lng: locationUnlocked ? Number(p.lng) : undefined,
    placementNote: locationUnlocked ? (p.placementNote ?? undefined) : undefined,
    status: p.status,
    scheduledAt: p.scheduledAt?.toISOString() ?? null,
    locationUnlocked,
    isActive: p.isActive,
    qrCheckEnabled: p.qrCheckEnabled,
    isNewcomerEligible: p.isNewcomerEligible,
    freeClaimable,
    freeClaimCount,
    createdAt: p.createdAt,
  };
}

/** Compute whether the requesting Telegram user can claim a free drop right
 * now. Returns false if the feature is off, the user is not authenticated, has
 * any prior orders, has already claimed before, or the global quota is full. */
async function computeUserCanClaim(req: Request): Promise<boolean> {
  if (!(await isFeatureEnabled("newcomer_free_drop"))) return false;
  const tgUser = getTelegramUserFromRequest(req);
  if (!tgUser) return false;
  const [claim] = await db
    .select({ id: freeClaimsTable.id })
    .from(freeClaimsTable)
    .where(eq(freeClaimsTable.telegramId, tgUser.id))
    .limit(1);
  if (claim) return false;
  const [order] = await db
    .select({ id: ordersTable.id })
    .from(ordersTable)
    .where(eq(ordersTable.buyerTelegramId, tgUser.id))
    .limit(1);
  if (order) return false;
  // Global quota check (0 = unlimited)
  const quota = await getNewcomerFreeDropQuota();
  if (quota > 0) {
    const [countRow] = await db
      .select({ count: sql<number>`count(*)`.mapWith(Number) })
      .from(freeClaimsTable);
    if ((countRow?.count ?? 0) >= quota) return false;
  }
  return true;
}

/**
 * Build a stripped-down DTO for a scheduled-future draft product that is
 * surfaced as a "coming soon" teaser to buyers. Sensitive fields — price,
 * description, and location — are omitted so the drop cannot be previewed or
 * found before it goes live. Only the title, images, timing, and broad
 * location (city/district) are included.
 */
function toTeaserProductDto(row: {
  products: typeof productsTable.$inferSelect;
  districts: typeof districtsTable.$inferSelect | null;
  cities: typeof citiesTable.$inferSelect | null;
  countries: typeof countriesTable.$inferSelect | null;
}) {
  const p = row.products;
  return {
    id: p.id,
    title: p.title,
    description: "",
    images: p.images,
    price: 0,
    currency: p.currency,
    quantityTotal: p.quantityTotal,
    quantityRemaining: p.quantityRemaining,
    purchaseCount: p.purchaseCount,
    // districtId is required by schema but location details are intentionally
    // not surfaced — we pass the id only (needed by Zod validation) but strip
    // all human-readable location strings so no location is revealed.
    districtId: p.districtId,
    status: p.status,
    scheduledAt: p.scheduledAt?.toISOString() ?? null,
    locationUnlocked: false,
    isActive: p.isActive,
    isTeaser: true,
    createdAt: p.createdAt,
  } as const;
}

function toNumericStrings<T extends Record<string, unknown>>(data: T) {
  const numericFields = ["price", "discountPercent", "weightGrams", "widthCm", "heightCm", "lat", "lng"] as const;
  const result: Record<string, unknown> = { ...data };
  for (const field of numericFields) {
    if (field in result && result[field] !== undefined) {
      result[field] = String(result[field]);
    }
  }
  return result;
}

function baseQuery() {
  return db
    .select()
    .from(productsTable)
    .leftJoin(districtsTable, eq(productsTable.districtId, districtsTable.id))
    .leftJoin(citiesTable, eq(districtsTable.cityId, citiesTable.id))
    .leftJoin(countriesTable, eq(citiesTable.countryId, countriesTable.id));
}

router.get("/products", requireUserOrAdmin, async (req, res): Promise<void> => {
  const query = ListProductsQueryParams.safeParse(req.query);
  if (!query.success) {
    res.status(400).json({ error: query.error.message });
    return;
  }
  const { search, countryId, cityId, districtId, minPrice, maxPrice, sort, activeOnly, lat, lng, radiusM, includeTeaser } = query.data;

  const conditions = [];
  if (search) conditions.push(ilike(productsTable.title, `%${search}%`));
  if (districtId) conditions.push(eq(productsTable.districtId, districtId));
  if (cityId) conditions.push(eq(citiesTable.id, cityId));
  if (countryId) conditions.push(eq(countriesTable.id, countryId));
  if (minPrice !== undefined) conditions.push(gte(productsTable.price, String(minPrice)));
  if (maxPrice !== undefined) conditions.push(lte(productsTable.price, String(maxPrice)));
  if (activeOnly) conditions.push(eq(productsTable.isActive, true));

  // Buyers only ever see published products; placements awaiting description
  // (placed/rework) exist only in the admin flows. Any admin session may list
  // all statuses (the sales panel manages them), but the location stays locked
  // for everyone except the owner (see below).
  const adminCtx = await getAdminContext(req);
  if (!adminCtx) {
    // When includeTeaser is requested by a buyer, show published OR upcoming
    // scheduled drafts (scheduledAt in the future). Otherwise only published.
    if (includeTeaser) {
      conditions.push(
        // Overdue scheduled drafts (publish failed validation) stay visible as
        // teasers instead of silently vanishing until the admin fixes them.
        sql`(${productsTable.status} = 'published' OR (${productsTable.status} = 'draft' AND ${productsTable.scheduledAt} IS NOT NULL))`,
      );
    } else {
      conditions.push(eq(productsTable.status, "published"));
    }
  }

  let q = baseQuery();
  if (conditions.length > 0) {
    q = q.where(and(...conditions)) as typeof q;
  }

  const orderColumn =
    sort === "price_asc"
      ? asc(productsTable.price)
      : sort === "price_desc"
        ? desc(productsTable.price)
        : sort === "popular"
          ? desc(productsTable.purchaseCount)
          : desc(productsTable.createdAt);

  const rows = await q.orderBy(orderColumn);
  // The catalog never reveals the hidden location — ONLY the owner (main admin)
  // sees it here. Sales sub-admins manage products but must never see the stash
  // location. Buyers unlock a specific drop after paying, on its detail page.
  const unlocked = adminCtx?.kind === "main";

  // Compute newcomer free-claim eligibility once for all products in this request.
  const userCanClaim = adminCtx ? false : await computeUserCanClaim(req);

  // For admin context, batch-fetch per-product free-claim counts.
  let claimCountByProductId: Map<number, number> = new Map();
  if (adminCtx) {
    const claimRows = await db
      .select({
        productId: freeClaimsTable.productId,
        count: sql<number>`count(*)`.mapWith(Number),
      })
      .from(freeClaimsTable)
      .groupBy(freeClaimsTable.productId);
    claimCountByProductId = new Map(claimRows.map((r) => [r.productId, r.count]));
  }

  // Haversine distance: compute server-side using the product's stored lat/lng
  // (which is ALWAYS present in the DB). Never expose raw lat/lng to buyers —
  // only the scalar distanceM is returned. Filter by radiusM when requested.
  const userLat = lat != null ? lat : null;
  const userLng = lng != null ? lng : null;

  function haversineM(lat1: number, lng1: number, lat2: number, lng2: number): number {
    const R = 6371000; // Earth radius in metres
    const φ1 = (lat1 * Math.PI) / 180;
    const φ2 = (lat2 * Math.PI) / 180;
    const Δφ = ((lat2 - lat1) * Math.PI) / 180;
    const Δλ = ((lng2 - lng1) * Math.PI) / 180;
    const a = Math.sin(Δφ / 2) ** 2 + Math.cos(φ1) * Math.cos(φ2) * Math.sin(Δλ / 2) ** 2;
    return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  }

  const dtos = rows
    .map((r) => {
      // Draft products with a future scheduledAt are surfaced as teaser cards
      // to buyers when includeTeaser=true. Sensitive fields (price, description,
      // location) are stripped — only enough info to show the blurred preview
      // and countdown is returned.
      const isTeaser = !adminCtx && r.products.status === "draft" && r.products.scheduledAt != null;
      if (isTeaser) {
        return toTeaserProductDto(r);
      }
      const fc = adminCtx ? (claimCountByProductId.get(r.products.id) ?? 0) : undefined;
      const dto = toProductDto(r, unlocked, userCanClaim && r.products.isNewcomerEligible, fc);
      if (userLat != null && userLng != null && r.products.lat != null && r.products.lng != null) {
        const distM = Math.round(haversineM(userLat, userLng, Number(r.products.lat), Number(r.products.lng)));
        return { ...dto, distanceM: distM };
      }
      return dto;
    })
    .filter((dto) => {
      if (radiusM != null && userLat != null && userLng != null) {
        // Keep only products within the requested radius that have a computed distance
        const d = (dto as typeof dto & { distanceM?: number }).distanceM;
        return d != null && d <= radiusM;
      }
      return true;
    });

  res.json(ListProductsResponse.parse(dtos));
});

router.post("/products", requireSalesAdmin, async (req, res): Promise<void> => {
  const parsed = CreateProductBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }
  const { scheduledAt: scheduledAtRaw, ...restData } = parsed.data;
  const scheduledAt = scheduledAtRaw ? new Date(scheduledAtRaw) : null;
  const isScheduledFuture = scheduledAt != null && scheduledAt > new Date();
  const [product] = await db
    .insert(productsTable)
    .values({
      ...toNumericStrings(restData),
      quantityRemaining: parsed.data.quantityTotal,
      scheduledAt: scheduledAt ?? undefined,
      status: isScheduledFuture ? "draft" : "published",
    } as typeof productsTable.$inferInsert)
    .returning();
  const [row] = await baseQuery().where(eq(productsTable.id, product!.id));
  // Location fields in the response only for the owner — a sales sub-admin
  // must never receive them back, even on a product they just created.
  const ctx = await getAdminContext(req);
  res.status(201).json(toProductDto(row!, ctx?.kind === "main"));
});

router.get("/products/:id", requireUserOrAdmin, async (req, res): Promise<void> => {
  const params = GetProductParams.safeParse(req.params);
  if (!params.success) {
    res.status(400).json({ error: params.error.message });
    return;
  }
  const [row] = await baseQuery().where(eq(productsTable.id, params.data.id));
  if (!row) {
    res.status(404).json({ error: "Product not found" });
    return;
  }
  // Unpublished placements are invisible to buyers — only admin sessions may
  // fetch them (the sales panel reviews them via /placements/pending anyway).
  if (row.products.status !== "published" && !(await verifyAdminSession(req))) {
    res.status(404).json({ error: "Product not found" });
    return;
  }
  // Track unique daily views for authenticated Telegram users (fire-and-forget;
  // never blocks the response — upsert ignores conflict on the unique key).
  const viewUser = getTelegramUserFromRequest(req);
  if (viewUser) {
    const today = new Date().toISOString().slice(0, 10); // "YYYY-MM-DD"
    db.insert(productViewsTable)
      .values({ telegramId: viewUser.id, productId: params.data.id, viewedDate: today })
      .onConflictDoNothing()
      .catch(() => {});
  }

  // Location reveals ONLY after the caller has paid (has an order). Admins do NOT
  // see it here — they manage it via the admin panel — so the owner testing the
  // Mini App as a buyer no longer sees the drop before paying.
  const unlocked = await hasPurchasedProduct(req, params.data.id);
  // Compute per-product freeClaimable for the detail page.
  const adminCtxDetail = await getAdminContext(req);
  const freeClaimable =
    (!adminCtxDetail && row.products.isNewcomerEligible) ? await computeUserCanClaim(req) : false;
  const adminFreeClaimCount = adminCtxDetail
    ? await db
        .select({ count: sql<number>`count(*)`.mapWith(Number) })
        .from(freeClaimsTable)
        .where(eq(freeClaimsTable.productId, params.data.id))
        .then((r) => r[0]?.count ?? 0)
    : undefined;
  res.json(toProductDto(row, unlocked, freeClaimable, adminFreeClaimCount));
});

router.patch("/products/:id", requireSalesAdmin, async (req, res): Promise<void> => {
  const params = UpdateProductParams.safeParse(req.params);
  const body = UpdateProductBody.safeParse(req.body);
  if (!params.success || !body.success) {
    res.status(400).json({ error: (!params.success ? params.error : body.error!).message });
    return;
  }
  const [existing] = await db.select().from(productsTable).where(eq(productsTable.id, params.data.id));
  if (!existing) {
    res.status(404).json({ error: "Product not found" });
    return;
  }

  const ctx = await getAdminContext(req);
  // Extract scheduledAt before passing to toNumericStrings (it's a date, not numeric)
  const { scheduledAt: scheduledAtRaw, ...restBody } = body.data;
  const updateValues: Record<string, unknown> = toNumericStrings(restBody);
  if ("scheduledAt" in body.data) {
    const scheduledAt = scheduledAtRaw ? new Date(scheduledAtRaw) : null;
    updateValues.scheduledAt = scheduledAt;
    if (scheduledAt != null && scheduledAt > new Date()) {
      // Setting a future schedule → keep as draft (or move to draft if rework/placed)
      if (existing.status !== "published") {
        updateValues.status = "draft";
      }
    } else if (scheduledAt === null && existing.status === "draft") {
      // Clearing the schedule on a scheduled draft → publish immediately
      updateValues.status = "published";
    }
  }
  // If being published (any path) → discard any lingering schedule
  if (updateValues.status === "published") {
    updateValues.scheduledAt = null;
  }
  // A sales admin never sees the stash location, so their edit form carries
  // blank/zero location fields. Strip them here so a sales PATCH can NEVER
  // overwrite (or wipe) the location admin's stash metadata — only the owner
  // may touch these.
  if (ctx?.kind !== "main") {
    for (const f of ["address", "lat", "lng", "locationPhoto", "locationPhotos", "placementNote"]) {
      delete updateValues[f];
    }
  }
  if (body.data.quantityTotal !== undefined) {
    const diff = body.data.quantityTotal - existing.quantityTotal;
    updateValues.quantityRemaining = Math.max(0, existing.quantityRemaining + diff);
  }

  await db.update(productsTable).set(updateValues).where(eq(productsTable.id, params.data.id));
  const [row] = await baseQuery().where(eq(productsTable.id, params.data.id));

  // Auto-notify subscribers when a product is first published.
  const justPublished =
    existing.status !== "published" && row?.products.status === "published";
  if (justPublished && (await isFeatureEnabled("auto_notify_new_product"))) {
    const productName = row!.products.title ?? "Новий дроп";
    const notifMsg = `🛍 <b>Новий дроп!</b>\n\n${productName}\n\nВідкрий Mini App щоб купити 👇`;
    const subscribers = await db
      .select({ telegramId: usersTable.telegramId })
      .from(usersTable)
      .where(and(eq(usersTable.notificationsEnabled, true), eq(usersTable.isBanned, false)));
    for (const sub of subscribers) {
      await sendMessage(sub.telegramId, notifMsg).catch(() => void 0);
    }
    logger.info({ count: subscribers.length, productId: params.data.id }, "Auto-notify sent");
  }

  res.json(toProductDto(row!, ctx?.kind === "main"));
});

router.delete("/products/:id", requireSalesAdmin, async (req, res): Promise<void> => {
  const params = DeleteProductParams.safeParse(req.params);
  if (!params.success) {
    res.status(400).json({ error: params.error.message });
    return;
  }
  const [product] = await db.delete(productsTable).where(eq(productsTable.id, params.data.id)).returning();
  if (!product) {
    res.status(404).json({ error: "Product not found" });
    return;
  }
  res.sendStatus(204);
});

router.post("/products/:id/duplicate", requireSalesAdmin, async (req, res): Promise<void> => {
  const params = DuplicateProductParams.safeParse(req.params);
  if (!params.success) {
    res.status(400).json({ error: params.error.message });
    return;
  }
  const [existing] = await db.select().from(productsTable).where(eq(productsTable.id, params.data.id));
  if (!existing) {
    res.status(404).json({ error: "Product not found" });
    return;
  }
  const { id: _id, createdAt: _createdAt, purchaseCount: _purchaseCount, ...rest } = existing;
  const [product] = await db
    .insert(productsTable)
    .values({ ...rest, title: `${existing.title} (copy)`, quantityRemaining: existing.quantityTotal, purchaseCount: 0 })
    .returning();
  const [row] = await baseQuery().where(eq(productsTable.id, product!.id));
  const ctx = await getAdminContext(req);
  res.status(201).json(toProductDto(row!, ctx?.kind === "main"));
});

router.post("/products/:id/clone", requireSalesAdmin, async (req, res): Promise<void> => {
  const params = DuplicateProductParams.safeParse(req.params);
  if (!params.success) {
    res.status(400).json({ error: params.error.message });
    return;
  }
  const [existing] = await db.select().from(productsTable).where(eq(productsTable.id, params.data.id));
  if (!existing) {
    res.status(404).json({ error: "Product not found" });
    return;
  }
  const { id: _id, createdAt: _createdAt, purchaseCount: _purchaseCount, ...rest } = existing;
  const [product] = await db
    .insert(productsTable)
    .values({
      ...rest,
      title: `${existing.title} (copy)`,
      isActive: false,
      quantityTotal: 1,
      quantityRemaining: 1,
      purchaseCount: 0,
    })
    .returning();
  const [row] = await baseQuery().where(eq(productsTable.id, product!.id));
  const ctx = await getAdminContext(req);
  res.status(201).json(toProductDto(row!, ctx?.kind === "main"));
});

router.post("/products/:id/create-invoice", requireUserOrAdmin, async (req, res): Promise<void> => {
  const params = CreateProductInvoiceParams.safeParse(req.params);
  if (!params.success) {
    res.status(400).json({ error: params.error.message });
    return;
  }

  // Block banned Telegram users from starting a purchase.
  const tgUser = getTelegramUserFromRequest(req);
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

  const [product] = await db
    .select()
    .from(productsTable)
    .where(eq(productsTable.id, params.data.id));
  if (!product) {
    res.status(404).json({ error: "Product not found" });
    return;
  }
  if (product.status !== "published" || !product.isActive || product.quantityRemaining < 1) {
    res.status(409).json({ error: "Sold out" });
    return;
  }

  const discountCode =
    typeof req.body?.discountCode === "string" ? req.body.discountCode.trim().toUpperCase() : "";

  // Price is advisory here (no stock/discount claimed yet). Stock is decremented
  // and the discount claimed only on the verified successful_payment webhook.
  const finalPrice = await computeUnitPrice(product, discountCode);
  const amountMinorUnits = Math.round(finalPrice * 100);

  try {
    const invoiceLink = await createInvoiceLink({
      title: product.title,
      description: product.description,
      payload: encodeInvoicePayload({ productId: product.id, discountCode: discountCode || undefined }),
      currency: product.currency,
      amountMinorUnits,
      photoUrl: product.images[0],
    });
    res.json({ invoiceLink });
  } catch (err) {
    logger.error({ err, productId: product.id }, "Failed to create Telegram invoice");
    res.status(502).json({ error: "Payment provider is not configured yet" });
  }
});

router.post("/products/:id/create-crypto-invoice", requireUserOrAdmin, async (req, res): Promise<void> => {
  const params = CreateProductCryptoInvoiceParams.safeParse(req.params);
  if (!params.success) {
    res.status(400).json({ error: params.error.message });
    return;
  }

  const network: "ton" | "tron" = req.body?.network === "tron" ? "tron" : "ton";
  const [addressResult, providerRow] = await Promise.all([
    network === "tron" ? getTronReceivingAddress() : getReceivingAddress(),
    db
      .select({ timeoutMinutes: paymentProvidersTable.timeoutMinutes })
      .from(paymentProvidersTable)
      .where(eq(paymentProvidersTable.type, network))
      .limit(1)
      .then((rows) => rows[0] ?? null),
  ]);
  const address = addressResult;
  if (!address) {
    res.status(502).json({ error: "Payment provider is not configured yet" });
    return;
  }
  const timeoutMinutes = providerRow?.timeoutMinutes ?? undefined;

  // Block banned Telegram users from starting a purchase.
  const tgUser = getTelegramUserFromRequest(req);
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

  const [product] = await db
    .select()
    .from(productsTable)
    .where(eq(productsTable.id, params.data.id));
  if (!product) {
    res.status(404).json({ error: "Product not found" });
    return;
  }
  if (product.status !== "published" || !product.isActive || product.quantityRemaining < 1) {
    res.status(409).json({ error: "Sold out" });
    return;
  }

  const discountCode =
    typeof req.body?.discountCode === "string" ? req.body.discountCode.trim().toUpperCase() : "";

  // Anti-spam: cap how many pending invoices a user can hold and how fast they can
  // create them, so the payment pollers aren't flooded. Admins (no tgUser) bypass.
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

  // Price is advisory here (no stock/discount claimed yet). Stock is decremented
  // and the discount claimed only when the read-only poller detects the matching
  // on-chain USDT transfer and finalizes the order. Referral rewards are NOT a
  // discount anymore — they are paid as cash to the referrer's balance on the
  // referred friend's purchase (see grantReferralCash), so nothing is reserved here.
  const finalPrice = await computeUnitPrice(product, discountCode);

  const emailUser = getEmailUserFromRequest(req);

  try {
    const invoice = await createCryptoInvoice({
      network,
      address,
      fiatAmount: finalPrice,
      currency: product.currency,
      purpose: "purchase",
      productId: product.id,
      discountCode: discountCode || null,
      buyer: tgUser
        ? { id: tgUser.id, username: tgUser.username, first_name: tgUser.first_name }
        : null,
      emailUserId: emailUser?.id ?? undefined,
      timeoutMinutes,
    });
    res.json({ ...invoice, referralDiscountPercent: 0 });
  } catch (err) {
    logger.error({ err, productId: product.id, network }, "Failed to create crypto payment");
    res.status(502).json({ error: "Payment provider is not configured yet" });
  }
});

// Buy one unit straight from the wallet USD balance — no on-chain wait. The
// whole thing is ONE transaction: guarded balance debit + guarded stock
// decrement + guarded discount claim + order insert + referral cash. Any failure
// rolls it all back, so the balance can never be spent without an order (and vice
// versa). paymentMethod="balance", no on-chain hash.
router.post("/products/:id/pay-with-balance", requireUserOrAdmin, async (req, res): Promise<void> => {
  const params = CreateProductCryptoInvoiceParams.safeParse(req.params);
  if (!params.success) {
    res.status(400).json({ error: params.error.message });
    return;
  }
  const tgUser = getTelegramUserFromRequest(req);
  const emailUser = getEmailUserFromRequest(req);
  if (!tgUser && !emailUser) {
    res.status(401).json({ error: "Not authenticated" });
    return;
  }

  // Block banned Telegram users.
  if (tgUser) {
    const [banned] = await db
      .select({ isBanned: usersTable.isBanned })
      .from(usersTable)
      .where(eq(usersTable.telegramId, tgUser.id));
    if (banned?.isBanned) {
      res.status(403).json({ error: "Your account has been banned" });
      return;
    }
  }

  const [product] = await db
    .select()
    .from(productsTable)
    .where(eq(productsTable.id, params.data.id));
  if (!product) {
    res.status(404).json({ error: "Product not found" });
    return;
  }
  if (product.status !== "published" || !product.isActive || product.quantityRemaining < 1) {
    res.status(409).json({ error: "Sold out" });
    return;
  }

  const discountCode =
    typeof req.body?.discountCode === "string" ? req.body.discountCode.trim().toUpperCase() : "";
  const finalPrice = await computeUnitPrice(product, discountCode);
  const amountUsd = await fiatToUsdt(finalPrice, product.currency);
  const referralConfig = await getReferralConfig();

  const userType = tgUser ? "telegram" as const : "email" as const;
  const userId = tgUser ? tgUser.id : emailUser!.id;

  try {
    const result = await db.transaction(async (tx): Promise<"ok" | "insufficient" | "soldout"> => {
      // Guarded balance debit first — if it fails, we never touch stock.
      const debit = await debitBalance(tx, {
        userTelegramId: tgUser ? tgUser.id : undefined,
        emailUserId: emailUser ? emailUser.id : undefined,
        amountUsd,
        type: "purchase",
        refType: "product",
        refId: product.id,
        note: `Purchase: ${product.title}`,
      });
      if (!debit.ok) return "insufficient";

      const [updated] = await tx
        .update(productsTable)
        .set({
          quantityRemaining: sql`${productsTable.quantityRemaining} - 1`,
          purchaseCount: sql`${productsTable.purchaseCount} + 1`,
        })
        .where(and(eq(productsTable.id, product.id), gte(productsTable.quantityRemaining, 1)))
        .returning();
      if (!updated) throw new SoldOutError();

      if (discountCode) {
        const now = new Date();
        await tx
          .update(discountsTable)
          .set({ usedCount: sql`${discountsTable.usedCount} + 1` })
          .where(
            and(
              eq(discountsTable.code, discountCode),
              eq(discountsTable.isActive, true),
              or(isNull(discountsTable.expiresAt), gte(discountsTable.expiresAt, now)),
              or(isNull(discountsTable.maxUses), lt(discountsTable.usedCount, discountsTable.maxUses)),
            ),
          );
      }

      const [order] = await tx
        .insert(ordersTable)
        .values({
          productId: updated.id,
          productTitle: updated.title,
          buyerTelegramId: tgUser ? tgUser.id : null,
          buyerEmailUserId: emailUser ? emailUser.id : null,
          buyerUsername: tgUser?.username ?? null,
          buyerFirstName: tgUser?.first_name ?? null,
          pricePaid: finalPrice.toFixed(2),
          currency: product.currency,
          amountUsd: amountUsd.toFixed(2),
          paymentMethod: "balance",
        })
        .returning({ id: ordersTable.id });

      // Atomically assign one available unit to this buyer.
      if (order?.id != null) {
        await claimAvailableUnit(tx, product.id, tgUser?.id ?? null, order.id);
      }

      // Referral cash only works for Telegram buyers (referral chain requires telegramId).
      if (tgUser && order?.id != null) {
        await grantReferralCash(tx, {
          buyerTelegramId: tgUser.id,
          amountUsd,
          rewardPercent: referralConfig.rewardPercent,
          orderId: order.id,
        });
      }

      return "ok";
    });

    if (result === "insufficient") {
      res.status(402).json({ error: "Insufficient balance", code: "insufficient_balance" });
      return;
    }
    if (result === "soldout") {
      res.status(409).json({ error: "Sold out" });
      return;
    }

    // Fetch updated balance for the response.
    const { getBalance } = await import("../lib/wallet");
    const newBalance = await getBalance(userId, userType);
    res.json({ ok: true, balanceUsd: Number(newBalance) });
  } catch (err) {
    if (err instanceof SoldOutError || err instanceof NoUnitAvailableError) {
      res.status(409).json({ error: "Sold out" });
      return;
    }
    logger.error({ err, productId: product.id }, "Failed to pay with balance");
    res.status(500).json({ error: "Could not complete purchase" });
  }
});

// Claim a free welcome drop (first-time buyers only, one per user ever).
// The feature flag `newcomer_free_drop` must be enabled. Errors:
//   403 feature_disabled   — feature is off
//   403 not_newcomer       — user has a previous paid order
//   403 not_eligible       — product is not marked isNewcomerEligible
//   409 already_claimed    — user already used their free claim
//   409 soldout            — stock ran out
router.post("/products/:id/claim-free", requireTelegramUser, async (req, res): Promise<void> => {
  if (!(await isFeatureEnabled("newcomer_free_drop"))) {
    res.status(403).json({ error: "Feature disabled", code: "feature_disabled" });
    return;
  }

  const tgUser = getTelegramUserFromRequest(req);
  if (!tgUser) {
    res.status(401).json({ error: "Not authenticated" });
    return;
  }

  const params = GetProductParams.safeParse(req.params);
  if (!params.success) {
    res.status(400).json({ error: params.error.message });
    return;
  }

  const [banned] = await db
    .select({ isBanned: usersTable.isBanned })
    .from(usersTable)
    .where(eq(usersTable.telegramId, tgUser.id));
  if (banned?.isBanned) {
    res.status(403).json({ error: "Your account has been banned" });
    return;
  }

  const [row] = await baseQuery().where(eq(productsTable.id, params.data.id));
  if (!row) {
    res.status(404).json({ error: "Product not found" });
    return;
  }
  const product = row.products;
  if (product.status !== "published" || !product.isActive) {
    res.status(404).json({ error: "Product not found" });
    return;
  }
  if (!product.isNewcomerEligible) {
    res.status(403).json({ error: "Product is not eligible for free claims", code: "not_eligible" });
    return;
  }
  if (product.quantityRemaining < 1) {
    res.status(409).json({ error: "Sold out", code: "soldout" });
    return;
  }

  // Fast advisory quota check (best-effort, not authoritative).
  // The authoritative check is inside the transaction below with FOR UPDATE.
  const advisoryQuota = await getNewcomerFreeDropQuota();
  if (advisoryQuota > 0) {
    const [countRow] = await db
      .select({ count: sql<number>`count(*)`.mapWith(Number) })
      .from(freeClaimsTable);
    if ((countRow?.count ?? 0) >= advisoryQuota) {
      res.status(403).json({ error: "Global free-drop quota exhausted", code: "quota_exhausted" });
      return;
    }
  }

  type ClaimResult = "ok" | "not_newcomer" | "already_claimed" | "soldout" | "quota_exhausted";
  let result: ClaimResult;

  try {
    result = await db.transaction(async (tx): Promise<ClaimResult> => {
      // Lock the quota setting row so concurrent transactions serialize here.
      // FOR UPDATE on a missing row is a no-op (no lock), safe for the unlimited case.
      // Value is stored as a plain integer string, so parseInt is correct.
      const [quotaRow] = await tx
        .select({ value: settingsTable.value })
        .from(settingsTable)
        .where(eq(settingsTable.key, "newcomer:quota"))
        .for("update");
      const quota: number = quotaRow
        ? (() => { const n = parseInt(quotaRow.value, 10); return Number.isFinite(n) && n >= 0 ? n : 0; })()
        : 0;
      if (quota > 0) {
        const [countRow] = await tx
          .select({ count: sql<number>`count(*)`.mapWith(Number) })
          .from(freeClaimsTable);
        if ((countRow?.count ?? 0) >= quota) return "quota_exhausted";
      }

      // Must be a newcomer — no prior paid orders.
      const [existingOrder] = await tx
        .select({ id: ordersTable.id })
        .from(ordersTable)
        .where(eq(ordersTable.buyerTelegramId, tgUser.id))
        .limit(1);
      if (existingOrder) return "not_newcomer";

      // Decrement stock FIRST — before inserting the claim row — so that a sold-out
      // result here does not leave an orphaned claim row (return is safe, no claim yet).
      const [updated] = await tx
        .update(productsTable)
        .set({
          quantityRemaining: sql`${productsTable.quantityRemaining} - 1`,
          purchaseCount: sql`${productsTable.purchaseCount} + 1`,
        })
        .where(and(eq(productsTable.id, product.id), gte(productsTable.quantityRemaining, 1)))
        .returning();
      if (!updated) return "soldout";

      // Insert claim row after stock is confirmed. Unique constraint on telegramId
      // throws on double-claim → outer catch maps it to "already_claimed" and the
      // TX rolls back, reversing the stock decrement above.
      await tx.insert(freeClaimsTable).values({ telegramId: tgUser.id, productId: product.id });

      // Insert order at $0 so hasPurchasedProduct → location is unlocked.
      const [freeOrder] = await tx.insert(ordersTable).values({
        productId: updated.id,
        productTitle: updated.title,
        buyerTelegramId: tgUser.id,
        buyerUsername: tgUser.username ?? null,
        buyerFirstName: tgUser.first_name ?? null,
        pricePaid: "0.00",
        currency: product.currency,
        amountUsd: "0.00",
        paymentMethod: "free",
      }).returning({ id: ordersTable.id });

      // Atomically assign one available unit to this buyer.
      if (freeOrder?.id != null) {
        await claimAvailableUnit(tx, product.id, tgUser.id, freeOrder.id);
      }

      return "ok";
    });
  } catch (err) {
    if (isUniqueViolation(err)) {
      result = "already_claimed";
    } else if (err instanceof NoUnitAvailableError) {
      result = "soldout";
    } else {
      logger.error({ err, productId: product.id }, "Failed to claim free drop");
      res.status(500).json({ error: "Could not complete claim" });
      return;
    }
  }

  if (result === "quota_exhausted") {
    res.status(403).json({ error: "Global free-drop quota exhausted", code: "quota_exhausted" });
    return;
  }
  if (result === "not_newcomer") {
    res.status(403).json({ error: "Free drops are only for first-time buyers", code: "not_newcomer" });
    return;
  }
  if (result === "already_claimed") {
    res.status(409).json({ error: "You have already claimed your free drop", code: "already_claimed" });
    return;
  }
  if (result === "soldout") {
    res.status(409).json({ error: "Sold out", code: "soldout" });
    return;
  }

  // Return the freshly updated product with location unlocked (user now has an order).
  const [updatedRow] = await baseQuery().where(eq(productsTable.id, params.data.id));
  res.status(201).json(toProductDto(updatedRow!, true, false));
});

router.get("/products/:id/reviews", requireUserOrAdmin, async (req, res): Promise<void> => {
  const params = ListReviewsParams.safeParse(req.params);
  if (!params.success) {
    res.status(400).json({ error: params.error.message });
    return;
  }
  const reviews = await db
    .select()
    .from(reviewsTable)
    .where(eq(reviewsTable.productId, params.data.id))
    .orderBy(desc(reviewsTable.createdAt));
  res.json(
    ListReviewsResponse.parse(
      reviews.map((r) => ({
        ...r,
        photo: r.photo ?? undefined,
        photos: r.photos.length > 0 ? r.photos : undefined,
      })),
    ),
  );
});

router.post("/products/:id/reviews", requireUserOrAdmin, async (req, res): Promise<void> => {
  const params = CreateReviewParams.safeParse(req.params);
  const body = CreateReviewBody.safeParse(req.body);
  if (!params.success || !body.success) {
    res.status(400).json({ error: (!params.success ? params.error : body.error!).message });
    return;
  }
  const [product] = await db.select().from(productsTable).where(eq(productsTable.id, params.data.id));
  if (!product) {
    res.status(404).json({ error: "Product not found" });
    return;
  }
  const [review] = await db
    .insert(reviewsTable)
    .values({
      ...body.data,
      productId: params.data.id,
      photos: body.data.photos ?? [],
    })
    .returning();
  res.status(201).json({
    ...review,
    photo: review!.photo ?? undefined,
    photos: review!.photos.length > 0 ? review!.photos : undefined,
  });
});

export default router;
