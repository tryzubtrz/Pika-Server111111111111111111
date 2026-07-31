import { Router, type IRouter } from "express";
import { eq } from "drizzle-orm";
import { db, countriesTable, citiesTable, districtsTable } from "@workspace/db";
import {
  CreateCountryBody,
  UpdateCountryParams,
  UpdateCountryBody,
  DeleteCountryParams,
  ListCountriesResponse,
  CreateCityBody,
  ListCitiesQueryParams,
  UpdateCityParams,
  UpdateCityBody,
  DeleteCityParams,
  ListCitiesResponse,
  CreateDistrictBody,
  ListDistrictsQueryParams,
  UpdateDistrictParams,
  UpdateDistrictBody,
  DeleteDistrictParams,
  ListDistrictsResponse,
} from "@workspace/api-zod";
import { requireSalesAdmin } from "../middlewares/adminAuth";
import { requireUserOrAdmin } from "../middlewares/requireAccess";

const router: IRouter = Router();

router.get("/countries", requireUserOrAdmin, async (_req, res): Promise<void> => {
  const countries = await db.select().from(countriesTable).orderBy(countriesTable.name);
  res.json(ListCountriesResponse.parse(countries));
});

router.post("/countries", requireSalesAdmin, async (req, res): Promise<void> => {
  const parsed = CreateCountryBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }
  const [country] = await db.insert(countriesTable).values(parsed.data).returning();
  res.status(201).json(country);
});

router.patch("/countries/:id", requireSalesAdmin, async (req, res): Promise<void> => {
  const params = UpdateCountryParams.safeParse(req.params);
  const body = UpdateCountryBody.safeParse(req.body);
  if (!params.success || !body.success) {
    res.status(400).json({ error: (!params.success ? params.error : body.error!).message });
    return;
  }
  const [country] = await db
    .update(countriesTable)
    .set(body.data)
    .where(eq(countriesTable.id, params.data.id))
    .returning();
  if (!country) {
    res.status(404).json({ error: "Country not found" });
    return;
  }
  res.json(country);
});

router.delete("/countries/:id", requireSalesAdmin, async (req, res): Promise<void> => {
  const params = DeleteCountryParams.safeParse(req.params);
  if (!params.success) {
    res.status(400).json({ error: params.error.message });
    return;
  }
  const [country] = await db.delete(countriesTable).where(eq(countriesTable.id, params.data.id)).returning();
  if (!country) {
    res.status(404).json({ error: "Country not found" });
    return;
  }
  res.sendStatus(204);
});

router.get("/cities", requireUserOrAdmin, async (req, res): Promise<void> => {
  const query = ListCitiesQueryParams.safeParse(req.query);
  if (!query.success) {
    res.status(400).json({ error: query.error.message });
    return;
  }
  const cities = query.data.countryId
    ? await db
        .select()
        .from(citiesTable)
        .where(eq(citiesTable.countryId, query.data.countryId))
        .orderBy(citiesTable.name)
    : await db.select().from(citiesTable).orderBy(citiesTable.name);
  res.json(ListCitiesResponse.parse(cities));
});

router.post("/cities", requireSalesAdmin, async (req, res): Promise<void> => {
  const parsed = CreateCityBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }
  const [city] = await db.insert(citiesTable).values(parsed.data).returning();
  res.status(201).json(city);
});

router.patch("/cities/:id", requireSalesAdmin, async (req, res): Promise<void> => {
  const params = UpdateCityParams.safeParse(req.params);
  const body = UpdateCityBody.safeParse(req.body);
  if (!params.success || !body.success) {
    res.status(400).json({ error: (!params.success ? params.error : body.error!).message });
    return;
  }
  const [city] = await db.update(citiesTable).set(body.data).where(eq(citiesTable.id, params.data.id)).returning();
  if (!city) {
    res.status(404).json({ error: "City not found" });
    return;
  }
  res.json(city);
});

router.delete("/cities/:id", requireSalesAdmin, async (req, res): Promise<void> => {
  const params = DeleteCityParams.safeParse(req.params);
  if (!params.success) {
    res.status(400).json({ error: params.error.message });
    return;
  }
  const [city] = await db.delete(citiesTable).where(eq(citiesTable.id, params.data.id)).returning();
  if (!city) {
    res.status(404).json({ error: "City not found" });
    return;
  }
  res.sendStatus(204);
});

router.get("/districts", requireUserOrAdmin, async (req, res): Promise<void> => {
  const query = ListDistrictsQueryParams.safeParse(req.query);
  if (!query.success) {
    res.status(400).json({ error: query.error.message });
    return;
  }
  const districts = query.data.cityId
    ? await db
        .select()
        .from(districtsTable)
        .where(eq(districtsTable.cityId, query.data.cityId))
        .orderBy(districtsTable.name)
    : await db.select().from(districtsTable).orderBy(districtsTable.name);
  res.json(ListDistrictsResponse.parse(districts));
});

router.post("/districts", requireSalesAdmin, async (req, res): Promise<void> => {
  const parsed = CreateDistrictBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }
  const [district] = await db.insert(districtsTable).values(parsed.data).returning();
  res.status(201).json(district);
});

router.patch("/districts/:id", requireSalesAdmin, async (req, res): Promise<void> => {
  const params = UpdateDistrictParams.safeParse(req.params);
  const body = UpdateDistrictBody.safeParse(req.body);
  if (!params.success || !body.success) {
    res.status(400).json({ error: (!params.success ? params.error : body.error!).message });
    return;
  }
  const [district] = await db
    .update(districtsTable)
    .set(body.data)
    .where(eq(districtsTable.id, params.data.id))
    .returning();
  if (!district) {
    res.status(404).json({ error: "District not found" });
    return;
  }
  res.json(district);
});

router.delete("/districts/:id", requireSalesAdmin, async (req, res): Promise<void> => {
  const params = DeleteDistrictParams.safeParse(req.params);
  if (!params.success) {
    res.status(400).json({ error: params.error.message });
    return;
  }
  const [district] = await db.delete(districtsTable).where(eq(districtsTable.id, params.data.id)).returning();
  if (!district) {
    res.status(404).json({ error: "District not found" });
    return;
  }
  res.sendStatus(204);
});

export default router;
