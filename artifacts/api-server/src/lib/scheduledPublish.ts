import { db, productsTable, usersTable } from "@workspace/db";
import { eq, and, lte, isNotNull } from "drizzle-orm";
import { logger } from "./logger";
import { isFeatureEnabled } from "./features";
import { sendMessage, OWNER_TELEGRAM_ID } from "./telegramApi";
import { getBotUsername } from "./referrals";

async function autoNotify(productId: number, title: string): Promise<void> {
  if (!(await isFeatureEnabled("auto_notify_new_product"))) return;
  const msg = `🛍 <b>Новий дроп!</b>\n\n${title}\n\nВідкрий Mini App щоб купити 👇`;
  const subscribers = await db
    .select({ telegramId: usersTable.telegramId })
    .from(usersTable)
    .where(and(eq(usersTable.notificationsEnabled, true), eq(usersTable.isBanned, false)));
  for (const sub of subscribers) {
    await sendMessage(sub.telegramId, msg).catch(() => void 0);
  }
  logger.info({ count: subscribers.length, productId }, "Auto-notify sent (scheduler)");
}

/**
 * Build the best available deep link to a specific product.
 *
 * In production, REPLIT_DOMAINS is a comma-separated list of public host names.
 * We use the first one to produce a direct HTTPS URL to the product page, e.g.
 *   https://myapp.replit.app/product/42
 * If REPLIT_DOMAINS is absent (dev / no-bot scenario), we fall back to the
 * t.me Mini-App link, which at least opens the correct bot / app.
 */
async function buildProductDeepLink(productId: number): Promise<string | null> {
  const domains = process.env.REPLIT_DOMAINS;
  if (domains) {
    const host = domains.split(",")[0]!.trim();
    return `https://${host}/product/${productId}`;
  }
  // Fallback: t.me link that opens the Mini App (no product routing)
  const botUsername = await getBotUsername();
  return botUsername ? `https://t.me/${botUsername}?startapp` : null;
}

async function notifyOwnerSuccess(
  productId: number,
  title: string,
  publishedAt: Date,
): Promise<void> {
  const deepLink = await buildProductDeepLink(productId);
  const timeStr = publishedAt.toISOString().replace("T", " ").slice(0, 19) + " UTC";

  let msg =
    `✅ <b>Scheduled drop published</b>\n\n` +
    `<b>Title:</b> ${title}\n` +
    `<b>ID:</b> ${productId}\n` +
    `<b>Published at:</b> ${timeStr}`;

  if (deepLink) {
    msg += `\n\n<a href="${deepLink}">View product →</a>`;
  }

  await sendMessage(OWNER_TELEGRAM_ID, msg).catch((err: unknown) =>
    logger.warn({ err, productId }, "Failed to send owner success notification"),
  );
}

async function notifyOwnerFailure(productId: number, title: string, err: unknown): Promise<void> {
  const msg =
    `❌ <b>Scheduled drop failed to publish</b>\n\n` +
    `<b>Title:</b> ${title}\n` +
    `<b>ID:</b> ${productId}\n` +
    `<b>Error:</b> ${err instanceof Error ? err.message : String(err)}`;

  await sendMessage(OWNER_TELEGRAM_ID, msg).catch((notifyErr: unknown) =>
    logger.warn({ notifyErr, productId }, "Failed to send owner failure notification"),
  );
}

async function notifyOwnerSkipped(
  skipped: Array<{ id: number; title: string | null; reason: string }>,
): Promise<void> {
  const lines = skipped
    .map(
      (p) =>
        `• <b>${p.title ?? `#${p.id}`}</b> (ID ${p.id}): ${p.reason}`,
    )
    .join("\n");
  const msg =
    `⚠️ <b>Scheduled drop(s) skipped</b>\n\n` +
    `The following products were due to publish but failed validation:\n\n${lines}`;
  await sendMessage(OWNER_TELEGRAM_ID, msg).catch((err: unknown) =>
    logger.warn({ err }, "Failed to send owner skipped-products notification"),
  );
}

async function runScheduledPublish(): Promise<void> {
  const now = new Date();

  // First collect candidates (status=draft, scheduledAt <= now).
  const due = await db
    .select({
      id: productsTable.id,
      title: productsTable.title,
      quantityTotal: productsTable.quantityTotal,
      districtId: productsTable.districtId,
    })
    .from(productsTable)
    .where(
      and(
        eq(productsTable.status, "draft"),
        isNotNull(productsTable.scheduledAt),
        lte(productsTable.scheduledAt, now),
      ),
    );
  if (due.length === 0) return;

  const skippedProducts: Array<{ id: number; title: string | null; reason: string }> = [];

  for (const product of due) {
    // --- Pre-publish validation ---
    const reasons: string[] = [];
    if (!product.title || product.title.trim() === "") {
      reasons.push("title is empty");
    }
    if (!product.quantityTotal || product.quantityTotal <= 0) {
      reasons.push("quantityTotal is 0");
    }
    if (!product.districtId) {
      reasons.push("no district set");
    }
    if (reasons.length > 0) {
      const reason = reasons.join(", ");
      logger.warn({ productId: product.id, reason }, "Scheduled publish skipped: invalid product");
      skippedProducts.push({ id: product.id, title: product.title, reason });
      continue;
    }
    // --- DB publish (the only step that warrants a "failed to publish" alert) ---
    let published = false;
    const publishedAt = new Date();
    try {
      // Atomic guard: the UPDATE only matches rows whose status is STILL 'draft'.
      // If a concurrent poller cycle already published this row, the update finds
      // zero rows (status='published') and RETURNING is empty — we skip the notify,
      // preventing duplicate broadcasts.
      const updated = await db
        .update(productsTable)
        .set({ status: "published", scheduledAt: null })
        .where(
          and(
            eq(productsTable.id, product.id),
            eq(productsTable.status, "draft"), // guard against concurrent workers
          ),
        )
        .returning({ id: productsTable.id });

      if (updated.length === 0) {
        // Another worker already published this product — skip notify.
        continue;
      }
      published = true;
    } catch (err) {
      logger.error({ err, productId: product.id }, "Scheduled publish failed for product");
      // Only send a "failed to publish" alert when the DB step itself threw.
      await notifyOwnerFailure(product.id, product.title ?? String(product.id), err);
      continue;
    }

    // --- Post-publish side-effects (best-effort; failures must not retrigger failure alert) ---
    logger.info({ productId: product.id, title: product.title }, "Scheduled product published");

    if (published) {
      // Owner confirmation DM — best-effort, never throws.
      await notifyOwnerSuccess(product.id, product.title ?? "Scheduled drop", publishedAt);
      // Fan-out to subscribers — best-effort, never throws (autoNotify suppresses errors).
      await autoNotify(product.id, product.title ?? "Новий дроп").catch((err: unknown) =>
        logger.warn({ err, productId: product.id }, "autoNotify failed after scheduled publish"),
      );
    }
  }

  // Alert the owner about any products that were skipped due to validation failures.
  if (skippedProducts.length > 0) {
    await notifyOwnerSkipped(skippedProducts).catch((err: unknown) =>
      logger.warn({ err }, "Failed to notify owner of skipped products"),
    );
  }
}

export function startScheduledPublishPoller(): void {
  setInterval(() => {
    runScheduledPublish().catch((err: unknown) =>
      logger.error({ err }, "Scheduled publish poller error"),
    );
  }, 60_000);
  logger.info("Scheduled publish poller started (60s interval)");
}
