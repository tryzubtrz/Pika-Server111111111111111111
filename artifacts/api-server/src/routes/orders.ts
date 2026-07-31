import { Router, type IRouter } from "express";
import { desc, eq } from "drizzle-orm";
import { db, ordersTable, productsTable } from "@workspace/db";
import { requireMainAdmin } from "../middlewares/adminAuth";

const router: IRouter = Router();

router.get("/orders", requireMainAdmin, async (_req, res): Promise<void> => {
  const orders = await db
    .select()
    .from(ordersTable)
    .orderBy(desc(ordersTable.createdAt))
    .limit(500);
  res.json(orders);
});

router.get("/orders/product/:productId", requireMainAdmin, async (req, res): Promise<void> => {
  const productId = parseInt(String(req.params.productId ?? ""), 10);
  if (isNaN(productId)) {
    res.status(400).json({ error: "Invalid productId" });
    return;
  }
  const orders = await db
    .select()
    .from(ordersTable)
    .where(eq(ordersTable.productId, productId))
    .orderBy(desc(ordersTable.createdAt));
  res.json(orders);
});

export default router;
