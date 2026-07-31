import { Router, type IRouter } from "express";
import { eq, sql, desc } from "drizzle-orm";
import {
  db,
  productsTable,
  districtsTable,
  citiesTable,
  freeClaimsTable,
  productViewsTable,
  ordersTable,
  cryptoPaymentsTable,
} from "@workspace/db";
import { GetStatsSummaryResponse, GetStatsFunnelResponse } from "@workspace/api-zod";
import { requireMainAdmin } from "../middlewares/adminAuth";

const router: IRouter = Router();

router.get("/stats/summary", requireMainAdmin, async (_req, res): Promise<void> => {
  const products = await db.select().from(productsTable);

  const totalRevenue = products.reduce(
    (sum, p) => sum + Number(p.price) * (1 - Number(p.discountPercent) / 100) * p.purchaseCount,
    0,
  );
  const totalSales = products.reduce((sum, p) => sum + p.purchaseCount, 0);
  const totalProducts = products.length;
  const activeProducts = products.filter((p) => p.isActive && p.quantityRemaining > 0).length;
  const soldOutProducts = products.filter((p) => p.quantityRemaining <= 0).length;

  const [claimRow] = await db
    .select({ count: sql<number>`count(*)`.mapWith(Number) })
    .from(freeClaimsTable);
  const freeClaimsCount = claimRow?.count ?? 0;

  const salesByDistrictRows = await db
    .select({
      districtName: districtsTable.name,
      cityName: citiesTable.name,
      sales: sql<number>`coalesce(sum(${productsTable.purchaseCount}), 0)`.mapWith(Number),
      revenue: sql<number>`coalesce(sum(${productsTable.price}::numeric * (1 - ${productsTable.discountPercent}::numeric / 100) * ${productsTable.purchaseCount}), 0)`.mapWith(Number),
    })
    .from(productsTable)
    .innerJoin(districtsTable, eq(productsTable.districtId, districtsTable.id))
    .innerJoin(citiesTable, eq(districtsTable.cityId, citiesTable.id))
    .groupBy(districtsTable.id, districtsTable.name, citiesTable.name)
    .orderBy(desc(sql`sum(${productsTable.purchaseCount})`));

  const topProducts = [...products]
    .sort((a, b) => b.purchaseCount - a.purchaseCount)
    .slice(0, 5)
    .map((p) => ({ id: p.id, title: p.title, purchaseCount: p.purchaseCount }));

  res.json(
    GetStatsSummaryResponse.parse({
      totalRevenue,
      totalSales,
      totalProducts,
      activeProducts,
      soldOutProducts,
      freeClaimsCount,
      salesByDistrict: salesByDistrictRows,
      topProducts,
    }),
  );
});

router.get("/stats/funnel", requireMainAdmin, async (req, res): Promise<void> => {
  const rawDays = req.query["days"];
  const days: string = rawDays === "7" ? "7" : rawDays === "all" ? "all" : "30";

  // Inline date-range SQL fragment helpers — safe because `days` is one of the
  // three allowed literal strings above, never user-controlled free text.
  const viewsWhere =
    days !== "all"
      ? sql`viewed_date >= (current_date - (${days} || ' days')::interval)::date`
      : sql`1=1`;
  const tsWhere =
    days !== "all"
      ? sql`created_at >= now() - (${days} || ' days')::interval`
      : sql`1=1`;

  // ── Stage 1: total unique daily views ────────────────────────────────────
  const [viewsRow] = await db
    .select({ count: sql<number>`count(*)`.mapWith(Number) })
    .from(productViewsTable)
    .where(viewsWhere);
  const totalViews = viewsRow?.count ?? 0;

  // ── Stage 2: payment invoices created (any status, purpose=purchase) ─────
  const [paymentsRow] = await db
    .select({ count: sql<number>`count(*)`.mapWith(Number) })
    .from(cryptoPaymentsTable)
    .where(sql`purpose = 'purchase' AND ${tsWhere}`);
  const totalPaymentStarted = paymentsRow?.count ?? 0;

  // ── Stage 3 & 4: paid orders (location revealed == paid) ─────────────────
  const [ordersRow] = await db
    .select({ count: sql<number>`count(*)`.mapWith(Number) })
    .from(ordersTable)
    .where(tsWhere);
  const totalPaid = ordersRow?.count ?? 0;

  // ── Per-product breakdown — top 10 by views ──────────────────────────────
  const perProductViews = await db
    .select({
      productId: productViewsTable.productId,
      views: sql<number>`count(*)`.mapWith(Number),
    })
    .from(productViewsTable)
    .where(viewsWhere)
    .groupBy(productViewsTable.productId)
    .orderBy(desc(sql`count(*)`))
    .limit(10);

  if (perProductViews.length === 0) {
    res.json(
      GetStatsFunnelResponse.parse({
        days,
        stages: { views: totalViews, paymentStarted: totalPaymentStarted, paid: totalPaid, locationRevealed: totalPaid },
        perProduct: [],
      }),
    );
    return;
  }

  const topProductIds = perProductViews.map((r) => r.productId);

  const [productRows, perProductPaymentsRows, perProductOrdersRows] = await Promise.all([
    db
      .select({ id: productsTable.id, title: productsTable.title })
      .from(productsTable)
      .where(sql`${productsTable.id} = ANY(${topProductIds})`),
    db
      .select({
        productId: cryptoPaymentsTable.productId,
        count: sql<number>`count(*)`.mapWith(Number),
      })
      .from(cryptoPaymentsTable)
      .where(sql`purpose = 'purchase' AND product_id = ANY(${topProductIds}) AND ${tsWhere}`)
      .groupBy(cryptoPaymentsTable.productId),
    db
      .select({
        productId: ordersTable.productId,
        count: sql<number>`count(*)`.mapWith(Number),
      })
      .from(ordersTable)
      .where(sql`product_id = ANY(${topProductIds}) AND ${tsWhere}`)
      .groupBy(ordersTable.productId),
  ]);

  const titleById = new Map(productRows.map((r) => [r.id, r.title]));
  const paymentsById = new Map(perProductPaymentsRows.map((r) => [r.productId, r.count]));
  const paidById = new Map(perProductOrdersRows.map((r) => [r.productId, r.count]));

  const perProduct = perProductViews
    .filter((r) => titleById.has(r.productId))
    .map((r) => {
      const paid = paidById.get(r.productId) ?? 0;
      return {
        id: r.productId,
        title: titleById.get(r.productId) ?? "",
        views: r.views,
        paymentStarted: paymentsById.get(r.productId) ?? 0,
        paid,
        locationRevealed: paid,
      };
    });

  res.json(
    GetStatsFunnelResponse.parse({
      days,
      stages: { views: totalViews, paymentStarted: totalPaymentStarted, paid: totalPaid, locationRevealed: totalPaid },
      perProduct,
    }),
  );
});

export default router;
