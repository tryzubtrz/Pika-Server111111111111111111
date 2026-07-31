import { Router, type IRouter } from "express";
import { and, desc, eq, inArray } from "drizzle-orm";
import {
  db,
  productsTable,
  districtsTable,
  citiesTable,
  countriesTable,
  adminsTable,
} from "@workspace/db";
import {
  CreatePlacementBody,
  ListMyPlacementsResponse,
  ListPendingPlacementsResponse,
  UpdatePlacementParams,
  UpdatePlacementBody,
  DeletePlacementParams,
  PublishProductParams,
  PublishProductBody,
  ReworkProductParams,
  ReworkProductBody,
} from "@workspace/api-zod";
import {
  getAdminContext,
  requireLocationAdmin,
  requireSalesAdmin,
} from "../middlewares/adminAuth";

const router: IRouter = Router();

type PlacementRow = {
  products: typeof productsTable.$inferSelect;
  districts: typeof districtsTable.$inferSelect | null;
  cities: typeof citiesTable.$inferSelect | null;
  countries: typeof countriesTable.$inferSelect | null;
};

function baseQuery() {
  return db
    .select()
    .from(productsTable)
    .leftJoin(districtsTable, eq(productsTable.districtId, districtsTable.id))
    .leftJoin(citiesTable, eq(districtsTable.cityId, citiesTable.id))
    .leftJoin(countriesTable, eq(citiesTable.countryId, countriesTable.id));
}

/** Full placement view — owner / isMain sub-admin only. */
function toPlacementDto(row: PlacementRow) {
  const p = row.products;
  return {
    id: p.id,
    title: p.title,
    images: p.images,
    quantityTotal: p.quantityTotal,
    quantityRemaining: p.quantityRemaining,
    weightGrams: Number(p.weightGrams),
    widthCm: Number(p.widthCm),
    heightCm: Number(p.heightCm),
    districtId: p.districtId,
    districtName: row.districts?.name ?? "",
    cityName: row.cities?.name ?? "",
    countryName: row.countries?.name ?? "",
    address: p.address,
    locationPhotos: p.locationPhotos,
    lat: Number(p.lat),
    lng: Number(p.lng),
    placementNote: p.placementNote,
    status: p.status,
    reworkComment: p.reworkComment,
    createdAt: p.createdAt,
  };
}

/**
 * Safe placement view for location sub-admins.
 * SECURITY: strips address, GPS, stash photos and placement note so a
 * compromised location-admin account cannot be used to extract stash locations.
 * The sub-admin already knows where THEIR stash is; they do not need the API to
 * return it.  On "rework" they simply re-enter the corrected data.
 */
function toPlacementDtoSafe(row: PlacementRow) {
  const full = toPlacementDto(row);
  return {
    ...full,
    address: "",
    locationPhotos: [] as string[],
    lat: 0,
    lng: 0,
    placementNote: null as string | null,
  };
}

const numericToString = (v: number | undefined, fallback: string): string =>
  v !== undefined ? String(v) : fallback;

// ---------------------------------------------------------------------------
// Location admin: create / list / edit own placements
// ---------------------------------------------------------------------------

router.post("/placements", requireLocationAdmin, async (req, res): Promise<void> => {
  const parsed = CreatePlacementBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }
  const ctx = await getAdminContext(req);
  const data = parsed.data;

  const [district] = await db.select().from(districtsTable).where(eq(districtsTable.id, data.districtId));
  if (!district) {
    res.status(400).json({ error: "Unknown district" });
    return;
  }

  const [product] = await db
    .insert(productsTable)
    .values({
      // Placeholder trade fields — the sales admin fills them in at publish time.
      title: data.title?.trim() || "Нове розміщення",
      description: "",
      price: "0",
      images: data.images,
      quantityTotal: data.quantityTotal,
      quantityRemaining: data.quantityTotal,
      weightGrams: numericToString(data.weightGrams, "0"),
      widthCm: numericToString(data.widthCm, "0"),
      heightCm: numericToString(data.heightCm, "0"),
      districtId: data.districtId,
      address: data.address,
      locationPhotos: data.locationPhotos ?? [],
      lat: String(data.lat),
      lng: String(data.lng),
      placementNote: data.placementNote ?? null,
      status: "placed",
      placedByAdminId: ctx?.kind === "sub" ? ctx.id : null,
      isActive: true,
    })
    .returning();

  const [row] = await baseQuery().where(eq(productsTable.id, product!.id));
  const isSubAdmin = ctx?.kind === "sub" && !ctx.isMain;
  res.status(201).json(isSubAdmin ? toPlacementDtoSafe(row!) : toPlacementDto(row!));
});

router.get("/placements", requireLocationAdmin, async (req, res): Promise<void> => {
  const ctx = await getAdminContext(req);
  // A location sub-admin sees ONLY their own placements; the owner sees all.
  const isSubAdmin = ctx?.kind === "sub" && !ctx.isMain;
  const rows =
    ctx?.kind === "sub"
      ? await baseQuery()
          .where(eq(productsTable.placedByAdminId, ctx.id))
          .orderBy(desc(productsTable.createdAt))
      : await baseQuery().orderBy(desc(productsTable.createdAt));
  // SECURITY: strip stash location data from location sub-admin responses.
  const dtoFn = isSubAdmin ? toPlacementDtoSafe : toPlacementDto;
  res.json(ListMyPlacementsResponse.parse(rows.map(dtoFn)));
});

router.patch("/placements/:id", requireLocationAdmin, async (req, res): Promise<void> => {
  const params = UpdatePlacementParams.safeParse(req.params);
  const body = UpdatePlacementBody.safeParse(req.body);
  if (!params.success || !body.success) {
    res.status(400).json({ error: (!params.success ? params.error : body.error!).message });
    return;
  }
  const ctx = await getAdminContext(req);

  const [existing] = await db.select().from(productsTable).where(eq(productsTable.id, params.data.id));
  if (!existing || (ctx?.kind === "sub" && existing.placedByAdminId !== ctx.id)) {
    // Not found OR not yours — same answer, so a location admin can't probe others' items.
    res.status(404).json({ error: "Placement not found" });
    return;
  }
  if (existing.status === "published") {
    res.status(409).json({ error: "Placement is already published" });
    return;
  }

  const d = body.data;
  const update: Partial<typeof productsTable.$inferInsert> = {};
  if (d.title !== undefined) update.title = d.title.trim() || existing.title;
  if (d.images !== undefined) update.images = d.images;
  if (d.quantityTotal !== undefined) {
    update.quantityTotal = d.quantityTotal;
    const diff = d.quantityTotal - existing.quantityTotal;
    update.quantityRemaining = Math.max(0, existing.quantityRemaining + diff);
  }
  if (d.weightGrams !== undefined) update.weightGrams = String(d.weightGrams);
  if (d.widthCm !== undefined) update.widthCm = String(d.widthCm);
  if (d.heightCm !== undefined) update.heightCm = String(d.heightCm);
  if (d.districtId !== undefined) update.districtId = d.districtId;
  if (d.address !== undefined) update.address = d.address;
  if (d.locationPhotos !== undefined) update.locationPhotos = d.locationPhotos;
  if (d.lat !== undefined) update.lat = String(d.lat);
  if (d.lng !== undefined) update.lng = String(d.lng);
  if (d.placementNote !== undefined) update.placementNote = d.placementNote;
  // Editing a rework-flagged placement resubmits it to the sales queue.
  if (existing.status === "rework") update.status = "placed";

  await db.update(productsTable).set(update).where(eq(productsTable.id, params.data.id));
  const [row] = await baseQuery().where(eq(productsTable.id, params.data.id));
  res.json(toPlacementDto(row!));
});

router.delete("/placements/:id", requireLocationAdmin, async (req, res): Promise<void> => {
  const params = DeletePlacementParams.safeParse(req.params);
  if (!params.success) {
    res.status(400).json({ error: params.error.message });
    return;
  }
  const ctx = await getAdminContext(req);
  const [existing] = await db.select().from(productsTable).where(eq(productsTable.id, params.data.id));
  if (!existing || (ctx?.kind === "sub" && existing.placedByAdminId !== ctx.id)) {
    res.status(404).json({ error: "Placement not found" });
    return;
  }
  if (existing.status === "published") {
    res.status(409).json({ error: "Placement is already published" });
    return;
  }
  await db.delete(productsTable).where(eq(productsTable.id, params.data.id));
  res.sendStatus(204);
});

// ---------------------------------------------------------------------------
// Sales admin: review queue, publish, rework
// ---------------------------------------------------------------------------

router.get("/placements/pending", requireSalesAdmin, async (_req, res): Promise<void> => {
  const rows = await db
    .select()
    .from(productsTable)
    .leftJoin(districtsTable, eq(productsTable.districtId, districtsTable.id))
    .leftJoin(citiesTable, eq(districtsTable.cityId, citiesTable.id))
    .leftJoin(countriesTable, eq(citiesTable.countryId, countriesTable.id))
    .leftJoin(adminsTable, eq(productsTable.placedByAdminId, adminsTable.id))
    .where(inArray(productsTable.status, ["placed", "rework"]))
    .orderBy(desc(productsTable.createdAt));

  // SECURITY: the stash location (address / GPS / stash photos / field note) is
  // NEVER included here — a sales admin must not be able to find the goods.
  res.json(
    ListPendingPlacementsResponse.parse(
      rows.map((r) => ({
        id: r.products.id,
        title: r.products.title,
        images: r.products.images,
        quantityTotal: r.products.quantityTotal,
        weightGrams: Number(r.products.weightGrams),
        widthCm: Number(r.products.widthCm),
        heightCm: Number(r.products.heightCm),
        districtId: r.products.districtId,
        districtName: r.districts?.name ?? "",
        cityName: r.cities?.name ?? "",
        countryName: r.countries?.name ?? "",
        status: r.products.status,
        reworkComment: r.products.reworkComment,
        placedByUsername: r.admins?.username ?? null,
        createdAt: r.products.createdAt,
      })),
    ),
  );
});

router.post("/products/:id/publish", requireSalesAdmin, async (req, res): Promise<void> => {
  const params = PublishProductParams.safeParse(req.params);
  const body = PublishProductBody.safeParse(req.body);
  if (!params.success || !body.success) {
    res.status(400).json({ error: (!params.success ? params.error : body.error!).message });
    return;
  }

  // Guarded update: only a placement still awaiting publication can be published.
  const [updated] = await db
    .update(productsTable)
    .set({
      title: body.data.title.trim(),
      description: body.data.description.trim(),
      price: String(body.data.price),
      ...(body.data.currency !== undefined ? { currency: body.data.currency } : {}),
      ...(body.data.discountPercent !== undefined
        ? { discountPercent: String(body.data.discountPercent) }
        : {}),
      status: "published",
      reworkComment: null,
    })
    .where(
      and(eq(productsTable.id, params.data.id), inArray(productsTable.status, ["placed", "rework"])),
    )
    .returning();

  if (!updated) {
    res.status(404).json({ error: "Placement not found or already published" });
    return;
  }

  const [row] = await baseQuery().where(eq(productsTable.id, params.data.id));
  const p = row!.products;
  // Sales admins never see the stash location, so the published product is
  // returned WITHOUT the location fields (locationUnlocked=false).
  res.json({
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
    districtName: row!.districts?.name,
    cityName: row!.cities?.name,
    countryName: row!.countries?.name,
    status: p.status,
    locationUnlocked: false,
    isActive: p.isActive,
    qrCheckEnabled: p.qrCheckEnabled,
    createdAt: p.createdAt,
  });
});

router.post("/products/:id/rework", requireSalesAdmin, async (req, res): Promise<void> => {
  const params = ReworkProductParams.safeParse(req.params);
  const body = ReworkProductBody.safeParse(req.body);
  if (!params.success || !body.success) {
    res.status(400).json({ error: (!params.success ? params.error : body.error!).message });
    return;
  }

  const [updated] = await db
    .update(productsTable)
    .set({ status: "rework", reworkComment: body.data.comment.trim() })
    .where(and(eq(productsTable.id, params.data.id), eq(productsTable.status, "placed")))
    .returning({ id: productsTable.id });

  if (!updated) {
    res.status(404).json({ error: "Placement not found or not awaiting review" });
    return;
  }
  res.json({ success: true });
});

export default router;
