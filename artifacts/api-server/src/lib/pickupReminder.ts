/**
 * Pickup Reminder Poller
 *
 * Every minute, finds paid orders where the buyer's 72-hour pickup window is
 * within 24 hours of expiring and no reminder has been sent yet. Sends a
 * Telegram message to the buyer and stamps `pickupReminderSentAt` only on
 * successful delivery to prevent duplicate or permanently-suppressed reminders.
 *
 * Secondary scan: also reminds buyers of `reserved` units where `reservedUntil`
 * falls within the next 24 hours (used when the payment flow sets the unit to
 * reserved status with an explicit deadline).
 *
 * Gated behind the `bot_pickup_reminder` feature flag (defaultEnabled: true).
 */

import { db, ordersTable, productsTable, productUnitsTable } from "@workspace/db";
import { eq, and, isNull, isNotNull, lte, gte, inArray } from "drizzle-orm";
import { logger } from "./logger";
import { isFeatureEnabled } from "./features";
import { sendMessage, getOwnerTelegramId } from "./telegramApi";

/** Assumed pickup window in hours — buyer has this long to collect after purchase. */
const PICKUP_WINDOW_HOURS = 72;
/** How many hours before the window closes to send the reminder. */
const REMIND_BEFORE_HOURS = 24;

// ---------------------------------------------------------------------------
// Primary scan: paid orders approaching the pickup window deadline
// ---------------------------------------------------------------------------

async function remindFromOrders(now: Date): Promise<void> {
  // Reminder sends when: now is between (sold + window - remind) and (sold + window)
  // i.e. updatedAt is between (now - 72h) and (now - 48h)
  const windowCloseMs = PICKUP_WINDOW_HOURS * 60 * 60 * 1000;
  const reminderOpenMs = (PICKUP_WINDOW_HOURS - REMIND_BEFORE_HOURS) * 60 * 60 * 1000;

  const windowOpenThreshold = new Date(now.getTime() - windowCloseMs);  // 72h ago
  const windowCloseThreshold = new Date(now.getTime() - reminderOpenMs); // 48h ago

  const dueOrders = await db
    .select({
      orderId: ordersTable.id,
      buyerTelegramId: ordersTable.buyerTelegramId,
      productTitle: ordersTable.productTitle,
      createdAt: ordersTable.createdAt,
    })
    .from(ordersTable)
    .where(
      and(
        isNotNull(ordersTable.buyerTelegramId),
        isNull(ordersTable.pickupReminderSentAt),
        gte(ordersTable.createdAt, windowOpenThreshold),
        lte(ordersTable.createdAt, windowCloseThreshold),
      ),
    );

  if (dueOrders.length === 0) return;

  for (const order of dueOrders) {
    const telegramId = order.buyerTelegramId;
    if (!telegramId) continue;

    const msUntilClose = order.createdAt.getTime() + windowCloseMs - now.getTime();
    const hoursLeft = Math.max(0, Math.floor(msUntilClose / (60 * 60 * 1000)));
    const timeNote = hoursLeft > 0
      ? `⏳ Залишилось приблизно <b>${hoursLeft} год</b>.`
      : `⏳ Термін підбирання спливає дуже скоро!`;

    const msg =
      `⚠️ <b>Нагадування про пікап!</b>\n\n` +
      `Ваш товар <b>${order.productTitle}</b> чекає на підбирання.\n` +
      `${timeNote}\n\n` +
      `Відкрийте додаток, щоб переглянути адресу та підтвердити отримання 👇`;

    const sent = await sendMessage(telegramId, msg);
    if (sent) {
      await db
        .update(ordersTable)
        .set({ pickupReminderSentAt: new Date() })
        .where(
          and(
            eq(ordersTable.id, order.orderId),
            isNull(ordersTable.pickupReminderSentAt), // guard against races
          ),
        );
      logger.info({ orderId: order.orderId, telegramId, hoursLeft }, "Pickup reminder sent (order)");
    } else {
      logger.warn({ orderId: order.orderId, telegramId }, "Pickup reminder Telegram send failed — will retry next cycle");
      // Notify owner so they can intervene manually
      const ownerTgId = await getOwnerTelegramId();
      if (ownerTgId) {
        await sendMessage(
          parseInt(ownerTgId),
          `⚠️ <b>Не вдалось відправити нагадування пікапу</b>\n\nПокупець: <code>${telegramId}</code>\nОрдер #${order.orderId} — <b>${order.productTitle}</b>\n\nПеревірте чи бот не заблокований покупцем.`,
        ).catch(() => {}); // fire-and-forget
      }
    }
  }
}

// ---------------------------------------------------------------------------
// Secondary scan: explicitly reserved units with an approaching deadline
// ---------------------------------------------------------------------------

async function remindFromReservedUnits(now: Date): Promise<void> {
  const in24h = new Date(now.getTime() + REMIND_BEFORE_HOURS * 60 * 60 * 1000);

  const dueUnits = await db
    .select({
      unitId: productUnitsTable.id,
      reservedByTelegramId: productUnitsTable.reservedByTelegramId,
      reservedUntil: productUnitsTable.reservedUntil,
      productId: productUnitsTable.productId,
    })
    .from(productUnitsTable)
    .where(
      and(
        inArray(productUnitsTable.status, ["reserved", "sold"]),
        isNotNull(productUnitsTable.reservedUntil),
        isNotNull(productUnitsTable.reservedByTelegramId),
        lte(productUnitsTable.reservedUntil, in24h),
        isNull(productUnitsTable.pickupReminderSentAt),
      ),
    );

  if (dueUnits.length === 0) return;

  const productIds = [...new Set(dueUnits.map((u) => u.productId))];
  const products = await db
    .select({ id: productsTable.id, title: productsTable.title })
    .from(productsTable)
    .where(inArray(productsTable.id, productIds));
  const productMap = new Map(products.map((p) => [p.id, p.title]));

  for (const unit of dueUnits) {
    const telegramId = unit.reservedByTelegramId;
    if (!telegramId) continue;

    const msLeft = unit.reservedUntil ? unit.reservedUntil.getTime() - now.getTime() : 0;
    const hoursLeft = Math.max(0, Math.floor(msLeft / (60 * 60 * 1000)));
    const productTitle = productMap.get(unit.productId) ?? `#${unit.productId}`;
    const timeNote = hoursLeft > 0
      ? `⏳ Залишилось приблизно <b>${hoursLeft} год</b>.`
      : `⏳ Термін підбирання спливає дуже скоро!`;

    const msg =
      `⚠️ <b>Нагадування про пікап!</b>\n\n` +
      `Ваш товар <b>${productTitle}</b> чекає на підбирання.\n` +
      `${timeNote}\n\n` +
      `Відкрийте додаток, щоб переглянути адресу та підтвердити отримання 👇`;

    const sent = await sendMessage(telegramId, msg);
    if (sent) {
      await db
        .update(productUnitsTable)
        .set({ pickupReminderSentAt: new Date() })
        .where(
          and(
            eq(productUnitsTable.id, unit.unitId),
            isNull(productUnitsTable.pickupReminderSentAt), // guard against races
          ),
        );
      logger.info({ unitId: unit.unitId, telegramId, hoursLeft }, "Pickup reminder sent (unit)");
    } else {
      logger.warn({ unitId: unit.unitId, telegramId }, "Pickup reminder Telegram send failed — will retry next cycle");
      const ownerTgId = await getOwnerTelegramId();
      if (ownerTgId) {
        await sendMessage(
          parseInt(ownerTgId),
          `⚠️ <b>Не вдалось відправити нагадування пікапу (unit)</b>\n\nПокупець: <code>${telegramId}</code>\nUnit #${unit.unitId}\n\nПеревірте чи бот не заблокований покупцем.`,
        ).catch(() => {});
      }
    }
  }
}

// ---------------------------------------------------------------------------
// Main entry
// ---------------------------------------------------------------------------

async function runPickupReminderPoller(): Promise<void> {
  if (!(await isFeatureEnabled("bot_pickup_reminder"))) return;

  const now = new Date();
  await Promise.all([
    remindFromOrders(now),
    remindFromReservedUnits(now),
  ]);
}

export function startPickupReminderPoller(): void {
  setInterval(() => {
    runPickupReminderPoller().catch((err: unknown) =>
      logger.error({ err }, "Pickup reminder poller error"),
    );
  }, 60_000);
  logger.info("Pickup reminder poller started (60s interval)");
}
