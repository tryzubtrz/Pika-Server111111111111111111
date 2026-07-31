import { Router, type IRouter } from "express";
import { and, eq, or } from "drizzle-orm";
import { CreateDeliveryRequestBody, UpdateDeliveryRequestBody, UpdateDeliveryRequestParams } from "@workspace/api-zod";
import { db, deliveryRequestsTable, productsTable, usersTable, cryptoPaymentsTable } from "@workspace/db";
import { requireMainAdmin } from "../middlewares/adminAuth";
import { requireTelegramUser, getTelegramUserFromRequest } from "../middlewares/telegramAuth";
import { getReceivingAddress } from "../lib/tonPayments";
import { getTronReceivingAddress } from "../lib/tronPayments";
import { createCryptoInvoice } from "../lib/cryptoInvoice";
import { sendMessage } from "../lib/telegramApi";
import { logger } from "../lib/logger";

const router: IRouter = Router();

async function toDto(row: typeof deliveryRequestsTable.$inferSelect & {
  productTitle?: string | null;
  userUsername?: string | null;
  userFirstName?: string | null;
  invoiceCode?: string | null;
  invoiceAddress?: string | null;
  invoiceAmountUsdt?: string | null;
  invoiceExpiresAt?: Date | null;
  invoiceNetwork?: string | null;
  invoiceFiatAmount?: string | null;
  invoiceFiatCurrency?: string | null;
}) {
  return {
    id: row.id,
    userId: row.userId,
    productId: row.productId ?? null,
    productTitle: row.productTitle ?? null,
    addressText: row.addressText,
    lat: row.lat != null ? Number(row.lat) : null,
    lng: row.lng != null ? Number(row.lng) : null,
    status: row.status,
    cryptoPaymentId: row.cryptoPaymentId ?? null,
    userUsername: row.userUsername ?? null,
    userFirstName: row.userFirstName ?? null,
    createdAt: row.createdAt,
    invoiceCode: row.invoiceCode ?? null,
    invoiceAddress: row.invoiceAddress ?? null,
    invoiceAmountUsdt: row.invoiceAmountUsdt != null ? Number(row.invoiceAmountUsdt) : null,
    invoiceExpiresAt: row.invoiceExpiresAt ?? null,
    invoiceNetwork: row.invoiceNetwork ?? null,
    invoiceFiatAmount: row.invoiceFiatAmount != null ? Number(row.invoiceFiatAmount) : null,
    invoiceFiatCurrency: row.invoiceFiatCurrency ?? null,
  };
}

/** Authenticated user submits a delivery request */
router.post("/delivery-requests", requireTelegramUser, async (req, res): Promise<void> => {
  const tgUser = getTelegramUserFromRequest(req);
  if (!tgUser) {
    res.status(401).json({ error: "Not authenticated" });
    return;
  }

  const parsed = CreateDeliveryRequestBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }

  const { productId, addressText, lat, lng } = parsed.data;

  // One active (non-delivered) request per user+product to prevent spam.
  // "Active" includes pending, ready, AND paid (still waiting for delivery).
  if (productId != null) {
    const [existing] = await db
      .select({ id: deliveryRequestsTable.id })
      .from(deliveryRequestsTable)
      .where(
        and(
          eq(deliveryRequestsTable.userId, tgUser.id),
          eq(deliveryRequestsTable.productId, productId),
          or(
            eq(deliveryRequestsTable.status, "pending"),
            eq(deliveryRequestsTable.status, "ready"),
            eq(deliveryRequestsTable.status, "paid"),
          ),
        ),
      )
      .limit(1);
    if (existing) {
      res.status(409).json({ error: "You already have an active request for this product", code: "already_active" });
      return;
    }
  }

  const [row] = await db
    .insert(deliveryRequestsTable)
    .values({
      userId: tgUser.id,
      productId: productId ?? null,
      addressText,
      lat: lat != null ? String(lat) : null,
      lng: lng != null ? String(lng) : null,
      status: "pending",
    })
    .returning();

  res.status(201).json(await toDto({ ...row!, productTitle: null, userUsername: null, userFirstName: null }));
});

/** Authenticated user lists their own delivery requests (with invoice fields when ready) */
router.get("/delivery-requests/my", requireTelegramUser, async (req, res): Promise<void> => {
  const tgUser = getTelegramUserFromRequest(req);
  if (!tgUser) {
    res.status(401).json({ error: "Not authenticated" });
    return;
  }

  const [rows, tronAddress, tonAddress] = await Promise.all([
    db
      .select({
        req: deliveryRequestsTable,
        productTitle: productsTable.title,
        invoiceCode: cryptoPaymentsTable.code,
        invoiceAmountUsdt: cryptoPaymentsTable.amountUsdt,
        invoiceExpiresAt: cryptoPaymentsTable.expiresAt,
        invoiceNetwork: cryptoPaymentsTable.network,
        invoiceFiatAmount: cryptoPaymentsTable.fiatAmount,
        invoiceFiatCurrency: cryptoPaymentsTable.fiatCurrency,
      })
      .from(deliveryRequestsTable)
      .leftJoin(productsTable, eq(deliveryRequestsTable.productId, productsTable.id))
      .leftJoin(cryptoPaymentsTable, eq(deliveryRequestsTable.cryptoPaymentId, cryptoPaymentsTable.id))
      .where(eq(deliveryRequestsTable.userId, tgUser.id))
      .orderBy(deliveryRequestsTable.createdAt),
    getTronReceivingAddress(),
    getReceivingAddress(),
  ]);

  const dtos = await Promise.all(
    rows.map((r) => {
      // Resolve receiving address based on the invoice network
      let invoiceAddress: string | null = null;
      if (r.invoiceNetwork === "tron") invoiceAddress = tronAddress;
      else if (r.invoiceNetwork === "ton") invoiceAddress = tonAddress;
      return toDto({
        ...r.req,
        productTitle: r.productTitle,
        userUsername: null,
        userFirstName: null,
        invoiceCode: r.invoiceCode,
        invoiceAddress,
        invoiceAmountUsdt: r.invoiceAmountUsdt,
        invoiceExpiresAt: r.invoiceExpiresAt,
        invoiceNetwork: r.invoiceNetwork,
        invoiceFiatAmount: r.invoiceFiatAmount,
        invoiceFiatCurrency: r.invoiceFiatCurrency,
      });
    }),
  );
  res.json(dtos);
});

/** Admin lists all delivery requests with user + product info */
router.get("/delivery-requests", requireMainAdmin, async (req, res): Promise<void> => {
  const rows = await db
    .select({
      req: deliveryRequestsTable,
      productTitle: productsTable.title,
      userUsername: usersTable.username,
      userFirstName: usersTable.firstName,
    })
    .from(deliveryRequestsTable)
    .leftJoin(productsTable, eq(deliveryRequestsTable.productId, productsTable.id))
    .leftJoin(usersTable, eq(deliveryRequestsTable.userId, usersTable.telegramId))
    .orderBy(deliveryRequestsTable.createdAt);

  const dtos = await Promise.all(
    rows.map((r) =>
      toDto({
        ...r.req,
        productTitle: r.productTitle,
        userUsername: r.userUsername,
        userFirstName: r.userFirstName,
      }),
    ),
  );
  res.json(dtos);
});

/** Admin updates delivery request status */
router.patch("/delivery-requests/:id", requireMainAdmin, async (req, res): Promise<void> => {
  const id = Number(req.params.id);
  if (!Number.isFinite(id) || id <= 0) {
    res.status(400).json({ error: "Invalid id" });
    return;
  }

  const parsed = UpdateDeliveryRequestBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }

  const [existing] = await db
    .select()
    .from(deliveryRequestsTable)
    .where(eq(deliveryRequestsTable.id, id))
    .limit(1);
  if (!existing) {
    res.status(404).json({ error: "Delivery request not found" });
    return;
  }

  const { status: newStatus } = parsed.data;

  if (newStatus === "ready") {
    // Send a crypto payment invoice to the buyer via Telegram bot
    if (existing.productId == null) {
      res.status(400).json({ error: "Cannot mark ready without a product — no price to charge" });
      return;
    }
    const [product] = await db
      .select()
      .from(productsTable)
      .where(eq(productsTable.id, existing.productId));
    if (!product) {
      res.status(400).json({ error: "Associated product not found" });
      return;
    }

    // Default to TRON for delivery invoices (same as normal buy flow)
    const network: "ton" | "tron" = "tron";
    const address =
      network === "tron" ? await getTronReceivingAddress() : await getReceivingAddress();
    if (!address) {
      res.status(502).json({ error: "Crypto payment provider not configured" });
      return;
    }

    const fiatAmount = Number(product.price) * (1 - Number(product.discountPercent) / 100);
    let cryptoPaymentDbId: number | null = null;
    try {
      const invoice = await createCryptoInvoice({
        network,
        address,
        fiatAmount,
        currency: product.currency,
        purpose: "delivery",
        productId: product.id,
        discountCode: null,
        buyer: { id: existing.userId },
      });

      // Persist the link between delivery request and this pending payment
      const [cpRow] = await db
        .select({ id: cryptoPaymentsTable.id })
        .from(cryptoPaymentsTable)
        .where(eq(cryptoPaymentsTable.code, invoice.code))
        .limit(1);
      cryptoPaymentDbId = cpRow?.id ?? null;

      // Notify buyer via Telegram bot
      const msg =
        `📦 <b>Твоє замовлення готово до оплати!</b>\n\n` +
        `Товар: <b>${product.title}</b>\n` +
        `Сума: <b>${invoice.amount.toFixed(6)} USDT</b> (TRON TRC-20)\n` +
        `Адреса: <code>${invoice.address}</code>\n` +
        `⚠️ Надішли РІВНО цю суму — без коментаря\n` +
        `\nПісля оплати ми вишлемо тобі точну адресу схову.`;
      await sendMessage(existing.userId, msg).catch(() => void 0);
    } catch (err) {
      logger.error({ err, deliveryRequestId: id }, "Failed to create invoice for delivery request");
      res.status(502).json({ error: "Could not create payment invoice" });
      return;
    }

    const [updated] = await db
      .update(deliveryRequestsTable)
      .set({ status: "ready", cryptoPaymentId: cryptoPaymentDbId })
      .where(eq(deliveryRequestsTable.id, id))
      .returning();

    const [[{ productTitle, userUsername, userFirstName }]] = await Promise.all([
      db
        .select({
          productTitle: productsTable.title,
          userUsername: usersTable.username,
          userFirstName: usersTable.firstName,
        })
        .from(deliveryRequestsTable)
        .leftJoin(productsTable, eq(deliveryRequestsTable.productId, productsTable.id))
        .leftJoin(usersTable, eq(deliveryRequestsTable.userId, usersTable.telegramId))
        .where(eq(deliveryRequestsTable.id, id)),
    ]);

    res.json(await toDto({ ...updated!, productTitle, userUsername, userFirstName }));
    return;
  }

  // "delivered" — status update + buyer notification
  const [updated] = await db
    .update(deliveryRequestsTable)
    .set({ status: "delivered" })
    .where(eq(deliveryRequestsTable.id, id))
    .returning();

  if (existing.status !== "delivered") {
    const [prod] = existing.productId
      ? await db
          .select({ title: productsTable.title })
          .from(productsTable)
          .where(eq(productsTable.id, existing.productId))
      : [];
    const msg =
      `✅ <b>Твоє замовлення доставлено!</b>\n\n` +
      (prod?.title ? `Товар: <b>${prod.title}</b>\n` : "") +
      `Дякуємо за покупку — чекаємо на тебе знову! 🎉`;
    await sendMessage(existing.userId, msg).catch(() => void 0);
  }

  const [meta] = await db
    .select({
      productTitle: productsTable.title,
      userUsername: usersTable.username,
      userFirstName: usersTable.firstName,
    })
    .from(deliveryRequestsTable)
    .leftJoin(productsTable, eq(deliveryRequestsTable.productId, productsTable.id))
    .leftJoin(usersTable, eq(deliveryRequestsTable.userId, usersTable.telegramId))
    .where(eq(deliveryRequestsTable.id, id));

  res.json(await toDto({ ...updated!, ...meta }));
});

export default router;
