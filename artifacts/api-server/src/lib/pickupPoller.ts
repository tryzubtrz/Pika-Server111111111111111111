/**
 * Pickup Poller — runs every 5 minutes.
 *
 * Responsibilities:
 *  1. Send a 24-hour pickup reminder to buyers whose reserved unit expires soon
 *     (only once per reservation — guarded by reminderSentAt).
 *  2. Auto-expire reservations that have passed their deadline: reset to "available"
 *     so the unit can be claimed by another buyer.
 *
 * The reminder feature respects the `bot_pickup_reminder` module flag in
 * MODULE_DEFINITIONS — if the module is disabled globally, reminders are suppressed.
 */

import { db, productUnitsTable, productsTable } from "@workspace/db";
import { eq, and, lte, isNull, isNotNull, lt } from "drizzle-orm";
import { logger } from "./logger";
import { sendMessage } from "./telegramApi";
import { settingsTable } from "@workspace/db";

const POLL_INTERVAL_MS = 5 * 60 * 1_000; // 5 minutes
const REMINDER_WINDOW_MS = 24 * 60 * 60 * 1_000; // 24 hours

/** Read the global enabled flag for a constructor module from the settings table. */
async function isModuleEnabled(key: string): Promise<boolean> {
  try {
    const [row] = await db
      .select({ value: settingsTable.value })
      .from(settingsTable)
      .where(eq(settingsTable.key, `module:${key}`));
    if (row?.value === "false") return false;
    // Default: true (most modules default-enabled)
    return true;
  } catch {
    return true;
  }
}

async function sendPickupReminder(
  telegramId: number,
  productTitle: string,
  reservedUntil: Date,
): Promise<void> {
  const hoursLeft = Math.round(
    (reservedUntil.getTime() - Date.now()) / (60 * 60 * 1_000),
  );
  const timeStr =
    hoursLeft > 1
      ? `${hoursLeft} годин`
      : hoursLeft === 1
        ? "1 годину"
        : "менше години";

  const msg =
    `⏰ <b>Нагадування про пікап!</b>\n\n` +
    `Ти замовив: <b>${productTitle}</b>\n\n` +
    `У тебе залишилось <b>${timeStr}</b> щоб забрати товар.\n` +
    `Не забудь — адреса закладки вже у твоєму замовленні 📦`;

  await sendMessage(telegramId, msg);
}

async function runPickupReminders(): Promise<void> {
  const reminderEnabled = await isModuleEnabled("bot_pickup_reminder");
  if (!reminderEnabled) return;

  const now = new Date();
  const windowEnd = new Date(now.getTime() + REMINDER_WINDOW_MS);

  // Units reserved, expiring within 24h, no reminder sent yet
  const due = await db
    .select({
      id: productUnitsTable.id,
      productId: productUnitsTable.productId,
      reservedByTelegramId: productUnitsTable.reservedByTelegramId,
      reservedUntil: productUnitsTable.reservedUntil,
    })
    .from(productUnitsTable)
    .where(
      and(
        eq(productUnitsTable.status, "reserved"),
        isNotNull(productUnitsTable.reservedUntil),
        isNotNull(productUnitsTable.reservedByTelegramId),
        lte(productUnitsTable.reservedUntil, windowEnd),
        isNull(productUnitsTable.reminderSentAt),
      ),
    );

  for (const unit of due) {
    if (!unit.reservedByTelegramId || !unit.reservedUntil) continue;

    // Get product title for the message
    const [product] = await db
      .select({ title: productsTable.title })
      .from(productsTable)
      .where(eq(productsTable.id, unit.productId));

    const title = product?.title ?? `#${unit.productId}`;

    try {
      await sendPickupReminder(unit.reservedByTelegramId, title, unit.reservedUntil);

      // Mark reminder as sent
      await db
        .update(productUnitsTable)
        .set({ reminderSentAt: now, updatedAt: now })
        .where(eq(productUnitsTable.id, unit.id));

      logger.info(
        { unitId: unit.id, telegramId: unit.reservedByTelegramId, productId: unit.productId },
        "Pickup reminder sent",
      );
    } catch (err) {
      logger.warn({ err, unitId: unit.id }, "Failed to send pickup reminder");
    }
  }
}

async function expireStaleReservations(): Promise<void> {
  const now = new Date();

  // Reset units whose reservation window has passed without payment
  const expired = await db
    .update(productUnitsTable)
    .set({
      status: "available",
      reservedByTelegramId: null,
      reservedUntil: null,
      reminderSentAt: null,
      orderId: null,
      updatedAt: now,
    })
    .where(
      and(
        eq(productUnitsTable.status, "reserved"),
        isNotNull(productUnitsTable.reservedUntil),
        lt(productUnitsTable.reservedUntil, now),
      ),
    )
    .returning({ id: productUnitsTable.id });

  if (expired.length > 0) {
    logger.info({ count: expired.length }, "Expired stale unit reservations → reset to available");
  }
}

async function runPickupPoller(): Promise<void> {
  await Promise.allSettled([runPickupReminders(), expireStaleReservations()]);
}

export function startPickupPoller(): void {
  setInterval(() => {
    runPickupPoller().catch((err: unknown) =>
      logger.error({ err }, "Pickup poller error"),
    );
  }, POLL_INTERVAL_MS);

  // Run immediately on startup to catch any pending reminders
  runPickupPoller().catch((err: unknown) =>
    logger.warn({ err }, "Pickup poller initial run error"),
  );

  logger.info("Pickup poller started (5min interval)");
}
